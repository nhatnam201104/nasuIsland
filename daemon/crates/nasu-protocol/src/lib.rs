pub mod json;

use std::collections::BTreeMap;
use std::fmt;

use crate::json::{parse_json, serialize_json, JsonValue};

pub const IPC_PROTOCOL_VERSION: &str = "1.0";
pub const IPC_SOCKET_FILENAME: &str = "nasu-island.sock";
pub const FFT_BAND_COUNT: usize = 16;
pub const AUDIO_VOLUME_MIN: f64 = 0.0;
pub const AUDIO_VOLUME_MAX: f64 = 2.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum StreamChannel {
    Fft,
    Pulse,
    Media,
    Audio,
    Battery,
    Bluetooth,
    Downloads,
}

impl StreamChannel {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Fft => "fft",
            Self::Pulse => "pulse",
            Self::Media => "media",
            Self::Audio => "audio",
            Self::Battery => "battery",
            Self::Bluetooth => "bluetooth",
            Self::Downloads => "downloads",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "fft" => Some(Self::Fft),
            "pulse" => Some(Self::Pulse),
            "media" => Some(Self::Media),
            "audio" => Some(Self::Audio),
            "battery" => Some(Self::Battery),
            "bluetooth" => Some(Self::Bluetooth),
            "downloads" => Some(Self::Downloads),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IpcErrorCode {
    InvalidFrame,
    UnsupportedVersion,
    UnknownMethod,
    InvalidParams,
    NotFound,
    Unavailable,
    InternalError,
}

impl IpcErrorCode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::InvalidFrame => "INVALID_FRAME",
            Self::UnsupportedVersion => "UNSUPPORTED_VERSION",
            Self::UnknownMethod => "UNKNOWN_METHOD",
            Self::InvalidParams => "INVALID_PARAMS",
            Self::NotFound => "NOT_FOUND",
            Self::Unavailable => "UNAVAILABLE",
            Self::InternalError => "INTERNAL_ERROR",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "INVALID_FRAME" => Some(Self::InvalidFrame),
            "UNSUPPORTED_VERSION" => Some(Self::UnsupportedVersion),
            "UNKNOWN_METHOD" => Some(Self::UnknownMethod),
            "INVALID_PARAMS" => Some(Self::InvalidParams),
            "NOT_FOUND" => Some(Self::NotFound),
            "UNAVAILABLE" => Some(Self::Unavailable),
            "INTERNAL_ERROR" => Some(Self::InternalError),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProtocolError {
    pub code: IpcErrorCode,
    pub message: String,
}

impl ProtocolError {
    pub fn new(code: IpcErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }
}

impl fmt::Display for ProtocolError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.code.as_str(), self.message)
    }
}

impl std::error::Error for ProtocolError {}

#[derive(Debug, Clone, PartialEq)]
pub struct AudioStream {
    pub id: u64,
    pub app_name: String,
    pub media_name: String,
    pub volume: f64,
    pub muted: bool,
    pub icon: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct AudioOutput {
    pub id: u64,
    pub name: String,
    pub description: String,
    pub is_default: bool,
    pub volume: f64,
    pub muted: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MediaAction {
    Play,
    Pause,
    PlayPause,
    Next,
    Previous,
}

impl MediaAction {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Play => "play",
            Self::Pause => "pause",
            Self::PlayPause => "playPause",
            Self::Next => "next",
            Self::Previous => "previous",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "play" => Some(Self::Play),
            "pause" => Some(Self::Pause),
            "playPause" => Some(Self::PlayPause),
            "next" => Some(Self::Next),
            "previous" => Some(Self::Previous),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlaybackStatus {
    Playing,
    Paused,
    Stopped,
}

impl PlaybackStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Playing => "playing",
            Self::Paused => "paused",
            Self::Stopped => "stopped",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "playing" => Some(Self::Playing),
            "paused" => Some(Self::Paused),
            "stopped" => Some(Self::Stopped),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MediaPlayerState {
    pub player_id: String,
    pub identity: String,
    pub playback_status: PlaybackStatus,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub art_url: Option<String>,
    pub position_ms: u64,
    pub duration_ms: u64,
    pub can_control: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct FftFrame {
    pub timestamp_ms: u64,
    pub bands: [f64; FFT_BAND_COUNT],
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LyricsLine {
    pub time_ms: u64,
    pub text: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LyricsSource {
    Lrclib,
    Cache,
    None,
}

impl LyricsSource {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Lrclib => "lrclib",
            Self::Cache => "cache",
            Self::None => "none",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "lrclib" => Some(Self::Lrclib),
            "cache" => Some(Self::Cache),
            "none" => Some(Self::None),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LyricsResponse {
    pub synced_lines: Vec<LyricsLine>,
    pub plain_lyrics: Option<String>,
    pub source: LyricsSource,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BatteryChargeState {
    Charging,
    Discharging,
    Full,
    PendingCharge,
    PendingDischarge,
    Unknown,
}

impl BatteryChargeState {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Charging => "charging",
            Self::Discharging => "discharging",
            Self::Full => "full",
            Self::PendingCharge => "pending-charge",
            Self::PendingDischarge => "pending-discharge",
            Self::Unknown => "unknown",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "charging" => Some(Self::Charging),
            "discharging" => Some(Self::Discharging),
            "full" => Some(Self::Full),
            "pending-charge" => Some(Self::PendingCharge),
            "pending-discharge" => Some(Self::PendingDischarge),
            "unknown" => Some(Self::Unknown),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct BatteryState {
    pub percentage: f64,
    pub state: BatteryChargeState,
    pub low_sticky: bool,
    pub time_to_empty_sec: Option<u64>,
    pub time_to_full_sec: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BluetoothDevice {
    pub address: String,
    pub name: String,
    pub connected: bool,
    pub battery_percent: Option<u8>,
    pub icon: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct PulseSample {
    pub timestamp_ms: u64,
    pub cpu_percent: f64,
    pub ram_used_mb: u64,
    pub ram_total_mb: u64,
    pub gpu_percent: Option<f64>,
    pub net_rx_bps: u64,
    pub net_tx_bps: u64,
    pub power_watts: Option<f64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DownloadStatus {
    Active,
    Completed,
    Failed,
    Paused,
}

impl DownloadStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Active => "active",
            Self::Completed => "completed",
            Self::Failed => "failed",
            Self::Paused => "paused",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "active" => Some(Self::Active),
            "completed" => Some(Self::Completed),
            "failed" => Some(Self::Failed),
            "paused" => Some(Self::Paused),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DownloadItem {
    pub id: String,
    pub file_name: String,
    pub path: String,
    pub bytes_received: u64,
    pub bytes_total: Option<u64>,
    pub status: DownloadStatus,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq)]
pub enum RequestMethod {
    DaemonPing,
    StreamSubscribe {
        channel: StreamChannel,
    },
    StreamUnsubscribe {
        channel: StreamChannel,
    },
    AudioListStreams,
    AudioSetStreamVolume {
        stream_id: u64,
        volume: f64,
    },
    AudioSetStreamMuted {
        stream_id: u64,
        muted: bool,
    },
    AudioListOutputs,
    AudioSetDefaultOutput {
        output_id: u64,
    },
    MediaListPlayers,
    MediaControl {
        player_id: String,
        action: MediaAction,
    },
    MediaSeek {
        player_id: String,
        position_ms: u64,
    },
    LyricsGet {
        artist: String,
        title: String,
        album: Option<String>,
        duration_sec: Option<u64>,
    },
    BatteryGetState,
    BluetoothListDevices,
    PulseGetSnapshot,
    DownloadsList,
    TrayCompressZip {
        paths: Vec<String>,
        output_path: String,
    },
    TrayOpenPath {
        path: String,
    },
}

#[derive(Debug, Clone, PartialEq)]
pub struct IpcRequest {
    pub id: String,
    pub method: RequestMethod,
}

#[derive(Debug, Clone, PartialEq)]
pub enum IpcResponse {
    Ok {
        id: String,
        result: BTreeMap<String, JsonValue>,
    },
    Err {
        id: String,
        error: ProtocolError,
    },
}

#[derive(Debug, Clone, PartialEq)]
pub enum IpcEvent {
    AudioChanged {
        streams: Vec<AudioStream>,
        outputs: Vec<AudioOutput>,
    },
    MediaState(MediaPlayerState),
    FftFrame(FftFrame),
    BatteryState(BatteryState),
    BluetoothEvent(BluetoothDevice),
    PulseSample(PulseSample),
    DownloadsUpdate {
        items: Vec<DownloadItem>,
    },
}

#[derive(Debug, Clone, PartialEq)]
pub enum IpcMessage {
    Request(IpcRequest),
    Response(IpcResponse),
    Event(IpcEvent),
}

pub fn clamp_audio_volume(volume: f64) -> f64 {
    if !volume.is_finite() {
        return AUDIO_VOLUME_MIN;
    }
    volume.clamp(AUDIO_VOLUME_MIN, AUDIO_VOLUME_MAX)
}

pub fn resolve_default_socket_path(xdg_runtime_dir: Option<&str>) -> String {
    let base = xdg_runtime_dir
        .map(str::trim)
        .filter(|dir| !dir.is_empty())
        .unwrap_or("/tmp")
        .trim_end_matches('/');
    format!("{base}/{IPC_SOCKET_FILENAME}")
}

pub fn decode_ndjson_line(line: &str) -> Result<IpcMessage, ProtocolError> {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return Err(ProtocolError::new(
            IpcErrorCode::InvalidFrame,
            "NDJSON frame must not be empty",
        ));
    }
    let parsed = parse_json(trimmed)
        .map_err(|err| ProtocolError::new(IpcErrorCode::InvalidFrame, err.to_string()))?;
    decode_message_value(&parsed)
}

pub fn encode_ndjson_line(message: &IpcMessage) -> String {
    let mut line = serialize_json(&encode_message_value(message));
    line.push('\n');
    line
}

pub fn decode_message_value(value: &JsonValue) -> Result<IpcMessage, ProtocolError> {
    let map = expect_object(value, "IPC envelope")?;
    let version = req_string(map, "protocolVersion")?;
    if version != IPC_PROTOCOL_VERSION {
        return Err(ProtocolError::new(
            IpcErrorCode::UnsupportedVersion,
            format!("unsupported protocolVersion: {version}"),
        ));
    }
    let kind = req_string(map, "kind")?;
    match kind {
        "request" => decode_request(map).map(IpcMessage::Request),
        "response" => decode_response(map).map(IpcMessage::Response),
        "event" => decode_event(map).map(IpcMessage::Event),
        other => Err(ProtocolError::new(
            IpcErrorCode::InvalidFrame,
            format!("unknown IPC envelope kind: {other}"),
        )),
    }
}

pub fn encode_message_value(message: &IpcMessage) -> JsonValue {
    let mut map = BTreeMap::new();
    map.insert(
        "protocolVersion".to_string(),
        JsonValue::String(IPC_PROTOCOL_VERSION.to_string()),
    );
    match message {
        IpcMessage::Request(req) => {
            map.insert("kind".to_string(), JsonValue::String("request".to_string()));
            map.insert("id".to_string(), JsonValue::String(req.id.clone()));
            let (method_name, params) = encode_request_method(&req.method);
            map.insert(
                "method".to_string(),
                JsonValue::String(method_name.to_string()),
            );
            map.insert("params".to_string(), JsonValue::Object(params));
        }
        IpcMessage::Response(resp) => {
            map.insert(
                "kind".to_string(),
                JsonValue::String("response".to_string()),
            );
            match resp {
                IpcResponse::Ok { id, result } => {
                    map.insert("id".to_string(), JsonValue::String(id.clone()));
                    map.insert("ok".to_string(), JsonValue::Bool(true));
                    map.insert("result".to_string(), JsonValue::Object(result.clone()));
                }
                IpcResponse::Err { id, error } => {
                    map.insert("id".to_string(), JsonValue::String(id.clone()));
                    map.insert("ok".to_string(), JsonValue::Bool(false));
                    let mut err_obj = BTreeMap::new();
                    err_obj.insert(
                        "code".to_string(),
                        JsonValue::String(error.code.as_str().to_string()),
                    );
                    err_obj.insert(
                        "message".to_string(),
                        JsonValue::String(error.message.clone()),
                    );
                    map.insert("error".to_string(), JsonValue::Object(err_obj));
                }
            }
        }
        IpcMessage::Event(event) => {
            map.insert("kind".to_string(), JsonValue::String("event".to_string()));
            let (event_name, payload) = encode_event_payload(event);
            map.insert(
                "event".to_string(),
                JsonValue::String(event_name.to_string()),
            );
            map.insert("payload".to_string(), JsonValue::Object(payload));
        }
    }
    JsonValue::Object(map)
}

fn decode_request(map: &BTreeMap<String, JsonValue>) -> Result<IpcRequest, ProtocolError> {
    check_keys(
        map,
        &["protocolVersion", "kind", "id", "method", "params"],
        "RequestEnvelope",
    )?;
    let id = req_non_empty_string(map, "id")?.to_string();
    let method_name = req_string(map, "method")?;
    let params = expect_object(
        map.get("params")
            .ok_or_else(|| invalid_params("missing request.params"))?,
        "request.params",
    )?;

    let method = match method_name {
        "daemon.ping" => {
            check_keys(params, &[], "daemon.ping.params")?;
            RequestMethod::DaemonPing
        }
        "stream.subscribe" => {
            check_keys(params, &["channel"], "stream.subscribe.params")?;
            let raw = req_string(params, "channel")?;
            let channel = StreamChannel::parse(raw)
                .ok_or_else(|| invalid_params(&format!("invalid channel: {raw}")))?;
            RequestMethod::StreamSubscribe { channel }
        }
        "stream.unsubscribe" => {
            check_keys(params, &["channel"], "stream.unsubscribe.params")?;
            let raw = req_string(params, "channel")?;
            let channel = StreamChannel::parse(raw)
                .ok_or_else(|| invalid_params(&format!("invalid channel: {raw}")))?;
            RequestMethod::StreamUnsubscribe { channel }
        }
        "audio.listStreams" => {
            check_keys(params, &[], "audio.listStreams.params")?;
            RequestMethod::AudioListStreams
        }
        "audio.setStreamVolume" => {
            check_keys(
                params,
                &["streamId", "volume"],
                "audio.setStreamVolume.params",
            )?;
            let stream_id = req_u64(params, "streamId")?;
            let volume = req_f64_range(params, "volume", AUDIO_VOLUME_MIN, AUDIO_VOLUME_MAX)?;
            RequestMethod::AudioSetStreamVolume { stream_id, volume }
        }
        "audio.setStreamMuted" => {
            check_keys(
                params,
                &["streamId", "muted"],
                "audio.setStreamMuted.params",
            )?;
            let stream_id = req_u64(params, "streamId")?;
            let muted = req_bool(params, "muted")?;
            RequestMethod::AudioSetStreamMuted { stream_id, muted }
        }
        "audio.listOutputs" => {
            check_keys(params, &[], "audio.listOutputs.params")?;
            RequestMethod::AudioListOutputs
        }
        "audio.setDefaultOutput" => {
            check_keys(params, &["outputId"], "audio.setDefaultOutput.params")?;
            let output_id = req_u64(params, "outputId")?;
            RequestMethod::AudioSetDefaultOutput { output_id }
        }
        "media.listPlayers" => {
            check_keys(params, &[], "media.listPlayers.params")?;
            RequestMethod::MediaListPlayers
        }
        "media.control" => {
            check_keys(params, &["playerId", "action"], "media.control.params")?;
            let player_id = req_non_empty_string(params, "playerId")?.to_string();
            let raw_action = req_string(params, "action")?;
            let action = MediaAction::parse(raw_action)
                .ok_or_else(|| invalid_params(&format!("invalid media action: {raw_action}")))?;
            RequestMethod::MediaControl { player_id, action }
        }
        "media.seek" => {
            check_keys(params, &["playerId", "positionMs"], "media.seek.params")?;
            let player_id = req_non_empty_string(params, "playerId")?.to_string();
            let position_ms = req_u64(params, "positionMs")?;
            RequestMethod::MediaSeek {
                player_id,
                position_ms,
            }
        }
        "lyrics.get" => {
            check_keys(
                params,
                &["artist", "title", "album", "durationSec"],
                "lyrics.get.params",
            )?;
            let artist = req_non_empty_string(params, "artist")?.to_string();
            let title = req_non_empty_string(params, "title")?.to_string();
            let album = opt_string(params, "album")?.map(str::to_string);
            let duration_sec = opt_u64(params, "durationSec")?;
            RequestMethod::LyricsGet {
                artist,
                title,
                album,
                duration_sec,
            }
        }
        "battery.getState" => {
            check_keys(params, &[], "battery.getState.params")?;
            RequestMethod::BatteryGetState
        }
        "bluetooth.listDevices" => {
            check_keys(params, &[], "bluetooth.listDevices.params")?;
            RequestMethod::BluetoothListDevices
        }
        "pulse.getSnapshot" => {
            check_keys(params, &[], "pulse.getSnapshot.params")?;
            RequestMethod::PulseGetSnapshot
        }
        "downloads.list" => {
            check_keys(params, &[], "downloads.list.params")?;
            RequestMethod::DownloadsList
        }
        "tray.compressZip" => {
            check_keys(params, &["paths", "outputPath"], "tray.compressZip.params")?;
            let arr = expect_array(
                params
                    .get("paths")
                    .ok_or_else(|| invalid_params("missing paths"))?,
                "tray.compressZip.paths",
            )?;
            if arr.is_empty() {
                return Err(invalid_params("tray.compressZip.paths must not be empty"));
            }
            let mut paths = Vec::with_capacity(arr.len());
            for item in arr {
                let path_str = match item {
                    JsonValue::String(s) if !s.is_empty() => s.clone(),
                    _ => {
                        return Err(invalid_params(
                            "tray.compressZip.paths entries must be non-empty strings",
                        ));
                    }
                };
                paths.push(path_str);
            }
            let output_path = req_non_empty_string(params, "outputPath")?.to_string();
            RequestMethod::TrayCompressZip { paths, output_path }
        }
        "tray.openPath" => {
            check_keys(params, &["path"], "tray.openPath.params")?;
            let path = req_non_empty_string(params, "path")?.to_string();
            RequestMethod::TrayOpenPath { path }
        }
        other => {
            return Err(ProtocolError::new(
                IpcErrorCode::UnknownMethod,
                format!("unknown IPC method: {other}"),
            ));
        }
    };

    Ok(IpcRequest { id, method })
}

fn decode_response(map: &BTreeMap<String, JsonValue>) -> Result<IpcResponse, ProtocolError> {
    let id = req_non_empty_string(map, "id")?.to_string();
    let ok = req_bool(map, "ok")?;
    if ok {
        check_keys(
            map,
            &["protocolVersion", "kind", "id", "ok", "result"],
            "SuccessResponseEnvelope",
        )?;
        let result = expect_object(
            map.get("result")
                .ok_or_else(|| invalid_params("missing response.result"))?,
            "response.result",
        )?;
        if let Some(JsonValue::String(kind)) = result.get("kind") {
            if kind == "lyrics.response" {
                let _ = decode_lyrics_response(result)?;
            }
        }
        Ok(IpcResponse::Ok {
            id,
            result: result.clone(),
        })
    } else {
        check_keys(
            map,
            &["protocolVersion", "kind", "id", "ok", "error"],
            "ErrorResponseEnvelope",
        )?;
        let err_obj = expect_object(
            map.get("error")
                .ok_or_else(|| invalid_params("missing response.error"))?,
            "response.error",
        )?;
        check_keys(err_obj, &["code", "message"], "IpcError")?;
        let raw_code = req_string(err_obj, "code")?;
        let code = IpcErrorCode::parse(raw_code)
            .ok_or_else(|| invalid_params(&format!("invalid error code: {raw_code}")))?;
        let message = req_non_empty_string(err_obj, "message")?.to_string();
        Ok(IpcResponse::Err {
            id,
            error: ProtocolError { code, message },
        })
    }
}

fn decode_event(map: &BTreeMap<String, JsonValue>) -> Result<IpcEvent, ProtocolError> {
    check_keys(
        map,
        &["protocolVersion", "kind", "event", "payload"],
        "EventEnvelope",
    )?;
    let event_name = req_string(map, "event")?;
    let payload = expect_object(
        map.get("payload")
            .ok_or_else(|| invalid_params("missing event.payload"))?,
        "event.payload",
    )?;

    match event_name {
        "audio.changed" => {
            check_keys(payload, &["streams", "outputs"], "audio.changed.payload")?;
            let streams_arr = expect_array(
                payload
                    .get("streams")
                    .ok_or_else(|| invalid_params("missing streams"))?,
                "audio.changed.streams",
            )?;
            let outputs_arr = expect_array(
                payload
                    .get("outputs")
                    .ok_or_else(|| invalid_params("missing outputs"))?,
                "audio.changed.outputs",
            )?;
            let mut streams = Vec::with_capacity(streams_arr.len());
            for item in streams_arr {
                streams.push(decode_audio_stream(item)?);
            }
            let mut outputs = Vec::with_capacity(outputs_arr.len());
            for item in outputs_arr {
                outputs.push(decode_audio_output(item)?);
            }
            Ok(IpcEvent::AudioChanged { streams, outputs })
        }
        "media.state" => decode_media_player_state(payload).map(IpcEvent::MediaState),
        "fft.frame" => decode_fft_frame(payload).map(IpcEvent::FftFrame),
        "battery.state" => decode_battery_state(payload).map(IpcEvent::BatteryState),
        "bluetooth.event" => decode_bluetooth_device(payload).map(IpcEvent::BluetoothEvent),
        "pulse.sample" => decode_pulse_sample(payload).map(IpcEvent::PulseSample),
        "downloads.update" => {
            check_keys(payload, &["items"], "downloads.update.payload")?;
            let items_arr = expect_array(
                payload
                    .get("items")
                    .ok_or_else(|| invalid_params("missing items"))?,
                "downloads.update.items",
            )?;
            let mut items = Vec::with_capacity(items_arr.len());
            for item in items_arr {
                items.push(decode_download_item(item)?);
            }
            Ok(IpcEvent::DownloadsUpdate { items })
        }
        other => Err(invalid_params(&format!("unknown event name: {other}"))),
    }
}

fn decode_audio_stream(value: &JsonValue) -> Result<AudioStream, ProtocolError> {
    let map = expect_object(value, "AudioStream")?;
    check_keys(
        map,
        &["id", "appName", "mediaName", "volume", "muted", "icon"],
        "AudioStream",
    )?;
    Ok(AudioStream {
        id: req_u64(map, "id")?,
        app_name: req_non_empty_string(map, "appName")?.to_string(),
        media_name: req_string(map, "mediaName")?.to_string(),
        volume: req_f64_range(map, "volume", AUDIO_VOLUME_MIN, AUDIO_VOLUME_MAX)?,
        muted: req_bool(map, "muted")?,
        icon: opt_string(map, "icon")?.map(str::to_string),
    })
}

fn decode_audio_output(value: &JsonValue) -> Result<AudioOutput, ProtocolError> {
    let map = expect_object(value, "AudioOutput")?;
    check_keys(
        map,
        &["id", "name", "description", "isDefault", "volume", "muted"],
        "AudioOutput",
    )?;
    Ok(AudioOutput {
        id: req_u64(map, "id")?,
        name: req_non_empty_string(map, "name")?.to_string(),
        description: req_string(map, "description")?.to_string(),
        is_default: req_bool(map, "isDefault")?,
        volume: req_f64_range(map, "volume", AUDIO_VOLUME_MIN, AUDIO_VOLUME_MAX)?,
        muted: req_bool(map, "muted")?,
    })
}

fn decode_media_player_state(
    map: &BTreeMap<String, JsonValue>,
) -> Result<MediaPlayerState, ProtocolError> {
    check_keys(
        map,
        &[
            "playerId",
            "identity",
            "playbackStatus",
            "title",
            "artist",
            "album",
            "artUrl",
            "positionMs",
            "durationMs",
            "canControl",
        ],
        "MediaPlayerState",
    )?;
    let raw_status = req_string(map, "playbackStatus")?;
    let playback_status = PlaybackStatus::parse(raw_status)
        .ok_or_else(|| invalid_params(&format!("invalid playbackStatus: {raw_status}")))?;
    Ok(MediaPlayerState {
        player_id: req_non_empty_string(map, "playerId")?.to_string(),
        identity: req_non_empty_string(map, "identity")?.to_string(),
        playback_status,
        title: req_string(map, "title")?.to_string(),
        artist: req_string(map, "artist")?.to_string(),
        album: req_string(map, "album")?.to_string(),
        art_url: opt_string(map, "artUrl")?.map(str::to_string),
        position_ms: req_u64(map, "positionMs")?,
        duration_ms: req_u64(map, "durationMs")?,
        can_control: req_bool(map, "canControl")?,
    })
}

fn decode_fft_frame(map: &BTreeMap<String, JsonValue>) -> Result<FftFrame, ProtocolError> {
    check_keys(map, &["timestampMs", "bands"], "FftFrame")?;
    let arr = expect_array(
        map.get("bands")
            .ok_or_else(|| invalid_params("missing bands"))?,
        "FftFrame.bands",
    )?;
    if arr.len() != FFT_BAND_COUNT {
        return Err(invalid_params(&format!(
            "FftFrame.bands must have exactly {FFT_BAND_COUNT} elements"
        )));
    }
    let mut bands = [0.0; FFT_BAND_COUNT];
    for (idx, item) in arr.iter().enumerate() {
        let JsonValue::Number(v) = item else {
            return Err(invalid_params("FftFrame.bands must contain numbers"));
        };
        if !v.is_finite() || !(0.0..=1.0).contains(v) {
            return Err(invalid_params(
                "FftFrame.bands values must be in [0.0, 1.0]",
            ));
        }
        bands[idx] = *v;
    }
    Ok(FftFrame {
        timestamp_ms: req_u64(map, "timestampMs")?,
        bands,
    })
}

pub fn decode_lyrics_response(
    map: &BTreeMap<String, JsonValue>,
) -> Result<LyricsResponse, ProtocolError> {
    check_keys(
        map,
        &["kind", "syncedLines", "plainLyrics", "source"],
        "LyricsResponse",
    )?;
    if req_string(map, "kind")? != "lyrics.response" {
        return Err(invalid_params(
            "LyricsResponse.kind must equal lyrics.response",
        ));
    }
    let lines_arr = expect_array(
        map.get("syncedLines")
            .ok_or_else(|| invalid_params("missing syncedLines"))?,
        "LyricsResponse.syncedLines",
    )?;
    let mut synced_lines = Vec::with_capacity(lines_arr.len());
    for entry in lines_arr {
        let obj = expect_object(entry, "LyricsLine")?;
        check_keys(obj, &["timeMs", "text"], "LyricsLine")?;
        synced_lines.push(LyricsLine {
            time_ms: req_u64(obj, "timeMs")?,
            text: req_string(obj, "text")?.to_string(),
        });
    }
    let raw_source = req_string(map, "source")?;
    let source = LyricsSource::parse(raw_source)
        .ok_or_else(|| invalid_params(&format!("invalid lyrics source: {raw_source}")))?;
    Ok(LyricsResponse {
        synced_lines,
        plain_lyrics: opt_string(map, "plainLyrics")?.map(str::to_string),
        source,
    })
}

fn decode_battery_state(map: &BTreeMap<String, JsonValue>) -> Result<BatteryState, ProtocolError> {
    check_keys(
        map,
        &[
            "percentage",
            "state",
            "lowSticky",
            "timeToEmptySec",
            "timeToFullSec",
        ],
        "BatteryState",
    )?;
    let raw_state = req_string(map, "state")?;
    let state = BatteryChargeState::parse(raw_state)
        .ok_or_else(|| invalid_params(&format!("invalid battery state: {raw_state}")))?;
    Ok(BatteryState {
        percentage: req_f64_range(map, "percentage", 0.0, 100.0)?,
        state,
        low_sticky: req_bool(map, "lowSticky")?,
        time_to_empty_sec: opt_u64(map, "timeToEmptySec")?,
        time_to_full_sec: opt_u64(map, "timeToFullSec")?,
    })
}

fn decode_bluetooth_device(
    map: &BTreeMap<String, JsonValue>,
) -> Result<BluetoothDevice, ProtocolError> {
    check_keys(
        map,
        &["address", "name", "connected", "batteryPercent", "icon"],
        "BluetoothDevice",
    )?;
    let battery_percent = match opt_u64(map, "batteryPercent")? {
        Some(v) if v <= 100 => Some(v as u8),
        Some(_) => return Err(invalid_params("batteryPercent must be <= 100")),
        None => None,
    };
    Ok(BluetoothDevice {
        address: req_non_empty_string(map, "address")?.to_string(),
        name: req_non_empty_string(map, "name")?.to_string(),
        connected: req_bool(map, "connected")?,
        battery_percent,
        icon: req_non_empty_string(map, "icon")?.to_string(),
    })
}

fn decode_pulse_sample(map: &BTreeMap<String, JsonValue>) -> Result<PulseSample, ProtocolError> {
    check_keys(
        map,
        &[
            "timestampMs",
            "cpuPercent",
            "ramUsedMb",
            "ramTotalMb",
            "gpuPercent",
            "netRxBps",
            "netTxBps",
            "powerWatts",
        ],
        "PulseSample",
    )?;
    let ram_total_mb = req_u64(map, "ramTotalMb")?;
    if ram_total_mb < 1 {
        return Err(invalid_params("ramTotalMb must be >= 1"));
    }
    let gpu_percent = match map.get("gpuPercent") {
        Some(_) => Some(req_f64_range(map, "gpuPercent", 0.0, 100.0)?),
        None => None,
    };
    let power_watts = match map.get("powerWatts") {
        Some(_) => Some(req_f64_range(map, "powerWatts", 0.0, 10_000.0)?),
        None => None,
    };
    Ok(PulseSample {
        timestamp_ms: req_u64(map, "timestampMs")?,
        cpu_percent: req_f64_range(map, "cpuPercent", 0.0, 100.0)?,
        ram_used_mb: req_u64(map, "ramUsedMb")?,
        ram_total_mb,
        gpu_percent,
        net_rx_bps: req_u64(map, "netRxBps")?,
        net_tx_bps: req_u64(map, "netTxBps")?,
        power_watts,
    })
}

fn decode_download_item(value: &JsonValue) -> Result<DownloadItem, ProtocolError> {
    let map = expect_object(value, "DownloadItem")?;
    check_keys(
        map,
        &[
            "id",
            "fileName",
            "path",
            "bytesReceived",
            "bytesTotal",
            "status",
            "updatedAtMs",
        ],
        "DownloadItem",
    )?;
    let raw_status = req_string(map, "status")?;
    let status = DownloadStatus::parse(raw_status)
        .ok_or_else(|| invalid_params(&format!("invalid download status: {raw_status}")))?;
    Ok(DownloadItem {
        id: req_non_empty_string(map, "id")?.to_string(),
        file_name: req_non_empty_string(map, "fileName")?.to_string(),
        path: req_non_empty_string(map, "path")?.to_string(),
        bytes_received: req_u64(map, "bytesReceived")?,
        bytes_total: opt_u64(map, "bytesTotal")?,
        status,
        updated_at_ms: req_u64(map, "updatedAtMs")?,
    })
}

fn encode_request_method(method: &RequestMethod) -> (&'static str, BTreeMap<String, JsonValue>) {
    let mut params = BTreeMap::new();
    match method {
        RequestMethod::DaemonPing => ("daemon.ping", params),
        RequestMethod::StreamSubscribe { channel } => {
            params.insert(
                "channel".to_string(),
                JsonValue::String(channel.as_str().to_string()),
            );
            ("stream.subscribe", params)
        }
        RequestMethod::StreamUnsubscribe { channel } => {
            params.insert(
                "channel".to_string(),
                JsonValue::String(channel.as_str().to_string()),
            );
            ("stream.unsubscribe", params)
        }
        RequestMethod::AudioListStreams => ("audio.listStreams", params),
        RequestMethod::AudioSetStreamVolume { stream_id, volume } => {
            params.insert("streamId".to_string(), JsonValue::Number(*stream_id as f64));
            params.insert("volume".to_string(), JsonValue::Number(*volume));
            ("audio.setStreamVolume", params)
        }
        RequestMethod::AudioSetStreamMuted { stream_id, muted } => {
            params.insert("streamId".to_string(), JsonValue::Number(*stream_id as f64));
            params.insert("muted".to_string(), JsonValue::Bool(*muted));
            ("audio.setStreamMuted", params)
        }
        RequestMethod::AudioListOutputs => ("audio.listOutputs", params),
        RequestMethod::AudioSetDefaultOutput { output_id } => {
            params.insert("outputId".to_string(), JsonValue::Number(*output_id as f64));
            ("audio.setDefaultOutput", params)
        }
        RequestMethod::MediaListPlayers => ("media.listPlayers", params),
        RequestMethod::MediaControl { player_id, action } => {
            params.insert("playerId".to_string(), JsonValue::String(player_id.clone()));
            params.insert(
                "action".to_string(),
                JsonValue::String(action.as_str().to_string()),
            );
            ("media.control", params)
        }
        RequestMethod::MediaSeek {
            player_id,
            position_ms,
        } => {
            params.insert("playerId".to_string(), JsonValue::String(player_id.clone()));
            params.insert(
                "positionMs".to_string(),
                JsonValue::Number(*position_ms as f64),
            );
            ("media.seek", params)
        }
        RequestMethod::LyricsGet {
            artist,
            title,
            album,
            duration_sec,
        } => {
            params.insert("artist".to_string(), JsonValue::String(artist.clone()));
            params.insert("title".to_string(), JsonValue::String(title.clone()));
            if let Some(a) = album {
                params.insert("album".to_string(), JsonValue::String(a.clone()));
            }
            if let Some(d) = duration_sec {
                params.insert("durationSec".to_string(), JsonValue::Number(*d as f64));
            }
            ("lyrics.get", params)
        }
        RequestMethod::BatteryGetState => ("battery.getState", params),
        RequestMethod::BluetoothListDevices => ("bluetooth.listDevices", params),
        RequestMethod::PulseGetSnapshot => ("pulse.getSnapshot", params),
        RequestMethod::DownloadsList => ("downloads.list", params),
        RequestMethod::TrayCompressZip { paths, output_path } => {
            params.insert(
                "paths".to_string(),
                JsonValue::Array(paths.iter().cloned().map(JsonValue::String).collect()),
            );
            params.insert(
                "outputPath".to_string(),
                JsonValue::String(output_path.clone()),
            );
            ("tray.compressZip", params)
        }
        RequestMethod::TrayOpenPath { path } => {
            params.insert("path".to_string(), JsonValue::String(path.clone()));
            ("tray.openPath", params)
        }
    }
}

fn encode_event_payload(event: &IpcEvent) -> (&'static str, BTreeMap<String, JsonValue>) {
    let mut payload = BTreeMap::new();
    match event {
        IpcEvent::AudioChanged { streams, outputs } => {
            let encoded_streams = streams
                .iter()
                .map(|s| {
                    let mut m = BTreeMap::new();
                    m.insert("id".to_string(), JsonValue::Number(s.id as f64));
                    m.insert("appName".to_string(), JsonValue::String(s.app_name.clone()));
                    m.insert(
                        "mediaName".to_string(),
                        JsonValue::String(s.media_name.clone()),
                    );
                    m.insert("volume".to_string(), JsonValue::Number(s.volume));
                    m.insert("muted".to_string(), JsonValue::Bool(s.muted));
                    if let Some(icon) = &s.icon {
                        m.insert("icon".to_string(), JsonValue::String(icon.clone()));
                    }
                    JsonValue::Object(m)
                })
                .collect();
            let encoded_outputs = outputs
                .iter()
                .map(|o| {
                    let mut m = BTreeMap::new();
                    m.insert("id".to_string(), JsonValue::Number(o.id as f64));
                    m.insert("name".to_string(), JsonValue::String(o.name.clone()));
                    m.insert(
                        "description".to_string(),
                        JsonValue::String(o.description.clone()),
                    );
                    m.insert("isDefault".to_string(), JsonValue::Bool(o.is_default));
                    m.insert("volume".to_string(), JsonValue::Number(o.volume));
                    m.insert("muted".to_string(), JsonValue::Bool(o.muted));
                    JsonValue::Object(m)
                })
                .collect();
            payload.insert("streams".to_string(), JsonValue::Array(encoded_streams));
            payload.insert("outputs".to_string(), JsonValue::Array(encoded_outputs));
            ("audio.changed", payload)
        }
        IpcEvent::MediaState(state) => {
            payload.insert(
                "playerId".to_string(),
                JsonValue::String(state.player_id.clone()),
            );
            payload.insert(
                "identity".to_string(),
                JsonValue::String(state.identity.clone()),
            );
            payload.insert(
                "playbackStatus".to_string(),
                JsonValue::String(state.playback_status.as_str().to_string()),
            );
            payload.insert("title".to_string(), JsonValue::String(state.title.clone()));
            payload.insert(
                "artist".to_string(),
                JsonValue::String(state.artist.clone()),
            );
            payload.insert("album".to_string(), JsonValue::String(state.album.clone()));
            if let Some(art_url) = &state.art_url {
                payload.insert("artUrl".to_string(), JsonValue::String(art_url.clone()));
            }
            payload.insert(
                "positionMs".to_string(),
                JsonValue::Number(state.position_ms as f64),
            );
            payload.insert(
                "durationMs".to_string(),
                JsonValue::Number(state.duration_ms as f64),
            );
            payload.insert("canControl".to_string(), JsonValue::Bool(state.can_control));
            ("media.state", payload)
        }
        IpcEvent::FftFrame(frame) => {
            payload.insert(
                "timestampMs".to_string(),
                JsonValue::Number(frame.timestamp_ms as f64),
            );
            payload.insert(
                "bands".to_string(),
                JsonValue::Array(frame.bands.iter().copied().map(JsonValue::Number).collect()),
            );
            ("fft.frame", payload)
        }
        IpcEvent::BatteryState(b) => {
            payload.insert("percentage".to_string(), JsonValue::Number(b.percentage));
            payload.insert(
                "state".to_string(),
                JsonValue::String(b.state.as_str().to_string()),
            );
            payload.insert("lowSticky".to_string(), JsonValue::Bool(b.low_sticky));
            if let Some(empty) = b.time_to_empty_sec {
                payload.insert(
                    "timeToEmptySec".to_string(),
                    JsonValue::Number(empty as f64),
                );
            }
            if let Some(full) = b.time_to_full_sec {
                payload.insert("timeToFullSec".to_string(), JsonValue::Number(full as f64));
            }
            ("battery.state", payload)
        }
        IpcEvent::BluetoothEvent(dev) => {
            payload.insert(
                "address".to_string(),
                JsonValue::String(dev.address.clone()),
            );
            payload.insert("name".to_string(), JsonValue::String(dev.name.clone()));
            payload.insert("connected".to_string(), JsonValue::Bool(dev.connected));
            if let Some(pct) = dev.battery_percent {
                payload.insert(
                    "batteryPercent".to_string(),
                    JsonValue::Number(f64::from(pct)),
                );
            }
            payload.insert("icon".to_string(), JsonValue::String(dev.icon.clone()));
            ("bluetooth.event", payload)
        }
        IpcEvent::PulseSample(sample) => {
            payload.insert(
                "timestampMs".to_string(),
                JsonValue::Number(sample.timestamp_ms as f64),
            );
            payload.insert(
                "cpuPercent".to_string(),
                JsonValue::Number(sample.cpu_percent),
            );
            payload.insert(
                "ramUsedMb".to_string(),
                JsonValue::Number(sample.ram_used_mb as f64),
            );
            payload.insert(
                "ramTotalMb".to_string(),
                JsonValue::Number(sample.ram_total_mb as f64),
            );
            if let Some(gpu) = sample.gpu_percent {
                payload.insert("gpuPercent".to_string(), JsonValue::Number(gpu));
            }
            payload.insert(
                "netRxBps".to_string(),
                JsonValue::Number(sample.net_rx_bps as f64),
            );
            payload.insert(
                "netTxBps".to_string(),
                JsonValue::Number(sample.net_tx_bps as f64),
            );
            if let Some(watts) = sample.power_watts {
                payload.insert("powerWatts".to_string(), JsonValue::Number(watts));
            }
            ("pulse.sample", payload)
        }
        IpcEvent::DownloadsUpdate { items } => {
            let encoded = items
                .iter()
                .map(|d| {
                    let mut m = BTreeMap::new();
                    m.insert("id".to_string(), JsonValue::String(d.id.clone()));
                    m.insert(
                        "fileName".to_string(),
                        JsonValue::String(d.file_name.clone()),
                    );
                    m.insert("path".to_string(), JsonValue::String(d.path.clone()));
                    m.insert(
                        "bytesReceived".to_string(),
                        JsonValue::Number(d.bytes_received as f64),
                    );
                    if let Some(total) = d.bytes_total {
                        m.insert("bytesTotal".to_string(), JsonValue::Number(total as f64));
                    }
                    m.insert(
                        "status".to_string(),
                        JsonValue::String(d.status.as_str().to_string()),
                    );
                    m.insert(
                        "updatedAtMs".to_string(),
                        JsonValue::Number(d.updated_at_ms as f64),
                    );
                    JsonValue::Object(m)
                })
                .collect();
            payload.insert("items".to_string(), JsonValue::Array(encoded));
            ("downloads.update", payload)
        }
    }
}

fn invalid_params(msg: &str) -> ProtocolError {
    ProtocolError::new(IpcErrorCode::InvalidParams, msg)
}

fn expect_object<'a>(
    value: &'a JsonValue,
    context: &str,
) -> Result<&'a BTreeMap<String, JsonValue>, ProtocolError> {
    match value {
        JsonValue::Object(map) => Ok(map),
        _ => Err(invalid_params(&format!("{context} must be a JSON object"))),
    }
}

fn expect_array<'a>(value: &'a JsonValue, context: &str) -> Result<&'a [JsonValue], ProtocolError> {
    match value {
        JsonValue::Array(items) => Ok(items.as_slice()),
        _ => Err(invalid_params(&format!("{context} must be a JSON array"))),
    }
}

fn check_keys(
    map: &BTreeMap<String, JsonValue>,
    allowed: &[&str],
    context: &str,
) -> Result<(), ProtocolError> {
    for key in map.keys() {
        if !allowed.contains(&key.as_str()) {
            return Err(invalid_params(&format!(
                "unexpected field '{key}' in {context}"
            )));
        }
    }
    Ok(())
}

fn req_string<'a>(
    map: &'a BTreeMap<String, JsonValue>,
    field: &str,
) -> Result<&'a str, ProtocolError> {
    match map.get(field) {
        Some(JsonValue::String(s)) => Ok(s.as_str()),
        _ => Err(invalid_params(&format!("{field} must be a string"))),
    }
}

fn req_non_empty_string<'a>(
    map: &'a BTreeMap<String, JsonValue>,
    field: &str,
) -> Result<&'a str, ProtocolError> {
    let val = req_string(map, field)?;
    if val.is_empty() {
        return Err(invalid_params(&format!("{field} must not be empty")));
    }
    Ok(val)
}

fn opt_string<'a>(
    map: &'a BTreeMap<String, JsonValue>,
    field: &str,
) -> Result<Option<&'a str>, ProtocolError> {
    match map.get(field) {
        None => Ok(None),
        Some(JsonValue::String(s)) => Ok(Some(s.as_str())),
        _ => Err(invalid_params(&format!("{field} must be a string"))),
    }
}

fn req_bool(map: &BTreeMap<String, JsonValue>, field: &str) -> Result<bool, ProtocolError> {
    match map.get(field) {
        Some(JsonValue::Bool(b)) => Ok(*b),
        _ => Err(invalid_params(&format!("{field} must be a boolean"))),
    }
}

fn req_u64(map: &BTreeMap<String, JsonValue>, field: &str) -> Result<u64, ProtocolError> {
    match map.get(field) {
        Some(JsonValue::Number(n)) if n.is_finite() && *n >= 0.0 && n.fract() == 0.0 => {
            Ok(*n as u64)
        }
        _ => Err(invalid_params(&format!(
            "{field} must be a non-negative integer"
        ))),
    }
}

fn opt_u64(map: &BTreeMap<String, JsonValue>, field: &str) -> Result<Option<u64>, ProtocolError> {
    match map.get(field) {
        None => Ok(None),
        Some(_) => req_u64(map, field).map(Some),
    }
}

fn req_f64_range(
    map: &BTreeMap<String, JsonValue>,
    field: &str,
    min: f64,
    max: f64,
) -> Result<f64, ProtocolError> {
    match map.get(field) {
        Some(JsonValue::Number(n)) if n.is_finite() && (min..=max).contains(n) => Ok(*n),
        _ => Err(invalid_params(&format!(
            "{field} must be a finite number in [{min}, {max}]"
        ))),
    }
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::PathBuf;

    use super::*;

    #[test]
    fn fixtures_decode_and_round_trip() {
        let fixtures_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("..")
            .join("protocol")
            .join("fixtures");

        let mut files: Vec<PathBuf> = fs::read_dir(&fixtures_dir)
            .expect("protocol/fixtures directory must exist")
            .filter_map(|entry| entry.ok().map(|e| e.path()))
            .filter(|path| path.extension().and_then(|s| s.to_str()) == Some("json"))
            .collect();
        files.sort();

        assert!(
            files.len() >= 7,
            "expected at least 7 fixture files, got {}",
            files.len()
        );

        let mut total_messages = 0usize;
        for file in files {
            let content = fs::read_to_string(&file).expect("fixture file must be readable");
            let parsed = parse_json(&content).expect("fixture must be valid JSON");
            let JsonValue::Array(items) = parsed else {
                panic!("fixture {} must be a JSON array", file.display());
            };
            assert!(
                !items.is_empty(),
                "fixture {} must not be empty",
                file.display()
            );

            for item in items {
                let message = decode_message_value(&item).unwrap_or_else(|err| {
                    panic!("fixture {} failed decode: {err}", file.display());
                });
                let encoded_line = encode_ndjson_line(&message);
                assert!(encoded_line.ends_with('\n'));
                let round_tripped = decode_ndjson_line(&encoded_line).unwrap_or_else(|err| {
                    panic!("fixture {} failed round-trip: {err}", file.display());
                });
                assert_eq!(round_tripped, message, "mismatch in {}", file.display());
                total_messages += 1;
            }
        }

        assert!(total_messages >= 20);
    }

    #[test]
    fn rejects_invalid_frames_and_out_of_range_values() {
        let bad_version = concat!(
            r#"{"protocolVersion":"2.0","kind":"request","id":"1","#,
            r#""method":"daemon.ping","params":{}}"#
        );
        let err = decode_ndjson_line(bad_version).unwrap_err();
        assert_eq!(err.code, IpcErrorCode::UnsupportedVersion);

        let bad_volume = concat!(
            r#"{"protocolVersion":"1.0","kind":"request","id":"2","#,
            r#""method":"audio.setStreamVolume","params":{"streamId":1,"volume":2.5}}"#
        );
        let err = decode_ndjson_line(bad_volume).unwrap_err();
        assert_eq!(err.code, IpcErrorCode::InvalidParams);

        let bad_fft = concat!(
            r#"{"protocolVersion":"1.0","kind":"event","event":"fft.frame","#,
            r#""payload":{"timestampMs":1,"bands":[0.5,0.5]}}"#
        );
        let err = decode_ndjson_line(bad_fft).unwrap_err();
        assert_eq!(err.code, IpcErrorCode::InvalidParams);

        let bad_json = "{malformed";
        let err = decode_ndjson_line(bad_json).unwrap_err();
        assert_eq!(err.code, IpcErrorCode::InvalidFrame);
    }

    #[test]
    fn clamps_volume_and_resolves_socket_path() {
        assert_eq!(clamp_audio_volume(-1.0), 0.0);
        assert_eq!(clamp_audio_volume(1.5), 1.5);
        assert_eq!(clamp_audio_volume(3.5), 2.0);
        assert_eq!(clamp_audio_volume(f64::NAN), 0.0);

        assert_eq!(
            resolve_default_socket_path(Some("/run/user/1000/")),
            "/run/user/1000/nasu-island.sock"
        );
        assert_eq!(resolve_default_socket_path(None), "/tmp/nasu-island.sock");
    }
}
