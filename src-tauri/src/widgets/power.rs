use serde::Serialize;
use std::ffi::c_void;
use std::os::windows::process::CommandExt;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use windows::core::PCWSTR;
use windows::Win32::Foundation::{BOOL, LPARAM, RECT};
use windows::Win32::Graphics::Gdi::{
    CreateDCW, DeleteDC, EnumDisplayMonitors, GetDC, GetMonitorInfoW, ReleaseDC, HDC, HMONITOR,
    MONITORINFOEXW,
};
use windows::Win32::System::Power::{
    GetPwrCapabilities, GetSystemPowerStatus, SetThreadExecutionState, ES_CONTINUOUS,
    ES_DISPLAY_REQUIRED, ES_SYSTEM_REQUIRED, SYSTEM_POWER_CAPABILITIES, SYSTEM_POWER_STATUS,
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const GUID_POWER_SAVER: &str = "a1841308-3541-4fab-bc81-f71556f20b4a";
const GUID_BALANCED: &str = "381b4222-f694-41f0-9685-ff5bb260df2e";
const GUID_HIGH_PERF: &str = "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c";

const OVERLAY_BETTER_BATTERY: &str = "961cc777-2547-4f9d-8174-7d86181b8a7a";
const OVERLAY_BALANCED: &str = "00000000-0000-0000-0000-000000000000";
const OVERLAY_BEST_PERF: &str = "ded574b5-45a0-4f42-8737-46345c09c238";

#[link(name = "gdi32")]
extern "system" {
    fn SetDeviceGammaRamp(hdc: *mut c_void, lp_ramp: *const c_void) -> i32;
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PowerStatusSnapshot {
    pub has_battery: bool,
    pub percent: Option<u8>,
    pub is_charging: bool,
    pub ac_online: bool,
    pub remaining_minutes: Option<u32>,
    pub designed_capacity_mwh: Option<u32>,
    pub full_charged_capacity_mwh: Option<u32>,
    pub health_percent: Option<f32>,
    pub cycle_count: Option<u32>,
    pub power_rate_mw: Option<i32>,
    pub voltage_mv: Option<u32>,
    pub power_profile: String,
    pub caffeine_active: bool,
    pub caffeine_mode: String,
    pub caffeine_remaining_secs: Option<u64>,
    pub night_light_enabled: bool,
    pub night_light_kelvin: u32,
    pub charge_guard_80: bool,
    pub hibernate_enabled: bool,
}

#[derive(Debug, Clone, Default)]
struct CachedBatteryWmi {
    designed_mwh: Option<u32>,
    full_mwh: Option<u32>,
    cycle_count: Option<u32>,
    rate_mw: Option<i32>,
    voltage_mv: Option<u32>,
    fetched_at: Option<Instant>,
}

struct PowerRuntimeState {
    wmi: CachedBatteryWmi,
    power_profile: String,
    profile_checked_at: Option<Instant>,
    caffeine_active: bool,
    caffeine_until: Option<Instant>,
    night_light_enabled: bool,
    night_light_kelvin: u32,
    charge_guard_80: bool,
}

impl Default for PowerRuntimeState {
    fn default() -> Self {
        Self {
            wmi: CachedBatteryWmi::default(),
            power_profile: "balanced".to_string(),
            profile_checked_at: None,
            caffeine_active: false,
            caffeine_until: None,
            night_light_enabled: false,
            night_light_kelvin: 3800,
            charge_guard_80: false,
        }
    }
}

static POWER_STATE: OnceLock<Mutex<PowerRuntimeState>> = OnceLock::new();
static WMI_PROBE_RUNNING: AtomicBool = AtomicBool::new(false);
static CAFFEINE_THREAD_STARTED: AtomicBool = AtomicBool::new(false);
static POWER_SHUTDOWN: AtomicBool = AtomicBool::new(false);

fn state() -> &'static Mutex<PowerRuntimeState> {
    POWER_STATE.get_or_init(|| Mutex::new(PowerRuntimeState::default()))
}

fn read_basic_battery() -> (bool, Option<u8>, bool, bool, Option<u32>) {
    let mut sps = SYSTEM_POWER_STATUS::default();
    let ok = unsafe { GetSystemPowerStatus(&mut sps).is_ok() };
    if !ok {
        return (false, None, false, true, None);
    }
    let has_battery = sps.BatteryFlag != 128 && sps.BatteryFlag != 255;
    let ac_online = sps.ACLineStatus == 1;
    let is_charging = has_battery && ((sps.BatteryFlag & 8) != 0 || (ac_online && sps.BatteryLifePercent < 100));
    let percent = if has_battery && sps.BatteryLifePercent <= 100 {
        Some(sps.BatteryLifePercent)
    } else {
        None
    };
    let remaining_minutes = if has_battery && !ac_online && sps.BatteryLifeTime != u32::MAX && sps.BatteryLifeTime > 0 {
        Some((sps.BatteryLifeTime / 60).max(1))
    } else {
        None
    };
    (has_battery, percent, is_charging, ac_online, remaining_minutes)
}

fn spawn_wmi_battery_probe_if_stale(has_battery: bool) {
    if !has_battery {
        return;
    }
    let is_stale = state()
        .lock()
        .ok()
        .map(|s| {
            s.wmi
                .fetched_at
                .map(|t| t.elapsed() >= Duration::from_secs(25))
                .unwrap_or(true)
        })
        .unwrap_or(true);

    if !is_stale || WMI_PROBE_RUNNING.swap(true, Ordering::AcqRel) {
        return;
    }

    let _ = std::thread::Builder::new()
        .name("veliq-battery-wmi".to_string())
        .spawn(|| {
            let script = r#"
$ErrorActionPreference='SilentlyContinue'
$d = (Get-CimInstance -Namespace root\WMI -ClassName BatteryStaticData | Select-Object -First 1).DesignedCapacity
$f = (Get-CimInstance -Namespace root\WMI -ClassName BatteryFullChargedCapacity | Select-Object -First 1).FullChargedCapacity
$c = (Get-CimInstance -Namespace root\WMI -ClassName BatteryCycleCount | Select-Object -First 1).CycleCount
$s = Get-CimInstance -Namespace root\WMI -ClassName BatteryStatus | Select-Object -First 1
$rate = $null
if ($s) {
  if ($s.ChargeRate -gt 0) { $rate = [int]$s.ChargeRate }
  elseif ($s.DischargeRate -gt 0) { $rate = -[int]$s.DischargeRate }
}
$v = if ($s -and $s.Voltage -gt 0) { [int]$s.Voltage } else { $null }
Write-Output "$d|$f|$c|$rate|$v"
"#;
            let out = Command::new("powershell.exe")
                .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script])
                .creation_flags(CREATE_NO_WINDOW)
                .output();

            if let Ok(output) = out {
                let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
                let parts: Vec<&str> = text.split('|').collect();
                if parts.len() >= 5 {
                    let designed_mwh = parts[0].trim().parse::<u32>().ok().filter(|&v| v > 1000);
                    let full_mwh = parts[1].trim().parse::<u32>().ok().filter(|&v| v > 1000);
                    let cycle_count = parts[2].trim().parse::<u32>().ok();
                    let rate_mw = parts[3].trim().parse::<i32>().ok().filter(|&v| v != 0);
                    let voltage_mv = parts[4].trim().parse::<u32>().ok().filter(|&v| v > 1000);

                    if let Ok(mut guard) = state().lock() {
                        guard.wmi = CachedBatteryWmi {
                            designed_mwh,
                            full_mwh,
                            cycle_count,
                            rate_mw,
                            voltage_mv,
                            fetched_at: Some(Instant::now()),
                        };
                    }
                } else if let Ok(mut guard) = state().lock() {
                    guard.wmi.fetched_at = Some(Instant::now());
                }
            }
            WMI_PROBE_RUNNING.store(false, Ordering::Release);
        });
}

fn detect_active_power_profile() -> String {
    let out = Command::new("powercfg.exe")
        .args(["/getactivescheme"])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    if let Ok(o) = out {
        let s = String::from_utf8_lossy(&o.stdout).to_lowercase();
        if s.contains(GUID_POWER_SAVER) || s.contains("power saver") || s.contains("tasarruf") {
            return "power_saver".to_string();
        }
        if s.contains(GUID_HIGH_PERF)
            || s.contains("high performance")
            || s.contains("ultimate")
            || s.contains("yüksek")
        {
            return "high_performance".to_string();
        }
    }
    "balanced".to_string()
}

fn ensure_caffeine_thread() {
    if CAFFEINE_THREAD_STARTED.swap(true, Ordering::AcqRel) {
        return;
    }
    let _ = std::thread::Builder::new()
        .name("veliq-caffeine".to_string())
        .spawn(|| {
            let mut was_holding = false;
            while !POWER_SHUTDOWN.load(Ordering::Relaxed) {
                let should_hold = {
                    let mut guard = state()
                        .lock()
                        .unwrap_or_else(|p| p.into_inner());
                    if guard.caffeine_active {
                        if let Some(until) = guard.caffeine_until {
                            if Instant::now() >= until {
                                guard.caffeine_active = false;
                                guard.caffeine_until = None;
                            }
                        }
                    }
                    guard.caffeine_active
                };

                if should_hold {
                    // SAFETY: Keeps display & system awake on this persistent thread.
                    unsafe {
                        let _ = SetThreadExecutionState(
                            ES_CONTINUOUS | ES_DISPLAY_REQUIRED | ES_SYSTEM_REQUIRED,
                        );
                    }
                    was_holding = true;
                } else if was_holding {
                    unsafe {
                        let _ = SetThreadExecutionState(ES_CONTINUOUS);
                    }
                    was_holding = false;
                }
                std::thread::sleep(Duration::from_secs(2));
            }
            if was_holding {
                unsafe {
                    let _ = SetThreadExecutionState(ES_CONTINUOUS);
                }
            }
        });
}

/// Tanner Helland Kelvin-to-RGB color temperature multiplier (normalized 0.0..=1.0).
fn kelvin_to_rgb_multipliers(kelvin: u32) -> (f64, f64, f64) {
    let k = (kelvin.clamp(2200, 6500) as f64) / 100.0;
    let r = if k <= 66.0 {
        1.0
    } else {
        (329.698727446 * (k - 60.0).powf(-0.1332047592) / 255.0).clamp(0.0, 1.0)
    };
    let g = if k <= 66.0 {
        ((99.4708025861 * k.ln() - 161.1195681661) / 255.0).clamp(0.0, 1.0)
    } else {
        (288.1221695283 * (k - 60.0).powf(-0.0755148492) / 255.0).clamp(0.0, 1.0)
    };
    let b = if k >= 66.0 {
        1.0
    } else if k <= 19.0 {
        0.0
    } else {
        ((138.5177312231 * (k - 10.0).ln() - 305.0447927307) / 255.0).clamp(0.0, 1.0)
    };
    // Keep neutral 6500K cleanly 1.0, 1.0, 1.0
    if kelvin >= 6500 {
        (1.0, 1.0, 1.0)
    } else {
        (r, g, b)
    }
}

fn build_gamma_ramp(r_mul: f64, g_mul: f64, b_mul: f64) -> [[u16; 256]; 3] {
    let mut ramp = [[0u16; 256]; 3];
    for i in 0..256 {
        let base = (i * 257) as f64;
        ramp[0][i] = (base * r_mul).round().clamp(0.0, 65535.0) as u16;
        ramp[1][i] = (base * g_mul).round().clamp(0.0, 65535.0) as u16;
        ramp[2][i] = (base * b_mul).round().clamp(0.0, 65535.0) as u16;
    }
    ramp
}

unsafe extern "system" fn apply_ramp_monitor_cb(
    hmon: HMONITOR,
    _hdc: HDC,
    _rect: *mut RECT,
    lparam: LPARAM,
) -> BOOL {
    let ramp_ptr = lparam.0 as *const [[u16; 256]; 3];
    if ramp_ptr.is_null() {
        return BOOL(1);
    }
    let mut info = MONITORINFOEXW::default();
    info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
    if GetMonitorInfoW(hmon, &mut info.monitorInfo as *mut _).as_bool() {
        let hdc = CreateDCW(
            PCWSTR(info.szDevice.as_ptr()),
            PCWSTR(info.szDevice.as_ptr()),
            PCWSTR::null(),
            None,
        );
        if !hdc.is_invalid() {
            let _ = SetDeviceGammaRamp(hdc.0, ramp_ptr as *const c_void);
            let _ = DeleteDC(hdc);
        }
    }
    BOOL(1)
}

fn apply_gamma_to_all_monitors(enabled: bool, kelvin: u32) -> Result<(), String> {
    let (r, g, b) = if enabled {
        kelvin_to_rgb_multipliers(kelvin)
    } else {
        (1.0, 1.0, 1.0)
    };
    let ramp = build_gamma_ramp(r, g, b);
    unsafe {
        let _ = EnumDisplayMonitors(
            HDC::default(),
            None,
            Some(apply_ramp_monitor_cb),
            LPARAM(&ramp as *const _ as isize),
        );
        // Also apply to primary desktop DC as fallback
        let dc = GetDC(None);
        if !dc.is_invalid() {
            let _ = SetDeviceGammaRamp(dc.0, &ramp as *const _ as *const c_void);
            let _ = ReleaseDC(None, dc);
        }
    }
    Ok(())
}

fn detect_hibernate_enabled() -> bool {
    let mut caps = SYSTEM_POWER_CAPABILITIES::default();
    if unsafe { GetPwrCapabilities(&mut caps).as_bool() } {
        return caps.HiberFilePresent.as_bool();
    }
    false
}

pub fn set_hibernate_enabled(enabled: bool) -> Result<PowerStatusSnapshot, String> {
    let arg = if enabled { "on" } else { "off" };
    let out = Command::new("powercfg.exe")
        .args(["/hibernate", arg])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    let ok = out.as_ref().map(|o| o.status.success()).unwrap_or(false);
    if !ok {
        // Requires elevation on standard user accounts — request clean UAC prompt
        let ps = format!(
            "Start-Process -FilePath 'powercfg.exe' -ArgumentList '/hibernate','{}' -Verb RunAs -WindowStyle Hidden -Wait",
            arg
        );
        let elev = Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", &ps])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| format!("Failed to request UAC for powercfg /hibernate: {e}"))?;
        if !elev.success() {
            return Err("UAC prompt was cancelled or hibernate toggle failed.".to_string());
        }
    }
    Ok(get_power_status())
}

pub fn trigger_hibernate_now() -> Result<(), String> {
    let status = Command::new("shutdown.exe")
        .arg("/h")
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map_err(|e| format!("Failed to run shutdown /h: {e}"))?;
    if !status.success() {
        return Err("Hibernation is disabled or unsupported on this system.".to_string());
    }
    Ok(())
}

pub fn get_power_status() -> PowerStatusSnapshot {
    let (has_battery, percent, is_charging, ac_online, remaining_minutes) = read_basic_battery();
    spawn_wmi_battery_probe_if_stale(has_battery);

    let need_profile = state()
        .lock()
        .ok()
        .map(|s| {
            s.profile_checked_at
                .map(|t| t.elapsed() >= Duration::from_secs(30))
                .unwrap_or(true)
        })
        .unwrap_or(true);
    if need_profile {
        let detected = detect_active_power_profile();
        if let Ok(mut guard) = state().lock() {
            guard.power_profile = detected;
            guard.profile_checked_at = Some(Instant::now());
        }
    }

    let mut guard = state().lock().unwrap_or_else(|p| p.into_inner());
    if guard.caffeine_active {
        if let Some(until) = guard.caffeine_until {
            if Instant::now() >= until {
                guard.caffeine_active = false;
                guard.caffeine_until = None;
            }
        }
    }

    let health_percent = match (guard.wmi.designed_mwh, guard.wmi.full_mwh) {
        (Some(d), Some(f)) if d > 0 => {
            Some(((f as f32 / d as f32) * 100.0).clamp(1.0, 100.0))
        }
        _ => None,
    };

    let (caffeine_mode, caffeine_remaining_secs) = if !guard.caffeine_active {
        ("off".to_string(), None)
    } else if let Some(until) = guard.caffeine_until {
        let rem = until.saturating_duration_since(Instant::now()).as_secs();
        ("timed".to_string(), Some(rem))
    } else {
        ("indefinite".to_string(), None)
    };

    PowerStatusSnapshot {
        has_battery,
        percent,
        is_charging,
        ac_online,
        remaining_minutes,
        designed_capacity_mwh: guard.wmi.designed_mwh,
        full_charged_capacity_mwh: guard.wmi.full_mwh,
        health_percent,
        cycle_count: guard.wmi.cycle_count,
        power_rate_mw: guard.wmi.rate_mw,
        voltage_mv: guard.wmi.voltage_mv,
        power_profile: guard.power_profile.clone(),
        caffeine_active: guard.caffeine_active,
        caffeine_mode,
        caffeine_remaining_secs,
        night_light_enabled: guard.night_light_enabled,
        night_light_kelvin: guard.night_light_kelvin,
        charge_guard_80: guard.charge_guard_80,
        hibernate_enabled: detect_hibernate_enabled(),
    }
}

pub fn set_power_profile(profile: &str) -> Result<PowerStatusSnapshot, String> {
    let (norm, scheme_guid, overlay_guid) = match profile {
        "power_saver" => ("power_saver", GUID_POWER_SAVER, OVERLAY_BETTER_BATTERY),
        "high_performance" => ("high_performance", GUID_HIGH_PERF, OVERLAY_BEST_PERF),
        _ => ("balanced", GUID_BALANCED, OVERLAY_BALANCED),
    };

    // Apply classic Windows power scheme (works on desktop & S3 laptops)
    let _ = Command::new("powercfg.exe")
        .args(["/setactive", scheme_guid])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    // Also apply Windows 11 Modern Standby power mode overlay if supported
    let _ = Command::new("powercfg.exe")
        .args(["/setoverlayscheme", overlay_guid])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    if let Ok(mut guard) = state().lock() {
        guard.power_profile = norm.to_string();
        guard.profile_checked_at = Some(Instant::now());
    }
    Ok(get_power_status())
}

pub fn set_caffeine(enabled: bool, duration_minutes: Option<u32>) -> PowerStatusSnapshot {
    if enabled {
        ensure_caffeine_thread();
    }
    if let Ok(mut guard) = state().lock() {
        guard.caffeine_active = enabled;
        guard.caffeine_until = if enabled {
            duration_minutes
                .filter(|&m| m > 0)
                .map(|m| Instant::now() + Duration::from_secs((m as u64) * 60))
        } else {
            None
        };
    }
    get_power_status()
}

pub fn set_night_light(enabled: bool, kelvin: u32) -> Result<PowerStatusSnapshot, String> {
    let clamped = kelvin.clamp(2700, 6500);
    apply_gamma_to_all_monitors(enabled, clamped)?;
    if let Ok(mut guard) = state().lock() {
        guard.night_light_enabled = enabled;
        guard.night_light_kelvin = clamped;
    }
    Ok(get_power_status())
}

pub fn set_charge_guard(enabled: bool) -> PowerStatusSnapshot {
    if let Ok(mut guard) = state().lock() {
        guard.charge_guard_80 = enabled;
    }
    get_power_status()
}

pub fn cleanup_power_on_exit() {
    POWER_SHUTDOWN.store(true, Ordering::SeqCst);
    let was_night = state()
        .lock()
        .ok()
        .map(|mut g| {
            g.caffeine_active = false;
            g.caffeine_until = None;
            let nl = g.night_light_enabled;
            g.night_light_enabled = false;
            nl
        })
        .unwrap_or(false);
    if was_night {
        let _ = apply_gamma_to_all_monitors(false, 6500);
    }
}
