use crate::agents::{
    hooks::{inspect_all_hooks, install_provider_hook, uninstall_provider_hook},
    AgentCenterSnapshot, AgentStore, ProviderHookStatus,
};
use crate::dock::controller::{MainThreadDockRuntime, PanelState, SharedDockState};
use crate::events::{
    emit_agents_updated, emit_panel_changed, emit_settings_updated, emit_widgets_updated,
    emit_windows_updated,
};
use crate::integrations::github::{fetch_github_activity, GITHUB_SECRET_KEY};
use crate::integrations::weather::fetch_weather;
use crate::security::{delete_secret, store_secret};
use crate::settings::{apply_windows_autostart, save_settings, DockSettings, PinnedApp};
use crate::widgets::notes::{load_notes, save_notes, QuickNote};
use crate::widgets::system::send_media_key;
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
            let input = {
                let ds = state_arc
                    .dock_state
                    .lock()
                    .expect("SharedDockState lock poisoned");
                ds.snapshot_input(settings.clone(), state_arc.exclude_pid)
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
pub async fn launch_app(exe_path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || activation::launch_app(&exe_path))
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
) -> Result<DockSettings, String> {
    let state_arc = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let (prev_autostart, prev_pinned) = {
            let s = state_arc.settings.read().expect("Settings read lock poisoned");
            (s.start_with_windows, s.pinned_apps.clone())
        };
        let sanitized = new_settings.sanitized();

        if sanitized.start_with_windows != prev_autostart {
            apply_windows_autostart(sanitized.start_with_windows)?;
        }

        let pinned_changed = sanitized.pinned_apps != prev_pinned;
        state_arc.persist_and_broadcast_settings(&app, sanitized, pinned_changed)
    })
    .await
    .map_err(|e| e.to_string())?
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
        let next = PanelState {
            kind,
            popover_id,
            context_app_key,
            source_label: source,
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
    if label == "dock-panel" {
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
    tauri::async_runtime::spawn_blocking(move || send_media_key(&action))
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
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<QuickNote>, String> {
    let dir = state.app_data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        save_notes(&dir, &notes)?;
        Ok(notes)
    })
    .await
    .map_err(|e| e.to_string())?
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
pub async fn install_agent_hook(provider: String) -> Result<Vec<ProviderHookStatus>, String> {
    tauri::async_runtime::spawn_blocking(move || install_provider_hook(&provider))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn uninstall_agent_hook(provider: String) -> Result<Vec<ProviderHookStatus>, String> {
    tauri::async_runtime::spawn_blocking(move || uninstall_provider_hook(&provider))
        .await
        .map_err(|e| e.to_string())?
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
pub fn quit_app(app: AppHandle, state: State<'_, Arc<AppState>>) {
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
