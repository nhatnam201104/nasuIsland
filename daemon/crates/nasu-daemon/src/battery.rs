use std::collections::BTreeMap;
use std::fs;
use std::path::Path;
use std::process::Command;
use std::sync::{Arc, Mutex};

use nasu_protocol::json::JsonValue;
use nasu_protocol::{BatteryChargeState, BatteryState, IpcErrorCode, ProtocolError};

pub const LOW_BATTERY_THRESHOLD: f64 = 20.0;

#[derive(Debug, Clone, PartialEq)]
pub struct RawBatteryReading {
    pub percentage: f64,
    pub state: BatteryChargeState,
    pub time_to_empty_sec: Option<u64>,
    pub time_to_full_sec: Option<u64>,
}

pub fn compute_low_sticky(percentage: f64, state: BatteryChargeState, prev_sticky: bool) -> bool {
    let pct = if percentage.is_finite() {
        percentage.clamp(0.0, 100.0)
    } else {
        100.0
    };
    match state {
        BatteryChargeState::Discharging | BatteryChargeState::PendingDischarge => {
            pct <= LOW_BATTERY_THRESHOLD
        }
        BatteryChargeState::Charging
        | BatteryChargeState::Full
        | BatteryChargeState::PendingCharge => false,
        BatteryChargeState::Unknown => prev_sticky && pct <= LOW_BATTERY_THRESHOLD,
    }
}

pub trait BatteryBackend: Send + Sync {
    fn read_battery(&self) -> Result<RawBatteryReading, ProtocolError>;
}

pub struct BatteryService {
    backend: Arc<dyn BatteryBackend>,
    low_sticky: Mutex<bool>,
}

impl BatteryService {
    pub fn new(backend: Arc<dyn BatteryBackend>) -> Self {
        Self {
            backend,
            low_sticky: Mutex::new(false),
        }
    }

    pub fn get_state(&self) -> Result<BatteryState, ProtocolError> {
        let reading = self.backend.read_battery()?;
        let pct = if reading.percentage.is_finite() {
            reading.percentage.clamp(0.0, 100.0)
        } else {
            0.0
        };
        let mut sticky_guard = self.low_sticky.lock().map_err(|_| {
            ProtocolError::new(IpcErrorCode::InternalError, "battery state lock poisoned")
        })?;
        let next_sticky = compute_low_sticky(pct, reading.state, *sticky_guard);
        *sticky_guard = next_sticky;
        Ok(BatteryState {
            percentage: pct,
            state: reading.state,
            low_sticky: next_sticky,
            time_to_empty_sec: reading.time_to_empty_sec,
            time_to_full_sec: reading.time_to_full_sec,
        })
    }
}

#[derive(Debug, Default)]
pub struct LinuxBatteryBackend;

impl LinuxBatteryBackend {
    pub fn new() -> Self {
        Self
    }

    fn read_via_upower() -> Option<RawBatteryReading> {
        let output = Command::new("upower")
            .args(["-i", "/org/freedesktop/UPower/devices/DisplayDevice"])
            .output()
            .ok()?;
        if !output.status.success() {
            return None;
        }
        let stdout = String::from_utf8_lossy(&output.stdout);
        parse_upower_output(&stdout)
    }

    fn read_via_sysfs() -> Option<RawBatteryReading> {
        let base = Path::new("/sys/class/power_supply");
        let entries = fs::read_dir(base).ok()?;
        for entry in entries.flatten() {
            let name = entry.file_name();
            let name_str = name.to_string_lossy();
            if !name_str.starts_with("BAT") {
                continue;
            }
            let dir = entry.path();
            let capacity = fs::read_to_string(dir.join("capacity")).ok()?;
            let status = fs::read_to_string(dir.join("status")).unwrap_or_default();
            let energy_now = fs::read_to_string(dir.join("energy_now"))
                .or_else(|_| fs::read_to_string(dir.join("charge_now")))
                .ok();
            let energy_full = fs::read_to_string(dir.join("energy_full"))
                .or_else(|_| fs::read_to_string(dir.join("charge_full")))
                .ok();
            let power_now = fs::read_to_string(dir.join("power_now"))
                .or_else(|_| fs::read_to_string(dir.join("current_now")))
                .ok();
            if let Some(reading) = parse_sysfs_battery(
                &capacity,
                &status,
                energy_now.as_deref(),
                energy_full.as_deref(),
                power_now.as_deref(),
            ) {
                return Some(reading);
            }
        }
        None
    }
}

impl BatteryBackend for LinuxBatteryBackend {
    fn read_battery(&self) -> Result<RawBatteryReading, ProtocolError> {
        if let Some(reading) = Self::read_via_upower() {
            return Ok(reading);
        }
        if let Some(reading) = Self::read_via_sysfs() {
            return Ok(reading);
        }
        Ok(RawBatteryReading {
            percentage: 100.0,
            state: BatteryChargeState::Unknown,
            time_to_empty_sec: None,
            time_to_full_sec: None,
        })
    }
}

pub fn parse_upower_output(raw: &str) -> Option<RawBatteryReading> {
    let mut percentage: Option<f64> = None;
    let mut state = BatteryChargeState::Unknown;
    let mut time_to_empty_sec = None;
    let mut time_to_full_sec = None;

    for line in raw.lines() {
        let trimmed = line.trim();
        let Some((key, val)) = trimmed.split_once(':') else {
            continue;
        };
        let key = key.trim();
        let val = val.trim();
        match key {
            "percentage" => {
                if let Ok(num) = val.trim_end_matches('%').trim().parse::<f64>() {
                    if num.is_finite() {
                        percentage = Some(num.clamp(0.0, 100.0));
                    }
                }
            }
            "state" => {
                state = parse_charge_state(val);
            }
            "time to empty" => {
                time_to_empty_sec = parse_upower_duration_sec(val);
            }
            "time to full" => {
                time_to_full_sec = parse_upower_duration_sec(val);
            }
            _ => {}
        }
    }

    let pct = percentage?;
    Some(RawBatteryReading {
        percentage: pct,
        state,
        time_to_empty_sec,
        time_to_full_sec,
    })
}

pub fn parse_sysfs_battery(
    capacity_raw: &str,
    status_raw: &str,
    energy_now_raw: Option<&str>,
    energy_full_raw: Option<&str>,
    power_now_raw: Option<&str>,
) -> Option<RawBatteryReading> {
    let pct = capacity_raw.trim().parse::<f64>().ok()?.clamp(0.0, 100.0);
    let state = parse_charge_state(status_raw.trim());
    let energy_now = energy_now_raw.and_then(|s| s.trim().parse::<u64>().ok());
    let energy_full = energy_full_raw.and_then(|s| s.trim().parse::<u64>().ok());
    let power_now = power_now_raw
        .and_then(|s| s.trim().parse::<u64>().ok())
        .filter(|&p| p > 0);

    let time_to_empty_sec = match (state, energy_now, power_now) {
        (BatteryChargeState::Discharging, Some(now), Some(pwr)) => {
            Some(((now as f64 / pwr as f64) * 3600.0).round() as u64)
        }
        _ => None,
    };
    let time_to_full_sec = match (state, energy_now, energy_full, power_now) {
        (BatteryChargeState::Charging, Some(now), Some(full), Some(pwr)) if full > now => {
            Some((((full - now) as f64 / pwr as f64) * 3600.0).round() as u64)
        }
        _ => None,
    };

    Some(RawBatteryReading {
        percentage: pct,
        state,
        time_to_empty_sec,
        time_to_full_sec,
    })
}

fn parse_charge_state(raw: &str) -> BatteryChargeState {
    match raw.trim().to_ascii_lowercase().as_str() {
        "charging" => BatteryChargeState::Charging,
        "discharging" => BatteryChargeState::Discharging,
        "full" | "fully-charged" => BatteryChargeState::Full,
        "pending-charge" => BatteryChargeState::PendingCharge,
        "pending-discharge" => BatteryChargeState::PendingDischarge,
        _ => BatteryChargeState::Unknown,
    }
}

fn parse_upower_duration_sec(raw: &str) -> Option<u64> {
    let mut parts = raw.split_whitespace();
    let num = parts.next()?.parse::<f64>().ok()?;
    if !num.is_finite() || num < 0.0 {
        return None;
    }
    let unit = parts.next()?.to_ascii_lowercase();
    let factor = if unit.starts_with("hour") {
        3600.0
    } else if unit.starts_with("min") {
        60.0
    } else if unit.starts_with("sec") {
        1.0
    } else {
        return None;
    };
    Some((num * factor).round() as u64)
}

pub fn encode_battery_state(state: &BatteryState) -> BTreeMap<String, JsonValue> {
    let mut map = BTreeMap::new();
    map.insert(
        "percentage".to_string(),
        JsonValue::Number(state.percentage.clamp(0.0, 100.0)),
    );
    map.insert(
        "state".to_string(),
        JsonValue::String(state.state.as_str().to_string()),
    );
    map.insert("lowSticky".to_string(), JsonValue::Bool(state.low_sticky));
    if let Some(empty) = state.time_to_empty_sec {
        map.insert(
            "timeToEmptySec".to_string(),
            JsonValue::Number(empty as f64),
        );
    }
    if let Some(full) = state.time_to_full_sec {
        map.insert("timeToFullSec".to_string(), JsonValue::Number(full as f64));
    }
    map
}

pub struct InMemoryBatteryBackend {
    reading: Mutex<RawBatteryReading>,
}

impl InMemoryBatteryBackend {
    pub fn new(reading: RawBatteryReading) -> Self {
        Self {
            reading: Mutex::new(reading),
        }
    }

    pub fn set_reading(&self, next: RawBatteryReading) {
        if let Ok(mut guard) = self.reading.lock() {
            *guard = next;
        }
    }
}

impl BatteryBackend for InMemoryBatteryBackend {
    fn read_battery(&self) -> Result<RawBatteryReading, ProtocolError> {
        let guard = self.reading.lock().map_err(|_| {
            ProtocolError::new(IpcErrorCode::InternalError, "battery mock lock poisoned")
        })?;
        Ok(guard.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_upower_and_sysfs_battery_outputs() {
        let upower_raw = "\
  native-path:          (null)
  power supply:         yes
  state:                discharging
  percentage:           18.5%
  time to empty:        45.0 minutes
";
        let reading = parse_upower_output(upower_raw).unwrap();
        assert!((reading.percentage - 18.5).abs() < 1e-6);
        assert_eq!(reading.state, BatteryChargeState::Discharging);
        assert_eq!(reading.time_to_empty_sec, Some(2700));
        assert_eq!(reading.time_to_full_sec, None);

        let sysfs = parse_sysfs_battery(
            "20\n",
            "Charging\n",
            Some("10000000"),
            Some("50000000"),
            Some("20000000"),
        )
        .unwrap();
        assert_eq!(sysfs.percentage, 20.0);
        assert_eq!(sysfs.state, BatteryChargeState::Charging);
        assert_eq!(sysfs.time_to_full_sec, Some(7200));
    }

    #[test]
    fn low_sticky_triggers_at_or_below_20_and_clears_on_charge_or_recovery() {
        let backend = Arc::new(InMemoryBatteryBackend::new(RawBatteryReading {
            percentage: 25.0,
            state: BatteryChargeState::Discharging,
            time_to_empty_sec: Some(3600),
            time_to_full_sec: None,
        }));
        let service = BatteryService::new(backend.clone());

        assert!(!service.get_state().unwrap().low_sticky);

        backend.set_reading(RawBatteryReading {
            percentage: 20.0,
            state: BatteryChargeState::Discharging,
            time_to_empty_sec: Some(2700),
            time_to_full_sec: None,
        });
        assert!(service.get_state().unwrap().low_sticky);

        backend.set_reading(RawBatteryReading {
            percentage: 19.0,
            state: BatteryChargeState::Charging,
            time_to_empty_sec: None,
            time_to_full_sec: Some(3600),
        });
        assert!(!service.get_state().unwrap().low_sticky);
    }
}
