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
    BringWindowToTop, GetForegroundWindow, GetTopWindow, GetWindow, GetWindowLongW,
    GetWindowRect, GetWindowTextLengthW, GetWindowThreadProcessId, IsIconic, IsWindow,
    IsWindowVisible, IsZoomed, PostMessageW, SetForegroundWindow, SetWindowPos, ShowWindow,
    GW_HWNDNEXT, GWL_EXSTYLE, HWND_NOTOPMOST, HWND_TOP, HWND_TOPMOST, SW_MINIMIZE, SW_RESTORE,
    SW_SHOW, SW_SHOWMAXIMIZED, SW_SHOWNORMAL, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
    SWP_SHOWWINDOW, WM_CLOSE, WS_EX_TOOLWINDOW,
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

        let mut fg_ok = SetForegroundWindow(hwnd).as_bool();
        if !fg_ok && GetForegroundWindow() != hwnd {
            let fg = GetForegroundWindow();
            let fg_tid = GetWindowThreadProcessId(fg, None);
            let our_tid = GetCurrentThreadId();
            let attached = fg_tid != 0
                && fg_tid != our_tid
                && AttachThreadInput(fg_tid, our_tid, true).as_bool();
            let _ = BringWindowToTop(hwnd);
            fg_ok = SetForegroundWindow(hwnd).as_bool();
            if attached {
                let _ = AttachThreadInput(fg_tid, our_tid, false);
            }
        }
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

/// Spring-load a target window to the front during an active OS drag-and-drop operation
/// WITHOUT activating it or cancelling the user's in-progress OLE drag.
pub fn spring_load_window(hwnd_val: isize) -> bool {
    let hwnd = HWND(hwnd_val as *mut _);
    // SAFETY: Validates `HWND`, un-minimizes if iconic, and raises Z-order with `SWP_NOACTIVATE`.
    unsafe {
        if hwnd.0.is_null() || !IsWindow(hwnd).as_bool() {
            return false;
        }
        if IsIconic(hwnd).as_bool() {
            let _ = ShowWindow(hwnd, SW_RESTORE);
        }
        let _ = SetWindowPos(
            hwnd,
            HWND_TOPMOST,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
        );
        let _ = SetWindowPos(
            hwnd,
            HWND_NOTOPMOST,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
        );
        info!(hwnd = hwnd_val, "Spring-loaded window for drag-and-drop");
        true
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
        if side == "next_monitor" {
            let monitors = crate::windows::monitors::get_monitors();
            if monitors.len() < 2 {
                return false;
            }
            let mut rc = windows::Win32::Foundation::RECT::default();
            if GetWindowRect(hwnd, &mut rc).is_err() {
                return false;
            }
            let cx = (rc.left + rc.right) / 2;
            let cy = (rc.top + rc.bottom) / 2;
            let cur_idx = monitors
                .iter()
                .position(|m| cx >= m.x && cx < m.x + m.width && cy >= m.y && cy < m.y + m.height)
                .unwrap_or(0);
            let next = &monitors[(cur_idx + 1) % monitors.len()];
            let was_zoomed = IsZoomed(hwnd).as_bool();
            if IsIconic(hwnd).as_bool() || was_zoomed {
                let _ = ShowWindow(hwnd, SW_RESTORE);
            }
            let cur_w = (rc.right - rc.left).clamp(420, next.work_width.max(420));
            let cur_h = (rc.bottom - rc.top).clamp(320, next.work_height.max(320));
            let nx = next.work_x + ((next.work_width - cur_w) / 2).max(0);
            let ny = next.work_y + ((next.work_height - cur_h) / 2).max(0);
            let ok = SetWindowPos(hwnd, HWND_TOP, nx, ny, cur_w, cur_h, SWP_SHOWWINDOW).is_ok();
            if was_zoomed {
                let _ = ShowWindow(hwnd, SW_SHOWMAXIMIZED);
            }
            let _ = SetForegroundWindow(hwnd);
            return ok;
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
        let gap = 6;
        let wx = work.left + gap;
        let wy = work.top + gap;
        let full_w = (work.right - work.left - gap * 2).max(320);
        let full_h = (work.bottom - work.top - gap * 2).max(240);
        let half_w = (full_w - gap) / 2;
        let half_h = (full_h - gap) / 2;

        let (x, y, w, h) = match side {
            "left" => (wx, wy, half_w, full_h),
            "right" => (wx + half_w + gap, wy, full_w - half_w - gap, full_h),
            "top" => (wx, wy, full_w, half_h),
            "bottom" => (wx, wy + half_h + gap, full_w, full_h - half_h - gap),
            "top_left" => (wx, wy, half_w, half_h),
            "top_right" => (wx + half_w + gap, wy, full_w - half_w - gap, half_h),
            "bottom_left" => (wx, wy + half_h + gap, half_w, full_h - half_h - gap),
            "bottom_right" => (
                wx + half_w + gap,
                wy + half_h + gap,
                full_w - half_w - gap,
                full_h - half_h - gap,
            ),
            "center" => {
                let cw = ((full_w as f32) * 0.72).round() as i32;
                let ch = ((full_h as f32) * 0.84).round() as i32;
                (wx + (full_w - cw) / 2, wy + (full_h - ch) / 2, cw, ch)
            }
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

pub fn tile_last_user_window(mode: &str, exclude_pid: u32) -> bool {
    let target_hwnd: Option<isize> = unsafe {
        let mut cur = GetTopWindow(HWND(std::ptr::null_mut())).ok();
        let mut found = None;
        while let Some(hwnd) = cur {
            if !hwnd.0.is_null() && IsWindowVisible(hwnd).as_bool() && !IsIconic(hwnd).as_bool() {
                let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
                let is_tool = (ex & WS_EX_TOOLWINDOW.0) != 0;
                let title_len = GetWindowTextLengthW(hwnd);
                if !is_tool && title_len > 0 {
                    let mut pid = 0u32;
                    GetWindowThreadProcessId(hwnd, Some(&mut pid));
                    if pid != 0 && pid != exclude_pid {
                        let mut rc = windows::Win32::Foundation::RECT::default();
                        if GetWindowRect(hwnd, &mut rc).is_ok()
                            && (rc.right - rc.left) >= 160
                            && (rc.bottom - rc.top) >= 100
                        {
                            found = Some(hwnd.0 as isize);
                            break;
                        }
                    }
                }
            }
            cur = GetWindow(hwnd, GW_HWNDNEXT).ok();
        }
        found
    };
    match target_hwnd {
        Some(h) => snap_window(h, mode),
        None => false,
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
