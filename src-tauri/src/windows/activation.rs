use serde::Serialize;
use std::process::Command;
use tracing::{info, warn};
use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_LWIN,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetForegroundWindow, IsIconic, IsWindow, PostMessageW, SetForegroundWindow, ShowWindow,
    SW_MINIMIZE, SW_RESTORE, WM_CLOSE,
};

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
