use crate::agents::model::SafeMacroKind;
use crate::agents::AgentStore;
use crate::commands::AppState;
use crate::widgets::git::{git_wip_checkpoint, probe_git_workspace};
use crate::widgets::logs::tail_log_file;
use crate::windows::activation;
use serde::Serialize;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;

const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroExecResult {
    pub macro_id: String,
    pub ok: bool,
    pub summary: String,
    pub output_tail: String,
}

fn canonical_clean(path: &Path) -> Result<PathBuf, String> {
    let meta = std::fs::symlink_metadata(path)
        .map_err(|_| "Authorized workspace directory does not exist".to_string())?;
    if meta.file_type().is_symlink() {
        return Err("Symlink workspaces are not allowed for remote execution".into());
    }
    if !meta.is_dir() {
        return Err("Authorized workspace path is not a directory".into());
    }
    std::fs::canonicalize(path)
        .map_err(|e| format!("Failed to resolve canonical workspace path: {e}"))
}

fn path_without_verbatim(path: &Path) -> String {
    let s = path.to_string_lossy().to_string();
    s.strip_prefix(r"\\?\").unwrap_or(&s).to_string()
}

pub fn resolve_authorized_workspace(
    requested: Option<&str>,
    store: &AgentStore,
    tracked_git_repo: &str,
) -> Result<String, String> {
    let snap = store.snapshot()?;
    let known: Vec<String> = snap
        .projects
        .into_iter()
        .map(|p| p.workspace_path)
        .filter(|w| !w.trim().is_empty() && !w.trim().eq_ignore_ascii_case("general"))
        .chain(
            if tracked_git_repo.trim().is_empty()
                || tracked_git_repo.trim().eq_ignore_ascii_case("general")
            {
                None
            } else {
                Some(tracked_git_repo.trim().to_string())
            },
        )
        .collect();

    let candidate = requested
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or_else(|| known.first().cloned())
        .ok_or_else(|| "No authorized workspace configured".to_string())?;

    if candidate.eq_ignore_ascii_case("general") {
        return Err("`General` is not an executable filesystem workspace".into());
    }

    let cand_canon = canonical_clean(Path::new(&candidate))?;
    let mut matched_known = false;
    for k in &known {
        if let Ok(k_canon) = canonical_clean(Path::new(k.trim())) {
            if k_canon == cand_canon {
                matched_known = true;
                break;
            }
        }
    }

    if !matched_known {
        return Err("Workspace is not in the authorized project registry".into());
    }
    Ok(path_without_verbatim(&cand_canon))
}

fn run_project_tool(workspace: &str, mode: &str) -> Result<(bool, String), String> {
    let root = Path::new(workspace);
    let (program, args): (&str, Vec<&str>) = if root.join("package.json").exists() {
        match mode {
            "test" => ("npm.cmd", vec!["test"]),
            _ => ("npm.cmd", vec!["run", "build"]),
        }
    } else if root.join("Cargo.toml").exists() {
        match mode {
            "test" => ("cargo", vec!["test", "--lib"]),
            _ => ("cargo", vec!["check"]),
        }
    } else {
        return Err("No Cargo.toml or package.json found in workspace".into());
    };

    let mut child = Command::new(program)
        .args(&args)
        .current_dir(root)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("Failed to launch {program}: {e}"))?;

    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(120);
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) => {
                if std::time::Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(format!("{program} timed out after 120s"));
                }
                std::thread::sleep(std::time::Duration::from_millis(100));
            }
            Err(e) => return Err(format!("Failed waiting on {program}: {e}")),
        }
    }
    let out = child
        .wait_with_output()
        .map_err(|e| format!("Failed reading {program} output: {e}"))?;

    let combined = format!(
        "{}\n{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    );
    let lines: Vec<&str> = combined.lines().collect();
    let start = lines.len().saturating_sub(28);
    let tail = lines[start..].join("\n");
    Ok((out.status.success(), tail))
}

/// Executes a strictly allowlisted `SafeMacroKind` (never accepts raw shell commands).
pub fn execute_safe_macro(
    macro_id: &str,
    workspace_override: Option<&str>,
    confirmed: bool,
    actor: &str,
    device_id: Option<&str>,
    on_vibe_toggle: impl Fn(),
    state: &Arc<AppState>,
) -> Result<MacroExecResult, String> {
    let macros = state.agent_store.list_macros()?;
    let tile = macros
        .into_iter()
        .find(|m| m.id == macro_id)
        .ok_or_else(|| format!("Macro `{macro_id}` not found"))?;

    if (tile.requires_confirm || tile.kind.default_requires_confirm()) && !confirmed {
        return Err(format!("Confirmation required before running `{}`", tile.label));
    }

    let tracked_repo = state
        .settings
        .read()
        .map(|s| s.tracked_git_repo.clone())
        .unwrap_or_default();
    let target_ws_hint = workspace_override.or(tile.workspace_path.as_deref());

    let result = match tile.kind {
        SafeMacroKind::RunTests => {
            let ws = resolve_authorized_workspace(target_ws_hint, &state.agent_store, &tracked_repo)?;
            let (ok, tail) = run_project_tool(&ws, "test")?;
            MacroExecResult {
                macro_id: tile.id.clone(),
                ok,
                summary: if ok {
                    format!("Tests passed in {ws}")
                } else {
                    format!("Tests failed in {ws}")
                },
                output_tail: tail,
            }
        }
        SafeMacroKind::BuildProject => {
            let ws = resolve_authorized_workspace(target_ws_hint, &state.agent_store, &tracked_repo)?;
            let (ok, tail) = run_project_tool(&ws, "build")?;
            MacroExecResult {
                macro_id: tile.id.clone(),
                ok,
                summary: if ok {
                    format!("Build succeeded in {ws}")
                } else {
                    format!("Build failed in {ws}")
                },
                output_tail: tail,
            }
        }
        SafeMacroKind::GitStatus => {
            let ws = resolve_authorized_workspace(target_ws_hint, &state.agent_store, &tracked_repo)?;
            let g = probe_git_workspace(&ws);
            MacroExecResult {
                macro_id: tile.id.clone(),
                ok: g.is_git_repo,
                summary: format!("{} · {} ({} dirty)", g.repo_name, g.branch, g.dirty_count),
                output_tail: g.last_commit.unwrap_or_default(),
            }
        }
        SafeMacroKind::GitWipCheckpoint => {
            let ws = resolve_authorized_workspace(target_ws_hint, &state.agent_store, &tracked_repo)?;
            let msg = git_wip_checkpoint(&ws, "stash")?;
            MacroExecResult {
                macro_id: tile.id.clone(),
                ok: true,
                summary: msg,
                output_tail: String::new(),
            }
        }
        SafeMacroKind::FocusProject => {
            let ws = resolve_authorized_workspace(target_ws_hint, &state.agent_store, &tracked_repo).ok();
            let hint = ws
                .as_deref()
                .and_then(|p| Path::new(p).file_name())
                .map(|n| n.to_string_lossy().to_ascii_lowercase());
            let hwnd = state
                .registry
                .read()
                .ok()
                .and_then(|reg| {
                    reg.windows
                        .iter()
                        .find(|w| {
                            hint.as_ref()
                                .map(|h| w.title.to_ascii_lowercase().contains(h))
                                .unwrap_or(false)
                        })
                        .map(|w| w.hwnd)
                });
            let res = hwnd.map(activation::activate_window);
            MacroExecResult {
                macro_id: tile.id.clone(),
                ok: res.as_ref().map(|r| r.success).unwrap_or(false),
                summary: res
                    .map(|r| r.message)
                    .unwrap_or_else(|| "Matching workspace window not open".into()),
                output_tail: String::new(),
            }
        }
        SafeMacroKind::ViewLatestError => {
            let log_file = state
                .settings
                .read()
                .map(|s| s.tracked_log_file.clone())
                .unwrap_or_default();
            let default_log = state.app_data_dir.join("dock.log").to_string_lossy().to_string();
            let allowed_roots: Vec<PathBuf> = state
                .agent_store
                .snapshot()
                .map(|s| s.projects)
                .unwrap_or_default()
                .into_iter()
                .map(|p| PathBuf::from(p.workspace_path))
                .chain(std::iter::once(state.app_data_dir.clone()))
                .collect();
            let path = if !log_file.trim().is_empty()
                && crate::commands::is_safe_log_path(&log_file, &allowed_roots)
            {
                log_file
            } else {
                default_log
            };
            let snap = tail_log_file(&path, 24);
            MacroExecResult {
                macro_id: tile.id.clone(),
                ok: snap.exists,
                summary: format!("{} error(s), {} warning(s)", snap.error_count, snap.warn_count),
                output_tail: snap.lines.join("\n"),
            }
        }
        SafeMacroKind::StartFocusTimer | SafeMacroKind::StopFocusTimer => {
            on_vibe_toggle();
            MacroExecResult {
                macro_id: tile.id.clone(),
                ok: true,
                summary: "Toggled Deep Vibe Focus timer".into(),
                output_tail: String::new(),
            }
        }
        SafeMacroKind::CaptureBugReport => MacroExecResult {
            macro_id: tile.id.clone(),
            ok: true,
            summary: "Switch to QA Mode to attach screenshot & report bug".into(),
            output_tail: String::new(),
        },
        SafeMacroKind::RefreshAgentStatus => MacroExecResult {
            macro_id: tile.id.clone(),
            ok: true,
            summary: "Refreshed snapshot".into(),
            output_tail: String::new(),
        },
    };

    state.agent_store.record_audit(
        actor,
        device_id,
        &format!("macro:{}", tile.kind.as_str()),
        target_ws_hint,
        if result.ok { &result.summary } else { "failed" },
    );

    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agents::model::{AgentEvent, AgentEventType};

    #[test]
    fn rejects_unknown_workspace_paths() {
        let store = AgentStore::open_in_memory().unwrap();
        let err = resolve_authorized_workspace(Some("C:\\Windows\\System32"), &store, "");
        assert!(err.is_err());
        assert!(resolve_authorized_workspace(Some("General"), &store, "General").is_err());
    }

    #[test]
    fn resolves_registered_canonical_workspace_only() {
        let store = AgentStore::open_in_memory().unwrap();
        let tmp = std::env::temp_dir().join("veliq_macro_ws_test");
        let _ = std::fs::create_dir_all(&tmp);
        let ws = tmp.to_string_lossy().to_string();
        store
            .record_event(AgentEvent {
                event_id: "ev-ws-1".into(),
                provider: "claude_code".into(),
                session_id: "sess-ws".into(),
                project_id: None,
                workspace_path: Some(ws.clone()),
                event_type: AgentEventType::SessionStarted,
                task_title: None,
                timestamp: "2026-11-17T00:00:00Z".into(),
                metadata: Default::default(),
            })
            .unwrap();

        let resolved = resolve_authorized_workspace(Some(&format!("{ws}\\")), &store, "");
        assert!(resolved.is_ok(), "expected registered dir to resolve: {resolved:?}");

        let _ = std::fs::remove_dir_all(&tmp);
        assert!(resolve_authorized_workspace(Some(&ws), &store, "").is_err());
    }
}
