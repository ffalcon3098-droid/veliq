pub mod layouts;

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use tracing::{info, warn};
use windows::core::PCWSTR;
use windows::Win32::System::Registry::{
    RegCloseKey, RegCreateKeyExW, RegDeleteValueW, RegOpenKeyExW, RegSetValueExW, HKEY,
    HKEY_CURRENT_USER, KEY_SET_VALUE, REG_OPTION_NON_VOLATILE, REG_SZ,
};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PinnedApp {
    pub app_key: String,
    pub app_name: String,
    pub exe_path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DockFolder {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub color: String,
    #[serde(default)]
    pub app_keys: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DockZoneLayout {
    #[serde(default)]
    pub left: Vec<String>,
    #[serde(default)]
    pub center: Vec<String>,
    #[serde(default)]
    pub right: Vec<String>,
}

impl Default for DockZoneLayout {
    fn default() -> Self {
        Self {
            left: vec!["start".to_string(), "apps".to_string()],
            center: Vec::new(),
            right: vec![
                "agents".to_string(),
                "widgets".to_string(),
                "layouts".to_string(),
                "clock".to_string(),
                "settings".to_string(),
            ],
        }
    }
}

fn default_app_grouping() -> String {
    "combined".to_string()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ElementSurfaceStyle {
    pub radius: u32,
    pub opacity: u32,
    pub shadow: u32,
}

impl ElementSurfaceStyle {
    pub fn sanitized(mut self) -> Self {
        self.radius = self.radius.clamp(0, 28);
        self.opacity = self.opacity.clamp(50, 100);
        self.shadow = self.shadow.clamp(0, 100);
        self
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ElementAppearanceConfig {
    #[serde(default = "default_bar_surface")]
    pub bar: ElementSurfaceStyle,
    #[serde(default = "default_menus_surface")]
    pub menus: ElementSurfaceStyle,
    #[serde(default = "default_widgets_surface")]
    pub widgets: ElementSurfaceStyle,
}

fn default_bar_surface() -> ElementSurfaceStyle {
    ElementSurfaceStyle {
        radius: 18,
        opacity: 92,
        shadow: 65,
    }
}

fn default_menus_surface() -> ElementSurfaceStyle {
    ElementSurfaceStyle {
        radius: 16,
        opacity: 96,
        shadow: 75,
    }
}

fn default_widgets_surface() -> ElementSurfaceStyle {
    ElementSurfaceStyle {
        radius: 12,
        opacity: 88,
        shadow: 50,
    }
}

impl Default for ElementAppearanceConfig {
    fn default() -> Self {
        Self {
            bar: default_bar_surface(),
            menus: default_menus_surface(),
            widgets: default_widgets_surface(),
        }
    }
}

impl ElementAppearanceConfig {
    pub fn sanitized(self) -> Self {
        Self {
            bar: self.bar.sanitized(),
            menus: self.menus.sanitized(),
            widgets: self.widgets.sanitized(),
        }
    }
}

fn sanitize_hex_color(raw: Option<String>) -> Option<String> {
    let trimmed = raw?.trim().to_string();
    let hex = trimmed.strip_prefix('#').unwrap_or(&trimmed);
    if hex.len() == 6 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(format!("#{}", hex.to_ascii_uppercase()))
    } else {
        None
    }
}

fn sanitize_dock_zones(mut layout: DockZoneLayout) -> DockZoneLayout {
    let mut seen = std::collections::HashSet::new();
    let mut clean_vec = |items: Vec<String>| -> Vec<String> {
        items
            .into_iter()
            .filter(|id| {
                matches!(
                    id.as_str(),
                    "start" | "apps" | "agents" | "widgets" | "layouts" | "clock" | "settings"
                ) && seen.insert(id.clone())
            })
            .collect()
    };
    layout.left = clean_vec(layout.left);
    layout.center = clean_vec(layout.center);
    layout.right = clean_vec(layout.right);
    if !seen.contains("apps") {
        if layout.center.is_empty() && layout.right.is_empty() && layout.left.is_empty() {
            return DockZoneLayout::default();
        }
        layout.left.push("apps".to_string());
    }
    layout
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IndustrialTargetDevice {
    pub id: String,
    pub label: String,
    pub host: String,
    #[serde(default)]
    pub port: Option<u16>,
    #[serde(default = "default_industrial_protocol")]
    pub protocol: String,
}

fn default_industrial_protocol() -> String {
    "ping".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MmoEventPreset {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub times: Vec<String>,
    #[serde(default = "default_mmo_notify_minutes")]
    pub notify_minutes_before: u32,
}

fn default_mmo_notify_minutes() -> u32 {
    5
}

fn default_active_kit() -> String {
    "builder".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DockSettings {
    pub icon_size: u32,
    pub max_width: u32,
    pub bottom_margin: i32,
    pub monitor_index: usize,
    pub transparent_mode: bool,
    pub hide_on_fullscreen: bool,
    #[serde(default)]
    pub auto_hide: bool,
    #[serde(default = "default_mode")]
    pub mode: String,
    #[serde(default = "default_position")]
    pub position: String,
    #[serde(default = "default_layout_style")]
    pub layout_style: String,
    #[serde(default = "default_true")]
    pub show_start_button: bool,
    #[serde(default = "default_true")]
    pub show_top_bar: bool,
    #[serde(default = "default_true")]
    pub show_on_all_monitors: bool,
    #[serde(default = "default_true")]
    pub reserve_workspace: bool,
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_studio_surface")]
    pub studio_surface: String,
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default = "default_true")]
    pub start_with_windows: bool,
    #[serde(default = "default_weather_city")]
    pub weather_city: String,
    #[serde(default)]
    pub github_username: String,
    #[serde(default = "default_edge_side")]
    pub edge_panel_side: String,
    #[serde(default = "default_true")]
    pub edge_panel_pinned: bool,
    #[serde(default)]
    pub tracked_git_repo: String,
    #[serde(default)]
    pub tracked_log_file: String,
    #[serde(default = "default_vibe_minutes")]
    pub vibe_preset_minutes: u32,
    #[serde(default)]
    pub vibe_minimize_distractions: bool,
    #[serde(default)]
    pub companion_enabled: bool,
    #[serde(default)]
    pub companion_allow_remote_approvals: bool,
    #[serde(default = "default_true")]
    pub companion_lan_access: bool,
    #[serde(default = "default_companion_port")]
    pub companion_port: u16,
    #[serde(default = "default_true")]
    pub companion_mdns_enabled: bool,
    #[serde(default)]
    pub companion_offload: bool,
    #[serde(default = "default_enabled_widgets")]
    pub enabled_widgets: Vec<String>,
    #[serde(default)]
    pub pinned_apps: Vec<PinnedApp>,
    #[serde(default)]
    pub app_folders: Vec<DockFolder>,
    #[serde(default)]
    pub dock_layout: DockZoneLayout,
    #[serde(default = "default_app_grouping")]
    pub app_grouping: String,
    #[serde(default)]
    pub accent_color: Option<String>,
    #[serde(default)]
    pub match_wallpaper_accent: bool,
    #[serde(default)]
    pub reduced_motion: bool,
    #[serde(default)]
    pub element_appearance: ElementAppearanceConfig,
    #[serde(default = "default_active_kit")]
    pub active_kit: String,
    #[serde(default)]
    pub industrial_targets: Vec<IndustrialTargetDevice>,
    #[serde(default)]
    pub client_pitch_mode: bool,
    #[serde(default)]
    pub mmo_event_schedule: Vec<MmoEventPreset>,
    #[serde(default = "default_true")]
    pub game_auto_sleep: bool,
    #[serde(default)]
    pub auto_game_kit_switch: bool,
    #[serde(default)]
    pub watched_game_exes: Vec<String>,
    #[serde(default)]
    pub clips_folder: String,
    #[serde(default)]
    pub sync_windows_accent: bool,
    #[serde(default = "default_true")]
    pub sync_wallpaper_theme: bool,
    #[serde(default)]
    pub sync_terminal_theme: bool,
    #[serde(default)]
    pub sync_editor_theme: bool,
    #[serde(default)]
    pub sync_windhawk_bridge: bool,
    #[serde(default)]
    pub auto_sync_global_theme: bool,
    #[serde(default)]
    pub active_community_theme: Option<String>,
    #[serde(default = "default_true")]
    pub global_tiling_hotkeys: bool,
    #[serde(default)]
    pub show_desktop_hud: bool,
    #[serde(default)]
    pub veliq_os_mode: bool,
    #[serde(default)]
    pub intercept_win_key: bool,
    #[serde(default)]
    pub intercept_win_e: bool,
    #[serde(default)]
    pub auto_tiling: bool,
    #[serde(default = "default_tiling_gap")]
    pub tiling_gap_px: u32,
    #[serde(default = "default_true")]
    pub active_window_border: bool,
    #[serde(default)]
    pub sharp_window_corners: bool,
    #[serde(default)]
    pub minimal_bar_mode: bool,
    #[serde(default)]
    pub hide_bottom_dock: bool,
    #[serde(default)]
    pub sync_browser_theme: bool,
    #[serde(default)]
    pub sync_starship_prompt: bool,
}

fn default_tiling_gap() -> u32 {
    10
}

fn default_companion_port() -> u16 {
    47832
}

fn default_edge_side() -> String {
    "right".to_string()
}

fn default_vibe_minutes() -> u32 {
    50
}

fn default_weather_city() -> String {
    "Istanbul".to_string()
}

fn default_enabled_widgets() -> Vec<String> {
    vec![
        "agents".to_string(),
        "media".to_string(),
        "system".to_string(),
        "controls".to_string(),
        "notes".to_string(),
        "weather".to_string(),
        "vibe".to_string(),
    ]
}

fn default_theme() -> String {
    "dark-glass".to_string()
}

fn default_studio_surface() -> String {
    "parchment".to_string()
}

fn default_language() -> String {
    "en".to_string()
}

fn default_mode() -> String {
    "replacement".to_string()
}

fn default_position() -> String {
    "bottom".to_string()
}

fn default_layout_style() -> String {
    "pill".to_string()
}

fn default_true() -> bool {
    true
}

impl Default for DockSettings {
    fn default() -> Self {
        Self {
            icon_size: 44,
            max_width: 1450,
            bottom_margin: 10,
            monitor_index: 0,
            transparent_mode: true,
            hide_on_fullscreen: true,
            auto_hide: false,
            mode: default_mode(),
            position: default_position(),
            layout_style: default_layout_style(),
            show_start_button: true,
            show_top_bar: true,
            show_on_all_monitors: true,
            reserve_workspace: true,
            theme: default_theme(),
            studio_surface: default_studio_surface(),
            language: default_language(),
            start_with_windows: true,
            weather_city: default_weather_city(),
            github_username: String::new(),
            edge_panel_side: default_edge_side(),
            edge_panel_pinned: true,
            tracked_git_repo: String::new(),
            tracked_log_file: String::new(),
            vibe_preset_minutes: default_vibe_minutes(),
            vibe_minimize_distractions: false,
            companion_enabled: false,
            companion_allow_remote_approvals: false,
            companion_lan_access: false,
            companion_port: default_companion_port(),
            companion_mdns_enabled: true,
            companion_offload: false,
            enabled_widgets: default_enabled_widgets(),
            pinned_apps: Vec::new(),
            app_folders: Vec::new(),
            dock_layout: DockZoneLayout::default(),
            app_grouping: default_app_grouping(),
            accent_color: Some("#7AA2F7".to_string()),
            match_wallpaper_accent: false,
            reduced_motion: false,
            element_appearance: ElementAppearanceConfig::default(),
            active_kit: default_active_kit(),
            industrial_targets: Vec::new(),
            client_pitch_mode: false,
            mmo_event_schedule: Vec::new(),
            game_auto_sleep: true,
            auto_game_kit_switch: false,
            watched_game_exes: Vec::new(),
            clips_folder: String::new(),
            sync_windows_accent: true,
            sync_wallpaper_theme: true,
            sync_terminal_theme: false,
            sync_editor_theme: false,
            sync_windhawk_bridge: false,
            auto_sync_global_theme: true,
            active_community_theme: Some("tokyo-night".to_string()),
            global_tiling_hotkeys: true,
            show_desktop_hud: true,
            veliq_os_mode: true,
            intercept_win_key: false,
            intercept_win_e: false,
            auto_tiling: false,
            tiling_gap_px: default_tiling_gap(),
            active_window_border: true,
            sharp_window_corners: false,
            minimal_bar_mode: false,
            hide_bottom_dock: false,
            sync_browser_theme: false,
            sync_starship_prompt: false,
        }
    }
}

impl DockSettings {
    pub fn sanitized(mut self) -> Self {
        self.icon_size = self.icon_size.clamp(32, 64);
        self.max_width = self.max_width.clamp(360, 1800);
        self.bottom_margin = self.bottom_margin.clamp(0, 80);
        self.tiling_gap_px = self.tiling_gap_px.clamp(0, 32);
        if !matches!(
            self.theme.as_str(),
            "pixel-arcade"
                | "dot-matrix"
                | "nixie-tube"
                | "pastel-cloud"
                | "paper-craft"
                | "liquid-prism"
                | "mecha-hud"
                | "pastel-chalk"
                | "pixel-bit"
                | "split-islands"
                | "monolith-hud"
                | "kinetic-shelf"
                | "editorial-mono"
                | "aurora-glass"
                | "dark-glass"
                | "midnight-glass"
                | "ios-glass"
                | "light-glass"
                | "emerald-tint"
                | "solid-dark"
        ) {
            self.theme = default_theme();
        }
        if !matches!(
            self.studio_surface.as_str(),
            "parchment" | "nocturne" | "aurora" | "timeline"
        ) {
            self.studio_surface = default_studio_surface();
        }
        if !matches!(
            self.language.as_str(),
            "en" | "tr" | "es" | "de"
        ) {
            self.language = default_language();
        }
        if !matches!(self.mode.as_str(), "standard" | "replacement") {
            self.mode = default_mode();
        }
        if !matches!(self.position.as_str(), "bottom" | "top" | "left" | "right") {
            self.position = default_position();
        }
        if !matches!(self.layout_style.as_str(), "pill" | "full-width") {
            self.layout_style = default_layout_style();
        }
        if !matches!(self.edge_panel_side.as_str(), "right" | "left") {
            self.edge_panel_side = default_edge_side();
        }
        self.vibe_preset_minutes = match self.vibe_preset_minutes {
            25 | 50 | 90 => self.vibe_preset_minutes,
            _ => default_vibe_minutes(),
        };
        if self.companion_port < 1024 {
            self.companion_port = default_companion_port();
        }
        let mut seen_folder_ids = std::collections::HashSet::new();
        let mut assigned_apps = std::collections::HashSet::new();
        self.app_folders = self
            .app_folders
            .into_iter()
            .filter_map(|mut folder| {
                folder.id = folder.id.trim().to_string();
                folder.name = folder.name.trim().chars().take(28).collect();
                if folder.name.is_empty() {
                    folder.name = "Grup".to_string();
                }
                if folder.id.is_empty() || !seen_folder_ids.insert(folder.id.clone()) {
                    return None;
                }
                let mut keys = Vec::new();
                for raw_key in folder.app_keys {
                    let norm = raw_key.trim().to_lowercase();
                    if !norm.is_empty() && assigned_apps.insert(norm.clone()) {
                        keys.push(norm);
                    }
                }
                if keys.is_empty() {
                    return None;
                }
                folder.app_keys = keys;
                Some(folder)
            })
            .take(16)
            .collect();
        if !matches!(self.app_grouping.as_str(), "combined" | "split") {
            self.app_grouping = default_app_grouping();
        }
        self.dock_layout = sanitize_dock_zones(self.dock_layout);
        self.accent_color = sanitize_hex_color(self.accent_color);
        self.element_appearance = self.element_appearance.sanitized();
        if !matches!(
            self.active_kit.as_str(),
            "builder" | "industrial" | "gaming" | "hybrid"
        ) {
            self.active_kit = default_active_kit();
        }
        let mut seen_ind_ids = std::collections::HashSet::new();
        self.industrial_targets = self
            .industrial_targets
            .into_iter()
            .filter_map(|mut d| {
                d.id = d.id.trim().chars().take(40).collect();
                d.label = d.label.trim().chars().take(36).collect();
                d.host = d.host.trim().chars().take(64).collect();
                if d.id.is_empty() || d.host.is_empty() || !seen_ind_ids.insert(d.id.clone()) {
                    return None;
                }
                if d.label.is_empty() {
                    d.label = d.host.clone();
                }
                if !matches!(
                    d.protocol.as_str(),
                    "ping" | "modbus" | "s7" | "opcua" | "eip" | "mqtt" | "tcp"
                ) {
                    d.protocol = default_industrial_protocol();
                }
                d.port = d.port.filter(|&p| p > 0);
                Some(d)
            })
            .take(24)
            .collect();
        let mut seen_mmo_ids = std::collections::HashSet::new();
        self.mmo_event_schedule = self
            .mmo_event_schedule
            .into_iter()
            .filter_map(|mut ev| {
                ev.id = ev.id.trim().chars().take(40).collect();
                ev.name = ev.name.trim().chars().take(28).collect();
                if ev.id.is_empty() || ev.name.is_empty() || !seen_mmo_ids.insert(ev.id.clone()) {
                    return None;
                }
                ev.times = ev
                    .times
                    .into_iter()
                    .map(|t| t.trim().to_string())
                    .filter(|t| {
                        let bytes = t.as_bytes();
                        bytes.len() == 5
                            && bytes[2] == b':'
                            && t[0..2].parse::<u8>().map(|h| h < 24).unwrap_or(false)
                            && t[3..5].parse::<u8>().map(|m| m < 60).unwrap_or(false)
                    })
                    .take(12)
                    .collect();
                ev.notify_minutes_before = ev.notify_minutes_before.min(60);
                Some(ev)
            })
            .take(24)
            .collect();
        let mut seen_game_exes = std::collections::HashSet::new();
        self.watched_game_exes = self
            .watched_game_exes
            .into_iter()
            .filter_map(|raw| {
                let name = raw
                    .trim()
                    .rsplit(['\\', '/'])
                    .next()
                    .unwrap_or("")
                    .trim()
                    .to_ascii_lowercase();
                if name.is_empty() || name.len() > 80 || !seen_game_exes.insert(name.clone()) {
                    return None;
                }
                Some(name)
            })
            .take(24)
            .collect();
        let trimmed_clips = self.clips_folder.trim();
        if trimmed_clips.starts_with(r"\\") || trimmed_clips.starts_with("//") {
            self.clips_folder.clear();
        } else {
            self.clips_folder = trimmed_clips.chars().take(260).collect();
        }
        self
    }
}

pub fn settings_file_path(app_data_dir: &PathBuf) -> PathBuf {
    app_data_dir.join("dock_settings.json")
}

pub fn default_pinned_apps() -> Vec<PinnedApp> {
    let candidates = [
        ("File Explorer", r"C:\Windows\explorer.exe"),
        ("Microsoft Edge", r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"),
        ("Notepad", r"C:\Windows\System32\notepad.exe"),
        ("PowerShell", r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe"),
    ];

    candidates
        .iter()
        .filter(|(_, path)| Path::new(path).exists())
        .map(|(name, path)| PinnedApp {
            app_key: crate::windows::enumeration::canonical_app_key(path),
            app_name: (*name).to_string(),
            exe_path: (*path).to_string(),
        })
        .collect()
}

pub fn load_settings(app_data_dir: &PathBuf) -> DockSettings {
    let path = settings_file_path(app_data_dir);
    let mut migrated_from_legacy = false;
    if !path.exists() {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            let legacy_dir = PathBuf::from(appdata).join("com.lumabar.windows-dock-poc");
            let legacy_settings = legacy_dir.join("dock_settings.json");
            if legacy_settings.exists() {
                let _ = fs::create_dir_all(app_data_dir);
                if fs::copy(&legacy_settings, &path).is_ok() {
                    migrated_from_legacy = true;
                    let legacy_notes = legacy_dir.join("notes.json");
                    let target_notes = app_data_dir.join("notes.json");
                    if legacy_notes.exists() && !target_notes.exists() {
                        let _ = fs::copy(&legacy_notes, &target_notes);
                    }
                    info!(from = %legacy_settings.display(), to = %path.display(), "Migrated settings to veliq.");
                }
            }
        }
    }
    if !path.exists() {
        return DockSettings {
            pinned_apps: default_pinned_apps(),
            ..DockSettings::default()
        };
    }
    match fs::read_to_string(&path) {
        Ok(contents) => match serde_json::from_str::<DockSettings>(&contents) {
            Ok(mut settings) => {
                if migrated_from_legacy && !settings.enabled_widgets.iter().any(|w| w == "agents") {
                    settings.enabled_widgets.insert(0, "agents".to_string());
                    let _ = save_settings(app_data_dir, &settings);
                }
                info!(path = %path.display(), "Loaded dock settings");
                settings.sanitized()
            }
            Err(err) => {
                warn!(error = %err, "Failed to parse dock settings, using defaults");
                DockSettings::default()
            }
        },
        Err(err) => {
            warn!(error = %err, "Failed to read dock settings, using defaults");
            DockSettings::default()
        }
    }
}

pub fn save_settings(app_data_dir: &PathBuf, settings: &DockSettings) -> Result<(), String> {
    fs::create_dir_all(app_data_dir)
        .map_err(|e| format!("Failed to create app data directory: {e}"))?;
    let path = settings_file_path(app_data_dir);
    let json = serde_json::to_string_pretty(settings)
        .map_err(|e| format!("Failed to serialize settings: {e}"))?;
    fs::write(&path, json).map_err(|e| format!("Failed to write settings file: {e}"))?;
    info!(path = %path.display(), "Saved dock settings");
    Ok(())
}

pub fn apply_windows_autostart(enabled: bool) -> Result<(), String> {
    sync_windows_autostart_with_options(enabled, true)
}

/// Synchronizes Windows startup registration (`HKCU\...\Run\veliq`) with `current_exe()`.
/// When `clear_disabled_approval` is true and `enabled` is true, any stale disabled override
/// under `Explorer\StartupApproved\Run` is removed so Windows launches veliq on sign-in.
pub fn sync_windows_autostart_with_options(
    enabled: bool,
    clear_disabled_approval: bool,
) -> Result<(), String> {
    let subkey: Vec<u16> = "Software\\Microsoft\\Windows\\CurrentVersion\\Run\0"
        .encode_utf16()
        .collect();
    let approved_subkey: Vec<u16> =
        "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run\0"
            .encode_utf16()
            .collect();
    let value_name: Vec<u16> = "veliq\0".encode_utf16().collect();
    let legacy_value_name: Vec<u16> = "WindowsDock\0".encode_utf16().collect();

    let wide_exe: Option<Vec<u16>> = if enabled {
        let exe = std::env::current_exe()
            .map_err(|e| format!("Cannot resolve current exe: {e}"))?;
        let quoted = format!("\"{}\"", exe.display());
        Some(quoted.encode_utf16().chain(std::iter::once(0)).collect())
    } else {
        None
    };

    // SAFETY: Creates/opens HKCU Run key with KEY_SET_VALUE and sets/deletes a REG_SZ entry for this user only.
    unsafe {
        let mut hkey = HKEY::default();
        let status = RegCreateKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(subkey.as_ptr()),
            0,
            None,
            REG_OPTION_NON_VOLATILE,
            KEY_SET_VALUE,
            None,
            &mut hkey,
            None,
        );
        if status.is_err() {
            return Err(format!("Failed to open/create Run registry key: {:?}", status));
        }

        // Remove legacy WindowsDock autostart value if present so only `veliq` exists.
        let _ = RegDeleteValueW(hkey, PCWSTR(legacy_value_name.as_ptr()));

        let result = if let Some(mut wide) = wide_exe {
            let bytes = std::slice::from_raw_parts(
                wide.as_mut_ptr() as *const u8,
                wide.len() * std::mem::size_of::<u16>(),
            );
            RegSetValueExW(hkey, PCWSTR(value_name.as_ptr()), 0, REG_SZ, Some(bytes))
        } else {
            RegDeleteValueW(hkey, PCWSTR(value_name.as_ptr()))
        };

        let _ = RegCloseKey(hkey);

        if enabled && result.is_err() {
            return Err(format!("Failed to set autostart registry value: {:?}", result));
        }

        if enabled && clear_disabled_approval {
            let mut approved_key = HKEY::default();
            if RegOpenKeyExW(
                HKEY_CURRENT_USER,
                PCWSTR(approved_subkey.as_ptr()),
                0,
                KEY_SET_VALUE,
                &mut approved_key,
            )
            .is_ok()
            {
                let _ = RegDeleteValueW(approved_key, PCWSTR(value_name.as_ptr()));
                let _ = RegDeleteValueW(approved_key, PCWSTR(legacy_value_name.as_ptr()));
                let _ = RegCloseKey(approved_key);
            }
        }
    }
    info!(enabled, clear_disabled_approval, "Updated Windows autostart registration");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_out_of_range_settings() {
        let s = DockSettings {
            icon_size: 10,
            max_width: 9999,
            bottom_margin: -50,
            theme: "invalid-theme".to_string(),
            language: "fr".to_string(),
            ..DockSettings::default()
        }
        .sanitized();

        assert_eq!(s.icon_size, 32);
        assert_eq!(s.max_width, 1800);
        assert_eq!(s.bottom_margin, 0);
        assert_eq!(s.theme, "dark-glass");
        assert_eq!(s.language, "en");

        for valid_lang in ["en", "tr", "es", "de"] {
            let kept = DockSettings {
                language: valid_lang.to_string(),
                ..DockSettings::default()
            }
            .sanitized();
            assert_eq!(kept.language, valid_lang);
        }

        for valid_theme in [
            "split-islands",
            "monolith-hud",
            "kinetic-shelf",
            "editorial-mono",
        ] {
            let kept = DockSettings {
                theme: valid_theme.to_string(),
                ..DockSettings::default()
            }
            .sanitized();
            assert_eq!(kept.theme, valid_theme);
        }

        let zl = DockSettings {
            app_grouping: "weird".to_string(),
            dock_layout: DockZoneLayout {
                left: vec!["agents".into(), "bogus".into(), "agents".into()],
                center: vec!["apps".into()],
                right: vec!["layouts".into(), "clock".into()],
            },
            ..DockSettings::default()
        }
        .sanitized();
        assert_eq!(zl.app_grouping, "combined");
        assert_eq!(zl.dock_layout.left, vec!["agents"]);
        assert_eq!(zl.dock_layout.center, vec!["apps"]);
        assert_eq!(zl.dock_layout.right, vec!["layouts", "clock"]);

        let alpora = DockSettings {
            studio_surface: "timeline".to_string(),
            accent_color: Some(" #3a7ca5 ".to_string()),
            reduced_motion: true,
            element_appearance: ElementAppearanceConfig {
                bar: ElementSurfaceStyle { radius: 99, opacity: 12, shadow: 400 },
                menus: ElementSurfaceStyle { radius: 8, opacity: 90, shadow: 40 },
                widgets: ElementSurfaceStyle { radius: 4, opacity: 120, shadow: 10 },
            },
            ..DockSettings::default()
        }
        .sanitized();
        assert_eq!(alpora.studio_surface, "timeline");
        assert_eq!(alpora.accent_color.as_deref(), Some("#3A7CA5"));
        assert!(alpora.reduced_motion);
        assert_eq!(alpora.element_appearance.bar.radius, 28);
        assert_eq!(alpora.element_appearance.bar.opacity, 50);
        assert_eq!(alpora.element_appearance.bar.shadow, 100);
        assert_eq!(alpora.element_appearance.widgets.opacity, 100);

        let bad_hex = DockSettings {
            accent_color: Some("not-a-color".to_string()),
            ..DockSettings::default()
        }
        .sanitized();
        assert_eq!(bad_hex.accent_color, None);
    }

    #[test]
    fn defaults_enable_replacement_and_windows_autostart() {
        let defaults = DockSettings::default();
        assert_eq!(defaults.mode, "replacement");
        assert!(defaults.start_with_windows);
        assert!(defaults.reserve_workspace);

        let partial: DockSettings = serde_json::from_str(
            r#"{
                "iconSize": 44,
                "maxWidth": 1450,
                "bottomMargin": 10,
                "monitorIndex": 0,
                "transparentMode": true,
                "hideOnFullscreen": true
            }"#,
        )
        .expect("partial DockSettings JSON should deserialize with defaults");
        assert_eq!(partial.mode, "replacement");
        assert!(partial.start_with_windows);
        assert!(partial.reserve_workspace);
        assert_eq!(partial.active_kit, "builder");
    }

    #[test]
    fn sanitizes_workspace_kit_and_kit_configs() {
        let bad = DockSettings {
            active_kit: "unknown-kit".to_string(),
            industrial_targets: vec![
                IndustrialTargetDevice {
                    id: "plc-1".into(),
                    label: " OP40 PLC ".into(),
                    host: " 192.168.1.10 ".into(),
                    port: Some(102),
                    protocol: "s7".into(),
                },
                IndustrialTargetDevice {
                    id: "plc-1".into(),
                    label: "Duplicate".into(),
                    host: "192.168.1.11".into(),
                    port: Some(502),
                    protocol: "modbus".into(),
                },
                IndustrialTargetDevice {
                    id: "bad-proto".into(),
                    label: "".into(),
                    host: "192.168.1.20".into(),
                    port: Some(0),
                    protocol: "invalid".into(),
                },
            ],
            mmo_event_schedule: vec![MmoEventPreset {
                id: "jr".into(),
                name: "JR".into(),
                times: vec!["07:40".into(), "25:99".into(), "22:40".into()],
                notify_minutes_before: 120,
            }],
            ..DockSettings::default()
        }
        .sanitized();

        assert_eq!(bad.active_kit, "builder");
        assert_eq!(bad.industrial_targets.len(), 2);
        assert_eq!(bad.industrial_targets[0].host, "192.168.1.10");
        assert_eq!(bad.industrial_targets[0].protocol, "s7");
        assert_eq!(bad.industrial_targets[1].label, "192.168.1.20");
        assert_eq!(bad.industrial_targets[1].protocol, "ping");
        assert_eq!(bad.industrial_targets[1].port, None);
        assert_eq!(bad.mmo_event_schedule.len(), 1);
        assert_eq!(bad.mmo_event_schedule[0].times, vec!["07:40", "22:40"]);
        assert_eq!(bad.mmo_event_schedule[0].notify_minutes_before, 60);

        for kit in ["builder", "industrial", "gaming", "hybrid"] {
            let kept = DockSettings {
                active_kit: kit.to_string(),
                ..DockSettings::default()
            }
            .sanitized();
            assert_eq!(kept.active_kit, kit);
        }
    }
}
