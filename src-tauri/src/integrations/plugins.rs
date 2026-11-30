use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DockPluginManifest {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub badge: String,
    #[serde(default)]
    pub subtext: Option<String>,
    #[serde(default)]
    pub icon: Option<String>, // "sparkles" | "terminal" | "globe" | "cpu" | "clock" | "zap"
    #[serde(default)]
    pub accent: Option<String>, // hex color e.g. "#5AF7B0"
    #[serde(default)]
    pub poll_url: Option<String>, // strictly http://127.0.0.1:* or http://localhost:*
    #[serde(default)]
    pub json_path: Option<String>, // dot path into JSON e.g. "status" or "data.count"
    #[serde(default)]
    pub click_url: Option<String>, // http(s)://...
    #[serde(default = "default_enabled")]
    pub enabled: bool,
}

fn default_enabled() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DockPluginState {
    pub id: String,
    pub name: String,
    pub badge: String,
    pub subtext: String,
    pub icon: String,
    pub accent: String,
    pub click_url: Option<String>,
    pub poll_url: Option<String>,
    pub online: bool,
    pub enabled: bool,
    pub folder: String,
}

pub fn plugins_root(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("plugins")
}

fn is_safe_local_poll_url(url: &str) -> bool {
    let trimmed = url.trim().to_ascii_lowercase();
    trimmed.starts_with("http://127.0.0.1:")
        || trimmed.starts_with("http://localhost:")
        || trimmed == "http://127.0.0.1"
        || trimmed == "http://localhost"
}

fn is_safe_click_url(url: &str) -> bool {
    let trimmed = url.trim().to_ascii_lowercase();
    trimmed.starts_with("http://") || trimmed.starts_with("https://")
}

fn sanitize_accent(raw: Option<&str>) -> String {
    if let Some(s) = raw {
        let t = s.trim();
        if t.len() == 7
            && t.starts_with('#')
            && t[1..].chars().all(|c| c.is_ascii_hexdigit())
        {
            return t.to_string();
        }
    }
    "#5AF7B0".to_string()
}

fn extract_json_path(val: &serde_json::Value, path: &str) -> Option<String> {
    let mut cur = val;
    for seg in path.split('.').filter(|s| !s.is_empty()) {
        if let Ok(idx) = seg.parse::<usize>() {
            cur = cur.get(idx)?;
        } else {
            cur = cur.get(seg)?;
        }
    }
    match cur {
        serde_json::Value::String(s) => Some(s.clone()),
        serde_json::Value::Number(n) => Some(n.to_string()),
        serde_json::Value::Bool(b) => Some(if *b { "ON".to_string() } else { "OFF".to_string() }),
        serde_json::Value::Array(a) => Some(a.len().to_string()),
        _ => None,
    }
}

fn poll_local_badge(url: &str, json_path: Option<&str>) -> (bool, Option<String>) {
    if !is_safe_local_poll_url(url) {
        return (false, None);
    }
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_millis(350))
        .timeout_read(Duration::from_millis(500))
        .build();
    let Ok(resp) = agent.get(url).call() else {
        return (false, None);
    };
    let Ok(body) = resp.into_string() else {
        return (true, None);
    };
    if let Some(path) = json_path.filter(|p| !p.trim().is_empty()) {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&body) {
            if let Some(found) = extract_json_path(&val, path) {
                return (true, Some(found.chars().take(24).collect()));
            }
        }
    }
    let first_line = body
        .lines()
        .next()
        .unwrap_or("")
        .trim()
        .chars()
        .take(24)
        .collect::<String>();
    (
        true,
        if first_line.is_empty() || first_line.starts_with('<') || first_line.starts_with('{') {
            None
        } else {
            Some(first_line)
        },
    )
}

pub fn list_dock_plugins(app_data_dir: &Path) -> Vec<DockPluginState> {
    let root = plugins_root(app_data_dir);
    let _ = std::fs::create_dir_all(&root);
    let Ok(entries) = std::fs::read_dir(&root) else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for entry in entries.flatten() {
        let dir = entry.path();
        if !dir.is_dir() {
            continue;
        }
        let manifest_path = dir.join("plugin.json");
        let Ok(raw) = std::fs::read_to_string(&manifest_path) else {
            continue;
        };
        let Ok(m) = serde_json::from_str::<DockPluginManifest>(&raw) else {
            continue;
        };
        let clean_id: String = m
            .id
            .trim()
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
            .take(40)
            .collect();
        if clean_id.is_empty() {
            continue;
        }
        let safe_poll = m
            .poll_url
            .as_deref()
            .filter(|u| is_safe_local_poll_url(u))
            .map(str::to_string);
        let safe_click = m
            .click_url
            .as_deref()
            .filter(|u| is_safe_click_url(u))
            .map(str::to_string);

        let (online, live_badge) = if let Some(ref url) = safe_poll {
            poll_local_badge(url, m.json_path.as_deref())
        } else {
            (true, None)
        };

        let badge = live_badge.unwrap_or_else(|| {
            if !m.badge.trim().is_empty() {
                m.badge.trim().chars().take(24).collect()
            } else if safe_poll.is_some() {
                if online { "LIVE".to_string() } else { "OFF".to_string() }
            } else {
                m.name.chars().take(18).collect()
            }
        });

        out.push(DockPluginState {
            id: clean_id,
            name: m.name.trim().chars().take(48).collect(),
            badge,
            subtext: m
                .subtext
                .unwrap_or_default()
                .trim()
                .chars()
                .take(80)
                .collect(),
            icon: m.icon.unwrap_or_else(|| "sparkles".to_string()),
            accent: sanitize_accent(m.accent.as_deref()),
            click_url: safe_click,
            poll_url: safe_poll,
            online,
            enabled: m.enabled,
            folder: dir.to_string_lossy().to_string(),
        });
    }
    out.sort_by(|a, b| a.name.cmp(&b.name));
    out
}

pub fn create_sample_plugin(app_data_dir: &Path, template: &str) -> Result<Vec<DockPluginState>, String> {
    let root = plugins_root(app_data_dir);
    std::fs::create_dir_all(&root).map_err(|e| format!("Failed creating plugins dir: {e}"))?;

    let (folder, manifest) = match template.trim() {
        "ollama-models" => (
            "ollama-models",
            DockPluginManifest {
                id: "ollama-models".into(),
                name: "Ollama Models".into(),
                badge: "0 models".into(),
                subtext: Some("Live local Ollama (:11434) model count".into()),
                icon: Some("cpu".into()),
                accent: Some("#5AF7B0".into()),
                poll_url: Some("http://127.0.0.1:11434/api/tags".into()),
                json_path: Some("models".into()),
                click_url: Some("http://127.0.0.1:11434".into()),
                enabled: true,
            },
        ),
        _ => (
            "local-dev-ping",
            DockPluginManifest {
                id: "local-dev-ping".into(),
                name: "Dev Server".into(),
                badge: ":5173".into(),
                subtext: Some("Watches local Vite/Next dev server on :5173".into()),
                icon: Some("globe".into()),
                accent: Some("#7AA2F7".into()),
                poll_url: Some("http://127.0.0.1:5173".into()),
                json_path: None,
                click_url: Some("http://127.0.0.1:5173".into()),
                enabled: true,
            },
        ),
    };

    let dir = root.join(folder);
    std::fs::create_dir_all(&dir).map_err(|e| format!("Failed creating plugin folder: {e}"))?;
    let json_text = serde_json::to_string_pretty(&manifest)
        .map_err(|e| format!("Failed serializing manifest: {e}"))?;
    std::fs::write(dir.join("plugin.json"), json_text)
        .map_err(|e| format!("Failed writing plugin.json: {e}"))?;

    Ok(list_dock_plugins(app_data_dir))
}

pub fn delete_dock_plugin(app_data_dir: &Path, plugin_id: &str) -> Result<Vec<DockPluginState>, String> {
    let clean: String = plugin_id
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if clean.is_empty() {
        return Err("Invalid plugin id.".to_string());
    }
    let root = plugins_root(app_data_dir);
    if let Ok(entries) = std::fs::read_dir(&root) {
        for entry in entries.flatten() {
            let dir = entry.path();
            let mp = dir.join("plugin.json");
            if let Ok(raw) = std::fs::read_to_string(&mp) {
                if let Ok(m) = serde_json::from_str::<DockPluginManifest>(&raw) {
                    if m.id.trim() == clean {
                        let _ = std::fs::remove_dir_all(&dir);
                    }
                }
            }
        }
    }
    Ok(list_dock_plugins(app_data_dir))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creates_lists_and_deletes_declarative_plugin() {
        let dir = std::env::temp_dir().join(format!(
            "veliq-plugins-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();

        let created = create_sample_plugin(&dir, "ollama-models").unwrap();
        assert_eq!(created.len(), 1);
        assert_eq!(created[0].id, "ollama-models");
        assert_eq!(created[0].accent, "#5AF7B0");

        let after_del = delete_dock_plugin(&dir, "ollama-models").unwrap();
        assert!(after_del.is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn enforces_localhost_only_poll_url_and_extracts_json_path() {
        assert!(is_safe_local_poll_url("http://127.0.0.1:11434/api/tags"));
        assert!(!is_safe_local_poll_url("https://evil.example.com/hook"));

        let v: serde_json::Value = serde_json::json!({"models": [{"name": "a"}, {"name": "b"}]});
        assert_eq!(extract_json_path(&v, "models").as_deref(), Some("2"));
    }
}
