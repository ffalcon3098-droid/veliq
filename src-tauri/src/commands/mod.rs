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
    emit_agents_updated, emit_eyedropper_preview, emit_hooks_updated, emit_notes_updated,
    emit_panel_changed, emit_settings_updated, emit_snippets_updated, emit_widgets_updated,
    emit_windows_updated,
};
use crate::integrations::github::{fetch_github_activity, GITHUB_SECRET_KEY};
use crate::integrations::weather::fetch_weather;
use crate::security::{delete_secret, store_secret};
use crate::settings::{apply_windows_autostart, save_settings, DockSettings, PinnedApp};
use crate::widgets::docker::{control_docker_container, scan_docker_containers};
use crate::widgets::eyedropper::{wait_and_pick_screen_color, PickedColor};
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
use tauri::{AppHandle, State};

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
    pub app_data_dir: PathBuf,
    pub exclude_pid: u32,
    pub tracker: Mutex<Option<WindowTracker>>,
    pub sync_queued: AtomicBool,
    pub is_fullscreen_hidden: AtomicBool,
    pub composition_enabled: AtomicBool,
    pub appbar_registered: AtomicBool,
}

impl AppState {
    pub fn build_snapshot(&self) -> DockSnapshot {
        let settings = self.settings.read().expect("Settings read lock poisoned");
        let mut registry = self.registry.write().expect("Registry write lock poisoned");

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
        let app_handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            state_arc.sync_queued.store(false, Ordering::SeqCst);

            // Copy plain input data and drop all Mutex/RwLock guards immediately
            let settings = state_arc
                .settings
                .read()
                .expect("Settings read lock poisoned")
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
                    .expect("SharedDockState lock poisoned");
                ds.snapshot_input(settings.clone(), state_arc.exclude_pid, icon_slots)
            };

            let comp = MainThreadDockRuntime::composition_supported(&settings);
            state_arc
                .composition_enabled
                .store(comp, Ordering::Relaxed);

            MAIN_RUNTIME.with(|cell| {
                if let Ok(mut rt) = cell.try_borrow_mut() {
                    rt.sync_all(&app_handle, &input);
                    state_arc
                        .is_fullscreen_hidden
                        .store(rt.is_fullscreen_hidden, Ordering::Relaxed);
                    state_arc
                        .appbar_registered
                        .store(rt.taskbar.state_info().appbar_registered, Ordering::Relaxed);
                }
            });
        });
    }

    fn persist_and_broadcast_settings(
        self: &Arc<Self>,
        app: &AppHandle,
        sanitized: DockSettings,
        pinned_changed: bool,
    ) -> Result<DockSettings, String> {
        save_settings(&self.app_data_dir, &sanitized)?;
        {
            let mut guard = self.settings.write().expect("Settings write lock poisoned");
            *guard = sanitized.clone();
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
pub async fn launch_app(
    exe_path: String,
    state: State<'_, Arc<AppState>>,
) -> Result<(), String> {
    let allowed = {
        let settings = state.settings.read().map_err(|e| e.to_string())?;
        let registry = state.registry.read().map_err(|e| e.to_string())?;
        let target = std::path::Path::new(exe_path.trim());
        let canon = target
            .canonicalize()
            .map_err(|_| "Executable path is not a file.".to_string())?;
        if !canon.is_file() {
            return Err("Executable path is not a file.".into());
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
pub async fn pin_app(
    app_item: PinnedApp,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<DockSettings, String> {
    let state_arc = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let mut next = state_arc
            .settings
            .read()
            .expect("Settings read lock poisoned")
            .clone();
        let norm = app_item.app_key.to_lowercase();
        if !next.pinned_apps.iter().any(|p| p.app_key.to_lowercase() == norm) {
            next.pinned_apps.push(PinnedApp {
                app_key: norm,
                app_name: app_item.app_name,
                exe_path: app_item.exe_path,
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
            .expect("Settings read lock poisoned")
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
            .expect("Settings read lock poisoned")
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
        .expect("Settings read lock poisoned")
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
            let s = state_arc.settings.read().expect("Settings read lock poisoned");
            (
                s.start_with_windows,
                s.pinned_apps.clone(),
                s.position.clone(),
                s.layout_style.clone(),
            )
        };
        let sanitized = new_settings.sanitized();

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
    window: tauri::WebviewWindow,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) {
    tracing::info!(kind = %kind, popover = ?popover_id, source = %window.label(), "open_panel invoked");
    let next_panel = {
        let mut ds = state
            .dock_state
            .lock()
            .expect("SharedDockState lock poisoned");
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
        ds.panel_opened_at = if next.kind == "none" {
            None
        } else {
            ds.panel_closed_at = None;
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
    if label == "dock-panel" || label == "agent-center" {
        return;
    }
    let changed = {
        let mut ds = state
            .dock_state
            .lock()
            .expect("SharedDockState lock poisoned");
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
        .expect("Telemetry read lock poisoned")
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
pub fn refresh_integrations(app: AppHandle, state: State<'_, Arc<AppState>>) {
    let (city, gh_user) = {
        let s = state.settings.read().expect("Settings read lock poisoned");
        (s.weather_city.clone(), s.github_username.clone())
    };

    let state_arc = Arc::clone(state.inner());
    std::thread::spawn(move || {
        let weather = fetch_weather(&city);
        let github = fetch_github_activity(&gh_user);
        let snap = {
            let mut guard = state_arc.telemetry.write().expect("Telemetry write lock poisoned");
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
        let s = state_arc.settings.read().expect("Settings read lock poisoned");
        Ok((s.weather_city.clone(), s.github_username.clone()))
    })
    .await
    .map_err(|e| e.to_string())??;

    let state_for_bg = Arc::clone(state.inner());
    std::thread::spawn(move || {
        let weather = fetch_weather(&city);
        let github = fetch_github_activity(&gh_user);
        let snap = {
            let mut guard = state_for_bg.telemetry.write().expect("Telemetry write lock poisoned");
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
            let reg = state_arc.registry.read().expect("Registry lock poisoned");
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
            .expect("SharedDockState lock poisoned");
        let target = open.unwrap_or(!ds.agent_center_open);
        ds.agent_center_open = target;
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
        .expect("SharedDockState lock poisoned")
        .agent_center_open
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
            .expect("Telemetry write lock poisoned");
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
            .expect("Telemetry write lock poisoned");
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
            .expect("Telemetry write lock poisoned");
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
            let reg = state_arc.registry.read().expect("Registry lock poisoned");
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
        let count = hwnds.len();
        for h in hwnds {
            activation::minimize_window(h);
        }
        count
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
            .expect("Telemetry write lock poisoned");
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
