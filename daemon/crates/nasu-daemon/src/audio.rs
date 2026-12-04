use std::collections::BTreeMap;
use std::process::Command;
use std::sync::{Arc, Mutex};

use nasu_protocol::json::JsonValue;
use nasu_protocol::{
    clamp_audio_volume, AudioOutput, AudioStream, IpcErrorCode, IpcEvent, ProtocolError,
};

pub const VOLUME_DEADBAND: f64 = 0.005;

pub fn apply_volume_deadband(current: Option<f64>, target: f64) -> (f64, bool) {
    let clamped = clamp_audio_volume(target);
    if let Some(curr) = current {
        let curr_clamped = clamp_audio_volume(curr);
        if (curr_clamped - clamped).abs() < VOLUME_DEADBAND {
            return (curr_clamped, false);
        }
    }
    (clamped, true)
}

pub trait AudioBackend: Send + Sync {
    fn list_streams(&self) -> Result<Vec<AudioStream>, ProtocolError>;
    fn set_stream_volume(&self, stream_id: u64, volume: f64) -> Result<f64, ProtocolError>;
    fn set_stream_muted(&self, stream_id: u64, muted: bool) -> Result<bool, ProtocolError>;
    fn list_outputs(&self) -> Result<Vec<AudioOutput>, ProtocolError>;
    fn set_default_output(&self, output_id: u64) -> Result<(), ProtocolError>;
}

pub struct AudioService {
    backend: Arc<dyn AudioBackend>,
    last_volumes: Mutex<BTreeMap<u64, f64>>,
}

impl AudioService {
    pub fn new(backend: Arc<dyn AudioBackend>) -> Self {
        Self {
            backend,
            last_volumes: Mutex::new(BTreeMap::new()),
        }
    }

    pub fn list_streams(&self) -> Result<Vec<AudioStream>, ProtocolError> {
        let streams = self.backend.list_streams()?;
        if let Ok(mut guard) = self.last_volumes.lock() {
            guard.clear();
            for stream in &streams {
                guard.insert(stream.id, clamp_audio_volume(stream.volume));
            }
        }
        Ok(streams)
    }

    pub fn set_stream_volume(&self, stream_id: u64, volume: f64) -> Result<f64, ProtocolError> {
        let current = self.resolve_current_volume(stream_id)?;
        let (effective, should_apply) = apply_volume_deadband(current, volume);
        if !should_apply {
            return Ok(effective);
        }
        let applied = clamp_audio_volume(self.backend.set_stream_volume(stream_id, effective)?);
        if let Ok(mut guard) = self.last_volumes.lock() {
            guard.insert(stream_id, applied);
        }
        Ok(applied)
    }

    pub fn set_stream_muted(&self, stream_id: u64, muted: bool) -> Result<bool, ProtocolError> {
        self.backend.set_stream_muted(stream_id, muted)
    }

    pub fn list_outputs(&self) -> Result<Vec<AudioOutput>, ProtocolError> {
        self.backend.list_outputs()
    }

    pub fn set_default_output(&self, output_id: u64) -> Result<(), ProtocolError> {
        self.backend.set_default_output(output_id)
    }

    pub fn snapshot_event(&self) -> Result<IpcEvent, ProtocolError> {
        let streams = self.list_streams()?;
        let outputs = self.list_outputs()?;
        Ok(IpcEvent::AudioChanged { streams, outputs })
    }

    fn resolve_current_volume(&self, stream_id: u64) -> Result<Option<f64>, ProtocolError> {
        if let Ok(guard) = self.last_volumes.lock() {
            if let Some(val) = guard.get(&stream_id).copied() {
                return Ok(Some(val));
            }
        }
        let streams = self.list_streams()?;
        Ok(streams
            .into_iter()
            .find(|s| s.id == stream_id)
            .map(|s| clamp_audio_volume(s.volume)))
    }
}

#[derive(Debug, Default)]
pub struct WpctlAudioBackend;

impl WpctlAudioBackend {
    pub fn new() -> Self {
        Self
    }

    fn run_wpctl(args: &[&str]) -> Result<String, ProtocolError> {
        let output = Command::new("wpctl").args(args).output().map_err(|err| {
            ProtocolError::new(
                IpcErrorCode::Unavailable,
                format!("wpctl unavailable: {err}"),
            )
        })?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let detail = if stderr.is_empty() {
                format!("wpctl exited with {}", output.status)
            } else {
                stderr
            };
            return Err(ProtocolError::new(IpcErrorCode::InternalError, detail));
        }
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    }
}

impl AudioBackend for WpctlAudioBackend {
    fn list_streams(&self) -> Result<Vec<AudioStream>, ProtocolError> {
        let raw = Self::run_wpctl(&["status"])?;
        let (mut streams, _) = parse_wpctl_status(&raw);
        for stream in &mut streams {
            if let Ok(vol_raw) = Self::run_wpctl(&["get-volume", &stream.id.to_string()]) {
                if let Some((vol, muted)) = parse_wpctl_volume(&vol_raw) {
                    stream.volume = clamp_audio_volume(vol);
                    stream.muted = muted;
                }
            }
        }
        Ok(streams)
    }

    fn set_stream_volume(&self, stream_id: u64, volume: f64) -> Result<f64, ProtocolError> {
        let clamped = clamp_audio_volume(volume);
        let id_str = stream_id.to_string();
        let vol_str = format!("{clamped:.3}");
        Self::run_wpctl(&["set-volume", &id_str, &vol_str])?;
        Ok(clamped)
    }

    fn set_stream_muted(&self, stream_id: u64, muted: bool) -> Result<bool, ProtocolError> {
        let id_str = stream_id.to_string();
        let mute_flag = if muted { "1" } else { "0" };
        Self::run_wpctl(&["set-mute", &id_str, mute_flag])?;
        Ok(muted)
    }

    fn list_outputs(&self) -> Result<Vec<AudioOutput>, ProtocolError> {
        let raw = Self::run_wpctl(&["status"])?;
        let (_, outputs) = parse_wpctl_status(&raw);
        Ok(outputs)
    }

    fn set_default_output(&self, output_id: u64) -> Result<(), ProtocolError> {
        let id_str = output_id.to_string();
        Self::run_wpctl(&["set-default", &id_str])?;
        Ok(())
    }
}

pub fn parse_wpctl_volume(raw: &str) -> Option<(f64, bool)> {
    let trimmed = raw.trim();
    let rest = trimmed.strip_prefix("Volume:")?.trim();
    let mut parts = rest.split_whitespace();
    let num_str = parts.next()?;
    let vol = num_str.parse::<f64>().ok()?;
    let muted = rest.contains("[MUTED]") || rest.contains("MUTED");
    Some((clamp_audio_volume(vol), muted))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum WpctlSection {
    None,
    AudioOther,
    AudioSinks,
    AudioStreams,
}

pub fn parse_wpctl_status(raw: &str) -> (Vec<AudioStream>, Vec<AudioOutput>) {
    let mut streams = Vec::new();
    let mut outputs = Vec::new();
    let mut in_audio = false;
    let mut section = WpctlSection::None;
    let mut stream_indent: Option<usize> = None;

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed == "Audio" {
            in_audio = true;
            section = WpctlSection::AudioOther;
            stream_indent = None;
            continue;
        }
        if matches!(trimmed, "Video" | "Settings") {
            in_audio = false;
            section = WpctlSection::None;
            stream_indent = None;
            continue;
        }
        if !in_audio {
            continue;
        }

        let cleaned = strip_tree_prefix(trimmed);
        if cleaned.is_empty() {
            continue;
        }
        if cleaned == "Sinks:" {
            section = WpctlSection::AudioSinks;
            stream_indent = None;
            continue;
        }
        if cleaned == "Streams:" {
            section = WpctlSection::AudioStreams;
            stream_indent = None;
            continue;
        }
        if cleaned.ends_with(':') {
            section = WpctlSection::AudioOther;
            stream_indent = None;
            continue;
        }

        match section {
            WpctlSection::AudioSinks => {
                if let Some((is_default, id, label, volume, muted)) = parse_wpctl_node_line(cleaned)
                {
                    let description = label.trim().to_string();
                    let name = format!("sink.{id}");
                    outputs.push(AudioOutput {
                        id,
                        name,
                        description,
                        is_default,
                        volume,
                        muted,
                    });
                }
            }
            WpctlSection::AudioStreams => {
                if cleaned.contains('>') || cleaned.contains('<') {
                    continue;
                }
                let indent = line_node_indent(line);
                if stream_indent.is_some_and(|base| indent > base + 1) {
                    continue;
                }
                if let Some((_, id, label, volume, muted)) = parse_wpctl_node_line(cleaned) {
                    if is_wpctl_port_label(label) {
                        continue;
                    }
                    let (app_name, media_name) = split_stream_label(label);
                    if app_name.is_empty() {
                        continue;
                    }
                    stream_indent.get_or_insert(indent);
                    let icon = infer_icon_name(&app_name);
                    streams.push(AudioStream {
                        id,
                        app_name,
                        media_name,
                        volume,
                        muted,
                        icon,
                    });
                }
            }
            WpctlSection::None | WpctlSection::AudioOther => {}
        }
    }

    (streams, outputs)
}

fn line_node_indent(line: &str) -> usize {
    line.chars()
        .take_while(|ch| matches!(ch, '│' | '├' | '└' | '─' | '|' | '+' | '-' | ' ' | '\t'))
        .count()
}

fn is_wpctl_port_label(label: &str) -> bool {
    let trimmed = label.trim();
    trimmed.starts_with("monitor_")
        || trimmed.starts_with("output_")
        || trimmed.starts_with("input_")
}

fn strip_tree_prefix(input: &str) -> &str {
    input.trim_start_matches(|ch: char| {
        matches!(ch, '│' | '├' | '└' | '─' | '|' | '+' | '-' | ' ' | '\t')
    })
}

fn parse_wpctl_node_line(cleaned: &str) -> Option<(bool, u64, &str, f64, bool)> {
    let (is_default, after_star) = match cleaned.strip_prefix('*') {
        Some(rest) => (true, rest.trim_start()),
        None => (false, cleaned),
    };
    let dot_idx = after_star.find('.')?;
    let id_part = after_star[..dot_idx].trim();
    if id_part.is_empty() || !id_part.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let id = id_part.parse::<u64>().ok()?;
    let remainder = after_star[dot_idx + 1..].trim();
    let (label, volume, muted) = extract_inline_volume(remainder);
    if label.is_empty() {
        return None;
    }
    Some((is_default, id, label, volume, muted))
}

fn extract_inline_volume(input: &str) -> (&str, f64, bool) {
    if let Some(start) = input.rfind("[vol:") {
        if let Some(end_rel) = input[start..].find(']') {
            let bracket = &input[start + 5..start + end_rel];
            let muted = bracket.contains("MUTED");
            let vol = bracket
                .split_whitespace()
                .next()
                .and_then(|s| s.parse::<f64>().ok())
                .map(clamp_audio_volume)
                .unwrap_or(1.0);
            let label = input[..start].trim();
            return (label, vol, muted);
        }
    }
    (input.trim(), 1.0, false)
}

fn split_stream_label(label: &str) -> (String, String) {
    if let Some((app, media)) = label.split_once(" - ") {
        return (app.trim().to_string(), media.trim().to_string());
    }
    if let Some((app, media)) = label.split_once(": ") {
        return (app.trim().to_string(), media.trim().to_string());
    }
    (label.trim().to_string(), String::new())
}

fn infer_icon_name(app_name: &str) -> Option<String> {
    let slug: String = app_name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .map(|c| c.to_ascii_lowercase())
        .collect();
    if slug.is_empty() {
        None
    } else {
        Some(slug)
    }
}

pub fn encode_audio_stream(stream: &AudioStream) -> JsonValue {
    let mut map = BTreeMap::new();
    map.insert("id".to_string(), JsonValue::Number(stream.id as f64));
    map.insert(
        "appName".to_string(),
        JsonValue::String(stream.app_name.clone()),
    );
    map.insert(
        "mediaName".to_string(),
        JsonValue::String(stream.media_name.clone()),
    );
    map.insert(
        "volume".to_string(),
        JsonValue::Number(clamp_audio_volume(stream.volume)),
    );
    map.insert("muted".to_string(), JsonValue::Bool(stream.muted));
    if let Some(icon) = &stream.icon {
        map.insert("icon".to_string(), JsonValue::String(icon.clone()));
    }
    JsonValue::Object(map)
}

pub fn encode_audio_output(output: &AudioOutput) -> JsonValue {
    let mut map = BTreeMap::new();
    map.insert("id".to_string(), JsonValue::Number(output.id as f64));
    map.insert("name".to_string(), JsonValue::String(output.name.clone()));
    map.insert(
        "description".to_string(),
        JsonValue::String(output.description.clone()),
    );
    map.insert("isDefault".to_string(), JsonValue::Bool(output.is_default));
    map.insert(
        "volume".to_string(),
        JsonValue::Number(clamp_audio_volume(output.volume)),
    );
    map.insert("muted".to_string(), JsonValue::Bool(output.muted));
    JsonValue::Object(map)
}

#[derive(Debug, Default)]
struct InMemoryAudioState {
    streams: Vec<AudioStream>,
    outputs: Vec<AudioOutput>,
    set_volume_calls: usize,
}

#[derive(Debug, Default)]
pub struct InMemoryAudioBackend {
    state: Mutex<InMemoryAudioState>,
}

impl InMemoryAudioBackend {
    pub fn new(streams: Vec<AudioStream>, outputs: Vec<AudioOutput>) -> Self {
        Self {
            state: Mutex::new(InMemoryAudioState {
                streams,
                outputs,
                set_volume_calls: 0,
            }),
        }
    }

    pub fn set_volume_call_count(&self) -> usize {
        self.state.lock().map(|g| g.set_volume_calls).unwrap_or(0)
    }
}

impl AudioBackend for InMemoryAudioBackend {
    fn list_streams(&self) -> Result<Vec<AudioStream>, ProtocolError> {
        let guard = self.state.lock().map_err(|_| {
            ProtocolError::new(IpcErrorCode::InternalError, "audio state lock poisoned")
        })?;
        Ok(guard.streams.clone())
    }

    fn set_stream_volume(&self, stream_id: u64, volume: f64) -> Result<f64, ProtocolError> {
        let mut guard = self.state.lock().map_err(|_| {
            ProtocolError::new(IpcErrorCode::InternalError, "audio state lock poisoned")
        })?;
        let clamped = clamp_audio_volume(volume);
        let Some(stream) = guard.streams.iter_mut().find(|s| s.id == stream_id) else {
            return Err(ProtocolError::new(
                IpcErrorCode::NotFound,
                format!("Stream id {stream_id} not found"),
            ));
        };
        stream.volume = clamped;
        guard.set_volume_calls += 1;
        Ok(clamped)
    }

    fn set_stream_muted(&self, stream_id: u64, muted: bool) -> Result<bool, ProtocolError> {
        let mut guard = self.state.lock().map_err(|_| {
            ProtocolError::new(IpcErrorCode::InternalError, "audio state lock poisoned")
        })?;
        let Some(stream) = guard.streams.iter_mut().find(|s| s.id == stream_id) else {
            return Err(ProtocolError::new(
                IpcErrorCode::NotFound,
                format!("Stream id {stream_id} not found"),
            ));
        };
        stream.muted = muted;
        Ok(muted)
    }

    fn list_outputs(&self) -> Result<Vec<AudioOutput>, ProtocolError> {
        let guard = self.state.lock().map_err(|_| {
            ProtocolError::new(IpcErrorCode::InternalError, "audio state lock poisoned")
        })?;
        Ok(guard.outputs.clone())
    }

    fn set_default_output(&self, output_id: u64) -> Result<(), ProtocolError> {
        let mut guard = self.state.lock().map_err(|_| {
            ProtocolError::new(IpcErrorCode::InternalError, "audio state lock poisoned")
        })?;
        if !guard.outputs.iter().any(|o| o.id == output_id) {
            return Err(ProtocolError::new(
                IpcErrorCode::NotFound,
                format!("Output id {output_id} not found"),
            ));
        }
        for output in &mut guard.outputs {
            output.is_default = output.id == output_id;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE_WPCTL_STATUS: &str = "\
PipeWire 'pipewire-0' [1.2.7]

Audio
 ├─ Devices:
 │      44. Built-in Audio [alsa]
 │
 ├─ Sinks:
 │  *   47. Built-in Audio Analog Stereo         [vol: 0.72]
 │      52. WH-1000XM5                           [vol: 1.45 MUTED]
 │
 ├─ Sources:
 │  *   48. Built-in Mic                         [vol: 0.90]
 │
 └─ Streams:
        63. Firefox - Lo-Fi Radio                [vol: 0.85]
             71. output_FL       > Built-in Audio:playback_FL [active]
        64. Spotify                              [vol: 2.50 MUTED]

Video
 ├─ Devices:
 │      80. Integrated Camera
";

    #[test]
    fn parses_wpctl_status_sinks_and_streams() {
        let (streams, outputs) = parse_wpctl_status(SAMPLE_WPCTL_STATUS);
        assert_eq!(outputs.len(), 2);
        assert_eq!(outputs[0].id, 47);
        assert!(outputs[0].is_default);
        assert!((outputs[0].volume - 0.72).abs() < 1e-6);
        assert!(!outputs[0].muted);

        assert_eq!(outputs[1].id, 52);
        assert!(!outputs[1].is_default);
        assert!((outputs[1].volume - 1.45).abs() < 1e-6);
        assert!(outputs[1].muted);

        assert_eq!(streams.len(), 2);
        assert_eq!(streams[0].id, 63);
        assert_eq!(streams[0].app_name, "Firefox");
        assert_eq!(streams[0].media_name, "Lo-Fi Radio");
        assert!((streams[0].volume - 0.85).abs() < 1e-6);
        assert!(!streams[0].muted);

        assert_eq!(streams[1].id, 64);
        assert_eq!(streams[1].app_name, "Spotify");
        assert_eq!(streams[1].volume, 2.0);
        assert!(streams[1].muted);
    }

    #[test]
    fn parses_wpctl_get_volume_output() {
        assert_eq!(parse_wpctl_volume("Volume: 0.85"), Some((0.85, false)));
        assert_eq!(
            parse_wpctl_volume("Volume: 1.50 [MUTED]"),
            Some((1.50, true))
        );
        assert_eq!(parse_wpctl_volume("Volume: 3.10"), Some((2.0, false)));
        assert_eq!(parse_wpctl_volume("invalid"), None);
    }

    #[test]
    fn enforces_volume_clamp_and_deadband() {
        let backend = Arc::new(InMemoryAudioBackend::new(
            vec![AudioStream {
                id: 42,
                app_name: "Firefox".to_string(),
                media_name: "Radio".to_string(),
                volume: 0.85,
                muted: false,
                icon: Some("firefox".to_string()),
            }],
            vec![AudioOutput {
                id: 7,
                name: "sink.7".to_string(),
                description: "Speakers".to_string(),
                is_default: true,
                volume: 0.7,
                muted: false,
            }],
        ));
        let service = AudioService::new(backend.clone());

        let unchanged = service.set_stream_volume(42, 0.853).unwrap();
        assert!((unchanged - 0.85).abs() < 1e-6);
        assert_eq!(backend.set_volume_call_count(), 0);

        let updated = service.set_stream_volume(42, 1.25).unwrap();
        assert!((updated - 1.25).abs() < 1e-6);
        assert_eq!(backend.set_volume_call_count(), 1);

        let clamped_high = service.set_stream_volume(42, 5.0).unwrap();
        assert_eq!(clamped_high, 2.0);
        let clamped_low = service.set_stream_volume(42, -0.5).unwrap();
        assert_eq!(clamped_low, 0.0);
    }

    #[test]
    fn filters_pipewire_1_6_2_stream_child_ports() {
        let sample = "\
PipeWire 'pipewire-0' [1.6.2]

Audio
 ├─ Sinks:
 │  *   47. Built-in Audio Analog Stereo         [vol: 0.72]
 │
 └─ Streams:
        85. GNOME Settings
             71. monitor_FL
             79. monitor_FR
             87. input_FL        < Built-in Audio Analog Stereo:monitor_FL [active]
             88. input_FR        < Built-in Audio Analog Stereo:monitor_FR [active]
        63. Firefox - Lo-Fi Radio                [vol: 0.85]
             72. output_FL       > Built-in Audio:playback_FL [active]

Video
 ├─ Devices:
 │      80. Integrated Camera
";
        let (streams, outputs) = parse_wpctl_status(sample);
        assert_eq!(outputs.len(), 1);
        assert_eq!(streams.len(), 2);
        assert_eq!(streams[0].id, 85);
        assert_eq!(streams[0].app_name, "GNOME Settings");
        assert_eq!(streams[1].id, 63);
        assert_eq!(streams[1].app_name, "Firefox");
        assert_eq!(streams[1].media_name, "Lo-Fi Radio");
        assert!(streams
            .iter()
            .all(|s| !matches!(s.id, 71 | 72 | 79 | 87 | 88)));
    }
}
