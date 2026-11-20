use crate::windows::MonitorInfo;
use serde::Serialize;
use std::collections::HashMap;
use std::ffi::OsString;
use std::os::windows::ffi::OsStringExt;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tracing::{info, warn};
use windows::core::PCWSTR;
use windows::Win32::Foundation::{BOOL, HWND, LPARAM, RECT};
use windows::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_CLOAK};
use windows::Win32::UI::Shell::{
    SHAppBarMessage, ShellExecuteW, ABE_BOTTOM, ABE_LEFT, ABE_RIGHT, ABE_TOP, ABM_GETSTATE,
    ABM_NEW, ABM_QUERYPOS, ABM_REMOVE, ABM_SETPOS, ABM_SETSTATE, ABS_AUTOHIDE, APPBARDATA,
};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, FindWindowW, GetClassNameW, IsWindow, IsWindowVisible, SetWindowPos,
    ShowWindowAsync, SWP_ASYNCWINDOWPOS, SWP_HIDEWINDOW, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
    SWP_NOZORDER, SW_HIDE, SW_SHOW, SW_SHOWNORMAL, WM_USER,
};

pub static SUPPRESS_NATIVE_TASKBAR: AtomicBool = AtomicBool::new(false);
static TASKBAR_VISIBILITY_LOCK: Mutex<()> = Mutex::new(());
static CACHED_TRAY_HWNDS: Mutex<Option<(Instant, Vec<isize>)>> = Mutex::new(None);

const APPBAR_CALLBACK_MSG: u32 = WM_USER + 101;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskbarStateInfo {
    pub windows_taskbar_auto_hide: bool,
    pub appbar_registered: bool,
}

type AppBarSpec = (i32, i32, i32, i32, i32, i32);

#[derive(Debug, Default)]
pub struct TaskbarIntegrationController {
    registered_appbars: HashMap<isize, AppBarSpec>,
    we_enabled_autohide: bool,
    appbar_failed_at: Option<Instant>,
    pub native_taskbar_hidden: bool,
}

impl TaskbarIntegrationController {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn is_windows_taskbar_auto_hide() -> bool {
        let mut abd = APPBARDATA::default();
        abd.cbSize = std::mem::size_of::<APPBARDATA>() as u32;
        // SAFETY: `SHAppBarMessage(ABM_GETSTATE)` reads global Windows taskbar state.
        let state = unsafe { SHAppBarMessage(ABM_GETSTATE, &mut abd) } as u32;
        (state & ABS_AUTOHIDE) != 0
    }

    pub fn ensure_windows_taskbar_auto_hide(&mut self, enable: bool) {
        let already = Self::is_windows_taskbar_auto_hide();
        if enable == already {
            return;
        }
        let class_name: Vec<u16> = "Shell_TrayWnd\0".encode_utf16().collect();
        // SAFETY: Uses `SHAppBarMessage(ABM_SETSTATE)` so Explorer releases the 48px taskbar work area.
        unsafe {
            let tray = FindWindowW(PCWSTR(class_name.as_ptr()), None)
                .unwrap_or(HWND(std::ptr::null_mut()));
            if tray.0.is_null() {
                return;
            }
            let mut abd = APPBARDATA::default();
            abd.cbSize = std::mem::size_of::<APPBARDATA>() as u32;
            abd.hWnd = tray;
            abd.lParam = LPARAM(if enable { ABS_AUTOHIDE as isize } else { 0 });
            SHAppBarMessage(ABM_SETSTATE, &mut abd);
        }
        let now_autohide = Self::is_windows_taskbar_auto_hide();
        if enable && now_autohide {
            self.we_enabled_autohide = true;
            info!("Enabled Windows taskbar auto-hide via ABM_SETSTATE");
        } else if !enable && !now_autohide {
            self.we_enabled_autohide = false;
            info!("Restored Windows taskbar always-visible via ABM_SETSTATE");
        }
    }

    /// Cloaks or uncloaks a window at the DWM compositor level so Windows cannot flash it on hover.
    pub fn set_window_cloaked(hwnd: HWND, cloak: bool) {
        if hwnd.0.is_null() {
            return;
        }
        let val: u32 = if cloak { 1 } else { 0 };
        // SAFETY: `DwmSetWindowAttribute(DWMWA_CLOAK)` takes a 4-byte `BOOL`/`u32` pointer.
        unsafe {
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_CLOAK,
                (&val as *const u32).cast(),
                std::mem::size_of::<u32>() as u32,
            );
        }
    }

    /// Immediately hides and DWM-cloaks a taskbar HWND asynchronously without blocking Explorer's message pump.
    pub fn hide_taskbar_hwnd_now(hwnd: HWND) {
        if hwnd.0.is_null() {
            return;
        }
        Self::set_window_cloaked(hwnd, true);
        // SAFETY: Both `ShowWindowAsync` and `SetWindowPos(..., SWP_ASYNCWINDOWPOS)` are thread-safe and non-blocking.
        unsafe {
            let _ = ShowWindowAsync(hwnd, SW_HIDE);
            let _ = SetWindowPos(
                hwnd,
                HWND(std::ptr::null_mut()),
                0,
                0,
                0,
                0,
                SWP_HIDEWINDOW | SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_ASYNCWINDOWPOS,
            );
        }
    }

    /// Non-blocking check safe for high-frequency background watcher threads: uses cached tray HWNDs
    /// (refreshed every 1500ms) and immediately hides any visible Windows taskbar (`Shell_TrayWnd` / `Shell_SecondaryTrayWnd`).
    pub fn enforce_taskbar_hidden_fast() {
        let Ok(_vis_guard) = TASKBAR_VISIBILITY_LOCK.try_lock() else {
            return;
        };
        if !SUPPRESS_NATIVE_TASKBAR.load(Ordering::Acquire) {
            return;
        }
        let hwnds: Vec<isize> = {
            let mut guard = match CACHED_TRAY_HWNDS.try_lock() {
                Ok(g) => g,
                Err(_) => return,
            };
            let needs_refresh = match guard.as_ref() {
                Some((ts, list)) => ts.elapsed() >= Duration::from_millis(1500) || list.is_empty(),
                None => true,
            };
            if needs_refresh {
                let fresh: Vec<isize> = find_all_taskbar_windows()
                    .into_iter()
                    .map(|h| h.0 as isize)
                    .collect();
                *guard = Some((Instant::now(), fresh.clone()));
                fresh
            } else {
                guard.as_ref().map(|(_, l)| l.clone()).unwrap_or_default()
            }
        };

        for hwnd_val in hwnds {
            let hwnd = HWND(hwnd_val as *mut _);
            // SAFETY: Validates HWND before reading visibility and hiding asynchronously.
            unsafe {
                if IsWindow(hwnd).as_bool() && IsWindowVisible(hwnd).as_bool() {
                    Self::hide_taskbar_hwnd_now(hwnd);
                }
            }
        }
    }

    /// Finds all primary (`Shell_TrayWnd`) and secondary (`Shell_SecondaryTrayWnd`) taskbars
    /// across all monitors and ensures their visibility matches `hide`.
    pub fn enforce_native_taskbar_hidden(&mut self, hide: bool) {
        let _vis_guard = TASKBAR_VISIBILITY_LOCK
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        SUPPRESS_NATIVE_TASKBAR.store(hide, Ordering::SeqCst);
        let tray_hwnds = find_all_taskbar_windows();
        let mut changed = false;

        for hwnd in tray_hwnds {
            // SAFETY: Checks visibility of valid taskbar HWND and posts non-blocking hide/show.
            unsafe {
                let vis = IsWindowVisible(hwnd).as_bool();
                if hide {
                    Self::set_window_cloaked(hwnd, true);
                    if vis {
                        Self::hide_taskbar_hwnd_now(hwnd);
                        changed = true;
                    }
                } else {
                    Self::set_window_cloaked(hwnd, false);
                    if !vis && self.native_taskbar_hidden {
                        let _ = ShowWindowAsync(hwnd, SW_SHOW);
                        changed = true;
                    }
                }
            }
        }

        if self.native_taskbar_hidden != hide || changed {
            self.native_taskbar_hidden = hide;
            if changed {
                info!(hidden = hide, "Enforced native Windows taskbar visibility across monitors");
            }
        }
    }

    pub fn state_info(&self) -> TaskbarStateInfo {
        TaskbarStateInfo {
            windows_taskbar_auto_hide: Self::is_windows_taskbar_auto_hide()
                || self.native_taskbar_hidden,
            appbar_registered: !self.registered_appbars.is_empty(),
        }
    }

    pub fn open_windows_taskbar_settings() -> Result<(), String> {
        Self::open_windows_settings_uri("ms-settings:taskbar")
    }

    pub fn open_windows_quick_panel(target: &str) -> Result<(), String> {
        let uri = match target {
            "wifi" => "ms-settings:network-wifi",
            "bluetooth" => "ms-settings:bluetooth",
            "power" => "ms-settings:powersleep",
            "focus" => "ms-settings:quiethours",
            "sound" => "ms-settings:sound",
            _ => return Err(format!("Unsupported quick panel target: {target}")),
        };
        Self::open_windows_settings_uri(uri)
    }

    fn open_windows_settings_uri(uri_str: &str) -> Result<(), String> {
        let uri: Vec<u16> = format!("{uri_str}\0").encode_utf16().collect();
        let verb: Vec<u16> = "open\0".encode_utf16().collect();
        // SAFETY: Opens an official `ms-settings:` URI via `ShellExecuteW`.
        let res = unsafe {
            ShellExecuteW(
                HWND(std::ptr::null_mut()),
                PCWSTR(verb.as_ptr()),
                PCWSTR(uri.as_ptr()),
                PCWSTR::null(),
                PCWSTR::null(),
                SW_SHOWNORMAL,
            )
        };
        if (res.0 as isize) <= 32 {
            return Err(format!("Failed to open {uri_str}."));
        }
        info!(uri = uri_str, "Opened Windows settings page");
        Ok(())
    }

    /// Registers or updates an AppBar for `hwnd_val` on any edge (`"top"`, `"bottom"`, `"left"`, `"right"`)
    /// of `monitor`, reserving `reserved_px` so maximized windows never overlap the dock.
    pub fn ensure_appbar_reserved(
        &mut self,
        hwnd_val: isize,
        monitor: &MonitorInfo,
        reserved_px: i32,
        edge: &str,
    ) {
        let hwnd = HWND(hwnd_val as *mut _);
        if hwnd.0.is_null() {
            return;
        }

        let edge_code: i32 = match edge {
            "top" => ABE_TOP as i32,
            "left" => ABE_LEFT as i32,
            "right" => ABE_RIGHT as i32,
            _ => ABE_BOTTOM as i32,
        };
        let spec_key: AppBarSpec = (
            monitor.x,
            monitor.y,
            monitor.width,
            monitor.height,
            reserved_px,
            edge_code,
        );
        if self.registered_appbars.get(&hwnd_val) == Some(&spec_key) {
            return;
        }

        // SAFETY: Registers/queries/sets an AppBar rect on `hwnd` via `SHAppBarMessage`.
        unsafe {
            let mut abd = APPBARDATA::default();
            abd.cbSize = std::mem::size_of::<APPBARDATA>() as u32;
            abd.hWnd = hwnd;
            abd.uCallbackMessage = APPBAR_CALLBACK_MSG;
            abd.uEdge = edge_code as u32;

            if !self.registered_appbars.contains_key(&hwnd_val) {
                if let Some(last_fail) = self.appbar_failed_at {
                    if last_fail.elapsed() < Duration::from_secs(10) {
                        return;
                    }
                }
                let ok = SHAppBarMessage(ABM_NEW, &mut abd);
                if ok == 0 {
                    if self.appbar_failed_at.is_none() {
                        warn!("SHAppBarMessage(ABM_NEW) returned 0; AppBar reservation unavailable");
                    }
                    self.appbar_failed_at = Some(Instant::now());
                    return;
                }
                self.appbar_failed_at = None;
                info!(
                    hwnd = hwnd_val,
                    edge, "Registered Windows AppBar for workspace reservation"
                );
            }

            abd.rc = match edge {
                "top" => RECT {
                    left: monitor.x,
                    right: monitor.x + monitor.width,
                    top: monitor.y,
                    bottom: monitor.y + reserved_px,
                },
                "left" => RECT {
                    left: monitor.x,
                    right: monitor.x + reserved_px,
                    top: monitor.y,
                    bottom: monitor.y + monitor.height,
                },
                "right" => RECT {
                    left: monitor.x + monitor.width - reserved_px,
                    right: monitor.x + monitor.width,
                    top: monitor.y,
                    bottom: monitor.y + monitor.height,
                },
                _ => RECT {
                    left: monitor.x,
                    right: monitor.x + monitor.width,
                    top: monitor.y + monitor.height - reserved_px,
                    bottom: monitor.y + monitor.height,
                },
            };

            SHAppBarMessage(ABM_QUERYPOS, &mut abd);
            match edge {
                "top" => abd.rc.bottom = abd.rc.top + reserved_px,
                "left" => abd.rc.right = abd.rc.left + reserved_px,
                "right" => abd.rc.left = abd.rc.right - reserved_px,
                _ => abd.rc.top = abd.rc.bottom - reserved_px,
            }
            SHAppBarMessage(ABM_SETPOS, &mut abd);
            self.registered_appbars.insert(hwnd_val, spec_key);
        }
    }

    pub fn unregister_appbar_hwnd(&mut self, hwnd_val: isize) {
        if self.registered_appbars.remove(&hwnd_val).is_some() {
            self.unregister_hwnd(hwnd_val);
        }
    }

    pub fn unregister_appbar_only(&mut self) {
        let hwnds: Vec<isize> = self.registered_appbars.keys().copied().collect();
        self.registered_appbars.clear();
        for hwnd_val in hwnds {
            self.unregister_hwnd(hwnd_val);
        }
    }

    pub fn unregister(&mut self) {
        self.unregister_appbar_only();
        if self.native_taskbar_hidden {
            self.enforce_native_taskbar_hidden(false);
        }
        if self.we_enabled_autohide {
            self.ensure_windows_taskbar_auto_hide(false);
            self.we_enabled_autohide = false;
        }
    }

    fn unregister_hwnd(&self, hwnd_val: isize) {
        let hwnd = HWND(hwnd_val as *mut _);
        if hwnd.0.is_null() {
            return;
        }
        // SAFETY: Removes the AppBar registration on `hwnd` so Windows restores the work area.
        unsafe {
            let mut abd = APPBARDATA::default();
            abd.cbSize = std::mem::size_of::<APPBARDATA>() as u32;
            abd.hWnd = hwnd;
            SHAppBarMessage(ABM_REMOVE, &mut abd);
        }
        info!(hwnd = hwnd_val, "Unregistered Windows AppBar");
    }
}

impl Drop for TaskbarIntegrationController {
    fn drop(&mut self) {
        self.unregister();
    }
}

fn find_all_taskbar_windows() -> Vec<HWND> {
    let mut list: Vec<HWND> = Vec::new();
    // SAFETY: `list` outlives the synchronous `EnumWindows` call.
    unsafe {
        let lparam = LPARAM(&mut list as *mut Vec<HWND> as isize);
        let _ = EnumWindows(Some(enum_taskbar_proc), lparam);
    }
    list
}

unsafe extern "system" fn enum_taskbar_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let mut buf = [0u16; 64];
    let len = GetClassNameW(hwnd, &mut buf);
    if len > 0 {
        let class_name = OsString::from_wide(&buf[..len as usize])
            .to_string_lossy()
            .into_owned();
        if class_name == "Shell_TrayWnd" || class_name == "Shell_SecondaryTrayWnd" {
            let list = &mut *(lparam.0 as *mut Vec<HWND>);
            list.push(hwnd);
        }
    }
    BOOL(1)
}
