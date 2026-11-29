use crate::windows::MonitorInfo;
use std::ffi::OsString;
use std::os::windows::ffi::OsStringExt;
use windows::Win32::Foundation::{BOOL, HWND, LPARAM, RECT};
use windows::Win32::Graphics::Dwm::{
    DwmGetWindowAttribute, DwmIsCompositionEnabled, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS,
};
use windows::Win32::Graphics::Gdi::{
    EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFOEXW,
};
use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetClassNameW, GetWindowLongW, GetWindowRect, GetWindowTextLengthW,
    GetWindowThreadProcessId, IsIconic, IsWindowVisible, IsZoomed, GWL_EXSTYLE, GWL_STYLE,
    MONITORINFOF_PRIMARY, WS_CAPTION, WS_DISABLED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
    WS_EX_TRANSPARENT, WS_THICKFRAME,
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

struct FullscreenMonitorSearch<'a> {
    monitor: &'a MonitorInfo,
    exclude_pid: u32,
    found_fullscreen: bool,
}

unsafe fn window_visual_rect(hwnd: HWND) -> Option<RECT> {
    let mut rect = RECT::default();
    let dwm_ok = DwmGetWindowAttribute(
        hwnd,
        DWMWA_EXTENDED_FRAME_BOUNDS,
        &mut rect as *mut RECT as *mut _,
        std::mem::size_of::<RECT>() as u32,
    )
    .is_ok();
    if dwm_ok && rect.right > rect.left && rect.bottom > rect.top {
        return Some(rect);
    }
    if GetWindowRect(hwnd, &mut rect).is_ok() && rect.right > rect.left && rect.bottom > rect.top {
        return Some(rect);
    }
    None
}

unsafe extern "system" fn enum_fullscreen_on_monitor_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let search = &mut *(lparam.0 as *mut FullscreenMonitorSearch<'_>);

    if !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() {
        return BOOL(1);
    }

    let mut pid: u32 = 0;
    GetWindowThreadProcessId(hwnd, Some(&mut pid));
    if pid == 0 || pid == search.exclude_pid {
        return BOOL(1);
    }

    let ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
    if (ex_style & (WS_EX_TRANSPARENT.0 | WS_EX_TOOLWINDOW.0)) != 0 {
        return BOOL(1);
    }

    let style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
    if (style & WS_DISABLED.0) != 0 {
        return BOOL(1);
    }
    if (ex_style & WS_EX_NOACTIVATE.0) != 0 && GetWindowTextLengthW(hwnd) == 0 {
        return BOOL(1);
    }

    let mut cloaked: u32 = 0;
    if DwmGetWindowAttribute(
        hwnd,
        DWMWA_CLOAKED,
        &mut cloaked as *mut u32 as *mut _,
        std::mem::size_of::<u32>() as u32,
    )
    .is_ok()
        && cloaked != 0
    {
        return BOOL(1);
    }

    let mut class_buf = [0u16; 128];
    let len = GetClassNameW(hwnd, &mut class_buf);
    if len > 0 {
        let class_name = OsString::from_wide(&class_buf[..len as usize])
            .to_string_lossy()
            .into_owned();
        if matches!(
            class_name.as_str(),
            "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd"
        ) {
            return BOOL(1);
        }
    }

    let Some(rect) = window_visual_rect(hwnd) else {
        return BOOL(1);
    };

    let mon = search.monitor;
    let mon_right = mon.x.saturating_add(mon.width);
    let mon_bottom = mon.y.saturating_add(mon.height);
    let inter_w = (rect.right.min(mon_right) - rect.left.max(mon.x)).max(0) as i64;
    let inter_h = (rect.bottom.min(mon_bottom) - rect.top.max(mon.y)).max(0) as i64;
    if inter_w < 320 || inter_h < 240 {
        return BOOL(1);
    }

    // Ignore small floating overlays (PiP, toast, volume OSD) sitting over a window,
    // and stop inspecting Z-order as soon as we hit the topmost substantive window on `mon`.
    let mon_area = (mon.width.max(1) as i64) * (mon.height.max(1) as i64);
    if (inter_w * inter_h) * 10 < mon_area * 4 {
        return BOOL(1);
    }

    let covers_monitor = rect.left <= mon.x + 8
        && rect.top <= mon.y + 8
        && rect.right >= mon_right - 8
        && rect.bottom >= mon_bottom - 8;
    if !covers_monitor {
        // Ignore non-fullscreen floating topmost overlays (e.g. PiP, game HUD, OSD) so we still see a fullscreen app underneath.
        if (ex_style & windows::Win32::UI::WindowsAndMessaging::WS_EX_TOPMOST.0) != 0 {
            return BOOL(1);
        }
        search.found_fullscreen = false;
        return BOOL(0);
    }

    // If the monitor has a reserved taskbar/AppBar work area, regular maximized windows are strictly
    // constrained to `rcWork` and cannot cover full `rcMonitor`. Therefore any window covering full
    // `rcMonitor` IS genuinely fullscreen.
    // When `rcWork == rcMonitor` (e.g. secondary monitor or hidden taskbar without AppBar),
    // standard maximized windows on Windows 10/11 ALWAYS keep BOTH WS_CAPTION & WS_THICKFRAME
    // and have `-8px` invisible resize-border overhang in raw `GetWindowRect`, whereas browser
    // HTML5/F11 fullscreen and borderless/exclusive games drop WS_THICKFRAME and/or snap flush
    // to `rcMonitor` with zero overhang.
    let has_work_area_margin =
        mon.work_height < mon.height - 8 || mon.work_width < mon.width - 8;
    if has_work_area_margin {
        search.found_fullscreen = true;
    } else {
        let mut raw_rect = RECT::default();
        let raw_ok = GetWindowRect(hwnd, &mut raw_rect).is_ok();
        let has_caption = (style & WS_CAPTION.0) == WS_CAPTION.0;
        let has_thickframe = (style & WS_THICKFRAME.0) == WS_THICKFRAME.0;
        let is_zoomed = IsZoomed(hwnd).as_bool();
        let has_maximized_overhang = raw_ok
            && raw_rect.left <= mon.x - 4
            && raw_rect.top <= mon.y - 4
            && raw_rect.right >= mon_right + 4;
        let is_normal_maximized =
            is_zoomed && has_caption && has_thickframe && has_maximized_overhang;
        search.found_fullscreen = !is_normal_maximized;
    }
    BOOL(0)
}

pub fn is_fullscreen_window_on_monitor(monitor: &MonitorInfo, exclude_pid: u32) -> bool {
    let mut search = FullscreenMonitorSearch {
        monitor,
        exclude_pid,
        found_fullscreen: false,
    };
    // SAFETY: `EnumWindows` walks top-level windows in Z-order synchronously while `search` is live.
    unsafe {
        let lparam = LPARAM(&mut search as *mut FullscreenMonitorSearch<'_> as isize);
        let _ = EnumWindows(Some(enum_fullscreen_on_monitor_proc), lparam);
    }
    search.found_fullscreen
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
