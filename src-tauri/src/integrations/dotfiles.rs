//! System-wide Theme Cascade (Chromium Browser + Starship Prompt),
//! Opinionated Arch-Style Dev Stack Installer (winget), and Shareable Dotfiles (`veliq-dotfiles.json`).

use crate::integrations::community_themes::{
    import_community_theme_json, list_community_themes, CommunityThemeManifest,
};
use crate::settings::DockSettings;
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

fn find_chromium_preferences() -> Vec<(&'static str, PathBuf)> {
    let Ok(local) = std::env::var("LOCALAPPDATA") else {
        return Vec::new();
    };
    let root = PathBuf::from(local);
    let candidates = [
        (
            "Chrome",
            root.join("Google\\Chrome\\User Data\\Default\\Preferences"),
        ),
        (
            "Brave",
            root.join("BraveSoftware\\Brave-Browser\\User Data\\Default\\Preferences"),
        ),
        (
            "Edge",
            root.join("Microsoft\\Edge\\User Data\\Default\\Preferences"),
        ),
    ];
    candidates.into_iter().filter(|(_, p)| p.is_file()).collect()
}

/// Converts `(r, g, b)` to Chromium's signed 32-bit ARGB color integer (`0xFFRRGGBB` as `i32`).
fn rgb_to_chromium_argb(rgb: (u8, u8, u8)) -> i32 {
    let u: u32 = 0xFF00_0000 | ((rgb.0 as u32) << 16) | ((rgb.1 as u32) << 8) | (rgb.2 as u32);
    u as i32
}

/// Syncs Chromium-family browser color theme (`Chrome`, `Brave`, `Edge`) cleanly with `.veliq.bak` backup.
pub fn sync_chromium_browser_themes(accent_rgb: (u8, u8, u8)) -> (Vec<String>, Vec<String>) {
    let mut synced = Vec::new();
    let mut errors = Vec::new();
    let argb = rgb_to_chromium_argb(accent_rgb);

    for (label, pref_path) in find_chromium_preferences() {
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
        let bak = pref_path.with_extension("veliq.bak");
        if !bak.exists() {
            let _ = std::fs::write(&bak, &raw);
        }
        if let Some(root) = doc.as_object_mut() {
            let browser = root.entry("browser").or_insert_with(|| json!({}));
            if let Some(b_obj) = browser.as_object_mut() {
                let theme = b_obj.entry("theme").or_insert_with(|| json!({}));
                if let Some(t_obj) = theme.as_object_mut() {
                    t_obj.insert("color_scheme2".into(), json!(2)); // Dark
                    t_obj.insert("color_variant2".into(), json!(1)); // TonalSpot
                    t_obj.insert("user_color2".into(), json!(argb));
                }
            }
        }
        let tmp = pref_path.with_extension("veliq.tmp");
        match serde_json::to_string(&doc)
            .map_err(|e| e.to_string())
            .and_then(|s| std::fs::write(&tmp, s).map_err(|e| e.to_string()))
            .and_then(|_| std::fs::rename(&tmp, &pref_path).map_err(|e| e.to_string()))
        {
            Ok(()) => synced.push(format!("{label} Theme")),
            Err(e) => errors.push(format!("{label}: {e}")),
        }
    }
    (synced, errors)
}

pub fn restore_chromium_browser_themes() -> Vec<String> {
    let mut restored = Vec::new();
    for (label, pref_path) in find_chromium_preferences() {
        let bak = pref_path.with_extension("veliq.bak");
        if bak.is_file() && std::fs::copy(&bak, &pref_path).is_ok() {
            let _ = std::fs::remove_file(&bak);
            restored.push(format!("{label} Theme"));
        }
    }
    restored
}

fn starship_config_path() -> Option<PathBuf> {
    let home = std::env::var("USERPROFILE").ok()?;
    Some(PathBuf::from(home).join(".config").join("starship.toml"))
}

/// Generates a crisp Arch/Omarchy-grade `~/.config/starship.toml` colored to the active theme.
pub fn sync_starship_prompt_theme(
    scheme_name: &str,
    accent_hex: &str,
    secondary_hex: &str,
    fg_hex: &str,
) -> Result<String, String> {
    let Some(path) = starship_config_path() else {
        return Err("USERPROFILE not set.".into());
    };
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("Create .config failed: {e}"))?;
    }
    let bak = path.with_extension("toml.veliq.bak");
    if path.is_file() && !bak.exists() {
        let _ = std::fs::copy(&path, &bak);
    }

    let safe_name: String = scheme_name
        .chars()
        .filter(|c| !c.is_control())
        .take(48)
        .collect();
    let content = format!(
        r#"# Generated by VELIQ Theme Cascade ({safe_name})
"$schema" = 'https://starship.rs/config-schema.json'

add_newline = false
format = """$directory$git_branch$git_status$character"""

[directory]
style = "bold {accent_hex}"
truncation_length = 3
truncate_to_repo = true

[git_branch]
symbol = " "
style = "bold {secondary_hex}"
format = "[$symbol$branch]($style) "

[git_status]
style = "{fg_hex}"
format = "([$all_status$ahead_behind]($style) )"

[character]
success_symbol = "[❯](bold {accent_hex})"
error_symbol = "[❯](bold #F38BA8)"
"#
    );

    let tmp = path.with_extension("toml.veliq.tmp");
    std::fs::write(&tmp, content).map_err(|e| format!("Write starship.toml failed: {e}"))?;
    std::fs::rename(&tmp, &path).map_err(|e| format!("Commit starship.toml failed: {e}"))?;
    Ok("Starship Prompt".to_string())
}

pub fn restore_starship_prompt_theme() -> bool {
    let Some(path) = starship_config_path() else {
        return false;
    };
    let bak = path.with_extension("toml.veliq.bak");
    if bak.is_file() && std::fs::copy(&bak, &path).is_ok() {
        let _ = std::fs::remove_file(&bak);
        return true;
    }
    false
}

fn binary_on_path(bin: &str) -> bool {
    let Ok(path_var) = std::env::var("PATH") else {
        return false;
    };
    let exe = if bin.ends_with(".exe") {
        bin.to_string()
    } else {
        format!("{bin}.exe")
    };
    for dir in std::env::split_paths(&path_var) {
        if dir.join(&exe).is_file() {
            return true;
        }
    }
    false
}

/// Curated Arch/Omarchy CLI & Terminal toolset installable via official `winget`.
pub fn list_dev_stack_tools() -> Vec<DevStackTool> {
    let specs: &[(&str, &str, &str, &str, &str, &str)] = &[
        (
            "starship",
            "Starship Prompt",
            "Starship.Starship",
            "starship",
            "Shell",
            "Minimal, blazing-fast cross-shell prompt (auto-synced to VELIQ themes).",
        ),
        (
            "btop",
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

/// Launches official `winget install` for an allowlisted dev stack tool (or `"all"`).
#[cfg(windows)]
pub fn install_dev_stack_tool(tool_id: &str) -> Result<String, String> {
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
        cmds.push(format!(
            "Write-Host 'Installing {} ({})...' -ForegroundColor Cyan; winget install --id {} --accept-package-agreements --accept-source-agreements",
            t.name, t.winget_id, t.winget_id
        ));
    }
    let script = format!(
        "{}; Write-Host '`nDone! Restart your terminal to use the new tools.' -ForegroundColor Green; Read-Host 'Press Enter to close'",
        cmds.join("; ")
    );

    std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &script])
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

/// Imports a shared `veliq-dotfiles.json`, installing any bundled custom themes and returning updated `DockSettings`.
pub fn import_dotfiles_json(
    app_data_dir: &Path,
    raw_json: &str,
    current: &DockSettings,
) -> Result<(DockSettings, usize), String> {
    let bundle: VeliqDotfilesBundle =
        serde_json::from_str(raw_json).map_err(|e| format!("Invalid dotfiles JSON: {e}"))?;

    let mut installed_themes = 0usize;
    for ct in &bundle.custom_themes {
        if let Ok(serialized) = serde_json::to_string(ct) {
            if import_community_theme_json(app_data_dir, &serialized).is_ok() {
                installed_themes += 1;
            }
        }
    }

    let mut next = current.clone();
    next.veliq_os_mode = bundle.veliq_os_mode;
    next.minimal_bar_mode = bundle.minimal_bar_mode;
    next.hide_bottom_dock = bundle.hide_bottom_dock;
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
    let clean_url = url.trim().to_string();
    if clean_name.is_empty() {
        return Err("Web app name cannot be empty.".into());
    }
    if !(clean_url.starts_with("https://") || clean_url.starts_with("http://localhost"))
        || clean_url.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return Err("URL must start with https:// (or http://localhost) without spaces.".into());
    }
    let id: String = clean_name
        .to_ascii_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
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
    std::fs::write(&p, serialized).map_err(|e| e.to_string())?;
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
    let _ = std::fs::write(&p, serialized);
    Ok(list_web_apps(app_data_dir))
}

fn find_chromium_app_exe() -> Option<PathBuf> {
    let local = std::env::var("LOCALAPPDATA").unwrap_or_default();
    let pf = std::env::var("PROGRAMFILES").unwrap_or_else(|_| r"C:\Program Files".into());
    let pf86 = std::env::var("PROGRAMFILES(X86)").unwrap_or_else(|_| r"C:\Program Files (x86)".into());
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

/// Launches a URL as a chromeless borderless Omarchy Web App (`--app=URL`) that tiles cleanly.
pub fn launch_web_app(url: &str) -> Result<(), String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://localhost"))
        || trimmed.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return Err("Invalid web app URL.".into());
    }
    let Some(browser) = find_chromium_app_exe() else {
        return Err("No Chromium browser (Chrome, Brave, or Edge) found for --app mode.".into());
    };
    std::process::Command::new(browser)
        .arg(format!("--app={trimmed}"))
        .spawn()
        .map_err(|e| format!("Failed to launch web app: {e}"))?;
    Ok(())
}
