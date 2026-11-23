use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::os::windows::process::CommandExt;
use std::process::Command;
use windows::core::GUID;
use windows::Devices::Radios::{Radio, RadioKind, RadioState};
use windows::Win32::Devices::Bluetooth::{
    BluetoothEnumerateInstalledServices, BluetoothFindDeviceClose, BluetoothFindFirstDevice,
    BluetoothFindFirstRadio, BluetoothFindNextDevice, BluetoothFindRadioClose,
    BluetoothGetDeviceInfo, BluetoothIsConnectable, BluetoothRemoveDevice,
    BluetoothSetServiceState, BLUETOOTH_ADDRESS, BLUETOOTH_DEVICE_INFO,
    BLUETOOTH_DEVICE_SEARCH_PARAMS, BLUETOOTH_FIND_RADIO_PARAMS, BLUETOOTH_SERVICE_DISABLE,
    BLUETOOTH_SERVICE_ENABLE,
};
use windows::Win32::Foundation::{CloseHandle, ERROR_MORE_DATA, ERROR_SUCCESS, HANDLE};
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_MULTITHREADED};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

struct MtaComGuard(bool);
impl MtaComGuard {
    fn init() -> Self {
        // SAFETY: Standard per-thread COM initialization for WinRT Radio queries.
        let hr = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        Self(hr.is_ok())
    }
}
impl Drop for MtaComGuard {
    fn drop(&mut self) {
        if self.0 {
            // SAFETY: Matches successful CoInitializeEx on this thread.
            unsafe { CoUninitialize() };
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WifiNetworkInfo {
    pub ssid: String,
    pub signal_percent: u8,
    pub security: String,
    pub secured: bool,
    pub band: String,
    pub channel: Option<u32>,
    pub is_saved: bool,
    pub is_connected: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WifiDetailsSnapshot {
    pub adapter_present: bool,
    pub radio_on: bool,
    pub connected: bool,
    pub ssid: Option<String>,
    pub bssid: Option<String>,
    pub signal_percent: Option<u8>,
    pub band: Option<String>,
    pub channel: Option<u32>,
    pub rx_mbps: Option<u32>,
    pub tx_mbps: Option<u32>,
    pub ipv4: Option<String>,
    pub status_note: Option<String>,
    pub networks: Vec<WifiNetworkInfo>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BluetoothDeviceInfo {
    pub name: String,
    pub address: String,
    pub category: String,
    pub is_connected: bool,
    pub is_paired: bool,
    pub is_remembered: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BluetoothDetailsSnapshot {
    pub radio_present: bool,
    pub radio_on: bool,
    pub radio_name: Option<String>,
    pub status_note: Option<String>,
    pub devices: Vec<BluetoothDeviceInfo>,
}

#[derive(Debug, Default)]
pub(crate) struct ParsedWifiInterface {
    pub adapter_present: bool,
    pub radio_on: bool,
    pub connected: bool,
    pub ssid: Option<String>,
    pub bssid: Option<String>,
    pub signal_percent: Option<u8>,
    pub band: Option<String>,
    pub channel: Option<u32>,
    pub rx_mbps: Option<u32>,
    pub tx_mbps: Option<u32>,
    pub status_note: Option<String>,
}

fn infer_band_from_channel_or_radio(radio_type: &str, channel: Option<u32>) -> String {
    if let Some(ch) = channel {
        if ch <= 14 {
            return "2.4 GHz".to_string();
        }
        if (32..=177).contains(&ch) {
            return "5 GHz".to_string();
        }
        return "6 GHz".to_string();
    }
    let lower = radio_type.to_ascii_lowercase();
    if lower.contains("802.11a") || lower.contains("802.11ac") {
        "5 GHz".to_string()
    } else if lower.contains("802.11be") || lower.contains("wi-fi 7") {
        "5/6 GHz".to_string()
    } else if lower.contains("802.11ax") || lower.contains("wi-fi 6") {
        "Dual-Band".to_string()
    } else if !lower.is_empty() {
        "2.4 GHz".to_string()
    } else {
        String::new()
    }
}

fn parse_percent_u8(raw: &str) -> Option<u8> {
    let digits: String = raw.chars().filter(|c| c.is_ascii_digit()).collect();
    digits.parse::<u8>().ok().map(|v| v.min(100))
}

fn parse_u32_prefix(raw: &str) -> Option<u32> {
    let num: String = raw
        .trim()
        .chars()
        .take_while(|c| c.is_ascii_digit())
        .collect();
    num.parse::<u32>().ok()
}

pub(crate) fn parse_wifi_interfaces(text: &str) -> ParsedWifiInterface {
    let mut parsed = ParsedWifiInterface::default();
    let trimmed_all = text.trim();
    if trimmed_all.is_empty() {
        return parsed;
    }

    let lower_all = trimmed_all.to_ascii_lowercase();
    if lower_all.contains("there is no wireless interface")
        || lower_all.contains("kablosuz arabirim yok")
        || lower_all.contains("wlansvc")
    {
        parsed.status_note = Some(trimmed_all.lines().next().unwrap_or(trimmed_all).to_string());
        return parsed;
    }

    let mut radio_type = String::new();
    let mut seen_interface = false;

    for line in trimmed_all.lines() {
        let trimmed = line.trim();
        let Some((k, v)) = trimmed.split_once(':') else {
            continue;
        };
        let key = k.trim().to_ascii_lowercase();
        let val = v.trim();

        if key == "name" || key == "ad" || key == "description" || key == "açıklama" {
            seen_interface = true;
            parsed.adapter_present = true;
        } else if key == "state" || key == "durum" {
            seen_interface = true;
            parsed.adapter_present = true;
            let lv = val.to_ascii_lowercase();
            if lv == "connected" || lv.contains("bağlı") || lv.contains("bagli") {
                parsed.connected = true;
                parsed.radio_on = true;
            } else if lv == "disconnected" || lv.contains("kesildi") {
                parsed.radio_on = true;
            }
        } else if key.starts_with("radio status") || key.contains("radyo durumu") {
            let lv = val.to_ascii_lowercase();
            if lv.contains("software off") || lv.contains("hardware off") || lv.contains("kapalı") {
                parsed.radio_on = false;
            } else if lv.contains("on") || lv.contains("açık") {
                parsed.radio_on = true;
            }
        } else if key == "ssid" && !val.is_empty() {
            parsed.ssid = Some(val.to_string());
        } else if (key == "ap bssid" || key == "bssid") && !val.is_empty() {
            parsed.bssid = Some(val.to_string());
        } else if key == "signal" || key == "sinyal" {
            parsed.signal_percent = parse_percent_u8(val);
        } else if key == "channel" || key == "kanal" {
            parsed.channel = parse_u32_prefix(val);
        } else if key == "radio type" || key.contains("radyo türü") {
            radio_type = val.to_string();
        } else if key.starts_with("receive rate") || key.contains("alma hızı") {
            parsed.rx_mbps = parse_u32_prefix(val);
        } else if key.starts_with("transmit rate") || key.contains("iletim hızı") {
            parsed.tx_mbps = parse_u32_prefix(val);
        }
    }

    if seen_interface && parsed.band.is_none() {
        let b = infer_band_from_channel_or_radio(&radio_type, parsed.channel);
        if !b.is_empty() {
            parsed.band = Some(b);
        }
    }
    if !parsed.connected {
        parsed.ssid = None;
        parsed.bssid = None;
    }
    parsed
}

pub(crate) fn parse_wifi_profiles(text: &str) -> HashSet<String> {
    let mut saved = HashSet::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if let Some((k, v)) = trimmed.split_once(':') {
            let key = k.trim().to_ascii_lowercase();
            let val = v.trim();
            if !val.is_empty()
                && (key.contains("user profile")
                    || key.contains("kullanıcı profili")
                    || key.contains("profil"))
            {
                saved.insert(val.to_string());
            }
        }
    }
    saved
}

pub(crate) fn parse_wifi_networks(
    text: &str,
    saved_profiles: &HashSet<String>,
    connected_ssid: Option<&str>,
) -> Vec<WifiNetworkInfo> {
    #[derive(Default)]
    struct Accum {
        ssid: String,
        security: String,
        best_signal: u8,
        band: String,
        channel: Option<u32>,
        cur_signal: u8,
        cur_radio: String,
        cur_channel: Option<u32>,
    }

    let mut by_ssid: HashMap<String, Accum> = HashMap::new();
    let mut current_ssid: Option<String> = None;

    let flush_bssid = |entry: &mut Accum| {
        if entry.cur_signal >= entry.best_signal {
            entry.best_signal = entry.cur_signal;
            if entry.cur_channel.is_some() {
                entry.channel = entry.cur_channel;
            }
            let inferred = infer_band_from_channel_or_radio(&entry.cur_radio, entry.cur_channel);
            if !inferred.is_empty() {
                entry.band = inferred;
            }
        }
        entry.cur_signal = 0;
        entry.cur_radio.clear();
        entry.cur_channel = None;
    };

    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Some((k, v)) = trimmed.split_once(':') else {
            continue;
        };
        let key = k.trim().to_ascii_lowercase();
        let val = v.trim();

        if key.starts_with("ssid ") || key == "ssid" {
            if let Some(prev) = current_ssid.as_ref() {
                if let Some(acc) = by_ssid.get_mut(prev) {
                    flush_bssid(acc);
                }
            }
            if val.is_empty() {
                current_ssid = None;
                continue;
            }
            let ssid_str = val.to_string();
            let entry = by_ssid.entry(ssid_str.clone()).or_insert_with(|| Accum {
                ssid: ssid_str.clone(),
                security: String::from("Secured"),
                ..Default::default()
            });
            current_ssid = Some(entry.ssid.clone());
            continue;
        }

        let Some(ref active_ssid) = current_ssid else {
            continue;
        };
        let Some(entry) = by_ssid.get_mut(active_ssid) else {
            continue;
        };

        if key == "authentication" || key.contains("kimlik doğrulama") {
            entry.security = val.to_string();
        } else if key.starts_with("bssid ") {
            flush_bssid(entry);
        } else if key == "signal" || key == "sinyal" {
            entry.cur_signal = parse_percent_u8(val).unwrap_or(0);
            if entry.cur_signal >= entry.best_signal {
                entry.best_signal = entry.cur_signal;
            }
        } else if key == "radio type" || key.contains("radyo türü") {
            entry.cur_radio = val.to_string();
            if entry.band.is_empty() {
                entry.band = infer_band_from_channel_or_radio(&entry.cur_radio, entry.cur_channel);
            }
        } else if key == "channel" || key == "kanal" {
            entry.cur_channel = parse_u32_prefix(val);
            if entry.cur_channel.is_some() && entry.channel.is_none() {
                entry.channel = entry.cur_channel;
            }
            let inferred = infer_band_from_channel_or_radio(&entry.cur_radio, entry.cur_channel);
            if !inferred.is_empty() {
                entry.band = inferred;
            }
        }
    }

    if let Some(last) = current_ssid.as_ref() {
        if let Some(acc) = by_ssid.get_mut(last) {
            flush_bssid(acc);
        }
    }

    let mut list: Vec<WifiNetworkInfo> = by_ssid
        .into_values()
        .map(|acc| {
            let sec_lower = acc.security.to_ascii_lowercase();
            let secured = !sec_lower.contains("open") && !sec_lower.contains("açık");
            let is_connected = connected_ssid.map(|s| s == acc.ssid).unwrap_or(false);
            let is_saved = is_connected || saved_profiles.contains(&acc.ssid);
            WifiNetworkInfo {
                ssid: acc.ssid,
                signal_percent: acc.best_signal,
                security: acc.security,
                secured,
                band: if acc.band.is_empty() {
                    "2.4/5 GHz".to_string()
                } else {
                    acc.band
                },
                channel: acc.channel,
                is_saved,
                is_connected,
            }
        })
        .collect();

    list.sort_by(|a, b| {
        b.is_connected
            .cmp(&a.is_connected)
            .then_with(|| b.is_saved.cmp(&a.is_saved))
            .then_with(|| b.signal_percent.cmp(&a.signal_percent))
            .then_with(|| a.ssid.to_ascii_lowercase().cmp(&b.ssid.to_ascii_lowercase()))
    });
    list
}

fn check_wifi_radio_state() -> (bool, Option<bool>) {
    let _com = MtaComGuard::init();
    let Ok(op) = Radio::GetRadiosAsync() else {
        return (false, None);
    };
    let Ok(radios) = op.get() else {
        return (false, None);
    };
    let count = radios.Size().unwrap_or(0);
    for i in 0..count {
        let Ok(radio) = radios.GetAt(i) else {
            continue;
        };
        if radio.Kind().ok() == Some(RadioKind::WiFi) {
            let state = radio.State().ok();
            return (true, Some(state == Some(RadioState::On)));
        }
    }
    (false, None)
}

fn first_wifi_ipv4() -> Option<String> {
    crate::widgets::industrial::list_active_ipv4_adapters()
        .into_iter()
        .find(|a| !a.is_ethernet)
        .map(|a| a.ipv4)
}

pub fn get_wifi_details() -> WifiDetailsSnapshot {
    let (radio_found, radio_state) = check_wifi_radio_state();
    let iface_out = Command::new("netsh")
        .args(["wlan", "show", "interfaces"])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    let mut snap = WifiDetailsSnapshot::default();
    let iface_text = match iface_out {
        Ok(o) => {
            let stdout = String::from_utf8_lossy(&o.stdout).to_string();
            let stderr = String::from_utf8_lossy(&o.stderr).to_string();
            if stdout.trim().is_empty() {
                stderr
            } else {
                stdout
            }
        }
        Err(e) => {
            snap.status_note = Some(format!("netsh failed: {e}"));
            return snap;
        }
    };

    let parsed = parse_wifi_interfaces(&iface_text);
    snap.adapter_present = parsed.adapter_present || radio_found;
    snap.radio_on = radio_state.unwrap_or(parsed.radio_on || parsed.connected);
    snap.connected = parsed.connected;
    snap.ssid = parsed.ssid.clone();
    snap.bssid = parsed.bssid;
    snap.signal_percent = parsed.signal_percent;
    snap.band = parsed.band;
    snap.channel = parsed.channel;
    snap.rx_mbps = parsed.rx_mbps;
    snap.tx_mbps = parsed.tx_mbps;
    snap.status_note = parsed.status_note;
    if snap.connected {
        snap.ipv4 = first_wifi_ipv4();
    }

    if !snap.adapter_present {
        if snap.status_note.is_none() {
            snap.status_note = Some("No Wi-Fi adapter detected on this PC.".to_string());
        }
        return snap;
    }

    if !snap.radio_on {
        snap.status_note = Some("Wi-Fi radio is turned off.".to_string());
        return snap;
    }

    let saved = Command::new("netsh")
        .args(["wlan", "show", "profiles"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()
        .map(|o| parse_wifi_profiles(&String::from_utf8_lossy(&o.stdout)))
        .unwrap_or_default();

    if let Ok(net_out) = Command::new("netsh")
        .args(["wlan", "show", "networks", "mode=bssid"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    {
        let net_text = String::from_utf8_lossy(&net_out.stdout);
        snap.networks = parse_wifi_networks(&net_text, &saved, snap.ssid.as_deref());
    }

    snap
}

pub(crate) fn escape_xml(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            _ => out.push(ch),
        }
    }
    out
}

pub(crate) fn build_wlan_profile_xml(ssid: &str, password: Option<&str>) -> String {
    let esc_ssid = escape_xml(ssid);
    let hex_ssid: String = ssid.as_bytes().iter().map(|b| format!("{b:02X}")).collect();
    let auth_block = match password.filter(|p| !p.is_empty()) {
        Some(pass) => {
            let esc_pass = escape_xml(pass);
            format!(
                r#"    <security>
      <authEncryption>
        <authentication>WPA2PSK</authentication>
        <encryption>AES</encryption>
        <useOneX>false</useOneX>
      </authEncryption>
      <sharedKey>
        <keyType>passPhrase</keyType>
        <protected>false</protected>
        <keyMaterial>{esc_pass}</keyMaterial>
      </sharedKey>
    </security>"#
            )
        }
        None => String::from(
            r#"    <security>
      <authEncryption>
        <authentication>open</authentication>
        <encryption>none</encryption>
        <useOneX>false</useOneX>
      </authEncryption>
    </security>"#,
        ),
    };

    format!(
        r#"<?xml version="1.0"?>
<WLANProfile xmlns="http://www.microsoft.com/networking/WLAN/profile/v1">
  <name>{esc_ssid}</name>
  <SSIDConfig>
    <SSID>
      <hex>{hex_ssid}</hex>
      <name>{esc_ssid}</name>
    </SSID>
  </SSIDConfig>
  <connectionType>ESS</connectionType>
  <connectionMode>auto</connectionMode>
  <MSM>
{auth_block}
  </MSM>
</WLANProfile>"#
    )
}

fn validate_ssid(ssid: &str) -> Result<String, String> {
    let clean = ssid.trim();
    if clean.is_empty() || clean.len() > 64 {
        return Err("Invalid Wi-Fi SSID.".to_string());
    }
    if clean.chars().any(|c| c.is_control()) {
        return Err("SSID contains invalid control characters.".to_string());
    }
    Ok(clean.to_string())
}

pub fn connect_wifi(ssid: &str, password: Option<String>) -> Result<String, String> {
    let clean_ssid = validate_ssid(ssid)?;

    if let Some(ref pass) = password {
        if pass.chars().any(|c| c.is_control()) {
            return Err("Wi-Fi passphrase contains invalid characters.".to_string());
        }
        let xml = build_wlan_profile_xml(&clean_ssid, Some(pass));
        let temp_path = std::env::temp_dir().join(format!(
            "veliq_wlan_{}_{}.xml",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis())
                .unwrap_or(0)
        ));
        std::fs::write(&temp_path, xml.as_bytes())
            .map_err(|e| format!("Failed to prepare WLAN profile: {e}"))?;

        let add_res = Command::new("netsh")
            .args([
                "wlan",
                "add",
                "profile",
                &format!("filename={}", temp_path.display()),
                "user=current",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output();

        let _ = std::fs::remove_file(&temp_path);

        let add_out = add_res.map_err(|e| format!("Failed to run netsh wlan add profile: {e}"))?;
        if !add_out.status.success() {
            let msg = String::from_utf8_lossy(&add_out.stdout).trim().to_string();
            return Err(if msg.is_empty() {
                "Windows rejected Wi-Fi profile (check passphrase length/format).".to_string()
            } else {
                msg
            });
        }
    }

    let conn_out = Command::new("netsh")
        .args([
            "wlan",
            "connect",
            &format!("name={clean_ssid}"),
            &format!("ssid={clean_ssid}"),
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to connect Wi-Fi: {e}"))?;

    let msg = String::from_utf8_lossy(&conn_out.stdout).trim().to_string();
    if !conn_out.status.success() {
        return Err(if msg.is_empty() {
            format!("Failed to connect to {clean_ssid}.")
        } else {
            msg
        });
    }
    Ok(if msg.is_empty() {
        format!("Connecting to {clean_ssid}...")
    } else {
        msg
    })
}

pub fn disconnect_wifi() -> Result<String, String> {
    let out = Command::new("netsh")
        .args(["wlan", "disconnect"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to disconnect Wi-Fi: {e}"))?;
    let msg = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if !out.status.success() {
        return Err(if msg.is_empty() {
            "Failed to disconnect Wi-Fi.".to_string()
        } else {
            msg
        });
    }
    Ok(if msg.is_empty() {
        "Disconnected.".to_string()
    } else {
        msg
    })
}

pub fn forget_wifi_profile(ssid: &str) -> Result<String, String> {
    let clean_ssid = validate_ssid(ssid)?;
    let out = Command::new("netsh")
        .args(["wlan", "delete", "profile", &format!("name={clean_ssid}")])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to remove Wi-Fi profile: {e}"))?;
    let msg = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if !out.status.success() {
        return Err(if msg.is_empty() {
            format!("Could not remove profile {clean_ssid}.")
        } else {
            msg
        });
    }
    Ok(if msg.is_empty() {
        format!("Removed profile {clean_ssid}.")
    } else {
        msg
    })
}

pub(crate) fn format_bt_mac(bytes: &[u8; 6]) -> String {
    format!(
        "{:02X}:{:02X}:{:02X}:{:02X}:{:02X}:{:02X}",
        bytes[5], bytes[4], bytes[3], bytes[2], bytes[1], bytes[0]
    )
}

pub(crate) fn parse_bt_mac(address: &str) -> Result<u64, String> {
    let parts: Vec<&str> = address.trim().split([':', '-']).collect();
    if parts.len() != 6 {
        return Err("Invalid Bluetooth MAC address.".to_string());
    }
    let mut val = 0u64;
    for part in parts {
        if part.len() != 2 {
            return Err("Invalid Bluetooth MAC address byte.".to_string());
        }
        let byte = u8::from_str_radix(part, 16)
            .map_err(|_| "Invalid hex character in Bluetooth address.".to_string())?;
        val = (val << 8) | (byte as u64);
    }
    Ok(val)
}

pub(crate) fn classify_bt_cod(cod: u32) -> &'static str {
    let major = (cod >> 8) & 0x1F;
    let minor = (cod >> 2) & 0x3F;
    match major {
        1 => "computer",
        2 => "phone",
        4 => "audio",
        5 => {
            if (minor & 0x10) != 0 {
                "keyboard"
            } else if (minor & 0x20) != 0 {
                "mouse"
            } else if matches!(minor & 0x0F, 1 | 2) {
                "gamepad"
            } else {
                "peripheral"
            }
        }
        _ => "device",
    }
}

fn inspect_bt_radio() -> (bool, bool, Option<String>) {
    let _com = MtaComGuard::init();
    if let Ok(op) = Radio::GetRadiosAsync() {
        if let Ok(radios) = op.get() {
            let count = radios.Size().unwrap_or(0);
            for i in 0..count {
                let Ok(radio) = radios.GetAt(i) else {
                    continue;
                };
                if radio.Kind().ok() == Some(RadioKind::Bluetooth) {
                    let on = radio.State().ok() == Some(RadioState::On);
                    let name = radio.Name().ok().map(|s| s.to_string());
                    return (true, on, name);
                }
            }
        }
    }

    let params = BLUETOOTH_FIND_RADIO_PARAMS {
        dwSize: std::mem::size_of::<BLUETOOTH_FIND_RADIO_PARAMS>() as u32,
    };
    let mut radio = HANDLE::default();
    // SAFETY: Standard Win32 local Bluetooth radio lookup; handles closed unconditionally.
    unsafe {
        let Ok(finder) = BluetoothFindFirstRadio(&params, &mut radio) else {
            return (false, false, None);
        };
        let is_on = if !radio.is_invalid() {
            let on = BluetoothIsConnectable(radio).as_bool();
            let _ = CloseHandle(radio);
            on
        } else {
            false
        };
        let _ = BluetoothFindRadioClose(finder);
        (true, is_on, None)
    }
}

pub fn get_bluetooth_details() -> BluetoothDetailsSnapshot {
    let (radio_present, radio_on, radio_name) = inspect_bt_radio();
    let mut snap = BluetoothDetailsSnapshot {
        radio_present,
        radio_on,
        radio_name,
        status_note: None,
        devices: Vec::new(),
    };

    if !radio_present {
        snap.status_note = Some("No Bluetooth adapter detected on this PC.".to_string());
        return snap;
    }

    let search = BLUETOOTH_DEVICE_SEARCH_PARAMS {
        dwSize: std::mem::size_of::<BLUETOOTH_DEVICE_SEARCH_PARAMS>() as u32,
        fReturnAuthenticated: true.into(),
        fReturnRemembered: true.into(),
        fReturnUnknown: false.into(),
        fReturnConnected: true.into(),
        fIssueInquiry: false.into(),
        cTimeoutMultiplier: 1,
        hRadio: HANDLE::default(),
    };
    let mut info = BLUETOOTH_DEVICE_INFO {
        dwSize: std::mem::size_of::<BLUETOOTH_DEVICE_INFO>() as u32,
        ..Default::default()
    };

    // SAFETY: `BluetoothFindFirstDevice` and `BluetoothFindNextDevice` iterate paired/connected BT devices.
    unsafe {
        let Ok(finder) = BluetoothFindFirstDevice(&search, &mut info) else {
            if !radio_on {
                snap.status_note = Some("Bluetooth radio is turned off.".to_string());
            } else {
                snap.status_note = Some("No paired Bluetooth devices found.".to_string());
            }
            return snap;
        };

        loop {
            let name_len = info
                .szName
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(info.szName.len());
            let name = String::from_utf16_lossy(&info.szName[..name_len])
                .trim()
                .to_string();
            let addr_bytes = info.Address.Anonymous.rgBytes;
            let address = format_bt_mac(&addr_bytes);
            let display_name = if name.is_empty() {
                address.clone()
            } else {
                name
            };

            snap.devices.push(BluetoothDeviceInfo {
                name: display_name,
                address,
                category: classify_bt_cod(info.ulClassofDevice).to_string(),
                is_connected: info.fConnected.as_bool(),
                is_paired: info.fAuthenticated.as_bool(),
                is_remembered: info.fRemembered.as_bool(),
            });

            if BluetoothFindNextDevice(finder, &mut info).is_err() {
                break;
            }
        }
        let _ = BluetoothFindDeviceClose(finder);
    }

    snap.devices.sort_by(|a, b| {
        b.is_connected
            .cmp(&a.is_connected)
            .then_with(|| b.is_paired.cmp(&a.is_paired))
            .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
    });

    if !radio_on {
        snap.status_note = Some("Bluetooth radio is turned off.".to_string());
    } else if snap.devices.is_empty() {
        snap.status_note = Some("No paired Bluetooth devices found.".to_string());
    }

    snap
}

const STANDARD_BT_SERVICES: [GUID; 5] = [
    GUID::from_u128(0x0000110B_0000_1000_8000_00805F9B34FB), // A2DP Audio Sink
    GUID::from_u128(0x0000111E_0000_1000_8000_00805F9B34FB), // Handsfree
    GUID::from_u128(0x00001108_0000_1000_8000_00805F9B34FB), // Headset
    GUID::from_u128(0x00001124_0000_1000_8000_00805F9B34FB), // HID
    GUID::from_u128(0x00001101_0000_1000_8000_00805F9B34FB), // Serial Port
];

pub fn set_bluetooth_device_connected(address: &str, connect: bool) -> Result<bool, String> {
    let addr_u64 = parse_bt_mac(address)?;
    let mut dev_info = BLUETOOTH_DEVICE_INFO {
        dwSize: std::mem::size_of::<BLUETOOTH_DEVICE_INFO>() as u32,
        Address: BLUETOOTH_ADDRESS {
            Anonymous: windows::Win32::Devices::Bluetooth::BLUETOOTH_ADDRESS_0 {
                ullLong: addr_u64,
            },
        },
        ..Default::default()
    };

    // SAFETY: Win32 Bluetooth device lookup and service state toggle for a specific paired MAC address.
    unsafe {
        let info_err = BluetoothGetDeviceInfo(HANDLE::default(), &mut dev_info);
        if info_err != ERROR_SUCCESS.0 {
            return Err(format!(
                "Bluetooth device {address} not found (Win32 error {info_err})."
            ));
        }

        let mut service_count = 0u32;
        let enum_res = BluetoothEnumerateInstalledServices(
            HANDLE::default(),
            &dev_info,
            &mut service_count,
            None,
        );
        let mut guids: Vec<GUID> = if (enum_res == ERROR_SUCCESS.0 || enum_res == ERROR_MORE_DATA.0)
            && service_count > 0
        {
            let mut buf = vec![GUID::default(); service_count as usize];
            let err2 = BluetoothEnumerateInstalledServices(
                HANDLE::default(),
                &dev_info,
                &mut service_count,
                Some(buf.as_mut_ptr()),
            );
            if err2 == ERROR_SUCCESS.0 {
                buf.truncate(service_count as usize);
                buf
            } else {
                Vec::new()
            }
        } else {
            Vec::new()
        };

        if guids.is_empty() {
            guids.extend_from_slice(&STANDARD_BT_SERVICES);
        }

        let flags = if connect {
            BLUETOOTH_SERVICE_ENABLE
        } else {
            BLUETOOTH_SERVICE_DISABLE
        };
        let mut any_ok = false;
        let mut last_err = 0u32;
        for guid in guids {
            let err = BluetoothSetServiceState(HANDLE::default(), &dev_info, &guid, flags);
            if err == ERROR_SUCCESS.0 {
                any_ok = true;
            } else {
                last_err = err;
            }
        }

        if !any_ok {
            return Err(format!(
                "Could not {} Bluetooth device (Win32 error {last_err}). Device may be out of range or asleep.",
                if connect { "connect" } else { "disconnect" }
            ));
        }
    }

    Ok(connect)
}

pub fn remove_bluetooth_device(address: &str) -> Result<(), String> {
    let addr_u64 = parse_bt_mac(address)?;
    let bt_addr = BLUETOOTH_ADDRESS {
        Anonymous: windows::Win32::Devices::Bluetooth::BLUETOOTH_ADDRESS_0 { ullLong: addr_u64 },
    };
    // SAFETY: Standard Win32 `BluetoothRemoveDevice` removes a remembered/paired device by MAC address.
    let err = unsafe { BluetoothRemoveDevice(&bt_addr) };
    if err != ERROR_SUCCESS.0 {
        return Err(format!(
            "Failed to unpair device {address} (Win32 error {err})."
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_english_and_turkish_netsh_interfaces() {
        let en = r#"
There is 1 interface on the system:

    Name                   : Wi-Fi
    Description            : Intel(R) Wi-Fi 6E AX211 160MHz
    State                  : connected
    SSID                   : VELIQ_LAB_5G
    AP BSSID               : aa:bb:cc:dd:ee:ff
    Radio type             : 802.11ax
    Receive rate (Mbps)    : 1201
    Transmit rate (Mbps)   : 1201
    Signal                 : 92%
    Channel                : 44
"#;
        let parsed = parse_wifi_interfaces(en);
        assert!(parsed.adapter_present);
        assert!(parsed.radio_on);
        assert!(parsed.connected);
        assert_eq!(parsed.ssid.as_deref(), Some("VELIQ_LAB_5G"));
        assert_eq!(parsed.signal_percent, Some(92));
        assert_eq!(parsed.band.as_deref(), Some("5 GHz"));
        assert_eq!(parsed.channel, Some(44));
        assert_eq!(parsed.rx_mbps, Some(1201));

        let tr = r#"
    Ad                     : Wi-Fi
    Durum                  : bağlı
    SSID                   : AtolyeNet
    Sinyal                 : %78
    Kanal                  : 6
"#;
        let parsed_tr = parse_wifi_interfaces(tr);
        assert!(parsed_tr.connected);
        assert_eq!(parsed_tr.ssid.as_deref(), Some("AtolyeNet"));
        assert_eq!(parsed_tr.signal_percent, Some(78));
        assert_eq!(parsed_tr.band.as_deref(), Some("2.4 GHz"));
    }

    #[test]
    fn parses_wifi_scan_deduping_by_strongest_signal_and_sorting_saved() {
        let scan = r#"
SSID 1 : OfficeNet
    Authentication          : WPA2-Personal
    BSSID 1                 : 10:00:00:00:00:01
         Signal             : 54%
         Radio type         : 802.11ac
         Channel            : 36
    BSSID 2                 : 10:00:00:00:00:02
         Signal             : 86%
         Radio type         : 802.11ac
         Channel            : 40

SSID 2 : CafeGuest
    Authentication          : Open
    BSSID 1                 : 20:00:00:00:00:01
         Signal             : 95%
         Radio type         : 802.11n
         Channel            : 11
"#;
        let saved: HashSet<String> = ["OfficeNet".to_string()].into_iter().collect();
        let list = parse_wifi_networks(scan, &saved, Some("OfficeNet"));
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].ssid, "OfficeNet");
        assert!(list[0].is_connected);
        assert!(list[0].is_saved);
        assert_eq!(list[0].signal_percent, 86);
        assert_eq!(list[0].channel, Some(40));
        assert_eq!(list[1].ssid, "CafeGuest");
        assert!(!list[1].secured);
        assert_eq!(list[1].band, "2.4 GHz");
    }

    #[test]
    fn formats_and_parses_bluetooth_mac_and_class() {
        let raw = [0x11, 0x22, 0x33, 0x44, 0x55, 0x66];
        let mac = format_bt_mac(&raw);
        assert_eq!(mac, "66:55:44:33:22:11");
        assert_eq!(parse_bt_mac(&mac).unwrap(), 0x6655_4433_2211);
        assert_eq!(classify_bt_cod(0x240404), "audio");
        assert_eq!(classify_bt_cod(0x002540), "keyboard");
        assert_eq!(classify_bt_cod(0x002580), "mouse");
        assert!(build_wlan_profile_xml("A&B<C>", Some("p@ss\"1"))
            .contains("<name>A&amp;B&lt;C&gt;</name>"));
    }
}
