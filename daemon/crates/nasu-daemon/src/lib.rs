pub mod subscription;

use std::env;

use nasu_protocol::{resolve_default_socket_path, IPC_PROTOCOL_VERSION};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DaemonConfig {
    pub socket_path: String,
    pub protocol_version: &'static str,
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
        Self {
            socket_path,
            protocol_version: IPC_PROTOCOL_VERSION,
        }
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
    }
}
