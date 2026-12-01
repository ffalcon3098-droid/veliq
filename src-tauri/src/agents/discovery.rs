use crate::agents::model::{now_iso_utc, AgentStatus};
use crate::windows::WindowInfo;
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};
use windows::Win32::Foundation::CloseHandle;
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DiscoveredSession {
    pub id: String,
    pub provider: String,
    pub workspace_path: Option<String>,
    pub status: AgentStatus,
    pub task_title: String,
    pub timestamp: String,
}

#[derive(Debug, Deserialize)]
struct GrokActiveSession {
    session_id: String,
    pid: u32,
    #[serde(default)]
    cwd: String,
    #[serde(default)]
    opened_at: String,
}

fn user_home() -> PathBuf {
    std::env::var_os("USERPROFILE")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
}

/// Captures live `(pid, lowercase_exe_name)` from the Windows kernel process table.
pub fn snapshot_running_processes() -> HashMap<u32, String> {
    let mut map = HashMap::new();
    // SAFETY: `CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)` returns a valid handle or invalid handle; closed unconditionally.
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return map;
        };
        let mut entry = PROCESSENTRY32W::default();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        if Process32FirstW(snap, &mut entry).is_ok() {
            loop {
                let len = entry
                    .szExeFile
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(entry.szExeFile.len());
                let name = String::from_utf16_lossy(&entry.szExeFile[..len]).to_ascii_lowercase();
                if !name.is_empty() {
                    map.insert(entry.th32ProcessID, name);
                }
                if Process32NextW(snap, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
    }
    map
}

fn extract_workspace_hint_from_title(title: &str, app_suffix: &str) -> Option<String> {
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return None;
    }
    for sep in [" - ", " — ", " | "] {
        if let Some((left, right)) = trimmed.rsplit_once(sep) {
            if right.to_ascii_lowercase().contains(app_suffix) && !left.trim().is_empty() {
                return Some(left.trim().to_string());
            }
        }
    }
    None
}

fn latest_dir_activity_age(dir: &Path) -> Option<Duration> {
    let entries = fs::read_dir(dir).ok()?;
    let mut newest: Option<SystemTime> = None;
    for entry in entries.flatten() {
        if let Ok(meta) = entry.metadata() {
            if let Ok(mod_t) = meta.modified() {
                if newest.map(|n| mod_t > n).unwrap_or(true) {
                    newest = Some(mod_t);
                }
            }
        }
    }
    newest.and_then(|t| SystemTime::now().duration_since(t).ok())
}

fn parse_grok_sessions_json(
    raw: &str,
    live_pids: &HashMap<u32, String>,
    recently_active: bool,
) -> Vec<DiscoveredSession> {
    let Ok(items) = serde_json::from_str::<Vec<GrokActiveSession>>(raw) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for item in items {
        if !live_pids.contains_key(&item.pid) {
            continue;
        }
        let clean_cwd = item.cwd.trim();
        let ws = if !clean_cwd.is_empty() && Path::new(clean_cwd).is_dir() {
            Some(clean_cwd.to_string())
        } else {
            None
        };
        let folder_hint = ws
            .as_deref()
            .and_then(|p| Path::new(p).file_name())
            .map(|n| n.to_string_lossy().to_string());
        out.push(DiscoveredSession {
            id: format!("disc-grok-{}", item.session_id),
            provider: "grok".to_string(),
            workspace_path: ws,
            status: if recently_active {
                AgentStatus::Working
            } else {
                AgentStatus::Idle
            },
            task_title: match folder_hint {
                Some(f) => format!("Grok CLI active · {f}"),
                None => format!("Grok active (PID {})", item.pid),
            },
            timestamp: if item.opened_at.trim().is_empty() {
                now_iso_utc()
            } else {
                item.opened_at
            },
        });
    }
    out
}

/// Discovers live AI coding assistants currently running on this Windows machine using
/// verified OS process state, open windows, and local runtime session files (`~/.grok`, `~/.gemini`).
pub fn discover_live_sessions(
    windows: &[WindowInfo],
    tracked_git_repo: &str,
) -> Vec<DiscoveredSession> {
    let live_procs = snapshot_running_processes();
    discover_from_state(&user_home(), &live_procs, windows, tracked_git_repo)
}

pub fn discover_from_state(
    home: &Path,
    live_procs: &HashMap<u32, String>,
    windows: &[WindowInfo],
    tracked_git_repo: &str,
) -> Vec<DiscoveredSession> {
    let mut found = Vec::new();
    let now = now_iso_utc();
    let exe_names: HashSet<&str> = live_procs.values().map(String::as_str).collect();
    let default_ws = if !tracked_git_repo.trim().is_empty()
        && Path::new(tracked_git_repo.trim()).is_dir()
    {
        Some(tracked_git_repo.trim().to_string())
    } else {
        None
    };

    // 1. Grok (`~/.grok/active_sessions.json` validated against live PIDs, plus `grok.exe` fallback)
    let grok_file = home.join(".grok").join("active_sessions.json");
    let grok_win_active = windows.iter().any(|w| {
        w.is_active
            && (w.app_key.to_ascii_lowercase().contains("grok")
                || w.title.to_ascii_lowercase().contains("grok"))
    });
    let grok_file_recent = fs::metadata(&grok_file)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| SystemTime::now().duration_since(t).ok())
        .map(|d| d.as_secs() < 120)
        .unwrap_or(false);
    let mut has_grok = false;
    if let Ok(raw) = fs::read_to_string(&grok_file) {
        let grok_sessions =
            parse_grok_sessions_json(&raw, live_procs, grok_win_active || grok_file_recent);
        if !grok_sessions.is_empty() {
            has_grok = true;
            found.extend(grok_sessions);
        }
    }
    if !has_grok && exe_names.contains("grok.exe") {
        let win_hint = windows.iter().find(|w| {
            w.app_key.to_ascii_lowercase().contains("grok")
                || w.title.to_ascii_lowercase().contains("grok")
        });
        let status = if win_hint.map(|w| w.is_active).unwrap_or(false) {
            AgentStatus::Working
        } else {
            AgentStatus::Idle
        };
        found.push(DiscoveredSession {
            id: "disc-grok-live".to_string(),
            provider: "grok".to_string(),
            workspace_path: default_ws.clone(),
            status,
            task_title: "Grok active session".to_string(),
            timestamp: now.clone(),
        });
    }

    // 2. Google Antigravity (`Antigravity.exe` + open window + recent brain dir activity)
    let agy_win = windows.iter().find(|w| {
        w.app_key.to_ascii_lowercase().contains("antigravity")
            || w.title.to_ascii_lowercase().contains("antigravity")
    });
    if exe_names.contains("antigravity.exe") || agy_win.is_some() {
        let brain_age = latest_dir_activity_age(&home.join(".gemini").join("antigravity").join("brain"));
        let recently_active = brain_age.map(|d| d.as_secs() < 180).unwrap_or(false);
        let status = if agy_win.map(|w| w.is_active).unwrap_or(false) || recently_active {
            AgentStatus::Working
        } else {
            AgentStatus::Idle
        };
        let title_hint = agy_win
            .and_then(|w| extract_workspace_hint_from_title(&w.title, "antigravity"));
        let task_title = match title_hint {
            Some(h) => format!("Antigravity · {h}"),
            None => "Antigravity IDE active".to_string(),
        };
        found.push(DiscoveredSession {
            id: "disc-antigravity-live".to_string(),
            provider: "antigravity".to_string(),
            workspace_path: default_ws.clone(),
            status,
            task_title,
            timestamp: now.clone(),
        });
    }

    // 3. Cursor (`Cursor.exe` + window)
    let cursor_win = windows.iter().find(|w| {
        w.app_key.to_ascii_lowercase().contains("cursor")
            || w.title.to_ascii_lowercase().contains("cursor")
    });
    if exe_names.contains("cursor.exe") || cursor_win.is_some() {
        let hint = cursor_win.and_then(|w| extract_workspace_hint_from_title(&w.title, "cursor"));
        found.push(DiscoveredSession {
            id: "disc-cursor-live".to_string(),
            provider: "cursor".to_string(),
            workspace_path: default_ws.clone(),
            status: if cursor_win.map(|w| w.is_active).unwrap_or(false) {
                AgentStatus::Working
            } else {
                AgentStatus::Idle
            },
            task_title: hint
                .map(|h| format!("Cursor · {h}"))
                .unwrap_or_else(|| "Cursor IDE running".to_string()),
            timestamp: now.clone(),
        });
    }

    // 4. Claude Code (`claude.exe`)
    if exe_names.contains("claude.exe") {
        found.push(DiscoveredSession {
            id: "disc-claude-live".to_string(),
            provider: "claude-code".to_string(),
            workspace_path: default_ws.clone(),
            status: AgentStatus::Working,
            task_title: "Claude Code process running".to_string(),
            timestamp: now.clone(),
        });
    }

    // 5. OpenAI Codex (`codex.exe` / OpenAI Codex window)
    let codex_win = windows
        .iter()
        .find(|w| w.app_key.to_ascii_lowercase().contains("codex") || w.title.to_ascii_lowercase().contains("codex"));
    if exe_names.contains("codex.exe") || codex_win.is_some() {
        found.push(DiscoveredSession {
            id: "disc-codex-live".to_string(),
            provider: "codex".to_string(),
            workspace_path: default_ws.clone(),
            status: if codex_win.map(|w| w.is_active).unwrap_or(false) {
                AgentStatus::Working
            } else {
                AgentStatus::Idle
            },
            task_title: "Codex running".to_string(),
            timestamp: now.clone(),
        });
    }

    // 5b. PicoCode / PicoStudio (local agents; window title based)
    for (key, provider, label) in [
        ("picostudio", "picostudio", "PicoStudio"),
        ("picocode", "picocode", "PicoCode"),
    ] {
        let win = windows.iter().find(|w| {
            w.app_key.to_ascii_lowercase().contains(key)
                || w.title.to_ascii_lowercase().contains(key)
        });
        if let Some(w) = win {
            found.push(DiscoveredSession {
                id: format!("disc-{provider}-live"),
                provider: provider.to_string(),
                workspace_path: default_ws.clone(),
                status: if w.is_active {
                    AgentStatus::Working
                } else {
                    AgentStatus::Idle
                },
                task_title: format!("{label} active"),
                timestamp: now.clone(),
            });
        }
    }

    // 6. Gemini CLI (`gemini.exe`)
    if exe_names.contains("gemini.exe") {
        found.push(DiscoveredSession {
            id: "disc-gemini-live".to_string(),
            provider: "gemini-cli".to_string(),
            workspace_path: default_ws,
            status: AgentStatus::Working,
            task_title: "Gemini CLI process running".to_string(),
            timestamp: now,
        });
    }

    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_live_grok_sessions_and_filters_dead_pids() {
        let mut pids = HashMap::new();
        pids.insert(24000, "grok.exe".to_string());
        let raw = r#"[
            {"session_id":"s-alive","pid":24000,"cwd":"C:\\Windows","opened_at":"2026-11-17T10:00:00Z"},
            {"session_id":"s-dead","pid":999999,"cwd":"C:\\Windows","opened_at":"2026-11-17T10:00:00Z"}
        ]"#;
        let out = parse_grok_sessions_json(raw, &pids, true);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].provider, "grok");
        assert_eq!(out[0].id, "disc-grok-s-alive");
    }

    #[test]
    fn extracts_antigravity_workspace_and_discovers_running_apps() {
        assert_eq!(
            extract_workspace_hint_from_title("windows-dock-poc - Antigravity", "antigravity").as_deref(),
            Some("windows-dock-poc")
        );
        let mut procs = HashMap::new();
        procs.insert(100, "antigravity.exe".to_string());
        procs.insert(200, "grok.exe".to_string());
        let sessions = discover_from_state(Path::new("C:\\nonexistent_home_veliq"), &procs, &[], "");
        assert!(sessions.iter().any(|s| s.provider == "antigravity"));
        assert!(sessions.iter().any(|s| s.provider == "grok"));
    }
}
