use std::collections::{BTreeMap, VecDeque};
use std::fs;
use std::path::Path;
use std::sync::Arc;

use nasu_protocol::json::JsonValue;
use nasu_protocol::{IpcErrorCode, ProtocolError, PulseSample};

pub const PULSE_HISTORY_CAPACITY: usize = 40;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CpuTimes {
    pub total: u64,
    pub idle: u64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct RawPulseCounters {
    pub timestamp_ms: u64,
    pub cpu: Option<CpuTimes>,
    pub ram_used_mb: u64,
    pub ram_total_mb: u64,
    pub gpu_percent: Option<f64>,
    pub net_rx_bytes: u64,
    pub net_tx_bytes: u64,
    pub power_watts: Option<f64>,
}

pub trait PulseReader: Send + Sync {
    fn read_counters(&self, timestamp_ms: u64) -> Result<RawPulseCounters, ProtocolError>;
}

pub struct PulseSampler {
    reader: Arc<dyn PulseReader>,
    prev_cpu: Option<CpuTimes>,
    prev_net: Option<(u64, u64, u64)>,
    history: VecDeque<PulseSample>,
}

impl PulseSampler {
    pub fn new(reader: Arc<dyn PulseReader>) -> Self {
        Self {
            reader,
            prev_cpu: None,
            prev_net: None,
            history: VecDeque::with_capacity(PULSE_HISTORY_CAPACITY),
        }
    }

    pub fn sample_now(&mut self, timestamp_ms: u64) -> Result<PulseSample, ProtocolError> {
        let counters = self.reader.read_counters(timestamp_ms)?;

        let cpu_percent = match (self.prev_cpu, counters.cpu) {
            (Some(prev), Some(curr)) => compute_cpu_percent(prev, curr),
            _ => 0.0,
        };
        if counters.cpu.is_some() {
            self.prev_cpu = counters.cpu;
        }

        let (net_rx_bps, net_tx_bps) = match self.prev_net {
            Some((prev_ts, prev_rx, prev_tx)) => {
                let elapsed_ms = counters.timestamp_ms.saturating_sub(prev_ts);
                (
                    compute_net_bps(prev_rx, counters.net_rx_bytes, elapsed_ms),
                    compute_net_bps(prev_tx, counters.net_tx_bytes, elapsed_ms),
                )
            }
            None => (0, 0),
        };
        self.prev_net = Some((
            counters.timestamp_ms,
            counters.net_rx_bytes,
            counters.net_tx_bytes,
        ));

        let ram_total_mb = counters.ram_total_mb.max(1);
        let ram_used_mb = counters.ram_used_mb.min(ram_total_mb);

        let sample = PulseSample {
            timestamp_ms: counters.timestamp_ms,
            cpu_percent: cpu_percent.clamp(0.0, 100.0),
            ram_used_mb,
            ram_total_mb,
            gpu_percent: counters
                .gpu_percent
                .filter(|v| v.is_finite())
                .map(|v| v.clamp(0.0, 100.0)),
            net_rx_bps,
            net_tx_bps,
            power_watts: counters
                .power_watts
                .filter(|v| v.is_finite() && *v >= 0.0)
                .map(|v| v.min(10_000.0)),
        };

        if self.history.len() >= PULSE_HISTORY_CAPACITY {
            self.history.pop_front();
        }
        self.history.push_back(sample.clone());
        Ok(sample)
    }

    pub fn latest_or_sample(&mut self, timestamp_ms: u64) -> Result<PulseSample, ProtocolError> {
        if let Some(latest) = self.history.back() {
            return Ok(latest.clone());
        }
        self.sample_now(timestamp_ms)
    }

    pub fn history(&self) -> Vec<PulseSample> {
        self.history.iter().cloned().collect()
    }
}

#[derive(Debug, Default)]
pub struct LinuxProcPulseReader;

impl LinuxProcPulseReader {
    pub fn new() -> Self {
        Self
    }

    fn read_gpu_busy() -> Option<f64> {
        let drm = Path::new("/sys/class/drm");
        let entries = fs::read_dir(drm).ok()?;
        for entry in entries.flatten() {
            let candidate = entry.path().join("device").join("gpu_busy_percent");
            if let Ok(raw) = fs::read_to_string(candidate) {
                if let Some(pct) = parse_gpu_busy_percent(&raw) {
                    return Some(pct);
                }
            }
        }
        None
    }

    fn read_power_watts() -> Option<f64> {
        let ps = Path::new("/sys/class/power_supply");
        let entries = fs::read_dir(ps).ok()?;
        for entry in entries.flatten() {
            let dir = entry.path();
            if let Ok(power_raw) = fs::read_to_string(dir.join("power_now")) {
                if let Some(watts) = parse_power_watts_uw(&power_raw) {
                    return Some(watts);
                }
            }
            if let (Ok(curr_raw), Ok(volt_raw)) = (
                fs::read_to_string(dir.join("current_now")),
                fs::read_to_string(dir.join("voltage_now")),
            ) {
                if let (Ok(ua), Ok(uv)) = (
                    curr_raw.trim().parse::<f64>(),
                    volt_raw.trim().parse::<f64>(),
                ) {
                    let watts = (ua.abs() * uv.abs()) / 1_000_000_000_000.0;
                    if watts.is_finite() && watts >= 0.0 {
                        return Some(watts.min(10_000.0));
                    }
                }
            }
        }
        None
    }
}

impl PulseReader for LinuxProcPulseReader {
    fn read_counters(&self, timestamp_ms: u64) -> Result<RawPulseCounters, ProtocolError> {
        let stat_raw = fs::read_to_string("/proc/stat").map_err(|err| {
            ProtocolError::new(
                IpcErrorCode::Unavailable,
                format!("failed to read /proc/stat: {err}"),
            )
        })?;
        let mem_raw = fs::read_to_string("/proc/meminfo").map_err(|err| {
            ProtocolError::new(
                IpcErrorCode::Unavailable,
                format!("failed to read /proc/meminfo: {err}"),
            )
        })?;
        let net_raw = fs::read_to_string("/proc/net/dev").unwrap_or_default();

        let cpu = parse_proc_stat_cpu(&stat_raw);
        let (ram_used_mb, ram_total_mb) = parse_proc_meminfo(&mem_raw).unwrap_or((0, 1));
        let (net_rx_bytes, net_tx_bytes) = parse_proc_net_dev(&net_raw);
        let gpu_percent = Self::read_gpu_busy();
        let power_watts = Self::read_power_watts();

        Ok(RawPulseCounters {
            timestamp_ms,
            cpu,
            ram_used_mb,
            ram_total_mb,
            gpu_percent,
            net_rx_bytes,
            net_tx_bytes,
            power_watts,
        })
    }
}

pub fn parse_proc_stat_cpu(raw: &str) -> Option<CpuTimes> {
    let first_line = raw.lines().find(|line| line.starts_with("cpu "))?;
    let fields: Vec<u64> = first_line
        .split_whitespace()
        .skip(1)
        .filter_map(|tok| tok.parse::<u64>().ok())
        .collect();
    if fields.len() < 4 {
        return None;
    }
    let idle = fields[3].saturating_add(fields.get(4).copied().unwrap_or(0));
    let total = fields.iter().copied().fold(0u64, u64::saturating_add);
    Some(CpuTimes { total, idle })
}

pub fn compute_cpu_percent(prev: CpuTimes, curr: CpuTimes) -> f64 {
    let total_delta = curr.total.saturating_sub(prev.total);
    let idle_delta = curr.idle.saturating_sub(prev.idle);
    if total_delta == 0 {
        return 0.0;
    }
    let busy = total_delta.saturating_sub(idle_delta);
    ((busy as f64 / total_delta as f64) * 100.0).clamp(0.0, 100.0)
}

pub fn parse_proc_meminfo(raw: &str) -> Option<(u64, u64)> {
    let mut mem_total_kb: Option<u64> = None;
    let mut mem_available_kb: Option<u64> = None;
    let mut mem_free_kb = 0u64;
    let mut buffers_kb = 0u64;
    let mut cached_kb = 0u64;

    for line in raw.lines() {
        let Some((key, rest)) = line.split_once(':') else {
            continue;
        };
        let kb = rest
            .split_whitespace()
            .next()
            .and_then(|s| s.parse::<u64>().ok());
        let Some(val) = kb else {
            continue;
        };
        match key.trim() {
            "MemTotal" => mem_total_kb = Some(val),
            "MemAvailable" => mem_available_kb = Some(val),
            "MemFree" => mem_free_kb = val,
            "Buffers" => buffers_kb = val,
            "Cached" => cached_kb = val,
            _ => {}
        }
    }

    let total_kb = mem_total_kb?;
    let avail_kb = mem_available_kb.unwrap_or_else(|| {
        mem_free_kb
            .saturating_add(buffers_kb)
            .saturating_add(cached_kb)
    });
    let used_kb = total_kb.saturating_sub(avail_kb);
    let total_mb = (total_kb / 1024).max(1);
    let used_mb = (used_kb / 1024).min(total_mb);
    Some((used_mb, total_mb))
}

pub fn parse_proc_net_dev(raw: &str) -> (u64, u64) {
    let mut rx_total = 0u64;
    let mut tx_total = 0u64;
    for line in raw.lines().skip(2) {
        let Some((iface_raw, stats_raw)) = line.split_once(':') else {
            continue;
        };
        let iface = iface_raw.trim();
        if iface.is_empty() || iface == "lo" {
            continue;
        }
        let cols: Vec<u64> = stats_raw
            .split_whitespace()
            .filter_map(|tok| tok.parse::<u64>().ok())
            .collect();
        if cols.len() >= 9 {
            rx_total = rx_total.saturating_add(cols[0]);
            tx_total = tx_total.saturating_add(cols[8]);
        }
    }
    (rx_total, tx_total)
}

pub fn compute_net_bps(prev_bytes: u64, curr_bytes: u64, elapsed_ms: u64) -> u64 {
    if elapsed_ms == 0 {
        return 0;
    }
    let delta = curr_bytes.saturating_sub(prev_bytes);
    ((delta as u128 * 1000) / (elapsed_ms as u128)) as u64
}

pub fn parse_gpu_busy_percent(raw: &str) -> Option<f64> {
    let val = raw.trim().parse::<f64>().ok()?;
    if val.is_finite() {
        Some(val.clamp(0.0, 100.0))
    } else {
        None
    }
}

pub fn parse_power_watts_uw(raw: &str) -> Option<f64> {
    let uw = raw.trim().parse::<f64>().ok()?;
    if uw.is_finite() && uw >= 0.0 {
        Some((uw / 1_000_000.0).min(10_000.0))
    } else {
        None
    }
}

pub fn encode_pulse_sample(sample: &PulseSample) -> BTreeMap<String, JsonValue> {
    let mut map = BTreeMap::new();
    map.insert(
        "timestampMs".to_string(),
        JsonValue::Number(sample.timestamp_ms as f64),
    );
    map.insert(
        "cpuPercent".to_string(),
        JsonValue::Number(sample.cpu_percent.clamp(0.0, 100.0)),
    );
    map.insert(
        "ramUsedMb".to_string(),
        JsonValue::Number(sample.ram_used_mb as f64),
    );
    map.insert(
        "ramTotalMb".to_string(),
        JsonValue::Number(sample.ram_total_mb.max(1) as f64),
    );
    if let Some(gpu) = sample.gpu_percent {
        map.insert(
            "gpuPercent".to_string(),
            JsonValue::Number(gpu.clamp(0.0, 100.0)),
        );
    }
    map.insert(
        "netRxBps".to_string(),
        JsonValue::Number(sample.net_rx_bps as f64),
    );
    map.insert(
        "netTxBps".to_string(),
        JsonValue::Number(sample.net_tx_bps as f64),
    );
    if let Some(watts) = sample.power_watts {
        map.insert("powerWatts".to_string(), JsonValue::Number(watts.max(0.0)));
    }
    map
}

pub struct SequencePulseReader {
    frames: std::sync::Mutex<VecDeque<RawPulseCounters>>,
    last: std::sync::Mutex<RawPulseCounters>,
}

impl SequencePulseReader {
    pub fn new(frames: Vec<RawPulseCounters>) -> Self {
        let fallback = frames.last().cloned().unwrap_or(RawPulseCounters {
            timestamp_ms: 1000,
            cpu: Some(CpuTimes {
                total: 100,
                idle: 80,
            }),
            ram_used_mb: 4096,
            ram_total_mb: 16384,
            gpu_percent: Some(10.0),
            net_rx_bytes: 0,
            net_tx_bytes: 0,
            power_watts: Some(12.5),
        });
        Self {
            frames: std::sync::Mutex::new(VecDeque::from(frames)),
            last: std::sync::Mutex::new(fallback),
        }
    }
}

impl PulseReader for SequencePulseReader {
    fn read_counters(&self, timestamp_ms: u64) -> Result<RawPulseCounters, ProtocolError> {
        if let Ok(mut queue) = self.frames.lock() {
            if let Some(mut next) = queue.pop_front() {
                if next.timestamp_ms == 0 {
                    next.timestamp_ms = timestamp_ms;
                }
                if let Ok(mut last_guard) = self.last.lock() {
                    *last_guard = next.clone();
                }
                return Ok(next);
            }
        }
        let mut fallback = self
            .last
            .lock()
            .map_err(|_| ProtocolError::new(IpcErrorCode::InternalError, "pulse mock poisoned"))?
            .clone();
        fallback.timestamp_ms = timestamp_ms;
        Ok(fallback)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_proc_stat_meminfo_net_dev_gpu_and_power() {
        let stat1 = "cpu  100 0 50 850 0 0 0 0 0 0\ncpu0 50 0 25 425 0 0 0 0 0 0\n";
        let stat2 = "cpu  140 0 70 890 0 0 0 0 0 0\n";
        let c1 = parse_proc_stat_cpu(stat1).unwrap();
        let c2 = parse_proc_stat_cpu(stat2).unwrap();
        let cpu = compute_cpu_percent(c1, c2);
        assert!((cpu - 60.0).abs() < 1e-6);

        let meminfo = "\
MemTotal:       33554432 kB
MemFree:         4194304 kB
MemAvailable:   22020096 kB
";
        let (used, total) = parse_proc_meminfo(meminfo).unwrap();
        assert_eq!(total, 32_768);
        assert_eq!(used, 11_264);

        let net_dev = "\
Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo: 9999999   100    0    0    0     0          0         0  9999999   100    0    0    0     0       0          0
 wlan0: 1450000  1000    0    0    0     0          0         0   320000   500    0    0    0     0       0          0
  eth0:   50000    50    0    0    0     0          0         0    80000    40    0    0    0     0       0          0
";
        assert_eq!(parse_proc_net_dev(net_dev), (1_500_000, 400_000));
        assert_eq!(compute_net_bps(1_000_000, 2_500_000, 1000), 1_500_000);
        assert_eq!(parse_gpu_busy_percent("42\n"), Some(42.0));
        assert_eq!(parse_power_watts_uw("14800000\n"), Some(14.8));
    }

    #[test]
    fn pulse_ring_buffer_caps_at_40_samples() {
        let mut frames = Vec::new();
        for i in 0..55u64 {
            frames.push(RawPulseCounters {
                timestamp_ms: 1000 + i * 1000,
                cpu: Some(CpuTimes {
                    total: 1000 + i * 100,
                    idle: 800 + i * 75,
                }),
                ram_used_mb: 8192,
                ram_total_mb: 32768,
                gpu_percent: Some(12.0),
                net_rx_bytes: i * 100_000,
                net_tx_bytes: i * 25_000,
                power_watts: Some(14.0),
            });
        }
        let reader = Arc::new(SequencePulseReader::new(frames));
        let mut sampler = PulseSampler::new(reader);

        for i in 0..55u64 {
            let sample = sampler.sample_now(1000 + i * 1000).unwrap();
            if i > 0 {
                assert!((sample.cpu_percent - 25.0).abs() < 1e-6);
                assert_eq!(sample.net_rx_bps, 100_000);
                assert_eq!(sample.net_tx_bps, 25_000);
            }
        }

        let history = sampler.history();
        assert_eq!(history.len(), PULSE_HISTORY_CAPACITY);
        assert_eq!(history.first().unwrap().timestamp_ms, 16_000);
        assert_eq!(history.last().unwrap().timestamp_ms, 55_000);
    }
}
