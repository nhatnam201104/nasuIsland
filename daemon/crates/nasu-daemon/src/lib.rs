pub mod audio;
pub mod battery;
pub mod bluetooth;
pub mod downloads;
pub mod fft;
pub mod lyrics;
pub mod media;
pub mod pulse;
pub mod server;
pub mod subscription;
pub mod tray;

use std::env;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use nasu_protocol::{resolve_default_socket_path, IPC_PROTOCOL_VERSION};

pub const DEFAULT_FFT_INTERVAL_MS: u64 = 50;
pub const DEFAULT_PULSE_INTERVAL_MS: u64 = 1000;
pub const DEFAULT_POLL_INTERVAL_MS: u64 = 1500;

pub fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DaemonConfig {
    pub socket_path: String,
    pub protocol_version: &'static str,
    pub downloads_dir: PathBuf,
    pub lyrics_cache_dir: PathBuf,
    pub fft_interval_ms: u64,
    pub pulse_interval_ms: u64,
    pub poll_interval_ms: u64,
}

impl DaemonConfig {
    pub fn from_env() -> Self {
        let socket_path = env::var("NASU_ISLAND_SOCKET")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| {
                let runtime_dir = env::var("XDG_RUNTIME_DIR").ok();
                resolve_default_socket_path(runtime_dir.as_deref())
            });

        let home_dir = env::var("HOME")
            .ok()
            .map(PathBuf::from)
            .unwrap_or_else(env::temp_dir);

        let downloads_dir = env::var("NASU_ISLAND_DOWNLOADS_DIR")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| home_dir.join("Downloads"));

        let cache_root = env::var("XDG_CACHE_HOME")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| home_dir.join(".cache"));
        let lyrics_cache_dir = cache_root.join("nasu-island").join("lyrics");

        Self {
            socket_path,
            protocol_version: IPC_PROTOCOL_VERSION,
            downloads_dir,
            lyrics_cache_dir,
            fft_interval_ms: DEFAULT_FFT_INTERVAL_MS,
            pulse_interval_ms: DEFAULT_PULSE_INTERVAL_MS,
            poll_interval_ms: DEFAULT_POLL_INTERVAL_MS,
        }
    }

    pub fn with_socket_path(mut self, socket_path: impl Into<String>) -> Self {
        self.socket_path = socket_path.into();
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn config_uses_protocol_v1() {
        let config = DaemonConfig::from_env();
        assert_eq!(config.protocol_version, "1.0");
        assert!(config.socket_path.ends_with(".sock"));
        assert!(config.lyrics_cache_dir.ends_with("lyrics"));
    }
}
