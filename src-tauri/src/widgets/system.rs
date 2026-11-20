use serde::{Deserialize, Serialize};
use std::os::windows::process::CommandExt;
use std::process::Command;
use std::time::{Duration, Instant};
use windows::Win32::Devices::Bluetooth::{
    BluetoothFindFirstRadio, BluetoothFindRadioClose, BluetoothIsConnectable,
    BLUETOOTH_FIND_RADIO_PARAMS,
};
use windows::Win32::Foundation::{CloseHandle, FILETIME, HANDLE, LPARAM, WPARAM};
use windows::Win32::System::Threading::GetCurrentProcessId;
use windows::Win32::UI::WindowsAndMessaging::{
    GetForegroundWindow, GetWindow, GetWindowThreadProcessId, IsWindowVisible, GW_HWNDNEXT,
    WM_APPCOMMAND,
};
use windows::Win32::System::Power::{
    GetPwrCapabilities, GetSystemPowerStatus, SYSTEM_POWER_CAPABILITIES, SYSTEM_POWER_STATUS,
};
use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
use windows::Win32::System::Threading::GetSystemTimes;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP,
    VIRTUAL_KEY,
    VK_MEDIA_NEXT_TRACK, VK_MEDIA_PLAY_PAUSE, VK_MEDIA_PREV_TRACK,
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemMetrics {
    pub cpu_percent: f32,
    pub ram_used_gb: f32,
    pub ram_total_gb: f32,
    pub ram_percent: f32,
    pub battery_percent: Option<u8>,
    pub is_charging: bool,
    pub is_laptop: bool,
    pub wifi_connected: bool,
    pub wifi_ssid: Option<String>,
    pub bluetooth_enabled: bool,
}

#[derive(Debug, Default)]
pub struct SystemTelemetrySampler {
    prev_idle: u64,
    prev_kernel: u64,
    prev_user: u64,
    initialized: bool,
    last_net_probe: Option<Instant>,
    cached_wifi_connected: bool,
    cached_wifi_ssid: Option<String>,
    cached_bt_enabled: bool,
}

impl SystemTelemetrySampler {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn sample(&mut self) -> SystemMetrics {
        let cpu_percent = self.sample_cpu();
        let (ram_used_gb, ram_total_gb, ram_percent) = sample_memory();
        let (battery_percent, is_charging) = sample_battery();
        let is_laptop = detect_is_laptop(battery_percent);

        let should_probe_net = self
            .last_net_probe
            .map(|t| t.elapsed() >= Duration::from_secs(6))
            .unwrap_or(true);
        if should_probe_net {
            let (wifi_ok, ssid) = probe_wifi_status();
            self.cached_wifi_connected = wifi_ok;
            self.cached_wifi_ssid = ssid;
            self.cached_bt_enabled = probe_bluetooth_status();
            self.last_net_probe = Some(Instant::now());
        }

        SystemMetrics {
            cpu_percent,
            ram_used_gb,
            ram_total_gb,
            ram_percent,
            battery_percent,
            is_charging,
            is_laptop,
            wifi_connected: self.cached_wifi_connected,
            wifi_ssid: self.cached_wifi_ssid.clone(),
            bluetooth_enabled: self.cached_bt_enabled,
        }
    }

    fn sample_cpu(&mut self) -> f32 {
        let mut idle = FILETIME::default();
        let mut kernel = FILETIME::default();
        let mut user = FILETIME::default();

        // SAFETY: `GetSystemTimes` writes 64-bit FILETIME counters into the provided pointers.
        let ok = unsafe {
            GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user)).is_ok()
        };
        if !ok {
            return 0.0;
        }

        let idle_u = filetime_to_u64(idle);
        let kernel_u = filetime_to_u64(kernel);
        let user_u = filetime_to_u64(user);

        if !self.initialized {
            self.prev_idle = idle_u;
            self.prev_kernel = kernel_u;
            self.prev_user = user_u;
            self.initialized = true;
            return 0.0;
        }

        let idle_delta = idle_u.saturating_sub(self.prev_idle);
        let kernel_delta = kernel_u.saturating_sub(self.prev_kernel);
        let user_delta = user_u.saturating_sub(self.prev_user);

        self.prev_idle = idle_u;
        self.prev_kernel = kernel_u;
        self.prev_user = user_u;

        let total_sys = kernel_delta.saturating_add(user_delta);
        if total_sys == 0 {
            return 0.0;
        }
        let busy = total_sys.saturating_sub(idle_delta);
        ((busy as f64 / total_sys as f64) * 100.0).clamp(0.0, 100.0) as f32
    }
}

fn filetime_to_u64(ft: FILETIME) -> u64 {
    ((ft.dwHighDateTime as u64) << 32) | (ft.dwLowDateTime as u64)
}

fn sample_memory() -> (f32, f32, f32) {
    let mut mem = MEMORYSTATUSEX::default();
    mem.dwLength = std::mem::size_of::<MEMORYSTATUSEX>() as u32;
    // SAFETY: `dwLength` is properly initialized before calling `GlobalMemoryStatusEx`.
    let ok = unsafe { GlobalMemoryStatusEx(&mut mem).is_ok() };
    if !ok || mem.ullTotalPhys == 0 {
        return (0.0, 0.0, 0.0);
    }

    let total_gb = mem.ullTotalPhys as f64 / (1024.0 * 1024.0 * 1024.0);
    let avail_gb = mem.ullAvailPhys as f64 / (1024.0 * 1024.0 * 1024.0);
    let used_gb = (total_gb - avail_gb).max(0.0);
    let pct = mem.dwMemoryLoad as f32;
    (used_gb as f32, total_gb as f32, pct)
}

fn sample_battery() -> (Option<u8>, bool) {
    let mut status = SYSTEM_POWER_STATUS::default();
    // SAFETY: `GetSystemPowerStatus` writes system power state into `status`.
    let ok = unsafe { GetSystemPowerStatus(&mut status).is_ok() };
    if !ok {
        return (None, false);
    }
    // 128 = No system battery; 255 = Unknown status
    if (status.BatteryFlag & 128) != 0 || status.BatteryLifePercent > 100 {
        return (None, status.ACLineStatus == 1);
    }
    (Some(status.BatteryLifePercent), status.ACLineStatus == 1)
}

fn detect_is_laptop(battery_percent: Option<u8>) -> bool {
    if battery_percent.is_some() {
        return true;
    }
    let mut caps = SYSTEM_POWER_CAPABILITIES::default();
    // SAFETY: `GetPwrCapabilities` fills `SYSTEM_POWER_CAPABILITIES` cleanly.
    let ok = unsafe { GetPwrCapabilities(&mut caps).as_bool() };
    ok && (caps.LidPresent.as_bool() || caps.SystemBatteriesPresent.as_bool())
}

fn probe_wifi_status() -> (bool, Option<String>) {
    let out = match Command::new("netsh")
        .args(["wlan", "show", "interfaces"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    {
        Ok(o) if o.status.success() => o,
        _ => return (false, None),
    };
    let text = String::from_utf8_lossy(&out.stdout);
    let mut connected = false;
    let mut ssid: Option<String> = None;
    for line in text.lines() {
        let trimmed = line.trim();
        if let Some((k, v)) = trimmed.split_once(':') {
            let key = k.trim().to_ascii_lowercase();
            let val = v.trim();
            if key == "state" || key == "durum" {
                let lv = val.to_ascii_lowercase();
                if lv == "connected" || lv.contains("bağlı") || lv.contains("bagli") {
                    connected = true;
                }
            } else if key == "ssid" && !val.is_empty() {
                ssid = Some(val.to_string());
            }
        }
    }
    (connected, if connected { ssid } else { None })
}

fn probe_bluetooth_status() -> bool {
    let params = BLUETOOTH_FIND_RADIO_PARAMS {
        dwSize: std::mem::size_of::<BLUETOOTH_FIND_RADIO_PARAMS>() as u32,
    };
    let mut radio = HANDLE::default();
    // SAFETY: `BluetoothFindFirstRadio` enumerates active local Bluetooth radios; handles are closed unconditionally.
    unsafe {
        let Ok(finder) = BluetoothFindFirstRadio(&params, &mut radio) else {
            return false;
        };
        let is_on = if !radio.is_invalid() {
            let on = BluetoothIsConnectable(radio).as_bool();
            let _ = CloseHandle(radio);
            on
        } else {
            false
        };
        let _ = BluetoothFindRadioClose(finder);
        is_on
    }
}

pub fn send_media_key(action: &str) -> Result<(), String> {
    let vk: VIRTUAL_KEY = match action {
        "play_pause" => VK_MEDIA_PLAY_PAUSE,
        "next" => VK_MEDIA_NEXT_TRACK,
        "prev" => VK_MEDIA_PREV_TRACK,
        _ => return Err(format!("Unsupported media action: {action}")),
    };

    let app_cmd: isize = match action {
        "play_pause" => 14,
        "next" => 11,
        "prev" => 12,
        _ => 0,
    };
    let mut handled_by_appcommand = false;
    unsafe {
        use windows::Win32::UI::WindowsAndMessaging::{SendMessageTimeoutW, SMTO_ABORTIFHUNG};
        let self_pid = GetCurrentProcessId();
        let mut hwnd = GetForegroundWindow();
        for _ in 0..16 {
            if hwnd.0.is_null() {
                break;
            }
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid != 0 && pid != self_pid && IsWindowVisible(hwnd).as_bool() {
                let mut res: usize = 0;
                let ok = SendMessageTimeoutW(
                    hwnd,
                    WM_APPCOMMAND,
                    WPARAM(hwnd.0 as usize),
                    LPARAM(app_cmd << 16),
                    SMTO_ABORTIFHUNG,
                    100,
                    Some(&mut res),
                );
                if ok.0 != 0 && res != 0 {
                    handled_by_appcommand = true;
                }
                break;
            }
            hwnd = match GetWindow(hwnd, GW_HWNDNEXT) {
                Ok(next) => next,
                Err(_) => break,
            };
        }
    }
    if handled_by_appcommand {
        return Ok(());
    }

    let inputs = [
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    wScan: 0,
                    dwFlags: KEYEVENTF_EXTENDEDKEY,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        },
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    wScan: 0,
                    dwFlags: KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        },
    ];

    // SAFETY: `inputs` is a valid stack-allocated array of 2 `INPUT` structs.
    let sent = unsafe { SendInput(&inputs, std::mem::size_of::<INPUT>() as i32) };
    if sent != inputs.len() as u32 {
        return Err("Failed to dispatch media key.".to_string());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn samples_live_windows_system_telemetry() {
        let mut sampler = SystemTelemetrySampler::new();
        let _ = sampler.sample();
        std::thread::sleep(std::time::Duration::from_millis(60));
        let metrics = sampler.sample();
        assert!(metrics.ram_total_gb > 0.5, "Expected valid total RAM");
        assert!(metrics.ram_percent >= 0.0 && metrics.ram_percent <= 100.0);
        assert!(metrics.cpu_percent >= 0.0 && metrics.cpu_percent <= 100.0);
    }
}
