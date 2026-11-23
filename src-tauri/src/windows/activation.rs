use serde::Serialize;
use std::process::Command;
use tracing::{info, warn};
use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_LWIN,
};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
use windows::Win32::UI::WindowsAndMessaging::{
    BringWindowToTop, GetForegroundWindow, GetWindowThreadProcessId, IsIconic, IsWindow,
    IsZoomed, PostMessageW, SetForegroundWindow, SetWindowPos, ShowWindow, HWND_TOP,
    HWND_TOPMOST, SW_MINIMIZE, SW_RESTORE, SW_SHOW, SW_SHOWMAXIMIZED, SW_SHOWNORMAL,
    SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW, WM_CLOSE,
};
use windows::core::{HSTRING, PCWSTR};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivationResult {
    pub success: bool,
    pub restored: bool,
    pub foreground_granted: bool,
    pub message: String,
}

pub fn activate_window(hwnd_val: isize) -> ActivationResult {
    let hwnd = HWND(hwnd_val as *mut _);

    // SAFETY: `IsWindow`, `IsIconic`, `ShowWindow`, `SetForegroundWindow` are safe Win32 calls on a validated `HWND`.
    unsafe {
        if hwnd.0.is_null() || !IsWindow(hwnd).as_bool() {
            return ActivationResult {
                success: false,
                restored: false,
                foreground_granted: false,
                message: "Target window no longer exists.".to_string(),
            };
        }

        let mut restored = false;
        if IsIconic(hwnd).as_bool() {
            let _ = ShowWindow(hwnd, SW_RESTORE);
            restored = true;
        }

        let fg_ok = SetForegroundWindow(hwnd).as_bool();
        let current_fg = GetForegroundWindow();
        let foreground_granted = fg_ok || current_fg == hwnd;

        if foreground_granted {
            info!(hwnd = hwnd_val, restored, "Activated window");
            ActivationResult {
                success: true,
                restored,
                foreground_granted: true,
                message: "Window activated.".to_string(),
            }
        } else {
            warn!(
                hwnd = hwnd_val,
                restored,
                "Windows foreground lock prevented SetForegroundWindow"
            );
            ActivationResult {
                success: restored,
                restored,
                foreground_granted: false,
                message: "Windows restricted foreground activation for this window.".to_string(),
            }
        }
    }
}

pub fn minimize_window(hwnd_val: isize) -> bool {
    let hwnd = HWND(hwnd_val as *mut _);
    // SAFETY: `IsWindow` and `ShowWindow` validate and minimize the target `HWND`.
    unsafe {
        if hwnd.0.is_null() || !IsWindow(hwnd).as_bool() {
            return false;
        }
        ShowWindow(hwnd, SW_MINIMIZE).as_bool()
    }
}

pub fn restore_window_if_minimized(hwnd_val: isize) -> bool {
    let hwnd = HWND(hwnd_val as *mut _);
    // SAFETY: `IsWindow`, `IsIconic`, and `ShowWindow(SW_RESTORE)` safely un-minimize a valid window.
    unsafe {
        if hwnd.0.is_null() || !IsWindow(hwnd).as_bool() {
            return false;
        }
        if IsIconic(hwnd).as_bool() {
            let _ = ShowWindow(hwnd, SW_RESTORE);
            return true;
        }
        false
    }
}

pub fn close_window(hwnd_val: isize) -> bool {
    let hwnd = HWND(hwnd_val as *mut _);
    // SAFETY: `PostMessageW(WM_CLOSE)` politely asks the target window to close.
    unsafe {
        if hwnd.0.is_null() || !IsWindow(hwnd).as_bool() {
            return false;
        }
        PostMessageW(hwnd, WM_CLOSE, WPARAM(0), LPARAM(0)).is_ok()
    }
}

pub fn snap_window(hwnd_val: isize, side: &str) -> bool {
    let hwnd = HWND(hwnd_val as *mut _);
    unsafe {
        if hwnd.0.is_null() || !IsWindow(hwnd).as_bool() {
            return false;
        }
        if side == "maximize" {
            if IsIconic(hwnd).as_bool() {
                let _ = ShowWindow(hwnd, SW_RESTORE);
            }
            let _ = ShowWindow(hwnd, SW_SHOWMAXIMIZED);
            let _ = SetForegroundWindow(hwnd);
            return true;
        }
        let hmon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
        let mut mi = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if !GetMonitorInfoW(hmon, &mut mi).as_bool() {
            return false;
        }
        let work = mi.rcWork;
        let full_w = (work.right - work.left).max(320);
        let full_h = (work.bottom - work.top).max(240);
        let half_w = full_w / 2;
        let (x, y, w, h) = match side {
            "left" => (work.left, work.top, half_w, full_h),
            "right" => (work.left + half_w, work.top, full_w - half_w, full_h),
            _ => return false,
        };
        if IsIconic(hwnd).as_bool() || IsZoomed(hwnd).as_bool() {
            let _ = ShowWindow(hwnd, SW_RESTORE);
        }
        let ok = SetWindowPos(hwnd, HWND_TOP, x, y, w, h, SWP_SHOWWINDOW).is_ok();
        let _ = SetForegroundWindow(hwnd);
        ok
    }
}

pub fn open_document(path: &str) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Yol boş".to_string());
    }
    let file = HSTRING::from(trimmed);
    let operation = HSTRING::from("open");
    let code = unsafe {
        ShellExecuteW(
            HWND(std::ptr::null_mut()),
            &operation,
            &file,
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    if (code.0 as isize) <= 32 {
        Err(format!("Açılamadı: {trimmed}"))
    } else {
        Ok(())
    }
}

/// Bring one of our own windows in front of whichever app currently has the foreground.
pub fn focus_owned_window(hwnd_val: isize) {
    let hwnd = HWND(hwnd_val as *mut _);
    unsafe {
        if hwnd.0.is_null() || !IsWindow(hwnd).as_bool() {
            return;
        }
        let foreground = GetForegroundWindow();
        let foreground_thread = GetWindowThreadProcessId(foreground, None);
        let our_thread = GetCurrentThreadId();
        let attached = foreground_thread != 0
            && foreground_thread != our_thread
            && AttachThreadInput(foreground_thread, our_thread, true).as_bool();
        let _ = ShowWindow(hwnd, SW_SHOW);
        let _ = SetWindowPos(
            hwnd,
            HWND_TOPMOST,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW,
        );
        let _ = BringWindowToTop(hwnd);
        let _ = SetForegroundWindow(hwnd);
        if attached {
            let _ = AttachThreadInput(foreground_thread, our_thread, false);
        }
    }
}

pub fn launch_app(exe_path: &str) -> Result<(), String> {
    if exe_path.trim().is_empty() {
        return Err("Executable path is empty.".to_string());
    }
    Command::new(exe_path)
        .spawn()
        .map_err(|e| format!("Failed to launch {exe_path}: {e}"))?;
    info!(exe_path, "Launched application from dock");
    Ok(())
}

pub fn open_shell_view(target: &str) -> Result<(), String> {
    let key = match target {
        "notifications" => 0x4Eu16,
        "quick-settings" => 0x41u16,
        _ => return Err("Bilinmeyen panel".to_string()),
    };
    send_win_chord(VIRTUAL_KEY(key))?;
    info!(target, "Opened Windows shell view");
    Ok(())
}

fn send_win_chord(key: VIRTUAL_KEY) -> Result<(), String> {
    let press = |vk: VIRTUAL_KEY, up: bool| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: vk,
                wScan: 0,
                dwFlags: if up { KEYEVENTF_KEYUP } else { Default::default() },
                time: 0,
                dwExtraInfo: 0,
            },
        },
    };
    let inputs = [
        press(VK_LWIN, false),
        press(key, false),
        press(key, true),
        press(VK_LWIN, true),
    ];
    let sent = unsafe { SendInput(&inputs, std::mem::size_of::<INPUT>() as i32) };
    if sent != inputs.len() as u32 {
        return Err("Windows paneli açılamadı".to_string());
    }
    Ok(())
}

pub fn open_start_menu() -> Result<(), String> {
    let inputs = [
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: VK_LWIN,
                    wScan: 0,
                    dwFlags: Default::default(),
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        },
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: VK_LWIN,
                    wScan: 0,
                    dwFlags: KEYEVENTF_KEYUP,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        },
    ];

    // SAFETY: `inputs` is a valid stack-allocated array of 2 `INPUT` structs.
    let sent = unsafe { SendInput(&inputs, std::mem::size_of::<INPUT>() as i32) };
    if sent != inputs.len() as u32 {
        return Err("Failed to trigger Windows Start Menu via SendInput.".to_string());
    }
    info!("Triggered Windows Start Menu");
    Ok(())
}

pub fn open_task_manager() -> Result<(), String> {
    let file = HSTRING::from("taskmgr.exe");
    let operation = HSTRING::from("open");
    // SAFETY: Standard Win32 shell launch for built-in Windows Task Manager (`taskmgr.exe`).
    let code = unsafe {
        ShellExecuteW(
            HWND(std::ptr::null_mut()),
            &operation,
            &file,
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    if (code.0 as isize) <= 32 {
        Err("Failed to launch Windows Task Manager (taskmgr.exe).".to_string())
    } else {
        info!("Launched Windows Task Manager");
        Ok(())
    }
}

pub fn open_resource_monitor() -> Result<(), String> {
    let file = HSTRING::from("resmon.exe");
    let operation = HSTRING::from("open");
    // SAFETY: Standard Win32 shell launch for built-in Windows Resource Monitor (`resmon.exe`).
    let code = unsafe {
        ShellExecuteW(
            HWND(std::ptr::null_mut()),
            &operation,
            &file,
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    if (code.0 as isize) <= 32 {
        Err("Failed to launch Resource Monitor (resmon.exe).".to_string())
    } else {
        info!("Launched Resource Monitor");
        Ok(())
    }
}
