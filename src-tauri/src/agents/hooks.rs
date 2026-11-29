use crate::agents::adapters::capabilities_for_provider;
use crate::agents::model::ProviderHookStatus;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use tracing::info;

const VELIQ_HOOK_MARKER: &str = "veliq";

pub fn resolve_dockctl_command() -> String {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let sibling = dir.join("dockctl.exe");
            if sibling.exists() {
                return sibling.to_string_lossy().to_string();
            }
        }
    }
    "dockctl.exe".to_string()
}

fn user_home() -> PathBuf {
    std::env::var_os("USERPROFILE")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
}

fn provider_config_path(home: &Path, provider: &str) -> Result<PathBuf, String> {
    match provider {
        "antigravity" => Ok(home.join(".gemini").join("config").join("hooks.json")),
        "claude-code" => Ok(home.join(".claude").join("settings.json")),
        "cursor" => Ok(home.join(".cursor").join("hooks.json")),
        "gemini-cli" => Ok(home.join(".gemini").join("settings.json")),
        "codex" => Ok(home.join(".codex").join("config.toml")),
        other => Err(format!("Unsupported hook provider: {other}")),
    }
}

fn legacy_antigravity_path(home: &Path) -> PathBuf {
    home.join(".gemini").join("antigravity").join("hooks.json")
}

pub fn inspect_all_hooks() -> Vec<ProviderHookStatus> {
    inspect_hooks_in_home(&user_home(), &resolve_dockctl_command())
}

pub fn inspect_hooks_in_home(home: &Path, _dockctl_path: &str) -> Vec<ProviderHookStatus> {
    let defs = [
        (
            "antigravity",
            "Antigravity",
            true,
            "SessionStart, PreToolUse, PostToolUse, PreInvocation, PostInvocation, Stop",
        ),
        (
            "claude-code",
            "Claude Code",
            true,
            "SessionStart, PreToolUse, PermissionRequest, Notification, Stop, SessionEnd",
        ),
        (
            "cursor",
            "Cursor",
            false,
            "sessionStart, preToolUse, postToolUse, stop",
        ),
        (
            "gemini-cli",
            "Gemini CLI",
            true,
            "BeforeAgent, AfterAgent, BeforeTool, AfterTool, Notification",
        ),
        (
            "codex",
            "Codex CLI",
            false,
            "notify (turn completion only; approval not exposed by CLI)",
        ),
    ];

    defs.iter()
        .filter_map(|(id, display, supports_approval, notes)| {
            let path = provider_config_path(home, id).ok()?;
            let mut exists = path.exists();
            let mut installed = exists
                && fs::read_to_string(&path)
                    .map(|c| is_hook_installed_in_content(id, &c))
                    .unwrap_or(false);
            if *id == "antigravity" && !installed {
                let legacy = legacy_antigravity_path(home);
                if legacy.exists() {
                    exists = true;
                    installed = fs::read_to_string(&legacy)
                        .map(|c| is_hook_installed_in_content(id, &c))
                        .unwrap_or(false);
                }
            }
            Some(ProviderHookStatus {
                provider: (*id).to_string(),
                display_name: (*display).to_string(),
                config_path: path.to_string_lossy().to_string(),
                config_exists: exists,
                installed,
                supports_approval: *supports_approval,
                notes: (*notes).to_string(),
                capabilities: capabilities_for_provider(id),
            })
        })
        .collect()
}

fn is_hook_installed_in_content(provider: &str, content: &str) -> bool {
    match provider {
        "antigravity" => content.contains("veliq-agent-center") || content.contains("dockctl"),
        _ => content.contains("dockctl") && content.contains(VELIQ_HOOK_MARKER),
    }
}

fn backup_file_if_exists(path: &Path) -> Result<(), String> {
    if !path.exists() {
        return Ok(());
    }
    let bak = PathBuf::from(format!("{}.veliq.bak", path.display()));
    if !bak.exists() {
        fs::copy(path, &bak).map_err(|e| format!("Failed to backup {}: {e}", path.display()))?;
    }
    Ok(())
}

pub fn install_provider_hook(provider: &str) -> Result<Vec<ProviderHookStatus>, String> {
    let home = user_home();
    let cmd = resolve_dockctl_command();
    if !Path::new(&cmd).is_file() {
        return Err(
            "dockctl.exe is not built beside veliq.exe yet — run `cargo build --bin dockctl` first so AI hooks won't block your IDE."
                .to_string(),
        );
    }
    install_hook_in_home(&home, provider, &cmd)?;
    Ok(inspect_hooks_in_home(&home, &cmd))
}

pub fn uninstall_provider_hook(provider: &str) -> Result<Vec<ProviderHookStatus>, String> {
    let home = user_home();
    let cmd = resolve_dockctl_command();
    uninstall_hook_in_home(&home, provider)?;
    Ok(inspect_hooks_in_home(&home, &cmd))
}

pub fn install_hook_in_home(
    home: &Path,
    provider: &str,
    dockctl_path: &str,
) -> Result<(), String> {
    let path = provider_config_path(home, provider)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create {}: {e}", parent.display()))?;
    }
    backup_file_if_exists(&path)?;

    let emit_cmd = format!("\"{dockctl_path}\" emit --provider {provider}");

    match provider {
        "antigravity" => update_json_file(&path, |root| {
            let obj = ensure_object(root);
            let flat = json!([{ "type": "command", "command": emit_cmd, "timeout": 5 }]);
            let matched = json!([{
                "matcher": ".*",
                "hooks": [{ "type": "command", "command": emit_cmd, "timeout": 5 }]
            }]);
            obj.insert(
                "veliq-agent-center".to_string(),
                json!({
                    "enabled": true,
                    "SessionStart": flat,
                    "PreToolUse": matched,
                    "PostToolUse": matched,
                    "PreInvocation": flat,
                    "PostInvocation": flat,
                    "Stop": flat
                }),
            );
        })?,
        "claude-code" => install_grouped_settings_hooks(
            &path,
            &emit_cmd,
            &[
                "SessionStart",
                "PreToolUse",
                "PostToolUse",
                "PermissionRequest",
                "Notification",
                "Stop",
                "SessionEnd",
            ],
        )?,
        "gemini-cli" => install_grouped_settings_hooks(
            &path,
            &emit_cmd,
            &[
                "SessionStart",
                "BeforeAgent",
                "AfterAgent",
                "BeforeTool",
                "AfterTool",
                "Notification",
                "SessionEnd",
            ],
        )?,
        "cursor" => update_json_file(&path, |root| {
            let obj = ensure_object(root);
            if !obj.contains_key("version") {
                obj.insert("version".to_string(), json!(1));
            }
            let hooks_obj = ensure_child_object(obj, "hooks");
            for ev in ["sessionStart", "preToolUse", "postToolUse", "stop"] {
                let arr = ensure_child_array(hooks_obj, ev);
                arr.retain(|item| !json_contains_dockctl(item));
                arr.push(json!({
                    "command": emit_cmd,
                    "_managedBy": VELIQ_HOOK_MARKER
                }));
            }
        })?,
        "codex" => install_codex_toml_notify(&path, dockctl_path)?,
        _ => return Err(format!("Unsupported provider: {provider}")),
    }

    info!(provider, path = %path.display(), "Installed veliq agent hook");
    Ok(())
}

pub fn uninstall_hook_in_home(home: &Path, provider: &str) -> Result<(), String> {
    let path = provider_config_path(home, provider)?;
    if provider == "antigravity" {
        let legacy = legacy_antigravity_path(home);
        if legacy.exists() {
            let _ = backup_file_if_exists(&legacy);
            let _ = update_json_file(&legacy, |root| {
                if let Some(obj) = root.as_object_mut() {
                    obj.remove("veliq-agent-center");
                }
            });
        }
    }
    if !path.exists() {
        return Ok(());
    }
    backup_file_if_exists(&path)?;

    match provider {
        "antigravity" => update_json_file(&path, |root| {
            if let Some(obj) = root.as_object_mut() {
                obj.remove("veliq-agent-center");
            }
        })?,
        "claude-code" | "gemini-cli" => update_json_file(&path, |root| {
            if let Some(hooks) = root.get_mut("hooks").and_then(|v| v.as_object_mut()) {
                for (_, val) in hooks.iter_mut() {
                    if let Some(arr) = val.as_array_mut() {
                        arr.retain(|item| !json_contains_dockctl(item));
                    }
                }
            }
        })?,
        "cursor" => update_json_file(&path, |root| {
            if let Some(hooks) = root.get_mut("hooks").and_then(|v| v.as_object_mut()) {
                for (_, val) in hooks.iter_mut() {
                    if let Some(arr) = val.as_array_mut() {
                        arr.retain(|item| !json_contains_dockctl(item));
                    }
                }
            }
        })?,
        "codex" => {
            let content = fs::read_to_string(&path).map_err(|e| e.to_string())?;
            let filtered: Vec<&str> = content
                .lines()
                .filter(|line| !(line.trim_start().starts_with("notify") && line.contains("dockctl")))
                .collect();
            let mut out = filtered.join("\n");
            if !out.ends_with('\n') && !out.is_empty() {
                out.push('\n');
            }
            fs::write(&path, out).map_err(|e| e.to_string())?;
        }
        _ => return Err(format!("Unsupported provider: {provider}")),
    }

    info!(provider, path = %path.display(), "Removed veliq agent hook");
    Ok(())
}

fn install_grouped_settings_hooks(
    path: &Path,
    emit_cmd: &str,
    event_names: &[&str],
) -> Result<(), String> {
    update_json_file(path, |root| {
        let obj = ensure_object(root);
        let hooks_obj = ensure_child_object(obj, "hooks");
        for ev in event_names {
            let arr = ensure_child_array(hooks_obj, ev);
            arr.retain(|item| !json_contains_dockctl(item));
            arr.push(json!({
                "_managedBy": VELIQ_HOOK_MARKER,
                "hooks": [
                    {
                        "type": "command",
                        "command": emit_cmd
                    }
                ]
            }));
        }
    })
}

fn install_codex_toml_notify(path: &Path, dockctl_path: &str) -> Result<(), String> {
    let existing = if path.exists() {
        fs::read_to_string(path).map_err(|e| e.to_string())?
    } else {
        String::new()
    };
    let escaped = dockctl_path.replace('\\', "\\\\");
    let notify_line = format!(
        "notify = [\"{escaped}\", \"emit\", \"--provider\", \"codex\"] # managedBy={VELIQ_HOOK_MARKER}"
    );

    let mut lines: Vec<String> = existing
        .lines()
        .filter(|l| !(l.trim_start().starts_with("notify") && l.contains("dockctl")))
        .map(str::to_string)
        .collect();

    if lines.iter().any(|l| l.trim_start().starts_with("notify")) {
        return Err(
            "Codex config.toml already has a custom `notify` setting; refusing to overwrite it."
                .into(),
        );
    }

    // Top-level TOML key must precede `[section]` headers.
    let insert_at = lines
        .iter()
        .position(|l| l.trim_start().starts_with('['))
        .unwrap_or(lines.len());
    lines.insert(insert_at, notify_line);
    let mut out = lines.join("\n");
    out.push('\n');
    fs::write(path, out).map_err(|e| e.to_string())
}

fn update_json_file<F>(path: &Path, mutator: F) -> Result<(), String>
where
    F: FnOnce(&mut Value),
{
    let mut root = if path.exists() {
        let text = fs::read_to_string(path)
            .map_err(|e| format!("Failed to read {}: {e}", path.display()))?;
        if text.trim().is_empty() {
            json!({})
        } else {
            serde_json::from_str::<Value>(&text)
                .map_err(|e| format!("Invalid JSON in {}: {e}", path.display()))?
        }
    } else {
        json!({})
    };

    mutator(&mut root);
    let pretty = serde_json::to_string_pretty(&root).map_err(|e| e.to_string())?;
    fs::write(path, pretty).map_err(|e| format!("Failed to write {}: {e}", path.display()))
}

fn ensure_object(val: &mut Value) -> &mut serde_json::Map<String, Value> {
    if !val.is_object() {
        *val = json!({});
    }
    val.as_object_mut().expect("object ensured")
}

fn ensure_child_object<'a>(
    parent: &'a mut serde_json::Map<String, Value>,
    key: &str,
) -> &'a mut serde_json::Map<String, Value> {
    let entry = parent.entry(key.to_string()).or_insert_with(|| json!({}));
    if !entry.is_object() {
        *entry = json!({});
    }
    entry.as_object_mut().expect("child object ensured")
}

fn ensure_child_array<'a>(
    parent: &'a mut serde_json::Map<String, Value>,
    key: &str,
) -> &'a mut Vec<Value> {
    let entry = parent.entry(key.to_string()).or_insert_with(|| json!([]));
    if !entry.is_array() {
        *entry = json!([]);
    }
    entry.as_array_mut().expect("child array ensured")
}

fn json_contains_dockctl(val: &Value) -> bool {
    let text = val.to_string();
    text.contains("dockctl") || text.contains("\"_managedBy\":\"veliq\"")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn claude_hook_install_is_backed_up_idempotent_and_removable() {
        let temp = std::env::temp_dir().join(format!("veliq-hook-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&temp);
        let claude_dir = temp.join(".claude");
        fs::create_dir_all(&claude_dir).unwrap();
        let settings_path = claude_dir.join("settings.json");

        // Pre-existing user hook must stay untouched
        fs::write(
            &settings_path,
            r#"{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Write", "hooks": [{ "type": "command", "command": "my-linter.exe" }] }
    ]
  }
}"#,
        )
        .unwrap();

        install_hook_in_home(&temp, "claude-code", "C:\\veliq\\dockctl.exe").unwrap();
        install_hook_in_home(&temp, "claude-code", "C:\\veliq\\dockctl.exe").unwrap();

        assert!(claude_dir.join("settings.json.veliq.bak").exists());
        let installed: Value =
            serde_json::from_str(&fs::read_to_string(&settings_path).unwrap()).unwrap();
        let pre = installed["hooks"]["PreToolUse"].as_array().unwrap();
        assert_eq!(pre.len(), 2); // Existing user hook + exactly 1 veliq entry (no duplicate!)

        uninstall_hook_in_home(&temp, "claude-code").unwrap();
        let cleaned: Value =
            serde_json::from_str(&fs::read_to_string(&settings_path).unwrap()).unwrap();
        let pre_after = cleaned["hooks"]["PreToolUse"].as_array().unwrap();
        assert_eq!(pre_after.len(), 1);
        assert!(pre_after[0].to_string().contains("my-linter.exe"));

        let _ = fs::remove_dir_all(&temp);
    }
}
