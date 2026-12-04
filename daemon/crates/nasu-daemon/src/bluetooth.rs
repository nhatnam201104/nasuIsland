use std::collections::BTreeMap;
use std::process::Command;
use std::sync::Mutex;

use nasu_protocol::json::JsonValue;
use nasu_protocol::{BluetoothDevice, IpcErrorCode, ProtocolError};

pub trait BluetoothBackend: Send + Sync {
    fn list_devices(&self) -> Result<Vec<BluetoothDevice>, ProtocolError>;
}

#[derive(Debug, Default)]
pub struct BluezDbusBackend;

impl BluezDbusBackend {
    pub fn new() -> Self {
        Self
    }

    fn read_battery1_percent(address: &str) -> Option<u8> {
        let dev_path = format!(
            "/org/bluez/hci0/dev_{}",
            address.trim().replace(':', "_").to_ascii_uppercase()
        );
        let output = Command::new("busctl")
            .args([
                "get-property",
                "org.bluez",
                &dev_path,
                "org.bluez.Battery1",
                "Percentage",
            ])
            .output()
            .ok()?;
        if !output.status.success() {
            return None;
        }
        let stdout = String::from_utf8_lossy(&output.stdout);
        parse_bluez_battery_property(&stdout)
    }
}

impl BluetoothBackend for BluezDbusBackend {
    fn list_devices(&self) -> Result<Vec<BluetoothDevice>, ProtocolError> {
        let output = Command::new("bluetoothctl")
            .args(["devices"])
            .output()
            .map_err(|err| {
                ProtocolError::new(
                    IpcErrorCode::Unavailable,
                    format!("bluetoothctl unavailable: {err}"),
                )
            })?;
        if !output.status.success() {
            return Ok(Vec::new());
        }
        let list_raw = String::from_utf8_lossy(&output.stdout);
        let pairs = parse_bluetoothctl_devices(&list_raw);
        let mut devices = Vec::with_capacity(pairs.len());

        for (address, fallback_name) in pairs {
            let info_raw = Command::new("bluetoothctl")
                .args(["info", &address])
                .output()
                .ok()
                .filter(|o| o.status.success())
                .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
                .unwrap_or_default();
            let mut device = parse_bluetoothctl_info(&address, &fallback_name, &info_raw);
            if device.battery_percent.is_none() && device.connected {
                device.battery_percent = Self::read_battery1_percent(&device.address);
            }
            devices.push(device);
        }

        Ok(devices)
    }
}

pub fn parse_bluetoothctl_devices(raw: &str) -> Vec<(String, String)> {
    let mut devices = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        let Some(rest) = trimmed.strip_prefix("Device ") else {
            continue;
        };
        let mut parts = rest.splitn(2, ' ');
        let Some(address) = parts.next().map(str::trim).filter(|s| !s.is_empty()) else {
            continue;
        };
        let name = parts
            .next()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(address);
        devices.push((address.to_string(), name.to_string()));
    }
    devices
}

pub fn parse_bluetoothctl_info(address: &str, fallback_name: &str, raw: &str) -> BluetoothDevice {
    let mut name = fallback_name.trim().to_string();
    let mut alias: Option<String> = None;
    let mut connected = false;
    let mut battery_percent: Option<u8> = None;
    let mut icon = "bluetooth".to_string();

    for line in raw.lines() {
        let trimmed = line.trim();
        let Some((key, val)) = trimmed.split_once(':') else {
            continue;
        };
        let key = key.trim();
        let val = val.trim();
        match key {
            "Name" if !val.is_empty() => name = val.to_string(),
            "Alias" if !val.is_empty() => alias = Some(val.to_string()),
            "Connected" => connected = val.eq_ignore_ascii_case("yes"),
            "Icon" if !val.is_empty() => icon = val.to_string(),
            "Battery Percentage" => {
                battery_percent = parse_battery_percentage_field(val);
            }
            _ => {}
        }
    }

    let final_name = alias
        .filter(|a| !a.is_empty())
        .or_else(|| (!name.is_empty()).then_some(name))
        .unwrap_or_else(|| address.to_string());

    BluetoothDevice {
        address: address.to_string(),
        name: final_name,
        connected,
        battery_percent: battery_percent.map(|p| p.min(100)),
        icon,
    }
}

pub fn parse_bluez_battery_property(raw: &str) -> Option<u8> {
    let mut parts = raw.split_whitespace();
    let sig = parts.next()?;
    if sig != "y" && sig != "u" && sig != "q" {
        return None;
    }
    let val = parts.next()?.parse::<u8>().ok()?;
    Some(val.min(100))
}

fn parse_battery_percentage_field(val: &str) -> Option<u8> {
    if let Some(open) = val.find('(') {
        if let Some(close) = val[open + 1..].find(')') {
            let inside = val[open + 1..open + 1 + close].trim();
            if let Ok(pct) = inside.parse::<u8>() {
                return Some(pct.min(100));
            }
        }
    }
    if let Some(hex) = val.strip_prefix("0x").or_else(|| val.strip_prefix("0X")) {
        if let Ok(pct) = u8::from_str_radix(hex.trim(), 16) {
            return Some(pct.min(100));
        }
    }
    val.trim().parse::<u8>().ok().map(|p| p.min(100))
}

pub fn encode_bluetooth_device(dev: &BluetoothDevice) -> JsonValue {
    let mut map = BTreeMap::new();
    map.insert(
        "address".to_string(),
        JsonValue::String(dev.address.clone()),
    );
    map.insert("name".to_string(), JsonValue::String(dev.name.clone()));
    map.insert("connected".to_string(), JsonValue::Bool(dev.connected));
    if let Some(pct) = dev.battery_percent {
        map.insert(
            "batteryPercent".to_string(),
            JsonValue::Number(f64::from(pct.min(100))),
        );
    }
    map.insert("icon".to_string(), JsonValue::String(dev.icon.clone()));
    JsonValue::Object(map)
}

#[derive(Debug, Default)]
pub struct InMemoryBluetoothBackend {
    devices: Mutex<Vec<BluetoothDevice>>,
}

impl InMemoryBluetoothBackend {
    pub fn new(devices: Vec<BluetoothDevice>) -> Self {
        Self {
            devices: Mutex::new(devices),
        }
    }
}

impl BluetoothBackend for InMemoryBluetoothBackend {
    fn list_devices(&self) -> Result<Vec<BluetoothDevice>, ProtocolError> {
        let guard = self.devices.lock().map_err(|_| {
            ProtocolError::new(IpcErrorCode::InternalError, "bluetooth lock poisoned")
        })?;
        Ok(guard.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_bluetoothctl_devices_info_and_battery1() {
        let raw_list = "\
Device AA:BB:CC:DD:EE:FF WH-1000XM5
Device 11:22:33:44:55:66 MX Master 3S
";
        let pairs = parse_bluetoothctl_devices(raw_list);
        assert_eq!(pairs.len(), 2);
        assert_eq!(pairs[0].0, "AA:BB:CC:DD:EE:FF");
        assert_eq!(pairs[0].1, "WH-1000XM5");

        let raw_info = "\
Device AA:BB:CC:DD:EE:FF (public)
\tName: WH-1000XM5
\tAlias: WH-1000XM5
\tIcon: audio-headphones
\tConnected: yes
\tBattery Percentage: 0x50 (80)
";
        let dev = parse_bluetoothctl_info("AA:BB:CC:DD:EE:FF", "Fallback", raw_info);
        assert_eq!(dev.name, "WH-1000XM5");
        assert!(dev.connected);
        assert_eq!(dev.battery_percent, Some(80));
        assert_eq!(dev.icon, "audio-headphones");

        assert_eq!(parse_bluez_battery_property("y 85"), Some(85));
        assert_eq!(parse_bluez_battery_property("y 120"), Some(100));
        assert_eq!(parse_bluez_battery_property("s bad"), None);
    }
}
