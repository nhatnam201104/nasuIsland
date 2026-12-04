use std::collections::BTreeMap;
use std::process::Command;
use std::sync::Mutex;

use nasu_protocol::json::JsonValue;
use nasu_protocol::{IpcErrorCode, MediaAction, MediaPlayerState, PlaybackStatus, ProtocolError};

const MPRIS_PREFIX: &str = "org.mpris.MediaPlayer2.";
const MPRIS_OBJECT_PATH: &str = "/org/mpris/MediaPlayer2";
const MPRIS_ROOT_IFACE: &str = "org.mpris.MediaPlayer2";
const MPRIS_PLAYER_IFACE: &str = "org.mpris.MediaPlayer2.Player";

pub trait MediaBackend: Send + Sync {
    fn list_players(&self) -> Result<Vec<MediaPlayerState>, ProtocolError>;
    fn control(&self, player_id: &str, action: MediaAction) -> Result<bool, ProtocolError>;
    fn seek(&self, player_id: &str, position_ms: u64) -> Result<u64, ProtocolError>;
}

pub fn validate_mpris_player_id(player_id: &str) -> Result<(), ProtocolError> {
    if !player_id.starts_with(MPRIS_PREFIX) || player_id.len() <= MPRIS_PREFIX.len() {
        return Err(ProtocolError::new(
            IpcErrorCode::InvalidParams,
            "playerId must start with 'org.mpris.MediaPlayer2.'",
        ));
    }
    if player_id.contains("..")
        || player_id.ends_with('.')
        || !player_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    {
        return Err(ProtocolError::new(
            IpcErrorCode::InvalidParams,
            "playerId contains invalid D-Bus bus name characters",
        ));
    }
    Ok(())
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct MprisMetadata {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub art_url: Option<String>,
    pub duration_ms: u64,
    pub track_id: Option<String>,
}

#[derive(Debug, Default)]
pub struct MprisDbusBackend;

impl MprisDbusBackend {
    pub fn new() -> Self {
        Self
    }

    fn run_busctl(args: &[&str]) -> Result<String, ProtocolError> {
        let output = Command::new("busctl").args(args).output().map_err(|err| {
            ProtocolError::new(
                IpcErrorCode::Unavailable,
                format!("busctl unavailable: {err}"),
            )
        })?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let detail = if stderr.is_empty() {
                format!("busctl exited with {}", output.status)
            } else {
                stderr
            };
            return Err(ProtocolError::new(IpcErrorCode::Unavailable, detail));
        }
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    }

    fn inspect_player(&self, bus_name: &str) -> Option<MediaPlayerState> {
        let identity = Self::run_busctl(&[
            "--user",
            "get-property",
            bus_name,
            MPRIS_OBJECT_PATH,
            MPRIS_ROOT_IFACE,
            "Identity",
        ])
        .ok()
        .and_then(|s| parse_busctl_string(&s))
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            bus_name
                .strip_prefix(MPRIS_PREFIX)
                .unwrap_or(bus_name)
                .to_string()
        });

        let status_raw = Self::run_busctl(&[
            "--user",
            "get-property",
            bus_name,
            MPRIS_OBJECT_PATH,
            MPRIS_PLAYER_IFACE,
            "PlaybackStatus",
        ])
        .ok()?;
        let playback_status = parse_mpris_playback_status(&status_raw);

        let meta_raw = Self::run_busctl(&[
            "--user",
            "get-property",
            bus_name,
            MPRIS_OBJECT_PATH,
            MPRIS_PLAYER_IFACE,
            "Metadata",
        ])
        .unwrap_or_default();
        let meta = parse_mpris_metadata(&meta_raw);

        let pos_raw = Self::run_busctl(&[
            "--user",
            "get-property",
            bus_name,
            MPRIS_OBJECT_PATH,
            MPRIS_PLAYER_IFACE,
            "Position",
        ])
        .unwrap_or_default();
        let position_us = parse_busctl_i64(&pos_raw).unwrap_or(0).max(0) as u64;

        let can_ctrl_raw = Self::run_busctl(&[
            "--user",
            "get-property",
            bus_name,
            MPRIS_OBJECT_PATH,
            MPRIS_PLAYER_IFACE,
            "CanControl",
        ])
        .unwrap_or_default();
        let can_control = parse_busctl_bool(&can_ctrl_raw).unwrap_or(true);

        Some(MediaPlayerState {
            player_id: bus_name.to_string(),
            identity,
            playback_status,
            title: meta.title,
            artist: meta.artist,
            album: meta.album,
            art_url: meta.art_url,
            position_ms: position_us / 1000,
            duration_ms: meta.duration_ms,
            can_control,
        })
    }
}

impl MediaBackend for MprisDbusBackend {
    fn list_players(&self) -> Result<Vec<MediaPlayerState>, ProtocolError> {
        let raw = Self::run_busctl(&["--user", "list", "--acquired", "--no-legend", "--no-pager"])?;
        let names = parse_mpris_bus_names(&raw);
        let players = names
            .into_iter()
            .filter_map(|name| self.inspect_player(&name))
            .collect();
        Ok(players)
    }

    fn control(&self, player_id: &str, action: MediaAction) -> Result<bool, ProtocolError> {
        validate_mpris_player_id(player_id)?;
        let method = match action {
            MediaAction::Play => "Play",
            MediaAction::Pause => "Pause",
            MediaAction::PlayPause => "PlayPause",
            MediaAction::Next => "Next",
            MediaAction::Previous => "Previous",
        };
        Self::run_busctl(&[
            "--user",
            "call",
            player_id,
            MPRIS_OBJECT_PATH,
            MPRIS_PLAYER_IFACE,
            method,
        ])?;
        Ok(true)
    }

    fn seek(&self, player_id: &str, position_ms: u64) -> Result<u64, ProtocolError> {
        validate_mpris_player_id(player_id)?;
        let meta_raw = Self::run_busctl(&[
            "--user",
            "get-property",
            player_id,
            MPRIS_OBJECT_PATH,
            MPRIS_PLAYER_IFACE,
            "Metadata",
        ])
        .unwrap_or_default();
        let meta = parse_mpris_metadata(&meta_raw);
        let track_id = meta
            .track_id
            .as_deref()
            .unwrap_or("/org/mpris/MediaPlayer2/TrackList/NoTrack");
        let position_us = position_ms.saturating_mul(1000);
        let pos_arg = position_us.to_string();
        Self::run_busctl(&[
            "--user",
            "call",
            player_id,
            MPRIS_OBJECT_PATH,
            MPRIS_PLAYER_IFACE,
            "SetPosition",
            "ox",
            track_id,
            &pos_arg,
        ])?;
        Ok(position_ms)
    }
}

pub fn parse_mpris_bus_names(raw: &str) -> Vec<String> {
    let mut names = Vec::new();
    for line in raw.lines() {
        if let Some(first) = line.split_whitespace().next() {
            if first.starts_with(MPRIS_PREFIX) {
                names.push(first.to_string());
            }
        }
    }
    names.sort();
    names.dedup();
    names
}

pub fn parse_busctl_string(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let rest = trimmed.strip_prefix("s ")?.trim();
    unquote_busctl_string(rest)
}

pub fn parse_busctl_i64(raw: &str) -> Option<i64> {
    let mut parts = raw.split_whitespace();
    let _sig = parts.next()?;
    parts.next()?.parse::<i64>().ok()
}

pub fn parse_busctl_bool(raw: &str) -> Option<bool> {
    let mut parts = raw.split_whitespace();
    let _sig = parts.next()?;
    match parts.next()? {
        "true" => Some(true),
        "false" => Some(false),
        _ => None,
    }
}

pub fn parse_mpris_playback_status(raw: &str) -> PlaybackStatus {
    let normalized = parse_busctl_string(raw)
        .unwrap_or_else(|| raw.trim().trim_matches('"').to_string())
        .to_ascii_lowercase();
    match normalized.as_str() {
        "playing" => PlaybackStatus::Playing,
        "paused" => PlaybackStatus::Paused,
        _ => PlaybackStatus::Stopped,
    }
}

pub fn parse_mpris_metadata(raw: &str) -> MprisMetadata {
    let mut meta = MprisMetadata::default();
    let tokens = tokenize_busctl(raw);
    let mut idx = 0;

    while idx < tokens.len() {
        let key = &tokens[idx];
        match key.as_str() {
            "xesam:title" => {
                if let Some(val) = next_string_after_type(&tokens, idx + 1, "s") {
                    meta.title = val;
                }
            }
            "xesam:album" => {
                if let Some(val) = next_string_after_type(&tokens, idx + 1, "s") {
                    meta.album = val;
                }
            }
            "mpris:artUrl" => {
                if let Some(val) = next_string_after_type(&tokens, idx + 1, "s") {
                    if !val.is_empty() {
                        meta.art_url = Some(val);
                    }
                }
            }
            "mpris:trackid" => {
                if let Some(val) = next_string_after_type(&tokens, idx + 1, "o")
                    .or_else(|| next_string_after_type(&tokens, idx + 1, "s"))
                {
                    if !val.is_empty() {
                        meta.track_id = Some(val);
                    }
                }
            }
            "mpris:length" => {
                if idx + 2 < tokens.len() && matches!(tokens[idx + 1].as_str(), "x" | "t" | "i") {
                    if let Ok(us) = tokens[idx + 2].parse::<i64>() {
                        if us > 0 {
                            meta.duration_ms = (us as u64) / 1000;
                        }
                    }
                }
            }
            "xesam:artist" => {
                if idx + 2 < tokens.len() && tokens[idx + 1] == "as" {
                    if let Ok(count) = tokens[idx + 2].parse::<usize>() {
                        let start = idx + 3;
                        let end = (start + count).min(tokens.len());
                        let artists: Vec<&str> = tokens[start..end]
                            .iter()
                            .map(String::as_str)
                            .filter(|s| !s.is_empty())
                            .collect();
                        meta.artist = artists.join(", ");
                    }
                } else if let Some(val) = next_string_after_type(&tokens, idx + 1, "s") {
                    meta.artist = val;
                }
            }
            _ => {}
        }
        idx += 1;
    }

    meta
}

fn next_string_after_type(tokens: &[String], idx: usize, expected_type: &str) -> Option<String> {
    if idx + 1 < tokens.len() && tokens[idx] == expected_type {
        Some(tokens[idx + 1].clone())
    } else {
        None
    }
}

fn tokenize_busctl(input: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut chars = input.chars().peekable();

    while let Some(&ch) = chars.peek() {
        if ch.is_whitespace() {
            chars.next();
            continue;
        }
        if ch == '"' {
            chars.next();
            let mut buf = String::new();
            while let Some(c) = chars.next() {
                if c == '\\' {
                    if let Some(esc) = chars.next() {
                        buf.push(match esc {
                            'n' => '\n',
                            't' => '\t',
                            'r' => '\r',
                            other => other,
                        });
                    }
                } else if c == '"' {
                    break;
                } else {
                    buf.push(c);
                }
            }
            tokens.push(buf);
        } else {
            let mut buf = String::new();
            while let Some(&c) = chars.peek() {
                if c.is_whitespace() {
                    break;
                }
                buf.push(c);
                chars.next();
            }
            tokens.push(buf);
        }
    }

    tokens
}

fn unquote_busctl_string(raw: &str) -> Option<String> {
    let inner = raw.strip_prefix('"')?.strip_suffix('"')?;
    let mut out = String::with_capacity(inner.len());
    let mut chars = inner.chars();
    while let Some(ch) = chars.next() {
        if ch == '\\' {
            if let Some(esc) = chars.next() {
                out.push(esc);
            }
        } else {
            out.push(ch);
        }
    }
    Some(out)
}

pub fn encode_media_player_state(state: &MediaPlayerState) -> BTreeMap<String, JsonValue> {
    let mut map = BTreeMap::new();
    map.insert(
        "playerId".to_string(),
        JsonValue::String(state.player_id.clone()),
    );
    map.insert(
        "identity".to_string(),
        JsonValue::String(state.identity.clone()),
    );
    map.insert(
        "playbackStatus".to_string(),
        JsonValue::String(state.playback_status.as_str().to_string()),
    );
    map.insert("title".to_string(), JsonValue::String(state.title.clone()));
    map.insert(
        "artist".to_string(),
        JsonValue::String(state.artist.clone()),
    );
    map.insert("album".to_string(), JsonValue::String(state.album.clone()));
    if let Some(art_url) = &state.art_url {
        map.insert("artUrl".to_string(), JsonValue::String(art_url.clone()));
    }
    map.insert(
        "positionMs".to_string(),
        JsonValue::Number(state.position_ms as f64),
    );
    map.insert(
        "durationMs".to_string(),
        JsonValue::Number(state.duration_ms as f64),
    );
    map.insert("canControl".to_string(), JsonValue::Bool(state.can_control));
    map
}

#[derive(Debug, Default)]
pub struct InMemoryMediaBackend {
    players: Mutex<Vec<MediaPlayerState>>,
}

impl InMemoryMediaBackend {
    pub fn new(players: Vec<MediaPlayerState>) -> Self {
        Self {
            players: Mutex::new(players),
        }
    }
}

impl MediaBackend for InMemoryMediaBackend {
    fn list_players(&self) -> Result<Vec<MediaPlayerState>, ProtocolError> {
        let guard = self.players.lock().map_err(|_| {
            ProtocolError::new(IpcErrorCode::InternalError, "media state lock poisoned")
        })?;
        Ok(guard.clone())
    }

    fn control(&self, player_id: &str, action: MediaAction) -> Result<bool, ProtocolError> {
        validate_mpris_player_id(player_id)?;
        let mut guard = self.players.lock().map_err(|_| {
            ProtocolError::new(IpcErrorCode::InternalError, "media state lock poisoned")
        })?;
        let Some(player) = guard.iter_mut().find(|p| p.player_id == player_id) else {
            return Err(ProtocolError::new(
                IpcErrorCode::NotFound,
                format!("Player {player_id} not found"),
            ));
        };
        if !player.can_control {
            return Ok(false);
        }
        match action {
            MediaAction::Play => player.playback_status = PlaybackStatus::Playing,
            MediaAction::Pause => player.playback_status = PlaybackStatus::Paused,
            MediaAction::PlayPause => {
                player.playback_status = match player.playback_status {
                    PlaybackStatus::Playing => PlaybackStatus::Paused,
                    PlaybackStatus::Paused | PlaybackStatus::Stopped => PlaybackStatus::Playing,
                };
            }
            MediaAction::Next | MediaAction::Previous => {
                player.position_ms = 0;
            }
        }
        Ok(true)
    }

    fn seek(&self, player_id: &str, position_ms: u64) -> Result<u64, ProtocolError> {
        validate_mpris_player_id(player_id)?;
        let mut guard = self.players.lock().map_err(|_| {
            ProtocolError::new(IpcErrorCode::InternalError, "media state lock poisoned")
        })?;
        let Some(player) = guard.iter_mut().find(|p| p.player_id == player_id) else {
            return Err(ProtocolError::new(
                IpcErrorCode::NotFound,
                format!("Player {player_id} not found"),
            ));
        };
        let clamped = if player.duration_ms > 0 {
            position_ms.min(player.duration_ms)
        } else {
            position_ms
        };
        player.position_ms = clamped;
        Ok(clamped)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_mpris_bus_list_and_metadata() {
        let bus_list = "\
org.freedesktop.DBus 123 systemd
org.mpris.MediaPlayer2.spotify 456 spotify
org.mpris.MediaPlayer2.firefox.instance_1 789 firefox
";
        let names = parse_mpris_bus_names(bus_list);
        assert_eq!(
            names,
            vec![
                "org.mpris.MediaPlayer2.firefox.instance_1",
                "org.mpris.MediaPlayer2.spotify"
            ]
        );

        let raw_meta = concat!(
            r#"a{sv} 6 "mpris:trackid" o "/com/spotify/track/1" "#,
            r#""mpris:length" x 225000000 "#,
            r#""mpris:artUrl" s "file:///tmp/cover.jpg" "#,
            r#""xesam:album" s "Single" "#,
            r#""xesam:artist" as 2 "Sơn Tùng M-TP" "Guest" "#,
            r#""xesam:title" s "Nắng Ấm Xa Dần""#
        );
        let meta = parse_mpris_metadata(raw_meta);
        assert_eq!(meta.title, "Nắng Ấm Xa Dần");
        assert_eq!(meta.artist, "Sơn Tùng M-TP, Guest");
        assert_eq!(meta.album, "Single");
        assert_eq!(meta.art_url.as_deref(), Some("file:///tmp/cover.jpg"));
        assert_eq!(meta.duration_ms, 225_000);
        assert_eq!(meta.track_id.as_deref(), Some("/com/spotify/track/1"));

        assert_eq!(
            parse_mpris_playback_status(r#"s "Playing""#),
            PlaybackStatus::Playing
        );
        assert_eq!(
            parse_mpris_playback_status(r#"s "Paused""#),
            PlaybackStatus::Paused
        );
        assert_eq!(parse_busctl_i64("x 64500000"), Some(64_500_000));
        assert_eq!(parse_busctl_bool("b true"), Some(true));
    }

    #[test]
    fn validates_player_id_and_handles_controls() {
        assert!(validate_mpris_player_id("org.mpris.MediaPlayer2.spotify").is_ok());
        assert!(validate_mpris_player_id("bad.player;rm -rf /").is_err());

        let backend = InMemoryMediaBackend::new(vec![MediaPlayerState {
            player_id: "org.mpris.MediaPlayer2.spotify".to_string(),
            identity: "Spotify".to_string(),
            playback_status: PlaybackStatus::Playing,
            title: "Track".to_string(),
            artist: "Artist".to_string(),
            album: "Album".to_string(),
            art_url: None,
            position_ms: 10_000,
            duration_ms: 200_000,
            can_control: true,
        }]);

        assert!(backend
            .control("org.mpris.MediaPlayer2.spotify", MediaAction::PlayPause)
            .unwrap());
        assert_eq!(
            backend.list_players().unwrap()[0].playback_status,
            PlaybackStatus::Paused
        );

        let pos = backend
            .seek("org.mpris.MediaPlayer2.spotify", 64_500)
            .unwrap();
        assert_eq!(pos, 64_500);
    }
}
