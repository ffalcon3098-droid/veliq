use crate::settings::DockSettings;
use crate::windows::monitors::{
    get_monitors, is_composition_enabled, is_fullscreen_window_on_monitor, monitor_for_index,
};
use crate::windows::taskbar::TaskbarIntegrationController;
use crate::windows::MonitorInfo;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{
    AppHandle, Emitter, EventTarget, Manager, PhysicalPosition, PhysicalSize, Position, Size,
    WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};
use tracing::{debug, info, warn};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::{
    DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_WINDOW_CORNER_PREFERENCE,
    DWMWCP_DONOTROUND, DWM_WINDOW_CORNER_PREFERENCE,
};
use windows::Win32::Graphics::Gdi::{SetWindowRgn, HRGN};
use windows::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
use windows::Win32::UI::WindowsAndMessaging::{
    GetClientRect, GetCursorPos, GetWindow, GetWindowLongW, GetWindowRect, SetWindowLongW,
    SetWindowPos, ShowWindow, GWL_EXSTYLE, GW_CHILD, GW_HWNDNEXT, HTTRANSPARENT, HWND_BOTTOM,
    HWND_TOPMOST, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOOWNERZORDER, SWP_NOSIZE,
    SWP_NOZORDER, SWP_SHOWWINDOW, SW_HIDE, SW_SHOWNOACTIVATE, WM_NCDESTROY, WM_NCHITTEST,
    WS_EX_APPWINDOW, WS_EX_CLIENTEDGE, WS_EX_DLGMODALFRAME, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
    WS_EX_TOPMOST, WS_EX_TRANSPARENT, WS_EX_WINDOWEDGE,
};

const DWMWA_COLOR_NONE_VALUE: u32 = 0xFFFFFFFE;
// Keep HWND flush with the visible dock pill (only 6 logical px for hover lift & top border)
// so buttons/links directly above the dock in Chrome/VS Code are never blocked by an invisible strip.
const HOVER_OVERFLOW_LOGICAL: f64 = 6.0;
const DOCK_HOVER_SUBCLASS_ID: usize = 0x5645_4C51; // "VELQ"

static CREATING_DOCK_WINDOWS: Mutex<Option<HashSet<String>>> = Mutex::new(None);
static CREATING_TOPBAR_WINDOWS: Mutex<Option<HashSet<String>>> = Mutex::new(None);
static AGENT_CENTER_CREATING: AtomicBool = AtomicBool::new(false);
static LAYOUT_ORBIT_CREATING: AtomicBool = AtomicBool::new(false);
static PANEL_CREATING: AtomicBool = AtomicBool::new(false);
static DESKTOP_HUD_CREATING: AtomicBool = AtomicBool::new(false);

unsafe extern "system" fn dock_hover_subclass(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _uid_subclass: usize,
    dw_ref_data: usize,
) -> LRESULT {
    if msg == WM_NCDESTROY {
        let _ = RemoveWindowSubclass(hwnd, Some(dock_hover_subclass), DOCK_HOVER_SUBCLASS_ID);
        return DefSubclassProc(hwnd, msg, wparam, lparam);
    }
    if msg == WM_NCHITTEST {
        let edge = (dw_ref_data & 0xFF) as u8;
        let band = (dw_ref_data >> 8) as i32;
        if band > 0 {
            let mut rc = RECT::default();
            if GetWindowRect(hwnd, &mut rc).is_ok() {
                let packed = lparam.0 as u32;
                let sx = packed as i16 as i32;
                let sy = (packed >> 16) as i16 as i32;
                let local_x = sx - rc.left;
                let local_y = sy - rc.top;
                let width = rc.right - rc.left;
                let height = rc.bottom - rc.top;
                let in_band = match edge {
                    1 => local_y >= height - band,
                    2 => local_x >= width - band,
                    3 => local_x < band,
                    _ => local_y < band,
                };
                if in_band {
                    return LRESULT(HTTRANSPARENT as isize);
                }
            }
        }
    }
    DefSubclassProc(hwnd, msg, wparam, lparam)
}

fn install_hover_hitband(hwnd_val: isize, edge: &str, band_px: i32) {
    let edge_code = match edge {
        "top" => 1usize,
        "left" => 2,
        "right" => 3,
        _ => 0,
    };
    let packed = edge_code | ((band_px.max(0) as usize) << 8);
    let hwnd = HWND(hwnd_val as *mut _);
    // SAFETY: Subclasses our own dock HWND via SetWindowSubclass; calling again with
    // the same ID updates dwRefData without a global mutex or leak.
    let _ = unsafe { SetWindowSubclass(hwnd, Some(dock_hover_subclass), DOCK_HOVER_SUBCLASS_ID, packed) };
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PanelState {
    pub kind: String, // "none" | "settings" | "popover" | "context" | "start"
    pub popover_id: Option<String>,
    pub context_app_key: Option<String>,
    pub source_label: String,
}

#[derive(Debug, Clone)]
pub struct DockSyncInput {
    pub settings: DockSettings,
    pub panel_state: PanelState,
    pub panel_anchor_x: Option<i32>,
    pub panel_anchor_y: Option<i32>,
    pub agent_center_open: bool,
    pub agent_center_detached: bool,
    pub agent_center_source_label: String,
    pub layout_orbit_open: bool,
    pub layout_orbit_studio: bool,
    pub layout_orbit_source_label: String,
    pub layout_orbit_anchor_x: f64,
    pub layout_orbit_anchor_y: f64,
    pub manually_hidden: bool,
    pub content_logical_widths: HashMap<String, u32>,
    pub content_logical_heights: HashMap<String, u32>,
    pub exclude_pid: u32,
    pub icon_slots: u32,
}

#[derive(Debug, Default)]
pub struct SharedDockState {
    pub manually_hidden: bool,
    pub agent_center_open: bool,
    pub agent_center_detached: bool,
    pub agent_center_opened_at: Option<Instant>,
    pub agent_center_source_label: String,
    pub layout_orbit_open: bool,
    pub layout_orbit_studio: bool,
    pub layout_orbit_source_label: String,
    pub layout_orbit_opened_at: Option<Instant>,
    pub layout_picker_open: bool,
    pub layout_orbit_anchor_x: f64,
    pub layout_orbit_anchor_y: f64,
    pub layout_orbit_origin_x: f64,
    pub layout_orbit_origin_y: f64,
    pub panel_state: PanelState,
    pub panel_anchor_x: Option<i32>,
    pub panel_anchor_y: Option<i32>,
    pub panel_opened_at: Option<std::time::Instant>,
    pub panel_shown_at: Option<std::time::Instant>,
    pub panel_closed_at: Option<(std::time::Instant, String, Option<String>)>,
    pub content_logical_widths: HashMap<String, u32>,
    pub content_logical_heights: HashMap<String, u32>,
}

impl SharedDockState {
    pub fn new() -> Self {
        Self {
            agent_center_source_label: "dock".to_string(),
            panel_state: PanelState {
                kind: "none".to_string(),
                popover_id: None,
                context_app_key: None,
                source_label: "dock".to_string(),
            },
            ..Self::default()
        }
    }

    pub fn snapshot_input(
        &self,
        settings: DockSettings,
        exclude_pid: u32,
        icon_slots: u32,
    ) -> DockSyncInput {
        DockSyncInput {
            settings,
            panel_state: self.panel_state.clone(),
            panel_anchor_x: self.panel_anchor_x,
            panel_anchor_y: self.panel_anchor_y,
            agent_center_open: self.agent_center_open,
            agent_center_detached: self.agent_center_detached,
            agent_center_source_label: if self.agent_center_source_label.is_empty() {
                "dock".to_string()
            } else {
                self.agent_center_source_label.clone()
            },
            layout_orbit_open: self.layout_orbit_open,
            layout_orbit_studio: self.layout_orbit_studio,
            layout_orbit_source_label: if self.layout_orbit_source_label.is_empty() {
                "dock".to_string()
            } else {
                self.layout_orbit_source_label.clone()
            },
            layout_orbit_anchor_x: self.layout_orbit_anchor_x,
            layout_orbit_anchor_y: self.layout_orbit_anchor_y,
            manually_hidden: self.manually_hidden,
            content_logical_widths: self.content_logical_widths.clone(),
            content_logical_heights: self.content_logical_heights.clone(),
            exclude_pid,
            icon_slots,
        }
    }
}

/// Main-thread-only executor for dock windows and Win32 AppBar/taskbar integration.
/// Never shares a `Mutex` with IPC threads, eliminating any possibility of re-entrant deadlocks
/// during `WebviewWindowBuilder::build()`, `SetWindowPos`, or `SHAppBarMessage`.
#[derive(Debug, Default)]
pub struct MainThreadDockRuntime {
    pub last_cursor_near_by_label: HashMap<String, Instant>,
    pub auto_hidden_by_label: HashMap<String, bool>,
    pub last_taskbar_enforce: Option<Instant>,
    pub last_mode: String,
    pub last_is_vertical: Option<bool>,
    pub last_layout_style: String,
    pub pending_recreate: bool,
    pub recreate_attempts: u8,
    pub last_recreate_retry: Option<Instant>,
    pub hide_after: HashMap<String, Instant>,
    pub faded_out_labels: HashSet<String>,
    pub last_geometries: HashMap<String, (i32, i32, u32, u32)>,
    pub geom_drift_retries: HashMap<String, ((i32, i32, u32, u32), u8)>,
    pub last_panel_geom: Option<(i32, i32, u32, u32)>,
    pub last_panel_open: bool,
    pub last_panel_kind: String,
    pub last_agent_center_geom: Option<(i32, i32, u32, u32)>,
    pub last_agent_center_open: bool,
    pub last_agent_center_pinned: Option<bool>,
    pub last_layout_orbit_geom: Option<(i32, i32, u32, u32)>,
    pub last_layout_orbit_open: bool,
    pub last_layout_orbit_origin: Option<(f64, f64)>,
    pub configured_dwm_hwnds: HashSet<isize>,
    pub is_auto_hidden: bool,
    pub is_fullscreen_hidden: bool,
    pub taskbar: TaskbarIntegrationController,
}

impl MainThreadDockRuntime {
    pub fn new() -> Self {
        Self {
            taskbar: TaskbarIntegrationController::new(),
            ..Self::default()
        }
    }

    pub fn composition_supported(settings: &DockSettings) -> bool {
        settings.transparent_mode && is_composition_enabled()
    }

    pub fn sync_all(&mut self, app: &AppHandle, input: &DockSyncInput) {
        let monitors = get_monitors();
        if monitors.is_empty() {
            warn!("No monitors detected when positioning dock");
            return;
        }

        let mode_changed = self.last_mode != input.settings.mode;
        if mode_changed {
            self.last_mode = input.settings.mode.clone();
            self.last_taskbar_enforce = None;
        }

        let is_vertical =
            input.settings.position == "left" || input.settings.position == "right";
        let orient_changed = self.last_is_vertical.map(|v| v != is_vertical).unwrap_or(false);
        let layout_changed = !self.last_layout_style.is_empty()
            && self.last_layout_style != input.settings.layout_style;
        self.last_is_vertical = Some(is_vertical);
        self.last_layout_style = input.settings.layout_style.clone();

        if orient_changed || layout_changed {
            self.last_geometries.clear();
            self.geom_drift_retries.clear();
            self.pending_recreate = true;
            self.recreate_attempts = 0;
            self.last_recreate_retry = None;
            self.auto_hidden_by_label.clear();
            self.last_cursor_near_by_label.clear();
            self.faded_out_labels.clear();
            if let Some(win) = app.get_webview_window("dock") {
                if let Ok(hwnd) = win.hwnd() {
                    let hwnd_val = hwnd.0 as isize;
                    self.taskbar.unregister_appbar_hwnd(hwnd_val);
                    self.configured_dwm_hwnds.remove(&hwnd_val);
                }
                let _ = win.hide();
                let _ = win.close();
            }
            self.close_extra_dock_windows(app, 1);
            info!("Closing dock windows to recreate cleanly for new orientation/layout");
        }

        if self.pending_recreate {
            let any_alive = app.get_webview_window("dock").is_some()
                || (1..8).any(|idx| app.get_webview_window(&format!("dock-{idx}")).is_some());
            if any_alive {
                const MAX_RECREATE_ATTEMPTS: u8 = 12;
                let retry_due = self
                    .last_recreate_retry
                    .map(|t| t.elapsed() >= Duration::from_millis(75))
                    .unwrap_or(true);
                if self.recreate_attempts >= MAX_RECREATE_ATTEMPTS {
                    warn!("Dock recreate gave up after {MAX_RECREATE_ATTEMPTS} attempts; reusing the surviving window");
                    self.pending_recreate = false;
                    self.recreate_attempts = 0;
                    self.last_recreate_retry = None;
                } else if !retry_due {
                    return;
                } else {
                    self.recreate_attempts += 1;
                    self.last_recreate_retry = Some(Instant::now());
                    let app_retry = app.clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(Duration::from_millis(75));
                        if let Some(st) =
                            app_retry.try_state::<std::sync::Arc<crate::commands::AppState>>()
                        {
                            st.sync_dock_window(&app_retry);
                        }
                    });
                    return;
                }
            } else {
                self.pending_recreate = false;
                self.recreate_attempts = 0;
                self.last_recreate_retry = None;
                info!("Recreating dock windows at native target geometry");
            }
        }

        if input.settings.mode == "replacement" {
            let explorer_restarted = self.taskbar.take_tray_hwnd_change();
            let should_enforce = self
                .last_taskbar_enforce
                .map(|t| t.elapsed() >= Duration::from_secs(15))
                .unwrap_or(true);
            // Only broadcast ABM_SETSTATE on mode switch or Explorer restart — calling it every 2s causes DWM/dock flicker.
            if mode_changed || explorer_restarted {
                self.taskbar.ensure_windows_taskbar_auto_hide(true);
            }
            if mode_changed || explorer_restarted || should_enforce {
                self.taskbar.enforce_native_taskbar_hidden(true);
                self.last_taskbar_enforce = Some(Instant::now());
            }
        } else {
            self.taskbar.unregister();
            self.last_taskbar_enforce = None;
        }

        let multi_monitor = input.settings.show_on_all_monitors && monitors.len() > 1;
        let panel_open = matches!(
            input.panel_state.kind.as_str(),
            "settings"
                | "command-palette"
                | "cheat-sheet"
                | "os-launcher"
                | "veliq-files"
                | "popover"
                | "context"
                | "start"
                | "folder"
                | "dock-menu"
        );

        if multi_monitor {
            if let Some(primary_win) = app.get_webview_window("dock") {
                self.sync_single_window(app, &primary_win, "dock", &monitors[0], input, panel_open, true);
            } else {
                spawn_create_dock_window(app, "dock", &monitors[0], input);
            }

            for (idx, monitor) in monitors.iter().enumerate().skip(1) {
                let label = format!("dock-{idx}");
                if let Some(win) = app.get_webview_window(&label) {
                    self.sync_single_window(app, &win, &label, monitor, input, panel_open, false);
                } else {
                    spawn_create_dock_window(app, &label, monitor, input);
                }
            }

            self.close_extra_dock_windows(app, monitors.len());
        } else {
            self.close_extra_dock_windows(app, 1);
            if let Some(monitor) = monitor_for_index(&monitors, input.settings.monitor_index) {
                if let Some(primary_win) = app.get_webview_window("dock") {
                    self.sync_single_window(app, &primary_win, "dock", &monitor, input, panel_open, true);
                } else {
                    spawn_create_dock_window(app, "dock", &monitor, input);
                }
            }
        }

        self.sync_topbar_windows(app, input, &monitors, multi_monitor, panel_open);
        self.sync_panel_window(app, input, &monitors);
        self.sync_agent_center_window(app, input, &monitors);
        self.sync_layout_orbit_window(app, input, &monitors);
        self.sync_desktop_hud_window(app, input, &monitors);
    }

    fn sync_desktop_hud_window(
        &mut self,
        app: &AppHandle,
        input: &DockSyncInput,
        monitors: &[MonitorInfo],
    ) {
        if !input.settings.show_desktop_hud {
            if let Some(win) = app.get_webview_window("desktop-hud") {
                if let Ok(hwnd) = win.hwnd() {
                    self.configured_dwm_hwnds.remove(&(hwnd.0 as isize));
                }
                let _ = win.close();
                self.last_geometries.remove("desktop-hud");
            }
            return;
        }
        let Some(monitor) = monitors.first() else {
            return;
        };
        let hud_win = match app.get_webview_window("desktop-hud") {
            Some(existing) => existing,
            None => {
                if DESKTOP_HUD_CREATING
                    .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                    .is_ok()
                {
                    let app_handle = app.clone();
                    let mon = monitor.clone();
                    std::thread::spawn(move || {
                        let created = create_desktop_hud_window(&app_handle, &mon).is_some();
                        let app_back = app_handle.clone();
                        let _ = app_handle.run_on_main_thread(move || {
                            DESKTOP_HUD_CREATING.store(false, Ordering::SeqCst);
                            if !created {
                                return;
                            }
                            if let Some(st) = app_back
                                .try_state::<std::sync::Arc<crate::commands::AppState>>()
                            {
                                st.sync_dock_window(&app_back);
                            }
                        });
                    });
                }
                return;
            }
        };

        self.ensure_dwm_clean(&hud_win);
        let scale = monitor.scale_factor.max(1.0);
        let phys_w = (336.0 * scale).round() as u32;
        let phys_h = (324.0 * scale).round() as u32;
        let target_x = monitor.work_x + monitor.work_width - phys_w as i32 - (24.0 * scale).round() as i32;
        let top_pad = if input.settings.veliq_os_mode { 18.0 } else { 58.0 };
        let target_y = monitor.work_y + (top_pad * scale).round() as i32;
        let next_geom = (target_x, target_y, phys_w, phys_h);

        if let Ok(raw) = hud_win.hwnd() {
            let hwnd = HWND(raw.0 as *mut _);
            if self.last_geometries.get("desktop-hud") != Some(&next_geom) {
                set_webview_bounds_clean(
                    &hud_win,
                    raw.0 as isize,
                    target_x,
                    target_y,
                    phys_w,
                    phys_h,
                );
                self.last_geometries.insert("desktop-hud".to_string(), next_geom);
            }
            unsafe {
                let ex = GetWindowLongW(hwnd, GWL_EXSTYLE);
                let next_ex = (ex | (WS_EX_TOOLWINDOW.0 | WS_EX_NOACTIVATE.0) as i32)
                    & !((WS_EX_APPWINDOW.0 | WS_EX_TOPMOST.0) as i32);
                if next_ex != ex {
                    let _ = SetWindowLongW(hwnd, GWL_EXSTYLE, next_ex);
                }
                let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                let _ = SetWindowPos(
                    hwnd,
                    HWND_BOTTOM,
                    target_x,
                    target_y,
                    phys_w as i32,
                    phys_h as i32,
                    SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_NOOWNERZORDER,
                );
            }
        }
    }

    fn close_topbar_windows(&mut self, app: &AppHandle, start_idx: usize) {
        if start_idx == 0 {
            if let Some(win) = app.get_webview_window("topbar") {
                if let Ok(hwnd) = win.hwnd() {
                    let hv = hwnd.0 as isize;
                    self.taskbar.unregister_appbar_hwnd(hv);
                    self.configured_dwm_hwnds.remove(&hv);
                }
                let _ = win.close();
                self.last_geometries.remove("topbar");
                self.geom_drift_retries.remove("topbar");
            }
        }
        for idx in start_idx.max(1)..8 {
            let label = format!("topbar-{idx}");
            if let Some(win) = app.get_webview_window(&label) {
                if let Ok(hwnd) = win.hwnd() {
                    let hv = hwnd.0 as isize;
                    self.taskbar.unregister_appbar_hwnd(hv);
                    self.configured_dwm_hwnds.remove(&hv);
                }
                let _ = win.close();
                self.last_geometries.remove(&label);
                self.geom_drift_retries.remove(&label);
            }
        }
    }

    fn sync_topbar_windows(
        &mut self,
        app: &AppHandle,
        input: &DockSyncInput,
        monitors: &[MonitorInfo],
        multi_monitor: bool,
        panel_open: bool,
    ) {
        if !input.settings.show_top_bar || input.settings.position == "top" {
            self.close_topbar_windows(app, 0);
            return;
        }

        if multi_monitor {
            if let Some(win) = app.get_webview_window("topbar") {
                self.sync_single_topbar(&win, "topbar", &monitors[0], input, panel_open);
            } else {
                spawn_create_topbar_window(app, "topbar", &monitors[0], input);
            }
            for (idx, monitor) in monitors.iter().enumerate().skip(1) {
                let label = format!("topbar-{idx}");
                if let Some(win) = app.get_webview_window(&label) {
                    self.sync_single_topbar(&win, &label, monitor, input, panel_open);
                } else {
                    spawn_create_topbar_window(app, &label, monitor, input);
                }
            }
            self.close_topbar_windows(app, monitors.len());
        } else {
            self.close_topbar_windows(app, 1);
            if let Some(monitor) = monitor_for_index(monitors, input.settings.monitor_index) {
                if let Some(win) = app.get_webview_window("topbar") {
                    self.sync_single_topbar(&win, "topbar", &monitor, input, panel_open);
                } else {
                    spawn_create_topbar_window(app, "topbar", &monitor, input);
                }
            }
        }
    }

    fn sync_single_topbar(
        &mut self,
        window: &WebviewWindow,
        label: &str,
        monitor: &MonitorInfo,
        input: &DockSyncInput,
        panel_open: bool,
    ) {
        self.ensure_dwm_clean(window);
        let fullscreen = if input.settings.hide_on_fullscreen && !panel_open {
            is_fullscreen_window_on_monitor(monitor, input.exclude_pid)
        } else {
            false
        };

        if input.manually_hidden || fullscreen {
            if let Ok(raw) = window.hwnd() {
                // Only unregister the TopBar AppBar on explicit manual hide — NEVER on fullscreen,
                // preventing rcWork == rcMonitor feedback loops with maximized apps.
                if input.manually_hidden {
                    self.taskbar.unregister_appbar_hwnd(raw.0 as isize);
                }
                unsafe {
                    let _ = ShowWindow(HWND(raw.0 as *mut _), SW_HIDE);
                }
            }
            if window.is_visible().unwrap_or(false) {
                let _ = window.hide();
            }
            return;
        }

        let scale = monitor.scale_factor.max(1.0);
        let (target_x, target_y, phys_width, phys_height) =
            topbar_phys_geometry(input, monitor, label, scale);
        let next_geom = (target_x, target_y, phys_width, phys_height);

        if let Ok(hwnd) = window.hwnd() {
            if input.settings.veliq_os_mode {
                let reserve_px = if input.settings.minimal_bar_mode {
                    (32.0 * scale).round() as i32
                } else {
                    (44.0 * scale).round() as i32
                };
                self.taskbar
                    .ensure_appbar_reserved(hwnd.0 as isize, monitor, reserve_px, "top");
            } else {
                self.taskbar.unregister_appbar_hwnd(hwnd.0 as isize);
            }
            let band_px = (4.0 * scale).round() as i32;
            install_hover_hitband(hwnd.0 as isize, "top", band_px);
            let mut cur_wr = RECT::default();
            let actual_geom = unsafe {
                if GetWindowRect(HWND(hwnd.0 as *mut _), &mut cur_wr).is_ok() {
                    Some((
                        cur_wr.left,
                        cur_wr.top,
                        (cur_wr.right - cur_wr.left).max(0) as u32,
                        (cur_wr.bottom - cur_wr.top).max(0) as u32,
                    ))
                } else {
                    None
                }
            };
            let geom_drifted = actual_geom
                .map(|a| {
                    (a.0 - next_geom.0).abs() > 2
                        || (a.1 - next_geom.1).abs() > 2
                        || a.2.abs_diff(next_geom.2) > 2
                        || a.3.abs_diff(next_geom.3) > 2
                })
                .unwrap_or(true);
            if self.last_geometries.get(label) != Some(&next_geom) || geom_drifted {
                set_webview_bounds_clean(
                    window,
                    hwnd.0 as isize,
                    target_x,
                    target_y,
                    phys_width,
                    phys_height,
                );
                self.last_geometries.insert(label.to_string(), next_geom);
            }
        }

        if !window.is_visible().unwrap_or(false) {
            if let Ok(raw) = window.hwnd() {
                let hwnd = HWND(raw.0 as *mut _);
                unsafe {
                    let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                    let _ = SetWindowPos(
                        hwnd,
                        HWND_TOPMOST,
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_NOOWNERZORDER,
                    );
                }
            } else {
                let _ = window.show();
            }
            self.ensure_dwm_clean(window);
        }
    }

    fn close_extra_dock_windows(&mut self, app: &AppHandle, active_count: usize) {
        for idx in active_count..8 {
            let label = format!("dock-{idx}");
            if let Some(win) = app.get_webview_window(&label) {
                if let Ok(hwnd) = win.hwnd() {
                    let hwnd_val = hwnd.0 as isize;
                    self.taskbar.unregister_appbar_hwnd(hwnd_val);
                    self.configured_dwm_hwnds.remove(&hwnd_val);
                }
                let _ = win.close();
                self.last_geometries.remove(&label);
                self.geom_drift_retries.remove(&label);
                self.auto_hidden_by_label.remove(&label);
                self.last_cursor_near_by_label.remove(&label);
                self.faded_out_labels.remove(&label);
                info!(label, "Closed extra secondary dock window");
            }
        }
    }

    fn ensure_dwm_clean(&mut self, window: &WebviewWindow) {
        if let Ok(hwnd) = window.hwnd() {
            let hwnd_val = hwnd.0 as isize;
            let first_time = self.configured_dwm_hwnds.insert(hwnd_val);
            configure_transparent_dwm_window(hwnd_val, first_time);
        }
    }

    fn sync_single_window(
        &mut self,
        app: &AppHandle,
        window: &WebviewWindow,
        label: &str,
        monitor: &MonitorInfo,
        input: &DockSyncInput,
        panel_open: bool,
        is_primary_dock: bool,
    ) {
        self.ensure_dwm_clean(window);
        let fullscreen = if input.settings.hide_on_fullscreen && !panel_open {
            is_fullscreen_window_on_monitor(monitor, input.exclude_pid)
        } else {
            false
        };

        if input.settings.hide_bottom_dock {
            self.hide_after.remove(label);
            self.faded_out_labels.remove(label);
            if let Ok(raw) = window.hwnd() {
                self.taskbar.unregister_appbar_hwnd(raw.0 as isize);
                unsafe {
                    let _ = ShowWindow(HWND(raw.0 as *mut _), SW_HIDE);
                }
            }
            if window.is_visible().unwrap_or(false) {
                let _ = window.hide();
            }
            return;
        }

        let auto_hidden = self.evaluate_auto_hide(input, monitor, label, panel_open);
        self.auto_hidden_by_label.insert(label.to_string(), auto_hidden);
        if is_primary_dock {
            self.is_fullscreen_hidden = fullscreen;
            self.is_auto_hidden = auto_hidden;
        } else if fullscreen {
            self.is_fullscreen_hidden = true;
        }

        if input.manually_hidden || fullscreen || auto_hidden {
            // Hide immediately for fullscreen so games/videos are never overlapped for 200ms,
            // and NEVER unregister the AppBar on fullscreen hide (prevents rcWork == rcMonitor
            // feedback loops that keep maximized Electron/VS Code apps stuck as "fullscreen").
            if fullscreen {
                self.hide_after.remove(label);
                self.faded_out_labels.remove(label);
                if let Ok(raw) = window.hwnd() {
                    // SAFETY: Hides our own dock HWND immediately when a fullscreen app covers this monitor.
                    unsafe {
                        let _ = ShowWindow(HWND(raw.0 as *mut _), SW_HIDE);
                    }
                }
                if window.is_visible().unwrap_or(false) {
                    let _ = window.hide();
                    debug!(label, "Hid dock window immediately for fullscreen");
                }
                return;
            }
            const HIDE_ANIM: Duration = Duration::from_millis(160);
            match self.hide_after.get(label).copied() {
                None if window.is_visible().unwrap_or(false) => {
                    self.faded_out_labels.insert(label.to_string());
                    let _ = app.emit_to(
                        EventTarget::webview_window(label),
                        "dock-chrome",
                        serde_json::json!({ "phase": "out", "target": label }),
                    );
                    self.hide_after.insert(label.to_string(), Instant::now());
                    let app_retry = app.clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(HIDE_ANIM);
                        if let Some(st) =
                            app_retry.try_state::<std::sync::Arc<crate::commands::AppState>>()
                        {
                            st.sync_dock_window(&app_retry);
                        }
                    });
                    return;
                }
                Some(started) if started.elapsed() < HIDE_ANIM => return,
                _ => {
                    self.hide_after.remove(label);
                    if let Ok(hwnd) = window.hwnd() {
                        self.taskbar.unregister_appbar_hwnd(hwnd.0 as isize);
                    }
                    if window.is_visible().unwrap_or(false) {
                        let _ = window.hide();
                        debug!(label, "Hid dock window");
                    }
                    return;
                }
            }
        }

        let cancelled_hide = self.hide_after.remove(label).is_some();
        let needs_chrome_in = self.faded_out_labels.remove(label);
        self.apply_geometry(window, label, input, monitor);

        if !window.is_visible().unwrap_or(false) {
            // Restore without stealing foreground focus AND unconditionally re-assert HWND_TOPMOST
            // so the dock never gets trapped behind windows after exiting fullscreen.
            if let Ok(raw) = window.hwnd() {
                let hwnd = HWND(raw.0 as *mut _);
                unsafe {
                    let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                    let _ = SetWindowPos(
                        hwnd,
                        HWND_TOPMOST,
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_NOOWNERZORDER,
                    );
                }
            } else {
                let _ = window.show();
            }
            self.ensure_dwm_clean(window);
            // Re-verify physical HWND + WebView2 bounds right after first show in case
            // ShowWindow triggered a multi-DPI rescale on a secondary monitor.
            if let (Ok(raw), Some(&(gx, gy, gw, gh))) =
                (window.hwnd(), self.last_geometries.get(label))
            {
                let mut post_wr = RECT::default();
                let drifted_after_show = unsafe {
                    GetWindowRect(HWND(raw.0 as *mut _), &mut post_wr).is_ok()
                        && ((post_wr.left - gx).abs() > 2
                            || (post_wr.top - gy).abs() > 2
                            || ((post_wr.right - post_wr.left).max(0) as u32).abs_diff(gw) > 2
                            || ((post_wr.bottom - post_wr.top).max(0) as u32).abs_diff(gh) > 2)
                };
                if drifted_after_show {
                    set_webview_bounds_clean(window, raw.0 as isize, gx, gy, gw, gh);
                }
            }
            let _ = app.emit_to(
                EventTarget::webview_window(label),
                "dock-chrome",
                serde_json::json!({ "phase": "in", "target": label }),
            );
            debug!(label, "Showed dock window");
        } else if cancelled_hide || needs_chrome_in {
            let _ = app.emit_to(
                EventTarget::webview_window(label),
                "dock-chrome",
                serde_json::json!({ "phase": "in", "target": label }),
            );
        }

        let pos = input.settings.position.as_str();
        let is_top = pos == "top";
        let is_vertical = pos == "left" || pos == "right";
        let taskbar_hidden = self.taskbar.native_taskbar_hidden
            || TaskbarIntegrationController::is_windows_taskbar_auto_hide();

        let should_reserve = input.settings.mode == "replacement"
            && input.settings.reserve_workspace
            && !input.settings.auto_hide
            && (is_top || is_vertical || taskbar_hidden);

        if let Ok(hwnd) = window.hwnd() {
            if should_reserve {
                let scale = window.scale_factor().unwrap_or(monitor.scale_factor).max(1.0);
                let reserved_px = reserved_height_px_for_dock(input, label, scale);
                self.taskbar
                    .ensure_appbar_reserved(hwnd.0 as isize, monitor, reserved_px, pos);
            } else {
                self.taskbar.unregister_appbar_hwnd(hwnd.0 as isize);
            }
        }
    }

    fn sync_panel_window(
        &mut self,
        app: &AppHandle,
        input: &DockSyncInput,
        monitors: &[MonitorInfo],
    ) {
        let monitor =
            monitor_for_label(monitors, &input.settings, &input.panel_state.source_label);

        if input.panel_state.kind == "none" {
            self.last_panel_open = false;
            self.last_panel_kind.clear();
            self.last_panel_geom = None;
            if let Some(st) = app.try_state::<std::sync::Arc<crate::commands::AppState>>() {
                if let Ok(mut ds) = st.dock_state.lock() {
                    ds.panel_shown_at = None;
                }
            }
            if let Some(panel_win) = app.get_webview_window("dock-panel") {
                let _ = panel_win.close();
            }
            return;
        }

        let panel_win = match app.get_webview_window("dock-panel") {
            Some(existing) => existing,
            None => {
                // WebviewWindowBuilder::build waits on the event loop. Calling it
                // from this main-thread sync deadlocks and the dock stops taking clicks.
                if PANEL_CREATING
                    .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                    .is_ok()
                {
                    let app_handle = app.clone();
                    let mon = monitor.clone();
                    info!("Spawning dock-panel create");
                    std::thread::spawn(move || {
                        let created = create_panel_window(&app_handle, &mon).is_some();
                        let app_back = app_handle.clone();
                        let _ = app_handle.run_on_main_thread(move || {
                            PANEL_CREATING.store(false, Ordering::SeqCst);
                            if !created {
                                return;
                            }
                            if let Some(st) = app_back
                                .try_state::<std::sync::Arc<crate::commands::AppState>>()
                            {
                                st.sync_dock_window(&app_back);
                            }
                        });
                    });
                }
                return;
            }
        };
        self.ensure_dwm_clean(&panel_win);

        let scale = monitor.scale_factor.max(1.0);
        let logical_screen = monitor.width as f64 / scale;
        let max_panel = (logical_screen - 32.0).max(360.0);
        let logical_screen_h = monitor.height as f64 / scale;
        let pos = input.settings.position.as_str();
        let source = if input.panel_state.source_label.is_empty() {
            "dock"
        } else {
            input.panel_state.source_label.as_str()
        };
        let from_topbar = source == "topbar" || source.starts_with("topbar-");
        let is_top = pos == "top" || from_topbar;
        let is_left = !from_topbar && pos == "left";
        let is_right = !from_topbar && pos == "right";
        let is_vertical = is_left || is_right;
        let dock_bar_thickness = if from_topbar {
            let topbar_h = input
                .content_logical_heights
                .get(source)
                .copied()
                .filter(|&h| (28..=72).contains(&h))
                .map(|h| h as f64)
                .unwrap_or(36.0);
            ((topbar_h + 8.0) * scale).round() as i32
        } else {
            reported_bar_thickness_px(input, source, scale, is_vertical)
        };
        let phys_margin = dock_phys_margin(input, scale);
        let gap = if input.panel_state.kind == "app-preview"
            || input.panel_state.kind == "app-tooltip"
        {
            (4.0 * scale).round() as i32
        } else {
            (10.0 * scale).round() as i32
        };
        let dock_reserve_h = if is_vertical {
            28.0
        } else {
            (dock_bar_thickness as f64 / scale) + (phys_margin as f64 / scale) + 26.0
        };
        let max_panel_h = (logical_screen_h - dock_reserve_h).max(400.0);
        let is_settings = input.panel_state.kind == "settings";
        let is_centered_modal = matches!(
            input.panel_state.kind.as_str(),
            "settings" | "command-palette" | "cheat-sheet" | "os-launcher" | "veliq-files"
        );
        let (logical_w, logical_h): (f64, f64) = match input.panel_state.kind.as_str() {
            "settings" => (max_panel.min(860.0), max_panel_h.min(620.0)),
            "os-launcher" => {
                if input.settings.minimal_bar_mode {
                    (max_panel.min(540.0), max_panel_h.min(520.0))
                } else {
                    (max_panel.min(820.0), max_panel_h.min(584.0))
                }
            }
            "veliq-files" => (max_panel.min(980.0), max_panel_h.min(660.0)),
            "command-palette" => (max_panel.min(580.0), max_panel_h.min(460.0)),
            "cheat-sheet" => (max_panel.min(720.0), max_panel_h.min(470.0)),
            "popover" if input.panel_state.popover_id.as_deref() == Some("os_themes") => {
                (386.0, max_panel_h.min(520.0))
            }
            "start" if input.panel_state.popover_id.as_deref() == Some("search") => {
                (max_panel.min(540.0), 388.0)
            }
            "start" => (max_panel.min(700.0), max_panel_h.min(500.0)),
            "context" => (320.0, 400.0),
            "app-tooltip" => (260.0, 44.0),
            "app-preview" => {
                let count = input
                    .panel_state
                    .popover_id
                    .as_deref()
                    .and_then(|s| s.parse::<usize>().ok())
                    .unwrap_or(1)
                    .clamp(1, 4);
                let w = ((count as f64) * 214.0 + 24.0).min(max_panel);
                (w, max_panel_h.min(168.0))
            }
            "folder" => (316.0, 344.0),
            "dock-menu" => (224.0, 212.0),
            "popover" if input.panel_state.popover_id.as_deref() == Some("notes") => {
                (372.0, max_panel_h.min(480.0))
            }
            "popover" if input.panel_state.popover_id.as_deref() == Some("downloads") => {
                (344.0, max_panel_h.min(436.0))
            }
            "popover" if input.panel_state.popover_id.as_deref() == Some("clipboard") => {
                (360.0, max_panel_h.min(472.0))
            }
            "popover" if input.panel_state.popover_id.as_deref() == Some("workspaces") => {
                (348.0, max_panel_h.min(458.0))
            }
            "popover" if input.panel_state.popover_id.as_deref() == Some("system") => {
                (560.0, max_panel_h.min(640.0))
            }
            "popover" if input.panel_state.popover_id.as_deref() == Some("calendar") => {
                (352.0, max_panel_h.min(510.0))
            }
            "popover" if input.panel_state.popover_id.as_deref() == Some("controls") => {
                (356.0, max_panel_h.min(548.0))
            }
            "popover" if input.panel_state.popover_id.as_deref() == Some("power") => {
                (386.0, max_panel_h.min(548.0))
            }
            "popover" if input.panel_state.popover_id.as_deref() == Some("monitors") => {
                (488.0, max_panel_h.min(560.0))
            }
            "popover" if input.panel_state.popover_id.as_deref() == Some("audio") => {
                (438.0, max_panel_h.min(520.0))
            }
            "popover" if input.panel_state.popover_id.as_deref() == Some("tray") => {
                (396.0, max_panel_h.min(486.0))
            }
            "popover" if input.panel_state.popover_id.as_deref() == Some("media") => {
                (344.0, max_panel_h.min(316.0))
            }
            "popover"
                if matches!(
                    input.panel_state.popover_id.as_deref(),
                    Some("sys_hover_cpu" | "sys_hover_ram")
                ) =>
            {
                (318.0, max_panel_h.min(314.0))
            }
            "popover" if input.panel_state.popover_id.as_deref() == Some("pico_ai") => {
                (444.0, max_panel_h.min(510.0))
            }
            "popover" if input.panel_state.popover_id.as_deref() == Some("pico_docs") => {
                (420.0, max_panel_h.min(480.0))
            }
            "popover" if input.panel_state.popover_id.as_deref() == Some("pico_voice") => {
                (388.0, max_panel_h.min(420.0))
            }
            "popover"
                if matches!(
                    input.panel_state.popover_id.as_deref(),
                    Some("ind_net" | "ind_calc" | "mmo_events")
                ) =>
            {
                (416.0, max_panel_h.min(526.0))
            }
            _ => (356.0, max_panel_h.min(372.0)),
        };
        let phys_w = (logical_w * scale).round() as u32;
        let phys_h = (logical_h * scale).round() as u32;

        let is_tooltip = input.panel_state.kind == "app-tooltip";
        let is_hover_card = is_tooltip
            || input.panel_state.kind == "app-preview"
            || (input.panel_state.kind == "popover"
                && matches!(
                    input.panel_state.popover_id.as_deref(),
                    Some("sys_hover_cpu" | "sys_hover_ram")
                ));
        // Click-through ONLY for passive floating tooltips; interactive panels clear WS_EX_TRANSPARENT.
        if let Ok(hwnd) = panel_win.hwnd() {
            let raw = HWND(hwnd.0 as *mut _);
            unsafe {
                let cur_ex = GetWindowLongW(raw, GWL_EXSTYLE) as u32;
                let desired_ex = if is_tooltip {
                    cur_ex | WS_EX_TRANSPARENT.0
                } else {
                    cur_ex & !WS_EX_TRANSPARENT.0
                };
                if desired_ex != cur_ex {
                    SetWindowLongW(raw, GWL_EXSTYLE, desired_ex as i32);
                }
            }
        }
        let tray = input.panel_state.kind == "popover"
            && input.panel_state.popover_id.as_deref() == Some("calendar");
        let cursor_anchored = is_hover_card
            || matches!(
                input.panel_state.kind.as_str(),
                "dock-menu" | "context"
            );
        let dock_box = self.last_geometries.get(source).copied();
        let pad_x = (10.0 * scale).round() as i32;
        let pad_y = (10.0 * scale).round() as i32;
        let anchor_bottom = self.anchor_bottom_px(&monitor);

        // Strictly clamp `phys_h` in physical pixels so dock-panel NEVER overlaps the dock
        // or hangs off the bottom edge of any monitor at any DPI scale (100% / 125% / 150%).
        let max_phys_h = if is_vertical {
            (monitor.height - pad_y * 2).max(260) as u32
        } else if is_top {
            (monitor.y + monitor.height - (monitor.y + phys_margin + dock_bar_thickness + gap) - pad_y)
                .max(260) as u32
        } else {
            (anchor_bottom - monitor.y - phys_margin - dock_bar_thickness - gap - pad_y)
                .max(260) as u32
        };
        let phys_h = phys_h.min(max_phys_h);

        let tx = if is_centered_modal {
            monitor.x + (monitor.width - phys_w as i32) / 2
        } else if is_left {
            monitor.x + phys_margin + dock_bar_thickness + gap
        } else if is_right {
            (monitor.x + monitor.width - phys_margin - dock_bar_thickness - gap - phys_w as i32)
                .max(monitor.x + pad_x)
        } else if tray {
            dock_box
                .map(|(x, _, w, _)| x + w as i32 - phys_w as i32)
                .unwrap_or_else(|| monitor.x + monitor.width - phys_w as i32 - gap)
                .clamp(
                    monitor.x + pad_x,
                    (monitor.x + monitor.width - phys_w as i32 - pad_x).max(monitor.x + pad_x),
                )
        } else if cursor_anchored {
            if let Some(ax) = input.panel_anchor_x {
                let min_x = monitor.x + pad_x;
                let max_x = (monitor.x + monitor.width - phys_w as i32 - pad_x).max(min_x);
                (ax - (phys_w as i32) / 2).clamp(min_x, max_x)
            } else {
                monitor.x + (monitor.width - phys_w as i32) / 2
            }
        } else {
            monitor.x + (monitor.width - phys_w as i32) / 2
        };

        let ty = if is_centered_modal {
            let frac = if input.panel_state.kind == "command-palette" {
                3
            } else {
                2
            };
            let centered = (monitor.y + (monitor.height - phys_h as i32) / frac).max(monitor.y + pad_y);
            if is_settings && !is_vertical && !is_top {
                let dock_top = anchor_bottom - phys_margin - dock_bar_thickness;
                centered.min((dock_top - gap - phys_h as i32).max(monitor.y + pad_y))
            } else {
                centered
            }
        } else if is_vertical {
            if tray {
                dock_box
                    .map(|(_, y, _, h)| y + h as i32 - phys_h as i32 - gap)
                    .unwrap_or_else(|| monitor.y + monitor.height - phys_h as i32 - gap)
                    .max(monitor.y + pad_y)
            } else if cursor_anchored {
                if let Some(ay) = input.panel_anchor_y {
                    let min_y = monitor.y + pad_y;
                    let max_y = (monitor.y + monitor.height - phys_h as i32 - pad_y).max(min_y);
                    (ay - (phys_h as i32) / 2).clamp(min_y, max_y)
                } else {
                    monitor.y + (monitor.height - phys_h as i32) / 2
                }
            } else {
                monitor.y + (monitor.height - phys_h as i32) / 2
            }
        } else if is_top {
            monitor.y + phys_margin + dock_bar_thickness + gap
        } else if is_settings {
            let dock_top = anchor_bottom - phys_margin - dock_bar_thickness;
            (dock_top - gap - phys_h as i32).max(monitor.y + pad_y)
        } else {
            (anchor_bottom - phys_margin - dock_bar_thickness - gap - phys_h as i32)
                .max(monitor.y + pad_y)
        };
        let (target_x, target_y) = (tx, ty);

        let next_geom = (target_x, target_y, phys_w, phys_h);
        if self.last_panel_geom != Some(next_geom) {
            if let Ok(hwnd) = panel_win.hwnd() {
                set_webview_bounds_clean(
                    &panel_win,
                    hwnd.0 as isize,
                    target_x,
                    target_y,
                    phys_w,
                    phys_h,
                );
                self.last_panel_geom = Some(next_geom);
            }
        }

        let just_opened = !self.last_panel_open;
        let kind_changed = self.last_panel_kind != input.panel_state.kind;
        self.last_panel_open = true;
        self.last_panel_kind = input.panel_state.kind.clone();
        if just_opened || kind_changed || !panel_win.is_visible().unwrap_or(false) {
            if let Some(st) = app.try_state::<std::sync::Arc<crate::commands::AppState>>() {
                if let Ok(mut ds) = st.dock_state.lock() {
                    ds.panel_shown_at = Some(Instant::now());
                }
            }
            if is_hover_card {
                if let Ok(hwnd) = panel_win.hwnd() {
                    let raw = HWND(hwnd.0 as *mut _);
                    // SAFETY: Non-activating show ensures CPU/RAM hover preview never steals focus.
                    unsafe {
                        let _ = ShowWindow(raw, SW_SHOWNOACTIVATE);
                        let _ = SetWindowPos(
                            raw,
                            HWND_TOPMOST,
                            0,
                            0,
                            0,
                            0,
                            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
                        );
                    }
                }
                self.ensure_dwm_clean(&panel_win);
            } else {
                let _ = panel_win.show();
                self.ensure_dwm_clean(&panel_win);
                if let Ok(hwnd) = panel_win.hwnd() {
                    // Re-sync exact physical HWND + WebView2 SetBounds AFTER show so multi-DPI
                    // monitors never keep the hidden initial 412x524 WebView2 viewport size.
                    set_webview_bounds_clean(
                        &panel_win,
                        hwnd.0 as isize,
                        target_x,
                        target_y,
                        phys_w,
                        phys_h,
                    );
                    crate::windows::activation::focus_owned_window(hwnd.0 as isize);
                }
                let _ = panel_win.set_focus();
            }
        }
    }

    fn sync_agent_center_window(
        &mut self,
        app: &AppHandle,
        input: &DockSyncInput,
        monitors: &[MonitorInfo],
    ) {
        let monitor = monitor_for_label(monitors, &input.settings, &input.agent_center_source_label);

        if !input.agent_center_open {
            self.last_agent_center_open = false;
            self.last_agent_center_geom = None;
            if let Some(win) = app.get_webview_window("agent-center") {
                let _ = win.close();
            }
            return;
        }

        let Some(win) = app.get_webview_window("agent-center") else {
            if AGENT_CENTER_CREATING
                .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                .is_ok()
            {
                let app_handle = app.clone();
                let monitor_clone = monitor.clone();
                let pinned = input.settings.edge_panel_pinned;
                std::thread::spawn(move || {
                    let created = create_agent_center_window(&app_handle, &monitor_clone, pinned).is_some();
                    let app_back = app_handle.clone();
                    let _ = app_handle.run_on_main_thread(move || {
                        AGENT_CENTER_CREATING.store(false, Ordering::SeqCst);
                        if created {
                            if let Some(st) =
                                app_back.try_state::<std::sync::Arc<crate::commands::AppState>>()
                            {
                                st.sync_dock_window(&app_back);
                            }
                        }
                    });
                });
            }
            return;
        };
        if let Ok(hwnd) = win.hwnd() {
            let hwnd_val = hwnd.0 as isize;
            let apply_dwm = self.configured_dwm_hwnds.insert(hwnd_val);
            configure_transparent_dwm_window_ex(hwnd_val, apply_dwm, input.settings.edge_panel_pinned);
        }

        if self.last_agent_center_pinned != Some(input.settings.edge_panel_pinned) {
            let _ = win.set_always_on_top(input.settings.edge_panel_pinned);
            self.last_agent_center_pinned = Some(input.settings.edge_panel_pinned);
        }

        let scale = monitor.scale_factor.max(1.0);
        let mon_logical_w = (monitor.width as f64 / scale).floor();
        let mon_logical_h = (monitor.height as f64 / scale).floor();
        let logical_w = 448.0f64.min((mon_logical_w - 28.0).max(360.0));
        let top_clearance = if input.settings.show_top_bar { 56.0 } else { 12.0 };
        let dock_clearance = if input.settings.auto_hide || input.settings.hide_bottom_dock {
            20.0
        } else {
            (input.settings.icon_size as f64 + 24.0).max(68.0)
                + input.settings.bottom_margin as f64
                + 20.0
        };
        let logical_h = (mon_logical_h - dock_clearance - top_clearance - 8.0).clamp(380.0, 920.0);

        let phys_w = (logical_w * scale).round() as u32;
        let phys_h = (logical_h * scale).round() as u32;
        let pad = (12.0 * scale).round() as i32;
        let top_pad = (top_clearance * scale).round() as i32;

        let target_x = if input.settings.edge_panel_side == "left" {
            monitor.x + pad
        } else {
            monitor.x + monitor.width - phys_w as i32 - pad
        };
        let target_y = if input.settings.position == "top" {
            (monitor.y + (dock_clearance * scale).round() as i32).min(monitor.y + monitor.height - phys_h as i32 - pad)
        } else {
            monitor.y + top_pad
        };

        let next_geom = (target_x, target_y, phys_w, phys_h);
        // Only enforce edge-docked bounds when NOT manually dragged/detached by the user
        if input.agent_center_detached {
            self.last_agent_center_geom = None;
        } else if self.last_agent_center_geom != Some(next_geom) {
            if let Ok(hwnd) = win.hwnd() {
                set_webview_bounds_clean_ex(
                    &win,
                    hwnd.0 as isize,
                    target_x,
                    target_y,
                    phys_w,
                    phys_h,
                    input.settings.edge_panel_pinned,
                );
                self.last_agent_center_geom = Some(next_geom);
            }
        }

        let just_opened = !self.last_agent_center_open;
        self.last_agent_center_open = true;
        if just_opened || !win.is_visible().unwrap_or(false) {
            if let Some(st) = app.try_state::<std::sync::Arc<crate::commands::AppState>>() {
                if let Ok(mut ds) = st.dock_state.lock() {
                    ds.agent_center_opened_at = Some(Instant::now());
                }
            }
            let _ = win.show();
            if let Ok(hwnd) = win.hwnd() {
                let hwnd_val = hwnd.0 as isize;
                let apply_dwm = self.configured_dwm_hwnds.insert(hwnd_val);
                configure_transparent_dwm_window_ex(hwnd_val, apply_dwm, input.settings.edge_panel_pinned);
                if input.settings.edge_panel_pinned {
                    crate::windows::activation::focus_owned_window(hwnd_val);
                }
            }
            let _ = win.set_focus();
        }
    }

    fn sync_layout_orbit_window(
        &mut self,
        app: &AppHandle,
        input: &DockSyncInput,
        monitors: &[MonitorInfo],
    ) {
        let source = if input.layout_orbit_source_label.is_empty() {
            "dock"
        } else {
            input.layout_orbit_source_label.as_str()
        };
        let monitor = monitor_for_label(monitors, &input.settings, source);

        if !input.layout_orbit_open {
            self.last_layout_orbit_open = false;
            LAYOUT_ORBIT_CREATING.store(false, Ordering::SeqCst);
            self.last_layout_orbit_geom = None;
            self.last_layout_orbit_origin = None;
            if let Some(win) = app.get_webview_window("layout-orbit") {
                let _ = win.close();
            }
            return;
        }

        let scale = monitor.scale_factor.max(1.0);
        let pad = (16.0 * scale).round() as i32;
        let gap = (14.0 * scale).round() as i32;
        let span = (model_window_span(input) * scale).round() as i32;
        let pos = input.settings.position.as_str();
        let (logical_w, logical_h) = if input.layout_orbit_studio {
            (
                780.0_f64.min((monitor.width as f64 / scale - 32.0).max(580.0)),
                540.0_f64.min(
                    (monitor.height as f64 / scale - model_window_span(input) - 36.0).max(420.0),
                ),
            )
        } else {
            (
                448.0_f64.min((monitor.width as f64 / scale - 24.0).max(340.0)),
                516.0_f64.min(
                    (monitor.height as f64 / scale - model_window_span(input) - 24.0).max(400.0),
                ),
            )
        };
        let phys_w = (logical_w * scale).round() as u32;
        let phys_h = (logical_h * scale).round() as u32;
        let center_x = monitor.x + ((monitor.width - phys_w as i32) / 2).max(pad);
        let center_y = monitor.y + ((monitor.height - phys_h as i32) / 2).max(pad);
        let (target_x, target_y) = if pos == "right" {
            (
                (monitor.x + monitor.width - span - gap - phys_w as i32).max(monitor.x + pad),
                center_y,
            )
        } else if pos == "top" {
            (
                center_x,
                (monitor.y + span + gap)
                    .min((monitor.y + monitor.height - phys_h as i32 - pad).max(monitor.y + pad)),
            )
        } else if pos == "left" {
            (
                (monitor.x + span + gap)
                    .min((monitor.x + monitor.width - phys_w as i32 - pad).max(monitor.x + pad)),
                center_y,
            )
        } else {
            (
                center_x,
                (self.anchor_bottom_px(&monitor) - span - gap - phys_h as i32).max(monitor.y + pad),
            )
        };

        let next_geom = (target_x, target_y, phys_w, phys_h);
        let Some(win) = app.get_webview_window("layout-orbit") else {
            // Building a webview on the event-loop thread deadlocks: the native
            // window appears hidden and the dock stops handling clicks.
            if LAYOUT_ORBIT_CREATING
                .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                .is_ok()
            {
                let app_handle = app.clone();
                info!(target_x, target_y, phys_w, phys_h, "Spawning layout orbit create");
                std::thread::spawn(move || {
                    let created = create_layout_orbit_window(&app_handle);
                    if let Some(window) = created.as_ref() {
                        let _ = window.set_position(Position::Physical(PhysicalPosition::new(
                            target_x, target_y,
                        )));
                        let _ = window.set_size(Size::Physical(PhysicalSize::new(phys_w, phys_h)));
                        let _ = window.show();
                        let _ = window.set_always_on_top(true);
                        let _ = window.set_focus();
                    }
                    let created = created.is_some();
                    let app_back = app_handle.clone();
                    let _ = app_handle.run_on_main_thread(move || {
                        LAYOUT_ORBIT_CREATING.store(false, Ordering::SeqCst);
                        if !created {
                            if let Some(st) =
                                app_back.try_state::<std::sync::Arc<crate::commands::AppState>>()
                            {
                                if let Ok(mut ds) = st.dock_state.lock() {
                                    ds.layout_orbit_open = false;
                                }
                            }
                            return;
                        }
                        if let Some(st) =
                            app_back.try_state::<std::sync::Arc<crate::commands::AppState>>()
                        {
                            st.sync_dock_window(&app_back);
                        }
                    });
                });
            }
            return;
        };
        self.ensure_dwm_clean(&win);

        let geom_changed = self.last_layout_orbit_geom != Some(next_geom);
        let was_hidden = !win.is_visible().unwrap_or(false);
        if geom_changed || was_hidden {
            if let Ok(hwnd) = win.hwnd() {
                set_webview_bounds_clean(
                    &win,
                    hwnd.0 as isize,
                    target_x,
                    target_y,
                    phys_w,
                    phys_h,
                );
                unsafe {
                    let _ = SetWindowPos(
                        HWND(hwnd.0 as *mut _),
                        HWND_TOPMOST,
                        target_x,
                        target_y,
                        phys_w as i32,
                        phys_h as i32,
                        SWP_SHOWWINDOW,
                    );
                }
                clear_orbit_window_region(hwnd.0 as isize);
                self.last_layout_orbit_geom = Some(next_geom);
                info!(
                    source,
                    target_x,
                    target_y,
                    phys_w,
                    phys_h,
                    visible = win.is_visible().unwrap_or(false),
                    "Placed layout orbit"
                );
            }
        }

        let (anchor_x, anchor_y) =
            orbit_anchor_px(self, input, source, target_x, target_y, phys_w, phys_h);
        let origin = orbit_stage_origin(anchor_x, anchor_y, target_x, target_y, phys_w, phys_h);
        self.last_layout_orbit_origin = Some(origin);

        let just_opened = !self.last_layout_orbit_open;
        self.last_layout_orbit_open = true;
        if just_opened || !win.is_visible().unwrap_or(false) {
            if let Some(st) = app.try_state::<std::sync::Arc<crate::commands::AppState>>() {
                if let Ok(mut ds) = st.dock_state.lock() {
                    ds.layout_orbit_opened_at = Some(Instant::now());
                }
            }
            let _ = win.show();
            self.ensure_dwm_clean(&win);
            if let Ok(hwnd) = win.hwnd() {
                crate::windows::activation::focus_owned_window(hwnd.0 as isize);
            }
            let _ = win.set_focus();
        }
    }

    fn evaluate_auto_hide(
        &mut self,
        input: &DockSyncInput,
        monitor: &MonitorInfo,
        label: &str,
        panel_open: bool,
    ) -> bool {
        if !input.settings.auto_hide || panel_open {
            self.last_cursor_near_by_label
                .insert(label.to_string(), Instant::now());
            return false;
        }

        let mut pt = POINT::default();
        // SAFETY: `GetCursorPos` writes the current screen cursor coordinates into `pt`.
        let got_cursor = unsafe { GetCursorPos(&mut pt).is_ok() };
        if !got_cursor {
            return false;
        }

        if let Some(&(x, y, w, h)) = self.last_geometries.get(label) {
            let inside = pt.x >= x - 12
                && pt.x <= x + w as i32 + 12
                && pt.y >= y - 12
                && pt.y <= y + h as i32 + 12;
            if inside {
                self.last_cursor_near_by_label
                    .insert(label.to_string(), Instant::now());
                return false;
            }
        }

        let scale = monitor.scale_factor.max(1.0);
        let pos = input.settings.position.as_str();
        let is_top = pos == "top";
        let is_left = pos == "left";
        let is_right = pos == "right";
        let is_full_width = input.settings.layout_style == "full-width";
        let trigger_px = (14.0 * scale).round() as i32;
        let phys_margin = if is_full_width {
            0
        } else {
            (input.settings.bottom_margin as f64 * scale).round() as i32
        };

        let (in_dock_zone, in_edge_trigger) = if is_left || is_right {
            let dock_w = input
                .content_logical_widths
                .get(label)
                .copied()
                .map(|w| (w as f64 * scale).round() as i32)
                .unwrap_or_else(|| ((input.settings.icon_size as f64 + 46.0) * scale).round() as i32);
            let dock_h = if is_full_width {
                monitor.height
            } else {
                input
                    .content_logical_heights
                    .get(label)
                    .copied()
                    .map(|h| (h as f64 * scale).round() as i32)
                    .unwrap_or(560)
                    .min(monitor.height)
            };
            let dock_top = if is_full_width {
                monitor.y
            } else {
                monitor.y + (monitor.height - dock_h) / 2
            };
            let dock_bottom = dock_top + dock_h;
            if is_left {
                let dock_right = monitor.x + dock_w + phys_margin;
                let zone = pt.y >= dock_top - 20
                    && pt.y <= dock_bottom + 20
                    && pt.x >= monitor.x
                    && pt.x <= dock_right + 12;
                let trig = pt.y >= dock_top
                    && pt.y <= dock_bottom
                    && pt.x >= monitor.x
                    && pt.x <= monitor.x + trigger_px;
                (zone, trig)
            } else {
                let dock_left = monitor.x + monitor.width - dock_w - phys_margin;
                let zone = pt.y >= dock_top - 20
                    && pt.y <= dock_bottom + 20
                    && pt.x >= dock_left - 12
                    && pt.x <= monitor.x + monitor.width;
                let trig = pt.y >= dock_top
                    && pt.y <= dock_bottom
                    && pt.x >= monitor.x + monitor.width - trigger_px
                    && pt.x <= monitor.x + monitor.width;
                (zone, trig)
            }
        } else {
            let phys_width = if is_full_width {
                monitor.width
            } else {
                (effective_logical_width(input, monitor, label, scale) as f64 * scale).round() as i32
            };
            let phys_height = ((input.settings.icon_size as f64 + 58.0) * scale).round() as i32;
            let dock_left = monitor.x + (monitor.width - phys_width) / 2;
            let dock_right = dock_left + phys_width;

            if is_top {
                let dock_bottom = monitor.y + phys_height + phys_margin;
                let trigger_bottom = monitor.y + trigger_px;
                let zone = pt.x >= dock_left - 20
                    && pt.x <= dock_right + 20
                    && pt.y >= monitor.y
                    && pt.y <= dock_bottom + 12;
                let trig = pt.x >= dock_left
                    && pt.x <= dock_right
                    && pt.y >= monitor.y
                    && pt.y <= trigger_bottom;
                (zone, trig)
            } else {
                let anchor_bottom = self.anchor_bottom_px(monitor);
                let dock_top = anchor_bottom - phys_height - phys_margin;
                let trigger_strip_top = monitor.y + monitor.height - trigger_px;
                let zone = pt.x >= dock_left - 20
                    && pt.x <= dock_right + 20
                    && pt.y >= dock_top - 12
                    && pt.y <= monitor.y + monitor.height;
                let trig = pt.x >= dock_left
                    && pt.x <= dock_right
                    && pt.y >= trigger_strip_top
                    && pt.y <= monitor.y + monitor.height;
                (zone, trig)
            }
        };

        let already_hidden = self.auto_hidden_by_label.get(label).copied().unwrap_or(false);
        if in_edge_trigger || (!already_hidden && in_dock_zone) {
            self.last_cursor_near_by_label
                .insert(label.to_string(), Instant::now());
            return false;
        }

        match self.last_cursor_near_by_label.get(label) {
            Some(ts) => ts.elapsed() > Duration::from_millis(650),
            None => true,
        }
    }

    fn anchor_bottom_px(&self, monitor: &MonitorInfo) -> i32 {
        let taskbar_hidden = self.taskbar.native_taskbar_hidden
            || self.last_mode == "replacement"
            || TaskbarIntegrationController::is_windows_taskbar_auto_hide();
        if taskbar_hidden {
            monitor.y + monitor.height
        } else {
            monitor.work_y + monitor.work_height
        }
    }

    fn apply_geometry(
        &mut self,
        window: &WebviewWindow,
        label: &str,
        input: &DockSyncInput,
        monitor: &MonitorInfo,
    ) {
        // Always use the target monitor's physical DPI scale factor so bounds align cleanly on first show
        let scale = monitor.scale_factor.max(1.0);
        let (phys_width, phys_height) = dock_phys_size(input, monitor, label, scale);
        let target_x = physical_dock_origin_x(input, monitor, label, scale);
        let target_y = physical_dock_origin_y(
            input,
            monitor,
            label,
            scale,
            self.anchor_bottom_px(monitor),
        );

        let next_geom = (target_x, target_y, phys_width, phys_height);
        if let Ok(hwnd) = window.hwnd() {
            let band_px = (hover_overflow_logical(input) * scale).round() as i32;
            install_hover_hitband(hwnd.0 as isize, input.settings.position.as_str(), band_px);
            let mut cur_wr = RECT::default();
            let actual_geom = unsafe {
                if GetWindowRect(HWND(hwnd.0 as *mut _), &mut cur_wr).is_ok() {
                    Some((
                        cur_wr.left,
                        cur_wr.top,
                        (cur_wr.right - cur_wr.left).max(0) as u32,
                        (cur_wr.bottom - cur_wr.top).max(0) as u32,
                    ))
                } else {
                    None
                }
            };
            let geom_drifted = actual_geom
                .map(|a| {
                    (a.0 - next_geom.0).abs() > 2
                        || (a.1 - next_geom.1).abs() > 2
                        || a.2.abs_diff(next_geom.2) > 2
                        || a.3.abs_diff(next_geom.3) > 2
                })
                .unwrap_or(true);
            let first_apply = !self.last_geometries.contains_key(label);
            let target_changed = self.last_geometries.get(label) != Some(&next_geom);
            if !geom_drifted {
                self.geom_drift_retries.remove(label);
            }
            let should_apply = if first_apply || target_changed {
                self.geom_drift_retries.remove(label);
                true
            } else if geom_drifted {
                let entry = self
                    .geom_drift_retries
                    .entry(label.to_string())
                    .or_insert((next_geom, 0));
                if entry.0 != next_geom {
                    *entry = (next_geom, 0);
                }
                if entry.1 < 3 {
                    entry.1 += 1;
                    true
                } else {
                    false
                }
            } else {
                false
            };
            if should_apply {
                set_webview_bounds_clean(
                    window,
                    hwnd.0 as isize,
                    target_x,
                    target_y,
                    phys_width,
                    phys_height,
                );
                let mut wr = RECT::default();
                let mut cr = RECT::default();
                unsafe {
                    let _ = GetWindowRect(HWND(hwnd.0 as *mut _), &mut wr);
                    let _ = GetClientRect(HWND(hwnd.0 as *mut _), &mut cr);
                }
                let applied = (
                    wr.left,
                    wr.top,
                    (wr.right - wr.left).max(0) as u32,
                    (wr.bottom - wr.top).max(0) as u32,
                );
                let tauri_size = window.inner_size().ok();
                let tauri_scale = window.scale_factor().ok();
                info!(
                    label,
                    scale,
                    ?tauri_scale,
                    ?tauri_size,
                    target_x,
                    target_y,
                    phys_width,
                    phys_height,
                    win_w = applied.2,
                    win_h = applied.3,
                    cli_w = cr.right - cr.left,
                    cli_h = cr.bottom - cr.top,
                    "Applied dock geometry"
                );
                // Store `next_geom` (the target) so minor Win32/DPI rounding deltas never trigger infinite resize loops,
                // while `geom_drifted` with bounded retries ensures cross-DPI/OS drift always self-heals.
                self.last_geometries.insert(label.to_string(), next_geom);
            }
        }
    }
}

fn create_panel_window(app: &AppHandle, monitor: &MonitorInfo) -> Option<WebviewWindow> {
    info!(x = monitor.x, y = monitor.y, "Creating dock-panel window");
    match WebviewWindowBuilder::new(
        app,
        "dock-panel",
        WebviewUrl::App("index.html?panel=1".into()),
    )
    .title("veliq")
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .shadow(false)
    .focused(false)
    .visible(false)
    .position(monitor.x as f64, monitor.y as f64)
    .inner_size(412.0, 524.0)
    .build()
    {
        Ok(w) => Some(w),
        Err(err) => {
            warn!(error = %err, "Failed to create dock-panel window");
            None
        }
    }
}

fn create_desktop_hud_window(app: &AppHandle, monitor: &MonitorInfo) -> Option<WebviewWindow> {
    info!(x = monitor.x, y = monitor.y, "Creating desktop-hud Omarchy widget window");
    match WebviewWindowBuilder::new(
        app,
        "desktop-hud",
        WebviewUrl::App("index.html?panel=desktop-hud".into()),
    )
    .title("VELIQ OS HUD")
    .decorations(false)
    .transparent(true)
    .always_on_top(false)
    .skip_taskbar(true)
    .resizable(false)
    .shadow(false)
    .focused(false)
    .visible(false)
    .position(monitor.work_x as f64, monitor.work_y as f64)
    .inner_size(336.0, 324.0)
    .build()
    {
        Ok(w) => Some(w),
        Err(err) => {
            warn!(error = %err, "Failed to create desktop-hud window");
            None
        }
    }
}

static SWAY_OSD_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
static SWAY_OSD_CREATING: AtomicBool = AtomicBool::new(false);
static LAST_SWAY_OSD: std::sync::OnceLock<Mutex<Option<serde_json::Value>>> = std::sync::OnceLock::new();

pub fn get_last_sway_osd() -> Option<serde_json::Value> {
    LAST_SWAY_OSD
        .get_or_init(|| Mutex::new(None))
        .lock()
        .ok()
        .and_then(|g| g.clone())
}

pub fn close_sway_osd(app: &AppHandle) {
    SWAY_OSD_GEN.fetch_add(1, Ordering::SeqCst);
    if let Ok(mut g) = LAST_SWAY_OSD.get_or_init(|| Mutex::new(None)).lock() {
        *g = None;
    }
    let app_main = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = app_main.get_webview_window("sway-osd") {
            let _ = win.close();
        }
    });
}

fn present_sway_osd_on_main(app_main: &AppHandle, win: &WebviewWindow, payload: &serde_json::Value) {
    let monitors = crate::windows::monitors::get_monitors();
    let Some(mon) = monitors.iter().find(|m| m.is_primary).or_else(|| monitors.first()) else {
        return;
    };
    let scale = mon.scale_factor.max(1.0);
    let phys_w = (268.0 * scale).round() as u32;
    let phys_h = (52.0 * scale).round() as u32;
    let target_x = mon.work_x + (mon.work_width - phys_w as i32) / 2;
    let target_y = mon.work_y + mon.work_height - phys_h as i32 - (44.0 * scale).round() as i32;

    // Emit payload BEFORE ShowWindow so React updates before becoming visible (zero stale flash)
    let _ = win.emit("veliq://osd", payload);
    let _ = win.set_ignore_cursor_events(true);

    if let Ok(raw) = win.hwnd() {
        let hwnd = HWND(raw.0 as *mut _);
        unsafe {
            let ex = GetWindowLongW(hwnd, GWL_EXSTYLE);
            let next_ex = ex | (WS_EX_TRANSPARENT.0 | WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0) as i32;
            if next_ex != ex {
                let _ = SetWindowLongW(hwnd, GWL_EXSTYLE, next_ex);
            }
        }
        set_webview_bounds_clean(win, raw.0 as isize, target_x, target_y, phys_w, phys_h);
        unsafe {
            let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            let _ = SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_NOOWNERZORDER,
            );
        }
    }
    let _ = app_main;
}

/// Displays a dedicated click-through floating SwayOSD pill at bottom-center of the primary monitor.
/// Creates the WebView2 window off the main thread (zero deadlock), never steals focus, and auto-hides after 1.5s.
pub fn show_sway_osd(
    app: &AppHandle,
    label: impl Into<String>,
    detail: impl Into<String>,
    percent: Option<u32>,
) {
    let payload = serde_json::json!({
        "label": label.into(),
        "detail": detail.into(),
        "percent": percent,
    });
    if let Ok(mut g) = LAST_SWAY_OSD.get_or_init(|| Mutex::new(None)).lock() {
        *g = Some(payload.clone());
    }

    let gen = SWAY_OSD_GEN.fetch_add(1, Ordering::SeqCst) + 1;

    if app.get_webview_window("sway-osd").is_some() {
        let app_main = app.clone();
        let payload_main = payload.clone();
        let _ = app.run_on_main_thread(move || {
            if let Some(win) = app_main.get_webview_window("sway-osd") {
                present_sway_osd_on_main(&app_main, &win, &payload_main);
            }
        });
    } else if SWAY_OSD_CREATING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_ok()
    {
        // Build WebView2 window on a background thread (matching desktop-hud / dock-panel) to avoid tao deadlocks
        let app_bg = app.clone();
        let payload_bg = payload.clone();
        std::thread::spawn(move || {
            let built = WebviewWindowBuilder::new(
                &app_bg,
                "sway-osd",
                WebviewUrl::App("index.html?panel=sway-osd".into()),
            )
            .title("VELIQ OSD")
            .decorations(false)
            .transparent(true)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .shadow(false)
            .focused(false)
            .visible(false)
            .inner_size(268.0, 52.0)
            .build();
            SWAY_OSD_CREATING.store(false, Ordering::SeqCst);

            if let Ok(win) = built {
                if let Ok(raw) = win.hwnd() {
                    configure_transparent_dwm_window(raw.0 as isize, true);
                }
                let app_main = app_bg.clone();
                let payload_main = payload_bg.clone();
                let _ = app_bg.run_on_main_thread(move || {
                    if SWAY_OSD_GEN.load(Ordering::SeqCst) == gen {
                        present_sway_osd_on_main(&app_main, &win, &payload_main);
                    }
                });
            }
        });
    }

    let app_hide = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(1500));
        if SWAY_OSD_GEN.load(Ordering::SeqCst) == gen {
            let app_hide_main = app_hide.clone();
            let _ = app_hide.run_on_main_thread(move || {
                // Re-verify generation on main thread to eliminate TOCTOU race with newer OSD
                if SWAY_OSD_GEN.load(Ordering::SeqCst) != gen {
                    return;
                }
                if let Some(win) = app_hide_main.get_webview_window("sway-osd") {
                    if let Ok(raw) = win.hwnd() {
                        unsafe {
                            let _ = ShowWindow(HWND(raw.0 as *mut _), SW_HIDE);
                        }
                    }
                    let _ = win.hide();
                }
            });
        }
    });
}

fn orbit_anchor_px(
    runtime: &MainThreadDockRuntime,
    input: &DockSyncInput,
    source: &str,
    target_x: i32,
    target_y: i32,
    phys_w: u32,
    phys_h: u32,
) -> (f64, f64) {
    if input.layout_orbit_anchor_x != 0.0 || input.layout_orbit_anchor_y != 0.0 {
        return (input.layout_orbit_anchor_x, input.layout_orbit_anchor_y);
    }
    if let Some(&(x, y, w, h)) = runtime.last_geometries.get(source) {
        return (x as f64 + w as f64 - 28.0, y as f64 + h as f64 - 22.0);
    }
    (
        target_x as f64 + phys_w as f64 * 0.7,
        target_y as f64 + phys_h as f64 + 36.0,
    )
}

fn orbit_stage_origin(
    anchor_x: f64,
    anchor_y: f64,
    target_x: i32,
    target_y: i32,
    phys_w: u32,
    phys_h: u32,
) -> (f64, f64) {
    let w = (phys_w as f64).max(1.0);
    let h = (phys_h as f64).max(1.0);
    let inset_x = w * (12.0 / 880.0);
    let inset_y = h * (12.0 / 580.0);
    let stage_w = (w - inset_x * 2.0).max(1.0);
    let stage_h = (h - inset_y * 2.0).max(1.0);
    let ox = ((anchor_x - (target_x as f64 + inset_x)) / stage_w * 100.0).clamp(-40.0, 140.0);
    let oy = ((anchor_y - (target_y as f64 + inset_y)) / stage_h * 100.0).clamp(-40.0, 140.0);
    (ox, oy)
}

fn clear_orbit_window_region(hwnd_val: isize) {
    let hwnd = HWND(hwnd_val as *mut _);
    unsafe {
        // Both MacroRing (frosted-glass selector card) and Desk Studio render full
        // solid glass surfaces inside the layered window — never punch a GDI hole.
        let _ = SetWindowRgn(hwnd, HRGN::default(), true);
    }
}

fn create_layout_orbit_window(app: &AppHandle) -> Option<WebviewWindow> {
    info!("Creating layout orbit window");
    match WebviewWindowBuilder::new(
        app,
        "layout-orbit",
        WebviewUrl::App("index.html?panel=layout-orbit".into()),
    )
    .title("veliq")
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .shadow(false)
    .focused(false)
    .visible(false)
    .inner_size(356.0, 412.0)
    .build()
    {
        Ok(window) => Some(window),
        Err(err) => {
            warn!(error = %err, "Failed to create layout orbit window");
            None
        }
    }
}

fn create_agent_center_window(
    app: &AppHandle,
    monitor: &MonitorInfo,
    always_on_top: bool,
) -> Option<WebviewWindow> {
    info!(x = monitor.x, y = monitor.y, "Creating agent-center Edge Panel window");
    match WebviewWindowBuilder::new(
        app,
        "agent-center",
        WebviewUrl::App("index.html?panel=agent-center".into()),
    )
    .title("veliq")
    .decorations(false)
    .transparent(true)
    .always_on_top(always_on_top)
    .skip_taskbar(true)
    .resizable(false)
    .shadow(false)
    .focused(false)
    .visible(false)
    .position(monitor.x as f64, monitor.y as f64)
    .inner_size(448.0, 680.0)
    .build()
    {
        Ok(w) => Some(w),
        Err(err) => {
            warn!(error = %err, "Failed to create agent-center window");
            None
        }
    }
}

fn bar_logical_thickness(input: &DockSyncInput) -> f64 {
    // Match the actual painted CSS bar height per theme so initial HWND height equals final
    // height and the top border / hovered icons are never clipped inside the 6px hover overhang.
    if input.settings.theme == "split-islands" || input.settings.theme == "kinetic-shelf" {
        return (input.settings.icon_size as f64 + 28.0).clamp(58.0, 86.0);
    }
    if input.settings.theme == "monolith-hud" {
        return (input.settings.icon_size as f64 + 20.0).clamp(50.0, 74.0);
    }
    (input.settings.icon_size as f64 + 24.0).clamp(54.0, 80.0)
}

fn hover_overflow_logical(_input: &DockSyncInput) -> f64 {
    HOVER_OVERFLOW_LOGICAL
}

fn model_bar_height(input: &DockSyncInput) -> f64 {
    bar_logical_thickness(input)
}

fn effective_bar_logical_height(input: &DockSyncInput, label: &str) -> f64 {
    let modeled = model_bar_height(input);
    let measured = input
        .content_logical_heights
        .get(label)
        .copied()
        .filter(|&h| (44..=120).contains(&h))
        .map(|h| h as f64)
        .unwrap_or(modeled);
    modeled.max(measured)
}

fn model_window_span(input: &DockSyncInput) -> f64 {
    model_bar_height(input) + hover_overflow_logical(input)
}

fn model_slot_count(input: &DockSyncInput) -> u32 {
    input
        .icon_slots
        .max(input.settings.pinned_apps.len() as u32)
        .max(1)
}

fn model_logical_width(input: &DockSyncInput) -> u32 {
    let icon = input.settings.icon_size;
    let mut width = 32u32;
    if input.settings.show_start_button {
        width += icon + 20;
    }
    width += model_slot_count(input) * (icon + 14);
    if input.settings.show_top_bar && input.settings.position != "top" {
        return width + 24;
    }
    for widget in &input.settings.enabled_widgets {
        width += match widget.as_str() {
            "agents" => 152,
            "pico_ai" => 108,
            "pico_voice" | "pico_docs" => 44,
            "media" => 104,
            "notes" => 96,
            "weather" | "system" | "git" => 88,
            _ => 78,
        };
    }
    // Account for Macro Ring pill, clock & settings utility cluster + zone dividers.
    width += 210;
    if !input.settings.dock_layout.center.is_empty() {
        width += 28;
    }
    if input.settings.theme == "split-islands" {
        width += 88;
    }
    width + icon + 48
}

fn logical_dock_size(
    input: &DockSyncInput,
    monitor: &MonitorInfo,
    label: &str,
    scale: f64,
) -> (f64, f64) {
    let pos = input.settings.position.as_str();
    let is_vertical = pos == "left" || pos == "right";
    let is_full_width = input.settings.layout_style == "full-width";
    let screen_w = (monitor.width as f64 / scale).floor().max(320.0);
    let screen_h = (monitor.height as f64 / scale).floor().max(320.0);
    if is_vertical {
        let logical_w = bar_logical_thickness(input) + hover_overflow_logical(input);
        let logical_h = if is_full_width {
            screen_h
        } else {
            let slots = model_slot_count(input) as f64;
            let widgets = input.settings.enabled_widgets.len() as f64;
            (120.0 + slots * (input.settings.icon_size as f64 + 12.0) + widgets * 36.0)
                .clamp(280.0, screen_h)
        };
        (logical_w, logical_h)
    } else {
        let logical_w = if is_full_width {
            screen_w
        } else if let Some(&measured_w) = input
            .content_logical_widths
            .get(label)
            .filter(|&&w| w >= 240)
        {
            (measured_w as f64).clamp(280.0, screen_w - 8.0)
        } else {
            (model_logical_width(input) as f64).clamp(280.0, screen_w - 8.0)
        };
        // Expand vertical span if the rendered bar exceeds the modeled height so top borders
        // and icon hover lift never clip, while keeping initial height equal to final height
        // for standard themes.
        let logical_h = effective_bar_logical_height(input, label) + hover_overflow_logical(input);
        (logical_w, logical_h)
    }
}

fn dock_phys_size(
    input: &DockSyncInput,
    monitor: &MonitorInfo,
    label: &str,
    scale: f64,
) -> (u32, u32) {
    let (logical_w, logical_h) = logical_dock_size(input, monitor, label, scale);
    let max_w = monitor.width.max(1) as u32;
    let max_h = monitor.height.max(1) as u32;
    (
        ((logical_w * scale).round() as u32).min(max_w),
        ((logical_h * scale).round() as u32).min(max_h),
    )
}

fn dock_phys_margin(_input: &DockSyncInput, _scale: f64) -> i32 {
    0
}

fn physical_dock_origin_x(
    input: &DockSyncInput,
    monitor: &MonitorInfo,
    label: &str,
    scale: f64,
) -> i32 {
    let pos = input.settings.position.as_str();
    let (phys_width, _) = dock_phys_size(input, monitor, label, scale);
    let phys_margin = dock_phys_margin(input, scale);
    let max_x = monitor.x + (monitor.width - phys_width as i32).max(0);
    if pos == "left" {
        (monitor.x + phys_margin).clamp(monitor.x, max_x)
    } else if pos == "right" {
        (monitor.x + monitor.width - phys_width as i32 - phys_margin).clamp(monitor.x, max_x)
    } else if input.settings.layout_style == "full-width" {
        monitor.x
    } else {
        (monitor.x + (monitor.width - phys_width as i32) / 2).clamp(monitor.x, max_x)
    }
}

fn physical_dock_origin_y(
    input: &DockSyncInput,
    monitor: &MonitorInfo,
    label: &str,
    scale: f64,
    anchor_bottom: i32,
) -> i32 {
    let pos = input.settings.position.as_str();
    let is_vertical = pos == "left" || pos == "right";
    let (_, phys_height) = dock_phys_size(input, monitor, label, scale);
    let phys_margin = dock_phys_margin(input, scale);
    if is_vertical {
        if input.settings.layout_style == "full-width" {
            monitor.y
        } else {
            monitor.y + (monitor.height - phys_height as i32) / 2
        }
    } else if pos == "top" {
        monitor.y + phys_margin
    } else {
        (anchor_bottom - phys_height as i32 - phys_margin).max(monitor.y)
    }
}

fn reported_bar_thickness_px(
    input: &DockSyncInput,
    _label: &str,
    scale: f64,
    _is_vertical: bool,
) -> i32 {
    let logical = bar_logical_thickness(input);
    (logical * scale).round() as i32
}

fn spawn_create_dock_window(
    app: &AppHandle,
    label: &str,
    monitor: &MonitorInfo,
    input: &DockSyncInput,
) {
    let mut guard = CREATING_DOCK_WINDOWS
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let set = guard.get_or_insert_with(HashSet::new);
    if !set.insert(label.to_string()) {
        return;
    }
    drop(guard);

    let app_handle = app.clone();
    let label_owned = label.to_string();
    let monitor_owned = monitor.clone();
    let input_owned = input.clone();
    std::thread::spawn(move || {
        let created = create_dock_window(&app_handle, &label_owned, &monitor_owned, &input_owned).is_some();
        let app_back = app_handle.clone();
        let label_back = label_owned.clone();
        let _ = app_handle.run_on_main_thread(move || {
            let mut guard = CREATING_DOCK_WINDOWS
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            if let Some(set) = guard.as_mut() {
                set.remove(&label_back);
            }
            drop(guard);
            if created {
                if let Some(st) = app_back.try_state::<std::sync::Arc<crate::commands::AppState>>() {
                    st.sync_dock_window(&app_back);
                }
            }
        });
    });
}

fn create_dock_window(
    app: &AppHandle,
    label: &str,
    monitor: &MonitorInfo,
    input: &DockSyncInput,
) -> Option<WebviewWindow> {
    let scale = monitor.scale_factor.max(1.0);
    let (init_logical_w, init_logical_h) = logical_dock_size(input, monitor, label, scale);
    let (init_phys_w, init_phys_h) = dock_phys_size(input, monitor, label, scale);
    let init_x = physical_dock_origin_x(input, monitor, label, scale);
    let anchor_bottom = monitor.work_y + monitor.work_height;
    let init_y = physical_dock_origin_y(input, monitor, label, scale, anchor_bottom);
    info!(
        label,
        x = monitor.x,
        y = monitor.y,
        init_x,
        init_y,
        init_logical_w,
        init_logical_h,
        scale,
        "Creating dock window"
    );
    match WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html".into()))
        .title("veliq")
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .focused(false)
        .visible(false)
        .position(init_x as f64, init_y as f64)
        .inner_size(init_logical_w, init_logical_h)
        .build()
    {
        Ok(win) => {
            let _ = win.set_position(Position::Physical(PhysicalPosition::new(init_x, init_y)));
            let _ = win.set_size(Size::Physical(PhysicalSize::new(init_phys_w, init_phys_h)));
            Some(win)
        }
        Err(err) => {
            warn!(label, error = %err, "Failed to create dock window");
            None
        }
    }
}

fn effective_logical_width(
    input: &DockSyncInput,
    monitor: &MonitorInfo,
    _label: &str,
    scale: f64,
) -> u32 {
    let screen_max = ((monitor.width as f64 / scale).floor() as u32)
        .saturating_sub(16)
        .max(320);
    model_logical_width(input).clamp(280, screen_max)
}

fn reserved_height_px_for_dock(input: &DockSyncInput, _label: &str, scale: f64) -> i32 {
    (bar_logical_thickness(input) * scale.max(1.0)).round() as i32
}

fn topbar_phys_geometry(
    input: &DockSyncInput,
    monitor: &MonitorInfo,
    label: &str,
    scale: f64,
) -> (i32, i32, u32, u32) {
    if input.settings.veliq_os_mode {
        if input.settings.minimal_bar_mode {
            let phys_w = monitor.width.max(320) as u32;
            let phys_h = (30.0 * scale).round() as u32;
            return (monitor.x, monitor.y, phys_w, phys_h);
        }
        let margin_x = (6.0 * scale).round() as i32;
        let top_margin = (4.0 * scale).round() as i32;
        let phys_w = (monitor.width - margin_x * 2).max(320) as u32;
        let phys_h = (36.0 * scale).round() as u32;
        return (monitor.x + margin_x, monitor.y + top_margin, phys_w, phys_h);
    }

    let screen_w = (monitor.width as f64 / scale).floor().max(320.0);
    let logical_w = input
        .content_logical_widths
        .get(label)
        .copied()
        .filter(|&w| w >= 180)
        .map(|w| (w as f64).clamp(200.0, screen_w - 32.0))
        .unwrap_or_else(|| 440.0_f64.min(screen_w - 32.0));
    let logical_h = input
        .content_logical_heights
        .get(label)
        .copied()
        .filter(|&h| (28..=72).contains(&h))
        .map(|h| h as f64 + 4.0)
        .unwrap_or(42.0);
    let phys_w = ((logical_w * scale).round() as u32).min(monitor.width.max(1) as u32);
    let phys_h = ((logical_h * scale).round() as u32).min(monitor.height.max(1) as u32);
    let top_margin = (8.0 * scale).round() as i32;
    let max_x = monitor.x + (monitor.width - phys_w as i32).max(0);
    let target_x = (monitor.x + (monitor.width - phys_w as i32) / 2).clamp(monitor.x, max_x);
    let target_y = monitor.y + top_margin;
    (target_x, target_y, phys_w, phys_h)
}

fn spawn_create_topbar_window(
    app: &AppHandle,
    label: &str,
    monitor: &MonitorInfo,
    input: &DockSyncInput,
) {
    let mut guard = CREATING_TOPBAR_WINDOWS
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let set = guard.get_or_insert_with(HashSet::new);
    if !set.insert(label.to_string()) {
        return;
    }
    drop(guard);

    let app_handle = app.clone();
    let label_owned = label.to_string();
    let monitor_owned = monitor.clone();
    let input_owned = input.clone();
    std::thread::spawn(move || {
        let created =
            create_topbar_window(&app_handle, &label_owned, &monitor_owned, &input_owned).is_some();
        let app_back = app_handle.clone();
        let label_back = label_owned.clone();
        let _ = app_handle.run_on_main_thread(move || {
            let mut guard = CREATING_TOPBAR_WINDOWS
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            if let Some(set) = guard.as_mut() {
                set.remove(&label_back);
            }
            drop(guard);
            if created {
                if let Some(st) =
                    app_back.try_state::<std::sync::Arc<crate::commands::AppState>>()
                {
                    st.sync_dock_window(&app_back);
                }
            }
        });
    });
}

fn create_topbar_window(
    app: &AppHandle,
    label: &str,
    monitor: &MonitorInfo,
    input: &DockSyncInput,
) -> Option<WebviewWindow> {
    let scale = monitor.scale_factor.max(1.0);
    let (init_x, init_y, init_phys_w, init_phys_h) =
        topbar_phys_geometry(input, monitor, label, scale);
    let init_logical_w = (init_phys_w as f64 / scale).max(200.0);
    let init_logical_h = (init_phys_h as f64 / scale).max(28.0);
    info!(
        label,
        init_x,
        init_y,
        init_logical_w,
        init_logical_h,
        scale,
        "Creating topbar window"
    );
    match WebviewWindowBuilder::new(
        app,
        label,
        WebviewUrl::App("index.html?panel=topbar".into()),
    )
    .title("veliq")
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .shadow(false)
    .focused(false)
    .visible(false)
    .position(init_x as f64, init_y as f64)
    .inner_size(init_logical_w, init_logical_h)
    .build()
    {
        Ok(win) => {
            let _ = win.set_position(Position::Physical(PhysicalPosition::new(init_x, init_y)));
            let _ = win.set_size(Size::Physical(PhysicalSize::new(init_phys_w, init_phys_h)));
            Some(win)
        }
        Err(err) => {
            warn!(label, error = %err, "Failed to create topbar window");
            None
        }
    }
}

fn monitor_for_label(
    monitors: &[MonitorInfo],
    settings: &DockSettings,
    label: &str,
) -> MonitorInfo {
    if let Some(rest) = label.strip_prefix("dock-").or_else(|| label.strip_prefix("topbar-")) {
        if let Ok(idx) = rest.parse::<usize>() {
            if let Some(m) = monitors.get(idx) {
                return m.clone();
            }
        }
    }
    if settings.show_on_all_monitors && monitors.len() > 1 {
        return monitors[0].clone();
    }
    monitor_for_index(monitors, settings.monitor_index).unwrap_or_else(|| monitors[0].clone())
}

fn configure_transparent_dwm_window(hwnd_val: isize, apply_dwm: bool) {
    configure_transparent_dwm_window_ex(hwnd_val, apply_dwm, true);
}

fn configure_transparent_dwm_window_ex(hwnd_val: isize, apply_dwm: bool, topmost: bool) {
    let hwnd = HWND(hwnd_val as *mut _);
    if hwnd.0.is_null() {
        return;
    }
    // SAFETY: Configures our owned borderless window's extended style (`WS_EX_TOOLWINDOW`) and
    // Windows 11 DWM border attribute without mutating `tao`'s `GWL_STYLE` (which triggers DWM caption buttons).
    unsafe {
        let cur_ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        let strip_ex = WS_EX_WINDOWEDGE.0
            | WS_EX_DLGMODALFRAME.0
            | WS_EX_CLIENTEDGE.0
            | WS_EX_APPWINDOW.0
            | if topmost { 0 } else { WS_EX_TOPMOST.0 };
        let add_ex = WS_EX_TOOLWINDOW.0 | if topmost { WS_EX_TOPMOST.0 } else { 0 };
        let new_ex = (cur_ex & !strip_ex) | add_ex;
        if new_ex != cur_ex {
            SetWindowLongW(hwnd, GWL_EXSTYLE, new_ex as i32);
            let _ = SetWindowPos(
                hwnd,
                HWND(std::ptr::null_mut()),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
        }

        if apply_dwm {
            let corner_pref: DWM_WINDOW_CORNER_PREFERENCE = DWMWCP_DONOTROUND;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                &corner_pref as *const _ as *const _,
                std::mem::size_of::<DWM_WINDOW_CORNER_PREFERENCE>() as u32,
            );
            let no_border = DWMWA_COLOR_NONE_VALUE;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_BORDER_COLOR,
                &no_border as *const _ as *const _,
                std::mem::size_of::<u32>() as u32,
            );
        }
    }
}

fn set_webview_bounds_clean(
    window: &WebviewWindow,
    hwnd_val: isize,
    x: i32,
    y: i32,
    w: u32,
    h: u32,
) {
    set_webview_bounds_clean_ex(window, hwnd_val, x, y, w, h, true);
}

fn set_webview_bounds_clean_ex(
    window: &WebviewWindow,
    hwnd_val: isize,
    x: i32,
    y: i32,
    w: u32,
    h: u32,
    topmost: bool,
) {
    let hwnd = HWND(hwnd_val as *mut _);
    if hwnd.0.is_null() {
        let _ = window.set_position(Position::Physical(PhysicalPosition::new(x, y)));
        let _ = window.set_size(Size::Physical(PhysicalSize::new(w, h)));
        return;
    }

    // 1) Move + resize atomically via Win32 SetWindowPos BEFORE querying GetClientRect or
    //    updating WebView2 Bounds. When moving a window across monitors with different DPIs
    //    (e.g. 100% -> 125%), Windows synchronously dispatches WM_DPICHANGED inside the first
    //    SetWindowPos and tao rescales the window by the DPI ratio (e.g. 1910x73 -> 2388x91),
    //    spilling the dock onto the adjacent monitor. Verify GetWindowRect and run a second
    //    SetWindowPos pass once the HWND is on the target monitor DPI so exact physical bounds lock.
    // SAFETY: `hwnd` belongs to our own `WebviewWindow`.
    let target_w = w as i32;
    let target_h = h as i32;
    let z_after = if topmost { HWND_TOPMOST } else { HWND(std::ptr::null_mut()) };
    let z_flags = if topmost {
        SWP_NOACTIVATE | SWP_NOOWNERZORDER
    } else {
        SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_NOZORDER
    };
    unsafe {
        for pass in 0..2 {
            let _ = SetWindowPos(
                hwnd,
                z_after,
                x,
                y,
                target_w,
                target_h,
                z_flags,
            );
            let mut wr = RECT::default();
            if GetWindowRect(hwnd, &mut wr).is_ok()
                && wr.left == x
                && wr.top == y
                && (wr.right - wr.left) == target_w
                && (wr.bottom - wr.top) == target_h
            {
                break;
            }
            if pass == 0 {
                debug!(
                    x,
                    y,
                    target_w,
                    target_h,
                    got_x = wr.left,
                    got_y = wr.top,
                    got_w = wr.right - wr.left,
                    got_h = wr.bottom - wr.top,
                    "Re-applying SetWindowPos after cross-DPI WM_DPICHANGED rescale"
                );
            }
        }
    }

    let mut cr = RECT::default();
    let (cli_w, cli_h) = unsafe {
        if GetClientRect(hwnd, &mut cr).is_ok() && cr.right > cr.left && cr.bottom > cr.top {
            (cr.right - cr.left, cr.bottom - cr.top)
        } else {
            (w as i32, h as i32)
        }
    };

    // 2) Resize wry's direct child host HWND(s) to match the parent client rect so WebView2's
    //    rendering is never clipped to the initial window creation width after growing.
    unsafe {
        if let Ok(mut child) = GetWindow(hwnd, GW_CHILD) {
            while !child.0.is_null() {
                let _ = SetWindowPos(
                    child,
                    HWND(std::ptr::null_mut()),
                    0,
                    0,
                    cli_w,
                    cli_h,
                    SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
                );
                match GetWindow(child, GW_HWNDNEXT) {
                    Ok(next) => child = next,
                    Err(_) => break,
                }
            }
        }
    }

    // 3) Sync WebView2 controller bounds to the exact final physical client rect.
    let _ = window.with_webview(move |wv| {
        // SAFETY: `wv.controller()` is valid on the main thread.
        unsafe {
            let ctrl = wv.controller();
            let mut bounds = std::mem::zeroed();
            if ctrl.Bounds(&mut bounds).is_ok() {
                if bounds.left != 0
                    || bounds.top != 0
                    || bounds.right != cli_w
                    || bounds.bottom != cli_h
                {
                    bounds.left = 0;
                    bounds.top = 0;
                    bounds.right = cli_w;
                    bounds.bottom = cli_h;
                    if let Err(err) = ctrl.SetBounds(bounds) {
                        warn!(error = ?err, cli_w, cli_h, "WebView2 SetBounds failed");
                    }
                }
                let _ = ctrl.NotifyParentWindowPositionChanged();
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn monitor(width: i32, height: i32, scale_factor: f64) -> MonitorInfo {
        MonitorInfo {
            index: 0,
            name: "\\\\.\\DISPLAY1".to_string(),
            is_primary: true,
            x: 0,
            y: 0,
            width,
            height,
            work_x: 0,
            work_y: 0,
            work_width: width,
            work_height: height,
            dpi: (96.0 * scale_factor).round() as u32,
            scale_factor,
        }
    }

    #[test]
    fn effective_width_isolates_monitors_and_clamps_to_logical_screen() {
        let mut input = DockSyncInput {
            settings: DockSettings {
                icon_size: 33,
                bottom_margin: 1,
                ..DockSettings::default()
            },
            panel_state: PanelState::default(),
            panel_anchor_x: None,
            panel_anchor_y: None,
            agent_center_open: false,
            agent_center_detached: false,
            agent_center_source_label: String::new(),
            layout_orbit_open: false,
            layout_orbit_studio: false,
            layout_orbit_source_label: String::new(),
            layout_orbit_anchor_x: 0.0,
            layout_orbit_anchor_y: 0.0,
            manually_hidden: false,
            content_logical_widths: HashMap::new(),
            content_logical_heights: HashMap::new(),
            exclude_pid: 0,
            icon_slots: 4,
        };
        input.settings.enabled_widgets.clear();
        input.settings.pinned_apps.clear();
        input.content_logical_widths.insert("dock".to_string(), 728);
        input.content_logical_widths.insert("dock-1".to_string(), 1400);

        let fhd_100 = monitor(1920, 1080, 1.0);
        let hd_150 = monitor(1280, 720, 1.5);
        let stable = effective_logical_width(&input, &fhd_100, "dock", 1.0);
        assert_eq!(stable, effective_logical_width(&input, &fhd_100, "dock-1", 1.0));
        assert!(stable >= 280);
        let narrow = effective_logical_width(&input, &hd_150, "dock-1", 1.5);
        assert!(narrow <= 837);
    }

    #[test]
    fn appbar_reserved_height_scales_with_dpi_and_bar_height() {
        let mut input = DockSyncInput {
            settings: DockSettings {
                icon_size: 33,
                bottom_margin: 1,
                ..DockSettings::default()
            },
            panel_state: PanelState::default(),
            panel_anchor_x: None,
            panel_anchor_y: None,
            agent_center_open: false,
            agent_center_detached: false,
            agent_center_source_label: String::new(),
            layout_orbit_open: false,
            layout_orbit_studio: false,
            layout_orbit_source_label: String::new(),
            layout_orbit_anchor_x: 0.0,
            layout_orbit_anchor_y: 0.0,
            manually_hidden: false,
            content_logical_widths: HashMap::new(),
            content_logical_heights: HashMap::new(),
            exclude_pid: 0,
            icon_slots: 4,
        };
        input.content_logical_heights.insert("dock".to_string(), 68);

        assert_eq!(reserved_height_px_for_dock(&input, "dock", 1.0), 57);
        assert_eq!(reserved_height_px_for_dock(&input, "dock-1", 1.25), 71);
        input.settings.bottom_margin = 0;
        assert_eq!(reserved_height_px_for_dock(&input, "dock", 1.0), 57);
    }

    #[test]
    fn secondary_hidpi_monitor_bounds_never_spill_onto_adjacent_monitor() {
        let mut input = DockSyncInput {
            settings: DockSettings {
                icon_size: 32,
                theme: "split-islands".to_string(),
                layout_style: "pill".to_string(),
                position: "bottom".to_string(),
                ..DockSettings::default()
            },
            panel_state: PanelState::default(),
            panel_anchor_x: None,
            panel_anchor_y: None,
            agent_center_open: false,
            agent_center_detached: false,
            agent_center_source_label: String::new(),
            layout_orbit_open: false,
            layout_orbit_studio: false,
            layout_orbit_source_label: String::new(),
            layout_orbit_anchor_x: 0.0,
            layout_orbit_anchor_y: 0.0,
            manually_hidden: false,
            content_logical_widths: HashMap::new(),
            content_logical_heights: HashMap::new(),
            exclude_pid: 0,
            icon_slots: 10,
        };
        input.content_logical_widths.insert("dock-1".to_string(), 1568);
        input.content_logical_heights.insert("dock-1".to_string(), 60);

        let mut left_125 = monitor(1920, 1080, 1.25);
        left_125.is_primary = false;
        left_125.x = -1920;
        left_125.work_x = -1920;

        let (phys_w, phys_h) = dock_phys_size(&input, &left_125, "dock-1", 1.25);
        let origin_x = physical_dock_origin_x(&input, &left_125, "dock-1", 1.25);

        assert!(phys_w <= left_125.width as u32);
        assert!(origin_x >= left_125.x);
        assert!(origin_x + phys_w as i32 <= left_125.x + left_125.width);
        // Split-islands at icon_size=32 renders 60px tall -> HWND must include hover headroom (>= 66 logical px -> 83 physical px at 1.25x)
        assert!(phys_h >= 82);
    }

    #[test]
    fn measured_bar_height_expands_window_span_to_prevent_top_clipping() {
        let mut input = DockSyncInput {
            settings: DockSettings {
                icon_size: 32,
                theme: "split-islands".to_string(),
                layout_style: "pill".to_string(),
                position: "bottom".to_string(),
                ..DockSettings::default()
            },
            panel_state: PanelState::default(),
            panel_anchor_x: None,
            panel_anchor_y: None,
            agent_center_open: false,
            agent_center_detached: false,
            agent_center_source_label: String::new(),
            layout_orbit_open: false,
            layout_orbit_studio: false,
            layout_orbit_source_label: String::new(),
            layout_orbit_anchor_x: 0.0,
            layout_orbit_anchor_y: 0.0,
            manually_hidden: false,
            content_logical_widths: HashMap::new(),
            content_logical_heights: HashMap::new(),
            exclude_pid: 0,
            icon_slots: 4,
        };
        let fhd = monitor(1920, 1080, 1.0);
        let (_, base_h) = logical_dock_size(&input, &fhd, "dock", 1.0);
        assert_eq!(base_h, 66.0);

        input.content_logical_heights.insert("dock".to_string(), 68);
        let (_, expanded_h) = logical_dock_size(&input, &fhd, "dock", 1.0);
        assert_eq!(expanded_h, 74.0);
    }
}
