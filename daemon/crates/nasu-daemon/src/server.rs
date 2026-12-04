use std::collections::BTreeMap;
use std::fs;
use std::io::{self, BufRead, BufReader, Write};
use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use nasu_protocol::json::{parse_json, JsonValue};
use nasu_protocol::{
    decode_ndjson_line, encode_ndjson_line, IpcErrorCode, IpcEvent, IpcMessage, IpcRequest,
    IpcResponse, ProtocolError, RequestMethod, StreamChannel, IPC_PROTOCOL_VERSION,
};

use crate::audio::{
    encode_audio_output, encode_audio_stream, AudioBackend, AudioService, WpctlAudioBackend,
};
use crate::battery::{encode_battery_state, BatteryBackend, BatteryService, LinuxBatteryBackend};
use crate::bluetooth::{encode_bluetooth_device, BluetoothBackend, BluezDbusBackend};
use crate::downloads::{encode_download_item, DownloadsService};
use crate::fft::{AudioCaptureSource, FftAnalyzer, PipeWireCaptureSource, FFT_WINDOW_SIZE};
use crate::lyrics::{encode_lyrics_response, CurlLrclibClient, LrclibClient, LyricsService};
use crate::media::{encode_media_player_state, MediaBackend, MprisDbusBackend};
use crate::pulse::{encode_pulse_sample, LinuxProcPulseReader, PulseReader, PulseSampler};
use crate::subscription::SubscriptionRegistry;
use crate::tray::{SystemTrayBackend, TrayBackend};
use crate::{now_unix_ms, DaemonConfig};

type ClientWriter = Arc<Mutex<UnixStream>>;
type ClientMap = Mutex<BTreeMap<u64, ClientWriter>>;
type SamplerMap = Mutex<BTreeMap<StreamChannel, SamplerHandle>>;

pub struct DaemonServices {
    pub audio: Arc<AudioService>,
    pub media: Arc<dyn MediaBackend>,
    pub fft_capture: Arc<dyn AudioCaptureSource>,
    pub fft_analyzer: Arc<Mutex<FftAnalyzer>>,
    pub lyrics: Arc<LyricsService>,
    pub battery: Arc<BatteryService>,
    pub bluetooth: Arc<dyn BluetoothBackend>,
    pub pulse: Arc<Mutex<PulseSampler>>,
    pub downloads: Arc<Mutex<DownloadsService>>,
    pub tray: Arc<dyn TrayBackend>,
}

impl DaemonServices {
    pub fn system(config: &DaemonConfig) -> Self {
        let audio_backend: Arc<dyn AudioBackend> = Arc::new(WpctlAudioBackend::new());
        let media_backend: Arc<dyn MediaBackend> = Arc::new(MprisDbusBackend::new());
        let fft_capture: Arc<dyn AudioCaptureSource> = Arc::new(PipeWireCaptureSource::new());
        let lyrics_client: Arc<dyn LrclibClient> = Arc::new(CurlLrclibClient::new());
        let battery_backend: Arc<dyn BatteryBackend> = Arc::new(LinuxBatteryBackend::new());
        let bluetooth_backend: Arc<dyn BluetoothBackend> = Arc::new(BluezDbusBackend::new());
        let pulse_reader: Arc<dyn PulseReader> = Arc::new(LinuxProcPulseReader::new());
        let tray_backend: Arc<dyn TrayBackend> = Arc::new(SystemTrayBackend::new());

        Self {
            audio: Arc::new(AudioService::new(audio_backend)),
            media: media_backend,
            fft_capture,
            fft_analyzer: Arc::new(Mutex::new(FftAnalyzer::default())),
            lyrics: Arc::new(LyricsService::new(
                config.lyrics_cache_dir.clone(),
                lyrics_client,
            )),
            battery: Arc::new(BatteryService::new(battery_backend)),
            bluetooth: bluetooth_backend,
            pulse: Arc::new(Mutex::new(PulseSampler::new(pulse_reader))),
            downloads: Arc::new(Mutex::new(DownloadsService::new(
                config.downloads_dir.clone(),
            ))),
            tray: tray_backend,
        }
    }
}

struct SamplerHandle {
    running: Arc<AtomicBool>,
    join: Option<JoinHandle<()>>,
}

struct ServerState {
    config: DaemonConfig,
    services: DaemonServices,
    started_at: Instant,
    next_client_id: AtomicU64,
    shutdown: AtomicBool,
    registry: Mutex<SubscriptionRegistry>,
    clients: ClientMap,
    samplers: SamplerMap,
    fft_ticks: AtomicU64,
    pulse_ticks: AtomicU64,
}

impl ServerState {
    fn active_count(&self, channel: StreamChannel) -> usize {
        self.registry
            .lock()
            .map(|r| r.active_count(channel))
            .unwrap_or(0)
    }

    fn broadcast_event(&self, channel: StreamChannel, event: IpcEvent) {
        let subscriber_ids = match self.registry.lock() {
            Ok(reg) => reg.subscribers_for(channel),
            Err(_) => return,
        };
        if subscriber_ids.is_empty() {
            return;
        }
        let encoded = encode_ndjson_line(&IpcMessage::Event(event));
        let writers: Vec<ClientWriter> = match self.clients.lock() {
            Ok(clients) => subscriber_ids
                .iter()
                .filter_map(|id| clients.get(id).cloned())
                .collect(),
            Err(_) => return,
        };
        for writer in writers {
            let _ = write_line_to_client(&writer, &encoded);
        }
    }

    fn stop_sampler(&self, channel: StreamChannel) {
        let handle = self
            .samplers
            .lock()
            .ok()
            .and_then(|mut s| s.remove(&channel));
        if let Some(mut h) = handle {
            h.running.store(false, Ordering::SeqCst);
            if channel == StreamChannel::Fft {
                self.services.fft_capture.stop();
            }
            if let Some(join) = h.join.take() {
                let _ = join.join();
            }
        }
    }

    fn stop_all_samplers(&self) {
        let handles: Vec<(StreamChannel, SamplerHandle)> = self
            .samplers
            .lock()
            .ok()
            .map(|mut map| {
                let keys: Vec<StreamChannel> = map.keys().copied().collect();
                keys.into_iter()
                    .filter_map(|k| map.remove(&k).map(|h| (k, h)))
                    .collect()
            })
            .unwrap_or_default();

        for (channel, mut handle) in handles {
            handle.running.store(false, Ordering::SeqCst);
            if channel == StreamChannel::Fft {
                self.services.fft_capture.stop();
            }
            if let Some(join) = handle.join.take() {
                let _ = join.join();
            }
        }
    }

    fn disconnect_client(&self, client_id: u64) {
        if let Ok(mut clients) = self.clients.lock() {
            clients.remove(&client_id);
        }
        let stopped = self
            .registry
            .lock()
            .map(|mut reg| reg.disconnect_client(client_id))
            .unwrap_or_default();
        for channel in stopped {
            self.stop_sampler(channel);
        }
    }
}

pub struct DaemonServerHandle {
    socket_path: PathBuf,
    state: Arc<ServerState>,
    accept_thread: Option<JoinHandle<()>>,
}

impl DaemonServerHandle {
    pub fn socket_path(&self) -> &Path {
        &self.socket_path
    }

    pub fn active_count(&self, channel: StreamChannel) -> usize {
        self.state.active_count(channel)
    }

    pub fn fft_tick_count(&self) -> u64 {
        self.state.fft_ticks.load(Ordering::SeqCst)
    }

    pub fn pulse_tick_count(&self) -> u64 {
        self.state.pulse_ticks.load(Ordering::SeqCst)
    }

    pub fn wait(&mut self) {
        if let Some(handle) = self.accept_thread.take() {
            let _ = handle.join();
        }
    }

    pub fn shutdown(&mut self) {
        self.state.shutdown.store(true, Ordering::SeqCst);
        self.state.stop_all_samplers();
        if let Some(handle) = self.accept_thread.take() {
            let _ = handle.join();
        }
        let _ = fs::remove_file(&self.socket_path);
    }
}

impl Drop for DaemonServerHandle {
    fn drop(&mut self) {
        self.shutdown();
    }
}

pub struct DaemonServer;

impl DaemonServer {
    pub fn bind(config: DaemonConfig, services: DaemonServices) -> io::Result<DaemonServerHandle> {
        let socket_path = PathBuf::from(&config.socket_path);
        if let Some(parent) = socket_path.parent().filter(|p| !p.as_os_str().is_empty()) {
            fs::create_dir_all(parent)?;
        }
        if socket_path.exists() {
            fs::remove_file(&socket_path)?;
        }

        let listener = UnixListener::bind(&socket_path)?;
        fs::set_permissions(&socket_path, fs::Permissions::from_mode(0o600))?;
        listener.set_nonblocking(true)?;

        let state = Arc::new(ServerState {
            config,
            services,
            started_at: Instant::now(),
            next_client_id: AtomicU64::new(1),
            shutdown: AtomicBool::new(false),
            registry: Mutex::new(SubscriptionRegistry::new()),
            clients: Mutex::new(BTreeMap::new()),
            samplers: Mutex::new(BTreeMap::new()),
            fft_ticks: AtomicU64::new(0),
            pulse_ticks: AtomicU64::new(0),
        });

        let accept_state = state.clone();
        let accept_thread = thread::spawn(move || {
            let mut client_threads: Vec<JoinHandle<()>> = Vec::new();
            while !accept_state.shutdown.load(Ordering::Relaxed) {
                match listener.accept() {
                    Ok((stream, _)) => {
                        reap_finished_threads(&mut client_threads);
                        let client_id = accept_state.next_client_id.fetch_add(1, Ordering::SeqCst);
                        let client_state = accept_state.clone();
                        let join = thread::spawn(move || {
                            handle_client_connection(client_state, client_id, stream);
                        });
                        client_threads.push(join);
                    }
                    Err(err) if err.kind() == io::ErrorKind::WouldBlock => {
                        reap_finished_threads(&mut client_threads);
                        thread::sleep(Duration::from_millis(10));
                    }
                    Err(_) => {
                        if accept_state.shutdown.load(Ordering::Relaxed) {
                            break;
                        }
                        thread::sleep(Duration::from_millis(10));
                    }
                }
            }
            for join in client_threads {
                let _ = join.join();
            }
        });

        Ok(DaemonServerHandle {
            socket_path,
            state,
            accept_thread: Some(accept_thread),
        })
    }
}

fn handle_client_connection(state: Arc<ServerState>, client_id: u64, stream: UnixStream) {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_millis(50)));
    let Ok(writer_clone) = stream.try_clone() else {
        return;
    };
    let writer = Arc::new(Mutex::new(writer_clone));
    if let Ok(mut clients) = state.clients.lock() {
        clients.insert(client_id, writer.clone());
    }

    let mut reader = BufReader::new(stream);
    let mut line = String::new();

    loop {
        if state.shutdown.load(Ordering::Relaxed) {
            break;
        }
        match reader.read_line(&mut line) {
            Ok(0) => break,
            Ok(_) => {
                let trimmed = line.trim().to_string();
                line.clear();
                if trimmed.is_empty() {
                    continue;
                }
                let response = handle_raw_frame(&state, client_id, &trimmed);
                let encoded = encode_ndjson_line(&IpcMessage::Response(response));
                if write_line_to_client(&writer, &encoded).is_err() {
                    break;
                }
            }
            Err(err)
                if matches!(
                    err.kind(),
                    io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut
                ) =>
            {
                continue;
            }
            Err(_) => break,
        }
    }

    state.disconnect_client(client_id);
}

fn write_line_to_client(writer: &ClientWriter, line: &str) -> io::Result<()> {
    let mut stream = writer
        .lock()
        .map_err(|_| io::Error::other("client writer lock poisoned"))?;
    stream.write_all(line.as_bytes())?;
    stream.flush()
}

fn handle_raw_frame(state: &Arc<ServerState>, client_id: u64, line: &str) -> IpcResponse {
    match decode_ndjson_line(line) {
        Ok(IpcMessage::Request(req)) => dispatch_request(state, client_id, req),
        Ok(_) => IpcResponse::Err {
            id: extract_request_id(line),
            error: ProtocolError::new(
                IpcErrorCode::InvalidFrame,
                "daemon accepts only request envelopes from clients",
            ),
        },
        Err(error) => IpcResponse::Err {
            id: extract_request_id(line),
            error,
        },
    }
}

fn extract_request_id(raw_line: &str) -> String {
    if let Ok(JsonValue::Object(map)) = parse_json(raw_line) {
        if let Some(JsonValue::String(id)) = map.get("id") {
            if !id.is_empty() {
                return id.clone();
            }
        }
    }
    "unknown".to_string()
}

fn dispatch_request(state: &Arc<ServerState>, client_id: u64, req: IpcRequest) -> IpcResponse {
    let id = req.id;
    let outcome = match req.method {
        RequestMethod::DaemonPing => {
            let mut result = BTreeMap::new();
            result.insert("status".to_string(), JsonValue::String("ok".to_string()));
            result.insert(
                "daemonVersion".to_string(),
                JsonValue::String(env!("CARGO_PKG_VERSION").to_string()),
            );
            result.insert(
                "protocolVersion".to_string(),
                JsonValue::String(IPC_PROTOCOL_VERSION.to_string()),
            );
            result.insert(
                "uptimeMs".to_string(),
                JsonValue::Number(state.started_at.elapsed().as_millis() as f64),
            );
            Ok(result)
        }
        RequestMethod::StreamSubscribe { channel } => {
            let transition = state
                .registry
                .lock()
                .map_err(|_| {
                    ProtocolError::new(IpcErrorCode::InternalError, "registry lock poisoned")
                })
                .map(|mut reg| reg.subscribe(client_id, channel));
            match transition {
                Ok(t) => {
                    if t.should_start_sampler {
                        start_sampler(state.clone(), channel);
                    }
                    let mut result = BTreeMap::new();
                    result.insert(
                        "channel".to_string(),
                        JsonValue::String(channel.as_str().to_string()),
                    );
                    result.insert(
                        "activeCount".to_string(),
                        JsonValue::Number(t.active_count as f64),
                    );
                    Ok(result)
                }
                Err(e) => Err(e),
            }
        }
        RequestMethod::StreamUnsubscribe { channel } => {
            let transition = state
                .registry
                .lock()
                .map_err(|_| {
                    ProtocolError::new(IpcErrorCode::InternalError, "registry lock poisoned")
                })
                .map(|mut reg| reg.unsubscribe(client_id, channel));
            match transition {
                Ok(t) => {
                    if t.should_stop_sampler {
                        state.stop_sampler(channel);
                    }
                    let mut result = BTreeMap::new();
                    result.insert(
                        "channel".to_string(),
                        JsonValue::String(channel.as_str().to_string()),
                    );
                    result.insert(
                        "activeCount".to_string(),
                        JsonValue::Number(t.active_count as f64),
                    );
                    Ok(result)
                }
                Err(e) => Err(e),
            }
        }
        RequestMethod::AudioListStreams => state.services.audio.list_streams().map(|streams| {
            let mut result = BTreeMap::new();
            result.insert(
                "streams".to_string(),
                JsonValue::Array(streams.iter().map(encode_audio_stream).collect()),
            );
            result
        }),
        RequestMethod::AudioSetStreamVolume { stream_id, volume } => state
            .services
            .audio
            .set_stream_volume(stream_id, volume)
            .map(|applied| {
                if let Ok(evt) = state.services.audio.snapshot_event() {
                    state.broadcast_event(StreamChannel::Audio, evt);
                }
                let mut result = BTreeMap::new();
                result.insert("streamId".to_string(), JsonValue::Number(stream_id as f64));
                result.insert("volume".to_string(), JsonValue::Number(applied));
                result
            }),
        RequestMethod::AudioSetStreamMuted { stream_id, muted } => state
            .services
            .audio
            .set_stream_muted(stream_id, muted)
            .map(|applied| {
                if let Ok(evt) = state.services.audio.snapshot_event() {
                    state.broadcast_event(StreamChannel::Audio, evt);
                }
                let mut result = BTreeMap::new();
                result.insert("streamId".to_string(), JsonValue::Number(stream_id as f64));
                result.insert("muted".to_string(), JsonValue::Bool(applied));
                result
            }),
        RequestMethod::AudioListOutputs => state.services.audio.list_outputs().map(|outputs| {
            let mut result = BTreeMap::new();
            result.insert(
                "outputs".to_string(),
                JsonValue::Array(outputs.iter().map(encode_audio_output).collect()),
            );
            result
        }),
        RequestMethod::AudioSetDefaultOutput { output_id } => state
            .services
            .audio
            .set_default_output(output_id)
            .map(|()| {
                if let Ok(evt) = state.services.audio.snapshot_event() {
                    state.broadcast_event(StreamChannel::Audio, evt);
                }
                let mut result = BTreeMap::new();
                result.insert("outputId".to_string(), JsonValue::Number(output_id as f64));
                result
            }),
        RequestMethod::MediaListPlayers => state.services.media.list_players().map(|players| {
            let mut result = BTreeMap::new();
            let encoded = players
                .iter()
                .map(|p| JsonValue::Object(encode_media_player_state(p)))
                .collect();
            result.insert("players".to_string(), JsonValue::Array(encoded));
            result
        }),
        RequestMethod::MediaControl { player_id, action } => state
            .services
            .media
            .control(&player_id, action)
            .map(|accepted| {
                if let Ok(players) = state.services.media.list_players() {
                    if let Some(p) = players.into_iter().find(|item| item.player_id == player_id) {
                        state.broadcast_event(StreamChannel::Media, IpcEvent::MediaState(p));
                    }
                }
                let mut result = BTreeMap::new();
                result.insert("playerId".to_string(), JsonValue::String(player_id));
                result.insert("accepted".to_string(), JsonValue::Bool(accepted));
                result
            }),
        RequestMethod::MediaSeek {
            player_id,
            position_ms,
        } => state
            .services
            .media
            .seek(&player_id, position_ms)
            .map(|pos| {
                if let Ok(players) = state.services.media.list_players() {
                    if let Some(p) = players.into_iter().find(|item| item.player_id == player_id) {
                        state.broadcast_event(StreamChannel::Media, IpcEvent::MediaState(p));
                    }
                }
                let mut result = BTreeMap::new();
                result.insert("playerId".to_string(), JsonValue::String(player_id));
                result.insert("positionMs".to_string(), JsonValue::Number(pos as f64));
                result
            }),
        RequestMethod::LyricsGet {
            artist,
            title,
            album,
            duration_sec,
        } => state
            .services
            .lyrics
            .get_lyrics(&artist, &title, album.as_deref(), duration_sec)
            .map(|resp| encode_lyrics_response(&resp)),
        RequestMethod::BatteryGetState => state
            .services
            .battery
            .get_state()
            .map(|b| encode_battery_state(&b)),
        RequestMethod::BluetoothListDevices => {
            state.services.bluetooth.list_devices().map(|devices| {
                let mut result = BTreeMap::new();
                result.insert(
                    "devices".to_string(),
                    JsonValue::Array(devices.iter().map(encode_bluetooth_device).collect()),
                );
                result
            })
        }
        RequestMethod::PulseGetSnapshot => state
            .services
            .pulse
            .lock()
            .map_err(|_| ProtocolError::new(IpcErrorCode::InternalError, "pulse lock poisoned"))
            .and_then(|mut sampler| sampler.latest_or_sample(now_unix_ms()))
            .map(|sample| encode_pulse_sample(&sample)),
        RequestMethod::DownloadsList => state
            .services
            .downloads
            .lock()
            .map_err(|_| ProtocolError::new(IpcErrorCode::InternalError, "downloads lock poisoned"))
            .and_then(|mut svc| svc.list_downloads(now_unix_ms()))
            .map(|items| {
                let mut result = BTreeMap::new();
                result.insert(
                    "items".to_string(),
                    JsonValue::Array(items.iter().map(encode_download_item).collect()),
                );
                result
            }),
        RequestMethod::TrayCompressZip { paths, output_path } => {
            state.services.tray.compress_zip(&paths, &output_path).map(
                |(archive_path, item_count)| {
                    let mut result = BTreeMap::new();
                    result.insert("archivePath".to_string(), JsonValue::String(archive_path));
                    result.insert(
                        "itemCount".to_string(),
                        JsonValue::Number(item_count as f64),
                    );
                    result
                },
            )
        }
        RequestMethod::TrayOpenPath { path } => {
            state.services.tray.open_path(&path).map(|opened| {
                let mut result = BTreeMap::new();
                result.insert("opened".to_string(), JsonValue::Bool(opened));
                result
            })
        }
    };

    match outcome {
        Ok(result) => IpcResponse::Ok { id, result },
        Err(error) => IpcResponse::Err { id, error },
    }
}

fn reap_finished_threads(threads: &mut Vec<JoinHandle<()>>) {
    let mut idx = 0;
    while idx < threads.len() {
        if threads[idx].is_finished() {
            let handle = threads.swap_remove(idx);
            let _ = handle.join();
        } else {
            idx += 1;
        }
    }
}

fn start_sampler(state: Arc<ServerState>, channel: StreamChannel) {
    let stale_handle = {
        let Ok(mut samplers) = state.samplers.lock() else {
            return;
        };
        let is_finished = samplers
            .get(&channel)
            .map(|h| h.join.as_ref().is_none_or(JoinHandle::is_finished));
        match is_finished {
            Some(false) => return,
            Some(true) => samplers.remove(&channel),
            None => None,
        }
    };
    if let Some(join) = stale_handle.and_then(|mut stale| stale.join.take()) {
        let _ = join.join();
    }

    let Ok(mut samplers) = state.samplers.lock() else {
        return;
    };
    if samplers.contains_key(&channel) {
        return;
    }
    if state.shutdown.load(Ordering::Relaxed) || state.active_count(channel) == 0 {
        return;
    }

    let running = Arc::new(AtomicBool::new(true));
    let running_clone = running.clone();
    let state_clone = state.clone();

    let join = thread::spawn(move || {
        run_sampler_loop(state_clone, channel, running_clone);
    });

    samplers.insert(
        channel,
        SamplerHandle {
            running,
            join: Some(join),
        },
    );
}

fn run_sampler_loop(state: Arc<ServerState>, channel: StreamChannel, running: Arc<AtomicBool>) {
    let interval_ms = match channel {
        StreamChannel::Fft => state.config.fft_interval_ms.max(10),
        StreamChannel::Pulse => state.config.pulse_interval_ms.max(10),
        _ => state.config.poll_interval_ms.max(20),
    };

    while running.load(Ordering::Relaxed) && !state.shutdown.load(Ordering::Relaxed) {
        if state.active_count(channel) == 0 {
            break;
        }
        tick_channel(&state, channel);
        sleep_interruptible(interval_ms, &running, &state.shutdown);
    }

    if channel == StreamChannel::Fft {
        state.services.fft_capture.stop();
    }
}

fn tick_channel(state: &ServerState, channel: StreamChannel) {
    let now = now_unix_ms();
    match channel {
        StreamChannel::Fft => {
            state.fft_ticks.fetch_add(1, Ordering::SeqCst);
            let pcm = state.services.fft_capture.capture_pcm(FFT_WINDOW_SIZE);
            if let Ok(mut analyzer) = state.services.fft_analyzer.lock() {
                let frame = match pcm {
                    Some(samples) => analyzer.process_pcm(&samples, now),
                    None => analyzer.decay_silence(now),
                };
                state.broadcast_event(StreamChannel::Fft, IpcEvent::FftFrame(frame));
            }
        }
        StreamChannel::Pulse => {
            state.pulse_ticks.fetch_add(1, Ordering::SeqCst);
            if let Ok(mut sampler) = state.services.pulse.lock() {
                if let Ok(sample) = sampler.sample_now(now) {
                    state.broadcast_event(StreamChannel::Pulse, IpcEvent::PulseSample(sample));
                }
            }
        }
        StreamChannel::Audio => {
            if let Ok(evt) = state.services.audio.snapshot_event() {
                state.broadcast_event(StreamChannel::Audio, evt);
            }
        }
        StreamChannel::Media => {
            if let Ok(players) = state.services.media.list_players() {
                for player in players {
                    state.broadcast_event(StreamChannel::Media, IpcEvent::MediaState(player));
                }
            }
        }
        StreamChannel::Battery => {
            if let Ok(battery) = state.services.battery.get_state() {
                state.broadcast_event(StreamChannel::Battery, IpcEvent::BatteryState(battery));
            }
        }
        StreamChannel::Bluetooth => {
            if let Ok(devices) = state.services.bluetooth.list_devices() {
                for device in devices {
                    state.broadcast_event(
                        StreamChannel::Bluetooth,
                        IpcEvent::BluetoothEvent(device),
                    );
                }
            }
        }
        StreamChannel::Downloads => {
            if let Ok(mut downloads) = state.services.downloads.lock() {
                if let Ok(items) = downloads.list_downloads(now) {
                    state.broadcast_event(
                        StreamChannel::Downloads,
                        IpcEvent::DownloadsUpdate { items },
                    );
                }
            }
        }
    }
}

fn sleep_interruptible(total_ms: u64, running: &AtomicBool, shutdown: &AtomicBool) {
    let mut remaining = total_ms;
    while remaining > 0 {
        if !running.load(Ordering::Relaxed) || shutdown.load(Ordering::Relaxed) {
            break;
        }
        let step = remaining.min(10);
        thread::sleep(Duration::from_millis(step));
        remaining = remaining.saturating_sub(step);
    }
}
