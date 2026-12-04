use std::env;
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::UnixStream;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use nasu_daemon::audio::{AudioService, InMemoryAudioBackend};
use nasu_daemon::battery::{BatteryService, InMemoryBatteryBackend, RawBatteryReading};
use nasu_daemon::bluetooth::InMemoryBluetoothBackend;
use nasu_daemon::downloads::DownloadsService;
use nasu_daemon::fft::{FftAnalyzer, SyntheticCaptureSource};
use nasu_daemon::lyrics::{LrclibRecord, LyricsService, MockLrclibClient};
use nasu_daemon::media::InMemoryMediaBackend;
use nasu_daemon::pulse::{CpuTimes, PulseSampler, RawPulseCounters, SequencePulseReader};
use nasu_daemon::server::{DaemonServer, DaemonServerHandle, DaemonServices};
use nasu_daemon::tray::MockTrayBackend;
use nasu_daemon::DaemonConfig;
use nasu_protocol::json::JsonValue;
use nasu_protocol::{
    decode_lyrics_response, decode_ndjson_line, encode_ndjson_line, AudioOutput, AudioStream,
    BatteryChargeState, BluetoothDevice, IpcErrorCode, IpcEvent, IpcMessage, IpcRequest,
    IpcResponse, LyricsSource, MediaAction, MediaPlayerState, PlaybackStatus, RequestMethod,
    StreamChannel, FFT_BAND_COUNT,
};

struct TestHarness {
    root_dir: PathBuf,
    downloads_dir: PathBuf,
    tray_mock: Arc<MockTrayBackend>,
    server: DaemonServerHandle,
}

impl TestHarness {
    fn new(name: &str) -> Self {
        let root_dir = env::temp_dir().join(format!("nasu-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&root_dir);
        let downloads_dir = root_dir.join("downloads");
        let lyrics_cache_dir = root_dir.join("lyrics-cache");
        fs::create_dir_all(&downloads_dir).unwrap();
        fs::create_dir_all(&lyrics_cache_dir).unwrap();

        let socket_path = root_dir.join(format!("nasu-test-{}.sock", std::process::id()));
        let config = DaemonConfig {
            socket_path: socket_path.to_string_lossy().into_owned(),
            protocol_version: nasu_protocol::IPC_PROTOCOL_VERSION,
            downloads_dir: downloads_dir.clone(),
            lyrics_cache_dir: lyrics_cache_dir.clone(),
            fft_interval_ms: 20,
            pulse_interval_ms: 20,
            poll_interval_ms: 30,
        };

        let audio_backend = Arc::new(InMemoryAudioBackend::new(
            vec![AudioStream {
                id: 42,
                app_name: "Firefox".to_string(),
                media_name: "Lo-Fi Radio".to_string(),
                volume: 0.85,
                muted: false,
                icon: Some("firefox".to_string()),
            }],
            vec![
                AudioOutput {
                    id: 7,
                    name: "sink.7".to_string(),
                    description: "Built-in Audio".to_string(),
                    is_default: true,
                    volume: 0.72,
                    muted: false,
                },
                AudioOutput {
                    id: 9,
                    name: "sink.9".to_string(),
                    description: "WH-1000XM5".to_string(),
                    is_default: false,
                    volume: 1.0,
                    muted: false,
                },
            ],
        ));

        let media_backend = Arc::new(InMemoryMediaBackend::new(vec![MediaPlayerState {
            player_id: "org.mpris.MediaPlayer2.spotify".to_string(),
            identity: "Spotify".to_string(),
            playback_status: PlaybackStatus::Playing,
            title: "Nắng Ấm Xa Dần".to_string(),
            artist: "Sơn Tùng M-TP".to_string(),
            album: "Single".to_string(),
            art_url: Some("file:///tmp/cover.jpg".to_string()),
            position_ms: 12_000,
            duration_ms: 225_000,
            can_control: true,
        }]));

        let lyrics_client = Arc::new(MockLrclibClient {
            get_response: Some(LrclibRecord {
                synced_lyrics: Some(
                    "[00:12.00]Mang tiền về cho mẹ\n[00:15.40]Đừng mang ưu phiền về cho mẹ"
                        .to_string(),
                ),
                plain_lyrics: Some("Mang tiền về cho mẹ".to_string()),
            }),
            search_response: None,
            calls: AtomicUsize::new(0),
        });

        let battery_backend = Arc::new(InMemoryBatteryBackend::new(RawBatteryReading {
            percentage: 18.5,
            state: BatteryChargeState::Discharging,
            time_to_empty_sec: Some(2700),
            time_to_full_sec: None,
        }));

        let bluetooth_backend = Arc::new(InMemoryBluetoothBackend::new(vec![BluetoothDevice {
            address: "AA:BB:CC:DD:EE:FF".to_string(),
            name: "WH-1000XM5".to_string(),
            connected: true,
            battery_percent: Some(80),
            icon: "audio-headphones".to_string(),
        }]));

        let pulse_reader = Arc::new(SequencePulseReader::new(vec![
            RawPulseCounters {
                timestamp_ms: 1000,
                cpu: Some(CpuTimes {
                    total: 1000,
                    idle: 800,
                }),
                ram_used_mb: 11_264,
                ram_total_mb: 32_768,
                gpu_percent: Some(12.0),
                net_rx_bytes: 1_000_000,
                net_tx_bytes: 200_000,
                power_watts: Some(14.8),
            },
            RawPulseCounters {
                timestamp_ms: 2000,
                cpu: Some(CpuTimes {
                    total: 1100,
                    idle: 875,
                }),
                ram_used_mb: 11_300,
                ram_total_mb: 32_768,
                gpu_percent: Some(18.0),
                net_rx_bytes: 2_450_000,
                net_tx_bytes: 520_000,
                power_watts: Some(15.2),
            },
        ]));

        let tray_mock = Arc::new(MockTrayBackend::new());

        let services = DaemonServices {
            audio: Arc::new(AudioService::new(audio_backend)),
            media: media_backend,
            fft_capture: Arc::new(SyntheticCaptureSource::sine(440.0, 0.85)),
            fft_analyzer: Arc::new(Mutex::new(FftAnalyzer::default())),
            lyrics: Arc::new(LyricsService::new(lyrics_cache_dir, lyrics_client)),
            battery: Arc::new(BatteryService::new(battery_backend)),
            bluetooth: bluetooth_backend,
            pulse: Arc::new(Mutex::new(PulseSampler::new(pulse_reader))),
            downloads: Arc::new(Mutex::new(DownloadsService::new(downloads_dir.clone()))),
            tray: tray_mock.clone(),
        };

        let server = DaemonServer::bind(config, services).expect("daemon server must bind");
        Self {
            root_dir,
            downloads_dir,
            tray_mock,
            server,
        }
    }

    fn connect(&self) -> TestClient {
        let stream = UnixStream::connect(self.server.socket_path()).expect("client must connect");
        stream
            .set_read_timeout(Some(Duration::from_secs(3)))
            .unwrap();
        let writer = stream.try_clone().unwrap();
        TestClient {
            reader: BufReader::new(stream),
            writer,
        }
    }
}

impl Drop for TestHarness {
    fn drop(&mut self) {
        self.server.shutdown();
        let _ = fs::remove_dir_all(&self.root_dir);
    }
}

struct TestClient {
    reader: BufReader<UnixStream>,
    writer: UnixStream,
}

impl TestClient {
    fn send_request(&mut self, id: &str, method: RequestMethod) -> IpcResponse {
        let line = encode_ndjson_line(&IpcMessage::Request(IpcRequest {
            id: id.to_string(),
            method,
        }));
        self.writer.write_all(line.as_bytes()).unwrap();
        self.writer.flush().unwrap();

        loop {
            let msg = self.read_message();
            if let IpcMessage::Response(resp) = msg {
                return resp;
            }
        }
    }

    fn send_raw_line(&mut self, raw: &str) -> IpcResponse {
        let mut payload = raw.to_string();
        if !payload.ends_with('\n') {
            payload.push('\n');
        }
        self.writer.write_all(payload.as_bytes()).unwrap();
        self.writer.flush().unwrap();

        loop {
            let msg = self.read_message();
            if let IpcMessage::Response(resp) = msg {
                return resp;
            }
        }
    }

    fn read_message(&mut self) -> IpcMessage {
        let mut buf = String::new();
        let bytes = self.reader.read_line(&mut buf).expect("must read line");
        assert!(bytes > 0, "unexpected EOF on IPC socket");
        decode_ndjson_line(&buf).expect("daemon frame must be valid protocol v1")
    }

    fn wait_for_event<F>(&mut self, predicate: F) -> IpcEvent
    where
        F: Fn(&IpcEvent) -> bool,
    {
        for _ in 0..40 {
            if let IpcMessage::Event(evt) = self.read_message() {
                if predicate(&evt) {
                    return evt;
                }
            }
        }
        panic!("expected matching IPC event was not received");
    }
}

#[test]
fn socket_round_trip_covers_all_18_methods_and_permissions() {
    let harness = TestHarness::new("all18");

    let mode = fs::metadata(harness.server.socket_path())
        .unwrap()
        .permissions()
        .mode()
        & 0o777;
    assert_eq!(mode, 0o600);

    let dl_file = harness.downloads_dir.join("ubuntu-26.04.iso.part");
    fs::write(&dl_file, b"partial-bytes").unwrap();

    let mut client = harness.connect();

    let ping = client.send_request("r1", RequestMethod::DaemonPing);
    match ping {
        IpcResponse::Ok { id, result } => {
            assert_eq!(id, "r1");
            assert_eq!(
                result.get("status"),
                Some(&JsonValue::String("ok".to_string()))
            );
            assert_eq!(
                result.get("protocolVersion"),
                Some(&JsonValue::String("1.0".to_string()))
            );
        }
        IpcResponse::Err { error, .. } => panic!("ping failed: {error}"),
    }

    let sub = client.send_request(
        "r2",
        RequestMethod::StreamSubscribe {
            channel: StreamChannel::Audio,
        },
    );
    assert!(matches!(sub, IpcResponse::Ok { .. }));

    let streams = client.send_request("r3", RequestMethod::AudioListStreams);
    assert!(matches!(streams, IpcResponse::Ok { .. }));

    let set_vol = client.send_request(
        "r4",
        RequestMethod::AudioSetStreamVolume {
            stream_id: 42,
            volume: 1.25,
        },
    );
    match set_vol {
        IpcResponse::Ok { result, .. } => {
            assert_eq!(result.get("volume"), Some(&JsonValue::Number(1.25)));
        }
        IpcResponse::Err { error, .. } => panic!("setStreamVolume failed: {error}"),
    }

    let set_mute = client.send_request(
        "r5",
        RequestMethod::AudioSetStreamMuted {
            stream_id: 42,
            muted: true,
        },
    );
    assert!(matches!(set_mute, IpcResponse::Ok { .. }));

    let outputs = client.send_request("r6", RequestMethod::AudioListOutputs);
    assert!(matches!(outputs, IpcResponse::Ok { .. }));

    let set_default = client.send_request(
        "r7",
        RequestMethod::AudioSetDefaultOutput { output_id: 9 },
    );
    assert!(matches!(set_default, IpcResponse::Ok { .. }));

    let unsub = client.send_request(
        "r8",
        RequestMethod::StreamUnsubscribe {
            channel: StreamChannel::Audio,
        },
    );
    assert!(matches!(unsub, IpcResponse::Ok { .. }));

    let players = client.send_request("r9", RequestMethod::MediaListPlayers);
    assert!(matches!(players, IpcResponse::Ok { .. }));

    let ctrl = client.send_request(
        "r10",
        RequestMethod::MediaControl {
            player_id: "org.mpris.MediaPlayer2.spotify".to_string(),
            action: MediaAction::PlayPause,
        },
    );
    match ctrl {
        IpcResponse::Ok { result, .. } => {
            assert_eq!(result.get("accepted"), Some(&JsonValue::Bool(true)));
        }
        IpcResponse::Err { error, .. } => panic!("media.control failed: {error}"),
    }

    let seek = client.send_request(
        "r11",
        RequestMethod::MediaSeek {
            player_id: "org.mpris.MediaPlayer2.spotify".to_string(),
            position_ms: 64_500,
        },
    );
    match seek {
        IpcResponse::Ok { result, .. } => {
            assert_eq!(result.get("positionMs"), Some(&JsonValue::Number(64_500.0)));
        }
        IpcResponse::Err { error, .. } => panic!("media.seek failed: {error}"),
    }

    let lyrics1 = client.send_request(
        "r12",
        RequestMethod::LyricsGet {
            artist: "Đen".to_string(),
            title: "Mang Tiền Về Cho Mẹ".to_string(),
            album: Some("Single".to_string()),
            duration_sec: Some(405),
        },
    );
    match lyrics1 {
        IpcResponse::Ok { result, .. } => {
            let parsed = decode_lyrics_response(&result).unwrap();
            assert_eq!(parsed.source, LyricsSource::Lrclib);
            assert_eq!(parsed.synced_lines.len(), 2);
        }
        IpcResponse::Err { error, .. } => panic!("lyrics.get failed: {error}"),
    }

    let lyrics2 = client.send_request(
        "r12b",
        RequestMethod::LyricsGet {
            artist: "Đen".to_string(),
            title: "Mang Tiền Về Cho Mẹ".to_string(),
            album: Some("Single".to_string()),
            duration_sec: Some(405),
        },
    );
    match lyrics2 {
        IpcResponse::Ok { result, .. } => {
            let parsed = decode_lyrics_response(&result).unwrap();
            assert_eq!(parsed.source, LyricsSource::Cache);
        }
        IpcResponse::Err { error, .. } => panic!("cached lyrics.get failed: {error}"),
    }

    let battery = client.send_request("r13", RequestMethod::BatteryGetState);
    match battery {
        IpcResponse::Ok { result, .. } => {
            assert_eq!(result.get("lowSticky"), Some(&JsonValue::Bool(true)));
        }
        IpcResponse::Err { error, .. } => panic!("battery.getState failed: {error}"),
    }

    let bt = client.send_request("r14", RequestMethod::BluetoothListDevices);
    assert!(matches!(bt, IpcResponse::Ok { .. }));

    let pulse = client.send_request("r15", RequestMethod::PulseGetSnapshot);
    match pulse {
        IpcResponse::Ok { result, .. } => {
            assert_eq!(result.get("ramTotalMb"), Some(&JsonValue::Number(32_768.0)));
        }
        IpcResponse::Err { error, .. } => panic!("pulse.getSnapshot failed: {error}"),
    }

    let dl = client.send_request("r16", RequestMethod::DownloadsList);
    match dl {
        IpcResponse::Ok { result, .. } => {
            let Some(JsonValue::Array(items)) = result.get("items") else {
                panic!("downloads.list must return items array");
            };
            assert_eq!(items.len(), 1);
        }
        IpcResponse::Err { error, .. } => panic!("downloads.list failed: {error}"),
    }

    let zip_out = harness.root_dir.join("bundle.zip");
    let zip_resp = client.send_request(
        "r17",
        RequestMethod::TrayCompressZip {
            paths: vec![dl_file.to_string_lossy().into_owned()],
            output_path: zip_out.to_string_lossy().into_owned(),
        },
    );
    match zip_resp {
        IpcResponse::Ok { result, .. } => {
            assert_eq!(result.get("itemCount"), Some(&JsonValue::Number(1.0)));
            assert!(zip_out.exists());
        }
        IpcResponse::Err { error, .. } => panic!("tray.compressZip failed: {error}"),
    }

    let open_resp = client.send_request(
        "r18",
        RequestMethod::TrayOpenPath {
            path: zip_out.to_string_lossy().into_owned(),
        },
    );
    match open_resp {
        IpcResponse::Ok { result, .. } => {
            assert_eq!(result.get("opened"), Some(&JsonValue::Bool(true)));
            assert_eq!(harness.tray_mock.opened_paths.lock().unwrap().len(), 1);
        }
        IpcResponse::Err { error, .. } => panic!("tray.openPath failed: {error}"),
    }

    let bad = client.send_raw_line(concat!(
        r#"{"protocolVersion":"1.0","kind":"request","id":"bad-1","#,
        r#""method":"unknown.op","params":{}}"#
    ));
    match bad {
        IpcResponse::Err { id, error } => {
            assert_eq!(id, "bad-1");
            assert_eq!(error.code, IpcErrorCode::UnknownMethod);
        }
        IpcResponse::Ok { .. } => panic!("unknown method must fail"),
    }
}

#[test]
fn demand_driven_samplers_zero_ticks_when_idle_and_cleanup_on_disconnect() {
    let harness = TestHarness::new("demand");

    thread::sleep(Duration::from_millis(80));
    assert_eq!(harness.server.active_count(StreamChannel::Fft), 0);
    assert_eq!(harness.server.active_count(StreamChannel::Pulse), 0);
    assert_eq!(harness.server.fft_tick_count(), 0);
    assert_eq!(harness.server.pulse_tick_count(), 0);

    let mut c1 = harness.connect();
    let mut c2 = harness.connect();

    let r1 = c1.send_request(
        "s1",
        RequestMethod::StreamSubscribe {
            channel: StreamChannel::Fft,
        },
    );
    assert!(matches!(r1, IpcResponse::Ok { .. }));
    let r2 = c1.send_request(
        "s2",
        RequestMethod::StreamSubscribe {
            channel: StreamChannel::Pulse,
        },
    );
    assert!(matches!(r2, IpcResponse::Ok { .. }));

    let r3 = c2.send_request(
        "s3",
        RequestMethod::StreamSubscribe {
            channel: StreamChannel::Fft,
        },
    );
    match r3 {
        IpcResponse::Ok { result, .. } => {
            assert_eq!(result.get("activeCount"), Some(&JsonValue::Number(2.0)));
        }
        IpcResponse::Err { error, .. } => panic!("c2 subscribe failed: {error}"),
    }

    let fft_evt = c1.wait_for_event(|evt| matches!(evt, IpcEvent::FftFrame(_)));
    if let IpcEvent::FftFrame(frame) = fft_evt {
        assert_eq!(frame.bands.len(), FFT_BAND_COUNT);
        for b in frame.bands {
            assert!((0.0..=1.0).contains(&b));
        }
    }

    let pulse_evt = c1.wait_for_event(|evt| matches!(evt, IpcEvent::PulseSample(_)));
    assert!(matches!(pulse_evt, IpcEvent::PulseSample(_)));

    drop(c1);
    for _ in 0..50 {
        if harness.server.active_count(StreamChannel::Pulse) == 0
            && harness.server.active_count(StreamChannel::Fft) == 1
        {
            break;
        }
        thread::sleep(Duration::from_millis(10));
    }
    assert_eq!(harness.server.active_count(StreamChannel::Pulse), 0);
    assert_eq!(harness.server.active_count(StreamChannel::Fft), 1);

    let pulse_ticks_after_drop = harness.server.pulse_tick_count();
    thread::sleep(Duration::from_millis(80));
    assert_eq!(harness.server.pulse_tick_count(), pulse_ticks_after_drop);

    let unsub = c2.send_request(
        "u1",
        RequestMethod::StreamUnsubscribe {
            channel: StreamChannel::Fft,
        },
    );
    match unsub {
        IpcResponse::Ok { result, .. } => {
            assert_eq!(result.get("activeCount"), Some(&JsonValue::Number(0.0)));
        }
        IpcResponse::Err { error, .. } => panic!("c2 unsubscribe failed: {error}"),
    }

    let fft_ticks_after_unsub = harness.server.fft_tick_count();
    thread::sleep(Duration::from_millis(80));
    assert_eq!(harness.server.fft_tick_count(), fft_ticks_after_unsub);
}
