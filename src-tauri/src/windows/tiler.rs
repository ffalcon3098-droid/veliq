//! Native Windows 11 Hyprland-style BSP Auto-Tiler, Zero-Lag DWM Active Chrome
//! (Border + Caption + Text + Sharp Corners), 1–5 Instant Virtual Workspaces,
//! Master Split Ratio, Directional Swap, and Monocle mode.

use crate::windows::activation::activate_window;
use crate::windows::monitors::get_monitors;
use crate::windows::WindowInfo;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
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

#[derive(Debug, Clone, Copy)]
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

struct TilerState {
    auto_tiling: bool,
    gap_px: u32,
    active_border: bool,
    sharp_corners: bool,
    master_ratio: f32,
    monocle_hwnd: Option<isize>,
    active_workspace: u8,
    /// Assigned workspace (1..=5) for each tracked user HWND.
    hwnd_workspace: HashMap<isize, u8>,
    /// Stable BSP ordering per workspace so retiling doesn't shuffle windows randomly.
    workspace_order: [Vec<isize>; 5],
    /// Windows explicitly hidden by workspace switching (restored on exit / reset).
    hidden_by_ws: HashSet<isize>,
    /// User-toggled floating windows ignored by auto-tiling.
    floating_hwnds: HashSet<isize>,
    /// HWNDs whose DWM chrome we modified so we can cleanly restore them.
    bordered_hwnds: HashSet<isize>,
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
            hidden_by_ws: HashSet::new(),
            floating_hwnds: HashSet::new(),
            bordered_hwnds: HashSet::new(),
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
fn is_tileable_hwnd(hwnd_val: isize, exe_path: &str) -> bool {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongW, GetWindowRect, IsIconic, IsWindow, IsWindowVisible, GWL_EXSTYLE, GWL_STYLE,
        WS_CHILD, WS_EX_TOOLWINDOW, WS_POPUP, WS_THICKFRAME,
    };

    let stem = std::path::Path::new(exe_path)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if TILER_SKIP_STEMS.iter().any(|s| *s == stem) {
        return false;
    }

    let hwnd = HWND(hwnd_val as *mut _);
    if hwnd.0.is_null() {
        return false;
    }
    unsafe {
        if !IsWindow(hwnd).as_bool() || !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool()
        {
            return false;
        }
        let style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
        let ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        if (style & WS_CHILD.0) != 0 || (style & WS_POPUP.0) != 0 {
            return false;
        }
        if (style & WS_THICKFRAME.0) == 0 {
            return false;
        }
        if (ex_style & WS_EX_TOOLWINDOW.0) != 0 {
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
fn is_tileable_hwnd(_hwnd_val: isize, _exe_path: &str) -> bool {
    false
}

#[cfg(windows)]
fn apply_dwm_chrome(
    hwnd_val: isize,
    border_colorref: u32,
    caption_colorref: Option<u32>,
    text_colorref: Option<u32>,
    sharp_corners: Option<bool>,
    force_dark: bool,
) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_CAPTION_COLOR, DWMWA_TEXT_COLOR,
        DWMWA_USE_IMMERSIVE_DARK_MODE, DWMWA_WINDOW_CORNER_PREFERENCE,
    };
    let hwnd = HWND(hwnd_val as *mut _);
    if hwnd.0.is_null() {
        return;
    }
    unsafe {
        if force_dark {
            let dark: u32 = 1;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_USE_IMMERSIVE_DARK_MODE,
                &dark as *const u32 as *const _,
                std::mem::size_of::<u32>() as u32,
            );
        }
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_BORDER_COLOR,
            &border_colorref as *const u32 as *const _,
            std::mem::size_of::<u32>() as u32,
        );
        if let Some(cap) = caption_colorref {
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_CAPTION_COLOR,
                &cap as *const u32 as *const _,
                std::mem::size_of::<u32>() as u32,
            );
        }
        if let Some(txt) = text_colorref {
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_TEXT_COLOR,
                &txt as *const u32 as *const _,
                std::mem::size_of::<u32>() as u32,
            );
        }
        if let Some(sharp) = sharp_corners {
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
fn apply_dwm_chrome(
    _hwnd_val: isize,
    _border_colorref: u32,
    _caption_colorref: Option<u32>,
    _text_colorref: Option<u32>,
    _sharp_corners: Option<bool>,
    _force_dark: bool,
) {
}

#[cfg(windows)]
fn place_window_visual_rect(hwnd_val: isize, x: i32, y: i32, w: i32, h: i32) {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowRect, IsZoomed, SetWindowPos, ShowWindow, SW_RESTORE, SWP_NOACTIVATE,
        SWP_NOZORDER,
    };

    let hwnd = HWND(hwnd_val as *mut _);
    if hwnd.0.is_null() || w < 120 || h < 100 {
        return;
    }
    unsafe {
        if IsZoomed(hwnd).as_bool() {
            let _ = ShowWindow(hwnd, SW_RESTORE);
        }
        let mut wr = RECT::default();
        let mut ef = RECT::default();
        let (pad_l, pad_t, pad_r, pad_b) = if GetWindowRect(hwnd, &mut wr).is_ok()
            && DwmGetWindowAttribute(
                hwnd,
                DWMWA_EXTENDED_FRAME_BOUNDS,
                &mut ef as *mut RECT as *mut _,
                std::mem::size_of::<RECT>() as u32,
            )
            .is_ok()
            && ef.right > ef.left
            && ef.bottom > ef.top
        {
            (
                (ef.left - wr.left).clamp(0, 16),
                (ef.top - wr.top).clamp(0, 16),
                (wr.right - ef.right).clamp(0, 16),
                (wr.bottom - ef.bottom).clamp(0, 16),
            )
        } else {
            (0, 0, 0, 0)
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
            SWP_NOZORDER | SWP_NOACTIVATE,
        );
    }
}

#[cfg(not(windows))]
fn place_window_visual_rect(_hwnd_val: isize, _x: i32, _y: i32, _w: i32, _h: i32) {}

/// Recursive Hyprland-style BSP Dwindle layout calculator with configurable master ratio.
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
    let mut x = ax + gap;
    let mut y = ay + gap;
    let mut w = (aw - gap * 2).max(200);
    let mut h = (ah - gap * 2).max(160);
    let ratio = master_ratio.clamp(0.30, 0.75);

    let mut out = Vec::with_capacity(count);
    for idx in 0..count {
        if idx == count - 1 {
            out.push((x, y, w, h));
            break;
        }
        let split_horizontal = idx % 2 == 0;
        let frac = if idx == 0 { ratio } else { 0.5 };
        if split_horizontal {
            let left_w = (((w - gap) as f32 * frac).round() as i32)
                .clamp(180, (w - gap - 180).max(180));
            out.push((x, y, left_w, h));
            x += left_w + gap;
            w = (w - left_w - gap).max(160);
        } else {
            let top_h = (((h - gap) as f32 * frac).round() as i32)
                .clamp(150, (h - gap - 150).max(150));
            out.push((x, y, w, top_h));
            y += top_h + gap;
            h = (h - top_h - gap).max(140);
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

pub fn configure(auto_tiling: bool, gap_px: u32, active_border: bool, sharp_corners: bool) {
    AUTO_TILING_ATOMIC.store(auto_tiling, Ordering::Relaxed);
    let (border_turned_off, corners_changed, palette, active_hwnd, tracked) = {
        let mut st = tiler_lock();
        let b_off = st.active_border && !active_border;
        let c_changed = st.sharp_corners != sharp_corners;
        st.auto_tiling = auto_tiling;
        st.gap_px = gap_px.clamp(0, 32);
        st.active_border = active_border;
        st.sharp_corners = sharp_corners;
        if !auto_tiling {
            st.monocle_hwnd = None;
        }
        let tracked: Vec<isize> = if b_off {
            st.bordered_hwnds.drain().collect()
        } else {
            st.bordered_hwnds.iter().copied().collect()
        };
        (b_off, c_changed, st.palette, st.last_active_hwnd, tracked)
    };

    if border_turned_off {
        for h in tracked {
            if is_hwnd_alive(h) {
                apply_dwm_chrome(
                    h,
                    DWMWA_COLOR_DEFAULT,
                    Some(DWMWA_COLOR_DEFAULT),
                    Some(DWMWA_COLOR_DEFAULT),
                    Some(sharp_corners),
                    false,
                );
            }
        }
    } else if corners_changed {
        let active_col = rgb_to_colorref(palette.active_rgb);
        let inactive_col = rgb_to_colorref(palette.inactive_rgb);
        let cap_col = Some(rgb_to_colorref(palette.caption_rgb));
        let txt_col = Some(rgb_to_colorref(palette.text_rgb));
        for h in tracked {
            if is_hwnd_alive(h) {
                let col = if active_border {
                    if Some(h) == active_hwnd {
                        active_col
                    } else {
                        inactive_col
                    }
                } else {
                    DWMWA_COLOR_DEFAULT
                };
                apply_dwm_chrome(
                    h,
                    col,
                    if active_border { cap_col } else { None },
                    if active_border { txt_col } else { None },
                    Some(sharp_corners),
                    active_border,
                );
            }
        }
    }
}

pub fn set_border_palette(palette: BorderPalette) {
    let (enabled, sharp, active_hwnd, others) = {
        let mut st = tiler_lock();
        st.palette = palette;
        (
            st.active_border,
            st.sharp_corners,
            st.last_active_hwnd,
            st.bordered_hwnds.iter().copied().collect::<Vec<_>>(),
        )
    };
    if !enabled {
        return;
    }
    let active_col = rgb_to_colorref(palette.active_rgb);
    let inactive_col = rgb_to_colorref(palette.inactive_rgb);
    let cap_col = Some(rgb_to_colorref(palette.caption_rgb));
    let txt_col = Some(rgb_to_colorref(palette.text_rgb));
    for h in others {
        if is_hwnd_alive(h) {
            let col = if Some(h) == active_hwnd {
                active_col
            } else {
                inactive_col
            };
            apply_dwm_chrome(h, col, cap_col, txt_col, Some(sharp), true);
        }
    }
    if let Some(ah) = active_hwnd {
        if is_hwnd_alive(ah) {
            apply_dwm_chrome(ah, active_col, cap_col, txt_col, Some(sharp), true);
        }
    }
}

/// Zero-latency WinEvent callback invoked immediately on `EVENT_SYSTEM_FOREGROUND`
/// so the Win11 DWM border & sharp corners switch in <1ms without waiting for scan debounce.
pub fn on_foreground_hwnd_instant(hwnd_val: isize) {
    if !is_hwnd_alive(hwnd_val) {
        return;
    }
    let (enabled, sharp, palette, prev_active) = {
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
        st.bordered_hwnds.insert(hwnd_val);
        (st.active_border, st.sharp_corners, st.palette, prev)
    };

    if enabled {
        let active_col = rgb_to_colorref(palette.active_rgb);
        let inactive_col = rgb_to_colorref(palette.inactive_rgb);
        let cap_col = Some(rgb_to_colorref(palette.caption_rgb));
        let txt_col = Some(rgb_to_colorref(palette.text_rgb));
        if let Some(prev) = prev_active {
            if prev != hwnd_val && is_hwnd_alive(prev) {
                apply_dwm_chrome(prev, inactive_col, cap_col, txt_col, Some(sharp), true);
            }
        }
        apply_dwm_chrome(hwnd_val, active_col, cap_col, txt_col, Some(sharp), true);
    } else if sharp {
        apply_dwm_chrome(hwnd_val, DWMWA_COLOR_DEFAULT, None, None, Some(true), false);
    }
}

pub fn snapshot() -> WorkspaceSnapshot {
    let mut st = tiler_lock();
    prune_dead_locked(&mut st);
    build_snapshot_locked(&st)
}

fn prune_dead_locked(st: &mut TilerState) {
    st.hwnd_workspace.retain(|h, _| is_hwnd_alive(*h));
    st.hidden_by_ws.retain(|h| is_hwnd_alive(*h));
    st.floating_hwnds.retain(|h| is_hwnd_alive(*h));
    st.bordered_hwnds.retain(|h| is_hwnd_alive(*h));
    if let Some(mh) = st.monocle_hwnd {
        if !is_hwnd_alive(mh) {
            st.monocle_hwnd = None;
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

/// Reconciles newly opened/closed windows and active focus against BSP layout & DWM chrome.
pub fn reconcile_windows(
    windows: &[WindowInfo],
    active_hwnd: Option<isize>,
    force_retile: bool,
) -> WorkspaceSnapshot {
    let (
        should_tile,
        gap,
        master_ratio,
        monocle_hwnd,
        border_on,
        sharp,
        palette,
        prev_active,
        to_tile_hwnds,
        all_visible_user,
        snap,
    ) = {
        let mut st = tiler_lock();
        prune_dead_locked(&mut st);

        let cur_ws = st.active_workspace;
        let ws_idx = (cur_ws - 1) as usize;
        let mut order_changed = false;

        let mut visible_tileable: Vec<isize> = Vec::new();
        let mut all_user: Vec<isize> = Vec::new();

        for w in windows {
            if st.hidden_by_ws.contains(&w.hwnd) {
                continue;
            }
            let assigned = *st.hwnd_workspace.entry(w.hwnd).or_insert(cur_ws);
            if assigned != cur_ws {
                continue;
            }
            all_user.push(w.hwnd);
            if st.active_border || st.sharp_corners {
                st.bordered_hwnds.insert(w.hwnd);
            }
            if !st.floating_hwnds.contains(&w.hwnd) && is_tileable_hwnd(w.hwnd, &w.exe_path) {
                visible_tileable.push(w.hwnd);
                if !st.workspace_order[ws_idx].contains(&w.hwnd) {
                    st.workspace_order[ws_idx].push(w.hwnd);
                    order_changed = true;
                }
            }
        }

        let before_len = st.workspace_order[ws_idx].len();
        st.workspace_order[ws_idx].retain(|h| visible_tileable.contains(h));
        if st.workspace_order[ws_idx].len() != before_len {
            order_changed = true;
        }

        let prev_active = st.last_active_hwnd;
        if let Some(ah) = active_hwnd {
            if let Some(aw) = windows.iter().find(|w| w.hwnd == ah) {
                st.last_active_hwnd = Some(ah);
                st.last_active_title = aw.title.clone();
                if st.active_border || st.sharp_corners {
                    st.bordered_hwnds.insert(ah);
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
            st.active_border,
            st.sharp_corners,
            st.palette,
            prev_active,
            ordered,
            all_user,
            snap,
        )
    };

    if border_on || sharp {
        let active_col = rgb_to_colorref(palette.active_rgb);
        let inactive_col = rgb_to_colorref(palette.inactive_rgb);
        let cap_col = if border_on {
            Some(rgb_to_colorref(palette.caption_rgb))
        } else {
            None
        };
        let txt_col = if border_on {
            Some(rgb_to_colorref(palette.text_rgb))
        } else {
            None
        };
        for &h in &all_visible_user {
            if is_hwnd_alive(h) {
                let col = if border_on {
                    if Some(h) == active_hwnd {
                        active_col
                    } else {
                        inactive_col
                    }
                } else {
                    DWMWA_COLOR_DEFAULT
                };
                apply_dwm_chrome(h, col, cap_col, txt_col, Some(sharp), border_on);
            }
        }
        if let Some(prev) = prev_active {
            if Some(prev) != active_hwnd && !all_visible_user.contains(&prev) && is_hwnd_alive(prev)
            {
                apply_dwm_chrome(
                    prev,
                    if border_on {
                        inactive_col
                    } else {
                        DWMWA_COLOR_DEFAULT
                    },
                    cap_col,
                    txt_col,
                    Some(sharp),
                    border_on,
                );
            }
        }
    }

    if should_tile && !to_tile_hwnds.is_empty() {
        let monitors = get_monitors();
        if !monitors.is_empty() {
            if let Some(mh) = monocle_hwnd {
                if to_tile_hwnds.contains(&mh) && is_hwnd_alive(mh) {
                    let mi = monitor_index_for_hwnd(mh, &monitors);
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

            let mut per_mon: HashMap<usize, Vec<isize>> = HashMap::new();
            for h in to_tile_hwnds {
                let mi = monitor_index_for_hwnd(h, &monitors);
                per_mon.entry(mi).or_default().push(h);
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

/// Toggles Monocle (full tiled canvas focus) for the active window.
pub fn toggle_monocle(active_hwnd: isize, windows: &[WindowInfo]) -> (bool, WorkspaceSnapshot) {
    let is_now_monocle = {
        let mut st = tiler_lock();
        if st.monocle_hwnd == Some(active_hwnd) {
            st.monocle_hwnd = None;
            false
        } else {
            st.monocle_hwnd = Some(active_hwnd);
            true
        }
    };
    let snap = reconcile_windows(windows, Some(active_hwnd), true);
    (is_now_monocle, snap)
}

/// Swaps the focused window in the BSP order with its directional neighbor (`left`, `right`, `up`, `down`).
pub fn swap_direction(
    direction: &str,
    active_hwnd: isize,
    windows: &[WindowInfo],
) -> WorkspaceSnapshot {
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::{HWND, RECT};
        use windows::Win32::UI::WindowsAndMessaging::GetWindowRect;

        let mut src_rc = RECT::default();
        if unsafe { GetWindowRect(HWND(active_hwnd as *mut _), &mut src_rc).is_ok() } {
            let scx = (src_rc.left + src_rc.right) / 2;
            let scy = (src_rc.top + src_rc.bottom) / 2;

            let (ws_idx, ordered) = {
                let st = tiler_lock();
                let idx = (st.active_workspace - 1) as usize;
                (idx, st.workspace_order[idx].clone())
            };

            let mut best: Option<(i64, isize)> = None;
            for &h in &ordered {
                if h == active_hwnd {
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
                let valid = match direction {
                    "left" => dx < -24,
                    "right" => dx > 24,
                    "up" => dy < -24,
                    "down" => dy > 24,
                    _ => false,
                };
                if !valid {
                    continue;
                }
                let dist = dx * dx + dy * dy;
                if best.map(|(bd, _)| dist < bd).unwrap_or(true) {
                    best = Some((dist, h));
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

/// Instant Hyprland-style workspace switching (1..=5).
pub fn switch_workspace(target_ws: u8, current_windows: &[WindowInfo]) -> WorkspaceSnapshot {
    let target = target_ws.clamp(1, 5);

    #[cfg(windows)]
    {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_HIDE, SW_SHOWNOACTIVATE};

        let (to_hide, to_show, snap) = {
            let mut st = tiler_lock();
            prune_dead_locked(&mut st);

            let cur = st.active_workspace;
            for w in current_windows {
                if !st.hidden_by_ws.contains(&w.hwnd) {
                    st.hwnd_workspace.entry(w.hwnd).or_insert(cur);
                }
            }

            if cur == target {
                return build_snapshot_locked(&st);
            }

            st.monocle_hwnd = None;
            let mut hide_list = Vec::new();
            let mut show_list = Vec::new();

            for (&h, &ws) in &st.hwnd_workspace {
                if !is_hwnd_alive(h) {
                    continue;
                }
                if ws == target {
                    show_list.push(h);
                } else if ws == cur {
                    hide_list.push(h);
                }
            }

            for &h in &hide_list {
                st.hidden_by_ws.insert(h);
            }
            for &h in &show_list {
                st.hidden_by_ws.remove(&h);
            }

            st.active_workspace = target;
            let snap = build_snapshot_locked(&st);
            (hide_list, show_list, snap)
        };

        for h in to_hide {
            unsafe {
                let _ = ShowWindow(HWND(h as *mut _), SW_HIDE);
            }
        }
        let mut focus_candidate: Option<isize> = None;
        for h in to_show {
            unsafe {
                let _ = ShowWindow(HWND(h as *mut _), SW_SHOWNOACTIVATE);
            }
            focus_candidate = Some(h);
        }
        if let Some(fc) = focus_candidate {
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

/// Moves the currently focused window to workspace `target_ws` (1..=5).
pub fn move_window_to_workspace(hwnd_val: isize, target_ws: u8) -> WorkspaceSnapshot {
    let target = target_ws.clamp(1, 5);
    let mut should_hide = false;
    let snap = {
        let mut st = tiler_lock();
        prune_dead_locked(&mut st);
        if is_hwnd_alive(hwnd_val) {
            st.hwnd_workspace.insert(hwnd_val, target);
            if st.monocle_hwnd == Some(hwnd_val) {
                st.monocle_hwnd = None;
            }
            for (idx, list) in st.workspace_order.iter_mut().enumerate() {
                if idx != (target - 1) as usize {
                    list.retain(|&h| h != hwnd_val);
                }
            }
            if target != st.active_workspace {
                st.hidden_by_ws.insert(hwnd_val);
                should_hide = true;
            }
        }
        build_snapshot_locked(&st)
    };
    #[cfg(windows)]
    if should_hide {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_HIDE};
        unsafe {
            let _ = ShowWindow(HWND(hwnd_val as *mut _), SW_HIDE);
        }
    }
    snap
}

/// Promotes the focused window to the Master (slot 0) position and re-tiles immediately.
pub fn swap_with_master(active_hwnd: isize, windows: &[WindowInfo]) -> WorkspaceSnapshot {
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

/// Toggles floating status on the focused window (exempting it from BSP auto-tiling).
pub fn toggle_float_window(hwnd_val: isize, windows: &[WindowInfo]) -> (bool, WorkspaceSnapshot) {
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

/// Directional Hyprland-style keyboard focus (`left`, `right`, `up`, `down`).
pub fn focus_direction(direction: &str, active_hwnd: isize, windows: &[WindowInfo]) -> Option<isize> {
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

        let hidden = {
            let st = tiler_lock();
            st.hidden_by_ws.clone()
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
            let valid = match direction {
                "left" => dx < -24,
                "right" => dx > 24,
                "up" => dy < -24,
                "down" => dy > 24,
                _ => false,
            };
            if !valid {
                continue;
            }
            let dist = dx * dx + dy * dy;
            if best.map(|(bd, _)| dist < bd).unwrap_or(true) {
                best = Some((dist, w.hwnd));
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

/// Cleanly closes the active user window via `WM_CLOSE`.
pub fn close_active_window(hwnd_val: isize) -> bool {
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
        use windows::Win32::UI::WindowsAndMessaging::{PostMessageW, WM_CLOSE};
        if !is_hwnd_alive(hwnd_val) {
            return false;
        }
        unsafe { PostMessageW(HWND(hwnd_val as *mut _), WM_CLOSE, WPARAM(0), LPARAM(0)).is_ok() }
    }
    #[cfg(not(windows))]
    {
        let _ = hwnd_val;
        false
    }
}

/// Restores EVERY workspace-hidden window and clears EVERY custom DWM window border,
/// caption color, text color, and corner preference.
pub fn restore_all_on_exit() {
    AUTO_TILING_ATOMIC.store(false, Ordering::Relaxed);
    let (hidden, bordered) = {
        let mut st = tiler_lock();
        let h: Vec<isize> = st.hidden_by_ws.drain().collect();
        let b: Vec<isize> = st.bordered_hwnds.drain().collect();
        st.active_workspace = 1;
        st.monocle_hwnd = None;
        (h, b)
    };
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_SHOWNOACTIVATE};
        for h in hidden {
            if is_hwnd_alive(h) {
                unsafe {
                    let _ = ShowWindow(HWND(h as *mut _), SW_SHOWNOACTIVATE);
                }
            }
        }
    }
    for h in bordered {
        if is_hwnd_alive(h) {
            apply_dwm_chrome(
                h,
                DWMWA_COLOR_DEFAULT,
                Some(DWMWA_COLOR_DEFAULT),
                Some(DWMWA_COLOR_DEFAULT),
                Some(false),
                false,
            );
        }
    }
}
