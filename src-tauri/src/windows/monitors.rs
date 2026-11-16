use crate::windows::MonitorInfo;
use std::ffi::OsString;
use std::os::windows::ffi::OsStringExt;
use windows::Win32::Foundation::{BOOL, LPARAM, RECT};
use windows::Win32::Graphics::Dwm::DwmIsCompositionEnabled;
use windows::Win32::Graphics::Gdi::{
    EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFOEXW,
};
use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
use windows::Win32::UI::WindowsAndMessaging::{
    GetClassNameW, GetForegroundWindow, GetWindowLongW, GetWindowRect, GetWindowThreadProcessId,
    GWL_STYLE, IsIconic, IsWindowVisible, IsZoomed, MONITORINFOF_PRIMARY, WS_CAPTION,
};

pub fn get_monitors() -> Vec<MonitorInfo> {
    let mut monitors: Vec<MonitorInfo> = Vec::new();
    // SAFETY: `monitors` lives for the entire synchronous `EnumDisplayMonitors` call.
    unsafe {
        let lparam = LPARAM(&mut monitors as *mut Vec<MonitorInfo> as isize);
        let _ = EnumDisplayMonitors(HDC(std::ptr::null_mut()), None, Some(enum_monitor_proc), lparam);
    }
    for (idx, m) in monitors.iter_mut().enumerate() {
        m.index = idx;
    }
    monitors
}

unsafe extern "system" fn enum_monitor_proc(
    hmonitor: HMONITOR,
    _hdc: HDC,
    _rect: *mut RECT,
    lparam: LPARAM,
) -> BOOL {
    let list = &mut *(lparam.0 as *mut Vec<MonitorInfo>);
    let mut info = MONITORINFOEXW::default();
    info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;

    if GetMonitorInfoW(hmonitor, &mut info as *mut MONITORINFOEXW as *mut _).as_bool() {
        let mut dpi_x: u32 = 96;
        let mut dpi_y: u32 = 96;
        let _ = GetDpiForMonitor(hmonitor, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y);

        let rc = info.monitorInfo.rcMonitor;
        let work = info.monitorInfo.rcWork;
        let is_primary = (info.monitorInfo.dwFlags & MONITORINFOF_PRIMARY) != 0;

        let end = info
            .szDevice
            .iter()
            .position(|&c| c == 0)
            .unwrap_or(info.szDevice.len());
        let name = OsString::from_wide(&info.szDevice[..end])
            .to_string_lossy()
            .into_owned();

        list.push(MonitorInfo {
            index: list.len(),
            name,
            x: rc.left,
            y: rc.top,
            width: rc.right - rc.left,
            height: rc.bottom - rc.top,
            work_x: work.left,
            work_y: work.top,
            work_width: work.right - work.left,
            work_height: work.bottom - work.top,
            dpi: dpi_x,
            scale_factor: (dpi_x as f64) / 96.0,
            is_primary,
        });
    }

    BOOL(1)
}

pub fn is_composition_enabled() -> bool {
    // SAFETY: `DwmIsCompositionEnabled` writes a `BOOL` into `enabled`.
    unsafe { DwmIsCompositionEnabled().map(|b| b.as_bool()).unwrap_or(true) }
}

pub fn is_fullscreen_window_on_monitor(monitor: &MonitorInfo, exclude_pid: u32) -> bool {
    // SAFETY: Queries foreground window state and bounds; no ownership transferred.
    unsafe {
        let fg = GetForegroundWindow();
        if fg.0.is_null() || !IsWindowVisible(fg).as_bool() || IsIconic(fg).as_bool() {
            return false;
        }

        let mut pid: u32 = 0;
        GetWindowThreadProcessId(fg, Some(&mut pid));
        if pid == 0 || pid == exclude_pid {
            return false;
        }

        let mut class_buf = [0u16; 128];
        let len = GetClassNameW(fg, &mut class_buf);
        if len > 0 {
            let class_name = OsString::from_wide(&class_buf[..len as usize])
                .to_string_lossy()
                .into_owned();
            if matches!(
                class_name.as_str(),
                "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd"
            ) {
                return false;
            }
        }

        // A normal maximized desktop window (e.g. Chrome/VS Code/ChatGPT) has WS_CAPTION
        // and IsZoomed == true; it must NOT be treated as a fullscreen game/video!
        let style = GetWindowLongW(fg, GWL_STYLE) as u32;
        let has_caption = (style & WS_CAPTION.0) == WS_CAPTION.0;
        if has_caption && IsZoomed(fg).as_bool() {
            return false;
        }

        let mut rect = RECT::default();
        if GetWindowRect(fg, &mut rect).is_err() {
            return false;
        }

        // Only treat borderless / uncaptioned windows covering the full monitor as fullscreen.
        let covers_left = rect.left <= monitor.x + 2;
        let covers_top = rect.top <= monitor.y + 2;
        let covers_right = rect.right >= monitor.x + monitor.width - 2;
        let covers_bottom = rect.bottom >= monitor.y + monitor.height - 2;

        !has_caption && covers_left && covers_top && covers_right && covers_bottom
    }
}

pub fn monitor_for_index(monitors: &[MonitorInfo], index: usize) -> Option<MonitorInfo> {
    if monitors.is_empty() {
        return None;
    }
    monitors
        .get(index)
        .cloned()
        .or_else(|| monitors.iter().find(|m| m.is_primary).cloned())
        .or_else(|| monitors.first().cloned())
}
