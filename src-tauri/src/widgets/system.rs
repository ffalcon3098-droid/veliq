use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::os::windows::process::CommandExt;
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicI32, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use windows::Devices::Radios::{Radio, RadioAccessStatus, RadioKind, RadioState};
use windows::Win32::Devices::Bluetooth::{
    BluetoothFindFirstRadio, BluetoothFindRadioClose, BluetoothIsConnectable,
    BLUETOOTH_FIND_RADIO_PARAMS,
};
use windows::Win32::Devices::Display::{
    DestroyPhysicalMonitors, GetMonitorBrightness, GetNumberOfPhysicalMonitorsFromHMONITOR,
    GetPhysicalMonitorsFromHMONITOR, SetMonitorBrightness, PHYSICAL_MONITOR,
};
use windows::Win32::Foundation::{BOOL, CloseHandle, FILETIME, HANDLE, LPARAM, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, HDC, HMONITOR};
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::{eConsole, eRender, IMMDeviceEnumerator, MMDeviceEnumerator};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED,
};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::Power::{
    GetPwrCapabilities, GetSystemPowerStatus, SYSTEM_POWER_CAPABILITIES, SYSTEM_POWER_STATUS,
};
use windows::Win32::System::ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
use windows::Win32::System::SystemInformation::{
    GetTickCount64, GlobalMemoryStatusEx, MEMORYSTATUSEX,
};
use windows::Win32::System::Threading::{
    GetCurrentProcessId, GetProcessTimes, GetSystemTimes, OpenProcess, TerminateProcess,
    PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP,
    VIRTUAL_KEY, VK_CONTROL, VK_D, VK_LEFT, VK_LWIN, VK_MEDIA_NEXT_TRACK, VK_MEDIA_PLAY_PAUSE,
    VK_MEDIA_PREV_TRACK, VK_RIGHT, VK_TAB,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetForegroundWindow, GetWindow, GetWindowThreadProcessId, IsWindowVisible, GW_HWNDNEXT,
    WM_APPCOMMAND,
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
static LATEST_WMI_BRIGHTNESS: AtomicI32 = AtomicI32::new(-1);
static WMI_WORKER_ACTIVE: AtomicBool = AtomicBool::new(false);

struct MtaComGuard(bool);

impl MtaComGuard {
    fn init() -> Self {
        // SAFETY: Initializes COM for calling thread; balances CoUninitialize only when S_OK/S_FALSE.
        let hr = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        Self(hr.is_ok())
    }
}

impl Drop for MtaComGuard {
    fn drop(&mut self) {
        if self.0 {
            // SAFETY: Matches successful CoInitializeEx on the same thread.
            unsafe { CoUninitialize() };
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemMetrics {
    pub cpu_percent: f32,
    pub ram_used_gb: f32,
    pub ram_total_gb: f32,
    pub ram_percent: f32,
    #[serde(default)]
    pub gpu_percent: Option<f32>,
    #[serde(default)]
    pub gpu_vram_used_gb: Option<f32>,
    #[serde(default)]
    pub gpu_vram_total_gb: Option<f32>,
    #[serde(default)]
    pub gpu_name: Option<String>,
    pub battery_percent: Option<u8>,
    pub is_charging: bool,
    pub is_laptop: bool,
    pub wifi_connected: bool,
    pub wifi_ssid: Option<String>,
    pub bluetooth_enabled: bool,
    #[serde(default = "default_volume")]
    pub volume_percent: u8,
    #[serde(default)]
    pub is_muted: bool,
    #[serde(default = "default_brightness")]
    pub brightness_percent: u8,
    #[serde(default)]
    pub brightness_supported: bool,
}

fn default_volume() -> u8 {
    75
}

fn default_brightness() -> u8 {
    80
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickControlsState {
    pub volume_percent: u8,
    pub is_muted: bool,
    pub brightness_percent: u8,
    pub brightness_supported: bool,
    pub wifi_connected: bool,
    pub wifi_ssid: Option<String>,
    pub bluetooth_enabled: bool,
    pub is_laptop: bool,
    pub battery_percent: Option<u8>,
    pub is_charging: bool,
}

#[derive(Debug, Clone)]
struct CachedSlowHw {
    wifi_connected: bool,
    wifi_ssid: Option<String>,
    bt_enabled: bool,
    brightness: u8,
    brightness_supported: bool,
    last_probe: Option<Instant>,
}

impl Default for CachedSlowHw {
    fn default() -> Self {
        Self {
            wifi_connected: false,
            wifi_ssid: None,
            bt_enabled: false,
            brightness: 80,
            brightness_supported: false,
            last_probe: None,
        }
    }
}

static SLOW_HW_CACHE: OnceLock<Mutex<CachedSlowHw>> = OnceLock::new();
static SLOW_HW_PROBING: AtomicBool = AtomicBool::new(false);

fn read_cached_slow_hw() -> (bool, Option<String>, bool, u8, bool) {
    let lock = SLOW_HW_CACHE.get_or_init(|| Mutex::new(CachedSlowHw::default()));
    let (snap, stale) = {
        let g = lock.lock().unwrap_or_else(|e| e.into_inner());
        let is_stale = g
            .last_probe
            .map(|t| t.elapsed() >= Duration::from_secs(30))
            .unwrap_or(true);
        (
            (
                g.wifi_connected,
                g.wifi_ssid.clone(),
                g.bt_enabled,
                g.brightness,
                g.brightness_supported,
            ),
            is_stale,
        )
    };
    if stale
        && SLOW_HW_PROBING
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_ok()
    {
        std::thread::spawn(|| {
            let (wifi_ok, ssid) = probe_wifi_status();
            let bt_ok = probe_bluetooth_status();
            let (br_pct, br_ok) = probe_display_brightness();
            if let Some(m) = SLOW_HW_CACHE.get() {
                if let Ok(mut g) = m.lock() {
                    g.wifi_connected = wifi_ok;
                    g.wifi_ssid = ssid;
                    g.bt_enabled = bt_ok;
                    g.brightness = br_pct;
                    g.brightness_supported = br_ok;
                    g.last_probe = Some(Instant::now());
                }
            }
            SLOW_HW_PROBING.store(false, Ordering::SeqCst);
        });
    }
    snap
}

#[derive(Debug, Default)]
pub struct SystemTelemetrySampler {
    prev_idle: u64,
    prev_kernel: u64,
    prev_user: u64,
    initialized: bool,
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
        let (volume_percent, is_muted) = read_master_volume();
        let (wifi_connected, wifi_ssid, bluetooth_enabled, brightness_percent, brightness_supported) =
            read_cached_slow_hw();
        let (gpu_percent, gpu_vram_used_gb, gpu_vram_total_gb, gpu_name) = read_cached_gpu();

        SystemMetrics {
            cpu_percent,
            ram_used_gb,
            ram_total_gb,
            ram_percent,
            gpu_percent,
            gpu_vram_used_gb,
            gpu_vram_total_gb,
            gpu_name,
            battery_percent,
            is_charging,
            is_laptop,
            wifi_connected,
            wifi_ssid,
            bluetooth_enabled,
            volume_percent,
            is_muted,
            brightness_percent,
            brightness_supported,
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

fn get_audio_endpoint() -> Option<IAudioEndpointVolume> {
    // SAFETY: Activates default render endpoint volume COM interface cleanly.
    unsafe {
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
        let device = enumerator
            .GetDefaultAudioEndpoint(eRender, eConsole)
            .ok()?;
        device.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None).ok()
    }
}

pub fn read_master_volume() -> (u8, bool) {
    let _com = MtaComGuard::init();
    let Some(ep) = get_audio_endpoint() else {
        return (75, false);
    };
    // SAFETY: Valid COM pointer from get_audio_endpoint.
    unsafe {
        let scalar = ep.GetMasterVolumeLevelScalar().unwrap_or(0.75);
        let muted = ep.GetMute().map(|b| b.as_bool()).unwrap_or(false);
        let pct = (scalar * 100.0).round().clamp(0.0, 100.0) as u8;
        (pct, muted)
    }
}

pub fn set_master_volume(percent: u8) -> Result<u8, String> {
    let _com = MtaComGuard::init();
    let clamped = percent.min(100);
    let ep = get_audio_endpoint().ok_or_else(|| "No default audio output device.".to_string())?;
    // SAFETY: Sets scalar volume level and updates mute state cleanly.
    unsafe {
        ep.SetMasterVolumeLevelScalar((clamped as f32) / 100.0, std::ptr::null())
            .map_err(|e| format!("Failed to set volume: {e}"))?;
        let _ = ep.SetMute(BOOL::from(clamped == 0), std::ptr::null());
    }
    Ok(clamped)
}

pub fn set_master_muted(muted: bool) -> Result<bool, String> {
    let _com = MtaComGuard::init();
    let ep = get_audio_endpoint().ok_or_else(|| "No default audio output device.".to_string())?;
    // SAFETY: Toggles mute on default audio render endpoint.
    unsafe {
        ep.SetMute(BOOL::from(muted), std::ptr::null())
            .map_err(|e| format!("Failed to toggle mute: {e}"))?;
    }
    Ok(muted)
}

fn collect_hmonitors() -> Vec<HMONITOR> {
    let mut list: Vec<HMONITOR> = Vec::new();
    unsafe extern "system" fn enum_proc(
        hm: HMONITOR,
        _hdc: HDC,
        _rc: *mut RECT,
        lp: LPARAM,
    ) -> BOOL {
        let out = &mut *(lp.0 as *mut Vec<HMONITOR>);
        out.push(hm);
        BOOL(1)
    }
    // SAFETY: `list` outlives synchronous EnumDisplayMonitors call.
    unsafe {
        let _ = EnumDisplayMonitors(
            HDC(std::ptr::null_mut()),
            None,
            Some(enum_proc),
            LPARAM(&mut list as *mut Vec<HMONITOR> as isize),
        );
    }
    list
}

fn probe_ddc_brightness() -> Option<u8> {
    for hm in collect_hmonitors() {
        let mut count: u32 = 0;
        // SAFETY: Queries physical monitor handles for HMONITOR and destroys them unconditionally.
        unsafe {
            if GetNumberOfPhysicalMonitorsFromHMONITOR(hm, &mut count).is_err() || count == 0 {
                continue;
            }
            let mut phys = vec![PHYSICAL_MONITOR::default(); count as usize];
            if GetPhysicalMonitorsFromHMONITOR(hm, &mut phys).is_err() {
                continue;
            }
            let mut found: Option<u8> = None;
            for pm in &phys {
                let mut min_b: u32 = 0;
                let mut cur_b: u32 = 0;
                let mut max_b: u32 = 0;
                if GetMonitorBrightness(pm.hPhysicalMonitor, &mut min_b, &mut cur_b, &mut max_b)
                    != 0
                    && max_b > min_b
                {
                    let pct = (((cur_b.saturating_sub(min_b)) as f64)
                        / ((max_b - min_b) as f64)
                        * 100.0)
                        .round()
                        .clamp(0.0, 100.0) as u8;
                    found = Some(pct);
                    break;
                }
            }
            let _ = DestroyPhysicalMonitors(&phys);
            if found.is_some() {
                return found;
            }
        }
    }
    None
}

fn set_ddc_brightness(percent: u8) -> bool {
    let mut applied = false;
    for hm in collect_hmonitors() {
        let mut count: u32 = 0;
        // SAFETY: Sets DDC/CI brightness on supported monitors and cleans up handles.
        unsafe {
            if GetNumberOfPhysicalMonitorsFromHMONITOR(hm, &mut count).is_err() || count == 0 {
                continue;
            }
            let mut phys = vec![PHYSICAL_MONITOR::default(); count as usize];
            if GetPhysicalMonitorsFromHMONITOR(hm, &mut phys).is_err() {
                continue;
            }
            for pm in &phys {
                let mut min_b: u32 = 0;
                let mut cur_b: u32 = 0;
                let mut max_b: u32 = 0;
                if GetMonitorBrightness(pm.hPhysicalMonitor, &mut min_b, &mut cur_b, &mut max_b)
                    != 0
                    && max_b > min_b
                {
                    let target = min_b
                        + (((percent as f64) / 100.0) * ((max_b - min_b) as f64)).round() as u32;
                    if SetMonitorBrightness(pm.hPhysicalMonitor, target.clamp(min_b, max_b)) != 0 {
                        applied = true;
                    }
                }
            }
            let _ = DestroyPhysicalMonitors(&phys);
        }
    }
    applied
}

// Cache whether WMI laptop brightness exists so desktop monitors never spawn powershell.exe repeatedly.
static WMI_BRIGHTNESS_CAPABLE: std::sync::atomic::AtomicI8 = std::sync::atomic::AtomicI8::new(-1);

fn probe_wmi_brightness() -> Option<u8> {
    if WMI_BRIGHTNESS_CAPABLE.load(Ordering::Relaxed) == 0 {
        return None;
    }
    let out = Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty CurrentBrightness)",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    if !out.status.success() {
        WMI_BRIGHTNESS_CAPABLE.store(0, Ordering::Relaxed);
        return None;
    }
    let txt = String::from_utf8_lossy(&out.stdout).trim().to_string();
    match txt.parse::<u8>().ok().map(|v| v.min(100)) {
        Some(v) => {
            WMI_BRIGHTNESS_CAPABLE.store(1, Ordering::Relaxed);
            Some(v)
        }
        None => {
            WMI_BRIGHTNESS_CAPABLE.store(0, Ordering::Relaxed);
            None
        }
    }
}

pub fn probe_display_brightness() -> (u8, bool) {
    if let Some(v) = probe_ddc_brightness() {
        return (v, true);
    }
    if let Some(v) = probe_wmi_brightness() {
        return (v, true);
    }
    (80, false)
}

pub fn set_display_brightness(percent: u8) -> Result<u8, String> {
    let clamped = percent.min(100);
    if set_ddc_brightness(clamped) {
        return Ok(clamped);
    }
    let (_, is_chg) = sample_battery();
    let _ = is_chg;
    // Queue coalesced WMI update for laptop internal panels (latest drag value wins).
    LATEST_WMI_BRIGHTNESS.store(clamped as i32, Ordering::SeqCst);
    if WMI_WORKER_ACTIVE
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_ok()
    {
        std::thread::Builder::new()
            .name("wmi-brightness".to_string())
            .spawn(|| {
                loop {
                    let next = LATEST_WMI_BRIGHTNESS.swap(-1, Ordering::SeqCst);
                    if next < 0 {
                        WMI_WORKER_ACTIVE.store(false, Ordering::SeqCst);
                        // Re-check once after clearing active flag to avoid losing a concurrent store.
                        if LATEST_WMI_BRIGHTNESS.load(Ordering::SeqCst) >= 0
                            && WMI_WORKER_ACTIVE
                                .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                                .is_ok()
                        {
                            continue;
                        }
                        break;
                    }
                    let cmd = format!(
                        "$m = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction SilentlyContinue | Select-Object -First 1; if ($m) {{ $null = Invoke-CimMethod -InputObject $m -MethodName WmiSetBrightness -Arguments @{{Timeout=1; Brightness={next}}} }}"
                    );
                    let _ = Command::new("powershell")
                        .args(["-NoProfile", "-NonInteractive", "-Command", &cmd])
                        .creation_flags(CREATE_NO_WINDOW)
                        .output();
                }
            })
            .ok();
    }
    Ok(clamped)
}

pub fn toggle_system_radio(kind: &str, enabled: bool) -> Result<bool, String> {
    let _com = MtaComGuard::init();
    let target_kind = match kind {
        "wifi" => RadioKind::WiFi,
        "bluetooth" => RadioKind::Bluetooth,
        _ => return Err(format!("Unsupported radio kind: {kind}")),
    };

    if let Ok(access_op) = Radio::RequestAccessAsync() {
        if let Ok(access) = access_op.get() {
            if access == RadioAccessStatus::DeniedByUser || access == RadioAccessStatus::DeniedBySystem {
                return Err("Windows denied radio control access. Open Windows Quick Settings instead.".into());
            }
        }
    }

    let radios = Radio::GetRadiosAsync()
        .map_err(|e| format!("Cannot enumerate Windows radios: {e}"))?
        .get()
        .map_err(|e| format!("Cannot read Windows radios: {e}"))?;

    let count = radios.Size().unwrap_or(0);
    let desired = if enabled {
        RadioState::On
    } else {
        RadioState::Off
    };
    let mut toggled = false;
    for i in 0..count {
        let Ok(radio) = radios.GetAt(i) else {
            continue;
        };
        if radio.Kind().ok() == Some(target_kind) {
            let status = radio
                .SetStateAsync(desired)
                .map_err(|e| format!("Failed to change radio state: {e}"))?
                .get()
                .map_err(|e| format!("Failed waiting for radio change: {e}"))?;
            if status == RadioAccessStatus::Allowed {
                toggled = true;
            } else {
                return Err(format!("Windows rejected radio toggle ({status:?})."));
            }
        }
    }

    if !toggled {
        return Err(format!("No controllable {kind} adapter was found."));
    }
    Ok(enabled)
}

pub fn snapshot_quick_controls() -> QuickControlsState {
    let (volume_percent, is_muted) = read_master_volume();
    let (brightness_percent, brightness_supported) = probe_display_brightness();
    let (wifi_connected, wifi_ssid) = probe_wifi_status();
    let bluetooth_enabled = probe_bluetooth_status();
    let (battery_percent, is_charging) = sample_battery();
    let is_laptop = detect_is_laptop(battery_percent);
    QuickControlsState {
        volume_percent,
        is_muted,
        brightness_percent,
        brightness_supported,
        wifi_connected,
        wifi_ssid,
        bluetooth_enabled,
        is_laptop,
        battery_percent,
        is_charging,
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TopProcessUsage {
    pub name: String,
    pub exe_name: String,
    pub pid_count: u32,
    pub cpu_percent: f32,
    pub ram_mb: f32,
    pub ram_percent: f32,
    pub killable: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemProcessDetails {
    pub cpu_percent: f32,
    pub ram_used_gb: f32,
    pub ram_total_gb: f32,
    pub ram_percent: f32,
    pub logical_cores: usize,
    pub total_processes: usize,
    pub uptime_secs: u64,
    pub top_cpu: Vec<TopProcessUsage>,
    pub top_ram: Vec<TopProcessUsage>,
}

#[derive(Default)]
struct ProcTrackerState {
    last_sample_at: Option<Instant>,
    prev_times_100ns: HashMap<u32, u64>,
    prev_sys_idle: u64,
    prev_sys_kernel: u64,
    prev_sys_user: u64,
}

fn proc_tracker() -> &'static Mutex<ProcTrackerState> {
    static TRACKER: OnceLock<Mutex<ProcTrackerState>> = OnceLock::new();
    TRACKER.get_or_init(|| Mutex::new(ProcTrackerState::default()))
}

struct RawProcSample {
    pid: u32,
    name: String,
    exe_name: String,
    cpu_time_100ns: u64,
    ram_bytes: u64,
}

fn is_protected_system_exe(exe_name: &str) -> bool {
    matches!(
        exe_name.trim().to_ascii_lowercase().as_str(),
        "" | "system"
            | "idle"
            | "registry"
            | "memory compression"
            | "smss.exe"
            | "csrss.exe"
            | "wininit.exe"
            | "winlogon.exe"
            | "services.exe"
            | "lsass.exe"
            | "svchost.exe"
            | "dwm.exe"
            | "explorer.exe"
            | "fontdrvhost.exe"
            | "audiodg.exe"
            | "veliq.exe"
            | "msedgewebview2.exe"
            | "securityhealthservice.exe"
            | "msmpeng.exe"
    )
}

fn friendly_proc_label(raw: &str) -> String {
    let stem = raw
        .trim()
        .strip_suffix(".exe")
        .or_else(|| raw.trim().strip_suffix(".EXE"))
        .unwrap_or(raw.trim());
    match stem.to_ascii_lowercase().as_str() {
        "chrome" => "Google Chrome".to_string(),
        "msedge" => "Microsoft Edge".to_string(),
        "firefox" => "Firefox".to_string(),
        "code" => "VS Code".to_string(),
        "cursor" => "Cursor".to_string(),
        "antigravity" => "Antigravity".to_string(),
        "windowsterminal" => "Terminal".to_string(),
        "pwsh" | "powershell" => "PowerShell".to_string(),
        "explorer" => "Windows Explorer".to_string(),
        "rust-analyzer" | "rust-analyzer-proc-macro-srv" => "rust-analyzer".to_string(),
        "cargo" | "rustc" => stem.to_string(),
        "veliq" => "VELIQ Dock".to_string(),
        "discord" => "Discord".to_string(),
        "spotify" => "Spotify".to_string(),
        "docker" | "com.docker.backend" | "vmmem" | "vmmemwsl" => {
            if stem.to_ascii_lowercase().starts_with("vmmem") {
                "WSL / Docker VM".to_string()
            } else {
                "Docker".to_string()
            }
        }
        _ => stem.to_string(),
    }
}

fn snapshot_raw_processes() -> (u64, u64, u64, Vec<RawProcSample>) {
    let mut idle = FILETIME::default();
    let mut kernel = FILETIME::default();
    let mut user = FILETIME::default();
    // SAFETY: Standard Win32 system times snapshot.
    unsafe {
        let _ = GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user));
    }
    let sys_idle = filetime_to_u64(idle);
    let sys_kernel = filetime_to_u64(kernel);
    let sys_user = filetime_to_u64(user);

    let mut list = Vec::new();
    // SAFETY: Standard read-only ToolHelp enumeration + `PROCESS_QUERY_LIMITED_INFORMATION`.
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return (sys_idle, sys_kernel, sys_user, list);
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        if Process32FirstW(snap, &mut entry).is_ok() {
            loop {
                let pid = entry.th32ProcessID;
                if pid != 0 && pid != 4 {
                    let len = entry
                        .szExeFile
                        .iter()
                        .position(|&c| c == 0)
                        .unwrap_or(entry.szExeFile.len());
                    let raw_name = String::from_utf16_lossy(&entry.szExeFile[..len]);
                    if !raw_name.is_empty() {
                        if let Ok(proc_h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
                            let mut creation = FILETIME::default();
                            let mut exit = FILETIME::default();
                            let mut pkernel = FILETIME::default();
                            let mut puser = FILETIME::default();
                            let cpu_time_100ns = if GetProcessTimes(
                                proc_h,
                                &mut creation,
                                &mut exit,
                                &mut pkernel,
                                &mut puser,
                            )
                            .is_ok()
                            {
                                filetime_to_u64(pkernel).saturating_add(filetime_to_u64(puser))
                            } else {
                                0
                            };

                            let mut mem = PROCESS_MEMORY_COUNTERS {
                                cb: std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32,
                                ..Default::default()
                            };
                            let ram_bytes = if GetProcessMemoryInfo(
                                proc_h,
                                &mut mem,
                                std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32,
                            )
                            .is_ok()
                            {
                                mem.WorkingSetSize as u64
                            } else {
                                0
                            };
                            let _ = CloseHandle(proc_h);

                            if ram_bytes > 0 || cpu_time_100ns > 0 {
                                list.push(RawProcSample {
                                    pid,
                                    name: friendly_proc_label(&raw_name),
                                    exe_name: raw_name,
                                    cpu_time_100ns,
                                    ram_bytes,
                                });
                            }
                        }
                    }
                }
                if Process32NextW(snap, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
    }

    (sys_idle, sys_kernel, sys_user, list)
}

pub fn sample_system_process_details() -> SystemProcessDetails {
    let cores = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(1)
        .max(1);
    let (ram_used_gb, ram_total_gb, ram_percent) = sample_memory();
    let total_ram_bytes = (ram_total_gb as f64 * 1024.0 * 1024.0 * 1024.0).max(1.0);

    let needs_warmup = {
        let guard = proc_tracker()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        guard
            .last_sample_at
            .map(|t| t.elapsed() > Duration::from_secs(6))
            .unwrap_or(true)
    };

    if needs_warmup {
        let (idle0, kernel0, user0, list0) = snapshot_raw_processes();
        {
            let mut guard = proc_tracker()
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            guard.prev_sys_idle = idle0;
            guard.prev_sys_kernel = kernel0;
            guard.prev_sys_user = user0;
            guard.prev_times_100ns = list0.into_iter().map(|p| (p.pid, p.cpu_time_100ns)).collect();
            guard.last_sample_at = Some(Instant::now());
        }
        std::thread::sleep(Duration::from_millis(140));
    }

    let (idle1, kernel1, user1, list1) = snapshot_raw_processes();

    let (overall_cpu, prev_map, elapsed_100ns) = {
        let mut guard = proc_tracker()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let elapsed_sec = guard
            .last_sample_at
            .map(|t| t.elapsed().as_secs_f64())
            .unwrap_or(0.14)
            .max(0.05);
        let sys_idle_delta = idle1.saturating_sub(guard.prev_sys_idle);
        let sys_kernel_delta = kernel1.saturating_sub(guard.prev_sys_kernel);
        let sys_user_delta = user1.saturating_sub(guard.prev_sys_user);
        let total_sys = sys_kernel_delta.saturating_add(sys_user_delta);
        let overall = if total_sys > 0 {
            let busy = total_sys.saturating_sub(sys_idle_delta);
            ((busy as f64 / total_sys as f64) * 100.0).clamp(0.0, 100.0) as f32
        } else {
            0.0
        };
        let prev_snapshot = std::mem::take(&mut guard.prev_times_100ns);
        guard.prev_sys_idle = idle1;
        guard.prev_sys_kernel = kernel1;
        guard.prev_sys_user = user1;
        guard.last_sample_at = Some(Instant::now());
        guard.prev_times_100ns = list1.iter().map(|p| (p.pid, p.cpu_time_100ns)).collect();
        (overall, prev_snapshot, elapsed_sec * 10_000_000.0)
    };

    struct Grouped {
        exe_name: String,
        pid_count: u32,
        cpu_pct: f64,
        ram_bytes: u64,
    }
    let mut grouped: HashMap<String, Grouped> = HashMap::new();
    let cpu_denom = (elapsed_100ns * cores as f64).max(1.0);

    for p in list1 {
        let delta_100ns = prev_map
            .get(&p.pid)
            .map(|prev| p.cpu_time_100ns.saturating_sub(*prev))
            .unwrap_or(0);
        let pct = ((delta_100ns as f64 / cpu_denom) * 100.0).clamp(0.0, 100.0);
        let entry = grouped.entry(p.name).or_insert(Grouped {
            exe_name: p.exe_name.clone(),
            pid_count: 0,
            cpu_pct: 0.0,
            ram_bytes: 0,
        });
        entry.pid_count += 1;
        entry.cpu_pct += pct;
        entry.ram_bytes = entry.ram_bytes.saturating_add(p.ram_bytes);
    }

    let mut all: Vec<TopProcessUsage> = grouped
        .into_iter()
        .map(|(name, g)| {
            let killable = !is_protected_system_exe(&g.exe_name);
            TopProcessUsage {
                name,
                exe_name: g.exe_name,
                pid_count: g.pid_count,
                cpu_percent: (g.cpu_pct.min(100.0)) as f32,
                ram_mb: (g.ram_bytes as f64 / (1024.0 * 1024.0)) as f32,
                ram_percent: ((g.ram_bytes as f64 / total_ram_bytes) * 100.0).clamp(0.0, 100.0)
                    as f32,
                killable,
            }
        })
        .collect();

    let total_processes: usize = all.iter().map(|p| p.pid_count as usize).sum();
    let uptime_secs = unsafe { GetTickCount64() / 1000 };

    all.sort_by(|a, b| {
        b.cpu_percent
            .partial_cmp(&a.cpu_percent)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| b.ram_mb.partial_cmp(&a.ram_mb).unwrap_or(std::cmp::Ordering::Equal))
    });
    let top_cpu = all.iter().take(40).cloned().collect();

    all.sort_by(|a, b| {
        b.ram_mb
            .partial_cmp(&a.ram_mb)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    let top_ram = all.into_iter().take(40).collect();

    SystemProcessDetails {
        cpu_percent: overall_cpu,
        ram_used_gb,
        ram_total_gb,
        ram_percent,
        logical_cores: cores,
        total_processes,
        uptime_secs,
        top_cpu,
        top_ram,
    }
}

pub fn terminate_process_by_exe(exe_name: &str, exclude_pid: u32) -> Result<u32, String> {
    let target = exe_name.trim();
    if target.is_empty() {
        return Err("Missing executable name".to_string());
    }
    if is_protected_system_exe(target) {
        return Err(format!("Protected system process cannot be terminated: {target}"));
    }
    let self_pid = unsafe { GetCurrentProcessId() };
    let mut terminated = 0u32;

    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)
            .map_err(|e| format!("Process snapshot failed: {e}"))?;
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        if Process32FirstW(snap, &mut entry).is_ok() {
            loop {
                let pid = entry.th32ProcessID;
                if pid != 0 && pid != 4 && pid != self_pid && pid != exclude_pid {
                    let len = entry
                        .szExeFile
                        .iter()
                        .position(|&c| c == 0)
                        .unwrap_or(entry.szExeFile.len());
                    let raw = String::from_utf16_lossy(&entry.szExeFile[..len]);
                    if raw.eq_ignore_ascii_case(target) {
                        if let Ok(proc_h) = OpenProcess(PROCESS_TERMINATE, false, pid) {
                            if TerminateProcess(proc_h, 1).is_ok() {
                                terminated += 1;
                            }
                            let _ = CloseHandle(proc_h);
                        }
                    }
                }
                if Process32NextW(snap, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
    }

    if terminated == 0 {
        Err(format!("No terminable instances found for {target} (may require administrator rights)."))
    } else {
        Ok(terminated)
    }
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
        assert!(metrics.volume_percent <= 100);
        assert!(metrics.brightness_percent <= 100);
        let qc = snapshot_quick_controls();
        assert!(qc.volume_percent <= 100);
        assert!(qc.brightness_percent <= 100);

        let procs = sample_system_process_details();
        assert!(!procs.top_ram.is_empty(), "Expected live RAM process list");
        assert!(!procs.top_cpu.is_empty(), "Expected live CPU process list");
    }
}


#[derive(Debug, Clone, Default)]
struct CachedGpu {
    percent: Option<f32>,
    vram_used_gb: Option<f32>,
    vram_total_gb: Option<f32>,
    name: Option<String>,
    last_probe: Option<Instant>,
}

static GPU_CACHE: OnceLock<Mutex<CachedGpu>> = OnceLock::new();
static GPU_PROBE_RUNNING: AtomicBool = AtomicBool::new(false);

fn read_cached_gpu() -> (Option<f32>, Option<f32>, Option<f32>, Option<String>) {
    let lock = GPU_CACHE.get_or_init(|| Mutex::new(CachedGpu::default()));
    let (snapshot, should_refresh) = {
        let g = lock.lock().unwrap_or_else(|e| e.into_inner());
        let stale = g
            .last_probe
            .map(|t| t.elapsed() >= Duration::from_secs(5))
            .unwrap_or(true);
        (
            (g.percent, g.vram_used_gb, g.vram_total_gb, g.name.clone()),
            stale,
        )
    };

    if should_refresh
        && GPU_PROBE_RUNNING
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_ok()
    {
        std::thread::spawn(move || {
            let (pct, used_gb, total_gb, name) = probe_gpu_once();
            if let Some(m) = GPU_CACHE.get() {
                if let Ok(mut g) = m.lock() {
                    g.percent = pct;
                    g.vram_used_gb = used_gb;
                    g.vram_total_gb = total_gb;
                    if name.is_some() {
                        g.name = name;
                    }
                    g.last_probe = Some(Instant::now());
                }
            }
            GPU_PROBE_RUNNING.store(false, Ordering::SeqCst);
        });
    }

    snapshot
}

fn probe_gpu_once() -> (Option<f32>, Option<f32>, Option<f32>, Option<String>) {
    // 1) Fast path: nvidia-smi if available
    if let Ok(out) = Command::new("nvidia-smi")
        .args([
            "--query-gpu=utilization.gpu,memory.used,memory.total,name",
            "--format=csv,noheader,nounits",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    {
        if out.status.success() {
            let line = String::from_utf8_lossy(&out.stdout)
                .lines()
                .next()
                .unwrap_or("")
                .trim()
                .to_string();
            let parts: Vec<&str> = line.split(',').map(|s| s.trim()).collect();
            if parts.len() >= 4 {
                let pct = parts[0].parse::<f32>().ok().map(|v| v.clamp(0.0, 100.0));
                let used = parts[1].parse::<f32>().ok().map(|mb| mb / 1024.0);
                let total = parts[2].parse::<f32>().ok().map(|mb| mb / 1024.0);
                let name = Some(parts[3].to_string());
                return (pct, used, total, name);
            }
        }
    }

    // 2) Universal Windows 10/11 path (AMD Radeon, Intel, NVIDIA) via GPU performance counters
    let ps = r#"$u=(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -ErrorAction SilentlyContinue | Where-Object { $_.Name -like '*engtype_3D*' } | Measure-Object -Property UtilizationPercentage -Sum).Sum; if ($null -eq $u) { $u = 0 }; $m=(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory -ErrorAction SilentlyContinue | Measure-Object -Property DedicatedUsage -Sum).Sum; $g=Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | Select-Object -First 1; $tot=if($g -and $g.AdapterRAM){[math]::Round([double]$g.AdapterRAM/1GB,1)}else{0}; $used=if($m){[math]::Round([double]$m/1GB,2)}else{0}; $nm=if($g){$g.Name}else{''}; Write-Output "$([math]::Min(100,[math]::Round([double]$u,1)))|$used|$tot|$nm""#;
    if let Ok(out) = Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", ps])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    {
        if out.status.success() {
            let line = String::from_utf8_lossy(&out.stdout)
                .lines()
                .last()
                .unwrap_or("")
                .trim()
                .to_string();
            let parts: Vec<&str> = line.split('|').collect();
            if parts.len() >= 4 {
                let pct = parts[0].replace(',', ".").parse::<f32>().ok().map(|v| v.clamp(0.0, 100.0));
                let used = parts[1].replace(',', ".").parse::<f32>().ok().filter(|&v| v > 0.0);
                let total = parts[2].replace(',', ".").parse::<f32>().ok().filter(|&v| v > 0.0);
                let name = if parts[3].trim().is_empty() {
                    None
                } else {
                    Some(parts[3].trim().to_string())
                };
                return (pct, used, total, name);
            }
        }
    }

    (None, None, None, None)
}

pub fn switch_virtual_desktop(action: &str) -> Result<(), String> {
    let chord: Vec<VIRTUAL_KEY> = match action {
        "prev" => vec![VK_LWIN, VK_CONTROL, VK_LEFT],
        "next" => vec![VK_LWIN, VK_CONTROL, VK_RIGHT],
        "new" => vec![VK_LWIN, VK_CONTROL, VK_D],
        "overview" => vec![VK_LWIN, VK_TAB],
        _ => return Err(format!("Unknown desktop action: {action}")),
    };

    let mut inputs: Vec<INPUT> = Vec::with_capacity(chord.len() * 2);
    for &vk in &chord {
        let ext = matches!(vk, VK_LWIN | VK_LEFT | VK_RIGHT);
        inputs.push(INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    wScan: 0,
                    dwFlags: if ext { KEYEVENTF_EXTENDEDKEY } else { Default::default() },
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        });
    }
    for &vk in chord.iter().rev() {
        let ext = matches!(vk, VK_LWIN | VK_LEFT | VK_RIGHT);
        inputs.push(INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    wScan: 0,
                    dwFlags: if ext {
                        KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP
                    } else {
                        KEYEVENTF_KEYUP
                    },
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        });
    }

    unsafe {
        let sent = SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
        if sent == 0 {
            return Err("SendInput failed for virtual desktop shortcut".to_string());
        }
    }
    Ok(())
}
