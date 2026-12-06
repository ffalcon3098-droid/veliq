use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use windows::Win32::Foundation::{HANDLE, HGLOBAL, HWND};
use windows::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, GetClipboardData, GetClipboardSequenceNumber, OpenClipboard,
    SetClipboardData,
};
use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};

const CF_UNICODETEXT: u32 = 13;
const MAX_CLIPBOARD_ITEMS: usize = 40;
const MAX_CLIPBOARD_CHARS: usize = 32_768;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardEntry {
    pub id: String,
    pub text: String,
    pub preview: String,
    pub char_count: usize,
    pub line_count: usize,
    pub pinned: bool,
    pub captured_at_ms: u64,
    pub kind: String,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardSnapshot {
    pub items: Vec<ClipboardEntry>,
    pub paused: bool,
}

#[derive(Default)]
struct ClipboardState {
    items: Vec<ClipboardEntry>,
    paused: bool,
    last_seq: u32,
}

static CLIPBOARD_STATE: OnceLock<Mutex<ClipboardState>> = OnceLock::new();
static NEXT_ENTRY_ID: AtomicU64 = AtomicU64::new(1);

fn state() -> &'static Mutex<ClipboardState> {
    CLIPBOARD_STATE.get_or_init(|| Mutex::new(ClipboardState::default()))
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn classify_text(text: &str) -> &'static str {
    let t = text.trim();
    if t.starts_with("http://") || t.starts_with("https://") {
        return "url";
    }
    if (t.len() == 7 || t.len() == 4 || t.len() == 9)
        && t.starts_with('#')
        && t[1..].chars().all(|c| c.is_ascii_hexdigit())
    {
        return "color";
    }
    if t.contains('\n')
        && (t.contains("fn ")
            || t.contains("const ")
            || t.contains("import ")
            || t.contains("=>")
            || t.contains("{\n")
            || t.contains("def "))
    {
        return "code";
    }
    "text"
}

fn build_preview(text: &str) -> String {
    let single: String = text
        .lines()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty())
        .take(3)
        .collect::<Vec<_>>()
        .join(" · ");
    let mut chars = single.chars();
    let mut out: String = chars.by_ref().take(160).collect();
    if chars.next().is_some() {
        out.push('…');
    }
    out
}

fn read_system_clipboard_text() -> Option<String> {
    unsafe {
        if OpenClipboard(HWND(std::ptr::null_mut())).is_err() {
            return None;
        }
        let result = (|| {
            let handle = GetClipboardData(CF_UNICODETEXT).ok()?;
            if handle.0.is_null() {
                return None;
            }
            let ptr = GlobalLock(HGLOBAL(handle.0)) as *const u16;
            if ptr.is_null() {
                return None;
            }
            let mut len = 0usize;
            while len < MAX_CLIPBOARD_CHARS && *ptr.add(len) != 0 {
                len += 1;
            }
            let slice = std::slice::from_raw_parts(ptr, len);
            let s = String::from_utf16_lossy(slice);
            let _ = GlobalUnlock(HGLOBAL(handle.0));
            Some(s)
        })();
        let _ = CloseClipboard();
        result
    }
}

fn write_system_clipboard_text(text: &str) -> Result<(), String> {
    let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
    let byte_len = wide.len() * std::mem::size_of::<u16>();

    unsafe {
        OpenClipboard(HWND(std::ptr::null_mut()))
            .map_err(|e| format!("Failed to open clipboard: {e}"))?;
        let res = (|| -> Result<(), String> {
            EmptyClipboard().map_err(|e| format!("Failed to clear clipboard: {e}"))?;
            let hmem = GlobalAlloc(GMEM_MOVEABLE, byte_len)
                .map_err(|e| format!("GlobalAlloc failed: {e}"))?;
            let dst = GlobalLock(hmem) as *mut u16;
            if dst.is_null() {
                return Err("GlobalLock returned null".to_string());
            }
            std::ptr::copy_nonoverlapping(wide.as_ptr(), dst, wide.len());
            let _ = GlobalUnlock(hmem);
            SetClipboardData(CF_UNICODETEXT, HANDLE(hmem.0))
                .map_err(|e| format!("SetClipboardData failed: {e}"))?;
            Ok(())
        })();
        let _ = CloseClipboard();
        res
    }
}

fn snapshot_from_guard(guard: &ClipboardState) -> ClipboardSnapshot {
    // Keep pinned items ordered cleanly at the top while preserving recency inside each group
    let mut items = guard.items.clone();
    items.sort_by(|a, b| {
        b.pinned
            .cmp(&a.pinned)
            .then_with(|| b.captured_at_ms.cmp(&a.captured_at_ms))
    });
    ClipboardSnapshot {
        items,
        paused: guard.paused,
    }
}

fn record_clipboard_text(text: String, seq: u32) -> Option<ClipboardSnapshot> {
    if text.trim().is_empty() {
        return None;
    }
    let mut guard = state()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    guard.last_seq = seq;
    if guard.paused {
        return None;
    }

    let ts = now_ms();
    if let Some(pos) = guard.items.iter().position(|e| e.text == text) {
        let mut existing = guard.items.remove(pos);
        existing.captured_at_ms = ts;
        guard.items.insert(0, existing);
    } else {
        let id = format!("cb-{}", NEXT_ENTRY_ID.fetch_add(1, Ordering::Relaxed));
        let char_count = text.chars().count();
        let line_count = text.lines().count().max(1);
        let entry = ClipboardEntry {
            id,
            preview: build_preview(&text),
            kind: classify_text(&text).to_string(),
            char_count,
            line_count,
            pinned: false,
            captured_at_ms: ts,
            text,
        };
        guard.items.insert(0, entry);
        // Evict oldest unpinned entries beyond MAX_CLIPBOARD_ITEMS
        while guard.items.len() > MAX_CLIPBOARD_ITEMS {
            if let Some(drop_idx) = guard.items.iter().rposition(|e| !e.pinned) {
                guard.items.remove(drop_idx);
            } else {
                guard.items.pop();
            }
        }
    }
    Some(snapshot_from_guard(&guard))
}

pub fn start_clipboard_watcher(app: AppHandle, shutdown: Arc<AtomicBool>) {
    let _ = std::thread::Builder::new()
        .name("veliq-clipboard".to_string())
        .spawn(move || {
            // Seed initial clipboard item if present on startup
            let initial_seq = unsafe { GetClipboardSequenceNumber() };
            if let Some(text) = read_system_clipboard_text() {
                let _ = record_clipboard_text(text, initial_seq);
            } else if let Ok(mut guard) = state().lock() {
                guard.last_seq = initial_seq;
            }

            while !shutdown.load(Ordering::Relaxed) {
                std::thread::sleep(Duration::from_millis(600));
                if shutdown.load(Ordering::Relaxed) {
                    break;
                }
                let seq = unsafe { GetClipboardSequenceNumber() };
                let (last_seq, paused) = state()
                    .lock()
                    .ok()
                    .map(|g| (g.last_seq, g.paused))
                    .unwrap_or((seq, false));
                if seq == last_seq {
                    continue;
                }
                if paused {
                    if let Ok(mut g) = state().lock() {
                        g.last_seq = seq;
                    }
                    continue;
                }
                if let Some(text) = read_system_clipboard_text() {
                    if let Some(snap) = record_clipboard_text(text, seq) {
                        let _ = app.emit("dock://clipboard-updated", &snap);
                    }
                } else if let Ok(mut g) = state().lock() {
                    g.last_seq = seq;
                }
            }
        });
}

pub fn get_clipboard_history() -> ClipboardSnapshot {
    let guard = state()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    snapshot_from_guard(&guard)
}

pub fn copy_clipboard_item(id: &str) -> Result<ClipboardSnapshot, String> {
    let text = {
        let guard = state()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        guard
            .items
            .iter()
            .find(|e| e.id == id)
            .map(|e| e.text.clone())
            .ok_or_else(|| "Clipboard entry not found".to_string())?
    };
    write_system_clipboard_text(&text)?;
    let seq = unsafe { GetClipboardSequenceNumber() };
    let mut guard = state()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    guard.last_seq = seq;
    if let Some(pos) = guard.items.iter().position(|e| e.id == id) {
        guard.items[pos].captured_at_ms = now_ms();
    }
    Ok(snapshot_from_guard(&guard))
}

pub fn toggle_pin_clipboard_item(id: &str) -> ClipboardSnapshot {
    let mut guard = state()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(item) = guard.items.iter_mut().find(|e| e.id == id) {
        item.pinned = !item.pinned;
    }
    snapshot_from_guard(&guard)
}

pub fn delete_clipboard_item(id: &str) -> ClipboardSnapshot {
    let mut guard = state()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    guard.items.retain(|e| e.id != id);
    snapshot_from_guard(&guard)
}

pub fn clear_clipboard_history(include_pinned: bool) -> ClipboardSnapshot {
    let mut guard = state()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if include_pinned {
        guard.items.clear();
    } else {
        guard.items.retain(|e| e.pinned);
    }
    snapshot_from_guard(&guard)
}

pub fn set_clipboard_paused(paused: bool) -> ClipboardSnapshot {
    let mut guard = state()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    guard.paused = paused;
    guard.last_seq = unsafe { GetClipboardSequenceNumber() };
    snapshot_from_guard(&guard)
}
