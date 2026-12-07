use crate::windows::enumeration::scan_windows;
use crate::windows::taskbar::{TaskbarIntegrationController, SUPPRESS_NATIVE_TASKBAR};
use crate::windows::WindowRegistry;
use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError, SyncSender};
use std::sync::{Arc, Mutex, RwLock};
use std::thread::{self, JoinHandle};
use std::time::Duration;
use tracing::{error, info};
use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
use windows::Win32::System::Threading::GetCurrentThreadId;
use windows::Win32::UI::Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK};
use windows::Win32::UI::WindowsAndMessaging::{
    DispatchMessageW, GetClassNameW, GetMessageW, PeekMessageW, PostThreadMessageW,
    TranslateMessage, CHILDID_SELF, EVENT_OBJECT_CREATE, EVENT_OBJECT_DESTROY,
    EVENT_OBJECT_HIDE, EVENT_OBJECT_NAMECHANGE, EVENT_OBJECT_SHOW, EVENT_SYSTEM_FOREGROUND,
    EVENT_SYSTEM_MINIMIZEEND, EVENT_SYSTEM_MINIMIZESTART, EVENT_SYSTEM_MOVESIZEEND, MSG,
    OBJID_WINDOW, PM_NOREMOVE, WINEVENT_OUTOFCONTEXT, WINEVENT_SKIPOWNPROCESS, WM_QUIT,
};

const EVENT_OBJECT_UNCLOAKED_VAL: u32 = 0x8018;

static EVENT_TX: Mutex<Option<SyncSender<()>>> = Mutex::new(None);
static MOVESIZE_DIRTY: AtomicBool = AtomicBool::new(false);

pub struct WindowTracker {
    shutdown: Arc<AtomicBool>,
    hook_thread_id: Arc<AtomicU32>,
    hook_handle: Option<JoinHandle<()>>,
    worker_handle: Option<JoinHandle<()>>,
    trigger_tx: SyncSender<()>,
}

impl WindowTracker {
    pub fn start<F>(registry: Arc<RwLock<WindowRegistry>>, exclude_pid: u32, on_update: F) -> Self
    where
        F: Fn() + Send + Sync + 'static,
    {
        let shutdown = Arc::new(AtomicBool::new(false));
        let hook_thread_id = Arc::new(AtomicU32::new(0));
        let (tx, rx) = mpsc::sync_channel::<()>(16);

        if let Ok(mut guard) = EVENT_TX.lock() {
            *guard = Some(tx.clone());
        }

        // Perform initial synchronous scan before starting background threads
        Self::refresh_registry(&registry, exclude_pid);

        let worker_shutdown = Arc::clone(&shutdown);
        let worker_registry = Arc::clone(&registry);
        let worker_handle = thread::Builder::new()
            .name("dock-window-reconciler".to_string())
            .spawn(move || {
                info!("Window reconciler thread started");
                let mut last_scan = std::time::Instant::now();
                while !worker_shutdown.load(Ordering::Relaxed) {
                    let suppressing = SUPPRESS_NATIVE_TASKBAR.load(Ordering::Relaxed);
                    let wait_timeout = if suppressing {
                        Duration::from_millis(1500)
                    } else {
                        Duration::from_secs(5)
                    };
                    match rx.recv_timeout(wait_timeout) {
                        Ok(()) => {
                            // Fast 45ms debounce in BSP auto-tiling mode; 140ms otherwise.
                            let debounce_ms = if crate::windows::tiler::is_auto_tiling_enabled() {
                                45
                            } else {
                                140
                            };
                            thread::sleep(Duration::from_millis(debounce_ms));
                            while rx.try_recv().is_ok() {}
                            if worker_shutdown.load(Ordering::Relaxed) {
                                break;
                            }
                            TaskbarIntegrationController::enforce_taskbar_hidden_fast();
                            let changed = Self::refresh_registry(&worker_registry, exclude_pid);
                            let moved = MOVESIZE_DIRTY.swap(false, Ordering::Relaxed);
                            if changed || (moved && crate::windows::tiler::is_auto_tiling_enabled()) {
                                on_update();
                            }
                            last_scan = std::time::Instant::now();
                        }
                        Err(RecvTimeoutError::Timeout) => {
                            if worker_shutdown.load(Ordering::Relaxed) {
                                break;
                            }
                            TaskbarIntegrationController::enforce_taskbar_hidden_fast();
                            if !suppressing || last_scan.elapsed() >= Duration::from_secs(5) {
                                // Low-frequency reconciliation pass; only emit if state drifted
                                if Self::refresh_registry(&worker_registry, exclude_pid) {
                                    on_update();
                                }
                                last_scan = std::time::Instant::now();
                            }
                        }
                        Err(RecvTimeoutError::Disconnected) => break,
                    }
                }
                info!("Window reconciler thread exiting");
            })
            .expect("Failed to spawn window reconciler thread");

        let (ready_tx, ready_rx) = mpsc::sync_channel::<()>(1);
        let hook_shutdown = Arc::clone(&shutdown);
        let hook_tid = Arc::clone(&hook_thread_id);
        let hook_handle = thread::Builder::new()
            .name("dock-winevent-hook".to_string())
            .spawn(move || {
                run_win_event_loop(hook_shutdown, hook_tid, ready_tx);
            })
            .expect("Failed to spawn WinEvent hook thread");

        // Wait until the hook thread has created its Win32 message queue and registered hooks
        let _ = ready_rx.recv_timeout(Duration::from_secs(2));

        Self {
            shutdown,
            hook_thread_id,
            hook_handle: Some(hook_handle),
            worker_handle: Some(worker_handle),
            trigger_tx: tx,
        }
    }

    pub fn trigger_refresh(&self) {
        let _ = self.trigger_tx.try_send(());
    }

    pub fn refresh_registry(registry: &Arc<RwLock<WindowRegistry>>, exclude_pid: u32) -> bool {
        let known_icons: HashSet<String> = {
            let guard = registry
                .read()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            guard.icon_cache.keys().cloned().collect()
        };

        let scan = scan_windows(exclude_pid, &known_icons);

        let mut guard = registry
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        guard.update_from_scan(scan.windows, scan.active_hwnd, scan.new_icons)
    }

    pub fn stop(&mut self) {
        if self.shutdown.swap(true, Ordering::SeqCst) {
            return;
        }
        info!("Stopping WindowTracker and cleaning up WinEvent hooks");

        if let Ok(mut guard) = EVENT_TX.lock() {
            *guard = None;
        }

        let _ = self.trigger_tx.try_send(());

        let tid = self.hook_thread_id.load(Ordering::SeqCst);
        if tid != 0 {
            // SAFETY: Posting `WM_QUIT` to the hook thread's Win32 message queue causes `GetMessageW` to return 0.
            // The message queue is guaranteed to exist because `run_win_event_loop` calls `PeekMessageW` before
            // publishing `hook_thread_id`.
            unsafe {
                let _ = PostThreadMessageW(tid, WM_QUIT, WPARAM(0), LPARAM(0));
            }
        }

        if let Some(handle) = self.hook_handle.take() {
            let _ = handle.join();
        }
        if let Some(handle) = self.worker_handle.take() {
            let _ = handle.join();
        }
        info!("WindowTracker stopped cleanly");
    }
}

impl Drop for WindowTracker {
    fn drop(&mut self) {
        self.stop();
    }
}

fn run_win_event_loop(
    shutdown: Arc<AtomicBool>,
    hook_thread_id: Arc<AtomicU32>,
    ready_tx: SyncSender<()>,
) {
    // SAFETY: `GetCurrentThreadId`, `PeekMessageW`, `SetWinEventHook`, `GetMessageW`, and `UnhookWinEvent`
    // are all called on this same dedicated thread. Hooks are unregistered on this same thread before exit.
    unsafe {
        let mut msg = MSG::default();
        // Force creation of the thread message queue before publishing `tid`
        let _ = PeekMessageW(&mut msg, HWND(std::ptr::null_mut()), 0, 0, PM_NOREMOVE);

        let tid = GetCurrentThreadId();
        hook_thread_id.store(tid, Ordering::SeqCst);

        let flags = WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS;
        let hooks = [
            SetWinEventHook(
                EVENT_SYSTEM_FOREGROUND,
                EVENT_SYSTEM_FOREGROUND,
                None,
                Some(win_event_proc),
                0,
                0,
                flags,
            ),
            SetWinEventHook(
                EVENT_SYSTEM_MINIMIZESTART,
                EVENT_SYSTEM_MINIMIZEEND,
                None,
                Some(win_event_proc),
                0,
                0,
                flags,
            ),
            SetWinEventHook(
                EVENT_OBJECT_CREATE,
                EVENT_OBJECT_DESTROY,
                None,
                Some(win_event_proc),
                0,
                0,
                flags,
            ),
            SetWinEventHook(
                EVENT_OBJECT_SHOW,
                EVENT_OBJECT_HIDE,
                None,
                Some(win_event_proc),
                0,
                0,
                flags,
            ),
            SetWinEventHook(
                EVENT_OBJECT_NAMECHANGE,
                EVENT_OBJECT_NAMECHANGE,
                None,
                Some(win_event_proc),
                0,
                0,
                flags,
            ),
            SetWinEventHook(
                EVENT_OBJECT_UNCLOAKED_VAL,
                EVENT_OBJECT_UNCLOAKED_VAL,
                None,
                Some(win_event_proc),
                0,
                0,
                flags,
            ),
            SetWinEventHook(
                EVENT_SYSTEM_MOVESIZEEND,
                EVENT_SYSTEM_MOVESIZEEND,
                None,
                Some(win_event_proc),
                0,
                0,
                flags,
            ),
        ];

        let valid_count = hooks.iter().filter(|h| !h.is_invalid()).count();
        if valid_count == 0 {
            error!("Failed to register any WinEvent hooks");
        } else {
            info!(registered_hooks = valid_count, tid, "WinEvent hooks registered");
        }

        let _ = ready_tx.try_send(());

        while !shutdown.load(Ordering::Relaxed) {
            let ret = GetMessageW(&mut msg, HWND(std::ptr::null_mut()), 0, 0);
            if ret.0 <= 0 {
                break;
            }
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }

        for hook in hooks {
            if !hook.is_invalid() {
                let _ = UnhookWinEvent(hook);
            }
        }
        info!("WinEvent hooks unregistered on owning thread");
    }
}

unsafe extern "system" fn win_event_proc(
    _h_win_event_hook: HWINEVENTHOOK,
    event: u32,
    hwnd: HWND,
    id_object: i32,
    id_child: i32,
    _id_event_thread: u32,
    _dwms_event_time: u32,
) {
    // Only react to top-level window object events
    if hwnd.0.is_null() || id_object != OBJID_WINDOW.0 || id_child != CHILDID_SELF as i32 {
        return;
    }

    // In replacement mode, immediately suppress any native Windows taskbar reveal on hover
    if (event == EVENT_OBJECT_SHOW || event == EVENT_OBJECT_UNCLOAKED_VAL)
        && SUPPRESS_NATIVE_TASKBAR.load(Ordering::Relaxed)
    {
        let mut buf = [0u16; 32];
        let len = GetClassNameW(hwnd, &mut buf) as usize;
        if len == 13 || len == 22 {
            let shell_primary: &[u16] = &[
                b'S' as u16, b'h' as u16, b'e' as u16, b'l' as u16, b'l' as u16, b'_' as u16,
                b'T' as u16, b'r' as u16, b'a' as u16, b'y' as u16, b'W' as u16, b'n' as u16,
                b'd' as u16,
            ];
            let shell_secondary: &[u16] = &[
                b'S' as u16, b'h' as u16, b'e' as u16, b'l' as u16, b'l' as u16, b'_' as u16,
                b'S' as u16, b'e' as u16, b'c' as u16, b'o' as u16, b'n' as u16, b'd' as u16,
                b'a' as u16, b'r' as u16, b'y' as u16, b'T' as u16, b'r' as u16, b'a' as u16,
                b'y' as u16, b'W' as u16, b'n' as u16, b'd' as u16,
            ];
            let slice = &buf[..len];
            if slice == shell_primary || slice == shell_secondary {
                TaskbarIntegrationController::hide_taskbar_hwnd_now(hwnd);
                return;
            }
        }
    }

    // Instant <1ms DWM active border & sharp corner update on foreground change (filtered inside tiler)
    if event == EVENT_SYSTEM_FOREGROUND {
        crate::windows::tiler::on_foreground_hwnd_instant(hwnd.0 as isize);
    }
    if event == EVENT_SYSTEM_MOVESIZEEND {
        MOVESIZE_DIRTY.store(true, Ordering::Relaxed);
    }

    // On fullscreen exit or foreground changes, immediately re-enforce taskbar suppression
    // without waiting for the 140ms reconciler debounce.
    if (event == EVENT_SYSTEM_FOREGROUND || event == EVENT_OBJECT_HIDE)
        && SUPPRESS_NATIVE_TASKBAR.load(Ordering::Relaxed)
    {
        TaskbarIntegrationController::enforce_taskbar_hidden_fast();
    }

    if let Ok(guard) = EVENT_TX.try_lock() {
        if let Some(tx) = guard.as_ref() {
            let _ = tx.try_send(());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tracker_starts_and_stops_cleanly_without_hanging() {
        let registry = WindowRegistry::new();
        let mut tracker = WindowTracker::start(Arc::clone(&registry), std::process::id(), || {});
        assert_ne!(tracker.hook_thread_id.load(Ordering::SeqCst), 0);
        tracker.stop();
        assert!(tracker.hook_handle.is_none());
        assert!(tracker.worker_handle.is_none());
    }
}
