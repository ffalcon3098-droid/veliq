//! Sanctioned Win32 Low-Level Keyboard Hook (`WH_KEYBOARD_LL`) for VELIQ OS Shell Mode:
//! - Solo tap of `Win` key -> opens VELIQ OS Start Menu (`os-launcher`) instead of stock Windows Start.
//! - `Win + E` -> opens standalone VELIQ Files window instead of stock Windows Explorer.
//! - All other Windows shortcuts (`Win+L`, `Win+R`, `Win+V`, `Win+Tab`, `Win+Shift+S`, `Win+Arrows`) pass through untouched.

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::OnceLock;
use tauri::{AppHandle, Manager};

static INTERCEPT_WIN_KEY: AtomicBool = AtomicBool::new(false);
static INTERCEPT_WIN_E: AtomicBool = AtomicBool::new(false);
static HOOK_STARTING: AtomicBool = AtomicBool::new(false);
static HOOK_THREAD_ID: AtomicU32 = AtomicU32::new(0);
static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();

static LWIN_DOWN: AtomicBool = AtomicBool::new(false);
static RWIN_DOWN: AtomicBool = AtomicBool::new(false);
static OTHER_KEY_DURING_WIN: AtomicBool = AtomicBool::new(false);

pub fn set_shell_intercept_flags(intercept_win: bool, intercept_win_e: bool) {
    INTERCEPT_WIN_KEY.store(intercept_win, Ordering::SeqCst);
    INTERCEPT_WIN_E.store(intercept_win_e, Ordering::SeqCst);
}

#[cfg(windows)]
pub fn start_shell_keyboard_hook(app: AppHandle) {
    let _ = APP_HANDLE.set(app);
    if HOOK_THREAD_ID.load(Ordering::SeqCst) != 0 {
        return;
    }
    if HOOK_STARTING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return;
    }

    let spawn_res = std::thread::Builder::new()
        .name("veliq-shell-hook".into())
        .spawn(|| {
            use windows::Win32::Foundation::HWND;
            use windows::Win32::System::Threading::GetCurrentThreadId;
            use windows::Win32::UI::WindowsAndMessaging::{
                GetMessageW, SetWindowsHookExW, UnhookWindowsHookEx, MSG, WH_KEYBOARD_LL,
            };

            let tid = unsafe { GetCurrentThreadId() };
            HOOK_THREAD_ID.store(tid, Ordering::SeqCst);

            let hook = unsafe { SetWindowsHookExW(WH_KEYBOARD_LL, Some(ll_keyboard_proc), None, 0) };
            let Ok(hhook) = hook else {
                HOOK_THREAD_ID.store(0, Ordering::SeqCst);
                HOOK_STARTING.store(false, Ordering::SeqCst);
                return;
            };

            let mut msg = MSG::default();
            // GetMessageW returns >0 for messages, 0 on WM_QUIT, and -1 on error (never loop on -1).
            while unsafe { GetMessageW(&mut msg, HWND::default(), 0, 0).0 > 0 } {}

            unsafe {
                let _ = UnhookWindowsHookEx(hhook);
            }
            HOOK_THREAD_ID.store(0, Ordering::SeqCst);
            HOOK_STARTING.store(false, Ordering::SeqCst);
        });
    if spawn_res.is_err() {
        HOOK_STARTING.store(false, Ordering::SeqCst);
    }
}

#[cfg(not(windows))]
pub fn start_shell_keyboard_hook(_app: AppHandle) {}

#[cfg(windows)]
pub fn stop_shell_keyboard_hook() {
    let tid = HOOK_THREAD_ID.load(Ordering::SeqCst);
    if tid != 0 {
        use windows::Win32::Foundation::{LPARAM, WPARAM};
        use windows::Win32::UI::WindowsAndMessaging::{PostThreadMessageW, WM_QUIT};
        unsafe {
            let _ = PostThreadMessageW(tid, WM_QUIT, WPARAM(0), LPARAM(0));
        }
    }
}

#[cfg(not(windows))]
pub fn stop_shell_keyboard_hook() {}

/// Sends a harmless unassigned virtual key (0xFF) so Windows cleanly cancels its internal
/// Start-Menu-on-Win-UP trigger without ever leaving the Win modifier key stuck.
#[cfg(windows)]
fn mask_win_key_start_trigger() {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VIRTUAL_KEY,
    };
    let inputs = [
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: VIRTUAL_KEY(0xFF),
                    wScan: 0,
                    dwFlags: Default::default(),
                    time: 0,
                    dwExtraInfo: 0x5645_4C51,
                },
            },
        },
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: VIRTUAL_KEY(0xFF),
                    wScan: 0,
                    dwFlags: KEYEVENTF_KEYUP,
                    time: 0,
                    dwExtraInfo: 0x5645_4C51,
                },
            },
        },
    ];
    unsafe {
        let _ = SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
}

#[cfg(windows)]
fn dispatch_open_launcher() {
    if let Some(app) = APP_HANDLE.get() {
        let app_clone = app.clone();
        std::thread::spawn(move || {
            let app_inner = app_clone.clone();
            let _ = app_clone.run_on_main_thread(move || {
                if let Some(state) =
                    app_inner.try_state::<std::sync::Arc<crate::commands::AppState>>()
                {
                    crate::commands::toggle_os_launcher_from_hook(&app_inner, &state);
                }
            });
        });
    }
}

#[cfg(windows)]
fn dispatch_open_veliq_files() {
    if let Some(app) = APP_HANDLE.get() {
        let app_clone = app.clone();
        std::thread::spawn(move || {
            let app_inner = app_clone.clone();
            let _ = app_clone.run_on_main_thread(move || {
                if let Some(state) =
                    app_inner.try_state::<std::sync::Arc<crate::commands::AppState>>()
                {
                    crate::commands::open_veliq_files_window_from_hook(&app_inner, &state);
                }
            });
        });
    }
}

#[cfg(windows)]
unsafe extern "system" fn ll_keyboard_proc(
    code: i32,
    wparam: windows::Win32::Foundation::WPARAM,
    lparam: windows::Win32::Foundation::LPARAM,
) -> windows::Win32::Foundation::LRESULT {
    use windows::Win32::Foundation::LRESULT;
    use windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState;
    use windows::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, KBDLLHOOKSTRUCT, LLKHF_INJECTED, WM_KEYDOWN, WM_KEYUP, WM_SYSKEYDOWN,
        WM_SYSKEYUP,
    };

    if code < 0 {
        return CallNextHookEx(None, code, wparam, lparam);
    }

    let kb = &*(lparam.0 as *const KBDLLHOOKSTRUCT);
    // Ignore our own injected sentinel events
    if (kb.flags.0 & LLKHF_INJECTED.0) != 0 || kb.dwExtraInfo == 0x5645_4C51 {
        return CallNextHookEx(None, code, wparam, lparam);
    }

    let msg = wparam.0 as u32;
    let is_down = msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN;
    let is_up = msg == WM_KEYUP || msg == WM_SYSKEYUP;
    let vk = kb.vkCode;

    const VK_LWIN: u32 = 0x5B;
    const VK_RWIN: u32 = 0x5C;
    const VK_E: u32 = 0x45;
    const VK_CONTROL: i32 = 0x11;
    const VK_MENU: i32 = 0x12;
    const VK_SHIFT: i32 = 0x10;

    if vk == VK_LWIN || vk == VK_RWIN {
        let flag = if vk == VK_LWIN { &LWIN_DOWN } else { &RWIN_DOWN };
        if is_down {
            if !flag.swap(true, Ordering::SeqCst) {
                OTHER_KEY_DURING_WIN.store(false, Ordering::SeqCst);
            }
            return CallNextHookEx(None, code, wparam, lparam);
        }
        if is_up {
            flag.store(false, Ordering::SeqCst);
            let solo = !OTHER_KEY_DURING_WIN.swap(false, Ordering::SeqCst);
            if solo && INTERCEPT_WIN_KEY.load(Ordering::Relaxed) {
                mask_win_key_start_trigger();
                dispatch_open_launcher();
            }
            return CallNextHookEx(None, code, wparam, lparam);
        }
    }

    let mut win_held = LWIN_DOWN.load(Ordering::Relaxed) || RWIN_DOWN.load(Ordering::Relaxed);
    if win_held {
        // Cross-check OS key state: Win+L / UAC / Ctrl+Alt+Del switch to Secure Desktop so Win UP
        // is never delivered to our hook. Clear stale flags so 'e' is never permanently hijacked.
        let os_lwin = (GetAsyncKeyState(VK_LWIN as i32) as u16 & 0x8000) != 0;
        let os_rwin = (GetAsyncKeyState(VK_RWIN as i32) as u16 & 0x8000) != 0;
        if !os_lwin && !os_rwin {
            LWIN_DOWN.store(false, Ordering::SeqCst);
            RWIN_DOWN.store(false, Ordering::SeqCst);
            OTHER_KEY_DURING_WIN.store(false, Ordering::SeqCst);
            win_held = false;
        }
    }
    if win_held && is_down {
        OTHER_KEY_DURING_WIN.store(true, Ordering::SeqCst);
        if vk == VK_E && INTERCEPT_WIN_E.load(Ordering::Relaxed) {
            let ctrl = (GetAsyncKeyState(VK_CONTROL) as u16 & 0x8000) != 0;
            let alt = (GetAsyncKeyState(VK_MENU) as u16 & 0x8000) != 0;
            let shift = (GetAsyncKeyState(VK_SHIFT) as u16 & 0x8000) != 0;
            if !ctrl && !alt && !shift {
                mask_win_key_start_trigger();
                dispatch_open_veliq_files();
                return LRESULT(1);
            }
        }
    }

    CallNextHookEx(None, code, wparam, lparam)
}
