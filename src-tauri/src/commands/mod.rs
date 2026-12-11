use crate::agents::{
    hooks::{inspect_all_hooks, install_provider_hook, resolve_dockctl_command, uninstall_provider_hook},
    model::{AuditLogEntry, CompanionDeviceInfo, DeviceRole, MacroTileConfig},
    AgentCenterSnapshot, AgentStore, PendingApprovalHub, ProviderHookStatus,
};
use crate::companion::{
    emit_companion_changed,
    macros::{execute_safe_macro, MacroExecResult},
    pairing::{PairingSessionInfo, PendingPairRequest},
    CompanionHostStatus, CompanionManager,
};
use crate::dock::controller::{MainThreadDockRuntime, PanelState, SharedDockState};
use crate::events::{
    emit_agents_updated, emit_eyedropper_preview, emit_hooks_updated, emit_layout_orbit,
    emit_notes_updated, emit_panel_changed, emit_settings_updated, emit_snippets_updated,
    emit_vibe_toggled, emit_widgets_updated, emit_windows_updated, emit_work_layout,
    LayoutOrbitNotice, WorkLayoutNotice,
};
use crate::integrations::github::{fetch_github_activity, GITHUB_SECRET_KEY};
use crate::integrations::weather::fetch_weather;
use crate::security::{delete_secret, store_secret};
use crate::settings::layouts::{
    add_pins, checked_pins, create_layout, create_template_layout, delete_layout, duplicate_layout,
    layout_settings, load_layouts, overwrite_layout, remove_pin, rename_layout,
    set_layout_focus_window, update_layout_profile, LayoutProfilePatch, PinInput, WorkLayoutFile,
};
use crate::settings::{apply_windows_autostart, save_settings, DockSettings, PinnedApp};
use crate::widgets::audio_mixer::{
    get_audio_mixer_snapshot as read_audio_mixer_snapshot, set_app_session_mute,
    set_app_session_volume, set_mic_mute as set_mic_mute_impl, AudioMixerSnapshot,
};
use crate::widgets::clips::{
    copy_image_file_to_clipboard, list_recent_clips as list_recent_clips_impl, RecentClipsSnapshot,
};
use crate::widgets::connectivity::{
    connect_wifi as connect_wifi_impl, disconnect_wifi as disconnect_wifi_impl,
    forget_wifi_profile as forget_wifi_profile_impl,
    get_bluetooth_details as get_bluetooth_details_impl,
    get_wifi_details as get_wifi_details_impl,
    remove_bluetooth_device as remove_bluetooth_device_impl,
    set_bluetooth_device_connected as set_bluetooth_device_connected_impl,
    BluetoothDetailsSnapshot, WifiDetailsSnapshot,
};
use crate::widgets::system::{
    sample_system_process_details, SystemProcessDetails,
};
use crate::widgets::docker::{control_docker_container, scan_docker_containers};
use crate::widgets::eyedropper::{wait_and_pick_screen_color, PickedColor};
use crate::widgets::gaming::{
    capture_watched_window_snapshot, inspect_watched_window, ping_game_server as ping_game_impl,
    GamePingResult, WatchdogSnapshotResult, WatchdogStatus,
};
use crate::widgets::industrial::{probe_industrial_network as probe_industrial_net_impl, IndustrialNetworkSnapshot};
use crate::widgets::git::{git_wip_checkpoint, probe_git_workspace};
use crate::widgets::notes::{load_notes, save_notes, QuickNote};
use crate::widgets::ports::{kill_dev_process, scan_listening_dev_ports};
use crate::widgets::snippets::{load_snippets, save_snippets, PromptSnippet};

use crate::widgets::WidgetTelemetrySnapshot;
use crate::windows::activation::{self, ActivationResult};
use crate::windows::monitors::get_monitors as query_monitors;
use crate::windows::taskbar::{TaskbarIntegrationController, TaskbarStateInfo};
use crate::windows::tracking::WindowTracker;
use crate::windows::{DockSnapshot, MonitorInfo, WindowRegistry};
use std::cell::RefCell;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use tauri::{AppHandle, Manager, State};

thread_local! {
    static MAIN_RUNTIME: RefCell<MainThreadDockRuntime> = RefCell::new(MainThreadDockRuntime::new());
}

pub fn cleanup_main_runtime() {
    MAIN_RUNTIME.with(|cell| {
        if let Ok(mut rt) = cell.try_borrow_mut() {
            rt.taskbar.unregister();
        }
    });
}

pub struct AppState {
    pub registry: Arc<RwLock<WindowRegistry>>,
    pub dock_state: Mutex<SharedDockState>,
    pub settings: RwLock<DockSettings>,
    pub telemetry: RwLock<WidgetTelemetrySnapshot>,
    pub agent_store: Arc<AgentStore>,
    pub approval_hub: Arc<PendingApprovalHub>,
    pub automations: Arc<crate::automations::AutomationsManager>,
    pub app_data_dir: PathBuf,
    pub exclude_pid: u32,
    pub tracker: Mutex<Option<WindowTracker>>,
    pub sync_queued: AtomicBool,
    pub is_fullscreen_hidden: AtomicBool,
    pub any_fullscreen_active: AtomicBool,
    pub industrial_probe_busy: AtomicBool,
    pub composition_enabled: AtomicBool,
    pub appbar_registered: AtomicBool,
    pub vibe_hidden_hwnds: Mutex<Vec<isize>>,
    pub pitch_hidden_hwnds: Mutex<Vec<isize>>,
    pub pitch_allowed_hwnds: Mutex<Vec<isize>>,
    pub watched_game_hwnd: Mutex<Option<(isize, String)>>,
    pub last_watchdog_capture: Mutex<Option<std::time::Instant>>,
    pub watchdog_frame_state: Mutex<Option<(u64, u32)>>,
    pub previous_kit_before_game: Mutex<Option<String>>,
    pub ping_probe_busy: AtomicBool,
}

impl AppState {
    pub fn build_snapshot(&self) -> DockSnapshot {
        let settings = self.settings.read().unwrap_or_else(|poisoned| poisoned.into_inner());
        let mut registry = self.registry.write().unwrap_or_else(|poisoned| poisoned.into_inner());

        let apps = registry.build_app_groups(&settings.pinned_apps);
        DockSnapshot {
            apps,
            active_hwnd: registry.active_hwnd,
            composition_enabled: self.composition_enabled.load(Ordering::Relaxed),
            is_fullscreen_hidden: self.is_fullscreen_hidden.load(Ordering::Relaxed),
        }
    }

    /// Schedules dock layout & taskbar sync on the Tauri Main UI Thread (coalesced).
    /// Zero Mutex locks are held during Win32/WebView2 calls, eliminating any possibility of deadlocks.
    pub fn sync_dock_window(self: &Arc<Self>, app: &AppHandle) {
        if self
            .sync_queued
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return;
        }

        let state_arc = Arc::clone(self);
        let state_err = Arc::clone(self);
        let app_handle = app.clone();
        if app.run_on_main_thread(move || {
            state_arc.sync_queued.store(false, Ordering::SeqCst);

            // Copy plain input data and drop all Mutex/RwLock guards immediately
            let settings = state_arc
                .settings
                .read()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .clone();
            let icon_slots = state_arc
                .registry
                .read()
                .map(|reg| {
                    let mut keys = std::collections::HashSet::new();
                    for win in &reg.windows {
                        keys.insert(win.app_key.clone());
                    }
                    for pinned in &settings.pinned_apps {
                        keys.insert(pinned.app_key.to_lowercase());
                    }
                    keys.len() as u32
                })
                .unwrap_or(1)
                .max(1);
            let input = {
                let ds = state_arc
                    .dock_state
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner());
                ds.snapshot_input(settings.clone(), state_arc.exclude_pid, icon_slots)
            };

            let comp = MainThreadDockRuntime::composition_supported(&settings);
            state_arc
                .composition_enabled
                .store(comp, Ordering::Relaxed);

            let orbit_origin = MAIN_RUNTIME.with(|cell| {
                if let Ok(mut rt) = cell.try_borrow_mut() {
                    rt.sync_all(&app_handle, &input);
                    state_arc
                        .is_fullscreen_hidden
                        .store(rt.is_fullscreen_hidden, Ordering::Relaxed);
                    state_arc
                        .appbar_registered
                        .store(rt.taskbar.state_info().appbar_registered, Ordering::Relaxed);
                    rt.last_layout_orbit_origin
                } else {
                    None
                }
            });
            if let Some((origin_x, origin_y)) = orbit_origin {
                if let Ok(mut ds) = state_arc.dock_state.lock() {
                    ds.layout_orbit_origin_x = origin_x;
                    ds.layout_orbit_origin_y = origin_y;
                    if ds.layout_orbit_open && ds.layout_orbit_opened_at.is_none() {
                        ds.layout_orbit_opened_at = Some(std::time::Instant::now());
                    }
                }
            }
        }).is_err() {
            state_err.sync_queued.store(false, Ordering::SeqCst);
        }
    }

    pub(crate) fn persist_and_broadcast_settings(
        self: &Arc<Self>,
        app: &AppHandle,
        sanitized: DockSettings,
        pinned_changed: bool,
    ) -> Result<DockSettings, String> {
        let (prev_tiling, prev_gap, prev_border, prev_sharp, prev_theme) = {
            let guard = self.settings.read().unwrap_or_else(|poisoned| poisoned.into_inner());
            (
                guard.auto_tiling,
                guard.tiling_gap_px,
                guard.active_window_border,
                guard.sharp_window_corners,
                guard.active_community_theme.clone(),
            )
        };
        save_settings(&self.app_data_dir, &sanitized)?;
        {
            let mut guard = self.settings.write().unwrap_or_else(|poisoned| poisoned.into_inner());
            *guard = sanitized.clone();
        }
        crate::sync_tiling_hotkeys_registered(sanitized.global_tiling_hotkeys);
        crate::windows::tiler::configure(
            sanitized.auto_tiling,
            sanitized.tiling_gap_px,
            sanitized.active_window_border,
            sanitized.sharp_window_corners,
        );
        if sanitized.active_community_theme != prev_theme {
            if let Some(ref tid) = sanitized.active_community_theme {
                crate::integrations::theme_sync::apply_border_palette_for_preset(
                    tid,
                    &self.app_data_dir,
                );
            }
        }
        let chrome_or_tiling_changed = sanitized.auto_tiling != prev_tiling
            || sanitized.tiling_gap_px != prev_gap
            || sanitized.active_window_border != prev_border
            || sanitized.sharp_window_corners != prev_sharp;
        if chrome_or_tiling_changed {
            let (wins, target) = {
                let reg = self.registry.read().unwrap_or_else(|p| p.into_inner());
                (reg.windows.clone(), reg.last_user_hwnd)
            };
            let force_tile = sanitized.auto_tiling
                && (sanitized.auto_tiling != prev_tiling || sanitized.tiling_gap_px != prev_gap);
            let ws_snap = crate::windows::tiler::reconcile_windows(&wins, target, force_tile);
            use tauri::Emitter;
            let _ = app.emit("veliq://workspaces-updated", &ws_snap);
        }
        self.sync_dock_window(app);
        emit_settings_updated(app, &sanitized);
        if pinned_changed {
            let snapshot = self.build_snapshot();
            emit_windows_updated(app, &snapshot);
        }
        Ok(sanitized)
    }
}

#[tauri::command]
pub async fn get_dock_snapshot(state: State<'_, Arc<AppState>>) -> Result<DockSnapshot, String> {
    let state_arc = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || state_arc.build_snapshot())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn activate_window(
    hwnd: isize,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<ActivationResult, String> {
    let state_arc = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let res = activation::activate_window(hwnd);
        if let Ok(guard) = state_arc.tracker.lock() {
            if let Some(tracker) = guard.as_ref() {
                tracker.trigger_refresh();
            }
        }
        let snapshot = state_arc.build_snapshot();
        emit_windows_updated(&app, &snapshot);
        res
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn minimize_window(
    hwnd: isize,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<bool, String> {
    let state_arc = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let ok = activation::minimize_window(hwnd);
        tracing::info!(hwnd, ok, "Minimized window from dock");
        if let Ok(guard) = state_arc.tracker.lock() {
            if let Some(tracker) = guard.as_ref() {
                tracker.trigger_refresh();
            }
        }
        let snapshot = state_arc.build_snapshot();
        emit_windows_updated(&app, &snapshot);
        ok
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn close_window(
    hwnd: isize,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<bool, String> {
    let state_arc = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let ok = activation::close_window(hwnd);
        if let Ok(guard) = state_arc.tracker.lock() {
            if let Some(tracker) = guard.as_ref() {
                tracker.trigger_refresh();
            }
        }
        let snapshot = state_arc.build_snapshot();
        emit_windows_updated(&app, &snapshot);
        ok
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn snap_window(
    hwnd: isize,
    side: String,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<bool, String> {
    if !matches!(side.as_str(), "left" | "right" | "maximize") {
        return Err("Unsupported snap side".into());
    }
    let state_arc = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let known = state_arc
            .registry
            .read()
            .map(|r| r.windows.iter().any(|w| w.hwnd == hwnd))
            .unwrap_or(false);
        if !known {
            return false;
        }
        let ok = activation::snap_window(hwnd, &side);
        if let Ok(guard) = state_arc.tracker.lock() {
            if let Some(tracker) = guard.as_ref() {
                tracker.trigger_refresh();
            }
        }
        let snapshot = state_arc.build_snapshot();
        emit_windows_updated(&app, &snapshot);
        ok
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn capture_window_preview(
    hwnd: isize,
    state: State<'_, Arc<AppState>>,
) -> Result<Option<String>, String> {
    let state_arc = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let known = state_arc
            .registry
            .read()
            .map(|r| r.windows.iter().any(|w| w.hwnd == hwnd))
            .unwrap_or(false);
        if !known {
            return None;
        }
        use base64::Engine as _;
        crate::windows::preview::capture_window_png(hwnd).map(|bytes| {
            format!(
                "data:image/jpeg;base64,{}",
                base64::engine::general_purpose::STANDARD.encode(bytes)
            )
        })
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn launch_app(
    exe_path: String,
    state: State<'_, Arc<AppState>>,
) -> Result<(), String> {
    let trimmed = exe_path.trim();
    if trimmed.starts_with(r"\\") || trimmed.starts_with("//") {
        return Err("UNC executable paths are not allowed.".into());
    }
    let allowed = {
        let settings = state.settings.read().map_err(|e| e.to_string())?;
        let registry = state.registry.read().map_err(|e| e.to_string())?;
        let target = std::path::Path::new(trimmed);
        let canon = target
            .canonicalize()
            .map_err(|_| "Executable path is not a file.".to_string())?;
        if !canon.is_file() || canon.display().to_string().starts_with(r"\\?\UNC\") {
            return Err("Executable path is not a local file.".into());
        }
        let ext = canon
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .eq_ignore_ascii_case("exe");
        if !ext {
            return Err("Only .exe files can be launched from the dock.".into());
        }
        let canon_txt = canon.to_string_lossy().to_lowercase();
        let known = registry
            .windows
            .iter()
            .any(|w| w.exe_path.eq_ignore_ascii_case(canon.to_string_lossy().as_ref()))
            || settings.pinned_apps.iter().any(|p| {
                std::path::Path::new(&p.exe_path)
                    .canonicalize()
                    .map(|c| c.to_string_lossy().to_lowercase() == canon_txt)
                    .unwrap_or(false)
            });
        if !known {
            return Err("That program is not on the dock.".into());
        }
        canon
    };
    let path = allowed.to_string_lossy().to_string();
    tauri::async_runtime::spawn_blocking(move || activation::launch_app(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn open_start_menu() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(activation::open_start_menu)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn open_shell_view(target: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || activation::open_shell_view(&target))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn pin_app(
    app_item: PinnedApp,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<DockSettings, String> {
    let state_arc = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let trimmed_exe = app_item.exe_path.trim();
        if trimmed_exe.starts_with(r"\\") || trimmed_exe.starts_with("//") {
            return Err("UNC executable paths cannot be pinned.".to_string());
        }
        let canon = std::path::Path::new(trimmed_exe)
            .canonicalize()
            .map_err(|_| "Pinned executable does not exist.".to_string())?;
        let canon_str = canon.display().to_string();
        if !canon.is_file()
            || canon_str.starts_with(r"\\?\UNC\")
            || !canon
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("exe"))
        {
            return Err("Only local .exe programs can be pinned.".to_string());
        }
        let clean_exe = canon_str.trim_start_matches(r"\\?\").to_string();
        let observed = {
            let registry = state_arc.registry.read().map_err(|e| e.to_string())?;
            registry.windows.iter().any(|w| {
                std::path::Path::new(&w.exe_path)
                    .canonicalize()
                    .map(|c| c == canon)
                    .unwrap_or(false)
            })
        };
        let mut next = state_arc
            .settings
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone();
        let already_pinned = next.pinned_apps.iter().any(|p| {
            std::path::Path::new(&p.exe_path)
                .canonicalize()
                .map(|c| c == canon)
                .unwrap_or(false)
        });
        if !observed && !already_pinned {
            return Err("Only running or existing dock programs can be pinned.".to_string());
        }
        let norm = app_item.app_key.to_lowercase();
        if !next.pinned_apps.iter().any(|p| p.app_key.to_lowercase() == norm) {
            next.pinned_apps.push(PinnedApp {
                app_key: norm,
                app_name: app_item.app_name,
                exe_path: clean_exe,
            });
        }
        state_arc.persist_and_broadcast_settings(&app, next.sanitized(), true)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn unpin_app(
    app_key: String,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<DockSettings, String> {
    let state_arc = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let mut next = state_arc
            .settings
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone();
        let norm = app_key.to_lowercase();
        next.pinned_apps.retain(|p| p.app_key.to_lowercase() != norm);
        state_arc.persist_and_broadcast_settings(&app, next.sanitized(), true)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn reorder_pinned_apps(
    ordered_keys: Vec<String>,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<DockSettings, String> {
    let state_arc = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let mut next = state_arc
            .settings
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone();
        let mut reordered = Vec::with_capacity(next.pinned_apps.len());
        for key in ordered_keys {
            let norm = key.to_lowercase();
            if let Some(pos) = next
                .pinned_apps
                .iter()
                .position(|p| p.app_key.to_lowercase() == norm)
            {
                reordered.push(next.pinned_apps.remove(pos));
            }
        }
        reordered.extend(next.pinned_apps);
        next.pinned_apps = reordered;
        state_arc.persist_and_broadcast_settings(&app, next.sanitized(), true)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_monitors() -> Result<Vec<MonitorInfo>, String> {
    tauri::async_runtime::spawn_blocking(query_monitors)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_settings(state: State<'_, Arc<AppState>>) -> DockSettings {
    state
        .settings
        .read()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone()
}

#[tauri::command]
pub async fn update_settings(
    new_settings: DockSettings,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    companion: State<'_, Arc<CompanionManager>>,
) -> Result<DockSettings, String> {
    let state_arc = Arc::clone(state.inner());
    let comp_arc = Arc::clone(companion.inner());
    let app_for_comp = app.clone();
    let saved = tauri::async_runtime::spawn_blocking(move || {
        let (prev_autostart, prev_pinned, prev_pos, prev_layout) = {
            let s = state_arc.settings.read().unwrap_or_else(|poisoned| poisoned.into_inner());
            (
                s.start_with_windows,
                s.pinned_apps.clone(),
                s.position.clone(),
                s.layout_style.clone(),
            )
        };
        let mut sanitized = new_settings.sanitized();

        // Prevent arbitrary executable injection via update_settings: only allow
        // keeping/reordering previously pinned apps or observed running windows.
        let observed_canons: Vec<std::path::PathBuf> = {
            let registry = state_arc.registry.read().map_err(|e| e.to_string())?;
            registry
                .windows
                .iter()
                .filter_map(|w| std::path::Path::new(&w.exe_path).canonicalize().ok())
                .collect()
        };
        let prev_canons: Vec<std::path::PathBuf> = prev_pinned
            .iter()
            .filter_map(|p| std::path::Path::new(&p.exe_path).canonicalize().ok())
            .collect();
        sanitized.pinned_apps.retain(|p| {
            let trimmed = p.exe_path.trim();
            if trimmed.starts_with(r"\\") || trimmed.starts_with("//") {
                return false;
            }
            let Ok(canon) = std::path::Path::new(trimmed).canonicalize() else {
                return false;
            };
            prev_canons.contains(&canon) || observed_canons.contains(&canon)
        });

        // Validate tracked_log_file against app_data_dir or authorized workspaces.
        if !sanitized.tracked_log_file.trim().is_empty() {
            let allowed_roots: Vec<std::path::PathBuf> = state_arc
                .agent_store
                .snapshot()
                .map(|s| s.projects)
                .unwrap_or_default()
                .into_iter()
                .map(|p| std::path::PathBuf::from(p.workspace_path))
                .chain(std::iter::once(state_arc.app_data_dir.clone()))
                .collect();
            if !is_safe_log_path(&sanitized.tracked_log_file, &allowed_roots) {
                sanitized.tracked_log_file.clear();
            }
        }

        if sanitized.position != prev_pos || sanitized.layout_style != prev_layout {
            if let Ok(mut ds) = state_arc.dock_state.lock() {
                ds.content_logical_widths.clear();
                ds.content_logical_heights.clear();
            }
        }

        if sanitized.start_with_windows != prev_autostart {
            apply_windows_autostart(sanitized.start_with_windows)?;
        }

        let pinned_changed = sanitized.pinned_apps != prev_pinned;
        state_arc.persist_and_broadcast_settings(&app, sanitized, pinned_changed)
    })
    .await
    .map_err(|e| e.to_string())??;
    comp_arc.sync_with_settings(&app_for_comp, state.inner(), &saved);
    crate::windows::shell_hooks::set_shell_intercept_flags(
        saved.intercept_win_key,
        saved.intercept_win_e,
    );
    Ok(saved)
}

#[tauri::command]
pub fn get_panel_state(state: State<'_, Arc<AppState>>) -> PanelState {
    state
        .dock_state
        .lock()
        .map(|ds| ds.panel_state.clone())
        .unwrap_or_default()
}

#[tauri::command]
pub fn open_panel(
    kind: String,
    popover_id: Option<String>,
    context_app_key: Option<String>,
    anchor_x: Option<i32>,
    anchor_y: Option<i32>,
    window: tauri::WebviewWindow,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) {
    tracing::info!(kind = %kind, popover = ?popover_id, source = %window.label(), "open_panel invoked");
    let next_panel = {
        let mut ds = state
            .dock_state
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if (kind == "app-preview" || kind == "app-tooltip")
            && ds.panel_state.kind != "none"
            && ds.panel_state.kind != "app-preview"
            && ds.panel_state.kind != "app-tooltip"
        {
            return;
        }
        // Prevent a stale app-tooltip from clobbering an already-open app-preview for the same app
        if kind == "app-tooltip"
            && ds.panel_state.kind == "app-preview"
            && ds.panel_state.context_app_key == context_app_key
        {
            return;
        }
        if kind == "none"
            && ds.panel_shown_at.is_none()
            && ds
                .panel_opened_at
                .map(|t| t.elapsed() < std::time::Duration::from_millis(1500))
                .unwrap_or(false)
        {
            tracing::info!("Ignoring panel close while the window is still opening");
            return;
        }
        let source = if window.label() == "dock-panel" {
            ds.panel_state.source_label.clone()
        } else {
            window.label().to_string()
        };
        let is_toggle_bounce = kind != "none"
            && ds
                .panel_closed_at
                .as_ref()
                .map(|(t, prev_kind, prev_pop)| {
                    t.elapsed() < std::time::Duration::from_millis(180)
                        && prev_kind == &kind
                        && prev_pop == &popover_id
                })
                .unwrap_or(false);

        let next = if is_toggle_bounce {
            ds.panel_closed_at = None;
            PanelState {
                kind: "none".to_string(),
                popover_id: None,
                context_app_key: None,
                source_label: source,
            }
        } else {
            PanelState {
                kind,
                popover_id,
                context_app_key,
                source_label: source,
            }
        };
        ds.panel_shown_at = None;
        ds.panel_opened_at = if next.kind == "none" {
            ds.panel_anchor_x = None;
            ds.panel_anchor_y = None;
            None
        } else {
            ds.panel_closed_at = None;
            let is_hover = next.kind == "app-preview"
                || next.kind == "app-tooltip"
                || (next.kind == "popover"
                    && matches!(
                        next.popover_id.as_deref(),
                        Some("sys_hover_cpu" | "sys_hover_ram")
                    ));
            if next.kind == "dock-menu" || next.kind == "context" || is_hover {
                if let (Some(ax), Some(ay)) = (anchor_x, anchor_y) {
                    let scale = window.scale_factor().unwrap_or(1.0).max(1.0);
                    ds.panel_anchor_x = Some((ax as f64 * scale).round() as i32);
                    ds.panel_anchor_y = Some((ay as f64 * scale).round() as i32);
                } else {
                    let mut pt = windows::Win32::Foundation::POINT::default();
                    let ok = unsafe {
                        windows::Win32::UI::WindowsAndMessaging::GetCursorPos(&mut pt).is_ok()
                    };
                    if ok {
                        ds.panel_anchor_x = Some(pt.x);
                        ds.panel_anchor_y = Some(pt.y);
                    }
                }
            } else {
                ds.panel_anchor_x = None;
                ds.panel_anchor_y = None;
            }
            Some(std::time::Instant::now())
        };
        ds.panel_state = next.clone();
        next
    };

    emit_panel_changed(&app, &next_panel);
    state.sync_dock_window(&app);
}

#[tauri::command]
pub fn set_dock_content_width(
    width: u32,
    bar_height: Option<u32>,
    inner_width: Option<u32>,
    inner_height: Option<u32>,
    dpr: Option<f64>,
    window: tauri::WebviewWindow,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) {
    let label = window.label().to_string();
    if label == "dock-panel" || label == "agent-center" || label == "layout-orbit" {
        return;
    }
    let changed = {
        let mut ds = state
            .dock_state
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let w_changed = ds.content_logical_widths.get(&label).copied() != Some(width);
        if w_changed {
            ds.content_logical_widths.insert(label.clone(), width);
        }
        let h_changed = if let Some(h) = bar_height {
            if ds.content_logical_heights.get(&label).copied() != Some(h) {
                ds.content_logical_heights.insert(label.clone(), h);
                true
            } else {
                false
            }
        } else {
            false
        };
        w_changed || h_changed
    };
    if changed {
        tracing::info!(
            label,
            width,
            ?bar_height,
            ?inner_width,
            ?inner_height,
            ?dpr,
            "DockShell reported content geometry"
        );
        state.sync_dock_window(&app);
    }
}

#[tauri::command]
pub fn get_widget_telemetry(state: State<'_, Arc<AppState>>) -> WidgetTelemetrySnapshot {
    state
        .telemetry
        .read()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone()
}

#[tauri::command]
pub async fn media_control(action: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::widgets::media::control_media_session(&action)
            .or_else(|_| crate::widgets::system::send_media_key(&action))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn media_seek(position_secs: f64) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::widgets::media::seek_media_session(position_secs)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_quick_controls_state(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<crate::widgets::system::QuickControlsState, String> {
    let state_arc = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let qc = crate::widgets::system::snapshot_quick_controls();
        let snap = {
            let mut guard = state_arc
                .telemetry
                .write()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            guard.system.volume_percent = qc.volume_percent;
            guard.system.is_muted = qc.is_muted;
            guard.system.brightness_percent = qc.brightness_percent;
            guard.system.brightness_supported = qc.brightness_supported;
            guard.system.wifi_connected = qc.wifi_connected;
            guard.system.wifi_ssid = qc.wifi_ssid.clone();
            guard.system.bluetooth_enabled = qc.bluetooth_enabled;
            guard.system.is_laptop = qc.is_laptop;
            guard.system.battery_percent = qc.battery_percent;
            guard.system.is_charging = qc.is_charging;
            guard.clone()
        };
        emit_widgets_updated(&app, &snap);
        qc
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_system_volume(
    level: u8,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<u8, String> {
    let state_arc = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let next = crate::widgets::system::set_master_volume(level)?;
        let snap = {
            let mut guard = state_arc
                .telemetry
                .write()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            guard.system.volume_percent = next;
            guard.system.is_muted = next == 0;
            guard.clone()
        };
        emit_widgets_updated(&app, &snap);
        crate::dock::controller::show_sway_osd(&app, "VOL", format!("{next}%"), Some(next as u32));
        Ok::<u8, String>(next)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_system_muted(
    muted: bool,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<bool, String> {
    let state_arc = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let next = crate::widgets::system::set_master_muted(muted)?;
        let snap = {
            let mut guard = state_arc
                .telemetry
                .write()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            guard.system.is_muted = next;
            guard.clone()
        };
        emit_widgets_updated(&app, &snap);
        crate::dock::controller::show_sway_osd(
            &app,
            if next { "MUTED" } else { "AUDIO" },
            if next { "Sound off" } else { "Sound on" },
            if next { Some(0) } else { Some(snap.system.volume_percent as u32) },
        );
        Ok::<bool, String>(next)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_display_brightness(
    level: u8,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<u8, String> {
    let state_arc = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let next = crate::widgets::system::set_display_brightness(level)?;
        let snap = {
            let mut guard = state_arc
                .telemetry
                .write()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            guard.system.brightness_percent = next;
            guard.clone()
        };
        emit_widgets_updated(&app, &snap);
        crate::dock::controller::show_sway_osd(
            &app,
            "BRIGHT",
            format!("{next}%"),
            Some(next as u32),
        );
        Ok::<u8, String>(next)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn toggle_system_radio(
    kind: String,
    enabled: bool,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<bool, String> {
    let state_arc = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let next = crate::widgets::system::toggle_system_radio(&kind, enabled)?;
        let snap = {
            let mut guard = state_arc
                .telemetry
                .write()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            if kind == "wifi" {
                guard.system.wifi_connected = next;
                if !next {
                    guard.system.wifi_ssid = None;
                }
            } else if kind == "bluetooth" {
                guard.system.bluetooth_enabled = next;
            }
            guard.clone()
        };
        emit_widgets_updated(&app, &snap);
        Ok::<bool, String>(next)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_notes(state: State<'_, Arc<AppState>>) -> Result<Vec<QuickNote>, String> {
    let dir = state.app_data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || load_notes(&dir))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn save_notes_list(
    notes: Vec<QuickNote>,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<QuickNote>, String> {
    let dir = state.app_data_dir.clone();
    let saved = tauri::async_runtime::spawn_blocking(move || {
        save_notes(&dir, &notes)?;
        Ok::<Vec<QuickNote>, String>(notes)
    })
    .await
    .map_err(|e| e.to_string())??;
    emit_notes_updated(&app, &saved);
    Ok(saved)
}

#[tauri::command]
pub async fn refresh_windows(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<DockSnapshot, String> {
    let state_arc = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        WindowTracker::refresh_registry(&state_arc.registry, state_arc.exclude_pid);
        state_arc.sync_dock_window(&app);
        let snapshot = state_arc.build_snapshot();
        emit_windows_updated(&app, &snapshot);
        snapshot
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_taskbar_state(state: State<'_, Arc<AppState>>) -> Result<TaskbarStateInfo, String> {
    let registered = state.appbar_registered.load(Ordering::Relaxed);
    tauri::async_runtime::spawn_blocking(move || TaskbarStateInfo {
        windows_taskbar_auto_hide: TaskbarIntegrationController::is_windows_taskbar_auto_hide(),
        appbar_registered: registered,
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn open_windows_taskbar_settings() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(TaskbarIntegrationController::open_windows_taskbar_settings)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn open_windows_quick_panel(target: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        TaskbarIntegrationController::open_windows_quick_panel(&target)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_wallpaper_accent() -> Result<crate::windows::wallpaper::WallpaperAccentInfo, String> {
    tauri::async_runtime::spawn_blocking(crate::windows::wallpaper::extract_wallpaper_accent)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn refresh_integrations(app: AppHandle, state: State<'_, Arc<AppState>>) {
    let (city, gh_user) = {
        let s = state.settings.read().unwrap_or_else(|poisoned| poisoned.into_inner());
        (s.weather_city.clone(), s.github_username.clone())
    };

    let state_arc = Arc::clone(state.inner());
    std::thread::spawn(move || {
        let weather = fetch_weather(&city);
        let github = fetch_github_activity(&gh_user);
        let snap = {
            let mut guard = state_arc.telemetry.write().unwrap_or_else(|poisoned| poisoned.into_inner());
            guard.weather = weather;
            guard.github = github;
            guard.clone()
        };
        emit_widgets_updated(&app, &snap);
    });
}

#[tauri::command]
pub async fn set_github_token(
    token: String,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<(), String> {
    let state_arc = Arc::clone(state.inner());
    let (city, gh_user) = tauri::async_runtime::spawn_blocking(move || -> Result<(String, String), String> {
        if token.trim().is_empty() {
            delete_secret(GITHUB_SECRET_KEY)?;
        } else {
            store_secret(GITHUB_SECRET_KEY, token.trim())?;
        }
        let s = state_arc.settings.read().unwrap_or_else(|poisoned| poisoned.into_inner());
        Ok((s.weather_city.clone(), s.github_username.clone()))
    })
    .await
    .map_err(|e| e.to_string())??;

    let state_for_bg = Arc::clone(state.inner());
    std::thread::spawn(move || {
        let weather = fetch_weather(&city);
        let github = fetch_github_activity(&gh_user);
        let snap = {
            let mut guard = state_for_bg.telemetry.write().unwrap_or_else(|poisoned| poisoned.into_inner());
            guard.weather = weather;
            guard.github = github;
            guard.clone()
        };
        emit_widgets_updated(&app, &snap);
    });
    Ok(())
}

#[tauri::command]
pub async fn get_agent_center_snapshot(
    state: State<'_, Arc<AppState>>,
) -> Result<AgentCenterSnapshot, String> {
    let store = Arc::clone(&state.agent_store);
    tauri::async_runtime::spawn_blocking(move || store.snapshot())
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_agent_hooks_status() -> Result<Vec<ProviderHookStatus>, String> {
    tauri::async_runtime::spawn_blocking(inspect_all_hooks)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn install_agent_hook(
    provider: String,
    app: AppHandle,
) -> Result<Vec<ProviderHookStatus>, String> {
    let hooks = tauri::async_runtime::spawn_blocking(move || install_provider_hook(&provider))
        .await
        .map_err(|e| e.to_string())??;
    emit_hooks_updated(&app, &hooks);
    Ok(hooks)
}

#[tauri::command]
pub async fn uninstall_agent_hook(
    provider: String,
    app: AppHandle,
) -> Result<Vec<ProviderHookStatus>, String> {
    let hooks = tauri::async_runtime::spawn_blocking(move || uninstall_provider_hook(&provider))
        .await
        .map_err(|e| e.to_string())??;
    emit_hooks_updated(&app, &hooks);
    Ok(hooks)
}

#[tauri::command]
pub async fn add_agent_task(
    workspace_path: String,
    title: String,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<AgentCenterSnapshot, String> {
    let store = Arc::clone(&state.agent_store);
    let snap = tauri::async_runtime::spawn_blocking(move || {
        store.add_task(&workspace_path, &title, None)
    })
    .await
    .map_err(|e| e.to_string())??;
    emit_agents_updated(&app, &snap);
    Ok(snap)
}

#[tauri::command]
pub async fn toggle_agent_task(
    task_id: String,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<AgentCenterSnapshot, String> {
    let store = Arc::clone(&state.agent_store);
    let snap = tauri::async_runtime::spawn_blocking(move || store.toggle_task(&task_id))
        .await
        .map_err(|e| e.to_string())??;
    emit_agents_updated(&app, &snap);
    Ok(snap)
}

#[tauri::command]
pub async fn delete_agent_task(
    task_id: String,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<AgentCenterSnapshot, String> {
    let store = Arc::clone(&state.agent_store);
    let snap = tauri::async_runtime::spawn_blocking(move || store.delete_task(&task_id))
        .await
        .map_err(|e| e.to_string())??;
    emit_agents_updated(&app, &snap);
    Ok(snap)
}

#[tauri::command]
pub async fn dismiss_agent_session(
    session_id: String,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<AgentCenterSnapshot, String> {
    let store = Arc::clone(&state.agent_store);
    let snap = tauri::async_runtime::spawn_blocking(move || store.dismiss_session(&session_id))
        .await
        .map_err(|e| e.to_string())??;
    emit_agents_updated(&app, &snap);
    Ok(snap)
}

#[tauri::command]
pub fn reveal_workspace(
    path: String,
    state: State<'_, Arc<AppState>>,
) -> Result<(), String> {
    let path = path.trim();
    if path.is_empty() {
        return Err("Workspace path is empty.".into());
    }
    let canon = std::path::Path::new(path)
        .canonicalize()
        .map_err(|_| "Workspace path does not exist.".to_string())?;
    if !canon.is_dir() {
        return Err("Workspace path is not a folder.".into());
    }
    let settings = state.settings.read().map_err(|e| e.to_string())?;
    let snap = state.agent_store.snapshot().map_err(|e| e.to_string())?;
    let canon_txt = canon.to_string_lossy().to_lowercase();
    let known = settings
        .tracked_git_repo
        .trim()
        .eq_ignore_ascii_case(canon.to_string_lossy().as_ref())
        || snap.projects.iter().any(|p| {
            std::path::Path::new(&p.workspace_path)
                .canonicalize()
                .map(|c| c.to_string_lossy().to_lowercase() == canon_txt)
                .unwrap_or(false)
        })
        || snap.sessions.iter().any(|s| {
            s.workspace_path.as_deref().is_some_and(|p| {
                std::path::Path::new(p)
                    .canonicalize()
                    .map(|c| c.to_string_lossy().to_lowercase() == canon_txt)
                    .unwrap_or(false)
            })
        });
    if !known {
        return Err("That folder is not a known workspace.".into());
    }
    std::process::Command::new("explorer")
        .arg(&canon)
        .spawn()
        .map_err(|e| format!("Failed to open folder: {e}"))?;
    Ok(())
}

#[tauri::command]
pub async fn focus_agent_workspace(
    workspace_path: Option<String>,
    provider: String,
    state: State<'_, Arc<AppState>>,
) -> Result<ActivationResult, String> {
    let state_arc = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let project_hint = workspace_path
            .as_deref()
            .and_then(|p| std::path::Path::new(p).file_name())
            .map(|n| n.to_string_lossy().to_lowercase());
        let prov = provider.to_lowercase();

        let target_hwnd = {
            let reg = state_arc.registry.read().unwrap_or_else(|poisoned| poisoned.into_inner());
            // Prefer matching window whose title contains the workspace folder name
            reg.windows
                .iter()
                .find(|w| {
                    project_hint
                        .as_ref()
                        .map(|hint| w.title.to_lowercase().contains(hint))
                        .unwrap_or(false)
                })
                // Otherwise fall back to matching IDE / terminal app key for the provider
                .or_else(|| {
                    reg.windows.iter().find(|w| {
                        let ak = w.app_key.to_lowercase();
                        let tl = w.title.to_lowercase();
                        match prov.as_str() {
                            "cursor" => ak.contains("cursor") || tl.contains("cursor"),
                            "antigravity" => {
                                ak.contains("antigravity") || tl.contains("antigravity")
                            }
                            "grok" => {
                                ak.contains("grok")
                                    || tl.contains("grok")
                                    || ak.contains("windowsterminal")
                                    || ak.contains("powershell")
                            }
                            "claude-code" | "codex" | "gemini-cli" => {
                                ak.contains("windowsterminal")
                                    || ak.contains("powershell")
                                    || ak.contains("code")
                            }
                            _ => false,
                        }
                    })
                })
                .map(|w| w.hwnd)
        };

        if let Some(hwnd) = target_hwnd {
            Ok(activation::activate_window(hwnd))
        } else {
            Ok(ActivationResult {
                success: false,
                restored: false,
                foreground_granted: false,
                message: "Matching IDE or terminal window not found".to_string(),
            })
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn record_focus_session(
    project_id: Option<String>,
    preset_minutes: u32,
    duration_secs: i64,
    completed: bool,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<(), String> {
    let store = Arc::clone(&state.agent_store);
    let snap = tauri::async_runtime::spawn_blocking(move || {
        store.record_user_focus_span(
            project_id.as_deref(),
            preset_minutes,
            duration_secs,
            completed,
        )?;
        store.snapshot()
    })
    .await
    .map_err(|e| e.to_string())??;
    emit_agents_updated(&app, &snap);
    Ok(())
}

#[tauri::command]
pub fn toggle_agent_center(
    open: Option<bool>,
    window: tauri::WebviewWindow,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> bool {
    let next = {
        let mut ds = state
            .dock_state
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let target = open.unwrap_or(!ds.agent_center_open);
        ds.agent_center_open = target;
        if !target {
            ds.agent_center_detached = false;
        }
        ds.agent_center_opened_at = if target {
            Some(std::time::Instant::now())
        } else {
            None
        };
        if window.label() != "agent-center" && window.label() != "dock-panel" {
            ds.agent_center_source_label = window.label().to_string();
        }
        // Close dock-panel popover if opening Edge Panel to prevent overlapping popups
        if target && ds.panel_state.kind != "none" {
            ds.panel_state = PanelState {
                kind: "none".to_string(),
                popover_id: None,
                context_app_key: None,
                source_label: ds.panel_state.source_label.clone(),
            };
        }
        target
    };
    tracing::info!(open = next, source = %window.label(), "toggle_agent_center invoked");
    state.sync_dock_window(&app);
    next
}

#[tauri::command]
pub fn get_agent_center_open(state: State<'_, Arc<AppState>>) -> bool {
    state
        .dock_state
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .agent_center_open
}

#[tauri::command]
pub fn set_agent_center_detached(
    detached: bool,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) {
    if let Ok(mut ds) = state.dock_state.lock() {
        ds.agent_center_detached = detached;
    }
    if !detached {
        state.sync_dock_window(&app);
    }
}

#[tauri::command]
pub async fn kill_dev_port(
    pid: u32,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<String, String> {
    let exclude = state.exclude_pid;
    let msg = tauri::async_runtime::spawn_blocking(move || kill_dev_process(pid, exclude))
        .await
        .map_err(|e| e.to_string())??;
    let state_arc = Arc::clone(state.inner());
    let ports = tauri::async_runtime::spawn_blocking(move || scan_listening_dev_ports(exclude))
        .await
        .map_err(|e| e.to_string())?;
    let snap = {
        let mut guard = state_arc
            .telemetry
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        guard.ports = ports;
        guard.clone()
    };
    emit_widgets_updated(&app, &snap);
    Ok(msg)
}

#[tauri::command]
pub async fn trigger_git_checkpoint(
    workspace_path: String,
    mode: String,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<String, String> {
    let ws = workspace_path.clone();
    let msg =
        tauri::async_runtime::spawn_blocking(move || git_wip_checkpoint(&ws, &mode))
            .await
            .map_err(|e| e.to_string())??;
    let git_status =
        tauri::async_runtime::spawn_blocking(move || probe_git_workspace(&workspace_path))
            .await
            .map_err(|e| e.to_string())?;
    let snap = {
        let mut guard = state
            .telemetry
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        guard.git = Some(git_status);
        guard.clone()
    };
    emit_widgets_updated(&app, &snap);
    Ok(msg)
}

#[tauri::command]
pub async fn refresh_dev_telemetry(
    workspace_path: Option<String>,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<(), String> {
    let state_arc = Arc::clone(state.inner());
    let snap = tauri::async_runtime::spawn_blocking(move || {
        let ports = scan_listening_dev_ports(state_arc.exclude_pid);
        let tracked = workspace_path
            .filter(|s| !s.trim().is_empty())
            .or_else(|| {
                let s = state_arc
                    .settings
                    .read()
                    .ok()
                    .map(|g| g.tracked_git_repo.clone())
                    .unwrap_or_default();
                if s.trim().is_empty() {
                    None
                } else {
                    Some(s)
                }
            })
            .or_else(|| {
                state_arc
                    .agent_store
                    .snapshot()
                    .ok()
                    .and_then(|a| a.projects.into_iter().next().map(|p| p.workspace_path))
            });
        let git = tracked.map(|p| probe_git_workspace(&p));
        let mut guard = state_arc
            .telemetry
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        guard.ports = ports;
        guard.git = git;
        guard.clone()
    })
    .await
    .map_err(|e| e.to_string())?;
    emit_widgets_updated(&app, &snap);
    Ok(())
}

#[tauri::command]
pub async fn minimize_distractions_for_vibe(
    state: State<'_, Arc<AppState>>,
) -> Result<usize, String> {
    let state_arc = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let distraction_keys = ["discord", "whatsapp", "telegram", "slack", "teams"];
        let hwnds: Vec<isize> = {
            let reg = state_arc.registry.read().unwrap_or_else(|poisoned| poisoned.into_inner());
            reg.windows
                .iter()
                .filter(|w| !w.is_minimized)
                .filter(|w| {
                    let ak = w.app_key.to_lowercase();
                    let an = w.app_name.to_lowercase();
                    distraction_keys
                        .iter()
                        .any(|k| ak.contains(k) || an.contains(k))
                })
                .map(|w| w.hwnd)
                .collect()
        };
        let mut minimized = Vec::new();
        for h in hwnds {
            if activation::minimize_window(h) {
                minimized.push(h);
            }
        }
        let count = minimized.len();
        if !minimized.is_empty() {
            if let Ok(mut guard) = state_arc.vibe_hidden_hwnds.lock() {
                for h in minimized {
                    if !guard.contains(&h) {
                        guard.push(h);
                    }
                }
            }
        }
        count
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn restore_distractions_from_vibe(
    state: State<'_, Arc<AppState>>,
) -> Result<usize, String> {
    let state_arc = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let hwnds: Vec<isize> = state_arc
            .vibe_hidden_hwnds
            .lock()
            .map(|mut g| g.drain(..).collect())
            .unwrap_or_default();
        let mut restored = 0usize;
        for h in hwnds {
            if activation::restore_window_if_minimized(h) {
                restored += 1;
            }
        }
        restored
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_snippets(state: State<'_, Arc<AppState>>) -> Result<Vec<PromptSnippet>, String> {
    let dir = state.app_data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || load_snippets(&dir))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn save_snippets_list(
    snippets: Vec<PromptSnippet>,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<PromptSnippet>, String> {
    let dir = state.app_data_dir.clone();
    let saved = tauri::async_runtime::spawn_blocking(move || save_snippets(&dir, &snippets))
        .await
        .map_err(|e| e.to_string())??;
    emit_snippets_updated(&app, &saved);
    Ok(saved)
}

#[tauri::command]
pub async fn probe_industrial_network(
    state: State<'_, Arc<AppState>>,
) -> Result<IndustrialNetworkSnapshot, String> {
    if state
        .industrial_probe_busy
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return Err("Network probe already in progress".into());
    }
    struct ProbeBusyGuard(Arc<AppState>);
    impl Drop for ProbeBusyGuard {
        fn drop(&mut self) {
            self.0.industrial_probe_busy.store(false, Ordering::Release);
        }
    }
    let _busy_guard = ProbeBusyGuard(Arc::clone(state.inner()));
    let targets = state
        .settings
        .read()
        .map(|s| s.industrial_targets.clone())
        .unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || probe_industrial_net_impl(&targets))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn toggle_client_pitch_mode(
    enable: bool,
    allowed_hwnds: Vec<isize>,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<usize, String> {
    let state_arc = Arc::clone(state.inner());
    let allowed_snapshot = allowed_hwnds.clone();
    let changed = tauri::async_runtime::spawn_blocking(move || {
        if enable {
            if let Ok(mut allow_guard) = state_arc.pitch_allowed_hwnds.lock() {
                *allow_guard = allowed_snapshot;
            }
            let allowed: std::collections::HashSet<isize> = allowed_hwnds.into_iter().collect();
            let to_hide: Vec<isize> = {
                let reg = state_arc
                    .registry
                    .read()
                    .unwrap_or_else(|poisoned| poisoned.into_inner());
                reg.windows
                    .iter()
                    .filter(|w| {
                        w.pid != state_arc.exclude_pid
                            && !w.is_minimized
                            && !allowed.contains(&w.hwnd)
                            && !crate::windows::placement::layout_skips_exe(&w.exe_path)
                    })
                    .map(|w| w.hwnd)
                    .collect()
            };
            let mut hidden = Vec::new();
            for h in to_hide {
                if activation::minimize_window(h) {
                    hidden.push(h);
                }
            }
            let count = hidden.len();
            if let Ok(mut guard) = state_arc.pitch_hidden_hwnds.lock() {
                for h in hidden {
                    if !guard.contains(&h) {
                        guard.push(h);
                    }
                }
            }
            count
        } else {
            if let Ok(mut allow_guard) = state_arc.pitch_allowed_hwnds.lock() {
                allow_guard.clear();
            }
            let hwnds: Vec<isize> = state_arc
                .pitch_hidden_hwnds
                .lock()
                .map(|mut g| g.drain(..).collect())
                .unwrap_or_default();
            let mut restored = 0usize;
            for h in hwnds {
                if activation::restore_window_if_minimized(h) {
                    restored += 1;
                }
            }
            restored
        }
    })
    .await
    .map_err(|e| e.to_string())?;

    let mut next_settings = state
        .settings
        .read()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone();
    next_settings.client_pitch_mode = enable;
    state.persist_and_broadcast_settings(&app, next_settings, false)?;
    Ok(changed)
}

#[tauri::command]
pub fn open_network_adapters() -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    std::process::Command::new("control.exe")
        .arg("ncpa.cpl")
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("Failed to open Network Connections (ncpa.cpl): {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn open_task_manager() -> Result<(), String> {
    activation::open_task_manager()
}

#[tauri::command]
pub fn open_resource_monitor() -> Result<(), String> {
    activation::open_resource_monitor()
}

#[tauri::command]
pub fn close_hover_panel_if_outside(app: AppHandle, state: State<'_, Arc<AppState>>) {
    use windows::Win32::Foundation::{HWND, POINT, RECT};
    use windows::Win32::UI::WindowsAndMessaging::{GetCursorPos, GetWindowRect};

    let (is_hover, is_tooltip) = state
        .dock_state
        .lock()
        .map(|ds| {
            let tip = ds.panel_state.kind == "app-tooltip";
            let hover = tip
                || ds.panel_state.kind == "app-preview"
                || (ds.panel_state.kind == "popover"
                    && matches!(
                        ds.panel_state.popover_id.as_deref(),
                        Some("sys_hover_cpu" | "sys_hover_ram")
                    ));
            (hover, tip)
        })
        .unwrap_or((false, false));
    if !is_hover {
        return;
    }

    let keep_open = if is_tooltip {
        false
    } else {
        unsafe {
            let mut pt = POINT::default();
            if GetCursorPos(&mut pt).is_ok() {
                app.get_webview_window("dock-panel")
                    .and_then(|w| w.hwnd().ok())
                    .map(|raw| {
                        let mut rc = RECT::default();
                        if GetWindowRect(HWND(raw.0 as *mut _), &mut rc).is_ok() {
                            // Include a 26px bridge downward toward the dock so the user can move into the card smoothly.
                            pt.x >= rc.left - 8
                                && pt.x <= rc.right + 8
                                && pt.y >= rc.top - 8
                                && pt.y <= rc.bottom + 26
                        } else {
                            false
                        }
                    })
                    .unwrap_or(false)
            } else {
                false
            }
        }
    };
    if keep_open {
        return;
    }

    let closed_panel = state
        .dock_state
        .lock()
        .ok()
        .and_then(|mut ds| {
            let still_hover = ds.panel_state.kind == "app-preview"
                || ds.panel_state.kind == "app-tooltip"
                || (ds.panel_state.kind == "popover"
                    && matches!(
                        ds.panel_state.popover_id.as_deref(),
                        Some("sys_hover_cpu" | "sys_hover_ram")
                    ));
            if !still_hover {
                return None;
            }
            ds.panel_state = PanelState {
                kind: "none".to_string(),
                popover_id: None,
                context_app_key: None,
                source_label: ds.panel_state.source_label.clone(),
            };
            ds.panel_opened_at = None;
            ds.panel_shown_at = None;
            ds.panel_anchor_x = None;
            ds.panel_anchor_y = None;
            Some(ds.panel_state.clone())
        });
    if let Some(panel) = closed_panel {
        emit_panel_changed(&app, &panel);
        state.sync_dock_window(&app);
    }
}

#[tauri::command]
pub async fn get_system_process_details() -> Result<SystemProcessDetails, String> {
    tauri::async_runtime::spawn_blocking(sample_system_process_details)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_wifi_details() -> Result<WifiDetailsSnapshot, String> {
    tauri::async_runtime::spawn_blocking(get_wifi_details_impl)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn connect_wifi(
    ssid: String,
    password: Option<String>,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<String, String> {
    let msg = tauri::async_runtime::spawn_blocking(move || connect_wifi_impl(&ssid, password))
        .await
        .map_err(|e| e.to_string())??;
    let state_arc = Arc::clone(state.inner());
    let app_clone = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(650));
        let qc = crate::widgets::system::snapshot_quick_controls();
        let snap = {
            let mut guard = state_arc
                .telemetry
                .write()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            guard.system.wifi_connected = qc.wifi_connected;
            guard.system.wifi_ssid = qc.wifi_ssid;
            guard.clone()
        };
        emit_widgets_updated(&app_clone, &snap);
    });
    Ok(msg)
}

#[tauri::command]
pub async fn disconnect_wifi(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<String, String> {
    let msg = tauri::async_runtime::spawn_blocking(disconnect_wifi_impl)
        .await
        .map_err(|e| e.to_string())??;
    let snap = {
        let mut guard = state
            .telemetry
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        guard.system.wifi_connected = false;
        guard.system.wifi_ssid = None;
        guard.clone()
    };
    emit_widgets_updated(&app, &snap);
    Ok(msg)
}

#[tauri::command]
pub async fn forget_wifi_profile(ssid: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || forget_wifi_profile_impl(&ssid))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_bluetooth_details() -> Result<BluetoothDetailsSnapshot, String> {
    tauri::async_runtime::spawn_blocking(get_bluetooth_details_impl)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_bluetooth_device_connected(
    address: String,
    connect: bool,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        set_bluetooth_device_connected_impl(&address, connect)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn remove_bluetooth_device(address: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || remove_bluetooth_device_impl(&address))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn pick_screen_color(app: AppHandle) -> Result<Option<PickedColor>, String> {
    let app_handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        wait_and_pick_screen_color(move |color| {
            emit_eyedropper_preview(&app_handle, color);
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn docker_action(
    container_id: String,
    action: String,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<String, String> {
    let msg = tauri::async_runtime::spawn_blocking(move || {
        control_docker_container(&container_id, &action)
    })
    .await
    .map_err(|e| e.to_string())??;
    let docker = tauri::async_runtime::spawn_blocking(scan_docker_containers)
        .await
        .map_err(|e| e.to_string())?;
    let snap = {
        let mut guard = state
            .telemetry
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        guard.docker = docker;
        guard.clone()
    };
    emit_widgets_updated(&app, &snap);
    Ok(msg)
}

#[tauri::command]
pub fn get_dockctl_mcp_config() -> String {
    let cmd = resolve_dockctl_command();
    serde_json::to_string_pretty(&serde_json::json!({
        "mcpServers": {
            "veliq": {
                "command": cmd,
                "args": ["mcp"]
            }
        }
    }))
    .unwrap_or_default()
}

#[tauri::command]
pub fn get_companion_status(companion: State<'_, Arc<CompanionManager>>) -> CompanionHostStatus {
    companion.status()
}

#[tauri::command]
pub fn create_companion_pairing(
    companion: State<'_, Arc<CompanionManager>>,
) -> Result<PairingSessionInfo, String> {
    companion.create_pairing_session()
}

#[tauri::command]
pub fn list_companion_pending_pairs(
    companion: State<'_, Arc<CompanionManager>>,
) -> Vec<PendingPairRequest> {
    companion.pending_requests()
}

#[tauri::command]
pub async fn approve_companion_pair(
    req_id: String,
    role: DeviceRole,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    companion: State<'_, Arc<CompanionManager>>,
) -> Result<CompanionDeviceInfo, String> {
    let store = Arc::clone(&state.agent_store);
    let pairing = Arc::clone(&companion.pairing);
    let dev = tauri::async_runtime::spawn_blocking(move || {
        pairing.approve_pair_request(&req_id, role, &store)
    })
    .await
    .map_err(|e| e.to_string())??;
    emit_companion_changed(&app);
    Ok(dev)
}

#[tauri::command]
pub fn reject_companion_pair(
    req_id: String,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    companion: State<'_, Arc<CompanionManager>>,
) {
    companion.pairing.reject_pair_request(&req_id, &state.agent_store);
    emit_companion_changed(&app);
}

#[tauri::command]
pub async fn list_companion_devices(
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<CompanionDeviceInfo>, String> {
    let store = Arc::clone(&state.agent_store);
    tauri::async_runtime::spawn_blocking(move || store.list_devices())
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn update_companion_device_role(
    device_id: String,
    role: DeviceRole,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    companion: State<'_, Arc<CompanionManager>>,
) -> Result<Vec<CompanionDeviceInfo>, String> {
    let store = Arc::clone(&state.agent_store);
    let list = tauri::async_runtime::spawn_blocking(move || {
        store.update_device_role(&device_id, role)?;
        store.record_audit("desktop", None, &format!("device:role:{}", role.as_str()), None, "updated");
        store.list_devices()
    })
    .await
    .map_err(|e| e.to_string())??;
    companion.broadcast_agents_changed();
    emit_companion_changed(&app);
    Ok(list)
}

#[tauri::command]
pub async fn revoke_companion_device(
    device_id: String,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    companion: State<'_, Arc<CompanionManager>>,
) -> Result<Vec<CompanionDeviceInfo>, String> {
    let did = device_id.clone();
    let store = Arc::clone(&state.agent_store);
    let list = tauri::async_runtime::spawn_blocking(move || {
        store.revoke_device(&did)?;
        store.record_audit("desktop", Some(&did), "device:revoke", None, "revoked");
        store.list_devices()
    })
    .await
    .map_err(|e| e.to_string())??;
    companion.broadcast_device_revoked(&device_id);
    emit_companion_changed(&app);
    Ok(list)
}

#[tauri::command]
pub async fn decide_pending_approval(
    approval_id: String,
    allow: bool,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    companion: State<'_, Arc<CompanionManager>>,
) -> Result<AgentCenterSnapshot, String> {
    let label = if allow { "allow" } else { "deny" };
    let store = Arc::clone(&state.agent_store);
    let hub = Arc::clone(&state.approval_hub);
    let snap = tauri::async_runtime::spawn_blocking(move || {
        store
            .claim_pending_approval(&approval_id, label, None, None, false)
            .map_err(|e| e.to_string())?;
        let delivered = hub.decide(&approval_id, allow);
        store.record_audit(
            "desktop",
            None,
            &format!("approval:{label}"),
            None,
            if delivered { "dispatched" } else { "resolved" },
        );
        store.snapshot()
    })
    .await
    .map_err(|e| e.to_string())??;
    emit_agents_updated(&app, &snap);
    companion.broadcast_agents_changed();
    Ok(snap)
}

#[tauri::command]
pub async fn get_audit_logs(
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<AuditLogEntry>, String> {
    let store = Arc::clone(&state.agent_store);
    tauri::async_runtime::spawn_blocking(move || store.list_audit_logs(50))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_macros(state: State<'_, Arc<AppState>>) -> Result<Vec<MacroTileConfig>, String> {
    let store = Arc::clone(&state.agent_store);
    tauri::async_runtime::spawn_blocking(move || store.list_macros())
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn save_macros_list(
    macros: Vec<MacroTileConfig>,
    companion: State<'_, Arc<CompanionManager>>,
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<MacroTileConfig>, String> {
    let store = Arc::clone(&state.agent_store);
    let next = tauri::async_runtime::spawn_blocking(move || store.save_macros(&macros))
        .await
        .map_err(|e| e.to_string())??;
    companion.broadcast_agents_changed();
    Ok(next)
}

#[tauri::command]
pub async fn run_safe_macro(
    macro_id: String,
    workspace_path: Option<String>,
    confirmed: bool,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    companion: State<'_, Arc<CompanionManager>>,
) -> Result<MacroExecResult, String> {
    let state_arc = Arc::clone(state.inner());
    let app_handle = app.clone();
    let res = tauri::async_runtime::spawn_blocking(move || {
        execute_safe_macro(
            &macro_id,
            workspace_path.as_deref(),
            confirmed,
            "desktop",
            None,
            || crate::events::emit_vibe_toggled(&app_handle),
            &state_arc,
        )
    })
    .await
    .map_err(|e| e.to_string())??;
    companion.broadcast_agents_changed();
    Ok(res)
}

#[tauri::command]
pub async fn add_qa_issue_cmd(
    workspace_path: String,
    session_id: Option<String>,
    title: String,
    severity: String,
    notes: String,
    link_task: bool,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    companion: State<'_, Arc<CompanionManager>>,
) -> Result<AgentCenterSnapshot, String> {
    let store = Arc::clone(&state.agent_store);
    let snap = tauri::async_runtime::spawn_blocking(move || {
        store.add_qa_issue(
            &workspace_path,
            session_id.as_deref(),
            &title,
            &severity,
            &notes,
            None,
            None,
            link_task,
        )
    })
    .await
    .map_err(|e| e.to_string())??;
    emit_agents_updated(&app, &snap);
    companion.broadcast_agents_changed();
    Ok(snap)
}

#[tauri::command]
pub async fn get_qa_attachment_data_url(
    attachment_id: String,
    state: State<'_, Arc<AppState>>,
) -> Result<String, String> {
    if !crate::companion::server::is_valid_attachment_id(&attachment_id) {
        return Err("Invalid QA attachment ID".into());
    }
    let dir = state.app_data_dir.join("qa_attachments");
    tauri::async_runtime::spawn_blocking(move || {
        use base64::Engine as _;
        let bytes = std::fs::read(dir.join(&attachment_id))
            .map_err(|e| format!("Attachment not found: {e}"))?;
        let mime = if attachment_id.ends_with(".png") {
            "image/png"
        } else if attachment_id.ends_with(".webp") {
            "image/webp"
        } else {
            "image/jpeg"
        };
        let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
        Ok(format!("data:{mime};base64,{b64}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn log_ui_error(window: tauri::WebviewWindow, message: String) {
    tracing::warn!(window = %window.label(), error = %message, "Frontend UI error");
}

struct LayoutShot {
    windows: Vec<crate::windows::placement::LayoutWindow>,
    previews: Vec<Option<Vec<u8>>>,
    focus_label: String,
    focus_exe: String,
    focus_title: String,
}

fn refresh_layout_registry(state: &AppState) {
    crate::windows::tracking::WindowTracker::refresh_registry(&state.registry, state.exclude_pid);
}

fn capture_layout_shot(state: &AppState) -> LayoutShot {
    capture_layout_shot_opts(state, true)
}

fn capture_layout_shot_opts(state: &AppState, capture_previews: bool) -> LayoutShot {
    refresh_layout_registry(state);
    let registry = state.registry.read().unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut windows = Vec::new();
    let mut hwnds = Vec::new();
    let mut focus_label = String::new();
    let mut focus_exe = String::new();
    let mut focus_title = String::new();
    let mut fallback: Option<(String, String, String)> = None;
    let focus_hwnd = if registry
        .windows
        .iter()
        .any(|window| Some(window.hwnd) == registry.active_hwnd)
    {
        registry.active_hwnd
    } else {
        registry.last_user_hwnd
    };
    for window in &registry.windows {
        if window.pid == state.exclude_pid || window.exe_path.trim().is_empty() {
            continue;
        }
        if crate::windows::placement::layout_skips_exe(&window.exe_path) {
            continue;
        }
        let Some(frame) = crate::windows::placement::read_frame(window.hwnd) else {
            continue;
        };
        if Some(window.hwnd) == focus_hwnd {
            focus_label = window.app_name.clone();
            focus_exe = window.exe_path.clone();
            focus_title = window.title.clone();
        } else if fallback.is_none() && !frame.minimized {
            fallback = Some((
                window.app_name.clone(),
                window.exe_path.clone(),
                window.title.clone(),
            ));
        }
        windows.push(crate::windows::placement::LayoutWindow {
            exe_path: window.exe_path.clone(),
            title: window.title.clone(),
            app_name: window.app_name.clone(),
            x: frame.x,
            y: frame.y,
            width: frame.width,
            height: frame.height,
            minimized: frame.minimized,
            maximized: frame.maximized,
            show_cmd: frame.show_cmd,
            placement_flags: frame.placement_flags,
            min_x: frame.min_x,
            min_y: frame.min_y,
            visual_x: frame.visual_x,
            visual_y: frame.visual_y,
            visual_width: frame.visual_width,
            visual_height: frame.visual_height,
        });
        hwnds.push(if frame.minimized { 0 } else { window.hwnd });
        if windows.len() == 24 {
            break;
        }
    }
    if focus_exe.is_empty() {
        if let Some((label, exe, title)) = fallback {
            focus_label = label;
            focus_exe = exe;
            focus_title = title;
        }
    }
    drop(registry);
    let previews = if capture_previews {
        hwnds
            .iter()
            .take(12)
            .map(|hwnd| {
                if *hwnd == 0 {
                    None
                } else {
                    crate::windows::preview::capture_window_png(*hwnd)
                }
            })
            .collect()
    } else {
        Vec::new()
    };
    LayoutShot {
        windows,
        previews,
        focus_label,
        focus_exe,
        focus_title,
    }
}

fn store_shot_previews(state: &AppState, id: &str, previews: &[Option<Vec<u8>>]) {
    crate::settings::layouts::store_window_previews(&state.app_data_dir, id, previews);
}

fn stamp_current_resume(state: &AppState) -> Result<WorkLayoutFile, String> {
    let settings = state.settings.read().unwrap_or_else(|poisoned| poisoned.into_inner()).clone();
    let shot = capture_layout_shot(state);
    let previews = shot.previews;
    let file = crate::settings::layouts::stamp_resume(
        &state.app_data_dir,
        &settings,
        &shot.focus_label,
        &shot.focus_exe,
        &shot.focus_title,
        shot.windows,
    )?;
    store_shot_previews(state, crate::settings::layouts::RESUME_ID, &previews);
    Ok(file)
}

fn live_windows(state: &AppState) -> Vec<crate::windows::placement::LiveWindow> {
    let registry = state.registry.read().unwrap_or_else(|poisoned| poisoned.into_inner());
    registry
        .windows
        .iter()
        .filter(|window| window.pid != state.exclude_pid)
        .map(|window| crate::windows::placement::LiveWindow {
            hwnd: window.hwnd,
            exe_path: window.exe_path.clone(),
            title: window.title.clone(),
        })
        .collect()
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutWindowPreview {
    pub app_name: String,
    pub title: String,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub minimized: bool,
    pub focused: bool,
    pub image: String,
}

#[tauri::command]
pub async fn layout_window_previews(
    id: String,
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<LayoutWindowPreview>, String> {
    let state_arc = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        use base64::Engine;
        let settings = state_arc
            .settings
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone();
        let file = load_layouts(&state_arc.app_data_dir, &settings);
        let Some(layout) = file.layouts.iter().find(|layout| layout.id == id).cloned() else {
            return Vec::new();
        };
        let focus_key = crate::windows::placement::norm_exe(&layout.focus_exe);
        refresh_layout_registry(&state_arc);
        let pairs =
            crate::windows::placement::pair_windows(&layout.windows, &live_windows(&state_arc));
        layout
            .windows
            .iter()
            .enumerate()
            .map(|(index, window)| {
                let mut png =
                    crate::settings::layouts::read_window_preview(&state_arc.app_data_dir, &id, index);
                if png.is_none() {
                    if let Some((_, hwnd)) = pairs.iter().find(|(saved, _)| *saved == index) {
                        if let Some(bytes) = crate::windows::preview::capture_window_png(*hwnd) {
                            crate::settings::layouts::write_window_preview(
                                &state_arc.app_data_dir,
                                &id,
                                index,
                                &bytes,
                            );
                            png = Some(bytes);
                        }
                    }
                }
                let image = png
                    .map(|bytes| {
                        format!(
                            "data:image/png;base64,{}",
                            base64::engine::general_purpose::STANDARD.encode(bytes)
                        )
                    })
                    .unwrap_or_default();
                let live_frame = pairs
                    .iter()
                    .find(|(saved, _)| *saved == index)
                    .and_then(|(_, hwnd)| crate::windows::placement::read_frame(*hwnd));
                let (x, y, width, height) = if let Some(frame) = live_frame.as_ref() {
                    if !frame.minimized && frame.visual_width > 40 {
                        (
                            frame.visual_x,
                            frame.visual_y,
                            frame.visual_width,
                            frame.visual_height,
                        )
                    } else {
                        (window.x, window.y, window.width, window.height)
                    }
                } else if !window.minimized && window.visual_width > 40 {
                    (
                        window.visual_x,
                        window.visual_y,
                        window.visual_width,
                        window.visual_height,
                    )
                } else {
                    (window.x, window.y, window.width, window.height)
                };
                let focused = !focus_key.is_empty()
                    && crate::windows::placement::norm_exe(&window.exe_path) == focus_key
                    && (layout.focus_title.is_empty()
                        || window.title.eq_ignore_ascii_case(&layout.focus_title));
                LayoutWindowPreview {
                    app_name: window.app_name.clone(),
                    title: window.title.clone(),
                    x,
                    y,
                    width,
                    height,
                    minimized: window.minimized,
                    focused,
                    image,
                }
            })
            .collect()
    })
    .await
    .map_err(|err| format!("Önizleme görevi başarısız: {err}"))
}

#[tauri::command]
pub fn list_work_layouts(state: State<'_, Arc<AppState>>) -> WorkLayoutFile {
    let settings = state.settings.read().unwrap_or_else(|poisoned| poisoned.into_inner());
    load_layouts(&state.app_data_dir, &settings)
}

#[tauri::command]
pub fn ensure_resume_layout(state: State<'_, Arc<AppState>>) -> Result<WorkLayoutFile, String> {
    let settings = state.settings.read().unwrap_or_else(|poisoned| poisoned.into_inner()).clone();
    let file = load_layouts(&state.app_data_dir, &settings);
    let empty = file
        .layouts
        .iter()
        .find(|layout| layout.id == crate::settings::layouts::RESUME_ID)
        .map(|layout| layout.windows.is_empty())
        .unwrap_or(true);
    if !empty {
        return Ok(file);
    }
    stamp_current_resume(&state)
}

#[tauri::command]
pub fn stamp_resume_layout(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<WorkLayoutFile, String> {
    let file = stamp_current_resume(&state)?;
    publish_work_layout(&app, &file);
    Ok(file)
}

fn publish_work_layout(app: &AppHandle, file: &WorkLayoutFile) {
    let Some(layout) = file.layouts.iter().find(|layout| layout.id == file.active_id) else {
        return;
    };
    emit_work_layout(
        app,
        &WorkLayoutNotice {
            active_id: layout.id.clone(),
            name: layout.name.clone(),
            color: layout.color.clone(),
            icon: layout.icon.clone(),
            note_ids: layout.note_ids.clone(),
        },
    );
}

fn publish_notes(app: &AppHandle, state: &AppState) {
    let notes = load_notes(&state.app_data_dir);
    emit_notes_updated(app, &notes);
}

#[tauri::command]
pub async fn save_work_layout(
    name: String,
    pins: Vec<PinInput>,
    slot: Option<u8>,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<WorkLayoutFile, String> {
    let state_arc = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let pins = checked_pins(&pins)?;
        let settings = state_arc
            .settings
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone();
        let shot = capture_layout_shot(&state_arc);
        let previews = shot.previews;
        let file = create_layout(
            &state_arc.app_data_dir,
            &settings,
            &name,
            slot,
            &shot.focus_label,
            &shot.focus_exe,
            &shot.focus_title,
            shot.windows,
            pins,
        )?;
        store_shot_previews(&state_arc, &file.active_id, &previews);
        publish_notes(&app, &state_arc);
        publish_work_layout(&app, &file);
        Ok(file)
    })
    .await
    .map_err(|err| format!("Düzen kaydetme görevi başarısız: {err}"))?
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutApplyReport {
    pub file: WorkLayoutFile,
    pub placed: u32,
    pub missing: u32,
    pub launched: u32,
    pub opened: u32,
    pub minimized: u32,
    pub focus_label: String,
}

#[tauri::command]
pub async fn update_work_layout(
    id: String,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<WorkLayoutFile, String> {
    let state_arc = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let file = if id == crate::settings::layouts::RESUME_ID {
            stamp_current_resume(&state_arc)?
        } else {
            let settings = state_arc
                .settings
                .read()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .clone();
            let shot = capture_layout_shot(&state_arc);
            let previews = shot.previews;
            let file = overwrite_layout(
                &state_arc.app_data_dir,
                &settings,
                &id,
                &shot.focus_label,
                &shot.focus_exe,
                &shot.focus_title,
                shot.windows,
            )?;
            store_shot_previews(&state_arc, &id, &previews);
            publish_notes(&app, &state_arc);
            file
        };
        publish_work_layout(&app, &file);
        Ok(file)
    })
    .await
    .map_err(|err| format!("Düzen güncelleme görevi başarısız: {err}"))?
}

#[tauri::command]
pub fn rename_work_layout(
    id: String,
    name: String,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<WorkLayoutFile, String> {
    let settings = state.settings.read().unwrap_or_else(|poisoned| poisoned.into_inner());
    let file = rename_layout(&state.app_data_dir, &settings, &id, &name)?;
    publish_work_layout(&app, &file);
    Ok(file)
}

#[tauri::command]
pub fn delete_work_layout(
    id: String,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<WorkLayoutFile, String> {
    let settings = state.settings.read().unwrap_or_else(|poisoned| poisoned.into_inner()).clone();
    let file = delete_layout(&state.app_data_dir, &settings, &id)?;
    let next = layout_settings(&file, &file.active_id, settings)?;
    state.persist_and_broadcast_settings(&app, next, true)?;
    publish_work_layout(&app, &file);
    Ok(file)
}

#[tauri::command]
pub async fn pick_layout_paths(
    kind: String,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<String>, String> {
    if let Ok(mut dock) = state.dock_state.lock() {
        dock.layout_picker_open = true;
    }
    let paths = crate::windows::picker::pick_paths(&app, &kind).await;
    if let Ok(mut dock) = state.dock_state.lock() {
        dock.layout_picker_open = false;
    }
    paths
}

#[tauri::command]
pub fn add_layout_pins(
    id: String,
    kind: String,
    paths: Vec<String>,
    state: State<'_, Arc<AppState>>,
) -> Result<WorkLayoutFile, String> {
    let settings = state.settings.read().unwrap_or_else(|poisoned| poisoned.into_inner()).clone();
    add_pins(&state.app_data_dir, &settings, &id, &kind, &paths)
}

#[tauri::command]
pub fn remove_layout_pin(id: String, index: usize, state: State<'_, Arc<AppState>>) -> Result<WorkLayoutFile, String> {
    let settings = state.settings.read().unwrap_or_else(|poisoned| poisoned.into_inner()).clone();
    remove_pin(&state.app_data_dir, &settings, &id, index)
}

#[tauri::command]
pub async fn work_layout_drift(state: State<'_, Arc<AppState>>) -> Result<bool, String> {
    let st = Arc::clone(state.inner());
    Ok(tokio::task::spawn_blocking(move || {
        let settings = st.settings.read().unwrap_or_else(|poisoned| poisoned.into_inner()).clone();
        let file = load_layouts(&st.app_data_dir, &settings);
        let Some(layout) = file.layouts.iter().find(|layout| layout.id == file.active_id) else {
            return false;
        };
        let shot = capture_layout_shot_opts(&st, false);
        crate::windows::placement::desks_differ(&layout.windows, &shot.windows)
    })
    .await
    .unwrap_or(false))
}

#[tauri::command]
pub async fn update_work_layout_profile(
    id: String,
    patch: LayoutProfilePatch,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<WorkLayoutFile, String> {
    let state_arc = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let settings = state_arc
            .settings
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone();
        let file = update_layout_profile(&state_arc.app_data_dir, &settings, &id, patch)?;
        if file.active_id == id {
            let next = layout_settings(&file, &id, settings)?;
            state_arc.persist_and_broadcast_settings(&app, next, true)?;
            publish_work_layout(&app, &file);
        }
        Ok(file)
    })
    .await
    .map_err(|err| format!("Profil güncelleme görevi başarısız: {err}"))?
}

#[tauri::command]
pub async fn remove_layout_window(
    id: String,
    index: usize,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<WorkLayoutFile, String> {
    let state_arc = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let settings = state_arc
            .settings
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone();
        let file = crate::settings::layouts::remove_layout_window(
            &state_arc.app_data_dir,
            &settings,
            &id,
            index,
        )?;
        if file.active_id == id {
            publish_work_layout(&app, &file);
        }
        Ok(file)
    })
    .await
    .map_err(|err| format!("Pencere çıkarma görevi başarısız: {err}"))?
}

#[tauri::command]
pub async fn set_work_layout_focus(
    id: String,
    index: usize,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<WorkLayoutFile, String> {
    let state_arc = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let settings = state_arc
            .settings
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone();
        let file = set_layout_focus_window(&state_arc.app_data_dir, &settings, &id, index)?;
        if file.active_id == id {
            publish_work_layout(&app, &file);
        }
        Ok(file)
    })
    .await
    .map_err(|err| format!("Odak pencere atama görevi başarısız: {err}"))?
}

#[tauri::command]
pub async fn duplicate_work_layout(
    id: String,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<WorkLayoutFile, String> {
    let state_arc = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let settings = state_arc
            .settings
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone();
        let file = duplicate_layout(&state_arc.app_data_dir, &settings, &id)?;
        publish_notes(&app, &state_arc);
        Ok(file)
    })
    .await
    .map_err(|err| format!("Düzen kopyalama görevi başarısız: {err}"))?
}

#[tauri::command]
pub async fn create_template_work_layout(
    preset: String,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<WorkLayoutFile, String> {
    let state_arc = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let settings = state_arc
            .settings
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone();
        let file = create_template_layout(&state_arc.app_data_dir, &settings, &preset)?;
        publish_notes(&app, &state_arc);
        Ok(file)
    })
    .await
    .map_err(|err| format!("Şablon oluşturma görevi başarısız: {err}"))?
}

#[tauri::command]
pub async fn add_live_window_to_layout(
    id: String,
    hwnd: isize,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<WorkLayoutFile, String> {
    let state_arc = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        refresh_layout_registry(&state_arc);
        let win_info = {
            let registry = state_arc
                .registry
                .read()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            registry
                .windows
                .iter()
                .find(|w| {
                    w.hwnd == hwnd
                        && w.pid != state_arc.exclude_pid
                        && !w.exe_path.trim().is_empty()
                        && !crate::windows::placement::layout_skips_exe(&w.exe_path)
                })
                .cloned()
                .ok_or("Pencere bulunamadı")?
        };
        let frame = crate::windows::placement::read_frame(hwnd)
            .ok_or("Pencere konumu okunamadı")?;
        let preview_png = if frame.minimized {
            None
        } else {
            crate::windows::preview::capture_window_png(hwnd)
        };
        let layout_win = crate::windows::placement::LayoutWindow {
            exe_path: win_info.exe_path,
            title: win_info.title,
            app_name: win_info.app_name,
            x: frame.x,
            y: frame.y,
            width: frame.width,
            height: frame.height,
            minimized: frame.minimized,
            maximized: frame.maximized,
            show_cmd: frame.show_cmd,
            placement_flags: frame.placement_flags,
            min_x: frame.min_x,
            min_y: frame.min_y,
            visual_x: frame.visual_x,
            visual_y: frame.visual_y,
            visual_width: frame.visual_width,
            visual_height: frame.visual_height,
        };
        let settings = state_arc
            .settings
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone();
        let file = crate::settings::layouts::add_layout_window(
            &state_arc.app_data_dir,
            &settings,
            &id,
            layout_win,
            preview_png,
        )?;
        if file.active_id == id {
            publish_work_layout(&app, &file);
        }
        Ok(file)
    })
    .await
    .map_err(|err| format!("Pencere ekleme görevi başarısız: {err}"))?
}

#[tauri::command]
pub async fn set_work_layout_window_mode(
    id: String,
    index: usize,
    mode: String,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<WorkLayoutFile, String> {
    let state_arc = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let settings = state_arc
            .settings
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone();
        let file = crate::settings::layouts::set_layout_window_mode(
            &state_arc.app_data_dir,
            &settings,
            &id,
            index,
            &mode,
        )?;
        if file.active_id == id {
            publish_work_layout(&app, &file);
        }
        Ok(file)
    })
    .await
    .map_err(|err| format!("Pencere modu görevi başarısız: {err}"))?
}

#[tauri::command]
pub async fn clear_work_layout_windows(
    id: String,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<WorkLayoutFile, String> {
    let state_arc = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let settings = state_arc
            .settings
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone();
        let file = crate::settings::layouts::clear_layout_windows(
            &state_arc.app_data_dir,
            &settings,
            &id,
        )?;
        if file.active_id == id {
            publish_work_layout(&app, &file);
        }
        Ok(file)
    })
    .await
    .map_err(|err| format!("Pencere temizleme görevi başarısız: {err}"))?
}

#[tauri::command]
pub async fn apply_work_layout(
    id: String,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<LayoutApplyReport, String> {
    let state_arc = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        if id != crate::settings::layouts::RESUME_ID {
            stamp_current_resume(&state_arc)?;
        }
        let settings = state_arc
            .settings
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone();
        let mut file = load_layouts(&state_arc.app_data_dir, &settings);
        let layout = file
            .layouts
            .iter()
            .find(|layout| layout.id == id)
            .cloned()
            .ok_or("Düzen yok")?;
        let next = layout_settings(&file, &id, settings)?;
        file.active_id = id;
        crate::settings::layouts::save_layouts(&state_arc.app_data_dir, &file)?;
        state_arc.persist_and_broadcast_settings(&app, next, true)?;

        let launched = launch_missing_programs(&state_arc, &layout.windows);
        refresh_layout_registry(&state_arc);
        let live = live_windows(&state_arc);
        let pairs = crate::windows::placement::pair_windows(&layout.windows, &live);
        let mut placed = 0u32;
        for (index, hwnd) in &pairs {
            if crate::windows::placement::place_window(*hwnd, &layout.windows[*index]) {
                placed += 1;
            }
        }
        let mut minimized = 0u32;
        if layout.switch_mode == "minimize_others" {
            let paired_hwnds: std::collections::HashSet<isize> =
                pairs.iter().map(|(_, hwnd)| *hwnd).collect();
            let to_minimize: Vec<isize> = {
                let registry = state_arc
                    .registry
                    .read()
                    .unwrap_or_else(|poisoned| poisoned.into_inner());
                registry
                    .windows
                    .iter()
                    .filter(|w| {
                        w.pid != state_arc.exclude_pid
                            && !w.is_minimized
                            && !paired_hwnds.contains(&w.hwnd)
                            && !crate::windows::placement::layout_skips_exe(&w.exe_path)
                    })
                    .map(|w| w.hwnd)
                    .collect()
            };
            for hwnd in to_minimize {
                if activation::minimize_window(hwnd) {
                    minimized += 1;
                }
            }
        }
        let focus_key = crate::windows::placement::norm_exe(&layout.focus_exe);
        let focused = pairs
            .iter()
            .rev()
            .find(|(index, _)| {
                let saved = &layout.windows[*index];
                crate::windows::placement::norm_exe(&saved.exe_path) == focus_key
                    && !focus_key.is_empty()
                    && (layout.focus_title.is_empty()
                        || saved.title.eq_ignore_ascii_case(&layout.focus_title))
            })
            .or_else(|| {
                pairs.iter().rev().find(|(index, _)| {
                    !focus_key.is_empty()
                        && crate::windows::placement::norm_exe(&layout.windows[*index].exe_path)
                            == focus_key
                })
            });
        let focus_hwnd = focused.map(|(_, hwnd)| *hwnd).or_else(|| {
            pairs
                .iter()
                .find(|(index, _)| !layout.windows[*index].minimized)
                .map(|(_, hwnd)| *hwnd)
        });
        if let Some(hwnd) = focus_hwnd {
            let _ = activation::activate_window(hwnd);
        }
        let opened = open_layout_pins(&state_arc, &layout.pins, 8u32.saturating_sub(launched));

        // Focus-to-Clear & Resume-Aware Agent/Terminal Restore for Project Spaces
        if let Some(repo_dir) = layout
            .tracked_git_repo
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            if let Ok(Some(agent_snap)) = state_arc
                .agent_store
                .acknowledge_done_for_workspace(repo_dir)
            {
                crate::events::emit_agents_updated(&app, &agent_snap);
            }
            if let Some(resume_kind) = layout.auto_resume_agent.as_deref() {
                maybe_resume_space_agent(&state_arc, repo_dir, resume_kind);
            }
        }

        tracing::info!(
            id = %layout.id,
            placed,
            launched,
            minimized,
            saved = layout.windows.len(),
            focus = %layout.focus_label,
            "Applied work layout"
        );
        publish_work_layout(&app, &file);
        if layout.auto_vibe {
            emit_vibe_toggled(&app);
        }
        let missing = (layout.windows.len() as u32).saturating_sub(placed);
        Ok(LayoutApplyReport {
            file,
            placed,
            missing: missing + opened.1,
            launched,
            opened: opened.0,
            minimized,
            focus_label: layout.focus_label,
        })
    })
    .await
    .map_err(|err| format!("Düzen uygulama görevi başarısız: {err}"))?
}

fn open_layout_pins(state: &AppState, pins: &[crate::settings::layouts::LayoutPin], exe_budget: u32) -> (u32, u32) {
    let mut opened = 0u32;
    let mut missing = 0u32;
    let mut exes = 0u32;
    refresh_layout_registry(state);
    let running = live_windows(state);
    for pin in pins {
        match pin.kind.as_str() {
            "exe" => {
                let key = crate::windows::placement::norm_exe(&pin.path);
                let already = running.iter().any(|live| crate::windows::placement::norm_exe(&live.exe_path) == key);
                if already {
                    continue;
                }
                if exes >= exe_budget {
                    missing += 1;
                    continue;
                }
                match crate::windows::placement::layout_skips_exe(&pin.path) {
                    true => missing += 1,
                    false => {
                        if let Some(exe) = launchable_saved_exe(&pin.path) {
                            if crate::windows::activation::launch_app(&exe).is_ok() {
                                opened += 1;
                                exes += 1;
                            } else {
                                missing += 1;
                            }
                        } else {
                            missing += 1;
                        }
                    }
                }
            }
            "file" | "folder" | "site" => {
                let ready = pin.kind == "site" || std::path::Path::new(&pin.path).exists();
                if ready && crate::windows::activation::open_document(&pin.path).is_ok() {
                    opened += 1;
                } else {
                    missing += 1;
                }
            }
            _ => missing += 1,
        }
    }
    (opened, missing)
}

fn launch_missing_programs(state: &AppState, windows: &[crate::windows::placement::LayoutWindow]) -> u32 {
    let running = live_windows(state);
    let mut launched = 0u32;
    let mut started = std::collections::HashSet::new();
    let mut expected = Vec::new();
    for window in windows {
        if crate::windows::placement::layout_skips_exe(&window.exe_path) {
            continue;
        }
        let key = crate::windows::placement::norm_exe(&window.exe_path);
        if key.is_empty() {
            continue;
        }
        let already = running.iter().any(|live| crate::windows::placement::norm_exe(&live.exe_path) == key);
        let explorer = std::path::Path::new(&window.exe_path)
            .file_stem()
            .and_then(|name| name.to_str())
            .unwrap_or("")
            .eq_ignore_ascii_case("explorer");
        if explorer {
            let open = running.iter().any(|live| {
                crate::windows::placement::norm_exe(&live.exe_path) == key
                    && live.title.eq_ignore_ascii_case(&window.title)
            });
            if open || launched >= 8 {
                continue;
            }
            let folder = std::path::Path::new(window.title.trim());
            if folder.is_dir() {
                if let Some(exe) = launchable_saved_exe(&window.exe_path) {
                    let mut cmd = std::process::Command::new(exe);
                    cmd.arg(window.title.trim());
                    if cmd.spawn().is_ok() {
                        launched += 1;
                        expected.push(key.clone());
                    }
                }
            }
            continue;
        }
        if already || !started.insert(key.clone()) || launched >= 8 {
            continue;
        }
        if let Some(exe) = launchable_saved_exe(&window.exe_path) {
            if crate::windows::activation::launch_app(&exe).is_ok() {
                launched += 1;
                expected.push(key);
            }
        }
    }
    if !expected.is_empty() {
        for _ in 0..8 {
            refresh_layout_registry(state);
            std::thread::sleep(std::time::Duration::from_millis(220));
            let live = live_windows(state);
            let pending = expected.iter().any(|key| {
                !live
                    .iter()
                    .any(|item| crate::windows::placement::norm_exe(&item.exe_path) == *key)
            });
            if !pending {
                break;
            }
        }
    }
    launched
}

fn launchable_saved_exe(path: &str) -> Option<String> {
    let trimmed = path.trim();
    if trimmed.starts_with(r"\\") || trimmed.starts_with("//") {
        return None;
    }
    if crate::windows::placement::layout_skips_exe(trimmed) {
        return None;
    }
    let canon = std::path::Path::new(trimmed).canonicalize().ok()?;
    if !canon.is_file() {
        return None;
    }
    let ext = canon.extension().and_then(|ext| ext.to_str()).unwrap_or("");
    if !ext.eq_ignore_ascii_case("exe") {
        return None;
    }
    let raw_canon = canon.to_string_lossy();
    if raw_canon.starts_with(r"\\?\UNC\") {
        return None;
    }
    let text = raw_canon.trim_start_matches(r"\\?\").to_string();
    if crate::windows::placement::layout_skips_exe(&text) {
        None
    } else {
        Some(text)
    }
}

#[tauri::command]
pub fn toggle_layout_orbit(
    window: tauri::WebviewWindow,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    anchor_x: Option<f64>,
    anchor_y: Option<f64>,
) {
    let open_now = state
        .dock_state
        .lock()
        .map(|ds| ds.layout_orbit_open)
        .unwrap_or(false);
    let shown = app
        .get_webview_window("layout-orbit")
        .and_then(|win| win.is_visible().ok())
        .unwrap_or(false);
    if open_now && shown {
        emit_layout_orbit(
            &app,
            &LayoutOrbitNotice {
                open: true,
                phase: "hide".into(),
            },
        );
        return;
    }
    {
        let mut ds = state.dock_state.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        ds.layout_orbit_open = true;
        ds.layout_orbit_studio = false;
        ds.layout_orbit_opened_at = Some(std::time::Instant::now());
        let label = window.label().to_string();
        if label.starts_with("dock") {
            ds.layout_orbit_source_label = label;
        }
        let scale = window.scale_factor().unwrap_or(1.0);
        if let (Some(ax), Some(ay), Ok(pos)) = (anchor_x, anchor_y, window.outer_position()) {
            ds.layout_orbit_anchor_x = pos.x as f64 + ax * scale;
            ds.layout_orbit_anchor_y = pos.y as f64 + ay * scale;
        }
    }
    emit_layout_orbit(
        &app,
        &LayoutOrbitNotice {
            open: true,
            phase: "show".into(),
        },
    );
    state.sync_dock_window(&app);
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutOrbitOrigin {
    pub x: f64,
    pub y: f64,
}

#[tauri::command]
pub fn layout_orbit_origin(state: State<'_, Arc<AppState>>) -> LayoutOrbitOrigin {
    let ds = state.dock_state.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    LayoutOrbitOrigin {
        x: ds.layout_orbit_origin_x,
        y: ds.layout_orbit_origin_y,
    }
}

#[tauri::command]
pub fn set_layout_orbit_studio(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    studio: bool,
) {
    if let Ok(mut ds) = state.dock_state.lock() {
        ds.layout_orbit_studio = studio;
        ds.layout_orbit_opened_at = Some(std::time::Instant::now());
    }
    state.sync_dock_window(&app);
}

#[tauri::command]
pub fn finish_layout_orbit(app: AppHandle, state: State<'_, Arc<AppState>>) {
    {
        let mut ds = state.dock_state.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        ds.layout_orbit_open = false;
        ds.layout_orbit_studio = false;
        ds.layout_orbit_opened_at = None;
    }
    emit_layout_orbit(
        &app,
        &LayoutOrbitNotice {
            open: false,
            phase: "hidden".into(),
        },
    );
    state.sync_dock_window(&app);
}

#[tauri::command]
pub fn set_watched_game_window(
    hwnd: Option<isize>,
    title: Option<String>,
    state: State<'_, Arc<AppState>>,
) -> Result<WatchdogStatus, String> {
    let next = hwnd.filter(|h| *h != 0).map(|h| {
        let label = title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Watched Window")
            .to_string();
        (h, label)
    });
    if let Ok(mut guard) = state.watched_game_hwnd.lock() {
        *guard = next.clone();
    }
    if let Ok(mut frame_guard) = state.watchdog_frame_state.lock() {
        *frame_guard = None;
    }
    let game_auto_sleep = state
        .settings
        .read()
        .map(|s| s.game_auto_sleep)
        .unwrap_or(true);
    let is_fullscreen = state.any_fullscreen_active.load(Ordering::Relaxed)
        || state.is_fullscreen_hidden.load(Ordering::Relaxed);
    let (h, t) = match next {
        Some((h, t)) => (Some(h), Some(t)),
        None => (None, None),
    };
    Ok(inspect_watched_window(h, t, game_auto_sleep, is_fullscreen))
}

#[tauri::command]
pub fn get_gaming_watchdog_status(
    state: State<'_, Arc<AppState>>,
) -> Result<WatchdogStatus, String> {
    let watched = state
        .watched_game_hwnd
        .lock()
        .ok()
        .and_then(|g| g.clone());
    let game_auto_sleep = state
        .settings
        .read()
        .map(|s| s.game_auto_sleep)
        .unwrap_or(true);
    let is_fullscreen = state.any_fullscreen_active.load(Ordering::Relaxed)
        || state.is_fullscreen_hidden.load(Ordering::Relaxed);
    let (h, t) = match watched {
        Some((h, t)) => (Some(h), Some(t)),
        None => (None, None),
    };
    Ok(inspect_watched_window(h, t, game_auto_sleep, is_fullscreen))
}

#[tauri::command]
pub async fn capture_gaming_watchdog_snapshot(
    state: State<'_, Arc<AppState>>,
) -> Result<WatchdogSnapshotResult, String> {
    {
        let mut last = state
            .last_watchdog_capture
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(prev) = *last {
            if prev.elapsed() < std::time::Duration::from_secs(3) {
                return Err("Snapshot rate-limited (wait 3s between captures)".into());
            }
        }
        *last = Some(std::time::Instant::now());
    }
    let watched = state
        .watched_game_hwnd
        .lock()
        .ok()
        .and_then(|g| g.clone());
    let game_auto_sleep = state
        .settings
        .read()
        .map(|s| s.game_auto_sleep)
        .unwrap_or(true);
    let is_fullscreen = state.any_fullscreen_active.load(Ordering::Relaxed)
        || state.is_fullscreen_hidden.load(Ordering::Relaxed);
    let prev_frame = state
        .watchdog_frame_state
        .lock()
        .ok()
        .and_then(|g| *g);
    let state_arc = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let (h, t) = match watched {
            Some((h, t)) => (Some(h), Some(t)),
            None => (None, None),
        };
        let (res, next_frame) =
            capture_watched_window_snapshot(h, t, game_auto_sleep, is_fullscreen, prev_frame);
        if let Ok(mut guard) = state_arc.watchdog_frame_state.lock() {
            *guard = next_frame;
        }
        res
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_audio_mixer_snapshot() -> Result<AudioMixerSnapshot, String> {
    tauri::async_runtime::spawn_blocking(read_audio_mixer_snapshot)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_app_audio_volume(pid: u32, volume: u8) -> Result<AudioMixerSnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _ = set_app_session_volume(pid, volume)?;
        Ok(read_audio_mixer_snapshot())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_app_audio_mute(pid: u32, muted: bool) -> Result<AudioMixerSnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _ = set_app_session_mute(pid, muted)?;
        Ok(read_audio_mixer_snapshot())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_mic_mute(muted: bool) -> Result<AudioMixerSnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _ = set_mic_mute_impl(muted)?;
        Ok(read_audio_mixer_snapshot())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn ping_game_server(
    host: String,
    state: State<'_, Arc<AppState>>,
) -> Result<GamePingResult, String> {
    if state
        .ping_probe_busy
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return Err("Ping check already running".into());
    }
    struct PingGuard(Arc<AppState>);
    impl Drop for PingGuard {
        fn drop(&mut self) {
            self.0.ping_probe_busy.store(false, Ordering::Release);
        }
    }
    let _guard = PingGuard(Arc::clone(state.inner()));
    tauri::async_runtime::spawn_blocking(move || ping_game_impl(&host))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_recent_clips(
    state: State<'_, Arc<AppState>>,
) -> Result<RecentClipsSnapshot, String> {
    let folder = state
        .settings
        .read()
        .map(|s| s.clips_folder.clone())
        .unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || list_recent_clips_impl(&folder, 6))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn copy_clip_image_to_clipboard(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || copy_image_file_to_clipboard(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn local_ai_status() -> crate::integrations::local_ai::LocalAiStatusSnapshot {
    tokio::task::spawn_blocking(crate::integrations::local_ai::probe_local_ai_status)
        .await
        .unwrap_or_else(|_| crate::integrations::local_ai::LocalAiStatusSnapshot {
            picocode: crate::integrations::local_ai::LocalServiceState {
                online: false,
                detail: "offline".to_string(),
                url: "http://127.0.0.1:8080/v1".to_string(),
            },
            picovoice: crate::integrations::local_ai::LocalServiceState {
                online: false,
                detail: "offline".to_string(),
                url: "http://127.0.0.1:7880".to_string(),
            },
            picodocs: crate::integrations::local_ai::LocalServiceState {
                online: false,
                detail: "offline".to_string(),
                url: "http://127.0.0.1:7890".to_string(),
            },
        })
}

#[tauri::command]
pub async fn local_ai_quick_assist(
    prompt: String,
    preset: String,
    context: String,
    history: Option<Vec<crate::integrations::local_ai::ChatTurn>>,
) -> Result<crate::integrations::local_ai::QuickAssistResponse, String> {
    let hist = history.unwrap_or_default();
    tokio::task::spawn_blocking(move || {
        crate::integrations::local_ai::run_quick_assist(&prompt, &preset, &context, &hist)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn local_ai_docs_search(
    query: String,
    top_k: Option<usize>,
) -> Result<Vec<crate::integrations::local_ai::DocsSearchHit>, String> {
    let k = top_k.unwrap_or(5);
    tokio::task::spawn_blocking(move || crate::integrations::local_ai::search_picodocs(&query, k))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn local_ai_voice_speak(
    text: String,
    voice: String,
    speed: Option<f32>,
) -> Result<crate::integrations::local_ai::VoiceSpeakResponse, String> {
    let spd = speed.unwrap_or(1.0);
    tokio::task::spawn_blocking(move || {
        crate::integrations::local_ai::speak_via_picovoice(&text, &voice, spd)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn local_ai_voice_transcribe(
    filename: String,
    data_b64: String,
    language: String,
    summarize: bool,
) -> Result<crate::integrations::local_ai::VoiceTranscribeResponse, String> {
    tokio::task::spawn_blocking(move || {
        crate::integrations::local_ai::transcribe_via_picovoice(
            &filename, &data_b64, &language, summarize,
        )
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn local_ai_docs_upload(
    filename: String,
    data_b64: String,
) -> Result<crate::integrations::local_ai::DocsUploadResponse, String> {
    tokio::task::spawn_blocking(move || {
        crate::integrations::local_ai::upload_doc_to_picodocs(&filename, &data_b64)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn local_ai_docs_analyze(
    doc_id: i64,
    mode: String,
) -> Result<crate::integrations::local_ai::QuickAssistResponse, String> {
    tokio::task::spawn_blocking(move || {
        crate::integrations::local_ai::analyze_doc_in_picodocs(doc_id, &mode)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn local_ai_docs_convert(
    doc_id: i64,
    format: String,
    ai_summary: String,
) -> Result<crate::integrations::local_ai::DocsConvertResponse, String> {
    tokio::task::spawn_blocking(move || {
        crate::integrations::local_ai::convert_doc_in_picodocs(doc_id, &format, &ai_summary)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn local_ai_warmup(
    service: String,
) -> Result<crate::integrations::local_ai::LocalAiStatusSnapshot, String> {
    tokio::task::spawn_blocking(move || {
        crate::integrations::local_ai::warmup_local_service(&service)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn local_ai_chat_stream(
    app: AppHandle,
    request_id: String,
    thread_id: String,
    msg_id: Option<String>,
    prompt: String,
    preset: String,
    context: String,
    history: Option<Vec<crate::integrations::local_ai::ChatTurn>>,
    attached_doc_name: Option<String>,
) -> Result<crate::integrations::local_ai::QuickAssistResponse, String> {
    let hist = history.unwrap_or_default();
    let mid = msg_id.unwrap_or_default();
    tokio::task::spawn_blocking(move || {
        crate::integrations::local_ai::run_quick_assist_stream(
            &app,
            &request_id,
            &thread_id,
            &mid,
            &prompt,
            &preset,
            &context,
            &hist,
            attached_doc_name.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub fn local_ai_chat_cancel(request_id: String) {
    crate::integrations::local_ai::cancel_chat_stream(&request_id);
}

#[tauri::command]
pub fn local_ai_chat_active_streams() -> Vec<crate::integrations::local_ai::ActiveChatStreamSnapshot> {
    crate::integrations::local_ai::list_active_chat_streams()
}

#[tauri::command]
pub async fn pico_chat_load(state: State<'_, Arc<AppState>>) -> Result<Option<serde_json::Value>, String> {
    let dir = state.app_data_dir.clone();
    Ok(tokio::task::spawn_blocking(move || crate::integrations::local_ai::load_pico_chats(&dir))
        .await
        .ok()
        .flatten())
}

#[tauri::command]
pub async fn pico_chat_save(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    payload: serde_json::Value,
) -> Result<(), String> {
    use tauri::Emitter;
    let dir = state.app_data_dir.clone();
    tokio::task::spawn_blocking(move || crate::integrations::local_ai::save_pico_chats(&dir, &payload))
        .await
        .map_err(|e| format!("Join error: {e}"))??;
    let _ = app.emit("pico://chats-synced", ());
    Ok(())
}

#[tauri::command]
pub async fn local_ai_models() -> Vec<crate::integrations::local_ai::InstalledLocalModel> {
    tokio::task::spawn_blocking(crate::integrations::local_ai::list_installed_models)
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn local_ai_switch_model(
    model_id: String,
) -> Result<crate::integrations::local_ai::LocalAiStatusSnapshot, String> {
    tokio::task::spawn_blocking(move || {
        crate::integrations::local_ai::switch_picocode_model(&model_id)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn local_ai_control(
    service: String,
    action: String,
) -> Result<crate::integrations::local_ai::LocalAiStatusSnapshot, String> {
    tokio::task::spawn_blocking(move || {
        crate::integrations::local_ai::control_local_service(&service, &action)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn local_ai_docs_list() -> Result<Vec<crate::integrations::local_ai::DocsLibraryItem>, String> {
    tokio::task::spawn_blocking(crate::integrations::local_ai::list_picodocs_documents)
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpaceLiveMeta {
    pub layout_id: String,
    pub workspace_path: String,
    pub git_branch: Option<String>,
    pub git_dirty: usize,
    pub ports: Vec<u16>,
    pub agent_count: usize,
    pub rollup_status: String,
    pub waiting_count: usize,
    pub working_count: usize,
    pub done_count: usize,
    pub custom_meta: std::collections::HashMap<String, String>,
}

fn norm_space_path(p: &str) -> String {
    p.trim()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_ascii_lowercase()
}

fn maybe_resume_space_agent(state: &Arc<AppState>, folder: &str, kind: &str) {
    let dir = std::path::Path::new(folder);
    if !dir.is_dir() {
        return;
    }
    let norm_target = norm_space_path(folder);
    let already_live = state
        .agent_store
        .snapshot()
        .ok()
        .map(|snap| {
            snap.sessions.iter().any(|s| {
                s.status != crate::agents::model::AgentStatus::Disconnected
                    && s.workspace_path
                        .as_deref()
                        .map(norm_space_path)
                        .is_some_and(|w| w == norm_target)
            })
        })
        .unwrap_or(false);
    if already_live && kind != "terminal" {
        return;
    }

    let folder_name = dir
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "Space".to_string());

    let wt_res = match kind {
        "claude" => std::process::Command::new("wt.exe")
            .args([
                "-w",
                "0",
                "nt",
                "--title",
                &format!("{folder_name} · Claude"),
                "-d",
                folder,
                "cmd",
                "/k",
                "claude --continue || claude",
            ])
            .spawn(),
        "codex" => std::process::Command::new("wt.exe")
            .args([
                "-w",
                "0",
                "nt",
                "--title",
                &format!("{folder_name} · Codex"),
                "-d",
                folder,
                "cmd",
                "/k",
                "codex",
            ])
            .spawn(),
        _ => std::process::Command::new("wt.exe")
            .args(["-w", "0", "nt", "--title", &folder_name, "-d", folder])
            .spawn(),
    };

    if wt_res.is_err() {
        let _ = std::process::Command::new("cmd.exe")
            .args(["/c", "start", "", "/D", folder, "cmd.exe"])
            .spawn();
    }
}

#[tauri::command]
pub async fn create_project_space(
    folder_path: String,
    custom_name: Option<String>,
    auto_resume_agent: Option<String>,
    slot: Option<u8>,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<WorkLayoutFile, String> {
    let state_arc = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let settings = state_arc
            .settings
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone();
        let file = crate::settings::layouts::create_project_space(
            &state_arc.app_data_dir,
            &settings,
            &folder_path,
            custom_name.as_deref(),
            auto_resume_agent.as_deref(),
            slot,
        )?;
        publish_work_layout(&app, &file);
        Ok(file)
    })
    .await
    .map_err(|err| format!("Proje alanı oluşturma hatası: {err}"))?
}

#[tauri::command]
pub async fn get_spaces_meta(
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<SpaceLiveMeta>, String> {
    let state_arc = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let settings = state_arc
            .settings
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone();
        let file = load_layouts(&state_arc.app_data_dir, &settings);
        let agent_snap = state_arc.agent_store.snapshot().unwrap_or_default();
        let active_ports: Vec<(u16, String)> = state_arc
            .telemetry
            .read()
            .ok()
            .map(|t| {
                t.ports
                    .ports
                    .iter()
                    .map(|p| (p.port, p.process_name.to_ascii_lowercase()))
                    .collect()
            })
            .unwrap_or_default();

        let mut out = Vec::with_capacity(file.layouts.len());
        for layout in &file.layouts {
            let ws = layout
                .tracked_git_repo
                .clone()
                .unwrap_or_default();
            let ws_norm = norm_space_path(&ws);

            let (git_branch, git_dirty) = if !ws.trim().is_empty() {
                let g = crate::widgets::git::probe_git_workspace(&ws);
                if g.is_git_repo {
                    (Some(g.branch), g.dirty_count)
                } else {
                    (None, 0)
                }
            } else {
                (None, 0)
            };

            let mut waiting_count = 0usize;
            let mut working_count = 0usize;
            let mut done_count = 0usize;
            let mut error_count = 0usize;
            let mut agent_count = 0usize;

            if !ws_norm.is_empty() {
                for s in &agent_snap.sessions {
                    if s.status == crate::agents::model::AgentStatus::Disconnected {
                        continue;
                    }
                    let matches = s
                        .workspace_path
                        .as_deref()
                        .map(norm_space_path)
                        .is_some_and(|w| w == ws_norm);
                    if matches {
                        agent_count += 1;
                        match s.status {
                            crate::agents::model::AgentStatus::NeedsApproval => waiting_count += 1,
                            crate::agents::model::AgentStatus::Error => error_count += 1,
                            crate::agents::model::AgentStatus::Working => working_count += 1,
                            crate::agents::model::AgentStatus::Done => done_count += 1,
                            _ => {}
                        }
                    }
                }
            }

            let rollup_status = if waiting_count > 0 {
                "needs_approval"
            } else if error_count > 0 {
                "error"
            } else if working_count > 0 {
                "working"
            } else if done_count > 0 {
                "done"
            } else {
                "idle"
            }
            .to_string();

            // Surface up to 3 active dev ports on active/repo spaces
            let ports: Vec<u16> = if !ws_norm.is_empty() && file.active_id == layout.id {
                active_ports.iter().take(3).map(|(p, _)| *p).collect()
            } else {
                Vec::new()
            };

            out.push(SpaceLiveMeta {
                layout_id: layout.id.clone(),
                workspace_path: ws,
                git_branch,
                git_dirty,
                ports,
                agent_count,
                rollup_status,
                waiting_count,
                working_count,
                done_count,
                custom_meta: layout.space_meta.clone(),
            });
        }

        Ok(out)
    })
    .await
    .map_err(|err| format!("Space meta görevi başarısız: {err}"))?
}

#[tauri::command]
pub async fn acknowledge_space_done(
    workspace_path: String,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<bool, String> {
    let state_arc = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(snap) = state_arc
            .agent_store
            .acknowledge_done_for_workspace(&workspace_path)?
        {
            crate::events::emit_agents_updated(&app, &snap);
            return Ok(true);
        }
        Ok(false)
    })
    .await
    .map_err(|err| format!("Focus-to-Clear hatası: {err}"))?
}

#[tauri::command]
pub async fn local_ai_desktop_context(
    state: State<'_, Arc<AppState>>,
) -> Result<crate::integrations::local_ai::DesktopAiContext, String> {
    let state_arc = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let clipboard_text = crate::integrations::local_ai::read_clipboard_text(4000);
        let clipboard_chars = clipboard_text.chars().count();
        let clipboard_preview: String = clipboard_text
            .replace(['\r', '\n'], " ")
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .chars()
            .take(64)
            .collect();

        // Find the most recent active non-Veliq window
        let (active_app_name, active_window_title) = state_arc
            .registry
            .read()
            .ok()
            .and_then(|reg| {
                reg.windows
                    .iter()
                    .find(|w| w.is_active && w.pid != state_arc.exclude_pid)
                    .or_else(|| {
                        reg.windows
                            .iter()
                            .find(|w| !w.is_minimized && w.pid != state_arc.exclude_pid)
                    })
                    .map(|w| (w.app_name.clone(), w.title.clone()))
            })
            .unwrap_or_default();

        // Resolve active project workspace from active Space -> tracked_git_repo -> latest agent project
        let settings = state_arc
            .settings
            .read()
            .unwrap_or_else(|p| p.into_inner())
            .clone();
        let layouts = load_layouts(&state_arc.app_data_dir, &settings);
        let agent_snap = state_arc.agent_store.snapshot().unwrap_or_default();

        let workspace_path = layouts
            .layouts
            .iter()
            .find(|l| l.id == layouts.active_id)
            .and_then(|l| l.tracked_git_repo.clone())
            .filter(|s| !s.trim().is_empty())
            .or_else(|| {
                let r = settings.tracked_git_repo.trim();
                (!r.is_empty()).then(|| r.to_string())
            })
            .or_else(|| {
                agent_snap
                    .sessions
                    .iter()
                    .find(|s| s.status != crate::agents::model::AgentStatus::Disconnected)
                    .and_then(|s| s.workspace_path.clone())
            })
            .unwrap_or_default();

        let project_name = if !workspace_path.trim().is_empty() {
            crate::agents::adapters::project_name_from_workspace(&workspace_path)
        } else {
            String::new()
        };

        let (git_branch, git_dirty, git_summary) =
            crate::integrations::local_ai::build_git_diff_summary(&workspace_path);

        let active_ports: Vec<u16> = state_arc
            .telemetry
            .read()
            .ok()
            .map(|t| t.ports.ports.iter().take(6).map(|p| p.port).collect())
            .unwrap_or_default();

        let agent_summary = agent_snap
            .sessions
            .iter()
            .filter(|s| s.status != crate::agents::model::AgentStatus::Disconnected)
            .take(5)
            .map(|s| {
                format!(
                    "- {} ({}): {}",
                    s.provider,
                    s.status.as_str(),
                    s.current_task
                        .as_deref()
                        .or(s.project_name.as_deref())
                        .unwrap_or("active")
                )
            })
            .collect::<Vec<_>>()
            .join("\n");

        Ok(crate::integrations::local_ai::DesktopAiContext {
            clipboard_text,
            clipboard_preview,
            clipboard_chars,
            active_app_name,
            active_window_title,
            workspace_path,
            project_name,
            git_branch,
            git_dirty,
            git_summary,
            active_ports,
            agent_summary,
        })
    })
    .await
    .map_err(|err| format!("Desktop context error: {err}"))?
}

#[tauri::command]
pub async fn local_ai_ecosystem_status(
) -> Vec<crate::integrations::local_ai::EcosystemAppStatus> {
    tokio::task::spawn_blocking(crate::integrations::local_ai::probe_ecosystem_apps)
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn local_ai_ecosystem_control(
    app_id: String,
    action: String,
) -> Result<Vec<crate::integrations::local_ai::EcosystemAppStatus>, String> {
    tokio::task::spawn_blocking(move || {
        crate::integrations::local_ai::control_ecosystem_app(&app_id, &action)
    })
    .await
    .map_err(|e| format!("Ecosystem task error: {e}"))?
}

#[tauri::command]
pub async fn local_ai_docs_delete(doc_id: i64) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        crate::integrations::local_ai::delete_picodocs_document(doc_id)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn local_ai_setup_status() -> Result<crate::integrations::local_ai::LocalAiSetupSnapshot, String> {
    tauri::async_runtime::spawn_blocking(crate::integrations::local_ai::probe_local_ai_setup)
        .await
        .map_err(|e| format!("Setup probe error: {e}"))
}

#[tauri::command]
pub async fn local_ai_install_target(app: AppHandle, target: String) -> Result<String, String> {
    let app_c = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::integrations::local_ai::install_local_ai_target(&app_c, &target)
    })
    .await
    .map_err(|e| format!("Install task error: {e}"))?
}

#[tauri::command]
pub fn local_ai_cancel_install() -> bool {
    crate::integrations::local_ai::cancel_local_ai_install()
}

#[tauri::command]
pub async fn sync_external_themes(
    preset_id: String,
) -> Result<crate::integrations::theme_sync::ThemeSyncReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::integrations::theme_sync::sync_external_themes(&preset_id)
    })
    .await
    .map_err(|e| format!("Theme sync task error: {e}"))?
}

#[tauri::command]
pub async fn list_dock_plugins(
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<crate::integrations::plugins::DockPluginState>, String> {
    let dir = state.app_data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::integrations::plugins::list_dock_plugins(&dir)
    })
    .await
    .map_err(|e| format!("Plugin list error: {e}"))
}

#[tauri::command]
pub async fn create_sample_plugin(
    template: String,
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<crate::integrations::plugins::DockPluginState>, String> {
    let dir = state.app_data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::integrations::plugins::create_sample_plugin(&dir, &template)
    })
    .await
    .map_err(|e| format!("Create plugin error: {e}"))?
}

#[tauri::command]
pub async fn delete_dock_plugin(
    plugin_id: String,
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<crate::integrations::plugins::DockPluginState>, String> {
    let dir = state.app_data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::integrations::plugins::delete_dock_plugin(&dir, &plugin_id)
    })
    .await
    .map_err(|e| format!("Delete plugin error: {e}"))?
}

#[tauri::command]
pub fn open_plugins_folder(state: State<'_, Arc<AppState>>) -> Result<(), String> {
    let dir = crate::integrations::plugins::plugins_root(&state.app_data_dir);
    let _ = std::fs::create_dir_all(&dir);
    std::process::Command::new("explorer.exe")
        .arg(&dir)
        .spawn()
        .map_err(|e| format!("Could not open plugins folder: {e}"))?;
    Ok(())
}

#[tauri::command]
pub async fn detect_note_destinations(
) -> Result<crate::integrations::smart_notes::DetectedNoteDestinations, String> {
    tauri::async_runtime::spawn_blocking(
        crate::integrations::smart_notes::detect_note_destinations,
    )
    .await
    .map_err(|e| format!("Note destination probe error: {e}"))
}

#[tauri::command]
pub async fn synthesize_and_export_voice_note(
    transcript: String,
    destination: String,
    target_dir: Option<String>,
    language: Option<String>,
    add_tasks: Option<bool>,
    also_onenote: Option<bool>,
    workspace_path: Option<String>,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<crate::integrations::smart_notes::SmartNoteExportResult, String> {
    if transcript.trim().is_empty() {
        return Err("Ses dökümü boş — önce bir ses kaydı alın.".to_string());
    }
    let data_dir = state.app_data_dir.clone();
    let store = Arc::clone(&state.agent_store);
    let app_c = app.clone();
    let lang = language.unwrap_or_else(|| "tr".to_string());
    let want_tasks = add_tasks.unwrap_or(true);
    let want_onenote = also_onenote.unwrap_or(false);
    let ws = workspace_path.unwrap_or_else(|| {
        crate::automations::default_veliq_inbox_root()
            .to_string_lossy()
            .to_string()
    });

    tauri::async_runtime::spawn_blocking(move || {
        let draft = crate::integrations::smart_notes::synthesize_smart_note(
            &transcript,
            &lang,
            "PicoVoice Live",
        );
        let emit_notes_fn = |notes: &[crate::widgets::notes::QuickNote]| {
            crate::events::emit_notes_updated(&app_c, notes);
        };
        let emit_agents_fn = |snap: crate::agents::model::AgentCenterSnapshot| {
            crate::events::emit_agents_updated(&app_c, &snap);
        };
        let mut res = crate::integrations::smart_notes::export_smart_note(
            &data_dir,
            &draft,
            &destination,
            target_dir.as_deref(),
            want_onenote,
            &emit_notes_fn,
        )?;
        if want_tasks && !draft.action_items.is_empty() {
            res.tasks_created = crate::automations::persist_tasks_to_veliq(
                &data_dir,
                &store,
                &ws,
                &draft.action_items,
                "veliq-smart-voice",
                &emit_agents_fn,
                &emit_notes_fn,
            );
        }
        Ok(res)
    })
    .await
    .map_err(|e| format!("Smart note synthesis error: {e}"))?
}

#[tauri::command]
pub fn get_automations_snapshot(
    state: State<'_, Arc<AppState>>,
) -> crate::automations::AutomationsSnapshot {
    state.automations.snapshot()
}

#[tauri::command]
pub fn update_automations_config(
    state: State<'_, Arc<AppState>>,
    config: crate::automations::AutomationsConfig,
) -> crate::automations::AutomationsSnapshot {
    state.automations.update_config(config)
}

#[tauri::command]
pub fn clear_automation_runs(
    state: State<'_, Arc<AppState>>,
) -> crate::automations::AutomationsSnapshot {
    state.automations.clear_runs()
}

#[tauri::command]
pub async fn run_morning_brief_now(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    speak_aloud: Option<bool>,
) -> Result<crate::automations::AutomationRunLog, String> {
    let mgr = Arc::clone(&state.automations);
    let store = Arc::clone(&state.agent_store);
    let hub = Arc::clone(&state.approval_hub);
    let settings_snapshot = state
        .settings
        .read()
        .map(|s| s.clone())
        .unwrap_or_default();
    let layouts = load_layouts(&state.app_data_dir, &settings_snapshot).layouts;
    let city = settings_snapshot.weather_city;
    let app_c = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::automations::execute_morning_brief(
            &mgr,
            &store,
            &hub,
            &layouts,
            &city,
            speak_aloud,
            &move |snap| {
                emit_agents_updated(&app_c, &snap);
            },
        )
    })
    .await
    .map_err(|e| format!("Morning brief task error: {e}"))
}

#[tauri::command]
pub async fn run_doc_analysis_file(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    file_path: String,
) -> Result<crate::automations::AutomationRunLog, String> {
    let trimmed = file_path.trim().to_string();
    if trimmed.is_empty() {
        return Err("Dosya yolu boş.".to_string());
    }
    let path = std::path::PathBuf::from(&trimmed);
    if !path.is_file() {
        return Err(format!("Dosya bulunamadı: {trimmed}"));
    }
    let mgr = Arc::clone(&state.automations);
    let store = Arc::clone(&state.agent_store);
    let hub = Arc::clone(&state.approval_hub);
    let app_c = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::automations::execute_doc_analysis(&mgr, &store, &hub, &path, &move |snap| {
            emit_agents_updated(&app_c, &snap);
        })
    })
    .await
    .map_err(|e| format!("Doc analysis task error: {e}"))
}

#[tauri::command]
pub async fn run_voice_to_tasks_file(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    file_path: String,
) -> Result<crate::automations::AutomationRunLog, String> {
    let trimmed = file_path.trim().to_string();
    if trimmed.is_empty() {
        return Err("Ses dosyası yolu boş.".to_string());
    }
    let path = std::path::PathBuf::from(&trimmed);
    if !path.is_file() {
        return Err(format!("Ses dosyası bulunamadı: {trimmed}"));
    }
    let mgr = Arc::clone(&state.automations);
    let store = Arc::clone(&state.agent_store);
    let hub = Arc::clone(&state.approval_hub);
    let app_c = app.clone();
    let app_n = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::automations::execute_voice_to_tasks(
            &mgr,
            &store,
            &hub,
            &path,
            &move |snap| {
                emit_agents_updated(&app_c, &snap);
            },
            &move |notes| {
                emit_notes_updated(&app_n, notes);
            },
        )
    })
    .await
    .map_err(|e| format!("Voice flow task error: {e}"))
}

#[tauri::command]
pub async fn test_hitl_approval_gate(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    title: Option<String>,
    command: Option<String>,
) -> Result<crate::automations::AutomationRunLog, String> {
    let mgr = Arc::clone(&state.automations);
    let store = Arc::clone(&state.agent_store);
    let hub = Arc::clone(&state.approval_hub);
    let title_s = title.unwrap_or_else(|| "VELIQ Automation Gate".to_string());
    let cmd_s = command.unwrap_or_else(|| "git push origin main".to_string());
    let app_c = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::automations::execute_hitl_gate_test(
            &mgr,
            &store,
            &hub,
            &title_s,
            &cmd_s,
            &move |snap| {
                emit_agents_updated(&app_c, &snap);
            },
        )
    })
    .await
    .map_err(|e| format!("HITL gate task error: {e}"))
}

#[tauri::command]
pub fn open_automation_folder(folder_path: String) -> Result<(), String> {
    let trimmed = folder_path.trim();
    if trimmed.is_empty() {
        return Err("Klasör yolu boş.".to_string());
    }
    let path = std::path::PathBuf::from(trimmed);
    let dir = if path.is_file() {
        path.parent().map(std::path::Path::to_path_buf).unwrap_or(path)
    } else {
        let _ = std::fs::create_dir_all(&path);
        path
    };
    std::process::Command::new("explorer.exe")
        .arg(&dir)
        .spawn()
        .map_err(|e| format!("Explorer açılamadı: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn quit_app(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    companion: State<'_, Arc<CompanionManager>>,
) {
    companion.stop();
    let app_handle = app.clone();
    if let Ok(mut guard) = state.tracker.lock() {
        if let Some(mut tracker) = guard.take() {
            tracker.stop();
        }
    }
    let _ = app.run_on_main_thread(move || {
        cleanup_main_runtime();
        app_handle.exit(0);
    });
}

pub fn is_safe_log_path(raw: &str, allowed_roots: &[std::path::PathBuf]) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.starts_with(r"\\") || trimmed.starts_with("//") {
        return false;
    }
    let path = std::path::Path::new(trimmed);
    if let Ok(meta) = std::fs::symlink_metadata(path) {
        if meta.file_type().is_symlink() || !meta.is_file() {
            return false;
        }
    } else {
        return false;
    }
    let Ok(canon) = path.canonicalize() else {
        return false;
    };
    if canon.display().to_string().starts_with(r"\\?\UNC\") {
        return false;
    }
    let ext_ok = canon
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("log") || e.eq_ignore_ascii_case("txt"));
    if !ext_ok {
        return false;
    }
    allowed_roots.iter().any(|root| {
        root.canonicalize()
            .map(|r| canon.starts_with(&r))
            .unwrap_or(false)
    })
}


#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadEntry {
    pub name: String,
    pub path: String,
    pub ext: String,
    pub size_bytes: u64,
    pub modified_ms: u64,
    pub is_dir: bool,
}

#[tauri::command]
pub fn list_recent_downloads(limit: Option<usize>) -> Vec<DownloadEntry> {
    let max_items = limit.unwrap_or(6).clamp(1, 24);
    let downloads_dir = std::env::var("USERPROFILE")
        .map(|p| std::path::PathBuf::from(p).join("Downloads"))
        .unwrap_or_default();
    let Ok(read_dir) = std::fs::read_dir(&downloads_dir) else {
        return Vec::new();
    };
    let mut entries = Vec::new();
    for item in read_dir.flatten() {
        let path = item.path();
        let name = item.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || name.eq_ignore_ascii_case("desktop.ini") || name.ends_with(".crdownload") || name.ends_with(".tmp") {
            continue;
        }
        let Ok(meta) = item.metadata() else {
            continue;
        };
        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        let is_dir = meta.is_dir();
        let ext = if is_dir {
            "folder".to_string()
        } else {
            path.extension()
                .map(|e| e.to_string_lossy().to_lowercase())
                .unwrap_or_default()
        };
        entries.push(DownloadEntry {
            name,
            path: path.to_string_lossy().to_string(),
            ext,
            size_bytes: if is_dir { 0 } else { meta.len() },
            modified_ms,
            is_dir,
        });
    }
    entries.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms));
    entries.truncate(max_items);
    entries
}

#[tauri::command]
pub fn open_file_path(path: String) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Empty path".to_string());
    }
    let target = if let Ok(profile) = std::env::var("USERPROFILE") {
        let base = std::path::PathBuf::from(profile);
        match trimmed.to_ascii_lowercase().as_str() {
            "downloads" => base.join("Downloads").to_string_lossy().to_string(),
            "desktop" => base.join("Desktop").to_string_lossy().to_string(),
            "documents" => base.join("Documents").to_string_lossy().to_string(),
            "home" => base.to_string_lossy().to_string(),
            _ => trimmed.to_string(),
        }
    } else {
        trimmed.to_string()
    };
    std::process::Command::new("cmd")
        .args(["/C", "start", "", &target])
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("Failed to open path: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn open_file_with_app(exe_path: String, file_path: String) -> Result<(), String> {
    open_files_with_app(exe_path, vec![file_path])
}

#[tauri::command]
pub fn open_files_with_app(exe_path: String, file_paths: Vec<String>) -> Result<(), String> {
    let exe = exe_path.trim();
    let cleaned: Vec<String> = file_paths
        .into_iter()
        .map(|p| p.trim().to_string())
        .filter(|p| !p.is_empty())
        .collect();
    if exe.is_empty() || cleaned.is_empty() {
        return Err("Missing exe or file path".to_string());
    }
    let exe_lower = exe.to_lowercase();
    if exe_lower.ends_with("\\explorer.exe") || exe_lower == "explorer.exe" {
        let first = &cleaned[0];
        let mut cmd = std::process::Command::new("explorer.exe");
        if std::path::Path::new(first).is_dir() {
            cmd.arg(first);
        } else {
            cmd.arg(format!("/select,{first}"));
        }
        cmd.spawn()
            .map_err(|e| format!("Failed to open in Explorer: {e}"))?;
        return Ok(());
    }
    std::process::Command::new(exe)
        .args(&cleaned)
        .spawn()
        .map_err(|e| format!("Failed to launch app with file: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn spring_load_window(hwnd: isize) -> bool {
    activation::spring_load_window(hwnd)
}

#[tauri::command]
pub fn system_power_action(action: String) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    match action.as_str() {
        "lock" => {
            std::process::Command::new("rundll32.exe")
                .args(["user32.dll,LockWorkStation"])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| format!("Lock failed: {e}"))?;
            Ok(())
        }
        "sleep" => {
            std::process::Command::new("rundll32.exe")
                .args(["powrprof.dll,SetSuspendState", "0,1,0"])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| format!("Sleep failed: {e}"))?;
            Ok(())
        }
        "downloads" => open_file_path("downloads".to_string()),
        _ => Err(format!("Unsupported power action: {action}")),
    }
}


#[tauri::command]
pub fn switch_virtual_desktop(action: String) -> Result<(), String> {
    crate::widgets::system::switch_virtual_desktop(&action)
}

#[tauri::command]
pub async fn get_power_status() -> Result<crate::widgets::power::PowerStatusSnapshot, String> {
    tauri::async_runtime::spawn_blocking(crate::widgets::power::get_power_status)
        .await
        .map_err(|e| format!("Failed to read power status: {e}"))
}

#[tauri::command]
pub async fn set_power_profile(
    profile: String,
    app: AppHandle,
) -> Result<crate::widgets::power::PowerStatusSnapshot, String> {
    use tauri::Emitter;
    let snap = tauri::async_runtime::spawn_blocking(move || {
        crate::widgets::power::set_power_profile(&profile)
    })
    .await
    .map_err(|e| format!("Power profile task failed: {e}"))??;
    let _ = app.emit("dock://power-updated", &snap);
    Ok(snap)
}

#[tauri::command]
pub fn set_caffeine(
    enabled: bool,
    duration_minutes: Option<u32>,
    app: AppHandle,
) -> crate::widgets::power::PowerStatusSnapshot {
    use tauri::Emitter;
    let snap = crate::widgets::power::set_caffeine(enabled, duration_minutes);
    let _ = app.emit("dock://power-updated", &snap);
    snap
}

#[tauri::command]
pub async fn set_night_light(
    enabled: bool,
    kelvin: u32,
    app: AppHandle,
) -> Result<crate::widgets::power::PowerStatusSnapshot, String> {
    use tauri::Emitter;
    let snap = tauri::async_runtime::spawn_blocking(move || {
        crate::widgets::power::set_night_light(enabled, kelvin)
    })
    .await
    .map_err(|e| format!("Night light task failed: {e}"))??;
    let _ = app.emit("dock://power-updated", &snap);
    Ok(snap)
}

#[tauri::command]
pub fn set_charge_guard(
    enabled: bool,
    app: AppHandle,
) -> crate::widgets::power::PowerStatusSnapshot {
    use tauri::Emitter;
    let snap = crate::widgets::power::set_charge_guard(enabled);
    let _ = app.emit("dock://power-updated", &snap);
    snap
}

#[tauri::command]
pub async fn get_global_theme_status(
    state: State<'_, Arc<AppState>>,
) -> Result<crate::integrations::theme_sync::GlobalThemeStatus, String> {
    let dir = state.app_data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::integrations::theme_sync::get_global_theme_status(&dir)
    })
    .await
    .map_err(|e| format!("Failed reading global theme status: {e}"))
}

#[tauri::command]
pub async fn sync_global_themes(
    preset_id: String,
    options: crate::integrations::theme_sync::GlobalThemeSyncOptions,
    state: State<'_, Arc<AppState>>,
) -> Result<crate::integrations::theme_sync::ThemeSyncReport, String> {
    let dir = state.app_data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::integrations::theme_sync::sync_global_themes(&preset_id, &options, &dir)
    })
    .await
    .map_err(|e| format!("Global theme sync failed: {e}"))?
}

#[tauri::command]
pub async fn restore_global_themes(
    state: State<'_, Arc<AppState>>,
) -> Result<crate::integrations::theme_sync::ThemeSyncReport, String> {
    let dir = state.app_data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::integrations::theme_sync::restore_global_themes(&dir)
    })
    .await
    .map_err(|e| format!("Global theme restore failed: {e}"))?
}

#[tauri::command]
pub async fn kill_process_by_exe(
    exe_name: String,
    state: State<'_, Arc<AppState>>,
) -> Result<u32, String> {
    let exclude = state.exclude_pid;
    tauri::async_runtime::spawn_blocking(move || {
        crate::widgets::system::terminate_process_by_exe(&exe_name, exclude)
    })
    .await
    .map_err(|e| format!("Terminate process failed: {e}"))?
}

#[tauri::command]
pub fn list_folder_entries(folder: String, limit: Option<usize>) -> Vec<DownloadEntry> {
    let max_items = limit.unwrap_or(20).clamp(1, 50);
    let trimmed = folder.trim();
    let dir = if let Ok(profile) = std::env::var("USERPROFILE") {
        let base = std::path::PathBuf::from(profile);
        match trimmed.to_ascii_lowercase().as_str() {
            "downloads" | "" => base.join("Downloads"),
            "desktop" => base.join("Desktop"),
            "documents" => base.join("Documents"),
            "home" => base,
            _ => std::path::PathBuf::from(trimmed),
        }
    } else {
        std::path::PathBuf::from(trimmed)
    };
    let Ok(read_dir) = std::fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut entries = Vec::new();
    for item in read_dir.flatten() {
        let path = item.path();
        let name = item.file_name().to_string_lossy().to_string();
        if name.starts_with('.')
            || name.eq_ignore_ascii_case("desktop.ini")
            || name.eq_ignore_ascii_case("thumbs.db")
            || name.ends_with(".crdownload")
            || name.ends_with(".tmp")
        {
            continue;
        }
        let Ok(meta) = item.metadata() else {
            continue;
        };
        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        let is_dir = meta.is_dir();
        let ext = if is_dir {
            "folder".to_string()
        } else {
            path.extension()
                .map(|e| e.to_string_lossy().to_lowercase())
                .unwrap_or_default()
        };
        entries.push(DownloadEntry {
            name,
            path: path.to_string_lossy().to_string(),
            ext,
            size_bytes: if is_dir { 0 } else { meta.len() },
            modified_ms,
            is_dir,
        });
    }
    entries.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms));
    entries.truncate(max_items);
    entries
}

#[tauri::command]
pub fn reveal_file_in_explorer(path: String) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Empty path".to_string());
    }
    let mut cmd = std::process::Command::new("explorer.exe");
    if std::path::Path::new(trimmed).is_dir() {
        cmd.arg(trimmed);
    } else {
        cmd.arg(format!("/select,{trimmed}"));
    }
    cmd.spawn()
        .map_err(|e| format!("Failed to reveal in Explorer: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn get_clipboard_history() -> crate::widgets::clipboard::ClipboardSnapshot {
    crate::widgets::clipboard::get_clipboard_history()
}

#[tauri::command]
pub fn copy_clipboard_item(
    id: String,
    app: AppHandle,
) -> Result<crate::widgets::clipboard::ClipboardSnapshot, String> {
    use tauri::Emitter;
    let snap = crate::widgets::clipboard::copy_clipboard_item(&id)?;
    let _ = app.emit("dock://clipboard-updated", &snap);
    Ok(snap)
}

#[tauri::command]
pub fn toggle_pin_clipboard_item(
    id: String,
    app: AppHandle,
) -> crate::widgets::clipboard::ClipboardSnapshot {
    use tauri::Emitter;
    let snap = crate::widgets::clipboard::toggle_pin_clipboard_item(&id);
    let _ = app.emit("dock://clipboard-updated", &snap);
    snap
}

#[tauri::command]
pub fn delete_clipboard_item(
    id: String,
    app: AppHandle,
) -> crate::widgets::clipboard::ClipboardSnapshot {
    use tauri::Emitter;
    let snap = crate::widgets::clipboard::delete_clipboard_item(&id);
    let _ = app.emit("dock://clipboard-updated", &snap);
    snap
}

#[tauri::command]
pub fn clear_clipboard_history(
    include_pinned: Option<bool>,
    app: AppHandle,
) -> crate::widgets::clipboard::ClipboardSnapshot {
    use tauri::Emitter;
    let snap = crate::widgets::clipboard::clear_clipboard_history(include_pinned.unwrap_or(false));
    let _ = app.emit("dock://clipboard-updated", &snap);
    snap
}

#[tauri::command]
pub fn set_clipboard_paused(
    paused: bool,
    app: AppHandle,
) -> crate::widgets::clipboard::ClipboardSnapshot {
    use tauri::Emitter;
    let snap = crate::widgets::clipboard::set_clipboard_paused(paused);
    let _ = app.emit("dock://clipboard-updated", &snap);
    snap
}

#[tauri::command]
pub fn tile_active_window(mode: String, state: State<'_, Arc<AppState>>) -> bool {
    activation::tile_last_user_window(&mode, state.exclude_pid)
}

#[tauri::command]
pub fn trigger_screen_snip() -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    std::process::Command::new("cmd")
        .args(["/C", "start", "", "ms-screenclip:"])
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("Failed to launch screen snip: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn list_community_themes(
    state: State<'_, Arc<AppState>>,
) -> Vec<crate::integrations::community_themes::CommunityThemeManifest> {
    crate::integrations::community_themes::list_community_themes(&state.app_data_dir)
}

#[tauri::command]
pub fn import_community_theme(
    app: AppHandle,
    raw_json: String,
    state: State<'_, Arc<AppState>>,
) -> Result<crate::integrations::community_themes::CommunityThemeManifest, String> {
    use tauri::Emitter;
    let manifest = crate::integrations::community_themes::import_community_theme_json(
        &state.app_data_dir,
        &raw_json,
    )?;
    let _ = app.emit("veliq://themes-changed", &manifest.id);
    Ok(manifest)
}

#[tauri::command]
pub fn delete_community_theme(
    app: AppHandle,
    id: String,
    state: State<'_, Arc<AppState>>,
) -> Result<(), String> {
    use tauri::Emitter;
    crate::integrations::community_themes::delete_community_theme(&state.app_data_dir, &id)?;
    let _ = app.emit("veliq://themes-changed", &id);
    Ok(())
}

#[tauri::command]
pub fn open_themes_folder(state: State<'_, Arc<AppState>>) -> Result<(), String> {
    let dir = crate::integrations::community_themes::ensure_themes_readme(&state.app_data_dir);
    std::process::Command::new("explorer.exe")
        .arg(dir)
        .spawn()
        .map_err(|e| format!("Failed to open themes folder: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn get_debloat_status(
    state: State<'_, Arc<AppState>>,
) -> crate::widgets::debloat::DebloatSnapshot {
    crate::widgets::debloat::get_debloat_status(&state.app_data_dir)
}

#[tauri::command]
pub fn set_debloat_tweak(
    id: String,
    enabled: bool,
    state: State<'_, Arc<AppState>>,
) -> Result<crate::widgets::debloat::DebloatSnapshot, String> {
    crate::widgets::debloat::set_debloat_tweak(&state.app_data_dir, &id, enabled)
}

#[tauri::command]
pub fn apply_dev_debloat_profile(
    state: State<'_, Arc<AppState>>,
) -> Result<crate::widgets::debloat::DebloatSnapshot, String> {
    crate::widgets::debloat::apply_dev_debloat_profile(&state.app_data_dir)
}

#[tauri::command]
pub fn restore_all_debloat_defaults(
    state: State<'_, Arc<AppState>>,
) -> Result<crate::widgets::debloat::DebloatSnapshot, String> {
    crate::widgets::debloat::restore_all_debloat_defaults(&state.app_data_dir)
}

#[tauri::command]
pub async fn list_directory_detailed(
    path: Option<String>,
    show_hidden: Option<bool>,
) -> Result<crate::widgets::files::DirectoryListing, String> {
    let hidden = show_hidden.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || {
        crate::widgets::files::list_directory_detailed(path, hidden)
    })
    .await
    .map_err(|e| format!("Directory listing task failed: {e}"))?
}

#[tauri::command]
pub async fn read_file_preview(
    path: String,
) -> Result<crate::widgets::files::FilePreviewResult, String> {
    tauri::async_runtime::spawn_blocking(move || crate::widgets::files::read_file_preview(&path))
        .await
        .map_err(|e| format!("Preview task failed: {e}"))?
}

#[tauri::command]
pub fn create_directory_at(parent: String, name: String) -> Result<String, String> {
    crate::widgets::files::create_directory_at(&parent, &name)
}

#[tauri::command]
pub fn open_path_default(path: String) -> Result<(), String> {
    crate::widgets::files::open_path_default(&path)
}

#[tauri::command]
pub fn open_path_in_tool(path: String, tool: String) -> Result<(), String> {
    crate::widgets::files::open_path_in_tool(&path, &tool)
}

#[tauri::command]
pub async fn list_installed_apps() -> Vec<crate::widgets::os_shell::InstalledAppEntry> {
    tauri::async_runtime::spawn_blocking(crate::widgets::os_shell::list_installed_apps)
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub fn launch_installed_app(path: String) -> Result<(), String> {
    crate::widgets::os_shell::launch_installed_app(&path)
}

#[tauri::command]
pub fn run_power_action(action: String) -> Result<(), String> {
    crate::widgets::os_shell::run_power_action(&action)
}

#[tauri::command]
pub async fn activate_veliq_os_mode(
    theme_id: Option<String>,
    hide_desktop_icons: Option<bool>,
    apply_debloat: Option<bool>,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<DockSettings, String> {
    let chosen = theme_id
        .unwrap_or_else(|| "tokyo-night".to_string())
        .trim()
        .to_string();
    let hide_icons = hide_desktop_icons.unwrap_or(true);
    let do_debloat = apply_debloat.unwrap_or(true);
    let app_data_dir = state.app_data_dir.clone();

    let is_community = crate::integrations::community_themes::find_community_theme(
        &app_data_dir,
        &chosen,
    );

    let updated = {
        let mut guard = state
            .settings
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        guard.veliq_os_mode = true;
        guard.show_desktop_hud = true;
        guard.show_top_bar = true;
        guard.mode = "replacement".to_string();
        guard.studio_surface = "nocturne".to_string();
        guard.sync_windows_accent = true;
        guard.sync_wallpaper_theme = true;
        guard.sync_terminal_theme = true;
        guard.sync_editor_theme = true;
        guard.auto_sync_global_theme = true;
        guard.global_tiling_hotkeys = true;
        guard.intercept_win_key = true;
        guard.sync_windhawk_bridge = true;
        if let Some(ref cm) = is_community {
            guard.theme = "dark-glass".to_string();
            guard.active_community_theme = Some(cm.id.clone());
            guard.accent_color = Some(cm.accent_hex.clone());
        } else {
            guard.active_community_theme = None;
            guard.theme = if chosen == "quarz-obsidian" {
                "dark-glass".to_string()
            } else {
                chosen.clone()
            };
        }
        guard.clone()
    };

    let updated = state
        .inner()
        .persist_and_broadcast_settings(&app, updated.sanitized(), false)?;
    crate::windows::shell_hooks::set_shell_intercept_flags(
        updated.intercept_win_key,
        updated.intercept_win_e,
    );

    let opts = crate::integrations::theme_sync::GlobalThemeSyncOptions {
        windows_accent: true,
        wallpaper: true,
        terminal: true,
        editors: true,
        windhawk_bridge: updated.sync_windhawk_bridge,
        browser: updated.sync_browser_theme,
        starship: updated.sync_starship_prompt,
    };

    let preset_clone = chosen.clone();
    let dir_clone = app_data_dir.clone();
    let _ = tauri::async_runtime::spawn_blocking(move || {
        let _ = crate::integrations::theme_sync::sync_global_themes(
            &preset_clone,
            &opts,
            &dir_clone,
        );
        if do_debloat {
            let _ = crate::widgets::debloat::apply_dev_debloat_profile(&dir_clone);
        }
        if hide_icons {
            let _ = crate::widgets::debloat::set_debloat_tweak(
                &dir_clone,
                "hide_desktop_icons",
                true,
            );
        }
    })
    .await;

    Ok(updated)
}

#[tauri::command]
pub async fn restore_windows_mode(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<DockSettings, String> {
    // Disable tiler FIRST so no WinEvent can re-apply chrome during restore
    crate::windows::tiler::configure(false, 10, false, false);
    crate::dock::controller::close_sway_osd(&app);

    let dir_clone = state.app_data_dir.clone();
    let _ = tauri::async_runtime::spawn_blocking(move || {
        crate::windows::tiler::restore_all_on_exit();
        let _ = crate::integrations::theme_sync::restore_global_themes(&dir_clone);
        let _ = crate::widgets::debloat::restore_all_debloat_defaults(&dir_clone);
    })
    .await;

    let mut next = state
        .settings
        .read()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone();
    next.veliq_os_mode = false;
    next.show_desktop_hud = false;
    next.auto_tiling = false;
    next.minimal_bar_mode = false;
    next.hide_bottom_dock = false;
    next.active_window_border = false;
    next.sharp_window_corners = false;
    next.mode = "standard".to_string();
    next.intercept_win_key = false;
    next.intercept_win_e = false;
    next.active_community_theme = None;
    next.theme = "dark-glass".to_string();

    let updated = state
        .inner()
        .persist_and_broadcast_settings(&app, next.sanitized(), false)?;
    crate::windows::shell_hooks::set_shell_intercept_flags(
        updated.intercept_win_key,
        updated.intercept_win_e,
    );
    {
        use tauri::Emitter;
        let _ = app.emit("veliq://workspaces-updated", &crate::windows::tiler::snapshot());
    }
    Ok(updated)
}

pub fn toggle_os_launcher_from_hook(app: &AppHandle, state: &Arc<AppState>) {
    use tauri::Emitter;
    let next_panel = {
        let mut ds = state
            .dock_state
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let next = if ds.panel_state.kind == "os-launcher" {
            PanelState {
                kind: "none".to_string(),
                popover_id: None,
                context_app_key: None,
                source_label: "topbar".to_string(),
            }
        } else {
            PanelState {
                kind: "os-launcher".to_string(),
                popover_id: None,
                context_app_key: None,
                source_label: "topbar".to_string(),
            }
        };
        ds.panel_state = next.clone();
        ds.panel_shown_at = None;
        ds.panel_anchor_x = None;
        ds.panel_anchor_y = None;
        if next.kind != "none" {
            ds.panel_opened_at = Some(std::time::Instant::now());
            ds.panel_closed_at = None;
        } else {
            ds.panel_opened_at = None;
            ds.panel_closed_at = Some((std::time::Instant::now(), "os-launcher".to_string(), None));
        }
        next
    };
    let _ = app.emit("dock://panel-changed", &next_panel);
    state.sync_dock_window(app);
}

pub fn open_veliq_files_window_from_hook(app: &AppHandle, _state: &Arc<AppState>) {
    spawn_or_focus_veliq_files(app.clone(), None);
}

fn spawn_or_focus_veliq_files(app: AppHandle, initial_path: Option<String>) {
    use tauri::{Emitter, WebviewUrl, WebviewWindowBuilder};
    if let Some(existing) = app.get_webview_window("veliq-files") {
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        if let Some(p) = initial_path {
            let _ = existing.emit("veliq-files://navigate", p);
        }
        return;
    }
    std::thread::spawn(move || {
        if let Ok(win) = WebviewWindowBuilder::new(
            &app,
            "veliq-files",
            WebviewUrl::App("index.html?panel=veliq-files".into()),
        )
        .title("Files")
        .decorations(false)
        .transparent(true)
        .resizable(true)
        .always_on_top(false)
        .skip_taskbar(false)
        .inner_size(1060.0, 680.0)
        .min_inner_size(740.0, 480.0)
        .center()
        .build()
        {
            if let Some(p) = initial_path {
                std::thread::sleep(std::time::Duration::from_millis(350));
                let _ = win.emit("veliq-files://navigate", p);
            }
        }
    });
}

#[tauri::command]
pub fn open_veliq_files_window(path: Option<String>, app: AppHandle) -> Result<(), String> {
    spawn_or_focus_veliq_files(app, path);
    Ok(())
}

#[tauri::command]
pub fn rename_entry(path: String, new_name: String) -> Result<String, String> {
    crate::widgets::files::rename_entry(&path, &new_name)
}

#[tauri::command]
pub async fn delete_to_trash(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || crate::widgets::files::delete_to_trash(&path))
        .await
        .map_err(|e| format!("Trash task failed: {e}"))?
}

#[tauri::command]
pub async fn copy_or_move_entry(
    src_path: String,
    dest_dir: String,
    is_move: bool,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::widgets::files::copy_or_move_entry(&src_path, &dest_dir, is_move)
    })
    .await
    .map_err(|e| format!("Copy/move task failed: {e}"))?
}

#[tauri::command]
pub async fn get_windhawk_status(
    state: State<'_, Arc<AppState>>,
) -> Result<crate::integrations::windhawk_engine::WindhawkEngineStatus, String> {
    let dir = state.app_data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::integrations::windhawk_engine::get_windhawk_status(&dir)
    })
    .await
    .map_err(|e| format!("Windhawk status task failed: {e}"))
}

#[tauri::command]
pub fn install_windhawk() -> Result<(), String> {
    crate::integrations::windhawk_engine::launch_windhawk_winget_install()
}

#[tauri::command]
pub fn open_windhawk_mods() -> Result<(), String> {
    crate::integrations::windhawk_engine::open_windhawk_mod_pages()
}

#[tauri::command]
pub fn apply_windhawk_live_theme(
    preset_id: String,
    state: State<'_, Arc<AppState>>,
) -> Result<String, String> {
    let reg_path = crate::integrations::theme_sync::write_windhawk_bundle_for_preset(
        &preset_id,
        &state.app_data_dir,
    )?;
    crate::integrations::windhawk_engine::apply_windhawk_registry_elevated(&reg_path)?;
    Ok(format!(
        "Applied live Windhawk XAML theme for '{}' (Explorer + Start + Notification Center).",
        preset_id
    ))
}

#[tauri::command]
pub fn get_workspace_snapshot() -> crate::windows::tiler::WorkspaceSnapshot {
    crate::windows::tiler::snapshot()
}

#[tauri::command]
pub async fn switch_tiler_workspace(
    workspace: u8,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<crate::windows::tiler::WorkspaceSnapshot, String> {
    let state_arc = Arc::clone(state.inner());
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let wins = {
            let reg = state_arc.registry.read().unwrap_or_else(|p| p.into_inner());
            reg.windows.clone()
        };
        let snap = crate::windows::tiler::switch_workspace(workspace, &wins);
        if let Ok(guard) = state_arc.tracker.lock() {
            if let Some(t) = guard.as_ref() {
                t.trigger_refresh();
            }
        }
        use tauri::Emitter;
        let _ = app_clone.emit("veliq://workspaces-updated", &snap);
        crate::dock::controller::show_sway_osd(
            &app_clone,
            format!("WS {}", snap.active),
            format!("{} window(s)", snap.counts[(snap.active.saturating_sub(1)) as usize]),
            None,
        );
        snap
    })
    .await
    .map_err(|e| format!("Switch workspace failed: {e}"))
}

#[tauri::command]
pub async fn move_active_to_workspace(
    workspace: u8,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<crate::windows::tiler::WorkspaceSnapshot, String> {
    let state_arc = Arc::clone(state.inner());
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let (target, wins) = {
            let reg = state_arc.registry.read().unwrap_or_else(|p| p.into_inner());
            (reg.last_user_hwnd, reg.windows.clone())
        };
        let snap = if let Some(ah) = target {
            let s = crate::windows::tiler::move_window_to_workspace(ah, workspace);
            crate::windows::tiler::reconcile_windows(&wins, None, true);
            s
        } else {
            crate::windows::tiler::snapshot()
        };
        if let Ok(guard) = state_arc.tracker.lock() {
            if let Some(t) = guard.as_ref() {
                t.trigger_refresh();
            }
        }
        use tauri::Emitter;
        let _ = app_clone.emit("veliq://workspaces-updated", &snap);
        crate::dock::controller::show_sway_osd(
            &app_clone,
            format!("-> WS {}", workspace.clamp(1, 5)),
            "Moved window",
            None,
        );
        snap
    })
    .await
    .map_err(|e| format!("Move window to workspace failed: {e}"))
}

#[tauri::command]
pub async fn retile_now(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<crate::windows::tiler::WorkspaceSnapshot, String> {
    let state_arc = Arc::clone(state.inner());
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let (wins, target) = {
            let reg = state_arc.registry.read().unwrap_or_else(|p| p.into_inner());
            (reg.windows.clone(), reg.last_user_hwnd)
        };
        let snap = crate::windows::tiler::reconcile_windows(&wins, target, true);
        use tauri::Emitter;
        let _ = app_clone.emit("veliq://workspaces-updated", &snap);
        snap
    })
    .await
    .map_err(|e| format!("Retile failed: {e}"))
}

#[tauri::command]
pub async fn toggle_active_float(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<crate::windows::tiler::WorkspaceSnapshot, String> {
    let state_arc = Arc::clone(state.inner());
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let (wins, target) = {
            let reg = state_arc.registry.read().unwrap_or_else(|p| p.into_inner());
            (reg.windows.clone(), reg.last_user_hwnd)
        };
        let (is_float, snap) = if let Some(ah) = target {
            crate::windows::tiler::toggle_float_window(ah, &wins)
        } else {
            (false, crate::windows::tiler::snapshot())
        };
        use tauri::Emitter;
        let _ = app_clone.emit("veliq://workspaces-updated", &snap);
        crate::dock::controller::show_sway_osd(
            &app_clone,
            if is_float { "FLOAT" } else { "TILED" },
            "Active window",
            None,
        );
        snap
    })
    .await
    .map_err(|e| format!("Toggle float failed: {e}"))
}

#[tauri::command]
pub async fn swap_active_master(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<crate::windows::tiler::WorkspaceSnapshot, String> {
    let state_arc = Arc::clone(state.inner());
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let (wins, target) = {
            let reg = state_arc.registry.read().unwrap_or_else(|p| p.into_inner());
            (reg.windows.clone(), reg.last_user_hwnd)
        };
        let snap = if let Some(ah) = target {
            crate::windows::tiler::swap_with_master(ah, &wins)
        } else {
            crate::windows::tiler::snapshot()
        };
        use tauri::Emitter;
        let _ = app_clone.emit("veliq://workspaces-updated", &snap);
        crate::dock::controller::show_sway_osd(&app_clone, "MASTER", "Swapped primary pane", None);
        snap
    })
    .await
    .map_err(|e| format!("Swap master failed: {e}"))
}

#[tauri::command]
pub async fn list_dev_stack_tools() -> Vec<crate::integrations::dotfiles::DevStackTool> {
    tauri::async_runtime::spawn_blocking(crate::integrations::dotfiles::list_dev_stack_tools)
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub fn install_dev_stack_tool(tool_id: String) -> Result<String, String> {
    crate::integrations::dotfiles::install_dev_stack_tool(&tool_id)
}

#[tauri::command]
pub fn export_dotfiles_json(state: State<'_, Arc<AppState>>) -> Result<String, String> {
    let settings = state
        .settings
        .read()
        .unwrap_or_else(|p| p.into_inner())
        .clone();
    crate::integrations::dotfiles::export_dotfiles_json(&state.app_data_dir, &settings)
}

#[tauri::command]
pub async fn import_dotfiles_json(
    raw_json: String,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<(DockSettings, usize), String> {
    let state_arc = Arc::clone(state.inner());
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let current = state_arc
            .settings
            .read()
            .unwrap_or_else(|p| p.into_inner())
            .clone();
        let (next, installed_themes) = crate::integrations::dotfiles::import_dotfiles_json(
            &state_arc.app_data_dir,
            &raw_json,
            &current,
        )?;
        let saved = state_arc.persist_and_broadcast_settings(&app_clone, next, false)?;
        if installed_themes > 0 {
            use tauri::Emitter;
            let _ = app_clone.emit("veliq://themes-changed", "dotfiles-import");
        }
        if let Some(ref tid) = saved.active_community_theme {
            let opts = crate::integrations::theme_sync::GlobalThemeSyncOptions {
                windows_accent: saved.sync_windows_accent,
                wallpaper: saved.sync_wallpaper_theme,
                terminal: saved.sync_terminal_theme,
                editors: saved.sync_editor_theme,
                windhawk_bridge: saved.sync_windhawk_bridge,
                browser: saved.sync_browser_theme,
                starship: saved.sync_starship_prompt,
            };
            let _ = crate::integrations::theme_sync::sync_global_themes(
                tid,
                &opts,
                &state_arc.app_data_dir,
            );
        }
        Ok((saved, installed_themes))
    })
    .await
    .map_err(|e| format!("Import dotfiles failed: {e}"))?
}

#[tauri::command]
pub async fn toggle_active_monocle(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<crate::windows::tiler::WorkspaceSnapshot, String> {
    let state_arc = Arc::clone(state.inner());
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let (wins, target) = {
            let reg = state_arc.registry.read().unwrap_or_else(|p| p.into_inner());
            (reg.windows.clone(), reg.last_user_hwnd)
        };
        let (on, snap) = if let Some(ah) = target {
            crate::windows::tiler::toggle_monocle(ah, &wins)
        } else {
            (false, crate::windows::tiler::snapshot())
        };
        use tauri::Emitter;
        let _ = app_clone.emit("veliq://workspaces-updated", &snap);
        crate::dock::controller::show_sway_osd(
            &app_clone,
            if on { "MONOCLE" } else { "BSP GRID" },
            if on { "Full tiled canvas" } else { "Restored panes" },
            None,
        );
        snap
    })
    .await
    .map_err(|e| format!("Toggle monocle failed: {e}"))
}

#[tauri::command]
pub async fn adjust_tiler_ratio(
    delta: f32,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<crate::windows::tiler::WorkspaceSnapshot, String> {
    let state_arc = Arc::clone(state.inner());
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let wins = {
            let reg = state_arc.registry.read().unwrap_or_else(|p| p.into_inner());
            reg.windows.clone()
        };
        let (pct, snap) = crate::windows::tiler::adjust_master_ratio(delta, &wins);
        use tauri::Emitter;
        let _ = app_clone.emit("veliq://workspaces-updated", &snap);
        crate::dock::controller::show_sway_osd(
            &app_clone,
            "SPLIT",
            format!("Master {pct}%"),
            Some(pct),
        );
        snap
    })
    .await
    .map_err(|e| format!("Adjust ratio failed: {e}"))
}

#[tauri::command]
pub async fn swap_tiler_direction(
    direction: String,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<crate::windows::tiler::WorkspaceSnapshot, String> {
    let state_arc = Arc::clone(state.inner());
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let (wins, target) = {
            let reg = state_arc.registry.read().unwrap_or_else(|p| p.into_inner());
            (reg.windows.clone(), reg.last_user_hwnd)
        };
        let snap = if let Some(ah) = target {
            crate::windows::tiler::swap_direction(&direction, ah, &wins)
        } else {
            crate::windows::tiler::snapshot()
        };
        use tauri::Emitter;
        let _ = app_clone.emit("veliq://workspaces-updated", &snap);
        crate::dock::controller::show_sway_osd(
            &app_clone,
            "SWAP",
            direction.to_uppercase(),
            None,
        );
        snap
    })
    .await
    .map_err(|e| format!("Swap direction failed: {e}"))
}

/// 1-click Pure Omarchy Desktop Escape: 30px minimal Waybar, hidden bottom dock,
/// auto-BSP tiling, sharp 0px Win11 DWM corners, themed borders/captions, Win-key Walker menu,
/// hidden desktop icons, dev debloat, and full theme cascade.
#[tauri::command]
pub async fn activate_pure_omarchy_preset(
    theme_id: Option<String>,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<DockSettings, String> {
    let state_arc = Arc::clone(state.inner());
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut next = state_arc
            .settings
            .read()
            .unwrap_or_else(|p| p.into_inner())
            .clone();
        let chosen = theme_id
            .or_else(|| next.active_community_theme.clone())
            .unwrap_or_else(|| "tokyo-night".to_string());

        next.veliq_os_mode = true;
        next.minimal_bar_mode = true;
        next.hide_bottom_dock = true;
        next.auto_tiling = true;
        next.tiling_gap_px = 8;
        next.active_window_border = true;
        next.sharp_window_corners = true;
        next.show_top_bar = true;
        next.show_desktop_hud = false;
        next.mode = "replacement".to_string();
        next.studio_surface = "nocturne".to_string();
        next.global_tiling_hotkeys = true;
        next.intercept_win_key = true;
        next.sync_windows_accent = true;
        next.sync_wallpaper_theme = true;
        next.sync_terminal_theme = true;
        next.sync_editor_theme = true;
        next.sync_browser_theme = true;
        next.sync_starship_prompt = true;
        next.auto_sync_global_theme = true;
        next.active_community_theme = Some(chosen.clone());

        let saved = state_arc.persist_and_broadcast_settings(&app_clone, next.sanitized(), false)?;
        crate::windows::shell_hooks::set_shell_intercept_flags(
            saved.intercept_win_key,
            saved.intercept_win_e,
        );

        let dir = state_arc.app_data_dir.clone();
        let opts = crate::integrations::theme_sync::GlobalThemeSyncOptions {
            windows_accent: true,
            wallpaper: true,
            terminal: true,
            editors: true,
            windhawk_bridge: saved.sync_windhawk_bridge,
            browser: true,
            starship: true,
        };
        let _ = crate::integrations::theme_sync::sync_global_themes(&chosen, &opts, &dir);
        let _ = crate::widgets::debloat::apply_dev_debloat_profile(&dir);
        let _ = crate::widgets::debloat::set_debloat_tweak(&dir, "hide_desktop_icons", true);

        // Wait briefly for main-thread AppBar removal (bottom dock) & 32px TopBar reserve to settle
        // before computing final BSP rects so windows fill 100% of the new work area.
        std::thread::sleep(std::time::Duration::from_millis(180));
        let (wins, target) = {
            let reg = state_arc.registry.read().unwrap_or_else(|p| p.into_inner());
            (reg.windows.clone(), reg.last_user_hwnd)
        };
        let ws_snap = crate::windows::tiler::reconcile_windows(&wins, target, true);
        use tauri::Emitter;
        let _ = app_clone.emit("veliq://workspaces-updated", &ws_snap);
        crate::dock::controller::show_sway_osd(
            &app_clone,
            "PURE MODE",
            "BSP · 30px Bar · Sharp Corners",
            None,
        );
        Ok(saved)
    })
    .await
    .map_err(|e| format!("Pure Omarchy activation failed: {e}"))?
}

#[tauri::command]
pub fn list_web_apps(
    state: State<'_, Arc<AppState>>,
) -> Vec<crate::integrations::dotfiles::WebAppEntry> {
    crate::integrations::dotfiles::list_web_apps(&state.app_data_dir)
}

#[tauri::command]
pub fn save_web_app(
    name: String,
    url: String,
    category: String,
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<crate::integrations::dotfiles::WebAppEntry>, String> {
    crate::integrations::dotfiles::save_web_app(&state.app_data_dir, &name, &url, &category)
}

#[tauri::command]
pub fn delete_web_app(
    id: String,
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<crate::integrations::dotfiles::WebAppEntry>, String> {
    crate::integrations::dotfiles::delete_web_app(&state.app_data_dir, &id)
}

#[tauri::command]
pub fn launch_web_app(url: String) -> Result<(), String> {
    crate::integrations::dotfiles::launch_web_app(&url)
}

#[tauri::command]
pub fn emit_sway_osd(
    label: String,
    detail: Option<String>,
    percent: Option<u32>,
    app: AppHandle,
) {
    crate::dock::controller::show_sway_osd(
        &app,
        label,
        detail.unwrap_or_default(),
        percent,
    );
}

#[tauri::command]
pub fn get_last_sway_osd() -> Option<serde_json::Value> {
    crate::dock::controller::get_last_sway_osd()
}

#[tauri::command]
pub async fn list_display_monitors(
) -> Result<Vec<crate::widgets::displays::DisplayMonitorInfo>, String> {
    tauri::async_runtime::spawn_blocking(crate::widgets::displays::list_display_monitors)
        .await
        .map_err(|e| format!("Display probe failed: {e}"))
}

#[tauri::command]
pub async fn apply_display_mode(
    device_name: String,
    width: u32,
    height: u32,
    refresh_hz: u32,
    orientation_deg: u32,
    app: AppHandle,
) -> Result<crate::widgets::displays::DisplayMonitorInfo, String> {
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let res = crate::widgets::displays::apply_display_mode(
            &device_name,
            width,
            height,
            refresh_hz,
            orientation_deg,
        )?;
        crate::dock::controller::show_sway_osd(
            &app_clone,
            "DISPLAY",
            format!("{}×{} @ {}Hz", res.width, res.height, res.refresh_hz),
            None,
        );
        Ok(res)
    })
    .await
    .map_err(|e| format!("Apply display mode task failed: {e}"))?
}

#[tauri::command]
pub async fn set_display_topology(mode: String, app: AppHandle) -> Result<(), String> {
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::widgets::displays::set_display_topology(&mode)?;
        let label = match mode.as_str() {
            "internal" => "PC Screen Only",
            "clone" => "Duplicate",
            "extend" => "Extend",
            "external" => "Second Screen Only",
            _ => &mode,
        };
        crate::dock::controller::show_sway_osd(&app_clone, "DISPLAY", label, None);
        Ok(())
    })
    .await
    .map_err(|e| format!("Display topology task failed: {e}"))?
}

#[tauri::command]
pub async fn set_hibernate_enabled(
    enabled: bool,
    app: AppHandle,
) -> Result<crate::widgets::power::PowerStatusSnapshot, String> {
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let snap = crate::widgets::power::set_hibernate_enabled(enabled)?;
        use tauri::Emitter;
        let _ = app_clone.emit("dock://power-updated", &snap);
        crate::dock::controller::show_sway_osd(
            &app_clone,
            "HIBERNATE",
            if snap.hibernate_enabled { "Enabled" } else { "Disabled" },
            None,
        );
        Ok(snap)
    })
    .await
    .map_err(|e| format!("Hibernate toggle failed: {e}"))?
}

#[tauri::command]
pub async fn hibernate_now() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(crate::widgets::power::trigger_hibernate_now)
        .await
        .map_err(|e| format!("Hibernate task failed: {e}"))?
}

static SCREENSAVER_CREATING: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

#[tauri::command]
pub fn open_screensaver_window(app: AppHandle) -> Result<(), String> {
    use std::sync::atomic::Ordering;
    use tauri::{WebviewUrl, WebviewWindowBuilder};
    if let Some(existing) = app.get_webview_window("veliq-screensaver") {
        let _ = existing.show();
        let _ = existing.set_fullscreen(true);
        let _ = existing.set_focus();
        return Ok(());
    }
    // CRITICAL (Windows Tauri v2): WebviewWindowBuilder::build() MUST run on a
    // background thread — calling it synchronously inside a sync #[tauri::command]
    // deadlocks the Win32/WebView2 UI message pump (Application Hang 1002).
    if SCREENSAVER_CREATING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Ok(());
    }
    let app_bg = app.clone();
    std::thread::spawn(move || {
        let url = WebviewUrl::App("index.html?panel=screensaver".into());
        let built = WebviewWindowBuilder::new(&app_bg, "veliq-screensaver", url)
            .title("Screensaver")
            .decorations(false)
            .transparent(false)
            .background_color(tauri::window::Color(5, 7, 11, 255))
            .always_on_top(true)
            .fullscreen(true)
            .skip_taskbar(true)
            .resizable(false)
            .visible(false)
            .build();
        SCREENSAVER_CREATING.store(false, Ordering::SeqCst);
        match built {
            Ok(win) => {
                let _ = win.show();
                let _ = win.set_focus();
            }
            Err(err) => {
                tracing::warn!(error = %err, "Failed to create veliq-screensaver window");
            }
        }
    });
    Ok(())
}

#[tauri::command]
pub async fn list_ai_cli_tools() -> Result<Vec<crate::widgets::ai_cli::AiCliTool>, String> {
    tauri::async_runtime::spawn_blocking(crate::widgets::ai_cli::list_ai_cli_tools)
        .await
        .map_err(|e| format!("AI CLI probe failed: {e}"))
}

#[tauri::command]
pub async fn install_ai_cli_tool(id: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || crate::widgets::ai_cli::install_ai_cli_tool(&id))
        .await
        .map_err(|e| format!("AI CLI install launch failed: {e}"))?
}

#[tauri::command]
pub async fn launch_ai_dev_layout(
    project_path: String,
    editor: String,
    agent_id: String,
    swarm_panes: u8,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<String, String> {
    let state_arc = Arc::clone(state.inner());
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let msg = crate::widgets::ai_cli::launch_ai_dev_layout(
            &project_path,
            &editor,
            &agent_id,
            swarm_panes,
        )?;
        crate::dock::controller::show_sway_osd(
            &app_clone,
            if swarm_panes > 1 {
                format!("SWARM ×{}", swarm_panes.clamp(1, 4))
            } else {
                "DEV LAYOUT".to_string()
            },
            format!("{} + {}", editor.to_uppercase(), agent_id.to_uppercase()),
            None,
        );
        // Trigger a gentle BSP refresh once launched windows appear
        let auto_tiling = state_arc
            .settings
            .read()
            .map(|s| s.auto_tiling)
            .unwrap_or(false);
        if auto_tiling {
            let st = Arc::clone(&state_arc);
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(950));
                if let Ok(guard) = st.tracker.lock() {
                    if let Some(t) = guard.as_ref() {
                        t.trigger_refresh();
                    }
                }
            });
        }
        Ok(msg)
    })
    .await
    .map_err(|e| format!("Dev layout launch failed: {e}"))?
}

#[tauri::command]
pub async fn capture_fullscreen_screenshot(
    app: AppHandle,
) -> Result<crate::widgets::capture::CaptureResult, String> {
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let res = crate::widgets::capture::capture_fullscreen_screenshot()?;
        crate::dock::controller::show_sway_osd(
            &app_clone,
            "SCREENSHOT",
            format!("{}×{} · Copied & Saved", res.width, res.height),
            None,
        );
        Ok(res)
    })
    .await
    .map_err(|e| format!("Screenshot task failed: {e}"))?
}

#[tauri::command]
pub async fn ocr_clipboard_image(
    app: AppHandle,
) -> Result<crate::widgets::capture::OcrResult, String> {
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let res = crate::widgets::capture::ocr_clipboard_image()?;
        crate::dock::controller::show_sway_osd(
            &app_clone,
            "OCR COPIED",
            format!("{} lines · {} chars", res.line_count, res.char_count),
            None,
        );
        Ok(res)
    })
    .await
    .map_err(|e| format!("OCR task failed: {e}"))?
}

#[tauri::command]
pub async fn toggle_screen_recording(
    app: AppHandle,
) -> Result<crate::widgets::capture::RecordingStatus, String> {
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let st = crate::widgets::capture::toggle_screen_recording()?;
        crate::dock::controller::show_sway_osd(
            &app_clone,
            if st.recording { "REC ●" } else { "REC SAVED" },
            if st.recording {
                "Recording desktop MP4...".to_string()
            } else {
                format!("Saved ({}s)", st.elapsed_secs)
            },
            None,
        );
        Ok(st)
    })
    .await
    .map_err(|e| format!("Screen recording task failed: {e}"))?
}

#[tauri::command]
pub async fn get_screen_recording_status() -> Result<crate::widgets::capture::RecordingStatus, String> {
    tauri::async_runtime::spawn_blocking(crate::widgets::capture::get_screen_recording_status)
        .await
        .map_err(|e| format!("Recording status probe failed: {e}"))
}

#[tauri::command]
pub async fn list_system_tray_apps(
) -> Result<Vec<crate::widgets::tray::TrayAppEntry>, String> {
    tauri::async_runtime::spawn_blocking(crate::widgets::tray::list_system_tray_apps)
        .await
        .map_err(|e| format!("System tray probe failed: {e}"))
}

#[tauri::command]
pub fn activate_tray_app(exe_path: String, hwnd: Option<u64>) -> Result<(), String> {
    crate::widgets::tray::activate_tray_app(&exe_path, hwnd)
}

#[tauri::command]
pub fn open_windows_tray_overflow() {
    crate::widgets::tray::open_windows_tray_overflow();
}
