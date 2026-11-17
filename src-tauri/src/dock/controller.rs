use crate::settings::DockSettings;
use crate::windows::monitors::{
    get_monitors, is_composition_enabled, is_fullscreen_window_on_monitor, monitor_for_index,
};
use crate::windows::taskbar::TaskbarIntegrationController;
use crate::windows::MonitorInfo;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::time::{Duration, Instant};
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, Position, Size, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};
use tracing::{debug, info, warn};
use windows::Win32::Foundation::{HWND, POINT, RECT};
use windows::Win32::Graphics::Dwm::{
    DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_WINDOW_CORNER_PREFERENCE,
    DWMWCP_DONOTROUND, DWM_WINDOW_CORNER_PREFERENCE,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetClientRect, GetCursorPos, GetWindowLongW, GetWindowRect, SetWindowLongW, SetWindowPos,
    GWL_EXSTYLE, HWND_TOPMOST, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOOWNERZORDER,
    SWP_NOSIZE, SWP_NOZORDER, WS_EX_APPWINDOW, WS_EX_CLIENTEDGE, WS_EX_DLGMODALFRAME,
    WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_WINDOWEDGE,
};

const DWMWA_COLOR_NONE_VALUE: u32 = 0xFFFFFFFE;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PanelState {
    pub kind: String, // "none" | "settings" | "popover" | "context"
    pub popover_id: Option<String>,
    pub context_app_key: Option<String>,
    pub source_label: String,
}

#[derive(Debug, Clone)]
pub struct DockSyncInput {
    pub settings: DockSettings,
    pub panel_state: PanelState,
    pub agent_center_open: bool,
    pub agent_center_source_label: String,
    pub manually_hidden: bool,
    pub content_logical_widths: HashMap<String, u32>,
    pub content_logical_heights: HashMap<String, u32>,
    pub exclude_pid: u32,
}

#[derive(Debug, Default)]
pub struct SharedDockState {
    pub manually_hidden: bool,
    pub agent_center_open: bool,
    pub agent_center_source_label: String,
    pub panel_state: PanelState,
    pub panel_opened_at: Option<std::time::Instant>,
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

    pub fn snapshot_input(&self, settings: DockSettings, exclude_pid: u32) -> DockSyncInput {
        DockSyncInput {
            settings,
            panel_state: self.panel_state.clone(),
            agent_center_open: self.agent_center_open,
            agent_center_source_label: if self.agent_center_source_label.is_empty() {
                "dock".to_string()
            } else {
                self.agent_center_source_label.clone()
            },
            manually_hidden: self.manually_hidden,
            content_logical_widths: self.content_logical_widths.clone(),
            content_logical_heights: self.content_logical_heights.clone(),
            exclude_pid,
        }
    }
}

/// Main-thread-only executor for dock windows and Win32 AppBar/taskbar integration.
/// Never shares a `Mutex` with IPC threads, eliminating any possibility of re-entrant deadlocks
/// during `WebviewWindowBuilder::build()`, `SetWindowPos`, or `SHAppBarMessage`.
#[derive(Debug, Default)]
pub struct MainThreadDockRuntime {
    pub last_cursor_near_dock: Option<Instant>,
    pub last_taskbar_enforce: Option<Instant>,
    pub last_mode: String,
    pub last_is_vertical: Option<bool>,
    pub last_layout_style: String,
    pub pending_recreate: bool,
    pub last_geometries: HashMap<String, (i32, i32, u32, u32)>,
    pub last_panel_geom: Option<(i32, i32, u32, u32)>,
    pub last_panel_open: bool,
    pub last_agent_center_geom: Option<(i32, i32, u32, u32)>,
    pub last_agent_center_open: bool,
    pub last_agent_center_pinned: Option<bool>,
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
            self.pending_recreate = true;
            if let Some(win) = app.get_webview_window("dock") {
                if let Ok(hwnd) = win.hwnd() {
                    self.taskbar.unregister_appbar_hwnd(hwnd.0 as isize);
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
                let app_retry = app.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(75));
                    if let Some(st) = app_retry.try_state::<std::sync::Arc<crate::commands::AppState>>() {
                        st.sync_dock_window(&app_retry);
                    }
                });
                return;
            }
            self.pending_recreate = false;
            info!("Recreating dock windows at native target geometry");
        }

        if input.settings.mode == "replacement" {
            let should_enforce = self
                .last_taskbar_enforce
                .map(|t| t.elapsed() >= Duration::from_secs(2))
                .unwrap_or(true);
            if mode_changed || self.last_taskbar_enforce.is_none() {
                self.taskbar.ensure_windows_taskbar_auto_hide(true);
            }
            if should_enforce {
                self.taskbar.enforce_native_taskbar_hidden(true);
                self.last_taskbar_enforce = Some(Instant::now());
            }
        } else {
            self.taskbar.unregister();
            self.last_taskbar_enforce = None;
        }

        let multi_monitor = input.settings.show_on_all_monitors && monitors.len() > 1;
        let panel_open = input.panel_state.kind != "none";

        if multi_monitor {
            let primary_win = match app.get_webview_window("dock") {
                Some(existing) => Some(existing),
                None => create_dock_window(app, "dock", &monitors[0], input),
            };
            if let Some(primary_win) = primary_win {
                self.sync_single_window(&primary_win, "dock", &monitors[0], input, panel_open, true);
            }

            for (idx, monitor) in monitors.iter().enumerate().skip(1) {
                let label = format!("dock-{idx}");
                let win = match app.get_webview_window(&label) {
                    Some(existing) => existing,
                    None => match create_dock_window(app, &label, monitor, input) {
                        Some(created) => created,
                        None => continue,
                    },
                };
                self.sync_single_window(&win, &label, monitor, input, panel_open, false);
            }

            self.close_extra_dock_windows(app, monitors.len());
        } else {
            self.close_extra_dock_windows(app, 1);
            if let Some(monitor) = monitor_for_index(&monitors, input.settings.monitor_index) {
                let primary_win = match app.get_webview_window("dock") {
                    Some(existing) => Some(existing),
                    None => create_dock_window(app, "dock", &monitor, input),
                };
                if let Some(primary_win) = primary_win {
                    self.sync_single_window(&primary_win, "dock", &monitor, input, panel_open, true);
                }
            }
        }

        self.sync_panel_window(app, input, &monitors);
        self.sync_agent_center_window(app, input, &monitors);
    }

    fn close_extra_dock_windows(&mut self, app: &AppHandle, active_count: usize) {
        for idx in active_count..8 {
            let label = format!("dock-{idx}");
            if let Some(win) = app.get_webview_window(&label) {
                if let Ok(hwnd) = win.hwnd() {
                    self.taskbar.unregister_appbar_hwnd(hwnd.0 as isize);
                }
                let _ = win.close();
                self.last_geometries.remove(&label);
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

        let auto_hidden = self.evaluate_auto_hide(input, monitor, label, panel_open);
        if is_primary_dock {
            self.is_fullscreen_hidden = fullscreen;
            self.is_auto_hidden = auto_hidden;
        }

        if input.manually_hidden || fullscreen || auto_hidden {
            if let Ok(hwnd) = window.hwnd() {
                self.taskbar.unregister_appbar_hwnd(hwnd.0 as isize);
            }
            if window.is_visible().unwrap_or(false) {
                let _ = window.hide();
                debug!(label, "Hid dock window");
            }
            return;
        }

        self.apply_geometry(window, label, input, monitor);

        if !window.is_visible().unwrap_or(false) {
            let _ = window.show();
            self.ensure_dwm_clean(window);
            debug!(label, "Showed dock window");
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

        let panel_win = match app.get_webview_window("dock-panel") {
            Some(existing) => existing,
            None => match create_panel_window(app, &monitor) {
                Some(created) => created,
                None => return,
            },
        };
        self.ensure_dwm_clean(&panel_win);

        if input.panel_state.kind == "none" {
            self.last_panel_open = false;
            if panel_win.is_visible().unwrap_or(false) {
                let _ = panel_win.hide();
            }
            return;
        }

        let (logical_w, logical_h): (f64, f64) = match input.panel_state.kind.as_str() {
            "settings" => (416.0, 532.0),
            "context" => (322.0, 300.0),
            _ => (376.0, 384.0),
        };

        let scale = monitor.scale_factor.max(1.0);
        let phys_w = (logical_w * scale).round() as u32;
        let phys_h = (logical_h * scale).round() as u32;

        let pos = input.settings.position.as_str();
        let is_top = pos == "top";
        let is_left = pos == "left";
        let is_right = pos == "right";
        let is_vertical = is_left || is_right;
        let is_full_width = input.settings.layout_style == "full-width";
        let phys_margin = if is_full_width {
            0
        } else {
            (input.settings.bottom_margin as f64 * scale).round() as i32
        };
        let dock_bar_thickness = ((input.settings.icon_size as f64 + 22.0) * scale).round() as i32;
        let gap = (8.0 * scale).round() as i32;

        let target_x = if is_left {
            monitor.x + phys_margin + dock_bar_thickness + gap
        } else if is_right {
            (monitor.x + monitor.width - phys_margin - dock_bar_thickness - gap - phys_w as i32)
                .max(monitor.x + 8)
        } else {
            monitor.x + (monitor.width - phys_w as i32) / 2
        };
        let target_y = if is_vertical {
            monitor.y + (monitor.height - phys_h as i32) / 2
        } else if is_top {
            monitor.y + phys_margin + dock_bar_thickness + gap
        } else {
            let anchor_bottom = self.anchor_bottom_px(&monitor);
            (anchor_bottom - phys_margin - dock_bar_thickness - gap - phys_h as i32)
                .max(monitor.y + 8)
        };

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
        self.last_panel_open = true;
        if just_opened || !panel_win.is_visible().unwrap_or(false) {
            let _ = panel_win.show();
            self.ensure_dwm_clean(&panel_win);
            let _ = panel_win.set_focus();
        }
    }

    fn sync_agent_center_window(
        &mut self,
        app: &AppHandle,
        input: &DockSyncInput,
        monitors: &[MonitorInfo],
    ) {
        let monitor = monitor_for_label(monitors, &input.settings, &input.agent_center_source_label);

        let win = match app.get_webview_window("agent-center") {
            Some(existing) => existing,
            None => match create_agent_center_window(app, &monitor, input.settings.edge_panel_pinned) {
                Some(created) => created,
                None => return,
            },
        };
        self.ensure_dwm_clean(&win);

        if !input.agent_center_open {
            self.last_agent_center_open = false;
            if win.is_visible().unwrap_or(false) {
                let _ = win.hide();
            }
            return;
        }

        if self.last_agent_center_pinned != Some(input.settings.edge_panel_pinned) {
            let _ = win.set_always_on_top(input.settings.edge_panel_pinned);
            self.last_agent_center_pinned = Some(input.settings.edge_panel_pinned);
        }

        let scale = monitor.scale_factor.max(1.0);
        let mon_logical_w = (monitor.width as f64 / scale).floor();
        let mon_logical_h = (monitor.height as f64 / scale).floor();
        let logical_w = 408.0f64.min((mon_logical_w - 28.0).max(320.0));
        let dock_clearance = if input.settings.auto_hide {
            24.0
        } else {
            (input.settings.icon_size as f64 + 24.0).max(68.0)
                + input.settings.bottom_margin as f64
                + 24.0
        };
        let logical_h = (mon_logical_h - dock_clearance - 20.0).clamp(360.0, 860.0);

        let phys_w = (logical_w * scale).round() as u32;
        let phys_h = (logical_h * scale).round() as u32;
        let pad = (12.0 * scale).round() as i32;

        let target_x = if input.settings.edge_panel_side == "left" {
            monitor.x + pad
        } else {
            monitor.x + monitor.width - phys_w as i32 - pad
        };
        let target_y = if input.settings.position == "top" {
            (monitor.y + (dock_clearance * scale).round() as i32).min(monitor.y + monitor.height - phys_h as i32 - pad)
        } else {
            monitor.y + pad
        };

        let next_geom = (target_x, target_y, phys_w, phys_h);
        if self.last_agent_center_geom != Some(next_geom) {
            if let Ok(hwnd) = win.hwnd() {
                set_webview_bounds_clean(&win, hwnd.0 as isize, target_x, target_y, phys_w, phys_h);
                self.last_agent_center_geom = Some(next_geom);
            }
        }

        let just_opened = !self.last_agent_center_open;
        self.last_agent_center_open = true;
        if just_opened || !win.is_visible().unwrap_or(false) {
            let _ = win.show();
            self.ensure_dwm_clean(&win);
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
            self.last_cursor_near_dock = Some(Instant::now());
            return false;
        }

        let mut pt = POINT::default();
        // SAFETY: `GetCursorPos` writes the current screen cursor coordinates into `pt`.
        let got_cursor = unsafe { GetCursorPos(&mut pt).is_ok() };
        if !got_cursor {
            return false;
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

        if in_edge_trigger || (!self.is_auto_hidden && in_dock_zone) {
            self.last_cursor_near_dock = Some(Instant::now());
            return false;
        }

        match self.last_cursor_near_dock {
            Some(ts) => ts.elapsed() > Duration::from_millis(650),
            None => true,
        }
    }

    fn anchor_bottom_px(&self, monitor: &MonitorInfo) -> i32 {
        let taskbar_hidden = self.taskbar.native_taskbar_hidden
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
        let pos = input.settings.position.as_str();
        let is_top = pos == "top";
        let is_left = pos == "left";
        let is_right = pos == "right";
        let is_vertical = is_left || is_right;
        let is_full_width = input.settings.layout_style == "full-width";

        let phys_width = if is_vertical {
            let logical_w = input
                .content_logical_widths
                .get(label)
                .copied()
                .map(|w| w as f64)
                .unwrap_or_else(|| (input.settings.icon_size as f64 + 46.0).max(86.0));
            (logical_w * scale).round() as u32
        } else if is_full_width {
            monitor.width as u32
        } else {
            let logical_width = effective_logical_width(input, monitor, label, scale) as f64;
            (logical_width * scale).round() as u32
        };

        // Generous shadow + tooltip headroom so drop shadows never clip against window borders
        let phys_height = if is_vertical {
            if is_full_width {
                monitor.height as u32
            } else {
                let screen_max_h = ((monitor.height as f64 / scale).floor()).max(320.0);
                let logical_h = input
                    .content_logical_heights
                    .get(label)
                    .copied()
                    .map(|h| h as f64)
                    .unwrap_or(screen_max_h);
                ((logical_h.clamp(280.0, screen_max_h)) * scale).round() as u32
            }
        } else {
            let logical_height = (input.settings.icon_size as f64 + 62.0).max(106.0);
            (logical_height * scale).round() as u32
        };
        let phys_margin = if is_full_width {
            0
        } else {
            ((input.settings.bottom_margin as f64 - 12.0).max(0.0) * scale).round() as i32
        };

        let target_x = if is_left {
            monitor.x + phys_margin
        } else if is_right {
            (monitor.x + monitor.width - phys_width as i32 - phys_margin).max(monitor.x)
        } else if is_full_width {
            monitor.x
        } else {
            monitor.x + (monitor.width - phys_width as i32) / 2
        };

        let target_y = if is_vertical {
            if is_full_width {
                monitor.y
            } else {
                monitor.y + (monitor.height - phys_height as i32) / 2
            }
        } else if is_top {
            monitor.y + phys_margin
        } else {
            let anchor_bottom = self.anchor_bottom_px(monitor);
            (anchor_bottom - phys_height as i32 - phys_margin).max(monitor.y)
        };

        let next_geom = (target_x, target_y, phys_width, phys_height);
        if let Ok(hwnd) = window.hwnd() {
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
            if self.last_geometries.get(label) != Some(&next_geom)
                || actual_geom != Some(next_geom)
            {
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
                self.last_geometries.insert(label.to_string(), applied);
            }
        }
    }
}

fn create_panel_window(app: &AppHandle, monitor: &MonitorInfo) -> Option<WebviewWindow> {
    info!(x = monitor.x, y = monitor.y, "Pre-creating hidden dock-panel window");
    match WebviewWindowBuilder::new(
        app,
        "dock-panel",
        WebviewUrl::App("index.html?panel=1".into()),
    )
    .title("Dock Panel")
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
    .title("veliq. Agent Center")
    .decorations(false)
    .transparent(true)
    .always_on_top(always_on_top)
    .skip_taskbar(true)
    .resizable(false)
    .shadow(false)
    .focused(false)
    .visible(false)
    .position(monitor.x as f64, monitor.y as f64)
    .inner_size(408.0, 680.0)
    .build()
    {
        Ok(w) => Some(w),
        Err(err) => {
            warn!(error = %err, "Failed to create agent-center window");
            None
        }
    }
}

fn create_dock_window(
    app: &AppHandle,
    label: &str,
    monitor: &MonitorInfo,
    input: &DockSyncInput,
) -> Option<WebviewWindow> {
    let scale = monitor.scale_factor.max(1.0);
    let is_vertical =
        input.settings.position == "left" || input.settings.position == "right";
    let (init_logical_w, init_logical_h) = if is_vertical {
        let h = (monitor.height as f64 / scale).floor().max(640.0);
        (76.0, h)
    } else {
        let w = if input.settings.layout_style == "full-width" {
            (monitor.width as f64 / scale).floor().max(480.0)
        } else {
            effective_logical_width(input, monitor, label, scale) as f64
        };
        (w, (input.settings.icon_size as f64 + 62.0).max(106.0))
    };
    let init_x = if is_vertical && input.settings.position == "right" {
        monitor.x + monitor.width - (init_logical_w * scale).round() as i32
    } else {
        monitor.x + (monitor.width / 4).max(40)
    };
    let init_y = if is_vertical {
        monitor.y + 60
    } else {
        monitor.y + (monitor.height / 2)
    };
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
        .title("veliq.")
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(true)
        .shadow(false)
        .focused(false)
        .visible(false)
        .position(init_x as f64, init_y as f64)
        .inner_size(init_logical_w, init_logical_h)
        .build()
    {
        Ok(win) => {
            let _ = win.set_position(Position::Physical(PhysicalPosition::new(init_x, init_y)));
            Some(win)
        }
        Err(err) => {
            warn!(label, error = %err, "Failed to create dock window");
            None
        }
    }
}

fn expected_initial_logical_width(input: &DockSyncInput) -> u32 {
    let start_w = if input.settings.show_start_button { 56 } else { 0 };
    let apps_w = (input.settings.pinned_apps.len().max(5) as u32)
        * (input.settings.icon_size + 14);
    let widgets_w = (input.settings.enabled_widgets.len() as u32) * 112;
    start_w + apps_w + widgets_w + 240
}

fn effective_logical_width(
    input: &DockSyncInput,
    monitor: &MonitorInfo,
    label: &str,
    scale: f64,
) -> u32 {
    // Keep each monitor's reported width isolated so one display cannot overwrite another
    let dock_w = input
        .content_logical_widths
        .get(label)
        .copied()
        .unwrap_or_else(|| expected_initial_logical_width(input));
    let screen_max = ((monitor.width as f64 / scale).floor() as u32)
        .saturating_sub(16)
        .max(320);
    dock_w.clamp(240, screen_max)
}

fn reserved_height_px_for_dock(input: &DockSyncInput, label: &str, scale: f64) -> i32 {
    let is_full_width = input.settings.layout_style == "full-width";
    let is_vertical =
        input.settings.position == "left" || input.settings.position == "right";
    let bar_thickness = if is_vertical {
        input
            .content_logical_widths
            .get(label)
            .copied()
            .map(|w| (w.saturating_sub(16)) as f64)
            .unwrap_or_else(|| (input.settings.icon_size as f64 + 24.0).max(60.0))
    } else {
        input
            .content_logical_heights
            .get(label)
            .copied()
            .map(|h| h as f64)
            .unwrap_or_else(|| (input.settings.icon_size as f64 + 20.0).max(56.0))
    };
    let edge_offset = if is_full_width {
        0.0
    } else {
        input.settings.bottom_margin as f64
    };
    ((bar_thickness + edge_offset) * scale.max(1.0)).round() as i32
}

fn monitor_for_label(
    monitors: &[MonitorInfo],
    settings: &DockSettings,
    label: &str,
) -> MonitorInfo {
    if let Some(rest) = label.strip_prefix("dock-") {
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
            | WS_EX_APPWINDOW.0;
        let new_ex = (cur_ex & !strip_ex) | WS_EX_TOOLWINDOW.0 | WS_EX_TOPMOST.0;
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
    // Use Tauri's `set_position` and `set_size` with Physical coordinates so `tao` and `wry`
    // explicitly synchronize WebView2 `ICoreWebView2Controller::put_Bounds` and DPI across monitors.
    let _ = window.set_position(Position::Physical(PhysicalPosition::new(x, y)));
    let _ = window.set_size(Size::Physical(PhysicalSize::new(w, h)));

    let hwnd = HWND(hwnd_val as *mut _);
    if hwnd.0.is_null() {
        return;
    }
    let mut cr = RECT::default();
    let (cli_w, cli_h) = unsafe {
        if GetClientRect(hwnd, &mut cr).is_ok() && cr.right > cr.left && cr.bottom > cr.top {
            (cr.right - cr.left, cr.bottom - cr.top)
        } else {
            (w as i32, h as i32)
        }
    };
    let _ = window.with_webview(move |wv| {
        // SAFETY: `wv.controller()` is valid on the main thread; updating `Bounds` to actual `GetClientRect` keeps WebView2 DPI-accurate.
        unsafe {
            let ctrl = wv.controller();
            let mut bounds = std::mem::zeroed();
            if ctrl.Bounds(&mut bounds).is_ok() {
                bounds.left = 0;
                bounds.top = 0;
                bounds.right = cli_w;
                bounds.bottom = cli_h;
                if let Err(err) = ctrl.SetBounds(bounds) {
                    warn!(error = ?err, cli_w, cli_h, "WebView2 SetBounds failed");
                }
                let _ = ctrl.NotifyParentWindowPositionChanged();
            }
        }
    });
    // Ensure TOPMOST Z-order without stomping on `window.set_size`'s WebView2 WM_SIZE propagation.
    // SAFETY: `hwnd` belongs to our own `WebviewWindow`.
    unsafe {
        let _ = SetWindowPos(
            hwnd,
            HWND_TOPMOST,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
        );
    }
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
            agent_center_open: false,
            agent_center_source_label: String::new(),
            manually_hidden: false,
            content_logical_widths: HashMap::new(),
            content_logical_heights: HashMap::new(),
            exclude_pid: 0,
        };
        input.content_logical_widths.insert("dock".to_string(), 728);
        input.content_logical_widths.insert("dock-1".to_string(), 1012);

        let fhd_100 = monitor(1920, 1080, 1.0);
        let fhd_125 = monitor(1920, 1080, 1.25);
        let hd_150 = monitor(1280, 720, 1.5);

        // `dock` transient width must not overwrite `dock-1`
        assert_eq!(effective_logical_width(&input, &fhd_100, "dock", 1.0), 728);
        assert_eq!(effective_logical_width(&input, &fhd_125, "dock-1", 1.25), 1012);
        // 1280x720 @ 150% => floor(1280 / 1.5) = 853 logical px => clamped to 837
        assert_eq!(effective_logical_width(&input, &hd_150, "dock-1", 1.5), 837);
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
            agent_center_open: false,
            agent_center_source_label: String::new(),
            manually_hidden: false,
            content_logical_widths: HashMap::new(),
            content_logical_heights: HashMap::new(),
            exclude_pid: 0,
        };
        input.content_logical_heights.insert("dock".to_string(), 68);
        input.content_logical_heights.insert("dock-1".to_string(), 68);
        input.content_logical_heights.insert("dock-2".to_string(), 56);

        // 68 bar + 1 bottom_margin = 69 logical px (0px extra gap)
        assert_eq!(reserved_height_px_for_dock(&input, "dock", 1.0), 69);
        assert_eq!(reserved_height_px_for_dock(&input, "dock-1", 1.25), 86);
        // Scaled down dock (56px bar) on 1280x720 @ 150%: (56 + 1) * 1.5 = 86
        assert_eq!(reserved_height_px_for_dock(&input, "dock-2", 1.5), 86);
        // Flush bottom (bottom_margin = 0): 68 + 0 = 68
        input.settings.bottom_margin = 0;
        assert_eq!(reserved_height_px_for_dock(&input, "dock", 1.0), 68);
    }
}
