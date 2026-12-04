use std::env;
use std::process;

use nasu_daemon::server::{DaemonServer, DaemonServices};
use nasu_daemon::DaemonConfig;

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.iter().any(|arg| arg == "--version") {
        println!("nasu-daemon {}", env!("CARGO_PKG_VERSION"));
        return;
    }

    let mut config = DaemonConfig::from_env();
    let mut idx = 0;
    while idx < args.len() {
        if args[idx] == "--socket" {
            if let Some(path) = args.get(idx + 1) {
                config = config.with_socket_path(path.clone());
                idx += 2;
                continue;
            }
            eprintln!("error: --socket requires a path argument");
            process::exit(2);
        }
        idx += 1;
    }

    let services = DaemonServices::system(&config);
    match DaemonServer::bind(config.clone(), services) {
        Ok(mut handle) => {
            println!(
                "nasu-daemon {} listening (protocol v{}, socket={})",
                env!("CARGO_PKG_VERSION"),
                config.protocol_version,
                handle.socket_path().display()
            );
            handle.wait();
        }
        Err(err) => {
            eprintln!(
                "failed to bind nasu-daemon socket {}: {err}",
                config.socket_path
            );
            process::exit(1);
        }
    }
}
