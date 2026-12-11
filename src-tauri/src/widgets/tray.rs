use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::{BOOL, CloseHandle, HWND, LPARAM};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::Registry::{
    RegCloseKey, RegEnumKeyExW, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER,
    KEY_READ, REG_DWORD, REG_SZ, REG_VALUE_TYPE,
};
use windows::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_FORMAT, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_LWIN,
    VK_SPACE,
};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetWindowThreadProcessId, IsIconic, IsWindow, IsWindowVisible,
    SetForegroundWindow, ShowWindow, SW_RESTORE, SW_SHOW, SW_SHOWNORMAL,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayAppEntry {
    pub id: String,
    pub name: String,
    pub tooltip: String,
    pub exe_name: String,
    pub exe_path: String,
    pub pid: u32,
    pub hwnd: Option<u64>,
    pub icon_data_url: Option<String>,
    pub is_promoted: bool,
    pub killable: bool,
}

struct RunningProcInfo {
    pid: u32,
    exe_name: String,
    full_path: String,
}

fn is_ignored_tray_exe(exe_lower: &str) -> bool {
    matches!(
        exe_lower,
        "veliq.exe"
            | "explorer.exe"
            | "shellhost.exe"
            | "shellexperiencehost.exe"
            | "startmenuexperiencehost.exe"
            | "textinputhost.exe"
            | "searchhost.exe"
            | "runtimebroker.exe"
            | "applicationframehost.exe"
            | "sihost.exe"
            | "ctfmon.exe"
            | "systemsettings.exe"
            | "svchost.exe"
    )
}

fn is_protected_tray_exe(exe_lower: &str) -> bool {
    matches!(
        exe_lower,
        "securityhealthsystray.exe"
            | "msmpeng.exe"
            | "veliq.exe"
            | "explorer.exe"
            | "dwm.exe"
            | "audiodg.exe"
            | "svchost.exe"
    )
}

fn to_wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

fn query_reg_string(hkey: HKEY, name: &str) -> Option<String> {
    let wname = to_wide(name);
    let mut reg_type = REG_VALUE_TYPE(0);
    let mut size: u32 = 0;
    let status = unsafe {
        RegQueryValueExW(
            hkey,
            PCWSTR(wname.as_ptr()),
            None,
            Some(&mut reg_type),
            None,
            Some(&mut size),
        )
    };
    if status.is_err() || size < 2 || reg_type != REG_SZ {
        return None;
    }
    let mut buf = vec![0u8; size as usize];
    let status2 = unsafe {
        RegQueryValueExW(
            hkey,
            PCWSTR(wname.as_ptr()),
            None,
            Some(&mut reg_type),
            Some(buf.as_mut_ptr()),
            Some(&mut size),
        )
    };
    if status2.is_err() {
        return None;
    }
    let u16s: Vec<u16> = buf
        .chunks_exact(2)
        .map(|c| u16::from_le_bytes([c[0], c[1]]))
        .collect();
    let len = u16s.iter().position(|&c| c == 0).unwrap_or(u16s.len());
    let text = String::from_utf16_lossy(&u16s[..len]).trim().to_string();
    if text.is_empty() {
        None
    } else {
        Some(text)
    }
}

fn query_reg_dword(hkey: HKEY, name: &str) -> Option<u32> {
    let wname = to_wide(name);
    let mut reg_type = REG_VALUE_TYPE(0);
    let mut val: u32 = 0;
    let mut size: u32 = std::mem::size_of::<u32>() as u32;
    let status = unsafe {
        RegQueryValueExW(
            hkey,
            PCWSTR(wname.as_ptr()),
            None,
            Some(&mut reg_type),
            Some((&mut val as *mut u32) as *mut u8),
            Some(&mut size),
        )
    };
    if status.is_ok() && reg_type == REG_DWORD {
        Some(val)
    } else {
        None
    }
}

/// Resolves Windows known-folder GUID prefixes that NotifyIconSettings stores in ExecutablePath.
fn normalize_registry_exe_path(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    // Common KnownFolder GUIDs used by Windows 11 NotifyIconSettings
    let known = [
        ("{6D809377-6AF0-444B-8957-A3773F02200E}", std::env::var("ProgramFiles").unwrap_or_else(|_| r"C:\Program Files".to_string())),
        ("{7C5A40EF-A0FB-4BFC-874A-C0F2E0B9FA8E}", std::env::var("ProgramFiles(x86)").unwrap_or_else(|_| r"C:\Program Files (x86)".to_string())),
        ("{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}", r"C:\Windows\System32".to_string()),
        ("{F38BF404-1D43-42F2-9305-67DE0B28FC23}", r"C:\Windows".to_string()),
    ];
    for (guid, prefix) in known {
        if trimmed.len() >= guid.len() && trimmed[..guid.len()].eq_ignore_ascii_case(guid) {
            return format!("{}{}", prefix, &trimmed[guid.len()..]);
        }
    }
    trimmed.to_string()
}

fn snapshot_running_processes() -> (HashMap<String, RunningProcInfo>, HashMap<String, RunningProcInfo>) {
    let mut by_path: HashMap<String, RunningProcInfo> = HashMap::new();
    let mut by_name: HashMap<String, RunningProcInfo> = HashMap::new();

    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return (by_path, by_name);
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        if Process32FirstW(snap, &mut entry).is_ok() {
            loop {
                let pid = entry.th32ProcessID;
                if pid > 4 {
                    let len = entry
                        .szExeFile
                        .iter()
                        .position(|&c| c == 0)
                        .unwrap_or(entry.szExeFile.len());
                    let exe_name = String::from_utf16_lossy(&entry.szExeFile[..len]);
                    let exe_lower = exe_name.to_ascii_lowercase();
                    if !exe_lower.is_empty() && !is_ignored_tray_exe(&exe_lower) {
                        let mut full_path = String::new();
                        if let Ok(hproc) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
                            let mut pbuf = vec![0u16; 1024];
                            let mut plen = pbuf.len() as u32;
                            if QueryFullProcessImageNameW(
                                hproc,
                                PROCESS_NAME_FORMAT(0),
                                PWSTR(pbuf.as_mut_ptr()),
                                &mut plen,
                            )
                            .is_ok()
                                && plen > 0
                            {
                                full_path = String::from_utf16_lossy(&pbuf[..plen as usize]);
                            }
                            let _ = CloseHandle(hproc);
                        }
                        if !full_path.is_empty() {
                            by_path.entry(full_path.to_ascii_lowercase()).or_insert(RunningProcInfo {
                                pid,
                                exe_name: exe_name.clone(),
                                full_path: full_path.clone(),
                            });
                        }
                        by_name.entry(exe_lower).or_insert(RunningProcInfo {
                            pid,
                            exe_name,
                            full_path,
                        });
                    }
                }
                if Process32NextW(snap, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
    }

    (by_path, by_name)
}

unsafe extern "system" fn collect_pid_hwnds_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let map = &mut *(lparam.0 as *mut HashMap<u32, u64>);
    if IsWindowVisible(hwnd).as_bool() {
        let mut pid = 0u32;
        let _ = GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid > 4 {
            map.entry(pid).or_insert(hwnd.0 as usize as u64);
        }
    }
    BOOL(1)
}

fn snapshot_visible_pid_windows() -> HashMap<u32, u64> {
    let mut map: HashMap<u32, u64> = HashMap::new();
    unsafe {
        let _ = EnumWindows(
            Some(collect_pid_hwnds_cb),
            LPARAM(&mut map as *mut _ as isize),
        );
    }
    map
}

fn clean_app_title(tooltip: &str, exe_name: &str) -> String {
    let first_line = tooltip
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("");
    if !first_line.is_empty() && first_line.chars().count() <= 40 {
        return first_line.to_string();
    }
    let stem = exe_name
        .strip_suffix(".exe")
        .or_else(|| exe_name.strip_suffix(".EXE"))
        .unwrap_or(exe_name);
    let mut chars = stem.chars();
    match chars.next() {
        Some(c) => format!("{}{}", c.to_uppercase(), chars.as_str()),
        None => exe_name.to_string(),
    }
}

/// Reads Windows 11 `HKCU\Control Panel\NotifyIconSettings` and matches against live running
/// processes so VELIQ shows every active System Tray background app with real icons.
pub fn list_system_tray_apps() -> Vec<TrayAppEntry> {
    let (by_path, by_name) = snapshot_running_processes();
    let pid_hwnds = snapshot_visible_pid_windows();

    let mut found: HashMap<String, TrayAppEntry> = HashMap::new();

    let subkey = to_wide(r"Control Panel\NotifyIconSettings");
    let mut root_key = HKEY::default();
    if unsafe {
        RegOpenKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(subkey.as_ptr()),
            0,
            KEY_READ,
            &mut root_key,
        )
    }
    .is_ok()
    {
        let mut idx = 0u32;
        loop {
            let mut name_buf = [0u16; 256];
            let mut name_len = name_buf.len() as u32;
            let res = unsafe {
                RegEnumKeyExW(
                    root_key,
                    idx,
                    PWSTR(name_buf.as_mut_ptr()),
                    &mut name_len,
                    None,
                    PWSTR::null(),
                    None,
                    None,
                )
            };
            if res.is_err() {
                break;
            }
            idx += 1;

            let child_name = String::from_utf16_lossy(&name_buf[..name_len as usize]);
            let child_w = to_wide(&child_name);
            let mut child_key = HKEY::default();
            if unsafe {
                RegOpenKeyExW(root_key, PCWSTR(child_w.as_ptr()), 0, KEY_READ, &mut child_key)
            }
            .is_err()
            {
                continue;
            }

            let raw_exe = query_reg_string(child_key, "ExecutablePath").unwrap_or_default();
            let tooltip = query_reg_string(child_key, "InitialTooltip").unwrap_or_default();
            let is_promoted = query_reg_dword(child_key, "IsPromoted").unwrap_or(0) != 0;
            unsafe {
                let _ = RegCloseKey(child_key);
            }

            if raw_exe.is_empty() {
                continue;
            }
            let norm_path = normalize_registry_exe_path(&raw_exe);
            let norm_lower = norm_path.to_ascii_lowercase();
            let exe_file = Path::new(&norm_path)
                .file_name()
                .and_then(|f| f.to_str())
                .unwrap_or("")
                .to_string();
            let exe_lower = exe_file.to_ascii_lowercase();
            if exe_lower.is_empty() || is_ignored_tray_exe(&exe_lower) {
                continue;
            }

            let matched = by_path
                .get(&norm_lower)
                .or_else(|| by_name.get(&exe_lower));

            if let Some(proc_info) = matched {
                let resolved_path = if !proc_info.full_path.is_empty() {
                    proc_info.full_path.clone()
                } else {
                    norm_path.clone()
                };
                let dedup_key = proc_info.exe_name.to_ascii_lowercase();
                let entry_name = clean_app_title(&tooltip, &proc_info.exe_name);
                let hwnd = pid_hwnds.get(&proc_info.pid).copied();

                let replace = match found.get(&dedup_key) {
                    None => true,
                    Some(prev) => (is_promoted && !prev.is_promoted) || (!tooltip.is_empty() && prev.tooltip.is_empty()),
                };
                if replace {
                    let icon_data_url =
                        crate::windows::enumeration::extract_icon_for_exe(&resolved_path);
                    found.insert(
                        dedup_key.clone(),
                        TrayAppEntry {
                            id: child_name,
                            name: entry_name,
                            tooltip: if tooltip.is_empty() {
                                proc_info.exe_name.clone()
                            } else {
                                tooltip
                            },
                            exe_name: proc_info.exe_name.clone(),
                            exe_path: resolved_path,
                            pid: proc_info.pid,
                            hwnd,
                            icon_data_url,
                            is_promoted,
                            killable: !is_protected_tray_exe(&dedup_key),
                        },
                    );
                }
            }
        }
        unsafe {
            let _ = RegCloseKey(root_key);
        }
    }

    let mut list: Vec<TrayAppEntry> = found.into_values().collect();
    list.sort_by(|a, b| {
        b.is_promoted
            .cmp(&a.is_promoted)
            .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
    });
    list
}

/// Focuses or restores a tray application's window, or re-invokes its executable
/// (which brings single-instance tray apps like Discord/Steam/Spotify/Tailscale to front).
pub fn activate_tray_app(exe_path: &str, hwnd_opt: Option<u64>) -> Result<(), String> {
    if let Some(raw) = hwnd_opt {
        let hwnd = HWND(raw as usize as *mut _);
        unsafe {
            if IsWindow(hwnd).as_bool() {
                if IsIconic(hwnd).as_bool() {
                    let _ = ShowWindow(hwnd, SW_RESTORE);
                } else {
                    let _ = ShowWindow(hwnd, SW_SHOW);
                }
                let _ = SetForegroundWindow(hwnd);
                return Ok(());
            }
        }
    }
    let trimmed = exe_path.trim();
    if trimmed.is_empty() || !Path::new(trimmed).exists() {
        return Err("Tray app executable path is unavailable.".to_string());
    }
    let op = to_wide("open");
    let file = to_wide(trimmed);
    let res = unsafe {
        ShellExecuteW(
            HWND(std::ptr::null_mut()),
            PCWSTR(op.as_ptr()),
            PCWSTR(file.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    if (res.0 as usize) <= 32 {
        return Err(format!("Failed to open tray application ({trimmed})."));
    }
    Ok(())
}

/// Sends native Windows `Win + B` followed by `Space` to summon the real Windows 11
/// System Tray Overflow flyout (for native right-click context menus like USB eject, VPN, Steam, etc.).
pub fn open_windows_tray_overflow() {
    std::thread::spawn(|| {
        let make_key = |vk: VIRTUAL_KEY, up: bool| INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    wScan: 0,
                    dwFlags: if up {
                        KEYEVENTF_KEYUP
                    } else {
                        Default::default()
                    },
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        };
        let vk_b = VIRTUAL_KEY(0x42);
        let win_b = [
            make_key(VK_LWIN, false),
            make_key(vk_b, false),
            make_key(vk_b, true),
            make_key(VK_LWIN, true),
        ];
        unsafe {
            let _ = SendInput(&win_b, std::mem::size_of::<INPUT>() as i32);
        }
        std::thread::sleep(std::time::Duration::from_millis(140));
        let space = [make_key(VK_SPACE, false), make_key(VK_SPACE, true)];
        unsafe {
            let _ = SendInput(&space, std::mem::size_of::<INPUT>() as i32);
        }
    });
}
