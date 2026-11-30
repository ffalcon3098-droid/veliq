use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemeSyncReport {
    pub preset_id: String,
    pub scheme_name: String,
    pub synced_apps: Vec<String>,
    pub message: String,
}

fn terminal_scheme_for_preset(preset_id: &str) -> (&'static str, Value) {
    match preset_id.trim() {
        "pastel-chalk" => (
            "VELIQ Pastel Chalk",
            json!({
                "name": "VELIQ Pastel Chalk",
                "background": "#FBF6F0",
                "foreground": "#362F35",
                "cursorColor": "#D47A92",
                "selectionBackground": "#EEDCE3",
                "black": "#4A4148",
                "red": "#D47A92",
                "green": "#6FA98E",
                "yellow": "#C99A5B",
                "blue": "#7A94C8",
                "purple": "#9B8CC4",
                "cyan": "#68A7AD",
                "white": "#EFE6DD",
                "brightBlack": "#867780",
                "brightRed": "#E48EA4",
                "brightGreen": "#85BEA3",
                "brightYellow": "#DCB074",
                "brightBlue": "#93ACD9",
                "brightPurple": "#B2A4D8",
                "brightCyan": "#80BDC3",
                "brightWhite": "#FFFDF9"
            }),
        ),
        "pixel-bit" => (
            "VELIQ 8-Bit Digital",
            json!({
                "name": "VELIQ 8-Bit Digital",
                "background": "#0B0E14",
                "foreground": "#E6F4EE",
                "cursorColor": "#5AF7B0",
                "selectionBackground": "#1D352B",
                "black": "#141A24",
                "red": "#FF6B7D",
                "green": "#5AF7B0",
                "yellow": "#F7C95A",
                "blue": "#63B3FF",
                "purple": "#C39BFF",
                "cyan": "#5AE0F7",
                "white": "#D6E4DD",
                "brightBlack": "#4A5A74",
                "brightRed": "#FF8796",
                "brightGreen": "#7EFFC6",
                "brightYellow": "#FFE082",
                "brightBlue": "#88C8FF",
                "brightPurple": "#D8BFFF",
                "brightCyan": "#84EEFF",
                "brightWhite": "#FFFFFF"
            }),
        ),
        "tokyo-night" => (
            "VELIQ Tokyo Night",
            json!({
                "name": "VELIQ Tokyo Night",
                "background": "#1A1B26",
                "foreground": "#C0CAF5",
                "cursorColor": "#7AA2F7",
                "selectionBackground": "#2E3C64",
                "black": "#15161E",
                "red": "#F7768E",
                "green": "#9ECE6A",
                "yellow": "#E0AF68",
                "blue": "#7AA2F7",
                "purple": "#BB9AF7",
                "cyan": "#7DCFFF",
                "white": "#A9B1D6",
                "brightBlack": "#414868",
                "brightRed": "#F7768E",
                "brightGreen": "#9ECE6A",
                "brightYellow": "#E0AF68",
                "brightBlue": "#7AA2F7",
                "brightPurple": "#BB9AF7",
                "brightCyan": "#7DCFFF",
                "brightWhite": "#C0CAF5"
            }),
        ),
        "osaka-jade" => (
            "VELIQ Osaka Jade",
            json!({
                "name": "VELIQ Osaka Jade",
                "background": "#111C18",
                "foreground": "#D7E6DF",
                "cursorColor": "#58C49F",
                "selectionBackground": "#213A31",
                "black": "#172520",
                "red": "#E07A7A",
                "green": "#58C49F",
                "yellow": "#D6C39A",
                "blue": "#6EA7C8",
                "purple": "#A893C9",
                "cyan": "#62B8B2",
                "white": "#C7D8D0",
                "brightBlack": "#4B665C",
                "brightRed": "#EE9595",
                "brightGreen": "#78DAB8",
                "brightYellow": "#E6D5B2",
                "brightBlue": "#8AC0DE",
                "brightPurple": "#C0AEDD",
                "brightCyan": "#82CFC9",
                "brightWhite": "#EFF7F3"
            }),
        ),
        "gruvbox-matte" => (
            "VELIQ Gruvbox Matte",
            json!({
                "name": "VELIQ Gruvbox Matte",
                "background": "#1D2021",
                "foreground": "#EBDBB2",
                "cursorColor": "#E78A4E",
                "selectionBackground": "#3C3836",
                "black": "#282828",
                "red": "#EA6962",
                "green": "#A9B665",
                "yellow": "#D8A657",
                "blue": "#7DAEA3",
                "purple": "#D3869B",
                "cyan": "#89B482",
                "white": "#D4BE98",
                "brightBlack": "#665C54",
                "brightRed": "#FB4934",
                "brightGreen": "#B8BB26",
                "brightYellow": "#FABD2F",
                "brightBlue": "#83A598",
                "brightPurple": "#D3869B",
                "brightCyan": "#8EC07C",
                "brightWhite": "#FBF1C7"
            }),
        ),
        _ => (
            "VELIQ Aurora Glass",
            json!({
                "name": "VELIQ Aurora Glass",
                "background": "#12142B",
                "foreground": "#ECEBFF",
                "cursorColor": "#9368FF",
                "selectionBackground": "#2C2B59",
                "black": "#181B38",
                "red": "#FB7185",
                "green": "#4ADE80",
                "yellow": "#FBBF24",
                "blue": "#38BDF8",
                "purple": "#A78BFA",
                "cyan": "#22D3EE",
                "white": "#E2E8F0",
                "brightBlack": "#525885",
                "brightRed": "#FDA4AF",
                "brightGreen": "#86EFAC",
                "brightYellow": "#FDE68A",
                "brightBlue": "#7DD3FC",
                "brightPurple": "#C4B5FD",
                "brightCyan": "#67E8F9",
                "brightWhite": "#FFFFFF"
            }),
        ),
    }
}

/// Strips `//` line comments and `/* ... */` block comments outside of JSON strings,
/// plus trailing commas before `}` or `]`, so Windows Terminal JSONC files parse safely.
pub fn strip_jsonc(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = String::with_capacity(raw.len());
    let mut i = 0;
    let mut in_string = false;
    let mut escape = false;

    while i < bytes.len() {
        let ch = bytes[i] as char;
        if in_string {
            out.push(ch);
            if escape {
                escape = false;
            } else if ch == '\\' {
                escape = true;
            } else if ch == '"' {
                in_string = false;
            }
            i += 1;
            continue;
        }
        if ch == '"' {
            in_string = true;
            out.push(ch);
            i += 1;
            continue;
        }
        if ch == '/' && i + 1 < bytes.len() && bytes[i + 1] == b'/' {
            i += 2;
            while i < bytes.len() && bytes[i] != b'\n' {
                i += 1;
            }
            continue;
        }
        if ch == '/' && i + 1 < bytes.len() && bytes[i + 1] == b'*' {
            i += 2;
            while i + 1 < bytes.len() && !(bytes[i] == b'*' && bytes[i + 1] == b'/') {
                i += 1;
            }
            i = (i + 2).min(bytes.len());
            continue;
        }
        out.push(ch);
        i += 1;
    }

    // Remove trailing commas before } or ]
    let chars: Vec<char> = out.chars().collect();
    let mut cleaned = String::with_capacity(out.len());
    let mut j = 0;
    in_string = false;
    escape = false;
    while j < chars.len() {
        let c = chars[j];
        if in_string {
            cleaned.push(c);
            if escape {
                escape = false;
            } else if c == '\\' {
                escape = true;
            } else if c == '"' {
                in_string = false;
            }
            j += 1;
            continue;
        }
        if c == '"' {
            in_string = true;
            cleaned.push(c);
            j += 1;
            continue;
        }
        if c == ',' {
            let mut k = j + 1;
            while k < chars.len() && chars[k].is_whitespace() {
                k += 1;
            }
            if k < chars.len() && (chars[k] == '}' || chars[k] == ']') {
                j += 1;
                continue;
            }
        }
        cleaned.push(c);
        j += 1;
    }
    cleaned
}

fn find_windows_terminal_configs() -> Vec<(&'static str, PathBuf)> {
    let mut found = Vec::new();
    let Ok(local) = std::env::var("LOCALAPPDATA") else {
        return found;
    };
    let root = PathBuf::from(local);
    let candidates = [
        (
            "Windows Terminal",
            root.join("Packages")
                .join("Microsoft.WindowsTerminal_8wekyb3d8bbwe")
                .join("LocalState")
                .join("settings.json"),
        ),
        (
            "Windows Terminal Preview",
            root.join("Packages")
                .join("Microsoft.WindowsTerminalPreview_8wekyb3d8bbwe")
                .join("LocalState")
                .join("settings.json"),
        ),
        (
            "Windows Terminal (Unpackaged)",
            root.join("Microsoft")
                .join("Windows Terminal")
                .join("settings.json"),
        ),
    ];
    for (label, path) in candidates {
        if path.is_file() {
            found.push((label, path));
        }
    }
    found
}

pub fn apply_scheme_to_terminal_file(
    settings_path: &Path,
    scheme_name: &str,
    scheme_value: &Value,
) -> Result<(), String> {
    let raw = std::fs::read_to_string(settings_path)
        .map_err(|e| format!("Failed reading {}: {e}", settings_path.display()))?;
    let stripped = strip_jsonc(&raw);
    let mut doc: Value = serde_json::from_str(&stripped)
        .map_err(|e| format!("Invalid JSON in {}: {e}", settings_path.display()))?;
    let Some(obj) = doc.as_object_mut() else {
        return Err("Windows Terminal settings.json root is not an object.".to_string());
    };

    // One-time backup before VELIQ ever modifies settings.json
    let bak = settings_path.with_extension("json.veliq.bak");
    if !bak.exists() {
        let _ = std::fs::write(&bak, &raw);
    }

    // Upsert scheme in schemes[]
    let schemes = obj
        .entry("schemes")
        .or_insert_with(|| Value::Array(Vec::new()));
    if let Some(arr) = schemes.as_array_mut() {
        if let Some(existing) = arr
            .iter_mut()
            .find(|s| s.get("name").and_then(|n| n.as_str()) == Some(scheme_name))
        {
            *existing = scheme_value.clone();
        } else {
            arr.push(scheme_value.clone());
        }
    }

    // Set profiles.defaults.colorScheme
    let profiles = obj
        .entry("profiles")
        .or_insert_with(|| json!({ "defaults": {} }));
    if let Some(p_obj) = profiles.as_object_mut() {
        let defaults = p_obj.entry("defaults").or_insert_with(|| json!({}));
        if let Some(d_obj) = defaults.as_object_mut() {
            d_obj.insert("colorScheme".to_string(), Value::String(scheme_name.to_string()));
        }
    }

    let formatted = serde_json::to_string_pretty(&doc)
        .map_err(|e| format!("Failed serializing settings.json: {e}"))?;
    let tmp = settings_path.with_extension("json.veliq.tmp");
    std::fs::write(&tmp, formatted)
        .map_err(|e| format!("Failed writing temp settings file: {e}"))?;
    std::fs::rename(&tmp, settings_path)
        .map_err(|e| format!("Failed replacing settings.json: {e}"))?;
    Ok(())
}

pub fn sync_external_themes(preset_id: &str) -> Result<ThemeSyncReport, String> {
    let (scheme_name, scheme_value) = terminal_scheme_for_preset(preset_id);
    let configs = find_windows_terminal_configs();
    if configs.is_empty() {
        return Ok(ThemeSyncReport {
            preset_id: preset_id.to_string(),
            scheme_name: scheme_name.to_string(),
            synced_apps: Vec::new(),
            message: "Windows Terminal settings.json not found on this machine.".to_string(),
        });
    }

    let mut synced = Vec::new();
    let mut errors = Vec::new();
    for (label, path) in configs {
        match apply_scheme_to_terminal_file(&path, scheme_name, &scheme_value) {
            Ok(()) => synced.push(label.to_string()),
            Err(e) => errors.push(format!("{label}: {e}")),
        }
    }

    if synced.is_empty() {
        return Err(errors.join(" | "));
    }

    Ok(ThemeSyncReport {
        preset_id: preset_id.to_string(),
        scheme_name: scheme_name.to_string(),
        synced_apps: synced.clone(),
        message: format!("Synced \"{scheme_name}\" to {} (backup saved).", synced.join(", ")),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_jsonc_comments_and_trailing_commas() {
        let raw = r#"{
            // comment
            "profiles": {
                "defaults": { "fontSize": 11, },
            }, /* block */
            "schemes": [],
        }"#;
        let parsed: Value = serde_json::from_str(&strip_jsonc(raw)).expect("valid json");
        assert_eq!(parsed["profiles"]["defaults"]["fontSize"], 11);
    }

    #[test]
    fn upserts_terminal_scheme_idempotently_with_backup() {
        let dir = std::env::temp_dir().join(format!(
            "veliq-theme-sync-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("settings.json");
        std::fs::write(&file, r#"{"profiles":{"defaults":{}},"schemes":[]}"#).unwrap();

        let (name, val) = terminal_scheme_for_preset("pastel-chalk");
        apply_scheme_to_terminal_file(&file, name, &val).unwrap();
        apply_scheme_to_terminal_file(&file, name, &val).unwrap();

        assert!(file.with_extension("json.veliq.bak").is_file());
        let saved: Value =
            serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        assert_eq!(saved["profiles"]["defaults"]["colorScheme"], "VELIQ Pastel Chalk");
        assert_eq!(saved["schemes"].as_array().unwrap().len(), 1);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
