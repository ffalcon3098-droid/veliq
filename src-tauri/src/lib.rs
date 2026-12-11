mod agents;
mod automations;
mod commands;
mod companion;
mod dock;
mod events;
mod integrations;
mod security;
mod settings;
mod widgets;
mod windows;

use agents::{AgentStore, PendingApprovalHub};
use commands::{cleanup_main_runtime, AppState};
use companion::CompanionManager;
use dock::controller::SharedDockState;
use events::{
    emit_agents_updated, emit_layout_orbit, emit_vibe_toggled, emit_widgets_updated,
    emit_windows_updated, LayoutOrbitNotice,
};
use integrations::github::fetch_github_activity;
use integrations::weather::fetch_weather;
use settings::load_settings;
use widgets::docker::scan_docker_containers;
use widgets::git::probe_git_workspace;
use widgets::logs::tail_log_file;
use widgets::ports::scan_listening_dev_ports;
use widgets::system::SystemTelemetrySampler;
use widgets::WidgetTelemetrySnapshot;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock, RwLock};
use std::thread;
use std::time::Duration;
use tauri::Emitter;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{Manager, RunEvent};
use tracing::{info, warn};
use windows::tracking::WindowTracker;
use windows::WindowRegistry;

static LOG_FILE: OnceLock<Mutex<File>> = OnceLock::new();

struct DualLogWriter;

impl Write for DualLogWriter {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let _ = io::stdout().write_all(buf);
        if let Some(m) = LOG_FILE.get() {
            if let Ok(mut f) = m.lock() {
                let _ = f.write_all(buf);
            }
        }
        Ok(buf.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        let _ = io::stdout().flush();
        if let Some(m) = LOG_FILE.get() {
            if let Ok(mut f) = m.lock() {
                let _ = f.flush();
            }
        }
        Ok(())
    }
}

fn init_logging() {
    if let Ok(appdata) = std::env::var("APPDATA") {
        let dir = std::path::PathBuf::from(appdata).join("com.veliq.dock");
        let _ = fs::create_dir_all(&dir);
        let log_path = dir.join("dock.log");
        if let Ok(meta) = fs::metadata(&log_path) {
            if meta.len() > 262_144 {
                let _ = fs::write(&log_path, b"");
            }
        }
        if let Ok(file) = OpenOptions::new().create(true).append(true).open(&log_path) {
            let _ = LOG_FILE.set(Mutex::new(file));
        }
    }

    tracing_subscriber::fmt()
        .with_ansi(false)
        .with_writer(|| DualLogWriter)
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .init();
}

pub fn trim_process_working_set() {
    use ::windows::Win32::System::Threading::{GetCurrentProcess, SetProcessWorkingSetSize};
    // SAFETY: Passing (usize::MAX, usize::MAX) instructs Windows to trim unused
    // working-set pages back to standby without freeing live allocations.
    unsafe {
        let _ = SetProcessWorkingSetSize(GetCurrentProcess(), usize::MAX, usize::MAX);
    }
}

fn configure_webview2_memory_flags() {
    if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_none() {
        std::env::set_var(
            "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
            "--disable-extensions --disable-background-networking --disable-component-update --disable-sync --disable-default-apps --disable-features=msEdgeSidebarV2,Translate,MediaRouter,OptimizationHints,InterestFeedContentSuggestions --js-flags=--max-old-space-size=128 --renderer-process-limit=2",
        );
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
static HOTKEY_THREAD_ID: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
const WM_SYNC_TILING_HOTKEYS: u32 = 0x8001; // WM_APP + 1

pub(crate) fn sync_tiling_hotkeys_registered(enabled: bool) {
    #[cfg(windows)]
    {
        let tid = HOTKEY_THREAD_ID.load(Ordering::SeqCst);
        if tid != 0 {
            use ::windows::Win32::Foundation::{LPARAM, WPARAM};
            use ::windows::Win32::UI::WindowsAndMessaging::PostThreadMessageW;
            unsafe {
                let _ = PostThreadMessageW(
                    tid,
                    WM_SYNC_TILING_HOTKEYS,
                    WPARAM(if enabled { 1 } else { 0 }),
                    LPARAM(0),
                );
            }
        }
    }
    #[cfg(not(windows))]
    {
        let _ = enabled;
    }
}

pub fn run() {
    if std::env::args().any(|a| a == "--restore-taskbar") {
        windows::taskbar::restore_taskbar_from_crash_if_needed();
        windows::tiler::recover_hidden_windows_from_crash();
        return;
    }

    configure_webview2_memory_flags();
    init_logging();

    // Crash-safe workspace recovery on startup before anything else touches windows
    windows::tiler::recover_hidden_windows_from_crash();

    let prev_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        windows::tiler::restore_all_on_exit();
        windows::taskbar::restore_taskbar_from_crash_if_needed();
        prev_hook(info);
    }));

    info!("Starting veliq.");

    let cursor_shutdown = Arc::new(AtomicBool::new(false));
    let cursor_shutdown_exit = Arc::clone(&cursor_shutdown);
    let hotkey_tid = Arc::new(std::sync::atomic::AtomicU32::new(0));
    let hotkey_tid_worker = Arc::clone(&hotkey_tid);
    let hotkey_tid_exit = Arc::clone(&hotkey_tid);

    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            info!("Second instance detected; showing existing dock");
            if args.iter().any(|a| a == "--agent-center") {
                if let Some(state) = app.try_state::<Arc<AppState>>() {
                    if let Ok(mut ds) = state.dock_state.lock() {
                        ds.agent_center_open = true;
                    }
                    state.sync_dock_window(app);
                }
            }
            let hide_dock = app
                .try_state::<Arc<AppState>>()
                .and_then(|s| s.settings.read().ok().map(|g| g.hide_bottom_dock))
                .unwrap_or(false);
            if !hide_dock {
                if let Some(win) = app.get_webview_window("dock") {
                    let _ = win.show();
                }
            }
        }))
        .setup(move |app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("veliq"));

            let first_install = !settings::settings_file_path(&app_data_dir).exists();
            let mut loaded_settings = load_settings(&app_data_dir);
            // Pitch Shield hidden HWNDs are session-scoped in RAM; never boot into a phantom active state.
            if loaded_settings.client_pitch_mode {
                loaded_settings.client_pitch_mode = false;
                let _ = settings::save_settings(&app_data_dir, &loaded_settings);
            }
            if first_install {
                let _ = settings::save_settings(&app_data_dir, &loaded_settings);
                // First-run polish: generate and apply the default Tokyo Night 2.5K wallpaper &
                // Windows accent in the background (backing up user's original wallpaper & DWM first).
                let first_dir = app_data_dir.clone();
                let first_theme = loaded_settings
                    .active_community_theme
                    .clone()
                    .unwrap_or_else(|| "tokyo-night".to_string());
                let _ = std::thread::Builder::new()
                    .name("veliq-first-install-theme".into())
                    .spawn(move || {
                        let opts = integrations::theme_sync::GlobalThemeSyncOptions {
                            windows_accent: true,
                            wallpaper: true,
                            terminal: false,
                            editors: false,
                            windhawk_bridge: false,
                            browser: false,
                            starship: false,
                        };
                        let _ = integrations::theme_sync::sync_global_themes(
                            &first_theme,
                            &opts,
                            &first_dir,
                        );
                    });
            }
            let _ = settings::sync_windows_autostart_with_options(
                loaded_settings.start_with_windows,
                first_install,
            );
            if loaded_settings.mode != "replacement" {
                windows::taskbar::restore_taskbar_from_crash_if_needed();
            }
            // Configure native BSP Auto-Tiler, Win11 DWM Active Border, Sharp Corners & initial palette
            windows::tiler::configure(
                loaded_settings.auto_tiling,
                loaded_settings.tiling_gap_px,
                loaded_settings.active_window_border,
                loaded_settings.sharp_window_corners,
            );
            if let Some(ref tid) = loaded_settings.active_community_theme {
                integrations::theme_sync::apply_border_palette_for_preset(tid, &app_data_dir);
            }

            let agent_store = Arc::new(match AgentStore::open(&app_data_dir) {
                Ok(store) => store,
                Err(first_err) => {
                    warn!("Failed to open veliq SQLite database ({first_err}); rotating and recreating");
                    let db_path = app_data_dir.join("veliq.db");
                    let backup_path = app_data_dir.join("veliq.db.corrupt");
                    let _ = std::fs::rename(&db_path, &backup_path);
                    AgentStore::open(&app_data_dir)?
                }
            });
            let approval_hub = Arc::new(PendingApprovalHub::default());
            let automations_mgr = Arc::new(automations::AutomationsManager::new(app_data_dir.clone()));
            let companion_mgr = Arc::new(CompanionManager::new());
            let registry = WindowRegistry::new();
            let exclude_pid = std::process::id();

            let initial_composition = loaded_settings.transparent_mode
                && windows::monitors::is_composition_enabled();

            let mut initial_shared = SharedDockState::new();
            if std::env::args().any(|a| a == "--agent-center") {
                initial_shared.agent_center_open = true;
            }

            let state = Arc::new(AppState {
                registry: Arc::clone(&registry),
                dock_state: Mutex::new(initial_shared),
                settings: RwLock::new(loaded_settings.clone()),
                telemetry: RwLock::new(WidgetTelemetrySnapshot::default()),
                agent_store: Arc::clone(&agent_store),
                approval_hub: Arc::clone(&approval_hub),
                automations: Arc::clone(&automations_mgr),
                app_data_dir,
                exclude_pid,
                tracker: Mutex::new(None),
                sync_queued: AtomicBool::new(false),
                is_fullscreen_hidden: AtomicBool::new(false),
                any_fullscreen_active: AtomicBool::new(false),
                industrial_probe_busy: AtomicBool::new(false),
                composition_enabled: AtomicBool::new(initial_composition),
                appbar_registered: AtomicBool::new(false),
                vibe_hidden_hwnds: Mutex::new(Vec::new()),
                pitch_hidden_hwnds: Mutex::new(Vec::new()),
                pitch_allowed_hwnds: Mutex::new(Vec::new()),
                watched_game_hwnd: Mutex::new(None),
                last_watchdog_capture: Mutex::new(None),
                watchdog_frame_state: Mutex::new(None),
                previous_kit_before_game: Mutex::new(None),
                ping_probe_busy: AtomicBool::new(false),
            });

            app.manage(Arc::clone(&state));
            app.manage(Arc::clone(&companion_mgr));
            companion_mgr.sync_with_settings(app.handle(), &state, &loaded_settings);

            let app_handle = app.handle().clone();
            let state_for_tracker = Arc::clone(&state);
            let comp_for_tracker = Arc::clone(&companion_mgr);
            let last_focused_hwnd = Arc::new(std::sync::atomic::AtomicIsize::new(0));

            let tracker = WindowTracker::start(registry, exclude_pid, move || {
                state_for_tracker.sync_dock_window(&app_handle);
                let snapshot = state_for_tracker.build_snapshot();
                emit_windows_updated(&app_handle, &snapshot);

                // Reconcile native BSP auto-tiling, workspaces, and Win11 DWM active window border
                let (flat_wins, active_h) = {
                    let reg = state_for_tracker
                        .registry
                        .read()
                        .unwrap_or_else(|p| p.into_inner());
                    (reg.windows.clone(), reg.active_hwnd)
                };
                let ws_snap = windows::tiler::reconcile_windows(&flat_wins, active_h, false);
                let _ = app_handle.emit("veliq://workspaces-updated", &ws_snap);

                // Focus-to-Clear: focusing a project's window automatically clears its green "done" badge.
                if let Some(active) = snapshot
                    .apps
                    .iter()
                    .flat_map(|app| app.windows.iter())
                    .find(|w| w.is_active)
                {
                    let prev = last_focused_hwnd.swap(active.hwnd, Ordering::Relaxed);
                    if prev != active.hwnd && active.pid != state_for_tracker.exclude_pid {
                        if let Ok(Some(agent_snap)) = state_for_tracker
                            .agent_store
                            .acknowledge_done_for_window(&active.title, &active.exe_path)
                        {
                            emit_agents_updated(&app_handle, &agent_snap);
                            comp_for_tracker.broadcast_agents_changed();
                        }
                    }
                }
            });

            {
                let mut guard = state.tracker.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
                *guard = Some(tracker);
            }

            state.sync_dock_window(app.handle());

            // Immediate initial passive discovery of running AI assistants (Antigravity, Grok, Cursor, Codex, Claude)
            {
                let wins = state
                    .registry
                    .read()
                    .map(|r| r.windows.clone())
                    .unwrap_or_default();
                let discovered = agents::discovery::discover_live_sessions(
                    &wins,
                    &loaded_settings.tracked_git_repo,
                );
                let _ = state.agent_store.sync_discovered_sessions(&discovered);
            }

            // Local Automations daemon (#1 Docs Watch-Folder, #2 Scheduled Morning Brief, #3 Voice -> Tasks, #4 HITL Gate)
            {
                let auto_mgr = Arc::clone(&automations_mgr);
                let auto_store = Arc::clone(&agent_store);
                let auto_hub = Arc::clone(&approval_hub);
                let auto_stop = Arc::clone(&cursor_shutdown);
                let auto_state_layouts = Arc::clone(&state);
                let auto_state_city = Arc::clone(&state);
                let auto_app = app.handle().clone();
                let auto_app_notes = app.handle().clone();
                let auto_comp = Arc::clone(&companion_mgr);
                automations::spawn_automations_daemon(
                    auto_mgr,
                    auto_store,
                    auto_hub,
                    auto_stop,
                    move || {
                        let s = auto_state_layouts
                            .settings
                            .read()
                            .map(|g| g.clone())
                            .unwrap_or_default();
                        settings::layouts::load_layouts(&auto_state_layouts.app_data_dir, &s).layouts
                    },
                    move || {
                        auto_state_city
                            .settings
                            .read()
                            .map(|g| g.weather_city.clone())
                            .unwrap_or_else(|_| "Istanbul".to_string())
                    },
                    move |snap| {
                        emit_agents_updated(&auto_app, &snap);
                        auto_comp.broadcast_agents_changed();
                    },
                    move |notes| {
                        crate::events::emit_notes_updated(&auto_app_notes, notes);
                    },
                );
            }

            // Lightweight cursor proximity, Explorer restart & display/taskbar resilience watcher
            let cursor_app = app.handle().clone();
            let cursor_state = Arc::clone(&state);
            let cursor_stop = Arc::clone(&cursor_shutdown);
            let _ = thread::Builder::new()
                .name("dock-autohide-watcher".to_string())
                .spawn(move || {
                    use crate::windows::taskbar::TaskbarIntegrationController;

                    let mut last_tray_hwnd = TaskbarIntegrationController::current_shell_tray_hwnd();
                    let mut last_monitor_sig: Vec<(i32, i32, i32, i32, u32)> =
                        crate::windows::monitors::get_monitors()
                            .into_iter()
                            .map(|m| (m.x, m.y, m.width, m.height, m.dpi))
                            .collect();
                    let mut ticks: u32 = 0;
                    let mut last_fullscreen_mask: u64 = 0;

                    let mut prev_lmb = false;
                    let mut prev_rmb = false;
                    let mut prev_fg_hwnd: isize = 0;

                    while !cursor_stop.load(Ordering::Relaxed) {
                        ticks = ticks.wrapping_add(1);
                        let (auto_hide, hide_on_fullscreen, is_replacement, edge_pinned, game_auto_sleep) = cursor_state
                            .settings
                            .read()
                            .map(|s| {
                                (
                                    s.auto_hide,
                                    s.hide_on_fullscreen,
                                    s.mode == "replacement",
                                    s.edge_panel_pinned,
                                    s.game_auto_sleep,
                                )
                            })
                            .unwrap_or((false, true, false, true, true));

                        if dismiss_outside_popups_if_needed(
                            &cursor_app,
                            &cursor_state,
                            edge_pinned,
                            &mut prev_lmb,
                            &mut prev_rmb,
                            &mut prev_fg_hwnd,
                        ) {
                            cursor_state.sync_dock_window(&cursor_app);
                        }

                        let has_transient = cursor_state
                            .dock_state
                            .lock()
                            .map(|ds| {
                                (ds.panel_state.kind != "none" && ds.panel_state.kind != "settings")
                                    || (ds.layout_orbit_open && !ds.layout_picker_open)
                                    || (ds.agent_center_open && !edge_pinned)
                            })
                            .unwrap_or(false);

                        let monitors = crate::windows::monitors::get_monitors();
                        let monitor_sig: Vec<(i32, i32, i32, i32, u32)> = monitors
                            .iter()
                            .map(|m| (m.x, m.y, m.width, m.height, m.dpi))
                            .collect();
                        let mut needs_sync = false;
                        if monitor_sig != last_monitor_sig {
                            last_monitor_sig = monitor_sig;
                            needs_sync = true;
                        }

                        if is_replacement {
                            let cur_tray = TaskbarIntegrationController::current_shell_tray_hwnd();
                            if cur_tray != 0 && cur_tray != last_tray_hwnd {
                                last_tray_hwnd = cur_tray;
                                TaskbarIntegrationController::invalidate_cached_taskbar_hwnds();
                                needs_sync = true;
                            }
                            if cur_tray != 0
                                && ticks % 40 == 0
                                && !TaskbarIntegrationController::is_windows_taskbar_auto_hide()
                            {
                                needs_sync = true;
                            }
                            TaskbarIntegrationController::enforce_taskbar_hidden_fast();
                        }

                        if hide_on_fullscreen || game_auto_sleep {
                            let mut fs_mask: u64 = 0;
                            for (idx, m) in monitors.iter().enumerate().take(64) {
                                if crate::windows::monitors::is_fullscreen_window_on_monitor(
                                    m,
                                    cursor_state.exclude_pid,
                                ) {
                                    fs_mask |= 1u64 << idx;
                                }
                            }
                            let covered = fs_mask != 0;
                            cursor_state
                                .any_fullscreen_active
                                .store(covered, Ordering::Relaxed);
                            if hide_on_fullscreen {
                                if fs_mask != last_fullscreen_mask {
                                    last_fullscreen_mask = fs_mask;
                                    needs_sync = true;
                                }
                            } else if last_fullscreen_mask != 0 {
                                last_fullscreen_mask = 0;
                                needs_sync = true;
                            }
                        } else {
                            cursor_state
                                .any_fullscreen_active
                                .store(false, Ordering::Relaxed);
                            if last_fullscreen_mask != 0 {
                                last_fullscreen_mask = 0;
                                needs_sync = true;
                            }
                        }

                        if auto_hide || needs_sync {
                            cursor_state.sync_dock_window(&cursor_app);
                        }

                        // Passive Auto-Game Kit Switch (~every 6 ticks, uses existing WindowRegistry — 0 extra OS hooks)
                        if ticks % 6 == 0 {
                            let (auto_switch, watched_exes, cur_kit) = cursor_state
                                .settings
                                .read()
                                .map(|s| {
                                    (
                                        s.auto_game_kit_switch,
                                        s.watched_game_exes.clone(),
                                        s.active_kit.clone(),
                                    )
                                })
                                .unwrap_or((false, Vec::new(), "builder".to_string()));
                            if auto_switch && !watched_exes.is_empty() {
                                let game_running = cursor_state
                                    .registry
                                    .read()
                                    .map(|reg| {
                                        reg.windows.iter().any(|w| {
                                            let fname = w
                                                .exe_path
                                                .rsplit(['\\', '/'])
                                                .next()
                                                .unwrap_or("")
                                                .to_ascii_lowercase();
                                            !fname.is_empty()
                                                && watched_exes.iter().any(|g| g == &fname)
                                        })
                                    })
                                    .unwrap_or(false);

                                if game_running && cur_kit != "gaming" {
                                    if let Ok(mut prev) = cursor_state.previous_kit_before_game.lock() {
                                        if prev.is_none() {
                                            *prev = Some(cur_kit.clone());
                                        }
                                    }
                                    let mut next = cursor_state
                                        .settings
                                        .read()
                                        .unwrap_or_else(|p| p.into_inner())
                                        .clone();
                                    next.active_kit = "gaming".to_string();
                                    if !next.enabled_widgets.iter().any(|w| w == "mmo_events") {
                                        next.enabled_widgets.insert(0, "mmo_events".to_string());
                                    }
                                    let sanitized = next.sanitized();
                                    if settings::save_settings(&cursor_state.app_data_dir, &sanitized).is_ok() {
                                        if let Ok(mut g) = cursor_state.settings.write() {
                                            *g = sanitized.clone();
                                        }
                                        crate::events::emit_settings_updated(&cursor_app, &sanitized);
                                        cursor_state.sync_dock_window(&cursor_app);
                                    }
                                } else if !game_running {
                                    let restore_kit = cursor_state
                                        .previous_kit_before_game
                                        .lock()
                                        .ok()
                                        .and_then(|mut g| g.take());
                                    if let Some(prev_kit) = restore_kit {
                                        if cur_kit == "gaming" && prev_kit != "gaming" {
                                            let mut next = cursor_state
                                                .settings
                                                .read()
                                                .unwrap_or_else(|p| p.into_inner())
                                                .clone();
                                            next.active_kit = prev_kit;
                                            let sanitized = next.sanitized();
                                            if settings::save_settings(&cursor_state.app_data_dir, &sanitized).is_ok() {
                                                if let Ok(mut g) = cursor_state.settings.write() {
                                                    *g = sanitized.clone();
                                                }
                                                crate::events::emit_settings_updated(&cursor_app, &sanitized);
                                                cursor_state.sync_dock_window(&cursor_app);
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        if has_transient {
                            thread::sleep(Duration::from_millis(65));
                        } else if auto_hide {
                            thread::sleep(Duration::from_millis(if is_replacement { 160 } else { 240 }));
                        } else if is_replacement {
                            thread::sleep(Duration::from_millis(400));
                        } else {
                            thread::sleep(Duration::from_millis(1000));
                        }
                    }
                });

            // Lightweight OS-level drag-hover watcher (spring-loads background/minimized apps
            // when dragging a file, tab, image, or text from Explorer/Desktop onto a dock icon).
            let drag_app = app.handle().clone();
            let drag_stop = Arc::clone(&cursor_shutdown);
            let _ = thread::Builder::new()
                .name("dock-drag-spring-watcher".to_string())
                .spawn(move || {
                    use serde::Serialize;
                    use tauri::{Emitter, EventTarget};
                    use ::windows::Win32::Foundation::{HWND, POINT, RECT};
                    use ::windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
                    use ::windows::Win32::UI::WindowsAndMessaging::{GetCursorPos, GetWindowRect};

                    #[derive(Clone, Serialize)]
                    struct OsDragHoverPayload {
                        active: bool,
                        x: i32,
                        y: i32,
                    }

                    let mut lbtn_was_down = false;
                    let mut drag_from_outside = false;
                    let mut last_hover_label: Option<String> = None;
                    let mut last_sent_pos: (i32, i32) = (i32::MIN, i32::MIN);

                    while !drag_stop.load(Ordering::Relaxed) {
                        let lbtn_down =
                            unsafe { (GetAsyncKeyState(VK_LBUTTON.0 as i32) as u16 & 0x8000) != 0 };

                        if lbtn_down && !lbtn_was_down {
                            // Left button just pressed — verify it started OUTSIDE all dock windows
                            // so internal dock icon dragging/reordering is never treated as an OS drag.
                            let mut pt = POINT::default();
                            let got = unsafe { GetCursorPos(&mut pt).is_ok() };
                            let mut started_in_dock = false;
                            if got {
                                for (lbl, win) in drag_app.webview_windows() {
                                    if lbl != "dock"
                                        && !(lbl.starts_with("dock-") && lbl != "dock-panel")
                                    {
                                        continue;
                                    }
                                    if !win.is_visible().unwrap_or(false) {
                                        continue;
                                    }
                                    if let Ok(raw) = win.hwnd() {
                                        let mut rc = RECT::default();
                                        if unsafe {
                                            GetWindowRect(HWND(raw.0 as *mut _), &mut rc).is_ok()
                                        } && pt.x >= rc.left
                                            && pt.x <= rc.right
                                            && pt.y >= rc.top
                                            && pt.y <= rc.bottom
                                        {
                                            started_in_dock = true;
                                            break;
                                        }
                                    }
                                }
                            }
                            drag_from_outside = got && !started_in_dock;
                        } else if !lbtn_down && lbtn_was_down {
                            drag_from_outside = false;
                            if let Some(prev_lbl) = last_hover_label.take() {
                                let _ = drag_app.emit_to(
                                    EventTarget::webview_window(&prev_lbl),
                                    "dock://os-drag-hover",
                                    OsDragHoverPayload {
                                        active: false,
                                        x: 0,
                                        y: 0,
                                    },
                                );
                                last_sent_pos = (i32::MIN, i32::MIN);
                            }
                        }
                        lbtn_was_down = lbtn_down;

                        if lbtn_down && drag_from_outside {
                            let mut pt = POINT::default();
                            let mut hit_target: Option<(String, i32, i32)> = None;
                            if unsafe { GetCursorPos(&mut pt).is_ok() } {
                                for (lbl, win) in drag_app.webview_windows() {
                                    if lbl != "dock"
                                        && !(lbl.starts_with("dock-") && lbl != "dock-panel")
                                    {
                                        continue;
                                    }
                                    if !win.is_visible().unwrap_or(false) {
                                        continue;
                                    }
                                    if let Ok(raw) = win.hwnd() {
                                        let mut rc = RECT::default();
                                        if unsafe {
                                            GetWindowRect(HWND(raw.0 as *mut _), &mut rc).is_ok()
                                        } && pt.x >= rc.left
                                            && pt.x <= rc.right
                                            && pt.y >= rc.top - 8
                                            && pt.y <= rc.bottom + 8
                                        {
                                            hit_target =
                                                Some((lbl, pt.x - rc.left, pt.y - rc.top));
                                            break;
                                        }
                                    }
                                }
                            }

                            match hit_target {
                                Some((lbl, rx, ry)) => {
                                    if last_hover_label.as_deref() != Some(lbl.as_str()) {
                                        if let Some(prev_lbl) = last_hover_label.take() {
                                            let _ = drag_app.emit_to(
                                                EventTarget::webview_window(&prev_lbl),
                                                "dock://os-drag-hover",
                                                OsDragHoverPayload {
                                                    active: false,
                                                    x: 0,
                                                    y: 0,
                                                },
                                            );
                                        }
                                        last_hover_label = Some(lbl.clone());
                                        last_sent_pos = (i32::MIN, i32::MIN);
                                    }
                                    if (rx - last_sent_pos.0).abs() >= 3
                                        || (ry - last_sent_pos.1).abs() >= 3
                                    {
                                        last_sent_pos = (rx, ry);
                                        let _ = drag_app.emit_to(
                                            EventTarget::webview_window(&lbl),
                                            "dock://os-drag-hover",
                                            OsDragHoverPayload {
                                                active: true,
                                                x: rx,
                                                y: ry,
                                            },
                                        );
                                    }
                                }
                                None => {
                                    if let Some(prev_lbl) = last_hover_label.take() {
                                        let _ = drag_app.emit_to(
                                            EventTarget::webview_window(&prev_lbl),
                                            "dock://os-drag-hover",
                                            OsDragHoverPayload {
                                                active: false,
                                                x: 0,
                                                y: 0,
                                            },
                                        );
                                        last_sent_pos = (i32::MIN, i32::MIN);
                                    }
                                }
                            }
                            thread::sleep(Duration::from_millis(55));
                        } else {
                            thread::sleep(Duration::from_millis(85));
                        }
                    }
                });

            // Lightweight isolated widget telemetry thread (CPU, RAM, Battery + non-blocking Weather/GitHub/Docker/Git)
            let widget_app = app.handle().clone();
            let widget_state = Arc::clone(&state);
            let widget_comp = Arc::clone(&companion_mgr);
            let widget_stop = Arc::clone(&cursor_shutdown);
            let _ = thread::Builder::new()
                .name("dock-widget-telemetry".to_string())
                .spawn(move || {
                    let mut sampler = SystemTelemetrySampler::new();
                    let mut tick: u64 = 0;
                    let weather_busy = Arc::new(AtomicBool::new(false));
                    let github_busy = Arc::new(AtomicBool::new(false));
                    let docker_busy = Arc::new(AtomicBool::new(false));
                    let git_busy = Arc::new(AtomicBool::new(false));
                    let media_busy = Arc::new(AtomicBool::new(false));

                    while !widget_stop.load(Ordering::Relaxed) {
                        // Zero-Overhead Game Auto-Sleep: while a fullscreen app/game is active
                        // and `game_auto_sleep` is enabled, pause heavy background polling
                        // (ports, git, docker, logs, weather, github, agent discovery),
                        // while STILL keeping ultra-lightweight CPU/RAM/GPU live for multi-monitor Top Bar.
                        let game_auto_sleep = widget_state
                            .settings
                            .read()
                            .map(|s| s.game_auto_sleep)
                            .unwrap_or(true);
                        let is_fullscreen_active = widget_state
                            .any_fullscreen_active
                            .load(Ordering::Relaxed)
                            || widget_state
                                .is_fullscreen_hidden
                                .load(Ordering::Relaxed);
                        let sleep_heavy_probes = game_auto_sleep && is_fullscreen_active;

                        let (sys_enabled, media_enabled, agents_enabled, weather_enabled, gh_enabled, ports_enabled, git_enabled, docker_enabled, logs_enabled, city, gh_user, tracked_repo, tracked_log) = widget_state
                            .settings
                            .read()
                            .map(|s| {
                                let topbar = s.show_top_bar;
                                (
                                    topbar || s.enabled_widgets.iter().any(|w| w == "system"),
                                    topbar || s.enabled_widgets.iter().any(|w| w == "media"),
                                    topbar || s.enabled_widgets.iter().any(|w| w == "agents"),
                                    topbar || s.enabled_widgets.iter().any(|w| w == "weather"),
                                    s.enabled_widgets.iter().any(|w| w == "github"),
                                    s.enabled_widgets.iter().any(|w| w == "ports"),
                                    s.enabled_widgets.iter().any(|w| w == "git"),
                                    s.enabled_widgets.iter().any(|w| w == "docker"),
                                    s.enabled_widgets.iter().any(|w| w == "logs"),
                                    s.weather_city.clone(),
                                    s.github_username.clone(),
                                    s.tracked_git_repo.clone(),
                                    s.tracked_log_file.clone(),
                                )
                            })
                            .unwrap_or((true, false, false, false, false, false, false, false, false, "Istanbul".to_string(), String::new(), String::new(), String::new()));

                        let edge_open = widget_state
                            .dock_state
                            .lock()
                            .map(|d| d.agent_center_open)
                            .unwrap_or(false);

                        let mut changed = false;
                        if sys_enabled {
                            let sys = sampler.sample();
                            if let Ok(mut guard) = widget_state.telemetry.write() {
                                guard.system = sys;
                            }
                            changed = true;
                        }
                        if !sleep_heavy_probes
                            && media_enabled
                            && tick % 2 == 0
                            && !media_busy.swap(true, Ordering::AcqRel)
                        {
                            let st_m = Arc::clone(&widget_state);
                            let app_m = widget_app.clone();
                            let flag = Arc::clone(&media_busy);
                            let _ = thread::Builder::new().name("veliq-media-probe".into()).spawn(move || {
                                let media = crate::widgets::media::read_media_session();
                                let snap = st_m
                                    .telemetry
                                    .write()
                                    .map(|mut g| {
                                        g.media = media;
                                        g.clone()
                                    })
                                    .ok();
                                if let Some(s) = snap {
                                    emit_widgets_updated(&app_m, &s);
                                }
                                flag.store(false, Ordering::Release);
                            });
                        }

                        if sleep_heavy_probes {
                            if changed {
                                let snap = widget_state
                                    .telemetry
                                    .read()
                                    .map(|g| g.clone())
                                    .unwrap_or_default();
                                emit_widgets_updated(&widget_app, &snap);
                            }
                            tick = tick.wrapping_add(1);
                            thread::sleep(Duration::from_millis(2000));
                            continue;
                        }

                        // Scan dev listening TCP ports every ~3s via fast Win32 API
                        if (ports_enabled || edge_open) && (tick % 2 == 0) {
                            let ports = scan_listening_dev_ports(widget_state.exclude_pid);
                            if let Ok(mut guard) = widget_state.telemetry.write() {
                                guard.ports = ports;
                            }
                            changed = true;
                        }

                        // Probe Git workspace asynchronously so slow repos never stall CPU/RAM or Ports
                        if (git_enabled || edge_open) && (tick % 3 == 0) && !git_busy.swap(true, Ordering::AcqRel) {
                            let st_git = Arc::clone(&widget_state);
                            let app_git = widget_app.clone();
                            let flag = Arc::clone(&git_busy);
                            let tracked_repo_git = tracked_repo.clone();
                            let _ = thread::Builder::new().name("veliq-git-probe".into()).spawn(move || {
                                let target_repo = if !tracked_repo_git.trim().is_empty() {
                                    Some(tracked_repo_git)
                                } else {
                                    st_git
                                        .agent_store
                                        .snapshot()
                                        .ok()
                                        .and_then(|a| a.projects.into_iter().next().map(|p| p.workspace_path))
                                };
                                if let Some(repo) = target_repo {
                                    let git_stat = probe_git_workspace(&repo);
                                    let snap = st_git.telemetry.write().map(|mut g| {
                                        g.git = Some(git_stat);
                                        g.clone()
                                    }).ok();
                                    if let Some(s) = snap {
                                        emit_widgets_updated(&app_git, &s);
                                    }
                                }
                                flag.store(false, Ordering::Release);
                            });
                        }

                        // Refresh Weather asynchronously every ~15 mins (600 ticks)
                        if weather_enabled && (tick % 600 == 0) && !weather_busy.swap(true, Ordering::AcqRel) {
                            let st_w = Arc::clone(&widget_state);
                            let app_w = widget_app.clone();
                            let flag = Arc::clone(&weather_busy);
                            let _ = thread::Builder::new().name("veliq-weather-probe".into()).spawn(move || {
                                let weather = fetch_weather(&city);
                                let snap = st_w.telemetry.write().map(|mut g| {
                                    g.weather = weather;
                                    g.clone()
                                }).ok();
                                if let Some(s) = snap {
                                    emit_widgets_updated(&app_w, &s);
                                }
                                flag.store(false, Ordering::Release);
                            });
                        }

                        // Refresh GitHub asynchronously every ~5 mins (200 ticks)
                        if gh_enabled && !gh_user.is_empty() && (tick % 200 == 0) && !github_busy.swap(true, Ordering::AcqRel) {
                            let st_gh = Arc::clone(&widget_state);
                            let app_gh = widget_app.clone();
                            let flag = Arc::clone(&github_busy);
                            let _ = thread::Builder::new().name("veliq-github-probe".into()).spawn(move || {
                                let github = fetch_github_activity(&gh_user);
                                let snap = st_gh.telemetry.write().map(|mut g| {
                                    g.github = github;
                                    g.clone()
                                }).ok();
                                if let Some(s) = snap {
                                    emit_widgets_updated(&app_gh, &s);
                                }
                                flag.store(false, Ordering::Release);
                            });
                        }

                        // Poll Docker containers asynchronously every ~6s
                        if (docker_enabled || edge_open) && (tick % 4 == 0) && !docker_busy.swap(true, Ordering::AcqRel) {
                            let st_dk = Arc::clone(&widget_state);
                            let app_dk = widget_app.clone();
                            let flag = Arc::clone(&docker_busy);
                            let _ = thread::Builder::new().name("veliq-docker-probe".into()).spawn(move || {
                                let docker = scan_docker_containers();
                                let snap = st_dk.telemetry.write().map(|mut g| {
                                    g.docker = docker;
                                    g.clone()
                                }).ok();
                                if let Some(s) = snap {
                                    emit_widgets_updated(&app_dk, &s);
                                }
                                flag.store(false, Ordering::Release);
                            });
                        }

                        // Tail configured log (defaulting to veliq's own dock.log) every ~3s when enabled or Edge Panel open
                        if (logs_enabled || edge_open) && (tick % 2 == 0) {
                            let allowed_roots: Vec<std::path::PathBuf> = widget_state
                                .agent_store
                                .snapshot()
                                .map(|s| s.projects)
                                .unwrap_or_default()
                                .into_iter()
                                .map(|p| std::path::PathBuf::from(p.workspace_path))
                                .chain(std::iter::once(widget_state.app_data_dir.clone()))
                                .collect();
                            let log_target = if commands::is_safe_log_path(&tracked_log, &allowed_roots) {
                                tracked_log
                            } else {
                                widget_state.app_data_dir.join("dock.log").to_string_lossy().to_string()
                            };
                            let logs = tail_log_file(&log_target, 32);
                            if let Ok(mut guard) = widget_state.telemetry.write() {
                                guard.logs = logs;
                            }
                            changed = true;
                        }

                        if changed {
                            let snap = widget_state
                                .telemetry
                                .read()
                                .map(|g| g.clone())
                                .unwrap_or_default();
                            emit_widgets_updated(&widget_app, &snap);
                        }

                        // Every ~3s (2 ticks), sync live discovered AI processes/windows only when Agents widget or Edge Panel is active
                        if (agents_enabled || edge_open) && tick % 2 == 0 {
                            let wins = widget_state
                                .registry
                                .read()
                                .map(|r| r.windows.clone())
                                .unwrap_or_default();
                            let discovered = agents::discovery::discover_live_sessions(&wins, &tracked_repo);
                            if let Ok(true) = widget_state.agent_store.sync_discovered_sessions(&discovered) {
                                if let Ok(agent_snap) = widget_state.agent_store.snapshot() {
                                    emit_agents_updated(&widget_app, &agent_snap);
                                    widget_comp.broadcast_agents_changed();
                                }
                            }
                        }

                        // Every ~30s (20 ticks), age out stale/abandoned agent sessions cleanly
                        if tick % 20 == 19 {
                            if let Ok(true) = widget_state.agent_store.sweep_stale_sessions(600, 21_600) {
                                if let Ok(agent_snap) = widget_state.agent_store.snapshot() {
                                    emit_agents_updated(&widget_app, &agent_snap);
                                    widget_comp.broadcast_agents_changed();
                                }
                            }
                        }

                        // Every ~15s (10 ticks), detect LAN IP drift after sleep/wake or Wi-Fi roaming
                        if tick % 10 == 5 {
                            widget_comp.refresh_if_network_changed(&widget_app, &widget_state);
                        }

                        tick = tick.wrapping_add(1);
                        thread::sleep(Duration::from_millis(1500));
                    }
                });

            let pipe_app = app.handle().clone();
            let pipe_comp = Arc::clone(&companion_mgr);
            let pipe_state = Arc::clone(&state);
            let pipe_comp_check = Arc::clone(&companion_mgr);
            let pipe_store_check = Arc::clone(&agent_store);
            let pipe_stop = Arc::clone(&cursor_shutdown);
            agents::pipe::start_pipe_server(
                Arc::clone(&agent_store),
                Arc::clone(&approval_hub),
                move || {
                    pipe_state
                        .settings
                        .read()
                        .map(|s| s.companion_allow_remote_approvals)
                        .unwrap_or(false)
                        && pipe_comp_check.has_connected_approver(&pipe_store_check)
                },
                pipe_stop,
                move |snap| {
                    emit_agents_updated(&pipe_app, &snap);
                    pipe_comp.broadcast_agents_changed();
                },
            );

            // Start sanctioned WH_KEYBOARD_LL hook for optional Win-key & Win+E VELIQ OS shell interception
            {
                let initial = state
                    .settings
                    .read()
                    .map(|s| (s.intercept_win_key, s.intercept_win_e))
                    .unwrap_or((false, false));
                windows::shell_hooks::set_shell_intercept_flags(initial.0, initial.1);
                windows::shell_hooks::start_shell_keyboard_hook(app.handle().clone());
            }

            // Global Hotkeys: Ctrl+Alt+A (Agent Center), Ctrl+Alt+V (Deep Vibe), Ctrl+Alt+L (Desk Studio)
            let hk_app = app.handle().clone();
            let hk_state = Arc::clone(&state);
            let hk_stop = Arc::clone(&cursor_shutdown);
            let hk_tid_worker = Arc::clone(&hotkey_tid_worker);
            let initial_tiling_hotkeys = loaded_settings.global_tiling_hotkeys;
            let _ = thread::Builder::new()
                .name("veliq-hotkeys".to_string())
                .spawn(move || {
                    use ::windows::Win32::Foundation::{HWND, WPARAM};
                    use ::windows::Win32::System::Threading::GetCurrentThreadId;
                    use ::windows::Win32::UI::Input::KeyboardAndMouse::{
                        RegisterHotKey, UnregisterHotKey, MOD_ALT, MOD_CONTROL, MOD_SHIFT, MOD_WIN,
                    };
                    use ::windows::Win32::UI::WindowsAndMessaging::{
                        GetMessageW, PeekMessageW, MSG, PM_NOREMOVE, WM_HOTKEY,
                    };

                    unsafe fn set_tiling_hotkeys(enable: bool) {
                        for id in 6..=36 {
                            let _ = UnregisterHotKey(HWND(std::ptr::null_mut()), id);
                        }
                        if !enable {
                            return;
                        }
                        // Manual snap hotkeys (Ctrl+Alt+Arrows / M)
                        let _ = RegisterHotKey(HWND(std::ptr::null_mut()), 6, MOD_CONTROL | MOD_ALT, 0x25);
                        let _ = RegisterHotKey(HWND(std::ptr::null_mut()), 7, MOD_CONTROL | MOD_ALT, 0x27);
                        let _ = RegisterHotKey(HWND(std::ptr::null_mut()), 8, MOD_CONTROL | MOD_ALT, 0x26);
                        let _ = RegisterHotKey(HWND(std::ptr::null_mut()), 9, MOD_CONTROL | MOD_ALT, 0x28);
                        let _ = RegisterHotKey(HWND(std::ptr::null_mut()), 10, MOD_CONTROL | MOD_ALT, 0x4D);
                        // AltGr-safe & VS Code-safe Hyprland bindings (Win+Alt+... / Win+Alt+Shift+...)
                        for n in 0u32..5 {
                            let _ = RegisterHotKey(HWND(std::ptr::null_mut()), 11 + n as i32, MOD_WIN | MOD_ALT, 0x31 + n);
                            let _ = RegisterHotKey(HWND(std::ptr::null_mut()), 16 + n as i32, MOD_WIN | MOD_ALT | MOD_SHIFT, 0x31 + n);
                        }
                        let _ = RegisterHotKey(HWND(std::ptr::null_mut()), 21, MOD_WIN | MOD_ALT, 0x0D); // Enter -> Terminal
                        let _ = RegisterHotKey(HWND(std::ptr::null_mut()), 22, MOD_WIN | MOD_ALT, 0x51); // Q -> Close active user window
                        let _ = RegisterHotKey(HWND(std::ptr::null_mut()), 23, MOD_WIN | MOD_ALT, 0x54); // T -> Toggle BSP
                        let _ = RegisterHotKey(HWND(std::ptr::null_mut()), 24, MOD_WIN | MOD_ALT, 0x46); // F -> Toggle Float
                        let _ = RegisterHotKey(HWND(std::ptr::null_mut()), 25, MOD_WIN | MOD_ALT, 0x53); // S -> Swap Master
                        let _ = RegisterHotKey(HWND(std::ptr::null_mut()), 26, MOD_WIN | MOD_ALT, 0x25); // Focus Left
                        let _ = RegisterHotKey(HWND(std::ptr::null_mut()), 27, MOD_WIN | MOD_ALT, 0x27); // Focus Right
                        let _ = RegisterHotKey(HWND(std::ptr::null_mut()), 28, MOD_WIN | MOD_ALT, 0x26); // Focus Up
                        let _ = RegisterHotKey(HWND(std::ptr::null_mut()), 29, MOD_WIN | MOD_ALT, 0x28); // Focus Down
                        let _ = RegisterHotKey(HWND(std::ptr::null_mut()), 30, MOD_WIN | MOD_ALT, 0x5A); // Z -> Monocle
                        let _ = RegisterHotKey(HWND(std::ptr::null_mut()), 31, MOD_WIN | MOD_ALT, 0xDB); // [ -> Shrink master
                        let _ = RegisterHotKey(HWND(std::ptr::null_mut()), 32, MOD_WIN | MOD_ALT, 0xDD); // ] -> Grow master
                        let _ = RegisterHotKey(HWND(std::ptr::null_mut()), 33, MOD_WIN | MOD_ALT | MOD_SHIFT, 0x25); // Swap Left
                        let _ = RegisterHotKey(HWND(std::ptr::null_mut()), 34, MOD_WIN | MOD_ALT | MOD_SHIFT, 0x27); // Swap Right
                        let _ = RegisterHotKey(HWND(std::ptr::null_mut()), 35, MOD_WIN | MOD_ALT | MOD_SHIFT, 0x26); // Swap Up
                        let _ = RegisterHotKey(HWND(std::ptr::null_mut()), 36, MOD_WIN | MOD_ALT | MOD_SHIFT, 0x28); // Swap Down
                    }

                    unsafe {
                        let mut msg = MSG::default();
                        // Create thread message queue BEFORE publishing TID
                        let _ = PeekMessageW(&mut msg, HWND(std::ptr::null_mut()), 0, 0, PM_NOREMOVE);
                        let tid = GetCurrentThreadId();
                        hk_tid_worker.store(tid, Ordering::SeqCst);
                        HOTKEY_THREAD_ID.store(tid, Ordering::SeqCst);
                        let _ = RegisterHotKey(
                            HWND(std::ptr::null_mut()),
                            1,
                            MOD_CONTROL | MOD_ALT,
                            0x41, // 'A'
                        );
                        let _ = RegisterHotKey(
                            HWND(std::ptr::null_mut()),
                            2,
                            MOD_CONTROL | MOD_ALT,
                            0x56, // 'V'
                        );
                        let _ = RegisterHotKey(
                            HWND(std::ptr::null_mut()),
                            3,
                            MOD_CONTROL | MOD_ALT,
                            0x4C, // 'L'
                        );
                        let _ = RegisterHotKey(
                            HWND(std::ptr::null_mut()),
                            4,
                            MOD_CONTROL | MOD_ALT,
                            0x20, // VK_SPACE — Omni Command Palette
                        );
                        let _ = RegisterHotKey(
                            HWND(std::ptr::null_mut()),
                            5,
                            MOD_CONTROL | MOD_ALT,
                            0x4B, // 'K' — Master Hotkey Cheat Sheet
                        );
                        set_tiling_hotkeys(initial_tiling_hotkeys);
                        while !hk_stop.load(Ordering::Relaxed)
                            && GetMessageW(&mut msg, HWND(std::ptr::null_mut()), 0, 0).0 > 0
                        {
                            if msg.message == WM_SYNC_TILING_HOTKEYS {
                                set_tiling_hotkeys(msg.wParam.0 != 0);
                                continue;
                            }
                            if msg.message == WM_HOTKEY {
                                match msg.wParam {
                                    WPARAM(1) => {
                                        if let Ok(mut ds) = hk_state.dock_state.lock() {
                                            let next = !ds.agent_center_open;
                                            ds.agent_center_open = next;
                                            ds.agent_center_opened_at = if next {
                                                Some(std::time::Instant::now())
                                            } else {
                                                None
                                            };
                                        }
                                        hk_state.sync_dock_window(&hk_app);
                                    }
                                    WPARAM(2) => {
                                        emit_vibe_toggled(&hk_app);
                                    }
                                    WPARAM(3) => {
                                        let open_now = hk_state
                                            .dock_state
                                            .lock()
                                            .map(|mut ds| {
                                                let was_open = ds.layout_orbit_open;
                                                if !was_open {
                                                    ds.layout_orbit_open = true;
                                                    ds.layout_orbit_studio = false;
                                                    ds.layout_orbit_opened_at =
                                                        Some(std::time::Instant::now());
                                                    ds.layout_orbit_anchor_x = 0.0;
                                                    ds.layout_orbit_anchor_y = 0.0;
                                                }
                                                was_open
                                            })
                                            .unwrap_or(false);
                                        emit_layout_orbit(
                                            &hk_app,
                                            &LayoutOrbitNotice {
                                                open: true,
                                                phase: if open_now {
                                                    "hide".to_string()
                                                } else {
                                                    "show".to_string()
                                                },
                                            },
                                        );
                                        if !open_now {
                                            hk_state.sync_dock_window(&hk_app);
                                        }
                                    }
                                    WPARAM(4) | WPARAM(5) => {
                                        let target_kind = if msg.wParam == WPARAM(4) {
                                            "command-palette"
                                        } else {
                                            "cheat-sheet"
                                        };
                                        let next_panel = {
                                            let mut ds = hk_state
                                                .dock_state
                                                .lock()
                                                .unwrap_or_else(|p| p.into_inner());
                                            let already = ds.panel_state.kind == target_kind;
                                            let next = dock::controller::PanelState {
                                                kind: if already {
                                                    "none".to_string()
                                                } else {
                                                    target_kind.to_string()
                                                },
                                                popover_id: None,
                                                context_app_key: None,
                                                source_label: "dock".to_string(),
                                            };
                                            ds.panel_shown_at = None;
                                            ds.panel_opened_at = if already {
                                                None
                                            } else {
                                                Some(std::time::Instant::now())
                                            };
                                            ds.panel_anchor_x = None;
                                            ds.panel_anchor_y = None;
                                            ds.panel_state = next.clone();
                                            next
                                        };
                                        events::emit_panel_changed(&hk_app, &next_panel);
                                        hk_state.sync_dock_window(&hk_app);
                                    }
                                    WPARAM(6) | WPARAM(7) | WPARAM(8) | WPARAM(9) | WPARAM(10) => {
                                        let enabled = hk_state
                                            .settings
                                            .read()
                                            .map(|s| s.global_tiling_hotkeys)
                                            .unwrap_or(true);
                                        if enabled {
                                            let mode = match msg.wParam {
                                                WPARAM(6) => "left",
                                                WPARAM(7) => "right",
                                                WPARAM(8) => "maximize",
                                                WPARAM(9) => "center",
                                                _ => "next_monitor",
                                            };
                                            let _ = crate::windows::activation::tile_last_user_window(
                                                mode,
                                                hk_state.exclude_pid,
                                            );
                                        }
                                    }
                                    WPARAM(11..=36) => {
                                        let id = msg.wParam.0;
                                        let st_bg = Arc::clone(&hk_state);
                                        let app_bg = hk_app.clone();
                                        let _ = std::thread::spawn(move || {
                                            let enabled = st_bg
                                                .settings
                                                .read()
                                                .map(|s| s.global_tiling_hotkeys)
                                                .unwrap_or(true);
                                            if !enabled {
                                                return;
                                            }
                                            match id {
                                                11..=15 => {
                                                    let ws = (id - 10) as u8;
                                                    let wins = {
                                                        let reg = st_bg.registry.read().unwrap_or_else(|p| p.into_inner());
                                                        reg.windows.clone()
                                                    };
                                                    let snap = crate::windows::tiler::switch_workspace(ws, &wins);
                                                    if let Ok(guard) = st_bg.tracker.lock() {
                                                        if let Some(t) = guard.as_ref() {
                                                            t.trigger_refresh();
                                                        }
                                                    }
                                                    let _ = app_bg.emit("veliq://workspaces-updated", &snap);
                                                    dock::controller::show_sway_osd(
                                                        &app_bg,
                                                        format!("WS {}", snap.active),
                                                        format!("{} window(s)", snap.counts[(snap.active.saturating_sub(1)) as usize]),
                                                        None,
                                                    );
                                                }
                                                16..=20 => {
                                                    let ws = (id - 15) as u8;
                                                    let (target, wins) = {
                                                        let reg = st_bg.registry.read().unwrap_or_else(|p| p.into_inner());
                                                        (reg.last_user_hwnd, reg.windows.clone())
                                                    };
                                                    if let Some(ah) = target {
                                                        let snap = crate::windows::tiler::move_window_to_workspace(ah, ws);
                                                        crate::windows::tiler::reconcile_windows(&wins, None, true);
                                                        if let Ok(guard) = st_bg.tracker.lock() {
                                                            if let Some(t) = guard.as_ref() {
                                                                t.trigger_refresh();
                                                            }
                                                        }
                                                        let _ = app_bg.emit("veliq://workspaces-updated", &snap);
                                                        dock::controller::show_sway_osd(
                                                            &app_bg,
                                                            format!("-> WS {ws}"),
                                                            "Moved window",
                                                            None,
                                                        );
                                                    }
                                                }
                                                21 => {
                                                    let launched = std::process::Command::new("wt.exe").spawn().is_ok()
                                                        || std::process::Command::new("powershell.exe").spawn().is_ok();
                                                    if launched {
                                                        dock::controller::show_sway_osd(&app_bg, "TERMINAL", "Launched", None);
                                                    }
                                                }
                                                22 => {
                                                    let target = st_bg
                                                        .registry
                                                        .read()
                                                        .ok()
                                                        .and_then(|r| r.last_user_hwnd);
                                                    if let Some(ah) = target {
                                                        let _ = crate::windows::tiler::close_active_window(ah);
                                                    }
                                                }
                                                23 => {
                                                    let mut next = st_bg
                                                        .settings
                                                        .read()
                                                        .unwrap_or_else(|p| p.into_inner())
                                                        .clone();
                                                    next.auto_tiling = !next.auto_tiling;
                                                    let on = next.auto_tiling;
                                                    let _ = st_bg.persist_and_broadcast_settings(&app_bg, next, false);
                                                    dock::controller::show_sway_osd(
                                                        &app_bg,
                                                        if on { "BSP ON" } else { "FLOAT" },
                                                        if on { "Auto-tiling active" } else { "Manual window layout" },
                                                        None,
                                                    );
                                                }
                                                24 => {
                                                    let (target, wins) = {
                                                        let reg = st_bg.registry.read().unwrap_or_else(|p| p.into_inner());
                                                        (reg.last_user_hwnd, reg.windows.clone())
                                                    };
                                                    if let Some(ah) = target {
                                                        let (is_float, snap) = crate::windows::tiler::toggle_float_window(ah, &wins);
                                                        let _ = app_bg.emit("veliq://workspaces-updated", &snap);
                                                        dock::controller::show_sway_osd(
                                                            &app_bg,
                                                            if is_float { "FLOAT" } else { "TILED" },
                                                            "Active window",
                                                            None,
                                                        );
                                                    }
                                                }
                                                25 => {
                                                    let (target, wins) = {
                                                        let reg = st_bg.registry.read().unwrap_or_else(|p| p.into_inner());
                                                        (reg.last_user_hwnd, reg.windows.clone())
                                                    };
                                                    if let Some(ah) = target {
                                                        let snap = crate::windows::tiler::swap_with_master(ah, &wins);
                                                        let _ = app_bg.emit("veliq://workspaces-updated", &snap);
                                                        dock::controller::show_sway_osd(&app_bg, "MASTER", "Swapped primary pane", None);
                                                    }
                                                }
                                                26..=29 => {
                                                    let dir = match id {
                                                        26 => "left",
                                                        27 => "right",
                                                        28 => "up",
                                                        _ => "down",
                                                    };
                                                    let (target, wins) = {
                                                        let reg = st_bg.registry.read().unwrap_or_else(|p| p.into_inner());
                                                        (reg.last_user_hwnd, reg.windows.clone())
                                                    };
                                                    if let Some(ah) = target {
                                                        let _ = crate::windows::tiler::focus_direction(dir, ah, &wins);
                                                    }
                                                }
                                                30 => {
                                                    let (target, wins) = {
                                                        let reg = st_bg.registry.read().unwrap_or_else(|p| p.into_inner());
                                                        (reg.last_user_hwnd, reg.windows.clone())
                                                    };
                                                    if let Some(ah) = target {
                                                        let (on, snap) = crate::windows::tiler::toggle_monocle(ah, &wins);
                                                        let _ = app_bg.emit("veliq://workspaces-updated", &snap);
                                                        dock::controller::show_sway_osd(
                                                            &app_bg,
                                                            if on { "MONOCLE" } else { "BSP GRID" },
                                                            if on { "Full canvas focus" } else { "Restored panes" },
                                                            None,
                                                        );
                                                    }
                                                }
                                                31 | 32 => {
                                                    let delta = if id == 31 { -0.05 } else { 0.05 };
                                                    let wins = {
                                                        let reg = st_bg.registry.read().unwrap_or_else(|p| p.into_inner());
                                                        reg.windows.clone()
                                                    };
                                                    let (pct, snap) = crate::windows::tiler::adjust_master_ratio(delta, &wins);
                                                    let _ = app_bg.emit("veliq://workspaces-updated", &snap);
                                                    dock::controller::show_sway_osd(
                                                        &app_bg,
                                                        "SPLIT",
                                                        format!("Master {pct}%"),
                                                        Some(pct),
                                                    );
                                                }
                                                33..=36 => {
                                                    let dir = match id {
                                                        33 => "left",
                                                        34 => "right",
                                                        35 => "up",
                                                        _ => "down",
                                                    };
                                                    let (target, wins) = {
                                                        let reg = st_bg.registry.read().unwrap_or_else(|p| p.into_inner());
                                                        (reg.last_user_hwnd, reg.windows.clone())
                                                    };
                                                    if let Some(ah) = target {
                                                        let snap = crate::windows::tiler::swap_direction(dir, ah, &wins);
                                                        let _ = app_bg.emit("veliq://workspaces-updated", &snap);
                                                        dock::controller::show_sway_osd(
                                                            &app_bg,
                                                            "SWAP",
                                                            dir.to_uppercase(),
                                                            None,
                                                        );
                                                    }
                                                }
                                                _ => {}
                                            }
                                        });
                                    }
                                    _ => {}
                                }
                            }
                        }
                        HOTKEY_THREAD_ID.store(0, Ordering::SeqCst);
                        for id in 1..=36 {
                            let _ = UnregisterHotKey(HWND(std::ptr::null_mut()), id);
                        }
                    }
                });

            widgets::clipboard::start_clipboard_watcher(
                app.handle().clone(),
                Arc::clone(&cursor_shutdown),
            );

            setup_tray(app)?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_dock_snapshot,
            commands::activate_window,
            commands::minimize_window,
            commands::close_window,
            commands::snap_window,
            commands::capture_window_preview,
            commands::launch_app,
            commands::open_start_menu,
            commands::open_shell_view,
            commands::pin_app,
            commands::unpin_app,
            commands::reorder_pinned_apps,
            commands::get_monitors,
            commands::get_taskbar_state,
            commands::open_windows_taskbar_settings,
            commands::open_windows_quick_panel,
            commands::get_wallpaper_accent,
            commands::set_dock_content_width,
            commands::get_settings,
            commands::update_settings,
            commands::get_panel_state,
            commands::open_panel,
            commands::get_widget_telemetry,
            commands::media_control,
            commands::media_seek,
            commands::get_quick_controls_state,
            commands::set_system_volume,
            commands::set_system_muted,
            commands::set_display_brightness,
            commands::toggle_system_radio,
            commands::get_notes,
            commands::save_notes_list,
            commands::list_recent_downloads,
            commands::open_file_path,
            commands::open_file_with_app,
            commands::open_files_with_app,
            commands::spring_load_window,
            commands::system_power_action,
            commands::switch_virtual_desktop,
            commands::get_power_status,
            commands::set_power_profile,
            commands::set_caffeine,
            commands::set_night_light,
            commands::set_charge_guard,
            commands::refresh_integrations,
            commands::set_github_token,
            commands::refresh_windows,
            commands::get_agent_center_snapshot,
            commands::get_agent_hooks_status,
            commands::install_agent_hook,
            commands::uninstall_agent_hook,
            commands::add_agent_task,
            commands::toggle_agent_task,
            commands::delete_agent_task,
            commands::dismiss_agent_session,
            commands::focus_agent_workspace,
            commands::reveal_workspace,
            commands::record_focus_session,
            commands::toggle_agent_center,
            commands::get_agent_center_open,
            commands::set_agent_center_detached,
            commands::kill_dev_port,
            commands::trigger_git_checkpoint,
            commands::refresh_dev_telemetry,
            commands::minimize_distractions_for_vibe,
            commands::restore_distractions_from_vibe,
            commands::get_snippets,
            commands::save_snippets_list,
            commands::pick_screen_color,
            commands::probe_industrial_network,
            commands::toggle_client_pitch_mode,
            commands::open_network_adapters,
            commands::open_task_manager,
            commands::open_resource_monitor,
            commands::close_hover_panel_if_outside,
            commands::get_system_process_details,
            commands::get_wifi_details,
            commands::connect_wifi,
            commands::disconnect_wifi,
            commands::forget_wifi_profile,
            commands::get_bluetooth_details,
            commands::set_bluetooth_device_connected,
            commands::remove_bluetooth_device,
            commands::set_watched_game_window,
            commands::get_gaming_watchdog_status,
            commands::capture_gaming_watchdog_snapshot,
            commands::get_audio_mixer_snapshot,
            commands::set_app_audio_volume,
            commands::set_app_audio_mute,
            commands::set_mic_mute,
            commands::ping_game_server,
            commands::list_recent_clips,
            commands::copy_clip_image_to_clipboard,
            commands::docker_action,
            commands::get_dockctl_mcp_config,
            commands::get_companion_status,
            commands::create_companion_pairing,
            commands::list_companion_pending_pairs,
            commands::approve_companion_pair,
            commands::reject_companion_pair,
            commands::list_companion_devices,
            commands::update_companion_device_role,
            commands::revoke_companion_device,
            commands::decide_pending_approval,
            commands::get_audit_logs,
            commands::get_macros,
            commands::save_macros_list,
            commands::run_safe_macro,
            commands::add_qa_issue_cmd,
            commands::get_qa_attachment_data_url,
            commands::log_ui_error,
            commands::list_work_layouts,
            commands::layout_window_previews,
            commands::ensure_resume_layout,
            commands::stamp_resume_layout,
            commands::save_work_layout,
            commands::rename_work_layout,
            commands::delete_work_layout,
            commands::apply_work_layout,
            commands::update_work_layout,
            commands::update_work_layout_profile,
            commands::remove_layout_window,
            commands::set_work_layout_focus,
            commands::duplicate_work_layout,
            commands::create_template_work_layout,
            commands::add_live_window_to_layout,
            commands::set_work_layout_window_mode,
            commands::clear_work_layout_windows,
            commands::pick_layout_paths,
            commands::add_layout_pins,
            commands::remove_layout_pin,
            commands::work_layout_drift,
            commands::toggle_layout_orbit,
            commands::local_ai_status,
            commands::local_ai_quick_assist,
            commands::local_ai_docs_search,
            commands::local_ai_voice_speak,
            commands::local_ai_voice_transcribe,
            commands::local_ai_docs_upload,
            commands::local_ai_docs_analyze,
            commands::local_ai_docs_convert,
            commands::local_ai_warmup,
            commands::local_ai_chat_stream,
            commands::local_ai_chat_cancel,
            commands::local_ai_chat_active_streams,
            commands::pico_chat_load,
            commands::pico_chat_save,
            commands::local_ai_models,
            commands::local_ai_switch_model,
            commands::local_ai_control,
            commands::local_ai_docs_list,
            commands::local_ai_docs_delete,
            commands::local_ai_desktop_context,
            commands::local_ai_ecosystem_status,
            commands::local_ai_ecosystem_control,
            commands::local_ai_setup_status,
            commands::local_ai_install_target,
            commands::local_ai_cancel_install,
            commands::sync_external_themes,
            commands::get_global_theme_status,
            commands::sync_global_themes,
            commands::restore_global_themes,
            commands::kill_process_by_exe,
            commands::list_folder_entries,
            commands::reveal_file_in_explorer,
            commands::get_clipboard_history,
            commands::copy_clipboard_item,
            commands::toggle_pin_clipboard_item,
            commands::delete_clipboard_item,
            commands::clear_clipboard_history,
            commands::set_clipboard_paused,
            commands::tile_active_window,
            commands::trigger_screen_snip,
            commands::list_community_themes,
            commands::import_community_theme,
            commands::delete_community_theme,
            commands::open_themes_folder,
            commands::get_debloat_status,
            commands::set_debloat_tweak,
            commands::apply_dev_debloat_profile,
            commands::restore_all_debloat_defaults,
            commands::list_directory_detailed,
            commands::read_file_preview,
            commands::create_directory_at,
            commands::open_path_default,
            commands::open_path_in_tool,
            commands::list_installed_apps,
            commands::launch_installed_app,
            commands::run_power_action,
            commands::activate_veliq_os_mode,
            commands::restore_windows_mode,
            commands::open_veliq_files_window,
            commands::rename_entry,
            commands::delete_to_trash,
            commands::copy_or_move_entry,
            commands::get_windhawk_status,
            commands::install_windhawk,
            commands::open_windhawk_mods,
            commands::apply_windhawk_live_theme,
            commands::get_workspace_snapshot,
            commands::switch_tiler_workspace,
            commands::move_active_to_workspace,
            commands::retile_now,
            commands::toggle_active_float,
            commands::swap_active_master,
            commands::list_dev_stack_tools,
            commands::install_dev_stack_tool,
            commands::export_dotfiles_json,
            commands::import_dotfiles_json,
            commands::toggle_active_monocle,
            commands::adjust_tiler_ratio,
            commands::swap_tiler_direction,
            commands::activate_pure_omarchy_preset,
            commands::list_web_apps,
            commands::save_web_app,
            commands::delete_web_app,
            commands::launch_web_app,
            commands::emit_sway_osd,
            commands::get_last_sway_osd,
            commands::list_display_monitors,
            commands::apply_display_mode,
            commands::set_display_topology,
            commands::set_hibernate_enabled,
            commands::hibernate_now,
            commands::open_screensaver_window,
            commands::list_ai_cli_tools,
            commands::install_ai_cli_tool,
            commands::launch_ai_dev_layout,
            commands::capture_fullscreen_screenshot,
            commands::ocr_clipboard_image,
            commands::toggle_screen_recording,
            commands::get_screen_recording_status,
            commands::list_system_tray_apps,
            commands::activate_tray_app,
            commands::open_windows_tray_overflow,
            commands::list_dock_plugins,
            commands::create_sample_plugin,
            commands::delete_dock_plugin,
            commands::open_plugins_folder,
            commands::detect_note_destinations,
            commands::synthesize_and_export_voice_note,
            commands::get_automations_snapshot,
            commands::update_automations_config,
            commands::clear_automation_runs,
            commands::run_morning_brief_now,
            commands::run_doc_analysis_file,
            commands::run_voice_to_tasks_file,
            commands::test_hitl_approval_gate,
            commands::open_automation_folder,
            commands::create_project_space,
            commands::get_spaces_meta,
            commands::acknowledge_space_done,
            commands::set_layout_orbit_studio,
            commands::layout_orbit_origin,
            commands::finish_layout_orbit,
            commands::quit_app,
        ])
        .build(tauri::generate_context!())
        .expect("Error while building Tauri application")
        .run(move |app_handle, event| {
            match event {
                RunEvent::WindowEvent {
                    label,
                    event: tauri::WindowEvent::Focused(false),
                    ..
                } if label == "dock-panel" => {
                    if let Some(state) = app_handle.try_state::<Arc<AppState>>() {
                        // Do NOT dismiss if focus shifted to a WebView2 <select> dropdown, native file dialog (#32770),
                        // or while the pointer is still inside dock-panel / any dock bar (click-toggle handles itself).
                        if fg_is_webview_popup_or_dialog()
                            || cursor_in_window_label(app_handle, "dock-panel")
                        {
                            // Keep panel alive for dropdowns / file pickers
                        } else {
                            let closed_panel = {
                                let mut ds = state
                                    .dock_state
                                    .lock()
                                    .unwrap_or_else(|poisoned| poisoned.into_inner());
                                let allow_dismiss = ds.panel_state.kind != "none"
                                    && ds.panel_state.kind != "settings"
                                    && ds
                                        .panel_shown_at
                                        .map(|t| t.elapsed() >= Duration::from_millis(180))
                                        .unwrap_or(false);
                                if allow_dismiss {
                                    let prev_kind = ds.panel_state.kind.clone();
                                    let prev_pop = ds.panel_state.popover_id.clone();
                                    ds.panel_closed_at =
                                        Some((std::time::Instant::now(), prev_kind, prev_pop));
                                    ds.panel_state = dock::controller::PanelState {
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
                                } else {
                                    None
                                }
                            };
                            if let Some(panel) = closed_panel {
                                crate::events::emit_panel_changed(app_handle, &panel);
                                state.sync_dock_window(app_handle);
                            }
                        }
                    }
                }
                RunEvent::WindowEvent {
                    label,
                    event: tauri::WindowEvent::Focused(false),
                    ..
                } if label == "layout-orbit" => {
                    if let Some(state) = app_handle.try_state::<Arc<AppState>>() {
                        let allow = state
                            .dock_state
                            .lock()
                            .map(|ds| {
                                ds.layout_orbit_open
                                    && !ds.layout_picker_open
                                    && ds
                                        .layout_orbit_opened_at
                                        .map(|opened| opened.elapsed() >= Duration::from_millis(180))
                                        .unwrap_or(false)
                            })
                            .unwrap_or(false);
                        if allow {
                            emit_layout_orbit(
                                app_handle,
                                &LayoutOrbitNotice {
                                    open: true,
                                    phase: "hide".into(),
                                },
                            );
                        }
                    }
                }
                RunEvent::WindowEvent {
                    label,
                    event: tauri::WindowEvent::Focused(false),
                    ..
                } if label == "agent-center" => {
                    if let Some(state) = app_handle.try_state::<Arc<AppState>>() {
                        let pinned = state
                            .settings
                            .read()
                            .map(|s| s.edge_panel_pinned)
                            .unwrap_or(true);
                        if !pinned
                            && !fg_is_webview_popup_or_dialog()
                            && !cursor_in_window_label(app_handle, "agent-center")
                            && !cursor_in_any_dock(app_handle)
                        {
                            let closed = state
                                .dock_state
                                .lock()
                                .map(|mut ds| {
                                    let ready = ds.agent_center_open
                                        && ds
                                            .agent_center_opened_at
                                            .map(|t| t.elapsed() >= Duration::from_millis(200))
                                            .unwrap_or(false);
                                    if ready {
                                        ds.agent_center_open = false;
                                        ds.agent_center_opened_at = None;
                                        true
                                    } else {
                                        false
                                    }
                                })
                                .unwrap_or(false);
                            if closed {
                                state.sync_dock_window(app_handle);
                            }
                        }
                    }
                }
                RunEvent::WindowEvent {
                    label,
                    event: tauri::WindowEvent::ScaleFactorChanged { .. },
                    ..
                } if label == "dock" || (label.starts_with("dock-") && label != "dock-panel") => {
                    if let Some(state) = app_handle.try_state::<Arc<AppState>>() {
                        state.sync_dock_window(app_handle);
                    }
                }
                RunEvent::Exit => {
                    info!("Application exiting, stopping WindowTracker and watchers");
                    cursor_shutdown_exit.store(true, Ordering::SeqCst);
                    let tid = hotkey_tid_exit.load(Ordering::SeqCst);
                    if tid != 0 {
                        use ::windows::Win32::Foundation::{LPARAM, WPARAM};
                        use ::windows::Win32::UI::WindowsAndMessaging::{PostThreadMessageW, WM_QUIT};
                        unsafe {
                            let _ = PostThreadMessageW(tid, WM_QUIT, WPARAM(0), LPARAM(0));
                        }
                    }
                    if let Some(comp) = app_handle.try_state::<Arc<CompanionManager>>() {
                        comp.stop();
                    }
                    // Stop WindowTracker & shell hooks FIRST so no late WinEvent can re-apply DWM chrome
                    if let Some(state) = app_handle.try_state::<Arc<AppState>>() {
                        if let Ok(mut guard) = state.tracker.lock() {
                            if let Some(mut tracker) = guard.take() {
                                tracker.stop();
                            }
                        }
                        windows::shell_hooks::stop_shell_keyboard_hook();
                    }
                    dock::controller::close_sway_osd(app_handle);
                    widgets::power::cleanup_power_on_exit();
                    widgets::capture::cleanup_recording_on_exit();
                    windows::tiler::restore_all_on_exit();
                    cleanup_main_runtime();
                }
                _ => {}
            }
        });
}

fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    let center_item = MenuItem::with_id(app, "toggle_center", "Agent Center (Ctrl+Alt+A)", true, None::<&str>)?;
    let toggle_item = MenuItem::with_id(app, "toggle_dock", "Show / Hide Dock", true, None::<&str>)?;
    let refresh_item = MenuItem::with_id(app, "refresh", "Refresh Windows", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit veliq.", true, None::<&str>)?;

    let menu = Menu::with_items(app, &[&center_item, &toggle_item, &refresh_item, &quit_item])?;

    let mut builder = TrayIconBuilder::new()
        .menu(&menu)
        .tooltip("veliq")
        .on_menu_event(|app, event| match event.id.as_ref() {
            "toggle_center" => {
                if let Some(state) = app.try_state::<Arc<AppState>>() {
                    {
                        let mut ds = state
                            .dock_state
                            .lock()
                            .unwrap_or_else(|poisoned| poisoned.into_inner());
                        let next = !ds.agent_center_open;
                        ds.agent_center_open = next;
                        ds.agent_center_opened_at = if next {
                            Some(std::time::Instant::now())
                        } else {
                            None
                        };
                    }
                    state.sync_dock_window(app);
                }
            }
            "toggle_dock" => {
                if let Some(state) = app.try_state::<Arc<AppState>>() {
                    {
                        let mut ds = state
                            .dock_state
                            .lock()
                            .unwrap_or_else(|poisoned| poisoned.into_inner());
                        ds.manually_hidden = !ds.manually_hidden;
                    }
                    state.sync_dock_window(app);
                }
            }
            "refresh" => {
                if let Some(state) = app.try_state::<Arc<AppState>>() {
                    WindowTracker::refresh_registry(&state.registry, state.exclude_pid);
                    state.sync_dock_window(app);
                    let snapshot = state.build_snapshot();
                    emit_windows_updated(app, &snapshot);
                }
            }
            "quit" => {
                if let Some(state) = app.try_state::<Arc<AppState>>() {
                    if let Ok(mut guard) = state.tracker.lock() {
                        if let Some(mut tracker) = guard.take() {
                            tracker.stop();
                        }
                    }
                }
                widgets::power::cleanup_power_on_exit();
                widgets::capture::cleanup_recording_on_exit();
                cleanup_main_runtime();
                app.exit(0);
            }
            _ => {}
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}

fn is_transient_popup_class(hwnd: ::windows::Win32::Foundation::HWND) -> bool {
    use ::windows::Win32::UI::WindowsAndMessaging::GetClassNameW;
    if hwnd.0.is_null() {
        return false;
    }
    let mut buf = [0u16; 64];
    let len = unsafe { GetClassNameW(hwnd, &mut buf) };
    if len <= 0 {
        return false;
    }
    let cls = String::from_utf16_lossy(&buf[..len as usize]);
    cls.starts_with("Chrome_WidgetWin_") || cls == "#32770" || cls == "ComboLBox"
}

fn fg_is_webview_popup_or_dialog() -> bool {
    use ::windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    let fg = unsafe { GetForegroundWindow() };
    is_transient_popup_class(fg)
}

fn cursor_in_window_label(app: &tauri::AppHandle, label: &str) -> bool {
    use ::windows::Win32::Foundation::POINT;
    use ::windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
    let Some(win) = app.get_webview_window(label) else {
        return false;
    };
    let mut pt = POINT::default();
    if unsafe { GetCursorPos(&mut pt).is_err() } {
        return false;
    }
    pt_in_win_rect(&win, pt.x, pt.y)
}

fn cursor_in_any_dock(app: &tauri::AppHandle) -> bool {
    use ::windows::Win32::Foundation::POINT;
    use ::windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
    let mut pt = POINT::default();
    if unsafe { GetCursorPos(&mut pt).is_err() } {
        return false;
    }
    pt_in_any_dock_bar(app, pt.x, pt.y)
}

fn pt_in_win_rect(win: &tauri::WebviewWindow, x: i32, y: i32) -> bool {
    use ::windows::Win32::Foundation::{HWND, RECT};
    use ::windows::Win32::UI::WindowsAndMessaging::GetWindowRect;

    let Ok(raw_hwnd) = win.hwnd() else {
        return false;
    };
    let mut rc = RECT::default();
    // SAFETY: Queries screen-space bounds of an existing Tauri HWND.
    let ok = unsafe { GetWindowRect(HWND(raw_hwnd.0 as *mut _), &mut rc).is_ok() };
    ok && x >= rc.left && x <= rc.right && y >= rc.top && y <= rc.bottom
}

fn pt_in_any_dock_bar(app: &tauri::AppHandle, x: i32, y: i32) -> bool {
    if let Some(w) = app.get_webview_window("dock") {
        if pt_in_win_rect(&w, x, y) {
            return true;
        }
    }
    for idx in 1..8 {
        if let Some(w) = app.get_webview_window(&format!("dock-{idx}")) {
            if pt_in_win_rect(&w, x, y) {
                return true;
            }
        }
    }
    false
}

/// Closes transient popovers/menus (`dock-panel` popovers, `layout-orbit`, unpinned `agent-center`)
/// whenever the user clicks outside their bounds on the screen or switches foreground to another app.
fn dismiss_outside_popups_if_needed(
    app: &tauri::AppHandle,
    state: &AppState,
    edge_pinned: bool,
    prev_lmb: &mut bool,
    prev_rmb: &mut bool,
    prev_fg_hwnd: &mut isize,
) -> bool {
    use ::windows::Win32::Foundation::POINT;
    use ::windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState;
    use ::windows::Win32::UI::WindowsAndMessaging::{
        GetCursorPos, GetForegroundWindow, GetWindowThreadProcessId,
    };

    // SAFETY: Read-only OS pointer/key/foreground queries.
    let (lmb_down, rmb_down, pt, fg_hwnd, fg_pid) = unsafe {
        let lmb = (GetAsyncKeyState(0x01) as u16 & 0x8000) != 0;
        let rmb = (GetAsyncKeyState(0x02) as u16 & 0x8000) != 0;
        let mut cursor = POINT::default();
        let _ = GetCursorPos(&mut cursor);
        let fg = GetForegroundWindow();
        let mut pid = 0u32;
        if !fg.0.is_null() {
            GetWindowThreadProcessId(fg, Some(&mut pid));
        }
        (lmb, rmb, cursor, fg.0 as isize, pid)
    };

    let just_clicked = (lmb_down && !*prev_lmb) || (rmb_down && !*prev_rmb);
    *prev_lmb = lmb_down;
    *prev_rmb = rmb_down;

    let fg_is_transient = is_transient_popup_class(::windows::Win32::Foundation::HWND(fg_hwnd as *mut _));
    let fg_switched_to_foreign = fg_hwnd != 0
        && fg_hwnd != *prev_fg_hwnd
        && fg_pid != 0
        && fg_pid != state.exclude_pid
        && !fg_is_transient;
    *prev_fg_hwnd = fg_hwnd;

    let (panel_ready, orbit_ready, agent_ready) = state
        .dock_state
        .lock()
        .map(|ds| {
            let p = ds.panel_state.kind != "none"
                && ds.panel_state.kind != "settings"
                && ds
                    .panel_shown_at
                    .map(|t| t.elapsed() >= Duration::from_millis(180))
                    .unwrap_or(false);
            let o = ds.layout_orbit_open
                && !ds.layout_picker_open
                && ds
                    .layout_orbit_opened_at
                    .map(|t| t.elapsed() >= Duration::from_millis(200))
                    .unwrap_or(false);
            let a = ds.agent_center_open
                && !edge_pinned
                && ds
                    .agent_center_opened_at
                    .map(|t| t.elapsed() >= Duration::from_millis(220))
                    .unwrap_or(false);
            (p, o, a)
        })
        .unwrap_or((false, false, false));

    if !panel_ready && !orbit_ready && !agent_ready {
        return false;
    }

    if !just_clicked && !fg_switched_to_foreign {
        return false;
    }

    let in_dock = just_clicked && pt_in_any_dock_bar(app, pt.x, pt.y);
    let mut changed = false;

    if panel_ready {
        let outside_panel = fg_switched_to_foreign
            || (just_clicked
                && !in_dock
                && app
                    .get_webview_window("dock-panel")
                    .map(|w| !pt_in_win_rect(&w, pt.x, pt.y))
                    .unwrap_or(true));
        if outside_panel {
            let closed_panel = state
                .dock_state
                .lock()
                .ok()
                .and_then(|mut ds| {
                    if ds.panel_state.kind == "none" || ds.panel_state.kind == "settings" {
                        return None;
                    }
                    let prev_kind = ds.panel_state.kind.clone();
                    let prev_pop = ds.panel_state.popover_id.clone();
                    ds.panel_closed_at = Some((std::time::Instant::now(), prev_kind, prev_pop));
                    ds.panel_state = dock::controller::PanelState {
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
                crate::events::emit_panel_changed(app, &panel);
                changed = true;
            }
        }
    }

    if orbit_ready {
        let outside_orbit = fg_switched_to_foreign
            || (just_clicked
                && !in_dock
                && app
                    .get_webview_window("layout-orbit")
                    .map(|w| !pt_in_win_rect(&w, pt.x, pt.y))
                    .unwrap_or(true));
        if outside_orbit {
            emit_layout_orbit(
                app,
                &LayoutOrbitNotice {
                    open: true,
                    phase: "hide".into(),
                },
            );
        }
    }

    if agent_ready {
        let outside_agent = fg_switched_to_foreign
            || (just_clicked
                && !in_dock
                && app
                    .get_webview_window("agent-center")
                    .map(|w| !pt_in_win_rect(&w, pt.x, pt.y))
                    .unwrap_or(true));
        if outside_agent {
            if let Ok(mut ds) = state.dock_state.lock() {
                if ds.agent_center_open {
                    ds.agent_center_open = false;
                    ds.agent_center_opened_at = None;
                    changed = true;
                }
            }
        }
    }

    changed
}
