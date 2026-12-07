//! Native Windows 11 Hyprland-style BSP Auto-Tiler, Zero-Lag DWM Active Chrome
//! (Border + Caption + Text + Sharp Corners), 1–5 Instant Virtual Workspaces
//! with crash-safe recovery, Master Split Ratio, Directional Swap, and Monocle mode.

use crate::windows::activation::activate_window;
use crate::windows::monitors::get_monitors;
use crate::windows::WindowInfo;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};

static AUTO_TILING_ATOMIC: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSnapshot {
    pub active: u8,
    pub counts: [usize; 5],
    pub auto_tiling: bool,
    pub gap_px: u32,
    pub active_border: bool,
    pub sharp_corners: bool,
    pub master_ratio_pct: u32,
    pub monocle: bool,
    pub floating_count: usize,
    pub active_title: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BorderPalette {
    pub active_rgb: (u8, u8, u8),
    pub inactive_rgb: (u8, u8, u8),
    pub caption_rgb: (u8, u8, u8),
    pub text_rgb: (u8, u8, u8),
}

impl Default for BorderPalette {
    fn default() -> Self {
        Self {
            active_rgb: (122, 162, 247),  // Tokyo Night accent
            inactive_rgb: (41, 46, 66),   // Tokyo Night border
            caption_rgb: (22, 22, 30),    // Tokyo Night bg
            text_rgb: (192, 202, 245),    // Tokyo Night fg
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
struct HiddenWindowRecord {
    hwnd: isize,
    pid: u32,
    was_maximized: bool,
    was_minimized: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct AppliedChrome {
    border: u32,
    caption: Option<u32>,
    text: Option<u32>,
    sharp: Option<bool>,
}

struct TilerState {
    auto_tiling: bool,
    gap_px: u32,
    active_border: bool,
    sharp_corners: bool,
    master_ratio: f32,
    monocle_hwnd: Option<isize>,
    active_workspace: u8,
    hwnd_workspace: HashMap<isize, u8>,
    workspace_order: [Vec<isize>; 5],
    last_focused_per_ws: [Option<isize>; 5],
    /// Windows explicitly hidden by workspace switching, with saved state for crash-safe restore.
    hidden_by_ws: HashMap<isize, HiddenWindowRecord>,
    floating_hwnds: HashSet<isize>,
    /// HWNDs whose DWM chrome we modified + cached last applied values to avoid redundant syscalls.
    applied_chrome: HashMap<isize, AppliedChrome>,
    last_active_hwnd: Option<isize>,
    last_active_title: String,
    palette: BorderPalette,
}

impl Default for TilerState {
    fn default() -> Self {
        Self {
            auto_tiling: false,
            gap_px: 10,
            active_border: true,
            sharp_corners: false,
            master_ratio: 0.55,
            monocle_hwnd: None,
            active_workspace: 1,
            hwnd_workspace: HashMap::new(),
            workspace_order: [Vec::new(), Vec::new(), Vec::new(), Vec::new(), Vec::new()],
            last_focused_per_ws: [None; 5],
            hidden_by_ws: HashMap::new(),
            floating_hwnds: HashSet::new(),
            applied_chrome: HashMap::new(),
            last_active_hwnd: None,
            last_active_title: String::new(),
            palette: BorderPalette::default(),
        }
    }
}

static TILER: OnceLock<Mutex<TilerState>> = OnceLock::new();

fn tiler_lock() -> std::sync::MutexGuard<'static, TilerState> {
    TILER
        .get_or_init(|| Mutex::new(TilerState::default()))
        .lock()
        .unwrap_or_else(|p| p.into_inner())
}

pub fn is_auto_tiling_enabled() -> bool {
    AUTO_TILING_ATOMIC.load(Ordering::Relaxed)
}

#[inline]
fn rgb_to_colorref(rgb: (u8, u8, u8)) -> u32 {
    (rgb.0 as u32) | ((rgb.1 as u32) << 8) | ((rgb.2 as u32) << 16)
}

const DWMWA_COLOR_DEFAULT: u32 = 0xFFFF_FFFF;
const DWMWCP_DEFAULT_VAL: u32 = 0;
const DWMWCP_DONOTROUND_VAL: u32 = 1;

const TILER_SKIP_STEMS: &[&str] = &[
    "veliq",
    "taskmgr",
    "snippingtool",
    "screenclippinghost",
    "applicationframehost",
    "shellexperiencehost",
    "searchhost",
    "startmenuexperiencehost",
    "textinputhost",
    "lockapp",
    "runtimebroker",
    "dllhost",
    "sihost",
    "ctfmon",
    "widgetservice",
    "msiexec",
];

const SHELL_EXCLUDED_CLASSES: &[&str] = &[
    "Progman",
    "WorkerW",
    "Shell_TrayWnd",
    "Shell_SecondaryTrayWnd",
    "Windows.UI.Core.CoreWindow",
    "XamlExplorerHostIslandWindow",
    "Xaml_WindowedPopupClass",
    "NotifyIconOverflowWindow",
    "TopLevelWindowForOverflowXamlIsland",
    "MultitaskingViewFrame",
    "TaskSwitcherWnd",
    "#32768",
    "#32770",
    "tooltips_class32",
];

fn recovery_file_path() -> Option<PathBuf> {
    let base = std::env::var_os("LOCALAPPDATA").or_else(|| std::env::var_os("APPDATA"))?;
    Some(PathBuf::from(base).join("veliq").join("workspace_recovery.json"))
}

fn persist_hidden_recovery(records: &[HiddenWindowRecord]) {
    let Some(path) = recovery_file_path() else {
        return;
    };
    if records.is_empty() {
        let _ = std::fs::remove_file(&path);
        return;
    }
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string(records) {
        let tmp = path.with_extension("json.tmp");
        if std::fs::write(&tmp, json).is_ok() {
            let _ = std::fs::rename(&tmp, &path);
        }
    }
}

/// Restores any user windows left hidden by an unexpected crash/kill in a prior session.
pub fn recover_hidden_windows_from_crash() {
    let Some(path) = recovery_file_path() else {
        return;
    };
    let Ok(raw) = std::fs::read_to_string(&path) else {
        return;
    };
    let records: Vec<HiddenWindowRecord> = serde_json::from_str(&raw).unwrap_or_default();
    let _ = std::fs::remove_file(&path);
    for rec in records {
        restore_hidden_record_async(rec);
    }
}

#[cfg(windows)]
fn hwnd_pid(hwnd_val: isize) -> u32 {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;
    let mut pid = 0u32;
    unsafe {
        let _ = GetWindowThreadProcessId(HWND(hwnd_val as *mut _), Some(&mut pid));
    }
    pid
}

#[cfg(not(windows))]
fn hwnd_pid(_hwnd_val: isize) -> u32 {
    0
}

#[cfg(windows)]
fn hwnd_class_name(hwnd_val: isize) -> String {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::GetClassNameW;
    let mut buf = [0u16; 96];
    let len = unsafe { GetClassNameW(HWND(hwnd_val as *mut _), &mut buf) as usize };
    String::from_utf16_lossy(&buf[..len])
}

#[cfg(not(windows))]
fn hwnd_class_name(_hwnd_val: isize) -> String {
    String::new()
}

#[cfg(windows)]
fn is_hwnd_alive(hwnd_val: isize) -> bool {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::IsWindow;
    let h = HWND(hwnd_val as *mut _);
    !h.0.is_null() && unsafe { IsWindow(h).as_bool() }
}

#[cfg(not(windows))]
fn is_hwnd_alive(_hwnd_val: isize) -> bool {
    false
}

#[cfg(windows)]
fn is_hwnd_visible(hwnd_val: isize) -> bool {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::IsWindowVisible;
    let h = HWND(hwnd_val as *mut _);
    !h.0.is_null() && unsafe { IsWindowVisible(h).as_bool() }
}

#[cfg(not(windows))]
fn is_hwnd_visible(_hwnd_val: isize) -> bool {
    false
}

#[cfg(windows)]
fn is_safe_user_hwnd(hwnd_val: isize) -> bool {
    if !is_hwnd_alive(hwnd_val) {
        return false;
    }
    let pid = hwnd_pid(hwnd_val);
    if pid == 0 || pid == std::process::id() {
        return false;
    }
    let cls = hwnd_class_name(hwnd_val);
    if SHELL_EXCLUDED_CLASSES.iter().any(|c| *c == cls) {
        return false;
    }
    true
}

#[cfg(not(windows))]
fn is_safe_user_hwnd(_hwnd_val: isize) -> bool {
    false
}

#[cfg(windows)]
fn is_chrome_eligible_hwnd(hwnd_val: isize) -> bool {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindow, GetWindowLongW, IsIconic, IsWindowVisible, GWL_EXSTYLE, GWL_STYLE, GW_OWNER,
        WS_CHILD, WS_EX_APPWINDOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_POPUP,
    };

    if !is_safe_user_hwnd(hwnd_val) {
        return false;
    }
    let hwnd = HWND(hwnd_val as *mut _);
    unsafe {
        if !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() {
            return false;
        }
        let style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
        let ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        if (style & WS_CHILD.0) != 0 || (style & WS_POPUP.0) != 0 {
            return false;
        }
        if (ex_style & (WS_EX_TOOLWINDOW.0 | WS_EX_NOACTIVATE.0)) != 0 {
            return false;
        }
        if let Ok(owner) = GetWindow(hwnd, GW_OWNER) {
            if !owner.0.is_null() && (ex_style & WS_EX_APPWINDOW.0) == 0 {
                return false;
            }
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
            return false;
        }
    }
    true
}

#[cfg(not(windows))]
fn is_chrome_eligible_hwnd(_hwnd_val: isize) -> bool {
    false
}

#[cfg(windows)]
fn is_fullscreen_hwnd_on_any_monitor(
    hwnd_val: isize,
    monitors: &[crate::windows::MonitorInfo],
) -> bool {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::UI::WindowsAndMessaging::GetWindowRect;
    let mut rc = RECT::default();
    if unsafe { GetWindowRect(HWND(hwnd_val as *mut _), &mut rc).is_err() } {
        return false;
    }
    monitors.iter().any(|m| {
        (rc.left - m.x).abs() <= 4
            && (rc.top - m.y).abs() <= 4
            && (rc.right - (m.x + m.width)).abs() <= 4
            && (rc.bottom - (m.y + m.height)).abs() <= 4
    })
}

#[cfg(not(windows))]
fn is_fullscreen_hwnd_on_any_monitor(
    _hwnd_val: isize,
    _monitors: &[crate::windows::MonitorInfo],
) -> bool {
    false
}

#[cfg(windows)]
fn is_tileable_hwnd(
    hwnd_val: isize,
    exe_path: &str,
    monitors: &[crate::windows::MonitorInfo],
) -> bool {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongW, GetWindowRect, GWL_STYLE, WS_THICKFRAME,
    };

    let stem = std::path::Path::new(exe_path)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if TILER_SKIP_STEMS.iter().any(|s| *s == stem) {
        return false;
    }
    if !is_chrome_eligible_hwnd(hwnd_val) {
        return false;
    }
    if is_fullscreen_hwnd_on_any_monitor(hwnd_val, monitors) {
        return false;
    }
    let hwnd = HWND(hwnd_val as *mut _);
    unsafe {
        let style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
        if (style & WS_THICKFRAME.0) == 0 {
            return false;
        }
        let mut rc = RECT::default();
        if GetWindowRect(hwnd, &mut rc).is_ok() {
            let w = rc.right - rc.left;
            let h = rc.bottom - rc.top;
            if w < 240 || h < 160 {
                return false;
            }
        }
        true
    }
}

#[cfg(not(windows))]
fn is_tileable_hwnd(
    _hwnd_val: isize,
    _exe_path: &str,
    _monitors: &[crate::windows::MonitorInfo],
) -> bool {
    false
}

#[cfg(windows)]
fn apply_dwm_chrome_raw(hwnd_val: isize, chrome: AppliedChrome) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_CAPTION_COLOR, DWMWA_TEXT_COLOR,
        DWMWA_WINDOW_CORNER_PREFERENCE,
    };
    let hwnd = HWND(hwnd_val as *mut _);
    if hwnd.0.is_null() {
        return;
    }
    unsafe {
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_BORDER_COLOR,
            &chrome.border as *const u32 as *const _,
            std::mem::size_of::<u32>() as u32,
        );
        if let Some(cap) = chrome.caption {
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_CAPTION_COLOR,
                &cap as *const u32 as *const _,
                std::mem::size_of::<u32>() as u32,
            );
        }
        if let Some(txt) = chrome.text {
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_TEXT_COLOR,
                &txt as *const u32 as *const _,
                std::mem::size_of::<u32>() as u32,
            );
        }
        if let Some(sharp) = chrome.sharp {
            let pref: u32 = if sharp {
                DWMWCP_DONOTROUND_VAL
            } else {
                DWMWCP_DEFAULT_VAL
            };
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                &pref as *const u32 as *const _,
                std::mem::size_of::<u32>() as u32,
            );
        }
    }
}

#[cfg(not(windows))]
fn apply_dwm_chrome_raw(_hwnd_val: isize, _chrome: AppliedChrome) {}

#[cfg(windows)]
fn capture_hidden_record(hwnd_val: isize) -> HiddenWindowRecord {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{IsIconic, IsZoomed};
    let hwnd = HWND(hwnd_val as *mut _);
    let (was_max, was_min) = unsafe { (IsZoomed(hwnd).as_bool(), IsIconic(hwnd).as_bool()) };
    HiddenWindowRecord {
        hwnd: hwnd_val,
        pid: hwnd_pid(hwnd_val),
        was_maximized: was_max,
        was_minimized: was_min,
    }
}

#[cfg(not(windows))]
fn capture_hidden_record(hwnd_val: isize) -> HiddenWindowRecord {
    HiddenWindowRecord {
        hwnd: hwnd_val,
        pid: 0,
        was_maximized: false,
        was_minimized: false,
    }
}

#[cfg(windows)]
fn restore_hidden_record_async(rec: HiddenWindowRecord) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        ShowWindowAsync, SW_SHOWMAXIMIZED, SW_SHOWMINNOACTIVE, SW_SHOWNA,
    };
    if !is_hwnd_alive(rec.hwnd) {
        return;
    }
    // Guard against HWND reuse after crash by matching recorded PID when available
    if rec.pid != 0 && hwnd_pid(rec.hwnd) != rec.pid {
        return;
    }
    let cmd = if rec.was_minimized {
        SW_SHOWMINNOACTIVE
    } else if rec.was_maximized {
        SW_SHOWMAXIMIZED
    } else {
        SW_SHOWNA
    };
    unsafe {
        let _ = ShowWindowAsync(HWND(rec.hwnd as *mut _), cmd);
    }
}

#[cfg(not(windows))]
fn restore_hidden_record_async(_rec: HiddenWindowRecord) {}

#[cfg(windows)]
fn place_window_visual_rect(hwnd_val: isize, x: i32, y: i32, w: i32, h: i32) {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowRect, IsZoomed, SetWindowPos, ShowWindowAsync, SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE,
        SWP_NOZORDER, SW_RESTORE,
    };

    let hwnd = HWND(hwnd_val as *mut _);
    if hwnd.0.is_null() || w < 120 || h < 100 {
        return;
    }
    unsafe {
        let was_zoomed = IsZoomed(hwnd).as_bool();
        if was_zoomed {
            let _ = ShowWindowAsync(hwnd, SW_RESTORE);
        }
        let mut wr = RECT::default();
        let mut ef = RECT::default();
        let have_ef = !was_zoomed
            && GetWindowRect(hwnd, &mut wr).is_ok()
            && DwmGetWindowAttribute(
                hwnd,
                DWMWA_EXTENDED_FRAME_BOUNDS,
                &mut ef as *mut RECT as *mut _,
                std::mem::size_of::<RECT>() as u32,
            )
            .is_ok()
            && ef.right > ef.left
            && ef.bottom > ef.top;

        // Skip redundant SetWindowPos if already visually placed within ±2px
        if have_ef
            && (ef.left - x).abs() <= 2
            && (ef.top - y).abs() <= 2
            && ((ef.right - ef.left) - w).abs() <= 2
            && ((ef.bottom - ef.top) - h).abs() <= 2
        {
            return;
        }

        let (pad_l, pad_t, pad_r, pad_b) = if have_ef {
            (
                (ef.left - wr.left).clamp(0, 16),
                (ef.top - wr.top).clamp(0, 16),
                (wr.right - ef.right).clamp(0, 16),
                (wr.bottom - ef.bottom).clamp(0, 16),
            )
        } else {
            // Standard Win11 invisible resize shadow approximation right after SW_RESTORE
            (7, 0, 7, 7)
        };

        let adj_x = x - pad_l;
        let adj_y = y - pad_t;
        let adj_w = w + pad_l + pad_r;
        let adj_h = h + pad_t + pad_b;

        let _ = SetWindowPos(
            hwnd,
            None,
            adj_x,
            adj_y,
            adj_w,
            adj_h,
            SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS,
        );
    }
}

#[cfg(not(windows))]
fn place_window_visual_rect(_hwnd_val: isize, _x: i32, _y: i32, _w: i32, _h: i32) {}

/// Recursive Hyprland-style BSP Dwindle layout calculator that NEVER overflows screen bounds.
pub fn compute_bsp_rects(
    area: (i32, i32, i32, i32),
    count: usize,
    gap: i32,
    master_ratio: f32,
) -> Vec<(i32, i32, i32, i32)> {
    if count == 0 {
        return Vec::new();
    }
    let (ax, ay, aw, ah) = area;
    let right_edge = ax + aw - gap;
    let bottom_edge = ay + ah - gap;
    let mut x = ax + gap;
    let mut y = ay + gap;
    let mut w = (aw - gap * 2).max(200);
    let mut h = (ah - gap * 2).max(160);
    let ratio = master_ratio.clamp(0.30, 0.75);

    let mut out = Vec::with_capacity(count);
    for idx in 0..count {
        if idx == count - 1 {
            out.push((x, y, (right_edge - x).max(120), (bottom_edge - y).max(100)));
            break;
        }
        let split_horizontal = idx % 2 == 0;
        let frac = if idx == 0 { ratio } else { 0.5 };
        if split_horizontal {
            if w < 320 + gap {
                // Too narrow to split cleanly — stack remaining windows in remaining box
                out.push((x, y, (right_edge - x).max(120), (bottom_edge - y).max(100)));
                continue;
            }
            let left_w = (((w - gap) as f32 * frac).round() as i32)
                .clamp(160, (w - gap - 160).max(160));
            out.push((x, y, left_w, h));
            x += left_w + gap;
            w = (right_edge - x).max(160);
        } else {
            if h < 280 + gap {
                out.push((x, y, (right_edge - x).max(120), (bottom_edge - y).max(100)));
                continue;
            }
            let top_h = (((h - gap) as f32 * frac).round() as i32)
                .clamp(140, (h - gap - 140).max(140));
            out.push((x, y, w, top_h));
            y += top_h + gap;
            h = (bottom_edge - y).max(140);
        }
    }
    out
}

#[cfg(windows)]
fn monitor_index_for_hwnd(hwnd_val: isize, monitors: &[crate::windows::MonitorInfo]) -> usize {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::UI::WindowsAndMessaging::GetWindowRect;
    let mut rc = RECT::default();
    if unsafe { GetWindowRect(HWND(hwnd_val as *mut _), &mut rc).is_ok() } {
        let cx = (rc.left + rc.right) / 2;
        let cy = (rc.top + rc.bottom) / 2;
        if let Some(m) = monitors
            .iter()
            .find(|m| cx >= m.x && cx < m.x + m.width && cy >= m.y && cy < m.y + m.height)
        {
            return m.index;
        }
    }
    monitors
        .iter()
        .find(|m| m.is_primary)
        .map(|m| m.index)
        .unwrap_or(0)
}

#[cfg(not(windows))]
fn monitor_index_for_hwnd(_hwnd_val: isize, _monitors: &[crate::windows::MonitorInfo]) -> usize {
    0
}

fn desired_chrome(
    is_active: bool,
    active_border: bool,
    sharp_corners: bool,
    palette: BorderPalette,
) -> AppliedChrome {
    let border = if active_border {
        rgb_to_colorref(if is_active {
            palette.active_rgb
        } else {
            palette.inactive_rgb
        })
    } else {
        DWMWA_COLOR_DEFAULT
    };
    AppliedChrome {
        border,
        caption: Some(if active_border {
            rgb_to_colorref(palette.caption_rgb)
        } else {
            DWMWA_COLOR_DEFAULT
        }),
        text: Some(if active_border {
            rgb_to_colorref(palette.text_rgb)
        } else {
            DWMWA_COLOR_DEFAULT
        }),
        sharp: Some(sharp_corners),
    }
}

pub fn configure(auto_tiling: bool, gap_px: u32, active_border: bool, sharp_corners: bool) {
    AUTO_TILING_ATOMIC.store(auto_tiling, Ordering::Relaxed);
    let updates: Vec<(isize, AppliedChrome)> = {
        let mut st = tiler_lock();
        let chrome_changed =
            st.active_border != active_border || st.sharp_corners != sharp_corners;
        st.auto_tiling = auto_tiling;
        st.gap_px = gap_px.clamp(0, 32);
        st.active_border = active_border;
        st.sharp_corners = sharp_corners;
        if !auto_tiling {
            st.monocle_hwnd = None;
        }
        if !chrome_changed {
            Vec::new()
        } else if !active_border && !sharp_corners {
            // Only drain tracked map when BOTH borders and sharp corners are completely disabled
            let default_chrome = AppliedChrome {
                border: DWMWA_COLOR_DEFAULT,
                caption: Some(DWMWA_COLOR_DEFAULT),
                text: Some(DWMWA_COLOR_DEFAULT),
                sharp: Some(false),
            };
            st.applied_chrome
                .drain()
                .map(|(h, _)| (h, default_chrome))
                .collect()
        } else {
            let active_hwnd = st.last_active_hwnd;
            let pal = st.palette;
            let mut out = Vec::new();
            for (&h, cached) in st.applied_chrome.iter_mut() {
                let next = desired_chrome(Some(h) == active_hwnd, active_border, sharp_corners, pal);
                if *cached != next {
                    *cached = next;
                    out.push((h, next));
                }
            }
            out
        }
    };

    for (h, chrome) in updates {
        if is_hwnd_alive(h) {
            apply_dwm_chrome_raw(h, chrome);
        }
    }
}

pub fn set_border_palette(palette: BorderPalette) {
    let updates: Vec<(isize, AppliedChrome)> = {
        let mut st = tiler_lock();
        if st.palette == palette {
            return;
        }
        st.palette = palette;
        if !st.active_border {
            return;
        }
        let active_hwnd = st.last_active_hwnd;
        let sharp = st.sharp_corners;
        let mut out = Vec::new();
        for (&h, cached) in st.applied_chrome.iter_mut() {
            let next = desired_chrome(Some(h) == active_hwnd, true, sharp, palette);
            if *cached != next {
                *cached = next;
                out.push((h, next));
            }
        }
        out
    };
    for (h, chrome) in updates {
        if is_hwnd_alive(h) {
            apply_dwm_chrome_raw(h, chrome);
        }
    }
}

/// Zero-latency WinEvent callback invoked on `EVENT_SYSTEM_FOREGROUND` for eligible user windows only.
pub fn on_foreground_hwnd_instant(hwnd_val: isize) {
    if !is_chrome_eligible_hwnd(hwnd_val) {
        return;
    }
    let updates: Vec<(isize, AppliedChrome)> = {
        let Ok(mut st) = TILER.get_or_init(|| Mutex::new(TilerState::default())).try_lock() else {
            return;
        };
        if !st.active_border && !st.sharp_corners {
            return;
        }
        if st.last_active_hwnd == Some(hwnd_val) {
            return;
        }
        let prev = st.last_active_hwnd;
        st.last_active_hwnd = Some(hwnd_val);
        let ws_idx = (st.active_workspace - 1) as usize;
        st.last_focused_per_ws[ws_idx] = Some(hwnd_val);
        if st.monocle_hwnd.is_some() && st.monocle_hwnd != Some(hwnd_val) {
            st.monocle_hwnd = None;
        }

        let mut out = Vec::with_capacity(2);
        if let Some(p) = prev {
            if p != hwnd_val && is_hwnd_alive(p) {
                let c = desired_chrome(false, st.active_border, st.sharp_corners, st.palette);
                if st.applied_chrome.get(&p) != Some(&c) {
                    st.applied_chrome.insert(p, c);
                    out.push((p, c));
                }
            }
        }
        let c = desired_chrome(true, st.active_border, st.sharp_corners, st.palette);
        if st.applied_chrome.get(&hwnd_val) != Some(&c) {
            st.applied_chrome.insert(hwnd_val, c);
            out.push((hwnd_val, c));
        }
        out
    };

    for (h, chrome) in updates {
        apply_dwm_chrome_raw(h, chrome);
    }
}

pub fn snapshot() -> WorkspaceSnapshot {
    let mut st = tiler_lock();
    prune_dead_locked(&mut st);
    build_snapshot_locked(&st)
}

fn prune_dead_locked(st: &mut TilerState) {
    st.hwnd_workspace.retain(|h, _| is_hwnd_alive(*h));
    let before_hidden = st.hidden_by_ws.len();
    st.hidden_by_ws.retain(|h, _| is_hwnd_alive(*h));
    if st.hidden_by_ws.len() != before_hidden {
        let recs: Vec<HiddenWindowRecord> = st.hidden_by_ws.values().copied().collect();
        persist_hidden_recovery(&recs);
    }
    st.floating_hwnds.retain(|h| is_hwnd_alive(*h));
    st.applied_chrome.retain(|h, _| is_hwnd_alive(*h));
    if let Some(mh) = st.monocle_hwnd {
        if !is_hwnd_alive(mh) {
            st.monocle_hwnd = None;
        }
    }
    for slot in &mut st.last_focused_per_ws {
        if slot.is_some_and(|h| !is_hwnd_alive(h)) {
            *slot = None;
        }
    }
    for list in &mut st.workspace_order {
        list.retain(|h| is_hwnd_alive(*h));
    }
}

fn build_snapshot_locked(st: &TilerState) -> WorkspaceSnapshot {
    let mut counts = [0usize; 5];
    for &ws in st.hwnd_workspace.values() {
        if (1..=5).contains(&ws) {
            counts[(ws - 1) as usize] += 1;
        }
    }
    WorkspaceSnapshot {
        active: st.active_workspace,
        counts,
        auto_tiling: st.auto_tiling,
        gap_px: st.gap_px,
        active_border: st.active_border,
        sharp_corners: st.sharp_corners,
        master_ratio_pct: (st.master_ratio * 100.0).round() as u32,
        monocle: st.monocle_hwnd.is_some(),
        floating_count: st.floating_hwnds.len(),
        active_title: st.last_active_title.clone(),
    }
}

/// Reconciles newly opened/closed/focused windows against BSP layout & cached DWM chrome.
pub fn reconcile_windows(
    windows: &[WindowInfo],
    active_hwnd: Option<isize>,
    force_retile: bool,
) -> WorkspaceSnapshot {
    let monitors = get_monitors();
    let fullscreen_monitors: HashSet<usize> = windows
        .iter()
        .filter(|w| !w.is_minimized && is_fullscreen_hwnd_on_any_monitor(w.hwnd, &monitors))
        .map(|w| monitor_index_for_hwnd(w.hwnd, &monitors))
        .collect();

    let (
        should_tile,
        gap,
        master_ratio,
        monocle_hwnd,
        chrome_updates,
        to_tile_hwnds,
        snap,
    ) = {
        let mut st = tiler_lock();
        prune_dead_locked(&mut st);

        let cur_ws = st.active_workspace;
        let ws_idx = (cur_ws - 1) as usize;
        let mut order_changed = false;
        let mut hidden_changed = false;

        let mut visible_tileable: Vec<isize> = Vec::new();
        let mut all_user: Vec<isize> = Vec::new();

        for w in windows {
            // If an external action (e.g. clicking a link or dock) un-hid a workspace-hidden window,
            // bring it cleanly into the active workspace instead of ignoring it forever.
            if st.hidden_by_ws.contains_key(&w.hwnd) {
                if is_hwnd_visible(w.hwnd) {
                    st.hidden_by_ws.remove(&w.hwnd);
                    st.hwnd_workspace.insert(w.hwnd, cur_ws);
                    hidden_changed = true;
                } else {
                    continue;
                }
            }
            let assigned = *st.hwnd_workspace.entry(w.hwnd).or_insert(cur_ws);
            if assigned != cur_ws {
                continue;
            }
            all_user.push(w.hwnd);
            if !st.floating_hwnds.contains(&w.hwnd)
                && is_tileable_hwnd(w.hwnd, &w.exe_path, &monitors)
            {
                visible_tileable.push(w.hwnd);
                if !st.workspace_order[ws_idx].contains(&w.hwnd) {
                    st.workspace_order[ws_idx].push(w.hwnd);
                    order_changed = true;
                }
            }
        }
        if hidden_changed {
            let recs: Vec<HiddenWindowRecord> = st.hidden_by_ws.values().copied().collect();
            persist_hidden_recovery(&recs);
        }

        let before_len = st.workspace_order[ws_idx].len();
        st.workspace_order[ws_idx].retain(|h| visible_tileable.contains(h));
        if st.workspace_order[ws_idx].len() != before_len {
            order_changed = true;
        }

        // Update active title cleanly — clear when workspace is empty or active window isn't in it
        if let Some(ah) = active_hwnd {
            if all_user.contains(&ah) {
                if let Some(aw) = windows.iter().find(|w| w.hwnd == ah) {
                    st.last_active_hwnd = Some(ah);
                    st.last_active_title = aw.title.clone();
                    st.last_focused_per_ws[ws_idx] = Some(ah);
                }
            } else if all_user.is_empty() {
                st.last_active_title.clear();
            }
        } else if all_user.is_empty() {
            st.last_active_title.clear();
        }

        // Compute ONLY changed DWM chrome updates (zero redundant syscalls)
        let mut updates = Vec::new();
        if st.active_border || st.sharp_corners {
            for &h in &all_user {
                if is_chrome_eligible_hwnd(h) {
                    let c = desired_chrome(
                        Some(h) == active_hwnd,
                        st.active_border,
                        st.sharp_corners,
                        st.palette,
                    );
                    if st.applied_chrome.get(&h) != Some(&c) {
                        st.applied_chrome.insert(h, c);
                        updates.push((h, c));
                    }
                }
            }
        }

        let ordered = st.workspace_order[ws_idx].clone();
        let snap = build_snapshot_locked(&st);
        (
            st.auto_tiling && (order_changed || force_retile),
            st.gap_px as i32,
            st.master_ratio,
            st.monocle_hwnd,
            updates,
            ordered,
            snap,
        )
    };

    for (h, chrome) in chrome_updates {
        apply_dwm_chrome_raw(h, chrome);
    }

    if should_tile && !to_tile_hwnds.is_empty() && !monitors.is_empty() {
        if let Some(mh) = monocle_hwnd {
            if is_hwnd_alive(mh) {
                let mi = monitor_index_for_hwnd(mh, &monitors);
                if !fullscreen_monitors.contains(&mi) {
                    if let Some(mon) = monitors.iter().find(|m| m.index == mi) {
                        place_window_visual_rect(
                            mh,
                            mon.work_x + gap,
                            mon.work_y + gap,
                            (mon.work_width - gap * 2).max(200),
                            (mon.work_height - gap * 2).max(160),
                        );
                        return snap;
                    }
                }
            }
        }

        let mut per_mon: HashMap<usize, Vec<isize>> = HashMap::new();
        for h in to_tile_hwnds {
            let mi = monitor_index_for_hwnd(h, &monitors);
            if !fullscreen_monitors.contains(&mi) {
                per_mon.entry(mi).or_default().push(h);
            }
        }
        for (mi, hwnds) in per_mon {
            if let Some(mon) = monitors.iter().find(|m| m.index == mi) {
                let rects = compute_bsp_rects(
                    (mon.work_x, mon.work_y, mon.work_width, mon.work_height),
                    hwnds.len(),
                    gap,
                    master_ratio,
                );
                for (h, (rx, ry, rw, rh)) in hwnds.into_iter().zip(rects.into_iter()) {
                    place_window_visual_rect(h, rx, ry, rw, rh);
                }
            }
        }
    }

    snap
}

/// Adjusts the BSP master split ratio (`delta` in e.g. `-0.05` / `+0.05`) and retiles immediately.
pub fn adjust_master_ratio(delta: f32, windows: &[WindowInfo]) -> (u32, WorkspaceSnapshot) {
    let (pct, active) = {
        let mut st = tiler_lock();
        st.master_ratio = (st.master_ratio + delta).clamp(0.30, 0.75);
        ((st.master_ratio * 100.0).round() as u32, st.last_active_hwnd)
    };
    let snap = reconcile_windows(windows, active, true);
    (pct, snap)
}

/// Toggles Monocle (full tiled canvas focus) for the active user window.
pub fn toggle_monocle(active_hwnd: isize, windows: &[WindowInfo]) -> (bool, WorkspaceSnapshot) {
    if !is_safe_user_hwnd(active_hwnd) {
        return (false, snapshot());
    }
    let (is_now_monocle, auto_on, gap) = {
        let mut st = tiler_lock();
        let on = if st.monocle_hwnd == Some(active_hwnd) {
            st.monocle_hwnd = None;
            false
        } else {
            st.monocle_hwnd = Some(active_hwnd);
            true
        };
        (on, st.auto_tiling, st.gap_px as i32)
    };
    if is_now_monocle && !auto_on {
        // Still honor Monocle cleanly even when auto-tiling is off
        let monitors = get_monitors();
        let mi = monitor_index_for_hwnd(active_hwnd, &monitors);
        if let Some(mon) = monitors.iter().find(|m| m.index == mi) {
            place_window_visual_rect(
                active_hwnd,
                mon.work_x + gap,
                mon.work_y + gap,
                (mon.work_width - gap * 2).max(200),
                (mon.work_height - gap * 2).max(160),
            );
        }
        return (true, snapshot());
    }
    let snap = reconcile_windows(windows, Some(active_hwnd), true);
    (is_now_monocle, snap)
}

/// Swaps the focused window in the BSP order with its same-monitor directional neighbor.
pub fn swap_direction(
    direction: &str,
    active_hwnd: isize,
    windows: &[WindowInfo],
) -> WorkspaceSnapshot {
    if !is_safe_user_hwnd(active_hwnd) {
        return snapshot();
    }
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::{HWND, RECT};
        use windows::Win32::UI::WindowsAndMessaging::GetWindowRect;

        let monitors = get_monitors();
        let src_mon = monitor_index_for_hwnd(active_hwnd, &monitors);

        let mut src_rc = RECT::default();
        if unsafe { GetWindowRect(HWND(active_hwnd as *mut _), &mut src_rc).is_ok() } {
            let scx = (src_rc.left + src_rc.right) / 2;
            let scy = (src_rc.top + src_rc.bottom) / 2;

            let (ws_idx, ordered) = {
                let mut st = tiler_lock();
                st.monocle_hwnd = None;
                let idx = (st.active_workspace - 1) as usize;
                (idx, st.workspace_order[idx].clone())
            };

            let mut best: Option<(i64, isize)> = None;
            for &h in &ordered {
                if h == active_hwnd || monitor_index_for_hwnd(h, &monitors) != src_mon {
                    continue;
                }
                let mut rc = RECT::default();
                if unsafe { GetWindowRect(HWND(h as *mut _), &mut rc).is_err() } {
                    continue;
                }
                let cx = (rc.left + rc.right) / 2;
                let cy = (rc.top + rc.bottom) / 2;
                let dx = (cx - scx) as i64;
                let dy = (cy - scy) as i64;
                let (primary, secondary) = match direction {
                    "left" if dx < -24 => (-dx, dy.abs()),
                    "right" if dx > 24 => (dx, dy.abs()),
                    "up" if dy < -24 => (-dy, dx.abs()),
                    "down" if dy > 24 => (dy, dx.abs()),
                    _ => continue,
                };
                // Directional cone preference: penalize perpendicular offset heavily
                let score = primary + secondary * 4;
                if best.map(|(bs, _)| score < bs).unwrap_or(true) {
                    best = Some((score, h));
                }
            }

            if let Some((_, target)) = best {
                let mut st = tiler_lock();
                let list = &mut st.workspace_order[ws_idx];
                if let (Some(a), Some(b)) = (
                    list.iter().position(|&x| x == active_hwnd),
                    list.iter().position(|&x| x == target),
                ) {
                    list.swap(a, b);
                }
            }
        }
    }
    #[cfg(not(windows))]
    {
        let _ = direction;
    }
    reconcile_windows(windows, Some(active_hwnd), true)
}

/// Instant Hyprland-style workspace switching (1..=5) with async hide/show & crash recovery.
pub fn switch_workspace(target_ws: u8, current_windows: &[WindowInfo]) -> WorkspaceSnapshot {
    let target = target_ws.clamp(1, 5);

    #[cfg(windows)]
    {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{ShowWindowAsync, SW_HIDE};

        let (to_hide, to_show, preferred_focus, snap) = {
            let mut st = tiler_lock();
            prune_dead_locked(&mut st);

            let cur = st.active_workspace;
            for w in current_windows {
                if !st.hidden_by_ws.contains_key(&w.hwnd) && is_safe_user_hwnd(w.hwnd) {
                    st.hwnd_workspace.entry(w.hwnd).or_insert(cur);
                }
            }

            if cur == target {
                return build_snapshot_locked(&st);
            }

            st.monocle_hwnd = None;
            let mut hide_list = Vec::new();
            let mut show_records = Vec::new();

            for (&h, &ws) in &st.hwnd_workspace {
                if !is_safe_user_hwnd(h) {
                    continue;
                }
                if ws == target {
                    let rec = st.hidden_by_ws.get(&h).copied().unwrap_or_else(|| HiddenWindowRecord {
                        hwnd: h,
                        pid: hwnd_pid(h),
                        was_maximized: false,
                        was_minimized: false,
                    });
                    show_records.push(rec);
                } else if ws == cur {
                    hide_list.push(h);
                }
            }

            for &h in &hide_list {
                st.hidden_by_ws.insert(h, capture_hidden_record(h));
            }
            for rec in &show_records {
                st.hidden_by_ws.remove(&rec.hwnd);
            }

            let all_hidden: Vec<HiddenWindowRecord> = st.hidden_by_ws.values().copied().collect();
            persist_hidden_recovery(&all_hidden);

            st.active_workspace = target;
            if show_records.is_empty() {
                st.last_active_title.clear();
            }
            let pref = st.last_focused_per_ws[(target - 1) as usize]
                .filter(|h| show_records.iter().any(|r| r.hwnd == *h))
                .or_else(|| show_records.first().map(|r| r.hwnd));
            let snap = build_snapshot_locked(&st);
            (hide_list, show_records, pref, snap)
        };

        for h in to_hide {
            unsafe {
                let _ = ShowWindowAsync(HWND(h as *mut _), SW_HIDE);
            }
        }
        for rec in to_show {
            restore_hidden_record_async(rec);
        }
        if let Some(fc) = preferred_focus {
            let _ = activate_window(fc);
        }
        return snap;
    }

    #[cfg(not(windows))]
    {
        let _ = (target, current_windows);
        snapshot()
    }
}

/// Moves the focused user window to workspace `target_ws` (1..=5).
pub fn move_window_to_workspace(hwnd_val: isize, target_ws: u8) -> WorkspaceSnapshot {
    if !is_safe_user_hwnd(hwnd_val) {
        return snapshot();
    }
    let target = target_ws.clamp(1, 5);
    let mut should_hide = false;
    let snap = {
        let mut st = tiler_lock();
        prune_dead_locked(&mut st);
        st.hwnd_workspace.insert(hwnd_val, target);
        if st.monocle_hwnd == Some(hwnd_val) {
            st.monocle_hwnd = None;
        }
        let target_idx = (target - 1) as usize;
        for (idx, list) in st.workspace_order.iter_mut().enumerate() {
            if idx != target_idx {
                list.retain(|&h| h != hwnd_val);
            } else if !list.contains(&hwnd_val) {
                list.push(hwnd_val);
            }
        }
        st.last_focused_per_ws[target_idx] = Some(hwnd_val);
        if target != st.active_workspace {
            st.hidden_by_ws.insert(hwnd_val, capture_hidden_record(hwnd_val));
            let all_hidden: Vec<HiddenWindowRecord> = st.hidden_by_ws.values().copied().collect();
            persist_hidden_recovery(&all_hidden);
            should_hide = true;
        }
        build_snapshot_locked(&st)
    };
    #[cfg(windows)]
    if should_hide {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{ShowWindowAsync, SW_HIDE};
        unsafe {
            let _ = ShowWindowAsync(HWND(hwnd_val as *mut _), SW_HIDE);
        }
    }
    snap
}

/// Promotes the focused user window to the Master (slot 0) position and re-tiles immediately.
pub fn swap_with_master(active_hwnd: isize, windows: &[WindowInfo]) -> WorkspaceSnapshot {
    if !is_safe_user_hwnd(active_hwnd) {
        return snapshot();
    }
    {
        let mut st = tiler_lock();
        st.monocle_hwnd = None;
        let ws_idx = (st.active_workspace - 1) as usize;
        if let Some(pos) = st.workspace_order[ws_idx].iter().position(|&h| h == active_hwnd) {
            if pos > 0 {
                st.workspace_order[ws_idx].swap(0, pos);
            } else if st.workspace_order[ws_idx].len() > 1 {
                st.workspace_order[ws_idx].swap(0, 1);
            }
        }
    }
    reconcile_windows(windows, Some(active_hwnd), true)
}

/// Toggles floating status on the focused user window.
pub fn toggle_float_window(hwnd_val: isize, windows: &[WindowInfo]) -> (bool, WorkspaceSnapshot) {
    if !is_safe_user_hwnd(hwnd_val) {
        return (false, snapshot());
    }
    let is_now_floating = {
        let mut st = tiler_lock();
        if st.monocle_hwnd == Some(hwnd_val) {
            st.monocle_hwnd = None;
        }
        if st.floating_hwnds.contains(&hwnd_val) {
            st.floating_hwnds.remove(&hwnd_val);
            false
        } else {
            st.floating_hwnds.insert(hwnd_val);
            true
        }
    };
    let snap = reconcile_windows(windows, Some(hwnd_val), true);
    (is_now_floating, snap)
}

/// Directional Hyprland-style keyboard focus with perpendicular cone weighting.
pub fn focus_direction(direction: &str, active_hwnd: isize, windows: &[WindowInfo]) -> Option<isize> {
    if !is_safe_user_hwnd(active_hwnd) {
        return None;
    }
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::{HWND, RECT};
        use windows::Win32::UI::WindowsAndMessaging::GetWindowRect;

        let mut src_rc = RECT::default();
        if unsafe { GetWindowRect(HWND(active_hwnd as *mut _), &mut src_rc).is_err() } {
            return None;
        }
        let scx = (src_rc.left + src_rc.right) / 2;
        let scy = (src_rc.top + src_rc.bottom) / 2;

        let hidden: HashSet<isize> = {
            let st = tiler_lock();
            st.hidden_by_ws.keys().copied().collect()
        };

        let mut best: Option<(i64, isize)> = None;
        for w in windows {
            if w.hwnd == active_hwnd || w.is_minimized || hidden.contains(&w.hwnd) {
                continue;
            }
            let mut rc = RECT::default();
            if unsafe { GetWindowRect(HWND(w.hwnd as *mut _), &mut rc).is_err() } {
                continue;
            }
            let cx = (rc.left + rc.right) / 2;
            let cy = (rc.top + rc.bottom) / 2;
            let dx = (cx - scx) as i64;
            let dy = (cy - scy) as i64;
            let (primary, secondary) = match direction {
                "left" if dx < -24 => (-dx, dy.abs()),
                "right" if dx > 24 => (dx, dy.abs()),
                "up" if dy < -24 => (-dy, dx.abs()),
                "down" if dy > 24 => (dy, dx.abs()),
                _ => continue,
            };
            let score = primary + secondary * 4;
            if best.map(|(bs, _)| score < bs).unwrap_or(true) {
                best = Some((score, w.hwnd));
            }
        }
        if let Some((_, target)) = best {
            let _ = activate_window(target);
            return Some(target);
        }
        None
    }
    #[cfg(not(windows))]
    {
        let _ = (direction, active_hwnd, windows);
        None
    }
}

/// Cleanly closes the active user window via `WM_CLOSE` (guarded against own PID & shell windows).
pub fn close_active_window(hwnd_val: isize) -> bool {
    if !is_safe_user_hwnd(hwnd_val) {
        return false;
    }
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
        use windows::Win32::UI::WindowsAndMessaging::{PostMessageW, WM_CLOSE};
        unsafe { PostMessageW(HWND(hwnd_val as *mut _), WM_CLOSE, WPARAM(0), LPARAM(0)).is_ok() }
    }
    #[cfg(not(windows))]
    {
        let _ = hwnd_val;
        false
    }
}

/// Restores EVERY workspace-hidden window and clears EVERY custom DWM border, caption,
/// text color, and corner preference. Safe to call from Exit, Restore, and panic hooks.
pub fn restore_all_on_exit() {
    AUTO_TILING_ATOMIC.store(false, Ordering::Relaxed);
    let (hidden, bordered) = {
        let mut st = tiler_lock();
        let h: Vec<HiddenWindowRecord> = st.hidden_by_ws.drain().map(|(_, r)| r).collect();
        let b: Vec<isize> = st.applied_chrome.drain().map(|(k, _)| k).collect();
        st.active_workspace = 1;
        st.monocle_hwnd = None;
        st.last_active_title.clear();
        (h, b)
    };
    persist_hidden_recovery(&[]);
    for rec in hidden {
        restore_hidden_record_async(rec);
    }
    let reset_chrome = AppliedChrome {
        border: DWMWA_COLOR_DEFAULT,
        caption: Some(DWMWA_COLOR_DEFAULT),
        text: Some(DWMWA_COLOR_DEFAULT),
        sharp: Some(false),
    };
    for h in bordered {
        if is_hwnd_alive(h) {
            apply_dwm_chrome_raw(h, reset_chrome);
        }
    }
}
