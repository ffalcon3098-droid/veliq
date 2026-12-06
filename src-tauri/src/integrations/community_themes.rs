use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommunityThemeTokens {
    pub bar_bg: String,
    pub surface_bg: String,
    pub surface_elevated: String,
    pub border: String,
    pub text: String,
    pub text_muted: String,
    pub accent: String,
    pub clock_color: String,
    #[serde(default = "default_radius_16")]
    pub bar_radius: u32,
    #[serde(default = "default_radius_16")]
    pub surface_radius: u32,
    #[serde(default = "default_topbar_radius")]
    pub topbar_radius: u32,
}

fn default_radius_16() -> u32 {
    16
}

fn default_topbar_radius() -> u32 {
    999
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommunityThemeManifest {
    pub id: String,
    pub name: String,
    #[serde(default = "default_author")]
    pub author: String,
    #[serde(default = "default_version")]
    pub version: String,
    #[serde(default = "default_badge")]
    pub badge: String,
    #[serde(default)]
    pub tagline: String,
    #[serde(default)]
    pub built_in: bool,
    pub swatches: [String; 3],
    pub dwm_rgb: [u8; 3],
    pub tokens: CommunityThemeTokens,
    pub bg_hex: String,
    pub bg_elevated_hex: String,
    pub border_hex: String,
    pub fg_hex: String,
    pub accent_hex: String,
    #[serde(default = "default_accent_fg")]
    pub accent_fg_hex: String,
}

fn default_author() -> String {
    "VELIQ Community".to_string()
}

fn default_version() -> String {
    "1.0.0".to_string()
}

fn default_badge() -> String {
    "COMMUNITY".to_string()
}

fn default_accent_fg() -> String {
    "#0B0C0E".to_string()
}

pub fn builtin_community_themes() -> Vec<CommunityThemeManifest> {
    vec![
        CommunityThemeManifest {
            id: "catppuccin-mocha".into(),
            name: "Catppuccin Mocha".into(),
            author: "VELIQ Community".into(),
            version: "1.0.0".into(),
            badge: "COMMUNITY".into(),
            tagline: "Warm espresso dark · mauve accent & soft slate contrast".into(),
            built_in: true,
            swatches: ["#1E1E2E".into(), "#CBA6F7".into(), "#89B4FA".into()],
            dwm_rgb: [176, 134, 232],
            tokens: CommunityThemeTokens {
                bar_bg: "linear-gradient(180deg, rgba(30, 30, 46, 0.96) 0%, rgba(24, 24, 37, 0.98) 100%)".into(),
                surface_bg: "linear-gradient(180deg, rgba(24, 24, 37, 0.98) 0%, rgba(17, 17, 27, 0.99) 100%)".into(),
                surface_elevated: "rgba(203, 166, 247, 0.06)".into(),
                border: "1px solid rgba(203, 166, 247, 0.22)".into(),
                text: "#CDD6F4".into(),
                text_muted: "rgba(205, 214, 244, 0.64)".into(),
                accent: "#CBA6F7".into(),
                clock_color: "#CBA6F7".into(),
                bar_radius: 16,
                surface_radius: 16,
                topbar_radius: 999,
            },
            bg_hex: "#181825".into(),
            bg_elevated_hex: "#1E1E2E".into(),
            border_hex: "#313244".into(),
            fg_hex: "#CDD6F4".into(),
            accent_hex: "#CBA6F7".into(),
            accent_fg_hex: "#11111B".into(),
        },
        CommunityThemeManifest {
            id: "tokyo-night".into(),
            name: "Tokyo Night".into(),
            author: "VELIQ Community".into(),
            version: "1.0.0".into(),
            badge: "OMARCHY".into(),
            tagline: "Deep midnight navy · electric cobalt & soft cyan precision".into(),
            built_in: true,
            swatches: ["#1A1B26".into(), "#7AA2F7".into(), "#7DCFFF".into()],
            dwm_rgb: [98, 138, 224],
            tokens: CommunityThemeTokens {
                bar_bg: "linear-gradient(180deg, rgba(26, 27, 38, 0.96) 0%, rgba(21, 22, 30, 0.99) 100%)".into(),
                surface_bg: "linear-gradient(180deg, rgba(22, 23, 33, 0.98) 0%, rgba(16, 17, 25, 0.99) 100%)".into(),
                surface_elevated: "rgba(122, 162, 247, 0.06)".into(),
                border: "1px solid rgba(122, 162, 247, 0.22)".into(),
                text: "#C0CAF5".into(),
                text_muted: "rgba(192, 202, 245, 0.62)".into(),
                accent: "#7AA2F7".into(),
                clock_color: "#7DCFFF".into(),
                bar_radius: 14,
                surface_radius: 14,
                topbar_radius: 999,
            },
            bg_hex: "#16161E".into(),
            bg_elevated_hex: "#1A1B26".into(),
            border_hex: "#292E42".into(),
            fg_hex: "#C0CAF5".into(),
            accent_hex: "#7AA2F7".into(),
            accent_fg_hex: "#15161E".into(),
        },
        CommunityThemeManifest {
            id: "gruvbox-matte".into(),
            name: "Gruvbox Matte".into(),
            author: "VELIQ Community".into(),
            version: "1.0.0".into(),
            badge: "RETRO DEV".into(),
            tagline: "Warm roasted charcoal · ochre gold & muted sage".into(),
            built_in: true,
            swatches: ["#282828".into(), "#D79921".into(), "#98971A".into()],
            dwm_rgb: [196, 136, 36],
            tokens: CommunityThemeTokens {
                bar_bg: "linear-gradient(180deg, rgba(40, 40, 40, 0.97) 0%, rgba(29, 32, 33, 0.99) 100%)".into(),
                surface_bg: "linear-gradient(180deg, rgba(35, 35, 34, 0.98) 0%, rgba(24, 25, 25, 0.99) 100%)".into(),
                surface_elevated: "rgba(215, 153, 33, 0.06)".into(),
                border: "1px solid rgba(235, 219, 178, 0.16)".into(),
                text: "#EBDBB2".into(),
                text_muted: "rgba(235, 219, 178, 0.62)".into(),
                accent: "#FABD2F".into(),
                clock_color: "#FABD2F".into(),
                bar_radius: 10,
                surface_radius: 12,
                topbar_radius: 12,
            },
            bg_hex: "#1D2021".into(),
            bg_elevated_hex: "#282828".into(),
            border_hex: "#3C3836".into(),
            fg_hex: "#EBDBB2".into(),
            accent_hex: "#FABD2F".into(),
            accent_fg_hex: "#1D2021".into(),
        },
        CommunityThemeManifest {
            id: "nord-polar".into(),
            name: "Nord Polar".into(),
            author: "VELIQ Community".into(),
            version: "1.0.0".into(),
            badge: "ARCTIC".into(),
            tagline: "Calm polar slate · frost cyan & snowstorm monochrome".into(),
            built_in: true,
            swatches: ["#2E3440".into(), "#88C0D0".into(), "#81A1C1".into()],
            dwm_rgb: [110, 162, 184],
            tokens: CommunityThemeTokens {
                bar_bg: "linear-gradient(180deg, rgba(46, 52, 64, 0.95) 0%, rgba(36, 41, 51, 0.98) 100%)".into(),
                surface_bg: "linear-gradient(180deg, rgba(42, 48, 60, 0.97) 0%, rgba(31, 36, 46, 0.99) 100%)".into(),
                surface_elevated: "rgba(136, 192, 208, 0.06)".into(),
                border: "1px solid rgba(136, 192, 208, 0.22)".into(),
                text: "#ECEFF4".into(),
                text_muted: "rgba(216, 222, 233, 0.66)".into(),
                accent: "#88C0D0".into(),
                clock_color: "#88C0D0".into(),
                bar_radius: 14,
                surface_radius: 14,
                topbar_radius: 999,
            },
            bg_hex: "#242933".into(),
            bg_elevated_hex: "#2E3440".into(),
            border_hex: "#3B4252".into(),
            fg_hex: "#ECEFF4".into(),
            accent_hex: "#88C0D0".into(),
            accent_fg_hex: "#242933".into(),
        },
    ]
}

pub fn themes_dir(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("themes")
}

fn sanitize_theme_id(raw: &str) -> String {
    let cleaned: String = raw
        .trim()
        .to_ascii_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '-' })
        .collect();
    cleaned.trim_matches('-').to_string()
}

pub fn list_community_themes(app_data_dir: &Path) -> Vec<CommunityThemeManifest> {
    let mut list = builtin_community_themes();
    let dir = themes_dir(app_data_dir);
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            if let Ok(raw) = std::fs::read_to_string(&path) {
                if let Ok(mut manifest) = serde_json::from_str::<CommunityThemeManifest>(&raw) {
                    manifest.id = sanitize_theme_id(&manifest.id);
                    if manifest.id.is_empty() {
                        continue;
                    }
                    manifest.built_in = false;
                    if let Some(existing) = list.iter_mut().find(|t| t.id == manifest.id) {
                        *existing = manifest;
                    } else {
                        list.push(manifest);
                    }
                }
            }
        }
    }
    list
}

pub fn find_community_theme(app_data_dir: &Path, id: &str) -> Option<CommunityThemeManifest> {
    let target = id.trim().to_ascii_lowercase();
    list_community_themes(app_data_dir)
        .into_iter()
        .find(|t| t.id == target)
}

pub fn import_community_theme_json(
    app_data_dir: &Path,
    raw_json: &str,
) -> Result<CommunityThemeManifest, String> {
    let mut manifest: CommunityThemeManifest = serde_json::from_str(raw_json)
        .map_err(|e| format!("Invalid .veliq-theme JSON: {e}"))?;
    manifest.id = sanitize_theme_id(&manifest.id);
    if manifest.id.is_empty() || manifest.name.trim().is_empty() {
        return Err("Theme manifest requires non-empty `id` and `name`.".to_string());
    }
    manifest.built_in = false;
    let dir = themes_dir(app_data_dir);
    std::fs::create_dir_all(&dir).map_err(|e| format!("Failed creating themes dir: {e}"))?;
    let target = dir.join(format!("{}.json", manifest.id));
    let formatted = serde_json::to_string_pretty(&manifest)
        .map_err(|e| format!("Serialize theme failed: {e}"))?;
    std::fs::write(&target, formatted).map_err(|e| format!("Write theme file failed: {e}"))?;
    Ok(manifest)
}

pub fn delete_community_theme(app_data_dir: &Path, id: &str) -> Result<(), String> {
    let clean = sanitize_theme_id(id);
    let target = themes_dir(app_data_dir).join(format!("{clean}.json"));
    if target.is_file() {
        std::fs::remove_file(&target).map_err(|e| format!("Delete theme failed: {e}"))?;
        Ok(())
    } else {
        Err("Only custom user-installed themes can be deleted.".to_string())
    }
}

pub fn terminal_scheme_from_community(m: &CommunityThemeManifest) -> Value {
    json!({
        "name": format!("VELIQ {}", m.name),
        "background": m.bg_hex,
        "foreground": m.fg_hex,
        "cursorColor": m.accent_hex,
        "selectionBackground": m.border_hex,
        "black": m.bg_hex,
        "red": "#F38BA8",
        "green": "#A6E3A1",
        "yellow": "#F9E2AF",
        "blue": "#89B4FA",
        "purple": m.accent_hex,
        "cyan": "#94E2D5",
        "white": m.fg_hex,
        "brightBlack": "#585B70",
        "brightRed": "#F38BA8",
        "brightGreen": "#A6E3A1",
        "brightYellow": "#F9E2AF",
        "brightBlue": "#89B4FA",
        "brightPurple": m.accent_hex,
        "brightCyan": "#94E2D5",
        "brightWhite": "#FFFFFF"
    })
}

pub fn detect_windhawk_installed() -> bool {
    crate::integrations::windhawk_engine::is_windhawk_installed()
}
