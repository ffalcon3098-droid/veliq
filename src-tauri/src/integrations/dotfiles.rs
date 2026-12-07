//! System-wide Theme Cascade (Chromium Browser + Starship Prompt),
//! Opinionated Arch-Style Dev Stack Installer (winget), Shareable Dotfiles (`veliq-dotfiles.json`),
//! and Borderless Web Apps (`--app=URL`).

use crate::integrations::community_themes::{
    import_community_theme_json, list_community_themes, CommunityThemeManifest,
};
use crate::settings::DockSettings;
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DevStackTool {
    pub id: String,
    pub name: String,
    pub winget_id: String,
    pub binary: String,
    pub category: String,
    pub description: String,
    pub installed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VeliqDotfilesBundle {
    pub schema: String,
    pub exported_at: String,
    pub active_theme_id: Option<String>,
    pub veliq_os_mode: bool,
    pub minimal_bar_mode: bool,
    pub hide_bottom_dock: bool,
    pub auto_tiling: bool,
    pub tiling_gap_px: u32,
    pub active_window_border: bool,
    #[serde(default)]
    pub sharp_window_corners: bool,
    pub show_desktop_hud: bool,
    pub sync_wallpaper_theme: bool,
    pub sync_windows_accent: bool,
    pub sync_terminal_theme: bool,
    pub sync_editor_theme: bool,
    pub sync_browser_theme: bool,
    pub sync_starship_prompt: bool,
    #[serde(default)]
    pub custom_themes: Vec<CommunityThemeManifest>,
}

#[cfg(windows)]
fn is_process_running(exe_name_lower: &str) -> bool {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
    };
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return false;
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut found = false;
        if Process32FirstW(snap, &mut entry).is_ok() {
            loop {
                let len = entry
                    .szExeFile
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(entry.szExeFile.len());
                let name = String::from_utf16_lossy(&entry.szExeFile[..len]).to_ascii_lowercase();
                if name == exe_name_lower {
                    found = true;
                    break;
                }
                if Process32NextW(snap, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
        found
    }
}

#[cfg(not(windows))]
fn is_process_running(_exe_name_lower: &str) -> bool {
    false
}

fn find_chromium_preferences() -> Vec<(&'static str, &'static str, PathBuf)> {
    let Ok(local) = std::env::var("LOCALAPPDATA") else {
        return Vec::new();
    };
    let root = PathBuf::from(local);
    let candidates = [
        (
            "Chrome",
            "chrome.exe",
            root.join("Google\\Chrome\\User Data\\Default\\Preferences"),
        ),
        (
            "Brave",
            "brave.exe",
            root.join("BraveSoftware\\Brave-Browser\\User Data\\Default\\Preferences"),
        ),
        (
            "Edge",
            "msedge.exe",
            root.join("Microsoft\\Edge\\User Data\\Default\\Preferences"),
        ),
    ];
    candidates.into_iter().filter(|(_, _, p)| p.is_file()).collect()
}

/// Converts `(r, g, b)` to Chromium's signed 32-bit ARGB color integer (`0xFFRRGGBB` as `i32`).
fn rgb_to_chromium_argb(rgb: (u8, u8, u8)) -> i32 {
    let u: u32 = 0xFF00_0000 | ((rgb.0 as u32) << 16) | ((rgb.1 as u32) << 8) | (rgb.2 as u32);
    u as i32
}

/// Syncs Chromium-family browser color theme cleanly. Skips live running browsers to prevent
/// Chromium HMAC corruption or lock failures; records a marker so restore only strips our 3 keys.
pub fn sync_chromium_browser_themes(accent_rgb: (u8, u8, u8)) -> (Vec<String>, Vec<String>) {
    let mut synced = Vec::new();
    let mut errors = Vec::new();
    let argb = rgb_to_chromium_argb(accent_rgb);

    for (label, exe_name, pref_path) in find_chromium_preferences() {
        if is_process_running(exe_name) {
            errors.push(format!("{label}: close {label} first to apply browser theme safely"));
            continue;
        }
        let raw = match std::fs::read_to_string(&pref_path) {
            Ok(r) => r,
            Err(e) => {
                errors.push(format!("{label}: {e}"));
                continue;
            }
        };
        let mut doc: Value = match serde_json::from_str(&raw) {
            Ok(v) => v,
            Err(e) => {
                errors.push(format!("{label} JSON: {e}"));
                continue;
            }
        };
        if let Some(root) = doc.as_object_mut() {
            let browser = root.entry("browser").or_insert_with(|| json!({}));
            if let Some(b_obj) = browser.as_object_mut() {
                let theme = b_obj.entry("theme").or_insert_with(|| json!({}));
                if let Some(t_obj) = theme.as_object_mut() {
                    t_obj.insert("color_scheme2".into(), json!(2));
                    t_obj.insert("color_variant2".into(), json!(1));
                    t_obj.insert("user_color2".into(), json!(argb));
                }
            }
        }
        let tmp = pref_path.with_extension("veliq.tmp");
        let write_res = serde_json::to_string(&doc)
            .map_err(|e| e.to_string())
            .and_then(|s| std::fs::write(&tmp, s).map_err(|e| e.to_string()))
            .and_then(|_| std::fs::rename(&tmp, &pref_path).map_err(|e| e.to_string()));
        match write_res {
            Ok(()) => {
                let marker = pref_path.with_extension("veliq.synced");
                let _ = std::fs::write(marker, "1");
                synced.push(format!("{label} Theme"));
            }
            Err(e) => {
                let _ = std::fs::remove_file(&tmp);
                errors.push(format!("{label}: {e}"));
            }
        }
    }

    (synced, errors)
}

/// Restores Chromium browser themes non-destructively by removing ONLY the 3 `browser.theme.*`
/// keys Veliq wrote from the CURRENT `Preferences` file (never overwriting user extensions/settings).
pub fn restore_chromium_browser_themes() -> Vec<String> {
    let mut restored = Vec::new();
    for (label, exe_name, pref_path) in find_chromium_preferences() {
        let marker = pref_path.with_extension("veliq.synced");
        let legacy_bak = pref_path.with_extension("veliq.bak");
        if !marker.exists() && !legacy_bak.exists() {
            continue;
        }
        if is_process_running(exe_name) {
            continue;
        }
        if let Ok(raw) = std::fs::read_to_string(&pref_path) {
            if let Ok(mut doc) = serde_json::from_str::<Value>(&raw) {
                let mut changed = false;
                if let Some(t_obj) = doc
                    .get_mut("browser")
                    .and_then(|b| b.get_mut("theme"))
                    .and_then(|t| t.as_object_mut())
                {
                    for k in ["color_scheme2", "color_variant2", "user_color2"] {
                        if t_obj.remove(k).is_some() {
                            changed = true;
                        }
                    }
                }
                if changed {
                    let tmp = pref_path.with_extension("veliq.tmp");
                    if let Ok(out) = serde_json::to_string(&doc) {
                        if std::fs::write(&tmp, out).is_ok() && std::fs::rename(&tmp, &pref_path).is_ok() {
                            restored.push(format!("{label} Theme"));
                        } else {
                            let _ = std::fs::remove_file(&tmp);
                        }
                    }
                }
            }
        }
        let _ = std::fs::remove_file(&marker);
        let _ = std::fs::remove_file(&legacy_bak);
    }
    restored
}

fn starship_config_path() -> Option<PathBuf> {
    let home = std::env::var("USERPROFILE").ok()?;
    Some(PathBuf::from(home).join(".config").join("starship.toml"))
}

fn sanitize_hex_or_default(raw: &str, fallback: &str) -> String {
    let trimmed = raw.trim();
    let hex = trimmed.strip_prefix('#').unwrap_or(trimmed);
    if hex.len() == 6 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
        format!("#{}", hex.to_ascii_uppercase())
    } else {
        fallback.to_string()
    }
}

/// Generates a crisp Omarchy-style `~/.config/starship.toml` matching the active theme palette.
pub fn sync_starship_prompt_theme(
    scheme_name: &str,
    accent_hex: &str,
    secondary_hex: &str,
    fg_hex: &str,
) -> Result<String, String> {
    let Some(path) = starship_config_path() else {
        return Err("USERPROFILE not set".into());
    };
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("Starship dir: {e}"))?;
    }
    let bak = path.with_extension("toml.veliq.bak");
    let created_marker = path.with_extension("toml.veliq.created");
    if path.is_file() {
        if !bak.exists() && !created_marker.exists() {
            let _ = std::fs::copy(&path, &bak);
        }
    } else if !bak.exists() {
        let _ = std::fs::write(&created_marker, "1");
    }

    let safe_name: String = scheme_name
        .chars()
        .filter(|c| !c.is_control() && *c != '\r' && *c != '\n')
        .take(48)
        .collect();
    let acc = sanitize_hex_or_default(accent_hex, "#7AA2F7");
    let sec = sanitize_hex_or_default(secondary_hex, "#9ECE6A");
    let fg = sanitize_hex_or_default(fg_hex, "#C0CAF5");

    let toml = format!(
        r#"# Generated by Veliq ({safe_name}) — original backed up to starship.toml.veliq.bak
add_newline = false
format = "$directory$git_branch$git_status$rust$nodejs$python$character"

[directory]
style = "bold {acc}"
truncation_length = 3
truncation_symbol = ".../"

[git_branch]
symbol = "git:"
style = "bold {sec}"
format = "[$symbol$branch]($style) "

[git_status]
style = "bold {acc}"
format = "([$all_status$ahead_behind]($style) )"

[rust]
symbol = "rs "
style = "{sec}"

[nodejs]
symbol = "node "
style = "{sec}"

[python]
symbol = "py "
style = "{fg}"

[character]
success_symbol = "[❯](bold {acc})"
error_symbol = "[❯](bold #F7768E)"
"#
    );

    let tmp = path.with_extension("toml.veliq.tmp");
    std::fs::write(&tmp, toml).map_err(|e| format!("Starship write: {e}"))?;
    if let Err(e) = std::fs::rename(&tmp, &path) {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("Starship rename: {e}"));
    }
    Ok("Starship Prompt".into())
}

pub fn restore_starship_prompt_theme() -> bool {
    let Some(path) = starship_config_path() else {
        return false;
    };
    let bak = path.with_extension("toml.veliq.bak");
    let created_marker = path.with_extension("toml.veliq.created");
    if bak.is_file() && std::fs::copy(&bak, &path).is_ok() {
        let _ = std::fs::remove_file(&bak);
        let _ = std::fs::remove_file(&created_marker);
        return true;
    }
    if created_marker.is_file() {
        let _ = std::fs::remove_file(&path);
        let _ = std::fs::remove_file(&created_marker);
        return true;
    }
    false
}

#[cfg(windows)]
fn read_fresh_registry_path_entries() -> Vec<PathBuf> {
    use windows::core::PCWSTR;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE,
        KEY_READ, REG_VALUE_TYPE,
    };

    fn read_key(root: HKEY, subkey: &str) -> Option<String> {
        let wide_sub: Vec<u16> = subkey.encode_utf16().chain(std::iter::once(0)).collect();
        let wide_val: Vec<u16> = "Path".encode_utf16().chain(std::iter::once(0)).collect();
        let mut hkey = HKEY::default();
        unsafe {
            if RegOpenKeyExW(root, PCWSTR(wide_sub.as_ptr()), 0, KEY_READ, &mut hkey).is_err() {
                return None;
            }
            let mut size = 0u32;
            let mut kind = REG_VALUE_TYPE(0);
            let ok = RegQueryValueExW(
                hkey,
                PCWSTR(wide_val.as_ptr()),
                None,
                Some(&mut kind),
                None,
                Some(&mut size),
            )
            .is_ok();
            let result = if ok && size >= 2 {
                let mut buf = vec![0u16; (size as usize + 1) / 2];
                if RegQueryValueExW(
                    hkey,
                    PCWSTR(wide_val.as_ptr()),
                    None,
                    Some(&mut kind),
                    Some(buf.as_mut_ptr() as *mut u8),
                    Some(&mut size),
                )
                .is_ok()
                {
                    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
                    Some(String::from_utf16_lossy(&buf[..len]))
                } else {
                    None
                }
            } else {
                None
            };
            let _ = RegCloseKey(hkey);
            result
        }
    }

    let mut dirs = Vec::new();
    for raw in [
        read_key(HKEY_CURRENT_USER, "Environment"),
        read_key(
            HKEY_LOCAL_MACHINE,
            r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment",
        ),
    ]
    .into_iter()
    .flatten()
    {
        for part in raw.split(';').map(str::trim).filter(|s| !s.is_empty()) {
            dirs.push(PathBuf::from(part));
        }
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        dirs.push(PathBuf::from(local).join(r"Microsoft\WinGet\Links"));
    }
    dirs
}

#[cfg(not(windows))]
fn read_fresh_registry_path_entries() -> Vec<PathBuf> {
    Vec::new()
}

fn binary_on_path(bin: &str) -> bool {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    dirs.extend(read_fresh_registry_path_entries());

    let exts = ["", ".exe", ".cmd", ".bat"];
    for dir in dirs {
        for ext in &exts {
            let candidate = dir.join(format!("{bin}{ext}"));
            if candidate.is_file() {
                return true;
            }
        }
    }
    false
}

/// Curated Arch/Omarchy-grade terminal & dev stack installable via official `winget`.
pub fn list_dev_stack_tools() -> Vec<DevStackTool> {
    let specs: &[(&str, &str, &str, &str, &str, &str)] = &[
        (
            "starship",
            "Starship Prompt",
            "Starship.Starship",
            "starship",
            "Shell",
            "Minimal, ultra-fast cross-shell prompt (auto-themed by Veliq).",
        ),
        (
            "btop4win",
            "btop4win Monitor",
            "aristocratos.btop4win",
            "btop4win",
            "System",
            "Classic Arch/Omarchy terminal resource monitor (CPU/RAM/Net/Procs).",
        ),
        (
            "lazygit",
            "Lazygit TUI",
            "JesseDuffield.lazygit",
            "lazygit",
            "Git",
            "Keyboard-first terminal UI for Git workflows.",
        ),
        (
            "fastfetch",
            "Fastfetch",
            "Fastfetch-cli.Fastfetch",
            "fastfetch",
            "System",
            "Instant system info card in your terminal.",
        ),
        (
            "ripgrep",
            "Ripgrep (rg)",
            "BurntSushi.ripgrep.MSVC",
            "rg",
            "Search",
            "Ultra-fast recursive code search.",
        ),
        (
            "fzf",
            "fzf Fuzzy Finder",
            "junegunn.fzf",
            "fzf",
            "Search",
            "Command-line fuzzy finder for files, git, and history.",
        ),
        (
            "zoxide",
            "Zoxide (z)",
            "ajeetdsouza.zoxide",
            "zoxide",
            "Shell",
            "Smarter cd command that remembers frequent directories.",
        ),
        (
            "neovim",
            "Neovim",
            "Neovim.Neovim",
            "nvim",
            "Editor",
            "Hyperextensible Vim-based terminal code editor.",
        ),
    ];

    specs
        .iter()
        .map(|(id, name, winget_id, bin, cat, desc)| DevStackTool {
            id: (*id).into(),
            name: (*name).into(),
            winget_id: (*winget_id).into(),
            binary: (*bin).into(),
            category: (*cat).into(),
            description: (*desc).into(),
            installed: binary_on_path(bin),
        })
        .collect()
}

/// Launches official `winget install --exact` in a dedicated console window using UTF-16LE `-EncodedCommand`.
#[cfg(windows)]
pub fn install_dev_stack_tool(tool_id: &str) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NEW_CONSOLE: u32 = 0x0000_0010;

    let tools = list_dev_stack_tools();
    let targets: Vec<DevStackTool> = if tool_id == "all" {
        tools.into_iter().filter(|t| !t.installed).collect()
    } else {
        match tools.into_iter().find(|t| t.id == tool_id) {
            Some(t) => vec![t],
            None => return Err(format!("Unknown dev stack tool: {tool_id}")),
        }
    };

    if targets.is_empty() {
        return Ok("All curated Dev Stack tools are already installed!".into());
    }

    let mut cmds = Vec::new();
    for t in &targets {
        let safe_name = t.name.replace('\'', "''");
        let safe_id = t.winget_id.replace('\'', "''");
        cmds.push(format!(
            "Write-Host 'Installing {safe_name} ({safe_id})...' -ForegroundColor Cyan; winget install --exact --id '{safe_id}' --accept-package-agreements --accept-source-agreements"
        ));
    }
    let script = format!(
        "{}; Write-Host \"`nDone! Refresh Dev Stack or restart your terminal.\" -ForegroundColor Green; Read-Host 'Press Enter to close'",
        cmds.join("; ")
    );
    let utf16_bytes: Vec<u8> = script
        .encode_utf16()
        .flat_map(|u| u.to_le_bytes())
        .collect();
    let encoded = base64::engine::general_purpose::STANDARD.encode(utf16_bytes);

    std::process::Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-EncodedCommand",
            &encoded,
        ])
        .creation_flags(CREATE_NEW_CONSOLE)
        .spawn()
        .map_err(|e| format!("Failed launching winget installer: {e}"))?;

    Ok(format!(
        "Opened winget installer for {} tool(s).",
        targets.len()
    ))
}

#[cfg(not(windows))]
pub fn install_dev_stack_tool(_tool_id: &str) -> Result<String, String> {
    Err("winget install is Windows-only.".into())
}

/// Exports the user's complete Windows-Omarchy configuration + custom themes into a single shareable JSON.
pub fn export_dotfiles_json(app_data_dir: &Path, settings: &DockSettings) -> Result<String, String> {
    let custom_themes: Vec<CommunityThemeManifest> = list_community_themes(app_data_dir)
        .into_iter()
        .filter(|t| !t.built_in)
        .collect();
    let now_secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let bundle = VeliqDotfilesBundle {
        schema: "veliq-dotfiles/v1".into(),
        exported_at: format!("{now_secs}"),
        active_theme_id: settings.active_community_theme.clone(),
        veliq_os_mode: settings.veliq_os_mode,
        minimal_bar_mode: settings.minimal_bar_mode,
        hide_bottom_dock: settings.hide_bottom_dock,
        auto_tiling: settings.auto_tiling,
        tiling_gap_px: settings.tiling_gap_px,
        active_window_border: settings.active_window_border,
        sharp_window_corners: settings.sharp_window_corners,
        show_desktop_hud: settings.show_desktop_hud,
        sync_wallpaper_theme: settings.sync_wallpaper_theme,
        sync_windows_accent: settings.sync_windows_accent,
        sync_terminal_theme: settings.sync_terminal_theme,
        sync_editor_theme: settings.sync_editor_theme,
        sync_browser_theme: settings.sync_browser_theme,
        sync_starship_prompt: settings.sync_starship_prompt,
        custom_themes,
    };
    serde_json::to_string_pretty(&bundle).map_err(|e| format!("Export dotfiles failed: {e}"))
}

/// Imports a shared `veliq-dotfiles.json`, strictly validating schema & theme cap.
pub fn import_dotfiles_json(
    app_data_dir: &Path,
    raw_json: &str,
    current: &DockSettings,
) -> Result<(DockSettings, usize), String> {
    let bundle: VeliqDotfilesBundle =
        serde_json::from_str(raw_json).map_err(|e| format!("Invalid dotfiles JSON: {e}"))?;
    if bundle.schema != "veliq-dotfiles/v1" {
        return Err(format!("Unsupported dotfiles schema: {}", bundle.schema));
    }

    let mut installed_themes = 0usize;
    for ct in bundle.custom_themes.iter().take(32) {
        if let Ok(serialized) = serde_json::to_string(ct) {
            if import_community_theme_json(app_data_dir, &serialized).is_ok() {
                installed_themes += 1;
            }
        }
    }

    let mut next = current.clone();
    next.veliq_os_mode = bundle.veliq_os_mode || bundle.minimal_bar_mode;
    next.minimal_bar_mode = bundle.minimal_bar_mode;
    next.hide_bottom_dock = bundle.hide_bottom_dock;
    if next.hide_bottom_dock {
        // Never leave the user with zero visible shell chrome
        next.show_top_bar = true;
    }
    next.auto_tiling = bundle.auto_tiling;
    next.tiling_gap_px = bundle.tiling_gap_px.clamp(0, 32);
    next.active_window_border = bundle.active_window_border;
    next.sharp_window_corners = bundle.sharp_window_corners;
    next.show_desktop_hud = bundle.show_desktop_hud;
    next.sync_wallpaper_theme = bundle.sync_wallpaper_theme;
    next.sync_windows_accent = bundle.sync_windows_accent;
    next.sync_terminal_theme = bundle.sync_terminal_theme;
    next.sync_editor_theme = bundle.sync_editor_theme;
    next.sync_browser_theme = bundle.sync_browser_theme;
    next.sync_starship_prompt = bundle.sync_starship_prompt;
    if let Some(tid) = bundle.active_theme_id {
        next.active_community_theme = Some(tid);
    }
    Ok((next.sanitized(), installed_themes))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebAppEntry {
    pub id: String,
    pub name: String,
    pub url: String,
    pub category: String,
    #[serde(default)]
    pub built_in: bool,
}

fn web_apps_path(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("web_apps.json")
}

fn default_web_apps() -> Vec<WebAppEntry> {
    vec![
        WebAppEntry {
            id: "chatgpt".into(),
            name: "ChatGPT".into(),
            url: "https://chatgpt.com".into(),
            category: "AI".into(),
            built_in: true,
        },
        WebAppEntry {
            id: "claude".into(),
            name: "Claude".into(),
            url: "https://claude.ai".into(),
            category: "AI".into(),
            built_in: true,
        },
        WebAppEntry {
            id: "github".into(),
            name: "GitHub".into(),
            url: "https://github.com".into(),
            category: "Dev".into(),
            built_in: true,
        },
        WebAppEntry {
            id: "youtube".into(),
            name: "YouTube".into(),
            url: "https://youtube.com".into(),
            category: "Media".into(),
            built_in: true,
        },
        WebAppEntry {
            id: "whatsapp".into(),
            name: "WhatsApp".into(),
            url: "https://web.whatsapp.com".into(),
            category: "Chat".into(),
            built_in: true,
        },
        WebAppEntry {
            id: "x".into(),
            name: "X".into(),
            url: "https://x.com".into(),
            category: "Social".into(),
            built_in: true,
        },
        WebAppEntry {
            id: "spotify".into(),
            name: "Spotify".into(),
            url: "https://open.spotify.com".into(),
            category: "Media".into(),
            built_in: true,
        },
        WebAppEntry {
            id: "gmail".into(),
            name: "Gmail".into(),
            url: "https://mail.google.com".into(),
            category: "Mail".into(),
            built_in: true,
        },
    ]
}

fn validate_webapp_url(raw: &str) -> Result<String, String> {
    let url = raw.trim();
    if url.is_empty() || url.len() > 512 || url.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return Err("URL must not be empty or contain spaces/control characters.".into());
    }
    let rest = if let Some(r) = url.strip_prefix("https://") {
        r
    } else if let Some(r) = url.strip_prefix("http://") {
        let authority = r.split('/').next().unwrap_or("");
        let host = authority.split(':').next().unwrap_or("");
        if host != "localhost" && host != "127.0.0.1" {
            return Err("Only https:// or local http://localhost / http://127.0.0.1 URLs are allowed.".into());
        }
        r
    } else {
        return Err("URL must start with https:// (or http://localhost).".into());
    };
    let authority = rest.split('/').next().unwrap_or("");
    if authority.is_empty() || authority.contains('@') {
        return Err("Invalid host in URL.".into());
    }
    Ok(url.to_string())
}

fn fnv1a_short(input: &str) -> u32 {
    let mut h: u32 = 2166136261;
    for b in input.as_bytes() {
        h ^= *b as u32;
        h = h.wrapping_mul(16777619);
    }
    h
}

pub fn list_web_apps(app_data_dir: &Path) -> Vec<WebAppEntry> {
    let mut list = default_web_apps();
    if let Ok(raw) = std::fs::read_to_string(web_apps_path(app_data_dir)) {
        if let Ok(custom) = serde_json::from_str::<Vec<WebAppEntry>>(&raw) {
            for item in custom {
                if !list.iter().any(|x| x.id == item.id) {
                    list.push(item);
                }
            }
        }
    }
    list
}

pub fn save_web_app(
    app_data_dir: &Path,
    name: &str,
    url: &str,
    category: &str,
) -> Result<Vec<WebAppEntry>, String> {
    let clean_name: String = name.trim().chars().take(48).collect();
    if clean_name.is_empty() {
        return Err("Web app name cannot be empty.".into());
    }
    let clean_url = validate_webapp_url(url)?;
    let slug: String = clean_name
        .to_ascii_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(20)
        .collect();
    let hash = fnv1a_short(&format!("{clean_name}|{clean_url}"));
    let id = format!(
        "custom-{}-{:08x}",
        if slug.is_empty() { "app" } else { &slug },
        hash
    );
    let clean_cat: String = if category.trim().is_empty() {
        "Web".into()
    } else {
        category.trim().chars().take(24).collect()
    };

    let p = web_apps_path(app_data_dir);
    let mut custom: Vec<WebAppEntry> = std::fs::read_to_string(&p)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    custom.retain(|x| x.id != id);
    custom.push(WebAppEntry {
        id,
        name: clean_name,
        url: clean_url,
        category: clean_cat,
        built_in: false,
    });
    let _ = std::fs::create_dir_all(app_data_dir);
    let serialized = serde_json::to_string_pretty(&custom).map_err(|e| e.to_string())?;
    let tmp = p.with_extension("json.tmp");
    std::fs::write(&tmp, serialized).map_err(|e| e.to_string())?;
    if let Err(e) = std::fs::rename(&tmp, &p) {
        let _ = std::fs::remove_file(&tmp);
        return Err(e.to_string());
    }
    Ok(list_web_apps(app_data_dir))
}

pub fn delete_web_app(app_data_dir: &Path, id: &str) -> Result<Vec<WebAppEntry>, String> {
    let p = web_apps_path(app_data_dir);
    let mut custom: Vec<WebAppEntry> = std::fs::read_to_string(&p)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    custom.retain(|x| x.id != id);
    let serialized = serde_json::to_string_pretty(&custom).map_err(|e| e.to_string())?;
    let tmp = p.with_extension("json.tmp");
    if std::fs::write(&tmp, serialized).is_ok() {
        if std::fs::rename(&tmp, &p).is_err() {
            let _ = std::fs::remove_file(&tmp);
        }
    }
    Ok(list_web_apps(app_data_dir))
}

fn find_chromium_app_exe() -> Option<PathBuf> {
    let local = std::env::var("LOCALAPPDATA").unwrap_or_default();
    let pf = std::env::var("PROGRAMFILES").unwrap_or_else(|_| r"C:\Program Files".into());
    let pf86 =
        std::env::var("PROGRAMFILES(X86)").unwrap_or_else(|_| r"C:\Program Files (x86)".into());
    let candidates = [
        PathBuf::from(&pf).join(r"Google\Chrome\Application\chrome.exe"),
        PathBuf::from(&pf86).join(r"Google\Chrome\Application\chrome.exe"),
        PathBuf::from(&local).join(r"Google\Chrome\Application\chrome.exe"),
        PathBuf::from(&pf).join(r"BraveSoftware\Brave-Browser\Application\brave.exe"),
        PathBuf::from(&local).join(r"BraveSoftware\Brave-Browser\Application\brave.exe"),
        PathBuf::from(&pf86).join(r"Microsoft\Edge\Application\msedge.exe"),
        PathBuf::from(&pf).join(r"Microsoft\Edge\Application\msedge.exe"),
    ];
    candidates.into_iter().find(|p| p.is_file())
}

/// Launches a validated URL as a chromeless borderless Omarchy Web App (`--app=URL`).
pub fn launch_web_app(url: &str) -> Result<(), String> {
    let clean = validate_webapp_url(url)?;
    let Some(browser) = find_chromium_app_exe() else {
        return Err("No Chromium browser (Chrome, Brave, or Edge) found for --app mode.".into());
    };
    std::process::Command::new(browser)
        .arg(format!("--app={clean}"))
        .spawn()
        .map_err(|e| format!("Failed to launch web app: {e}"))?;
    Ok(())
}
