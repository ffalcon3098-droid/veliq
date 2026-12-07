use serde::Serialize;
use std::collections::BTreeMap;
use std::os::windows::process::CommandExt;
use std::process::Command;
use windows::core::PCWSTR;
use windows::Win32::Graphics::Gdi::{
    ChangeDisplaySettingsExW, EnumDisplayDevicesW, EnumDisplaySettingsW, CDS_TEST,
    CDS_UPDATEREGISTRY, DEVMODEW, DISP_CHANGE_SUCCESSFUL, DISPLAY_DEVICEW,
    DISPLAY_DEVICE_ATTACHED_TO_DESKTOP, DISPLAY_DEVICE_PRIMARY_DEVICE, DMDO_180, DMDO_270,
    DMDO_90, DMDO_DEFAULT, DM_DISPLAYFREQUENCY, DM_DISPLAYORIENTATION, DM_PELSHEIGHT,
    DM_PELSWIDTH, ENUM_CURRENT_SETTINGS,
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayModeOption {
    pub width: u32,
    pub height: u32,
    pub refresh_rates: Vec<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayMonitorInfo {
    pub device_name: String,
    pub friendly_name: String,
    pub adapter_name: String,
    pub is_primary: bool,
    pub width: u32,
    pub height: u32,
    pub refresh_hz: u32,
    pub orientation_deg: u32,
    pub pos_x: i32,
    pub pos_y: i32,
    pub modes: Vec<DisplayModeOption>,
}

fn wide_to_string(buf: &[u16]) -> String {
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..len]).trim().to_string()
}

fn orientation_from_dm(val: u32) -> u32 {
    if val == DMDO_90.0 {
        90
    } else if val == DMDO_180.0 {
        180
    } else if val == DMDO_270.0 {
        270
    } else {
        0
    }
}

fn dm_from_orientation(deg: u32) -> u32 {
    match deg {
        90 => DMDO_90.0,
        180 => DMDO_180.0,
        270 => DMDO_270.0,
        _ => DMDO_DEFAULT.0,
    }
}

pub fn list_display_monitors() -> Vec<DisplayMonitorInfo> {
    let mut results = Vec::new();
    let mut dev_idx = 0u32;

    loop {
        let mut adapter = DISPLAY_DEVICEW {
            cb: std::mem::size_of::<DISPLAY_DEVICEW>() as u32,
            ..Default::default()
        };
        let ok = unsafe { EnumDisplayDevicesW(PCWSTR::null(), dev_idx, &mut adapter, 0).as_bool() };
        if !ok {
            break;
        }
        dev_idx += 1;

        if (adapter.StateFlags & DISPLAY_DEVICE_ATTACHED_TO_DESKTOP) == 0 {
            continue;
        }

        let device_name = wide_to_string(&adapter.DeviceName);
        if device_name.is_empty() {
            continue;
        }
        let adapter_name = wide_to_string(&adapter.DeviceString);
        let is_primary = (adapter.StateFlags & DISPLAY_DEVICE_PRIMARY_DEVICE) != 0;

        // Probe friendly monitor label (EDID name when available)
        let mut mon_dev = DISPLAY_DEVICEW {
            cb: std::mem::size_of::<DISPLAY_DEVICEW>() as u32,
            ..Default::default()
        };
        let friendly_name = if unsafe {
            EnumDisplayDevicesW(PCWSTR(adapter.DeviceName.as_ptr()), 0, &mut mon_dev, 0).as_bool()
        } {
            let s = wide_to_string(&mon_dev.DeviceString);
            if s.is_empty() || s.eq_ignore_ascii_case("Generic PnP Monitor") {
                format!("Display {}", results.len() + 1)
            } else {
                s
            }
        } else {
            format!("Display {}", results.len() + 1)
        };

        let mut cur_dm = DEVMODEW {
            dmSize: std::mem::size_of::<DEVMODEW>() as u16,
            ..Default::default()
        };
        if !unsafe {
            EnumDisplaySettingsW(
                PCWSTR(adapter.DeviceName.as_ptr()),
                ENUM_CURRENT_SETTINGS,
                &mut cur_dm,
            )
            .as_bool()
        } {
            continue;
        }

        let cur_w = cur_dm.dmPelsWidth;
        let cur_h = cur_dm.dmPelsHeight;
        let cur_hz = cur_dm.dmDisplayFrequency;
        let (pos_x, pos_y, cur_orient) = unsafe {
            let s = cur_dm.Anonymous1.Anonymous2;
            (
                s.dmPosition.x,
                s.dmPosition.y,
                orientation_from_dm(s.dmDisplayOrientation.0),
            )
        };

        // Enumerate supported resolution + refresh rate combinations
        let mut by_res: BTreeMap<(u32, u32), Vec<u32>> = BTreeMap::new();
        let mut mode_idx = 0u32;
        loop {
            let mut dm = DEVMODEW {
                dmSize: std::mem::size_of::<DEVMODEW>() as u16,
                ..Default::default()
            };
            let got = unsafe {
                EnumDisplaySettingsW(
                    PCWSTR(adapter.DeviceName.as_ptr()),
                    windows::Win32::Graphics::Gdi::ENUM_DISPLAY_SETTINGS_MODE(mode_idx),
                    &mut dm,
                )
                .as_bool()
            };
            if !got {
                break;
            }
            mode_idx += 1;
            if dm.dmBitsPerPel < 32 || dm.dmPelsWidth < 800 || dm.dmPelsHeight < 600 {
                continue;
            }
            let entry = by_res.entry((dm.dmPelsWidth, dm.dmPelsHeight)).or_default();
            if dm.dmDisplayFrequency > 0 && !entry.contains(&dm.dmDisplayFrequency) {
                entry.push(dm.dmDisplayFrequency);
            }
        }

        // Guarantee current mode is always present
        let cur_entry = by_res.entry((cur_w, cur_h)).or_default();
        if cur_hz > 0 && !cur_entry.contains(&cur_hz) {
            cur_entry.push(cur_hz);
        }

        let mut modes: Vec<DisplayModeOption> = by_res
            .into_iter()
            .map(|((w, h), mut rates)| {
                rates.sort_unstable_by(|a, b| b.cmp(a));
                DisplayModeOption {
                    width: w,
                    height: h,
                    refresh_rates: rates,
                }
            })
            .collect();

        // Sort highest resolution first
        modes.sort_by(|a, b| {
            let area_a = (a.width as u64) * (a.height as u64);
            let area_b = (b.width as u64) * (b.height as u64);
            area_b.cmp(&area_a).then_with(|| b.width.cmp(&a.width))
        });

        results.push(DisplayMonitorInfo {
            device_name,
            friendly_name,
            adapter_name,
            is_primary,
            width: cur_w,
            height: cur_h,
            refresh_hz: cur_hz,
            orientation_deg: cur_orient,
            pos_x,
            pos_y,
            modes,
        });
    }

    // Primary monitor first
    results.sort_by(|a, b| b.is_primary.cmp(&a.is_primary));
    results
}

pub fn apply_display_mode(
    device_name: &str,
    width: u32,
    height: u32,
    refresh_hz: u32,
    orientation_deg: u32,
) -> Result<DisplayMonitorInfo, String> {
    let trimmed = device_name.trim();
    if !trimmed.starts_with(r"\\.\DISPLAY") {
        return Err("Invalid display device identifier.".to_string());
    }
    if width < 800 || height < 600 || refresh_hz < 24 || refresh_hz > 600 {
        return Err("Unsupported display mode parameters.".to_string());
    }
    if !matches!(orientation_deg, 0 | 90 | 180 | 270) {
        return Err("Orientation must be 0, 90, 180, or 270.".to_string());
    }

    let wide_dev: Vec<u16> = trimmed.encode_utf16().chain(std::iter::once(0)).collect();
    let mut dm = DEVMODEW {
        dmSize: std::mem::size_of::<DEVMODEW>() as u16,
        ..Default::default()
    };

    if !unsafe {
        EnumDisplaySettingsW(PCWSTR(wide_dev.as_ptr()), ENUM_CURRENT_SETTINGS, &mut dm).as_bool()
    } {
        return Err(format!("Could not query current settings for {trimmed}."));
    }

    let cur_orient = unsafe { orientation_from_dm(dm.Anonymous1.Anonymous2.dmDisplayOrientation.0) };
    let cur_portrait = cur_orient == 90 || cur_orient == 270;
    let new_portrait = orientation_deg == 90 || orientation_deg == 270;

    let (target_w, target_h) = if cur_portrait != new_portrait {
        // Flip dimensions cleanly when toggling landscape <-> portrait
        if new_portrait && width > height {
            (height, width)
        } else if !new_portrait && height > width {
            (height, width)
        } else {
            (width, height)
        }
    } else {
        (width, height)
    };

    dm.dmPelsWidth = target_w;
    dm.dmPelsHeight = target_h;
    dm.dmDisplayFrequency = refresh_hz;
    dm.Anonymous1.Anonymous2.dmDisplayOrientation =
        windows::Win32::Graphics::Gdi::DEVMODE_DISPLAY_ORIENTATION(dm_from_orientation(
            orientation_deg,
        ));
    dm.dmFields = DM_PELSWIDTH | DM_PELSHEIGHT | DM_DISPLAYFREQUENCY | DM_DISPLAYORIENTATION;

    // Validate mode safely before applying so we never black-screen the monitor
    let test_res = unsafe {
        ChangeDisplaySettingsExW(
            PCWSTR(wide_dev.as_ptr()),
            Some(&dm),
            None,
            CDS_TEST,
            None,
        )
    };
    if test_res != DISP_CHANGE_SUCCESSFUL {
        return Err(format!(
            "Monitor rejected {}×{} @ {}Hz ({}°).",
            target_w, target_h, refresh_hz, orientation_deg
        ));
    }

    let apply_res = unsafe {
        ChangeDisplaySettingsExW(
            PCWSTR(wide_dev.as_ptr()),
            Some(&dm),
            None,
            CDS_UPDATEREGISTRY,
            None,
        )
    };
    if apply_res != DISP_CHANGE_SUCCESSFUL {
        return Err(format!(
            "Failed to apply {}×{} @ {}Hz (Win32 code {}).",
            target_w, target_h, refresh_hz, apply_res.0
        ));
    }

    list_display_monitors()
        .into_iter()
        .find(|m| m.device_name.eq_ignore_ascii_case(trimmed))
        .ok_or_else(|| "Applied mode, but failed to re-read monitor state.".to_string())
}

pub fn set_display_topology(mode: &str) -> Result<(), String> {
    let flag = match mode {
        "internal" => "/internal",
        "clone" => "/clone",
        "extend" => "/extend",
        "external" => "/external",
        _ => return Err(format!("Unknown display topology mode: {mode}")),
    };
    let status = Command::new("DisplaySwitch.exe")
        .arg(flag)
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("Failed to run DisplaySwitch.exe: {e}"))?;
    let _ = status;
    Ok(())
}
