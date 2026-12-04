use std::env;

use nasu_daemon::subscription::SubscriptionRegistry;
use nasu_daemon::DaemonConfig;

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.iter().any(|arg| arg == "--version") {
        println!("nasu-daemon {}", env!("CARGO_PKG_VERSION"));
        return;
    }

    let config = DaemonConfig::from_env();
    let registry = SubscriptionRegistry::new();
    println!(
        "nasu-daemon {} ready (protocol v{}, socket={}, active_fft={})",
        env!("CARGO_PKG_VERSION"),
        config.protocol_version,
        config.socket_path,
        registry.active_count(nasu_protocol::StreamChannel::Fft)
    );
}
