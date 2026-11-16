mod agents;
mod commands;
mod dock;
mod events;
mod integrations;
mod security;
mod settings;
mod widgets;
mod windows;

use agents::AgentStore;
use commands::{cleanup_main_runtime, AppState};
use dock::controller::SharedDockState;
use events::{emit_agents_updated, emit_widgets_updated, emit_windows_updated};
use integrations::github::fetch_github_activity;
use integrations::weather::fetch_weather;
use settings::load_settings;
use widgets::system::SystemTelemetrySampler;
use widgets::WidgetTelemetrySnapshot;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock, RwLock};
use std::thread;
use std::time::Duration;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{Manager, RunEvent};
use tracing::info;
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    init_logging();

    info!("Starting veliq.");

    let cursor_shutdown = Arc::new(AtomicBool::new(false));
    let cursor_shutdown_exit = Arc::clone(&cursor_shutdown);

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            info!("Second instance detected; showing existing dock");
            if let Some(win) = app.get_webview_window("dock") {
                let _ = win.show();
            }
        }))
        .setup(move |app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("veliq"));

            let loaded_settings = load_settings(&app_data_dir);
            let agent_store = Arc::new(
                AgentStore::open(&app_data_dir)
                    .expect("Failed to open veliq SQLite database"),
            );
            let registry = WindowRegistry::new();
            let exclude_pid = std::process::id();

            let initial_composition = loaded_settings.transparent_mode
                && windows::monitors::is_composition_enabled();

            let state = Arc::new(AppState {
                registry: Arc::clone(&registry),
                dock_state: Mutex::new(SharedDockState::new()),
                settings: RwLock::new(loaded_settings),
                telemetry: RwLock::new(WidgetTelemetrySnapshot::default()),
                agent_store: Arc::clone(&agent_store),
                app_data_dir,
                exclude_pid,
                tracker: Mutex::new(None),
                sync_queued: AtomicBool::new(false),
                is_fullscreen_hidden: AtomicBool::new(false),
                composition_enabled: AtomicBool::new(initial_composition),
                appbar_registered: AtomicBool::new(false),
            });

            app.manage(Arc::clone(&state));

            let app_handle = app.handle().clone();
            let state_for_tracker = Arc::clone(&state);

            let tracker = WindowTracker::start(registry, exclude_pid, move || {
                state_for_tracker.sync_dock_window(&app_handle);
                let snapshot = state_for_tracker.build_snapshot();
                emit_windows_updated(&app_handle, &snapshot);
            });

            {
                let mut guard = state.tracker.lock().expect("Tracker lock poisoned");
                *guard = Some(tracker);
            }

            state.sync_dock_window(app.handle());

            // Lightweight cursor proximity & native taskbar suppression watcher
            let cursor_app = app.handle().clone();
            let cursor_state = Arc::clone(&state);
            let cursor_stop = Arc::clone(&cursor_shutdown);
            let _ = thread::Builder::new()
                .name("dock-autohide-watcher".to_string())
                .spawn(move || {
                    while !cursor_stop.load(Ordering::Relaxed) {
                        let (auto_hide, is_replacement) = cursor_state
                            .settings
                            .read()
                            .map(|s| (s.auto_hide, s.mode == "replacement"))
                            .unwrap_or((false, false));
                        if auto_hide {
                            cursor_state.sync_dock_window(&cursor_app);
                            thread::sleep(Duration::from_millis(160));
                        } else if is_replacement {
                            crate::windows::taskbar::TaskbarIntegrationController::enforce_taskbar_hidden_fast();
                            thread::sleep(Duration::from_millis(50));
                        } else {
                            thread::sleep(Duration::from_millis(1000));
                        }
                    }
                });

            // Lightweight isolated widget telemetry thread (CPU, RAM, Battery + periodic Weather/GitHub)
            let widget_app = app.handle().clone();
            let widget_state = Arc::clone(&state);
            let widget_stop = Arc::clone(&cursor_shutdown);
            let _ = thread::Builder::new()
                .name("dock-widget-telemetry".to_string())
                .spawn(move || {
                    let mut sampler = SystemTelemetrySampler::new();
                    let mut tick: u64 = 0;
                    while !widget_stop.load(Ordering::Relaxed) {
                        let (sys_enabled, weather_enabled, gh_enabled, city, gh_user) = widget_state
                            .settings
                            .read()
                            .map(|s| {
                                (
                                    s.enabled_widgets.iter().any(|w| w == "system"),
                                    s.enabled_widgets.iter().any(|w| w == "weather"),
                                    s.enabled_widgets.iter().any(|w| w == "github"),
                                    s.weather_city.clone(),
                                    s.github_username.clone(),
                                )
                            })
                            .unwrap_or((false, false, false, "Istanbul".to_string(), String::new()));

                        let mut changed = false;
                        if sys_enabled {
                            let sys = sampler.sample();
                            if let Ok(mut guard) = widget_state.telemetry.write() {
                                guard.system = sys;
                            }
                            changed = true;
                        }

                        // Refresh Weather every ~15 mins (600 ticks) and on startup (tick == 0)
                        if weather_enabled && (tick % 600 == 0) {
                            let weather = fetch_weather(&city);
                            if let Ok(mut guard) = widget_state.telemetry.write() {
                                guard.weather = weather;
                            }
                            changed = true;
                        }

                        // Refresh GitHub every ~5 mins (200 ticks) and on startup (tick == 0)
                        if gh_enabled && !gh_user.is_empty() && (tick % 200 == 0) {
                            let github = fetch_github_activity(&gh_user);
                            if let Ok(mut guard) = widget_state.telemetry.write() {
                                guard.github = github;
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

                        // Every ~30s (20 ticks), age out stale/abandoned agent sessions cleanly
                        if tick % 20 == 19 {
                            if let Ok(true) = widget_state.agent_store.sweep_stale_sessions(600, 21_600) {
                                if let Ok(agent_snap) = widget_state.agent_store.snapshot() {
                                    emit_agents_updated(&widget_app, &agent_snap);
                                }
                            }
                        }

                        tick = tick.wrapping_add(1);
                        thread::sleep(Duration::from_millis(1500));
                    }
                });

            let pipe_app = app.handle().clone();
            let pipe_stop = Arc::clone(&cursor_shutdown);
            agents::pipe::start_pipe_server(Arc::clone(&agent_store), pipe_stop, move |snap| {
                emit_agents_updated(&pipe_app, &snap);
            });

            setup_tray(app)?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_dock_snapshot,
            commands::activate_window,
            commands::minimize_window,
            commands::close_window,
            commands::launch_app,
            commands::open_start_menu,
            commands::pin_app,
            commands::unpin_app,
            commands::reorder_pinned_apps,
            commands::get_monitors,
            commands::get_taskbar_state,
            commands::open_windows_taskbar_settings,
            commands::set_dock_content_width,
            commands::get_settings,
            commands::update_settings,
            commands::get_panel_state,
            commands::open_panel,
            commands::get_widget_telemetry,
            commands::media_control,
            commands::get_notes,
            commands::save_notes_list,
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
            commands::record_focus_session,
            commands::quit_app,
        ])
        .build(tauri::generate_context!())
        .expect("Error while building Tauri application")
        .run(move |app_handle, event| {
            if let RunEvent::Exit = event {
                info!("Application exiting, stopping WindowTracker and watchers");
                cursor_shutdown_exit.store(true, Ordering::SeqCst);
                cleanup_main_runtime();
                if let Some(state) = app_handle.try_state::<Arc<AppState>>() {
                    if let Ok(mut guard) = state.tracker.lock() {
                        if let Some(mut tracker) = guard.take() {
                            tracker.stop();
                        }
                    }
                }
            }
        });
}

fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    let toggle_item = MenuItem::with_id(app, "toggle_dock", "Show / Hide Dock", true, None::<&str>)?;
    let refresh_item = MenuItem::with_id(app, "refresh", "Refresh Windows", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit Windows Dock", true, None::<&str>)?;

    let menu = Menu::with_items(app, &[&toggle_item, &refresh_item, &quit_item])?;

    let mut builder = TrayIconBuilder::new()
        .menu(&menu)
        .tooltip("Windows Dock PoC")
        .on_menu_event(|app, event| match event.id.as_ref() {
            "toggle_dock" => {
                if let Some(state) = app.try_state::<Arc<AppState>>() {
                    {
                        let mut ds = state
                            .dock_state
                            .lock()
                            .expect("SharedDockState lock poisoned");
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
                cleanup_main_runtime();
                if let Some(state) = app.try_state::<Arc<AppState>>() {
                    if let Ok(mut guard) = state.tracker.lock() {
                        if let Some(mut tracker) = guard.take() {
                            tracker.stop();
                        }
                    }
                }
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
