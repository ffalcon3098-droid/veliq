use image::{Rgb, RgbImage};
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

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalThemeSyncOptions {
    #[serde(default)]
    pub windows_accent: bool,
    #[serde(default)]
    pub wallpaper: bool,
    #[serde(default)]
    pub terminal: bool,
    #[serde(default)]
    pub editors: bool,
    #[serde(default)]
    pub windhawk_bridge: bool,
    #[serde(default)]
    pub browser: bool,
    #[serde(default)]
    pub starship: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalThemeStatus {
    pub windows_dwm_available: bool,
    pub wallpaper_available: bool,
    pub windhawk_detected: bool,
    pub detected_terminals: Vec<String>,
    pub detected_editors: Vec<String>,
    pub has_backup: bool,
    pub last_synced_preset: Option<String>,
    pub last_synced_targets: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct DwmBackup {
    dwm_accent_color: Option<u32>,
    dwm_colorization_color: Option<u32>,
    dwm_color_prevalence: Option<u32>,
    explorer_accent_menu: Option<u32>,
    explorer_start_menu: Option<u32>,
    explorer_accent_palette: Option<Vec<u8>>,
    apps_use_light_theme: Option<u32>,
    system_uses_light_theme: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct WallpaperBackup {
    original_path: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct SyncStateRecord {
    last_synced_preset: Option<String>,
    last_synced_targets: Vec<String>,
}

struct QuarzPalette {
    preset_id: &'static str,
    scheme_name: &'static str,
    dwm_rgb: (u8, u8, u8),
    bg: &'static str,
    bg_elevated: &'static str,
    border: &'static str,
    fg: &'static str,
    accent: &'static str,
    accent_fg: &'static str,
    terminal_scheme: Value,
}

struct ResolvedPalette {
    preset_id: String,
    scheme_name: String,
    dwm_rgb: (u8, u8, u8),
    bg: String,
    bg_elevated: String,
    border: String,
    fg: String,
    accent: String,
    secondary: String,
    accent_fg: String,
    terminal_scheme: Value,
    is_community: bool,
    wallpaper_style: Option<String>,
    wallpaper_image: Option<String>,
}

fn parse_hex_rgb(hex: &str) -> (u8, u8, u8) {
    let h = hex.trim().trim_start_matches('#');
    if h.is_ascii() && h.len() >= 6 {
        let r = u8::from_str_radix(&h[0..2], 16).unwrap_or(18);
        let g = u8::from_str_radix(&h[2..4], 16).unwrap_or(20);
        let b = u8::from_str_radix(&h[4..6], 16).unwrap_or(26);
        return (r, g, b);
    }
    (18, 20, 26)
}

fn resolve_palette(preset_id: &str, app_data_dir: &Path) -> ResolvedPalette {
    if let Some(m) =
        crate::integrations::community_themes::find_community_theme(app_data_dir, preset_id)
    {
        let terminal_scheme =
            crate::integrations::community_themes::terminal_scheme_from_community(&m);
        return ResolvedPalette {
            preset_id: m.id,
            scheme_name: format!("VELIQ {}", m.name),
            dwm_rgb: (m.dwm_rgb[0], m.dwm_rgb[1], m.dwm_rgb[2]),
            bg: m.bg_hex,
            bg_elevated: m.bg_elevated_hex,
            border: m.border_hex,
            fg: m.fg_hex,
            accent: m.accent_hex,
            secondary: m.swatches[2].clone(),
            accent_fg: m.accent_fg_hex,
            terminal_scheme,
            is_community: true,
            wallpaper_style: m.wallpaper_style,
            wallpaper_image: m.wallpaper_image,
        };
    }

    let p = palette_for_preset(preset_id);
    ResolvedPalette {
        preset_id: p.preset_id.to_string(),
        scheme_name: p.scheme_name.to_string(),
        dwm_rgb: p.dwm_rgb,
        bg: p.bg.to_string(),
        bg_elevated: p.bg_elevated.to_string(),
        border: p.border.to_string(),
        fg: p.fg.to_string(),
        accent: p.accent.to_string(),
        secondary: p.accent.to_string(),
        accent_fg: p.accent_fg.to_string(),
        terminal_scheme: p.terminal_scheme,
        is_community: false,
        wallpaper_style: None,
        wallpaper_image: None,
    }
}

const VELIQ_EDITOR_KEYS: &[&str] = &[
    "titleBar.activeBackground",
    "titleBar.inactiveBackground",
    "titleBar.activeForeground",
    "titleBar.border",
    "activityBar.background",
    "activityBar.activeBorder",
    "sideBar.background",
    "sideBar.border",
    "statusBar.background",
    "statusBar.foreground",
    "statusBar.border",
    "panel.border",
    "focusBorder",
    "tab.activeBorderTop",
    "editorCursor.foreground",
    "badge.background",
    "badge.foreground",
    "button.background",
    "button.foreground",
    "terminal.background",
    "terminal.foreground",
];

const ALACRITTY_BEGIN: &str = "# BEGIN VELIQ GLOBAL THEME";
const ALACRITTY_END: &str = "# END VELIQ GLOBAL THEME";

fn palette_for_preset(preset_id: &str) -> QuarzPalette {
    match preset_id.trim() {
        "dot-matrix" => QuarzPalette {
            preset_id: "dot-matrix",
            scheme_name: "VELIQ Nothing Matrix",
            dwm_rgb: (204, 34, 42),
            bg: "#0A0B0D",
            bg_elevated: "#111317",
            border: "#23262E",
            fg: "#F4F5F7",
            accent: "#E11D24",
            accent_fg: "#FFFFFF",
            terminal_scheme: json!({
                "name": "VELIQ Nothing Matrix",
                "background": "#0A0B0D",
                "foreground": "#F4F5F7",
                "cursorColor": "#E11D24",
                "selectionBackground": "#2A1517",
                "black": "#121418",
                "red": "#E11D24",
                "green": "#4ADE80",
                "yellow": "#F5B942",
                "blue": "#60A5FA",
                "purple": "#C084FC",
                "cyan": "#67E8F9",
                "white": "#D4D7DE",
                "brightBlack": "#525866",
                "brightRed": "#F43F5E",
                "brightGreen": "#86EFAC",
                "brightYellow": "#FCD34D",
                "brightBlue": "#93C5FD",
                "brightPurple": "#D8B4FE",
                "brightCyan": "#A5F3FC",
                "brightWhite": "#FFFFFF"
            }),
        },
        "pixel-arcade" | "pixel-bit" => QuarzPalette {
            preset_id: "pixel-arcade",
            scheme_name: "VELIQ Analogue 8-Bit",
            dwm_rgb: (52, 168, 108),
            bg: "#111318",
            bg_elevated: "#171A21",
            border: "#28303D",
            fg: "#E8EFEA",
            accent: "#9AE6B4",
            accent_fg: "#0B110E",
            terminal_scheme: json!({
                "name": "VELIQ Analogue 8-Bit",
                "background": "#111318",
                "foreground": "#E8EFEA",
                "cursorColor": "#9AE6B4",
                "selectionBackground": "#1D352B",
                "black": "#141A24",
                "red": "#F87171",
                "green": "#9AE6B4",
                "yellow": "#F3C97B",
                "blue": "#7DD3FC",
                "purple": "#C4B5FD",
                "cyan": "#5EEAD4",
                "white": "#D6E4DD",
                "brightBlack": "#4B5563",
                "brightRed": "#FCA5A5",
                "brightGreen": "#BBF7D0",
                "brightYellow": "#FDE68A",
                "brightBlue": "#BAE6FD",
                "brightPurple": "#DDD6FE",
                "brightCyan": "#99F6E4",
                "brightWhite": "#FFFFFF"
            }),
        },
        "nixie-tube" => QuarzPalette {
            preset_id: "nixie-tube",
            scheme_name: "VELIQ Amber Nixie",
            dwm_rgb: (208, 128, 48),
            bg: "#110E0C",
            bg_elevated: "#1A1511",
            border: "#32261C",
            fg: "#F6ECE0",
            accent: "#F0A452",
            accent_fg: "#160F08",
            terminal_scheme: json!({
                "name": "VELIQ Amber Nixie",
                "background": "#110E0C",
                "foreground": "#F6ECE0",
                "cursorColor": "#F0A452",
                "selectionBackground": "#332215",
                "black": "#1C1612",
                "red": "#E86F51",
                "green": "#8AB17D",
                "yellow": "#F0A452",
                "blue": "#7DA6C4",
                "purple": "#C38D9E",
                "cyan": "#7FB7BE",
                "white": "#E6D7C7",
                "brightBlack": "#635143",
                "brightRed": "#F48C72",
                "brightGreen": "#A6CA9A",
                "brightYellow": "#F7C07E",
                "brightBlue": "#9DC0DA",
                "brightPurple": "#D8A8B7",
                "brightCyan": "#9FD0D6",
                "brightWhite": "#FFF7EE"
            }),
        },
        "liquid-prism" => QuarzPalette {
            preset_id: "liquid-prism",
            scheme_name: "VELIQ Moonlight Silk",
            dwm_rgb: (118, 102, 198),
            bg: "#0D0F18",
            bg_elevated: "#141826",
            border: "#252B40",
            fg: "#ECEFF7",
            accent: "#C4B5FD",
            accent_fg: "#111022",
            terminal_scheme: json!({
                "name": "VELIQ Moonlight Silk",
                "background": "#0D0F18",
                "foreground": "#ECEFF7",
                "cursorColor": "#C4B5FD",
                "selectionBackground": "#252344",
                "black": "#141724",
                "red": "#F472B6",
                "green": "#6EE7B7",
                "yellow": "#FDE68A",
                "blue": "#93C5FD",
                "purple": "#C4B5FD",
                "cyan": "#67E8F9",
                "white": "#D8DEED",
                "brightBlack": "#4B5270",
                "brightRed": "#F9A8D4",
                "brightGreen": "#A7F3D0",
                "brightYellow": "#FEF3C7",
                "brightBlue": "#BFDBFE",
                "brightPurple": "#DDD6FE",
                "brightCyan": "#A5F3FC",
                "brightWhite": "#FFFFFF"
            }),
        },
        "mecha-hud" => QuarzPalette {
            preset_id: "mecha-hud",
            scheme_name: "VELIQ Stealth Graphite",
            dwm_rgb: (82, 98, 118),
            bg: "#0C0F13",
            bg_elevated: "#13181F",
            border: "#252E3A",
            fg: "#E2E8F0",
            accent: "#94A3B8",
            accent_fg: "#0B0E12",
            terminal_scheme: json!({
                "name": "VELIQ Stealth Graphite",
                "background": "#0C0F13",
                "foreground": "#E2E8F0",
                "cursorColor": "#94A3B8",
                "selectionBackground": "#232C38",
                "black": "#131820",
                "red": "#F87171",
                "green": "#4ADE80",
                "yellow": "#FBBF24",
                "blue": "#60A5FA",
                "purple": "#A78BFA",
                "cyan": "#38BDF8",
                "white": "#CBD5E1",
                "brightBlack": "#475569",
                "brightRed": "#FCA5A5",
                "brightGreen": "#86EFAC",
                "brightYellow": "#FCD34D",
                "brightBlue": "#93C5FD",
                "brightPurple": "#C4B5FD",
                "brightCyan": "#7DD3FC",
                "brightWhite": "#F8FAFC"
            }),
        },
        _ => QuarzPalette {
            preset_id: "quarz-obsidian",
            scheme_name: "VELIQ Quarz Obsidian",
            dwm_rgb: (78, 86, 100),
            bg: "#111216",
            bg_elevated: "#171920",
            border: "#262933",
            fg: "#F3F4F6",
            accent: "#E4E7EE",
            accent_fg: "#0C0D10",
            terminal_scheme: json!({
                "name": "VELIQ Quarz Obsidian",
                "background": "#111216",
                "foreground": "#F3F4F6",
                "cursorColor": "#F3F4F6",
                "selectionBackground": "#272A35",
                "black": "#171920",
                "red": "#F87171",
                "green": "#4ADE80",
                "yellow": "#FBBF24",
                "blue": "#60A5FA",
                "purple": "#A78BFA",
                "cyan": "#67E8F9",
                "white": "#E5E7EB",
                "brightBlack": "#525866",
                "brightRed": "#FCA5A5",
                "brightGreen": "#86EFAC",
                "brightYellow": "#FDE68A",
                "brightBlue": "#93C5FD",
                "brightPurple": "#C4B5FD",
                "brightCyan": "#A5F3FC",
                "brightWhite": "#FFFFFF"
            }),
        },
    }
}

/// Strip single-line `//`, block `/* */` comments, and trailing commas so JSONC files parse cleanly.
pub fn strip_jsonc(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    let mut in_str = false;
    let mut escaped = false;

    while i < bytes.len() {
        let b = bytes[i];
        if in_str {
            let ch = input[i..].chars().next().unwrap();
            out.push(ch);
            if escaped {
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == '"' {
                in_str = false;
            }
            i += ch.len_utf8();
            continue;
        }
        if b == b'"' {
            in_str = true;
            out.push('"');
            i += 1;
            continue;
        }
        if b == b'/' && i + 1 < bytes.len() && bytes[i + 1] == b'/' {
            i += 2;
            while i < bytes.len() && bytes[i] != b'\n' {
                i += 1;
            }
            continue;
        }
        if b == b'/' && i + 1 < bytes.len() && bytes[i + 1] == b'*' {
            i += 2;
            while i + 1 < bytes.len() && !(bytes[i] == b'*' && bytes[i + 1] == b'/') {
                i += 1;
            }
            i = (i + 2).min(bytes.len());
            continue;
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }

    let chars: Vec<char> = out.chars().collect();
    let mut cleaned = String::with_capacity(out.len());
    let mut j = 0;
    in_str = false;
    escaped = false;
    while j < chars.len() {
        let c = chars[j];
        if in_str {
            cleaned.push(c);
            if escaped {
                escaped = false;
            } else if c == '\\' {
                escaped = true;
            } else if c == '"' {
                in_str = false;
            }
            j += 1;
            continue;
        }
        if c == '"' {
            in_str = true;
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

fn find_alacritty_config() -> Option<PathBuf> {
    let appdata = std::env::var("APPDATA").ok()?;
    let p = PathBuf::from(appdata).join("alacritty").join("alacritty.toml");
    if p.is_file() {
        Some(p)
    } else {
        None
    }
}

fn find_vscode_family_configs() -> Vec<(&'static str, PathBuf)> {
    let mut found = Vec::new();
    let Ok(appdata) = std::env::var("APPDATA") else {
        return found;
    };
    let root = PathBuf::from(appdata);
    let candidates = [
        ("VS Code", root.join("Code").join("User").join("settings.json")),
        ("Cursor", root.join("Cursor").join("User").join("settings.json")),
        ("Windsurf", root.join("Windsurf").join("User").join("settings.json")),
    ];
    for (label, path) in candidates {
        if path.is_file() {
            found.push((label, path));
        }
    }
    found
}

fn find_zed_config() -> Option<PathBuf> {
    let appdata = std::env::var("APPDATA").ok()?;
    let p = PathBuf::from(appdata).join("Zed").join("settings.json");
    if p.is_file() {
        Some(p)
    } else {
        None
    }
}

/// Build the 32-byte Windows 11 `Explorer\Accent\AccentPalette` binary blob (8 RGBA entries).
pub fn build_win11_accent_palette(rgb: (u8, u8, u8)) -> [u8; 32] {
    let blend = |c: (u8, u8, u8), target: (u8, u8, u8), t: f32| -> (u8, u8, u8) {
        let lerp = |a: u8, b: u8| -> u8 {
            ((a as f32) * (1.0 - t) + (b as f32) * t)
                .round()
                .clamp(0.0, 255.0) as u8
        };
        (lerp(c.0, target.0), lerp(c.1, target.1), lerp(c.2, target.2))
    };
    let white = (245, 246, 248);
    let black = (12, 13, 16);
    let shades = [
        blend(rgb, white, 0.56), // Light3
        blend(rgb, white, 0.36), // Light2
        blend(rgb, white, 0.18), // Light1
        rgb,                     // Base
        blend(rgb, black, 0.22), // Dark1
        blend(rgb, black, 0.44), // Dark2
        blend(rgb, black, 0.64), // Dark3
        blend(rgb, black, 0.78), // Deepest
    ];
    let mut out = [0u8; 32];
    for (i, (r, g, b)) in shades.iter().enumerate() {
        out[i * 4] = *r;
        out[i * 4 + 1] = *g;
        out[i * 4 + 2] = *b;
        out[i * 4 + 3] = 0x00;
    }
    out
}

fn wallpaper_fingerprint(pal: &ResolvedPalette) -> String {
    let mut h: u32 = 2166136261;
    for part in [
        pal.bg.as_str(),
        pal.accent.as_str(),
        pal.secondary.as_str(),
        pal.wallpaper_style.as_deref().unwrap_or("auto"),
    ] {
        for b in part.as_bytes() {
            h ^= *b as u32;
            h = h.wrapping_mul(16777619);
        }
        h ^= 0xFF;
    }
    format!("{:08x}", h)
}

/// Procedurally generate gallery-grade 2560x1440 art-directed matte wallpapers (Quarz v4)
/// for every Community theme, Custom Studio theme, and Hardware theme.
fn ensure_quarz_wallpaper_png(
    pal: &ResolvedPalette,
    app_data_dir: &Path,
) -> Result<PathBuf, String> {
    if let Some(ref custom_img) = pal.wallpaper_image {
        let trimmed = custom_img.trim();
        // Block UNC paths to prevent unintended SMB/NTLMv2 outbound connections
        if !trimmed.is_empty() && !trimmed.starts_with("\\\\") && !trimmed.starts_with("//") {
            let p = PathBuf::from(trimmed);
            let ext = p
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.to_ascii_lowercase())
                .unwrap_or_default();
            if matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp" | "bmp") && p.is_file() {
                return Ok(p);
            }
        }
    }

    let dir = app_data_dir.join("wallpapers");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Create wallpapers dir failed: {e}"))?;
    let fp = wallpaper_fingerprint(pal);
    let file_stem = if pal.is_community {
        format!("quarz-v4-community-{}-{fp}", pal.preset_id)
    } else {
        format!("quarz-v4-{}", pal.preset_id)
    };
    let path = dir.join(format!("{file_stem}.png"));
    if path.is_file() {
        return Ok(path);
    }

    const W: u32 = 2560;
    const H: u32 = 1440;
    let mut img = RgbImage::new(W, H);

    // Deterministic lightweight micro-dither to prevent 8-bit dark gradient banding
    let dither = |x: u32, y: u32| -> f32 {
        let h = x
            .wrapping_mul(374_761_393)
            .wrapping_add(y.wrapping_mul(668_265_263));
        let h = (h ^ (h >> 13)).wrapping_mul(1_274_126_177);
        (((h >> 24) as f32) / 255.0 - 0.5) * 1.45
    };
    let clamp_u8 = |v: f32| -> u8 { v.round().clamp(0.0, 255.0) as u8 };
    let smoothstep = |edge0: f32, edge1: f32, x: f32| -> f32 {
        let t = ((x - edge0) / (edge1 - edge0)).clamp(0.0, 1.0);
        t * t * (3.0 - 2.0 * t)
    };
    let ridge_h = |nx: f32, base: f32, amp: f32, phase: f32, freq: f32| -> f32 {
        base + amp * (nx * freq + phase).sin()
            + amp * 0.45 * (nx * freq * 2.13 + phase * 1.7).cos()
            + amp * 0.22 * (nx * freq * 4.31 - phase * 0.6).sin()
    };

    let wf = W as f32;
    let hf = H as f32;

    match pal.preset_id.as_str() {
        "gruvbox-matte" => {
            // Warm volcanic basalt sky + ochre sunset mist + 4 layered smoked bronze/charcoal mountain ridges with golden rim light
            for y in 0..H {
                let ny = y as f32 / hf;
                for x in 0..W {
                    let nx = x as f32 / wf;
                    let d = dither(x, y);
                    let sun_dx = (nx - 0.52) * 1.35;
                    let sun_dy = (ny - 0.56) * 1.65;
                    let sun_dist = (sun_dx * sun_dx + sun_dy * sun_dy).sqrt();
                    let halo = (1.0 - (sun_dist * 1.15).min(1.0)).powf(2.4);
                    let orb = smoothstep(0.145, 0.128, ((nx - 0.52) * 1.777).hypot(ny - 0.44));

                    let mut r = 24.0 + ny * 18.0 + halo * 96.0 + orb * 110.0 + d;
                    let mut g = 21.0 + ny * 12.0 + halo * 58.0 + orb * 74.0 + d;
                    let mut b = 19.0 + ny * 7.0 + halo * 16.0 + orb * 20.0 + d;

                    let layers: [(f32, f32, f32, f32, (f32, f32, f32), f32); 4] = [
                        (0.56, 0.055, 0.8, 5.2, (46.0, 38.0, 31.0), 0.32),
                        (0.66, 0.062, 2.4, 4.4, (36.0, 31.0, 27.0), 0.24),
                        (0.76, 0.058, 4.1, 3.8, (27.0, 25.0, 23.0), 0.18),
                        (0.86, 0.048, 1.3, 3.1, (19.0, 19.0, 18.0), 0.12),
                    ];
                    for (base, amp, phase, freq, col, rim_strength) in layers {
                        let h = ridge_h(nx, base, amp, phase, freq);
                        if ny >= h {
                            let depth = ((ny - h) * 8.0).clamp(0.0, 1.0);
                            let rim = (1.0 - ((ny - h) * 95.0).clamp(0.0, 1.0)).powf(2.0) * rim_strength;
                            r = col.0 * (1.0 - depth * 0.25) + rim * 235.0 + d;
                            g = col.1 * (1.0 - depth * 0.25) + rim * 165.0 + d;
                            b = col.2 * (1.0 - depth * 0.25) + rim * 48.0 + d;
                        }
                    }
                    img.put_pixel(x, y, Rgb([clamp_u8(r), clamp_u8(g), clamp_u8(b)]));
                }
            }
        }
        "tokyo-night" => {
            // Deep Tokyo midnight slate + flowing luminous cobalt/cyan/violet silk aurora curtains
            for y in 0..H {
                let ny = y as f32 / hf;
                for x in 0..W {
                    let nx = x as f32 / wf;
                    let d = dither(x, y);
                    let w1 = (ny - (0.34 + 0.11 * (nx * 4.2 + 0.6).sin() + 0.05 * (nx * 8.5).cos())).abs();
                    let w2 = (ny - (0.56 + 0.09 * (nx * 3.4 - 1.2).cos() + 0.04 * (nx * 7.1).sin())).abs();
                    let w3 = (ny - (0.74 + 0.07 * (nx * 5.0 + 2.1).sin())).abs();

                    let s1 = (1.0 - (w1 * 3.8).min(1.0)).powf(2.6);
                    let s2 = (1.0 - (w2 * 3.4).min(1.0)).powf(2.4);
                    let s3 = (1.0 - (w3 * 4.5).min(1.0)).powf(3.0);

                    let mut r = 15.0 + ny * 7.0 + s1 * 48.0 + s2 * 76.0 + s3 * 36.0 + d;
                    let mut g = 17.0 + ny * 8.0 + s1 * 88.0 + s2 * 64.0 + s3 * 98.0 + d;
                    let mut b = 27.0 + ny * 14.0 + s1 * 158.0 + s2 * 148.0 + s3 * 136.0 + d;

                    // Subtle twilight micro-stars in upper sky
                    if ny < 0.48 {
                        let star_h = x.wrapping_mul(1597334677) ^ y.wrapping_mul(3812015801);
                        if star_h % 7919 == 0 {
                            let tw = 42.0 * (1.0 - ny * 1.8);
                            r += tw;
                            g += tw * 1.1;
                            b += tw * 1.3;
                        }
                    }
                    img.put_pixel(x, y, Rgb([clamp_u8(r), clamp_u8(g), clamp_u8(b)]));
                }
            }
        }
        "catppuccin-mocha" => {
            // Velvety Mocha espresso + multi-point mauve/sapphire/rosewater mesh bloom + architectural orbital rings
            for y in 0..H {
                let ny = y as f32 / hf;
                for x in 0..W {
                    let nx = x as f32 / wf;
                    let d = dither(x, y);
                    let m1 = (1.0 - ((nx - 0.28).hypot((ny - 0.36) * 0.9) * 1.35).min(1.0)).powf(2.5);
                    let m2 = (1.0 - ((nx - 0.74).hypot((ny - 0.62) * 0.9) * 1.3).min(1.0)).powf(2.4);
                    let m3 = (1.0 - ((nx - 0.52).hypot((ny - 0.20) * 1.1) * 1.6).min(1.0)).powf(2.8);

                    let mut r = 17.0 + m1 * 82.0 + m2 * 44.0 + m3 * 68.0 + d;
                    let mut g = 17.0 + m1 * 56.0 + m2 * 70.0 + m3 * 46.0 + d;
                    let mut b = 27.0 + m1 * 116.0 + m2 * 124.0 + m3 * 88.0 + d;

                    let ring_dist = ((nx - 0.5) * 1.777).hypot(ny - 0.5);
                    for radius in [0.24_f32, 0.38_f32, 0.54_f32] {
                        let ring = 1.0 - ((ring_dist - radius).abs() * 480.0).min(1.0);
                        if ring > 0.0 {
                            r += ring * 26.0;
                            g += ring * 20.0;
                            b += ring * 34.0;
                        }
                    }
                    img.put_pixel(x, y, Rgb([clamp_u8(r), clamp_u8(g), clamp_u8(b)]));
                }
            }
        }
        "nord-polar" => {
            // Arctic polar slate sky + frost-cyan northern lights curtain + 4 Nordic fjord mountain ridges
            for y in 0..H {
                let ny = y as f32 / hf;
                for x in 0..W {
                    let nx = x as f32 / wf;
                    let d = dither(x, y);
                    let curtain = (nx * 5.2 + (ny * 3.0).sin() * 0.9).sin() * 0.5 + 0.5;
                    let band = (1.0 - ((ny - (0.28 + 0.08 * (nx * 3.8).sin())).abs() * 3.4).min(1.0)).powf(2.2);
                    let aurora = band * (0.45 + 0.55 * curtain);

                    let mut r = 28.0 + aurora * 42.0 + d;
                    let mut g = 34.0 + aurora * 96.0 + d;
                    let mut b = 44.0 + aurora * 112.0 + d;

                    let layers: [(f32, f32, f32, f32, (f32, f32, f32)); 4] = [
                        (0.58, 0.06, 1.2, 5.6, (44.0, 52.0, 66.0)),
                        (0.68, 0.055, 3.1, 4.7, (37.0, 44.0, 56.0)),
                        (0.78, 0.05, 0.4, 3.9, (30.0, 36.0, 47.0)),
                        (0.87, 0.04, 2.5, 3.2, (23.0, 28.0, 37.0)),
                    ];
                    for (base, amp, phase, freq, col) in layers {
                        let h = ridge_h(nx, base, amp, phase, freq);
                        if ny >= h {
                            let rim = (1.0 - ((ny - h) * 110.0).clamp(0.0, 1.0)).powf(2.0) * 0.24;
                            r = col.0 + rim * 136.0 + d;
                            g = col.1 + rim * 192.0 + d;
                            b = col.2 + rim * 208.0 + d;
                        }
                    }
                    img.put_pixel(x, y, Rgb([clamp_u8(r), clamp_u8(g), clamp_u8(b)]));
                }
            }
        }
        "dot-matrix" => {
            // Precision matte Nothing carbon + micro-dot matrix + twin sculpted signal-red geometric horizon arcs
            let line_y = (H * 72) / 100;
            let line_x0 = (W * 34) / 100;
            let line_x1 = (W * 66) / 100;
            for y in 0..H {
                let ny = y as f32 / hf;
                for x in 0..W {
                    let nx = x as f32 / wf;
                    let d = dither(x, y);
                    let rad = ((nx - 0.5) * 1.4).hypot(ny - 0.44);
                    let lift = (1.0 - (rad * 1.2).min(1.0)).powf(2.0);
                    let mut r = 10.0 + lift * 12.0 + d;
                    let mut g = 11.0 + lift * 12.0 + d;
                    let mut b = 13.5 + lift * 14.0 + d;

                    if x % 24 == 0 && y % 24 == 0 {
                        r += 11.5;
                        g += 12.0;
                        b += 13.5;
                    }
                    let arc_dist = ((nx - 0.5) * 1.777).hypot(ny - 0.52);
                    let arc = 1.0 - ((arc_dist - 0.34).abs() * 440.0).min(1.0);
                    if arc > 0.0 {
                        r += arc * 86.0;
                        g += arc * 16.0;
                        b += arc * 20.0;
                    }
                    if y >= line_y && y <= line_y + 1 && x >= line_x0 && x <= line_x1 {
                        let edge = 1.0 - ((nx - 0.5).abs() / 0.16).min(1.0);
                        let glow = edge * edge;
                        r += 215.0 * glow;
                        g += 24.0 * glow;
                        b += 32.0 * glow;
                    }
                    img.put_pixel(x, y, Rgb([clamp_u8(r), clamp_u8(g), clamp_u8(b)]));
                }
            }
        }
        "pixel-arcade" => {
            // Matte hardware charcoal + stepped retro-modern sage & amber topographic terraces
            for y in 0..H {
                let ny = y as f32 / hf;
                for x in 0..W {
                    let nx = x as f32 / wf;
                    let d = dither(x, y);
                    let step_x = (nx * 80.0).floor() / 80.0;
                    let h1 = 0.60 + 0.08 * (step_x * 6.2).sin();
                    let h2 = 0.75 + 0.06 * (step_x * 4.5 + 1.4).cos();
                    let glow = (1.0 - ((nx - 0.5) * 1.2).hypot(ny - 0.45).min(1.0)).powf(2.2);
                    let mut r = 13.0 + glow * 10.0 + d;
                    let mut g = 16.0 + glow * 26.0 + d;
                    let mut b = 21.0 + glow * 18.0 + d;

                    if ny >= h2 {
                        r = 16.0 + d;
                        g = 22.0 + d;
                        b = 26.0 + d;
                    } else if ny >= h1 {
                        r = 21.0 + d;
                        g = 31.0 + d;
                        b = 33.0 + d;
                    }
                    if (ny - h1).abs() < 0.0025 {
                        r += 82.0;
                        g += 155.0;
                        b += 110.0;
                    } else if (ny - h2).abs() < 0.0025 {
                        r += 155.0;
                        g += 120.0;
                        b += 58.0;
                    }
                    if x % 32 == 0 || y % 32 == 0 {
                        r += 2.0;
                        g += 2.8;
                        b += 3.2;
                    }
                    img.put_pixel(x, y, Rgb([clamp_u8(r), clamp_u8(g), clamp_u8(b)]));
                }
            }
        }
        "nixie-tube" => {
            // Warm smoked charcoal bronze + nested glowing tungsten filament arcs & volumetric bottom bloom
            for y in 0..H {
                let ny = y as f32 / hf;
                for x in 0..W {
                    let nx = x as f32 / wf;
                    let d = dither(x, y);
                    let dist = ((nx - 0.5) * 1.15).hypot((ny - 0.86) * 1.35);
                    let glow = (1.0 - (dist * 1.15).min(1.0)).powf(2.4);
                    let mut r = 13.0 + glow * 88.0 + d;
                    let mut g = 10.0 + glow * 46.0 + d;
                    let mut b = 9.0 + glow * 14.0 + d;

                    let arc_r = ((nx - 0.5) * 1.777).hypot(ny - 0.92);
                    for rad in [0.42_f32, 0.58_f32, 0.74_f32] {
                        let fil = 1.0 - ((arc_r - rad).abs() * 340.0).min(1.0);
                        if fil > 0.0 {
                            r += fil * 140.0;
                            g += fil * 72.0;
                            b += fil * 22.0;
                        }
                    }
                    img.put_pixel(x, y, Rgb([clamp_u8(r), clamp_u8(g), clamp_u8(b)]));
                }
            }
        }
        "liquid-prism" => {
            // Deep midnight velvet + twin flowing iridescent pearl/violet/cyan silk caustics
            for y in 0..H {
                let ny = y as f32 / hf;
                for x in 0..W {
                    let nx = x as f32 / wf;
                    let d = dither(x, y);
                    let w1 = (nx * 0.82 - ny * 0.74 + 0.09 * (nx * 4.6).sin()).abs();
                    let w2 = (nx * 0.65 + ny * 0.68 - 0.66 + 0.07 * (ny * 5.2).cos()).abs();
                    let r1 = (1.0 - (w1 * 3.0).min(1.0)).powf(2.6);
                    let r2 = (1.0 - (w2 * 3.4).min(1.0)).powf(2.8);

                    let r = 10.0 + r1 * 56.0 + r2 * 34.0 + d;
                    let g = 12.0 + r1 * 48.0 + r2 * 64.0 + d;
                    let b = 21.0 + r1 * 98.0 + r2 * 96.0 + d;
                    img.put_pixel(x, y, Rgb([clamp_u8(r), clamp_u8(g), clamp_u8(b)]));
                }
            }
        }
        "mecha-hud" => {
            // Stealth architectural titanium carbon + isometric light planes & precision corner calibration brackets
            let m = 96u32;
            let arm = 54u32;
            for y in 0..H {
                let ny = y as f32 / hf;
                for x in 0..W {
                    let nx = x as f32 / wf;
                    let d = dither(x, y);
                    let plane = (1.0 - ((nx * 0.55 - ny * 0.85 + 0.22).abs() * 3.6).min(1.0)).powf(2.5);
                    let mut r = 10.5 + plane * 22.0 + d;
                    let mut g = 13.5 + plane * 28.0 + d;
                    let mut b = 18.0 + plane * 38.0 + d;

                    let top_left = (x == m && y >= m && y <= m + arm)
                        || (y == m && x >= m && x <= m + arm);
                    let top_right = (x == W - m && y >= m && y <= m + arm)
                        || (y == m && x >= W - m - arm && x <= W - m);
                    let bot_left = (x == m && y >= H - m - arm && y <= H - m)
                        || (y == H - m && x >= m && x <= m + arm);
                    let bot_right = (x == W - m && y >= H - m - arm && y <= H - m)
                        || (y == H - m && x >= W - m - arm && x <= W - m);

                    if top_left || top_right || bot_left || bot_right {
                        r += 56.0;
                        g += 68.0;
                        b += 84.0;
                    }
                    img.put_pixel(x, y, Rgb([clamp_u8(r), clamp_u8(g), clamp_u8(b)]));
                }
            }
        }
        "everforest-deep" => {
            // Misty Pacific-Northwest pine slate sky + soft moss emerald twilight mist + 4 forested ridges + firefly motes
            for y in 0..H {
                let ny = y as f32 / hf;
                for x in 0..W {
                    let nx = x as f32 / wf;
                    let d = dither(x, y);
                    let mist = (1.0 - ((nx - 0.50) * 1.15).hypot((ny - 0.46) * 1.45).min(1.0)).powf(2.2);
                    let mut r = 24.0 + ny * 10.0 + mist * 36.0 + d;
                    let mut g = 30.0 + ny * 14.0 + mist * 56.0 + d;
                    let mut b = 33.0 + ny * 11.0 + mist * 38.0 + d;

                    let layers: [(f32, f32, f32, f32, (f32, f32, f32), f32); 4] = [
                        (0.54, 0.062, 0.5, 5.4, (40.0, 50.0, 48.0), 0.30),
                        (0.65, 0.056, 2.1, 4.6, (33.0, 42.0, 41.0), 0.24),
                        (0.76, 0.050, 3.8, 3.9, (26.0, 33.0, 33.0), 0.18),
                        (0.86, 0.042, 1.1, 3.1, (19.0, 24.0, 25.0), 0.12),
                    ];
                    for (base, amp, phase, freq, col, rim_s) in layers {
                        let h = ridge_h(nx, base, amp, phase, freq);
                        if ny >= h {
                            let depth = ((ny - h) * 7.5).clamp(0.0, 1.0);
                            let rim = (1.0 - ((ny - h) * 105.0).clamp(0.0, 1.0)).powf(2.0) * rim_s;
                            r = col.0 * (1.0 - depth * 0.22) + rim * 167.0 + d;
                            g = col.1 * (1.0 - depth * 0.22) + rim * 192.0 + d;
                            b = col.2 * (1.0 - depth * 0.22) + rim * 128.0 + d;
                        }
                    }
                    // Subtle warm firefly dust motes in mid-air
                    if ny > 0.28 && ny < 0.72 {
                        let fh = x.wrapping_mul(2654435761) ^ y.wrapping_mul(2246822519);
                        if fh % 14897 == 0 {
                            r += 78.0;
                            g += 92.0;
                            b += 48.0;
                        }
                    }
                    img.put_pixel(x, y, Rgb([clamp_u8(r), clamp_u8(g), clamp_u8(b)]));
                }
            }
        }
        "rose-pine" => {
            // Velvet plum dusk + sculpted rose-gold crescent moon halo + iris/blush cloud bands + twilight stars
            for y in 0..H {
                let ny = y as f32 / hf;
                for x in 0..W {
                    let nx = x as f32 / wf;
                    let d = dither(x, y);
                    let moon_d = ((nx - 0.68) * 1.777).hypot(ny - 0.30);
                    let shadow_d = ((nx - 0.715) * 1.777).hypot(ny - 0.285);
                    let moon_disc = smoothstep(0.105, 0.096, moon_d) * (1.0 - smoothstep(0.098, 0.088, shadow_d));
                    let moon_halo = (1.0 - (moon_d * 1.7).min(1.0)).powf(2.6);

                    let band1 = (1.0 - ((ny - (0.64 + 0.06 * (nx * 3.6 + 0.4).sin())).abs() * 3.8).min(1.0)).powf(2.3);
                    let band2 = (1.0 - ((ny - (0.80 + 0.05 * (nx * 2.8 - 1.1).cos())).abs() * 3.4).min(1.0)).powf(2.2);

                    let mut r = 21.0 + ny * 11.0 + moon_halo * 92.0 + moon_disc * 150.0 + band1 * 56.0 + band2 * 38.0 + d;
                    let mut g = 19.0 + ny * 8.0 + moon_halo * 56.0 + moon_disc * 116.0 + band1 * 34.0 + band2 * 30.0 + d;
                    let mut b = 33.0 + ny * 14.0 + moon_halo * 68.0 + moon_disc * 118.0 + band1 * 64.0 + band2 * 66.0 + d;

                    if ny < 0.58 {
                        let sh = x.wrapping_mul(1597334677) ^ y.wrapping_mul(3812015801);
                        if sh % 8191 == 0 {
                            let tw = 46.0 * (1.0 - ny * 1.3);
                            r += tw * 1.1;
                            g += tw * 0.95;
                            b += tw * 1.15;
                        }
                    }
                    img.put_pixel(x, y, Rgb([clamp_u8(r), clamp_u8(g), clamp_u8(b)]));
                }
            }
        }
        "kanagawa-wave" => {
            // Sumi-ink twilight + warm golden full moon + dark Mt. Fuji silhouette + 4 layered stylized ocean wave crests
            for y in 0..H {
                let ny = y as f32 / hf;
                for x in 0..W {
                    let nx = x as f32 / wf;
                    let d = dither(x, y);
                    let moon_d = ((nx - 0.72) * 1.777).hypot(ny - 0.28);
                    let moon_halo = (1.0 - (moon_d * 1.65).min(1.0)).powf(2.5);
                    let moon_orb = smoothstep(0.095, 0.088, moon_d);

                    let mut r = 20.0 + ny * 7.0 + moon_halo * 74.0 + moon_orb * 148.0 + d;
                    let mut g = 21.0 + ny * 9.0 + moon_halo * 62.0 + moon_orb * 124.0 + d;
                    let mut b = 30.0 + ny * 14.0 + moon_halo * 40.0 + moon_orb * 76.0 + d;

                    // Subtle Mt. Fuji silhouette in the far background
                    let fuji_dx = (nx - 0.34).abs();
                    let fuji_h = 0.42 + (fuji_dx * 1.45).powf(0.86) * 0.42;
                    if ny >= fuji_h && ny < 0.72 {
                        let snow = smoothstep(0.49, 0.435, ny) * smoothstep(0.075, 0.025, fuji_dx);
                        r = 25.0 + snow * 120.0 + d;
                        g = 26.0 + snow * 118.0 + d;
                        b = 36.0 + snow * 108.0 + d;
                    }

                    // 4 layered Sumi-ink ocean waves with crystal-blue & gold foam rim highlights
                    let waves: [(f32, f32, f32, f32, (f32, f32, f32), bool); 4] = [
                        (0.60, 0.048, 0.4, 7.2, (34.0, 42.0, 62.0), false),
                        (0.70, 0.055, 2.2, 6.1, (28.0, 35.0, 52.0), true),
                        (0.80, 0.052, 4.0, 5.2, (23.0, 28.0, 41.0), false),
                        (0.89, 0.042, 1.4, 4.4, (17.0, 19.0, 28.0), true),
                    ];
                    for (base, amp, phase, freq, col, gold_rim) in waves {
                        let h = base
                            + amp * (nx * freq + phase).sin()
                            + amp * 0.38 * (nx * freq * 2.0 + phase * 1.5).sin().abs();
                        if ny >= h {
                            let rim = (1.0 - ((ny - h) * 115.0).clamp(0.0, 1.0)).powf(1.8);
                            if gold_rim {
                                r = col.0 + rim * 115.0 + d;
                                g = col.1 + rim * 98.0 + d;
                                b = col.2 + rim * 66.0 + d;
                            } else {
                                r = col.0 + rim * 76.0 + d;
                                g = col.1 + rim * 104.0 + d;
                                b = col.2 + rim * 145.0 + d;
                            }
                        }
                    }
                    img.put_pixel(x, y, Rgb([clamp_u8(r), clamp_u8(g), clamp_u8(b)]));
                }
            }
        }
        "dracula-nocturne" => {
            // Obsidian violet twilight + twin crossing orchid/magenta/cyan silk plasma ribbons + starfield
            for y in 0..H {
                let ny = y as f32 / hf;
                for x in 0..W {
                    let nx = x as f32 / wf;
                    let d = dither(x, y);
                    let p1 = (ny - (0.38 + 0.14 * (nx * 3.8 + 0.5).sin() + 0.04 * (nx * 8.2).cos())).abs();
                    let p2 = (ny - (0.62 - 0.12 * (nx * 3.2 - 0.9).sin() + 0.05 * (nx * 6.4).cos())).abs();
                    let s1 = (1.0 - (p1 * 3.3).min(1.0)).powf(2.5);
                    let s2 = (1.0 - (p2 * 3.5).min(1.0)).powf(2.6);

                    let mut r = 24.0 + ny * 6.0 + s1 * 88.0 + s2 * 116.0 + d;
                    let mut g = 25.0 + ny * 6.0 + s1 * 62.0 + s2 * 44.0 + d;
                    let mut b = 36.0 + ny * 10.0 + s1 * 136.0 + s2 * 104.0 + d;

                    let sh = x.wrapping_mul(1664525) ^ y.wrapping_mul(1013904223);
                    if sh % 9973 == 0 {
                        r += 48.0;
                        g += 46.0;
                        b += 58.0;
                    }
                    img.put_pixel(x, y, Rgb([clamp_u8(r), clamp_u8(g), clamp_u8(b)]));
                }
            }
        }
        "solarized-dune" => {
            // Deep oasis teal sky + 5 sweeping wind-sculpted desert sand dunes with gold/teal crests + starfield
            for y in 0..H {
                let ny = y as f32 / hf;
                for x in 0..W {
                    let nx = x as f32 / wf;
                    let d = dither(x, y);
                    let glow = (1.0 - ((nx - 0.52) * 1.15).hypot((ny - 0.44) * 1.5).min(1.0)).powf(2.3);
                    let mut r = 0.0 + glow * 34.0 + d;
                    let mut g = 34.0 + ny * 14.0 + glow * 54.0 + d;
                    let mut b = 44.0 + ny * 16.0 + glow * 52.0 + d;

                    if ny < 0.50 {
                        let sh = x.wrapping_mul(1597334677) ^ y.wrapping_mul(3812015801);
                        if sh % 7331 == 0 {
                            let tw = 52.0 * (1.0 - ny * 1.7);
                            r += tw * 1.05;
                            g += tw;
                            b += tw * 0.85;
                        }
                    }

                    let dunes: [(f32, f32, f32, f32, (f32, f32, f32), bool); 5] = [
                        (0.52, 0.044, 0.3, 3.6, (10.0, 58.0, 70.0), false),
                        (0.62, 0.048, 2.0, 3.1, (7.0, 49.0, 60.0), true),
                        (0.72, 0.045, 3.7, 2.7, (5.0, 40.0, 50.0), false),
                        (0.81, 0.040, 1.1, 2.3, (3.0, 32.0, 41.0), true),
                        (0.90, 0.034, 4.5, 2.0, (1.0, 24.0, 31.0), false),
                    ];
                    for (base, amp, phase, freq, col, warm_crest) in dunes {
                        let h = base
                            + amp * (nx * freq + phase).sin()
                            + amp * 0.25 * (nx * freq * 1.9 - phase).cos();
                        if ny >= h {
                            let rim = (1.0 - ((ny - h) * 105.0).clamp(0.0, 1.0)).powf(1.9);
                            if warm_crest {
                                r = col.0 + rim * 128.0 + d;
                                g = col.1 + rim * 96.0 + d;
                                b = col.2 + rim * 24.0 + d;
                            } else {
                                r = col.0 + rim * 34.0 + d;
                                g = col.1 + rim * 116.0 + d;
                                b = col.2 + rim * 112.0 + d;
                            }
                        }
                    }
                    img.put_pixel(x, y, Rgb([clamp_u8(r), clamp_u8(g), clamp_u8(b)]));
                }
            }
        }
        "sakura-ink" => {
            // Minimalist dark sumi plum wash + luminous pale-pink mist moon + ink horizon + drifting sakura bokeh petals
            let petals: [(f32, f32, f32); 16] = [
                (0.14, 0.24, 0.016), (0.22, 0.42, 0.011), (0.31, 0.19, 0.014), (0.38, 0.56, 0.018),
                (0.45, 0.30, 0.010), (0.56, 0.22, 0.015), (0.64, 0.48, 0.013), (0.71, 0.27, 0.019),
                (0.79, 0.40, 0.012), (0.86, 0.20, 0.016), (0.18, 0.66, 0.013), (0.49, 0.63, 0.011),
                (0.61, 0.72, 0.015), (0.76, 0.64, 0.014), (0.88, 0.56, 0.012), (0.29, 0.76, 0.010),
            ];
            for y in 0..H {
                let ny = y as f32 / hf;
                for x in 0..W {
                    let nx = x as f32 / wf;
                    let d = dither(x, y);
                    let sun_d = ((nx - 0.50) * 1.777).hypot(ny - 0.42);
                    let halo = (1.0 - (sun_d * 1.35).min(1.0)).powf(2.5);
                    let orb = smoothstep(0.13, 0.118, sun_d);

                    let mut r = 21.0 + ny * 8.0 + halo * 84.0 + orb * 124.0 + d;
                    let mut g = 17.0 + ny * 6.0 + halo * 46.0 + orb * 76.0 + d;
                    let mut b = 26.0 + ny * 10.0 + halo * 66.0 + orb * 96.0 + d;

                    let h1 = ridge_h(nx, 0.70, 0.055, 0.9, 4.1);
                    let h2 = ridge_h(nx, 0.82, 0.044, 2.7, 3.2);
                    if ny >= h2 {
                        let rim = (1.0 - ((ny - h2) * 110.0).clamp(0.0, 1.0)).powf(2.0);
                        r = 18.0 + rim * 112.0 + d;
                        g = 14.0 + rim * 64.0 + d;
                        b = 22.0 + rim * 86.0 + d;
                    } else if ny >= h1 {
                        let rim = (1.0 - ((ny - h1) * 100.0).clamp(0.0, 1.0)).powf(2.0);
                        r = 26.0 + rim * 126.0 + d;
                        g = 21.0 + rim * 76.0 + d;
                        b = 32.0 + rim * 98.0 + d;
                    }

                    for (px, py, rad) in petals {
                        let pd = ((nx - px) * 1.777).hypot((ny - py) * 1.35);
                        if pd < rad * 1.6 {
                            let bokeh = (1.0 - (pd / (rad * 1.6)).min(1.0)).powf(1.8);
                            r += bokeh * 96.0;
                            g += bokeh * 58.0;
                            b += bokeh * 76.0;
                        }
                    }
                    img.put_pixel(x, y, Rgb([clamp_u8(r), clamp_u8(g), clamp_u8(b)]));
                }
            }
        }
        _ if pal.is_community => {
            // Custom community theme: render art-directed 2.5K scene in the creator's chosen wallpaper_style
            let (br, bg_c, bb) = parse_hex_rgb(&pal.bg);
            let (ar, ag, ab) = parse_hex_rgb(&pal.accent);
            let (sr, sg, sb) = parse_hex_rgb(&pal.secondary);
            let style = pal.wallpaper_style.as_deref().unwrap_or("aurora");

            for y in 0..H {
                let ny = y as f32 / hf;
                for x in 0..W {
                    let nx = x as f32 / wf;
                    let d = dither(x, y);
                    let mut r = (br as f32) * 0.88 + d;
                    let mut g = (bg_c as f32) * 0.88 + d;
                    let mut b = (bb as f32) * 0.88 + d;

                    match style {
                        "ridges" => {
                            let glow = (1.0 - ((nx - 0.5) * 1.25).hypot((ny - 0.44) * 1.5).min(1.0)).powf(2.3);
                            r += glow * (ar as f32) * 0.34;
                            g += glow * (ag as f32) * 0.34;
                            b += glow * (ab as f32) * 0.34;
                            for (i, (base, amp, phase, freq)) in [
                                (0.56_f32, 0.055_f32, 0.8_f32, 5.0_f32),
                                (0.68, 0.052, 2.5, 4.2),
                                (0.79, 0.046, 4.0, 3.5),
                                (0.88, 0.038, 1.3, 2.9),
                            ]
                            .into_iter()
                            .enumerate()
                            {
                                let h = ridge_h(nx, base, amp, phase, freq);
                                if ny >= h {
                                    let shade = 0.88 - (i as f32) * 0.14;
                                    let rim = (1.0 - ((ny - h) * 105.0).clamp(0.0, 1.0)).powf(2.0) * 0.36;
                                    let (rr, rg, rb) = if i % 2 == 0 { (ar, ag, ab) } else { (sr, sg, sb) };
                                    r = (br as f32) * shade + rim * (rr as f32) + d;
                                    g = (bg_c as f32) * shade + rim * (rg as f32) + d;
                                    b = (bb as f32) * shade + rim * (rb as f32) + d;
                                }
                            }
                        }
                        "waves" => {
                            let orb = smoothstep(0.11, 0.10, ((nx - 0.70) * 1.777).hypot(ny - 0.28));
                            let halo = (1.0 - (((nx - 0.70) * 1.777).hypot(ny - 0.28) * 1.6).min(1.0)).powf(2.4);
                            r += halo * (sr as f32) * 0.28 + orb * (sr as f32) * 0.45;
                            g += halo * (sg as f32) * 0.28 + orb * (sg as f32) * 0.45;
                            b += halo * (sb as f32) * 0.28 + orb * (sb as f32) * 0.45;
                            for (i, (base, amp, phase, freq)) in [
                                (0.58_f32, 0.048_f32, 0.4_f32, 6.8_f32),
                                (0.69, 0.052, 2.2, 5.8),
                                (0.80, 0.046, 4.1, 4.9),
                                (0.89, 0.036, 1.5, 4.1),
                            ]
                            .into_iter()
                            .enumerate()
                            {
                                let h = base
                                    + amp * (nx * freq + phase).sin()
                                    + amp * 0.34 * (nx * freq * 2.0 + phase * 1.4).sin().abs();
                                if ny >= h {
                                    let shade = 0.84 - (i as f32) * 0.14;
                                    let rim = (1.0 - ((ny - h) * 115.0).clamp(0.0, 1.0)).powf(1.9) * 0.42;
                                    let (rr, rg, rb) = if i % 2 == 0 { (ar, ag, ab) } else { (sr, sg, sb) };
                                    r = (br as f32) * shade + rim * (rr as f32) + d;
                                    g = (bg_c as f32) * shade + rim * (rg as f32) + d;
                                    b = (bb as f32) * shade + rim * (rb as f32) + d;
                                }
                            }
                        }
                        "orbital" => {
                            let m1 = (1.0 - ((nx - 0.28).hypot((ny - 0.36) * 0.9) * 1.35).min(1.0)).powf(2.5);
                            let m2 = (1.0 - ((nx - 0.74).hypot((ny - 0.62) * 0.9) * 1.30).min(1.0)).powf(2.4);
                            r += m1 * (ar as f32) * 0.34 + m2 * (sr as f32) * 0.28;
                            g += m1 * (ag as f32) * 0.34 + m2 * (sg as f32) * 0.28;
                            b += m1 * (ab as f32) * 0.34 + m2 * (sb as f32) * 0.28;
                            let ring_dist = ((nx - 0.5) * 1.777).hypot(ny - 0.5);
                            for radius in [0.24_f32, 0.38_f32, 0.54_f32] {
                                let ring = 1.0 - ((ring_dist - radius).abs() * 480.0).min(1.0);
                                if ring > 0.0 {
                                    r += ring * (ar as f32) * 0.20;
                                    g += ring * (ag as f32) * 0.20;
                                    b += ring * (ab as f32) * 0.20;
                                }
                            }
                        }
                        "dunes" => {
                            let glow = (1.0 - ((nx - 0.52) * 1.15).hypot((ny - 0.40) * 1.5).min(1.0)).powf(2.3);
                            r += glow * (sr as f32) * 0.22;
                            g += glow * (sg as f32) * 0.22;
                            b += glow * (sb as f32) * 0.22;
                            for (i, (base, amp, phase, freq)) in [
                                (0.54_f32, 0.042_f32, 0.3_f32, 3.4_f32),
                                (0.66, 0.045, 2.0, 2.9),
                                (0.77, 0.042, 3.7, 2.4),
                                (0.87, 0.034, 1.1, 2.0),
                            ]
                            .into_iter()
                            .enumerate()
                            {
                                let h = base + amp * (nx * freq + phase).sin();
                                if ny >= h {
                                    let shade = 0.85 - (i as f32) * 0.14;
                                    let rim = (1.0 - ((ny - h) * 105.0).clamp(0.0, 1.0)).powf(1.9) * 0.40;
                                    let (rr, rg, rb) = if i % 2 == 0 { (ar, ag, ab) } else { (sr, sg, sb) };
                                    r = (br as f32) * shade + rim * (rr as f32) + d;
                                    g = (bg_c as f32) * shade + rim * (rg as f32) + d;
                                    b = (bb as f32) * shade + rim * (rb as f32) + d;
                                }
                            }
                        }
                        "sakura" => {
                            let sun_d = ((nx - 0.50) * 1.777).hypot(ny - 0.42);
                            let halo = (1.0 - (sun_d * 1.35).min(1.0)).powf(2.4);
                            let orb = smoothstep(0.125, 0.114, sun_d);
                            r += halo * (ar as f32) * 0.36 + orb * (ar as f32) * 0.50;
                            g += halo * (ag as f32) * 0.36 + orb * (ag as f32) * 0.50;
                            b += halo * (ab as f32) * 0.36 + orb * (ab as f32) * 0.50;
                            let h = ridge_h(nx, 0.74, 0.05, 1.1, 3.8);
                            if ny >= h {
                                let rim = (1.0 - ((ny - h) * 105.0).clamp(0.0, 1.0)).powf(2.0) * 0.42;
                                r = (br as f32) * 0.66 + rim * (sr as f32) + d;
                                g = (bg_c as f32) * 0.66 + rim * (sg as f32) + d;
                                b = (bb as f32) * 0.66 + rim * (sb as f32) + d;
                            }
                        }
                        "minimal" => {
                            let key = (1.0 - ((nx - 0.5) * 1.15).hypot(ny - 0.34).min(1.0)).powf(2.2);
                            let ribbon = (1.0 - ((ny - (0.58 + 0.06 * (nx * 3.5 - 0.5).sin())).abs() * 4.4).min(1.0)).powf(2.8);
                            r += key * (ar as f32) * 0.16 + ribbon * (ar as f32) * 0.28;
                            g += key * (ag as f32) * 0.16 + ribbon * (ag as f32) * 0.28;
                            b += key * (ab as f32) * 0.16 + ribbon * (ab as f32) * 0.28;
                        }
                        _ => {
                            // Default "aurora" / "auto": twin silk aurora waves + atmospheric horizon ridge
                            let w1 = (ny - (0.36 + 0.11 * (nx * 4.0 + 0.5).sin())).abs();
                            let w2 = (ny - (0.58 + 0.09 * (nx * 3.3 - 1.1).cos())).abs();
                            let s1 = (1.0 - (w1 * 3.4).min(1.0)).powf(2.5);
                            let s2 = (1.0 - (w2 * 3.4).min(1.0)).powf(2.5);
                            r += s1 * (ar as f32) * 0.36 + s2 * (sr as f32) * 0.30;
                            g += s1 * (ag as f32) * 0.36 + s2 * (sg as f32) * 0.30;
                            b += s1 * (ab as f32) * 0.36 + s2 * (sb as f32) * 0.30;

                            let h = ridge_h(nx, 0.76, 0.055, 1.4, 4.2);
                            if ny >= h {
                                let rim = (1.0 - ((ny - h) * 105.0).clamp(0.0, 1.0)).powf(2.0) * 0.34;
                                r = (br as f32) * 0.62 + rim * (ar as f32) + d;
                                g = (bg_c as f32) * 0.62 + rim * (ag as f32) + d;
                                b = (bb as f32) * 0.62 + rim * (ab as f32) + d;
                            }
                        }
                    }

                    img.put_pixel(x, y, Rgb([clamp_u8(r), clamp_u8(g), clamp_u8(b)]));
                }
            }
        }
        _ => {
            // Quarz Obsidian v3: sculpted titanium silk ribbon over smoked obsidian matte field
            for y in 0..H {
                let ny = y as f32 / hf;
                for x in 0..W {
                    let nx = x as f32 / wf;
                    let d = dither(x, y);
                    let key = (1.0 - ((nx - 0.5) * 1.15).hypot(ny - 0.30).min(1.0)).powf(2.2);
                    let ribbon = (1.0
                        - ((ny - (0.56 + 0.08 * (nx * 3.8 - 0.6).sin())).abs() * 4.2).min(1.0))
                    .powf(2.8);
                    let r = 10.5 + key * 18.0 + ribbon * 28.0 + d;
                    let g = 11.5 + key * 20.0 + ribbon * 30.0 + d;
                    let b = 14.5 + key * 24.0 + ribbon * 36.0 + d;
                    img.put_pixel(x, y, Rgb([clamp_u8(r), clamp_u8(g), clamp_u8(b)]));
                }
            }
        }
    }

    static TMP_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
    let seq = TMP_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let tmp = dir.join(format!("{file_stem}.{}.{seq}.tmp.png", std::process::id()));
    img.save(&tmp)
        .map_err(|e| format!("Failed saving Quarz wallpaper: {e}"))?;
    std::fs::rename(&tmp, &path)
        .map_err(|e| format!("Failed committing Quarz wallpaper: {e}"))?;

    // Prune older fingerprinted wallpapers for this same custom theme so repeated studio edits don't bloat disk
    if pal.is_community {
        let same_prefix = format!("quarz-v4-community-{}-", pal.preset_id);
        let cur_name = format!("{file_stem}.png");
        if let Ok(entries) = std::fs::read_dir(&dir) {
            for ent in entries.flatten() {
                let n = ent.file_name().to_string_lossy().to_string();
                if n.starts_with(&same_prefix) && n != cur_name {
                    let _ = std::fs::remove_file(ent.path());
                }
            }
        }
    }
    Ok(path)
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

    let bak = settings_path.with_extension("json.veliq.bak");
    if !bak.exists() {
        let _ = std::fs::write(&bak, &raw);
    }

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

fn apply_palette_to_alacritty_file(config_path: &Path, pal: &ResolvedPalette) -> Result<(), String> {
    let raw = std::fs::read_to_string(config_path)
        .map_err(|e| format!("Failed reading {}: {e}", config_path.display()))?;
    let bak = config_path.with_extension("toml.veliq.bak");
    if !bak.exists() {
        let _ = std::fs::write(&bak, &raw);
    }
    let cleaned = strip_delimited_block(&raw, ALACRITTY_BEGIN, ALACRITTY_END);
    let block = format!(
        "\n{ALACRITTY_BEGIN}\n[colors.primary]\nbackground = \"{}\"\nforeground = \"{}\"\n[colors.cursor]\ncursor = \"{}\"\n{ALACRITTY_END}\n",
        pal.bg, pal.fg, pal.accent
    );
    let next = format!("{}{block}", cleaned.trim_end());
    let tmp = config_path.with_extension("toml.veliq.tmp");
    std::fs::write(&tmp, next).map_err(|e| format!("Write alacritty temp failed: {e}"))?;
    std::fs::rename(&tmp, config_path).map_err(|e| format!("Replace alacritty config failed: {e}"))?;
    Ok(())
}

fn strip_delimited_block(src: &str, begin: &str, end: &str) -> String {
    let mut out = String::with_capacity(src.len());
    let mut skipping = false;
    for line in src.lines() {
        if line.trim() == begin {
            skipping = true;
            continue;
        }
        if skipping {
            if line.trim() == end {
                skipping = false;
            }
            continue;
        }
        out.push_str(line);
        out.push('\n');
    }
    out
}

fn apply_palette_to_editor_file(settings_path: &Path, pal: &ResolvedPalette) -> Result<(), String> {
    let raw = std::fs::read_to_string(settings_path)
        .map_err(|e| format!("Failed reading {}: {e}", settings_path.display()))?;
    let stripped = strip_jsonc(&raw);
    let mut doc: Value = if stripped.trim().is_empty() {
        json!({})
    } else {
        serde_json::from_str(&stripped)
            .map_err(|e| format!("Invalid JSON in {}: {e}", settings_path.display()))?
    };
    let Some(obj) = doc.as_object_mut() else {
        return Err("Editor settings.json root is not an object.".to_string());
    };

    let bak = settings_path.with_extension("json.veliq.bak");
    if !bak.exists() {
        let _ = std::fs::write(&bak, &raw);
    }

    let custom = obj
        .entry("workbench.colorCustomizations")
        .or_insert_with(|| json!({}));
    if let Some(map) = custom.as_object_mut() {
        map.insert("titleBar.activeBackground".into(), json!(pal.bg));
        map.insert("titleBar.inactiveBackground".into(), json!(pal.bg));
        map.insert("titleBar.activeForeground".into(), json!(pal.fg));
        map.insert("titleBar.border".into(), json!(pal.border));
        map.insert("activityBar.background".into(), json!(pal.bg));
        map.insert("activityBar.activeBorder".into(), json!(pal.accent));
        map.insert("sideBar.background".into(), json!(pal.bg_elevated));
        map.insert("sideBar.border".into(), json!(pal.border));
        map.insert("statusBar.background".into(), json!(pal.bg));
        map.insert("statusBar.foreground".into(), json!(pal.fg));
        map.insert("statusBar.border".into(), json!(pal.border));
        map.insert("panel.border".into(), json!(pal.border));
        map.insert("focusBorder".into(), json!(pal.accent));
        map.insert("tab.activeBorderTop".into(), json!(pal.accent));
        map.insert("editorCursor.foreground".into(), json!(pal.accent));
        map.insert("badge.background".into(), json!(pal.accent));
        map.insert("badge.foreground".into(), json!(pal.accent_fg));
        map.insert("button.background".into(), json!(pal.accent));
        map.insert("button.foreground".into(), json!(pal.accent_fg));
        map.insert("terminal.background".into(), json!(pal.bg));
        map.insert("terminal.foreground".into(), json!(pal.fg));
    }

    let formatted = serde_json::to_string_pretty(&doc)
        .map_err(|e| format!("Failed serializing editor settings: {e}"))?;
    let tmp = settings_path.with_extension("json.veliq.tmp");
    std::fs::write(&tmp, formatted)
        .map_err(|e| format!("Failed writing temp editor settings: {e}"))?;
    std::fs::rename(&tmp, settings_path)
        .map_err(|e| format!("Failed replacing editor settings: {e}"))?;
    Ok(())
}

fn clear_veliq_keys_from_editor_file(settings_path: &Path) -> Result<bool, String> {
    let raw = std::fs::read_to_string(settings_path)
        .map_err(|e| format!("Failed reading {}: {e}", settings_path.display()))?;
    let stripped = strip_jsonc(&raw);
    let mut doc: Value = serde_json::from_str(&stripped)
        .map_err(|e| format!("Invalid JSON in {}: {e}", settings_path.display()))?;
    let Some(obj) = doc.as_object_mut() else {
        return Ok(false);
    };
    let mut changed = false;
    if let Some(custom) = obj
        .get_mut("workbench.colorCustomizations")
        .and_then(|v| v.as_object_mut())
    {
        for key in VELIQ_EDITOR_KEYS {
            if custom.remove(*key).is_some() {
                changed = true;
            }
        }
        if custom.is_empty() {
            obj.remove("workbench.colorCustomizations");
        }
    }
    if !changed {
        return Ok(false);
    }
    let formatted = serde_json::to_string_pretty(&doc)
        .map_err(|e| format!("Failed serializing editor settings: {e}"))?;
    let tmp = settings_path.with_extension("json.veliq.tmp");
    std::fs::write(&tmp, formatted)
        .map_err(|e| format!("Failed writing temp editor settings: {e}"))?;
    std::fs::rename(&tmp, settings_path)
        .map_err(|e| format!("Failed replacing editor settings: {e}"))?;
    Ok(true)
}

fn apply_palette_to_zed_file(settings_path: &Path, pal: &ResolvedPalette) -> Result<(), String> {
    let raw = std::fs::read_to_string(settings_path)
        .map_err(|e| format!("Failed reading {}: {e}", settings_path.display()))?;
    let stripped = strip_jsonc(&raw);
    let mut doc: Value = if stripped.trim().is_empty() {
        json!({})
    } else {
        serde_json::from_str(&stripped)
            .map_err(|e| format!("Invalid JSON in {}: {e}", settings_path.display()))?
    };
    let Some(obj) = doc.as_object_mut() else {
        return Err("Zed settings.json root is not an object.".to_string());
    };
    let bak = settings_path.with_extension("json.veliq.bak");
    if !bak.exists() {
        let _ = std::fs::write(&bak, &raw);
    }
    obj.insert(
        "experimental.theme_overrides".into(),
        json!({
            "background": pal.bg,
            "surface.background": pal.bg_elevated,
            "border": pal.border,
            "border.focused": pal.accent,
            "status_bar.background": pal.bg,
            "title_bar.background": pal.bg,
            "toolbar.background": pal.bg,
        }),
    );
    let formatted = serde_json::to_string_pretty(&doc)
        .map_err(|e| format!("Failed serializing Zed settings: {e}"))?;
    let tmp = settings_path.with_extension("json.veliq.tmp");
    std::fs::write(&tmp, formatted).map_err(|e| format!("Write Zed temp failed: {e}"))?;
    std::fs::rename(&tmp, settings_path).map_err(|e| format!("Replace Zed settings failed: {e}"))?;
    Ok(())
}

fn clear_zed_overrides(settings_path: &Path) -> Result<bool, String> {
    let raw = std::fs::read_to_string(settings_path)
        .map_err(|e| format!("Failed reading {}: {e}", settings_path.display()))?;
    let stripped = strip_jsonc(&raw);
    let mut doc: Value = serde_json::from_str(&stripped)
        .map_err(|e| format!("Invalid JSON in {}: {e}", settings_path.display()))?;
    let Some(obj) = doc.as_object_mut() else {
        return Ok(false);
    };
    if obj.remove("experimental.theme_overrides").is_none() {
        return Ok(false);
    }
    let formatted = serde_json::to_string_pretty(&doc)
        .map_err(|e| format!("Failed serializing Zed settings: {e}"))?;
    let tmp = settings_path.with_extension("json.veliq.tmp");
    std::fs::write(&tmp, formatted).map_err(|e| format!("Write Zed temp failed: {e}"))?;
    std::fs::rename(&tmp, settings_path).map_err(|e| format!("Replace Zed settings failed: {e}"))?;
    Ok(true)
}

#[cfg(windows)]
fn reg_read_dword(subkey: &str, name: &str) -> Option<u32> {
    use windows::core::PCWSTR;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER, KEY_READ, REG_DWORD,
        REG_VALUE_TYPE,
    };

    let sub_w: Vec<u16> = subkey.encode_utf16().chain(std::iter::once(0)).collect();
    let name_w: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
    let mut hkey = HKEY::default();
    let ok = unsafe {
        RegOpenKeyExW(HKEY_CURRENT_USER, PCWSTR(sub_w.as_ptr()), 0, KEY_READ, &mut hkey).is_ok()
    };
    if !ok {
        return None;
    }
    let mut val: u32 = 0;
    let mut size: u32 = std::mem::size_of::<u32>() as u32;
    let mut ty = REG_VALUE_TYPE(0);
    let read_ok = unsafe {
        RegQueryValueExW(
            hkey,
            PCWSTR(name_w.as_ptr()),
            None,
            Some(&mut ty),
            Some((&mut val as *mut u32).cast::<u8>()),
            Some(&mut size),
        )
        .is_ok()
    };
    unsafe {
        let _ = RegCloseKey(hkey);
    }
    if read_ok && ty == REG_DWORD {
        Some(val)
    } else {
        None
    }
}

#[cfg(windows)]
fn reg_read_binary(subkey: &str, name: &str) -> Option<Vec<u8>> {
    use windows::core::PCWSTR;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER, KEY_READ,
        REG_BINARY, REG_VALUE_TYPE,
    };

    let sub_w: Vec<u16> = subkey.encode_utf16().chain(std::iter::once(0)).collect();
    let name_w: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
    let mut hkey = HKEY::default();
    let ok = unsafe {
        RegOpenKeyExW(HKEY_CURRENT_USER, PCWSTR(sub_w.as_ptr()), 0, KEY_READ, &mut hkey).is_ok()
    };
    if !ok {
        return None;
    }
    let mut size: u32 = 0;
    let mut ty = REG_VALUE_TYPE(0);
    let probe_ok = unsafe {
        RegQueryValueExW(
            hkey,
            PCWSTR(name_w.as_ptr()),
            None,
            Some(&mut ty),
            None,
            Some(&mut size),
        )
        .is_ok()
    };
    if !probe_ok || ty != REG_BINARY || size == 0 || size > 256 {
        unsafe {
            let _ = RegCloseKey(hkey);
        }
        return None;
    }
    let mut buf = vec![0u8; size as usize];
    let read_ok = unsafe {
        RegQueryValueExW(
            hkey,
            PCWSTR(name_w.as_ptr()),
            None,
            Some(&mut ty),
            Some(buf.as_mut_ptr()),
            Some(&mut size),
        )
        .is_ok()
    };
    unsafe {
        let _ = RegCloseKey(hkey);
    }
    if read_ok {
        buf.truncate(size as usize);
        Some(buf)
    } else {
        None
    }
}

#[cfg(windows)]
fn reg_write_dword(subkey: &str, name: &str, value: u32) -> Result<(), String> {
    use windows::core::PCWSTR;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegCreateKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER, KEY_WRITE,
        REG_DWORD, REG_OPTION_NON_VOLATILE,
    };

    let sub_w: Vec<u16> = subkey.encode_utf16().chain(std::iter::once(0)).collect();
    let name_w: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
    let mut hkey = HKEY::default();
    unsafe {
        RegCreateKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(sub_w.as_ptr()),
            0,
            PCWSTR::null(),
            REG_OPTION_NON_VOLATILE,
            KEY_WRITE,
            None,
            &mut hkey,
            None,
        )
        .ok()
        .map_err(|e| format!("RegCreateKeyExW({subkey}): {e}"))?;
    }
    let bytes = value.to_le_bytes();
    let res = unsafe {
        RegSetValueExW(hkey, PCWSTR(name_w.as_ptr()), 0, REG_DWORD, Some(&bytes))
            .ok()
            .map_err(|e| format!("RegSetValueExW({name}): {e}"))
    };
    unsafe {
        let _ = RegCloseKey(hkey);
    }
    res
}

#[cfg(windows)]
fn reg_write_binary(subkey: &str, name: &str, data: &[u8]) -> Result<(), String> {
    use windows::core::PCWSTR;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegCreateKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER, KEY_WRITE,
        REG_BINARY, REG_OPTION_NON_VOLATILE,
    };

    let sub_w: Vec<u16> = subkey.encode_utf16().chain(std::iter::once(0)).collect();
    let name_w: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
    let mut hkey = HKEY::default();
    unsafe {
        RegCreateKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(sub_w.as_ptr()),
            0,
            PCWSTR::null(),
            REG_OPTION_NON_VOLATILE,
            KEY_WRITE,
            None,
            &mut hkey,
            None,
        )
        .ok()
        .map_err(|e| format!("RegCreateKeyExW({subkey}): {e}"))?;
    }
    let res = unsafe {
        RegSetValueExW(hkey, PCWSTR(name_w.as_ptr()), 0, REG_BINARY, Some(data))
            .ok()
            .map_err(|e| format!("RegSetValueExW({name}): {e}"))
    };
    unsafe {
        let _ = RegCloseKey(hkey);
    }
    res
}

#[cfg(windows)]
fn broadcast_theme_change(argb: Option<u32>) {
    use windows::Win32::Foundation::{LPARAM, WPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        SendMessageTimeoutW, HWND_BROADCAST, SMTO_ABORTIFHUNG, WM_SETTINGCHANGE,
    };
    const WM_DWMCOLORIZATIONCOLORCHANGED: u32 = 0x0320;

    let param: Vec<u16> = "ImmersiveColorSet"
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    let mut result: usize = 0;
    unsafe {
        let _ = SendMessageTimeoutW(
            HWND_BROADCAST,
            WM_SETTINGCHANGE,
            WPARAM(0),
            LPARAM(param.as_ptr() as isize),
            SMTO_ABORTIFHUNG,
            500,
            Some(&mut result),
        );
        if let Some(color) = argb {
            let _ = SendMessageTimeoutW(
                HWND_BROADCAST,
                WM_DWMCOLORIZATIONCOLORCHANGED,
                WPARAM(color as usize),
                LPARAM(1),
                SMTO_ABORTIFHUNG,
                400,
                Some(&mut result),
            );
        }
    }
}

#[cfg(windows)]
fn apply_windows_dwm_accent(rgb: (u8, u8, u8), app_data_dir: &Path) -> Result<(), String> {
    const DWM_KEY: &str = "Software\\Microsoft\\Windows\\DWM";
    const ACCENT_KEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Accent";
    const PERSONALIZE_KEY: &str =
        "Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize";

    let backup_path = app_data_dir.join("dwm_theme_backup.json");
    if !backup_path.exists() {
        let backup = DwmBackup {
            dwm_accent_color: reg_read_dword(DWM_KEY, "AccentColor"),
            dwm_colorization_color: reg_read_dword(DWM_KEY, "ColorizationColor"),
            dwm_color_prevalence: reg_read_dword(DWM_KEY, "ColorPrevalence"),
            explorer_accent_menu: reg_read_dword(ACCENT_KEY, "AccentColorMenu"),
            explorer_start_menu: reg_read_dword(ACCENT_KEY, "StartColorMenu"),
            explorer_accent_palette: reg_read_binary(ACCENT_KEY, "AccentPalette"),
            apps_use_light_theme: reg_read_dword(PERSONALIZE_KEY, "AppsUseLightTheme"),
            system_uses_light_theme: reg_read_dword(PERSONALIZE_KEY, "SystemUsesLightTheme"),
        };
        if let Ok(json_str) = serde_json::to_string_pretty(&backup) {
            let _ = std::fs::create_dir_all(app_data_dir);
            let _ = std::fs::write(&backup_path, json_str);
        }
    }

    // DWM AccentColor / AccentColorMenu use 0xAABBGGRR
    let abgr: u32 = 0xFF00_0000
        | ((rgb.2 as u32) << 16)
        | ((rgb.1 as u32) << 8)
        | (rgb.0 as u32);
    // DWM ColorizationColor uses 0xAARRGGBB
    let argb: u32 = 0xC400_0000
        | ((rgb.0 as u32) << 16)
        | ((rgb.1 as u32) << 8)
        | (rgb.2 as u32);
    let palette_blob = build_win11_accent_palette(rgb);

    reg_write_dword(DWM_KEY, "AccentColor", abgr)?;
    let _ = reg_write_dword(DWM_KEY, "ColorizationColor", argb);
    let _ = reg_write_dword(DWM_KEY, "ColorizationAfterglow", argb);
    reg_write_dword(DWM_KEY, "ColorPrevalence", 1)?;
    let _ = reg_write_dword(ACCENT_KEY, "AccentColorMenu", abgr);
    let _ = reg_write_dword(ACCENT_KEY, "StartColorMenu", abgr);
    let _ = reg_write_binary(ACCENT_KEY, "AccentPalette", &palette_blob);
    let _ = reg_write_dword(PERSONALIZE_KEY, "AppsUseLightTheme", 0);
    let _ = reg_write_dword(PERSONALIZE_KEY, "SystemUsesLightTheme", 0);
    broadcast_theme_change(Some(argb));
    Ok(())
}

#[cfg(windows)]
fn restore_windows_dwm_accent(app_data_dir: &Path) -> Result<bool, String> {
    const DWM_KEY: &str = "Software\\Microsoft\\Windows\\DWM";
    const ACCENT_KEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Accent";
    const PERSONALIZE_KEY: &str =
        "Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize";

    let backup_path = app_data_dir.join("dwm_theme_backup.json");
    if !backup_path.is_file() {
        return Ok(false);
    }
    let raw = std::fs::read_to_string(&backup_path)
        .map_err(|e| format!("Failed reading DWM backup: {e}"))?;
    let backup: DwmBackup =
        serde_json::from_str(&raw).map_err(|e| format!("Invalid DWM backup: {e}"))?;

    if let Some(v) = backup.dwm_accent_color {
        let _ = reg_write_dword(DWM_KEY, "AccentColor", v);
    }
    if let Some(v) = backup.dwm_colorization_color {
        let _ = reg_write_dword(DWM_KEY, "ColorizationColor", v);
        let _ = reg_write_dword(DWM_KEY, "ColorizationAfterglow", v);
    }
    if let Some(v) = backup.dwm_color_prevalence {
        let _ = reg_write_dword(DWM_KEY, "ColorPrevalence", v);
    }
    if let Some(v) = backup.explorer_accent_menu {
        let _ = reg_write_dword(ACCENT_KEY, "AccentColorMenu", v);
    }
    if let Some(v) = backup.explorer_start_menu {
        let _ = reg_write_dword(ACCENT_KEY, "StartColorMenu", v);
    }
    if let Some(ref bytes) = backup.explorer_accent_palette {
        let _ = reg_write_binary(ACCENT_KEY, "AccentPalette", bytes);
    }
    if let Some(v) = backup.apps_use_light_theme {
        let _ = reg_write_dword(PERSONALIZE_KEY, "AppsUseLightTheme", v);
    }
    if let Some(v) = backup.system_uses_light_theme {
        let _ = reg_write_dword(PERSONALIZE_KEY, "SystemUsesLightTheme", v);
    }
    broadcast_theme_change(backup.dwm_colorization_color);
    let _ = std::fs::remove_file(&backup_path);
    Ok(true)
}

#[cfg(windows)]
fn get_current_wallpaper_path() -> Option<String> {
    use std::ffi::c_void;
    use windows::Win32::UI::WindowsAndMessaging::{
        SystemParametersInfoW, SPI_GETDESKWALLPAPER, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS,
    };
    let mut buf = [0u16; 1024];
    let ok = unsafe {
        SystemParametersInfoW(
            SPI_GETDESKWALLPAPER,
            buf.len() as u32,
            Some(buf.as_mut_ptr() as *mut c_void),
            SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
        )
        .is_ok()
    };
    if !ok {
        return None;
    }
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    let s = String::from_utf16_lossy(&buf[..len]);
    if s.trim().is_empty() {
        None
    } else {
        Some(s)
    }
}

#[cfg(windows)]
fn set_windows_wallpaper(path: &Path) -> Result<(), String> {
    use std::ffi::c_void;
    use windows::Win32::UI::WindowsAndMessaging::{
        SystemParametersInfoW, SPIF_SENDCHANGE, SPIF_UPDATEINIFILE, SPI_SETDESKWALLPAPER,
    };
    let wide: Vec<u16> = path
        .to_string_lossy()
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    unsafe {
        SystemParametersInfoW(
            SPI_SETDESKWALLPAPER,
            0,
            Some(wide.as_ptr() as *mut c_void),
            SPIF_UPDATEINIFILE | SPIF_SENDCHANGE,
        )
        .map_err(|e| format!("SystemParametersInfoW(SPI_SETDESKWALLPAPER): {e}"))
    }
}

#[cfg(windows)]
fn apply_quarz_wallpaper(pal: &ResolvedPalette, app_data_dir: &Path) -> Result<(), String> {
    let backup_path = app_data_dir.join("wallpaper_backup.json");
    if !backup_path.exists() {
        if let Some(orig) = get_current_wallpaper_path() {
            let backup = WallpaperBackup {
                original_path: orig,
            };
            if let Ok(json_str) = serde_json::to_string_pretty(&backup) {
                let _ = std::fs::create_dir_all(app_data_dir);
                let _ = std::fs::write(&backup_path, json_str);
            }
        }
    }
    let png_path = ensure_quarz_wallpaper_png(pal, app_data_dir)?;
    set_windows_wallpaper(&png_path)
}

#[cfg(windows)]
fn restore_windows_wallpaper(app_data_dir: &Path) -> Result<bool, String> {
    let backup_path = app_data_dir.join("wallpaper_backup.json");
    if !backup_path.is_file() {
        return Ok(false);
    }
    let raw = std::fs::read_to_string(&backup_path)
        .map_err(|e| format!("Read wallpaper backup failed: {e}"))?;
    let backup: WallpaperBackup =
        serde_json::from_str(&raw).map_err(|e| format!("Parse wallpaper backup failed: {e}"))?;
    let orig = PathBuf::from(&backup.original_path);
    if orig.is_file() {
        let _ = set_windows_wallpaper(&orig);
    }
    let _ = std::fs::remove_file(&backup_path);
    Ok(true)
}

fn load_sync_state(app_data_dir: &Path) -> SyncStateRecord {
    let p = app_data_dir.join("theme_sync_state.json");
    std::fs::read_to_string(p)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_sync_state(app_data_dir: &Path, rec: &SyncStateRecord) {
    let p = app_data_dir.join("theme_sync_state.json");
    if let Ok(s) = serde_json::to_string_pretty(rec) {
        let _ = std::fs::create_dir_all(app_data_dir);
        let _ = std::fs::write(p, s);
    }
}

pub fn get_global_theme_status(app_data_dir: &Path) -> GlobalThemeStatus {
    let mut detected_terminals: Vec<String> = find_windows_terminal_configs()
        .into_iter()
        .map(|(l, _)| l.to_string())
        .collect();
    if find_alacritty_config().is_some() {
        detected_terminals.push("Alacritty".to_string());
    }

    let mut detected_editors: Vec<String> = find_vscode_family_configs()
        .into_iter()
        .map(|(l, _)| l.to_string())
        .collect();
    if find_zed_config().is_some() {
        detected_editors.push("Zed".to_string());
    }

    let has_backup = app_data_dir.join("dwm_theme_backup.json").is_file()
        || app_data_dir.join("wallpaper_backup.json").is_file()
        || find_windows_terminal_configs()
            .iter()
            .any(|(_, p)| p.with_extension("json.veliq.bak").is_file())
        || find_alacritty_config()
            .map(|p| p.with_extension("toml.veliq.bak").is_file())
            .unwrap_or(false)
        || find_vscode_family_configs()
            .iter()
            .any(|(_, p)| p.with_extension("json.veliq.bak").is_file())
        || find_zed_config()
            .map(|p| p.with_extension("json.veliq.bak").is_file())
            .unwrap_or(false);

    let state = load_sync_state(app_data_dir);
    GlobalThemeStatus {
        windows_dwm_available: cfg!(windows),
        wallpaper_available: cfg!(windows),
        windhawk_detected: crate::integrations::community_themes::detect_windhawk_installed(),
        detected_terminals,
        detected_editors,
        has_backup,
        last_synced_preset: state.last_synced_preset,
        last_synced_targets: state.last_synced_targets,
    }
}

pub fn sync_external_themes(preset_id: &str) -> Result<ThemeSyncReport, String> {
    let pal = palette_for_preset(preset_id);
    let configs = find_windows_terminal_configs();
    if configs.is_empty() {
        return Ok(ThemeSyncReport {
            preset_id: preset_id.to_string(),
            scheme_name: pal.scheme_name.to_string(),
            synced_apps: Vec::new(),
            message: "Windows Terminal settings.json not found on this machine.".to_string(),
        });
    }

    let mut synced = Vec::new();
    let mut errors = Vec::new();
    for (label, path) in configs {
        match apply_scheme_to_terminal_file(&path, pal.scheme_name, &pal.terminal_scheme) {
            Ok(()) => synced.push(label.to_string()),
            Err(e) => errors.push(format!("{label}: {e}")),
        }
    }

    if synced.is_empty() {
        return Err(errors.join(" | "));
    }

    Ok(ThemeSyncReport {
        preset_id: preset_id.to_string(),
        scheme_name: pal.scheme_name.to_string(),
        synced_apps: synced.clone(),
        message: format!(
            "Synced \"{}\" to {} (backup saved).",
            pal.scheme_name,
            synced.join(", ")
        ),
    })
}

pub fn sync_global_themes(
    preset_id: &str,
    opts: &GlobalThemeSyncOptions,
    app_data_dir: &Path,
) -> Result<ThemeSyncReport, String> {
    let pal = resolve_palette(preset_id, app_data_dir);
    let mut synced = Vec::new();
    let mut errors = Vec::new();

    if opts.windows_accent {
        #[cfg(windows)]
        match apply_windows_dwm_accent(pal.dwm_rgb, app_data_dir) {
            Ok(()) => {
                crate::integrations::windhawk_engine::sync_classic_win32_colors(pal.dwm_rgb);
                let _ = crate::integrations::windhawk_engine::apply_themed_folder_icons(
                    app_data_dir,
                    &pal.preset_id,
                    &pal.bg,
                    pal.dwm_rgb,
                );
                synced.push("Windows 11 DWM + AccentPalette + Folder Icons".to_string());
            }
            Err(e) => errors.push(format!("Windows DWM: {e}")),
        }
    }

    if opts.wallpaper {
        #[cfg(windows)]
        match apply_quarz_wallpaper(&pal, app_data_dir) {
            Ok(()) => synced.push("Wallpaper (Quarz QHD)".to_string()),
            Err(e) => errors.push(format!("Wallpaper: {e}")),
        }
    }

    if opts.terminal {
        for (label, path) in find_windows_terminal_configs() {
            match apply_scheme_to_terminal_file(&path, &pal.scheme_name, &pal.terminal_scheme) {
                Ok(()) => synced.push(label.to_string()),
                Err(e) => errors.push(format!("{label}: {e}")),
            }
        }
        if let Some(alacritty_path) = find_alacritty_config() {
            match apply_palette_to_alacritty_file(&alacritty_path, &pal) {
                Ok(()) => synced.push("Alacritty".to_string()),
                Err(e) => errors.push(format!("Alacritty: {e}")),
            }
        }
    }

    if opts.editors {
        for (label, path) in find_vscode_family_configs() {
            match apply_palette_to_editor_file(&path, &pal) {
                Ok(()) => synced.push(label.to_string()),
                Err(e) => errors.push(format!("{label}: {e}")),
            }
        }
        if let Some(zed_path) = find_zed_config() {
            match apply_palette_to_zed_file(&zed_path, &pal) {
                Ok(()) => synced.push("Zed".to_string()),
                Err(e) => errors.push(format!("Zed: {e}")),
            }
        }
    }

    if opts.windhawk_bridge {
        let wh_pal = crate::integrations::windhawk_engine::WindhawkThemePalette {
            scheme_name: &pal.scheme_name,
            bg: &pal.bg,
            bg_elevated: &pal.bg_elevated,
            border: &pal.border,
            fg: &pal.fg,
            accent: &pal.accent,
            dwm_rgb: pal.dwm_rgb,
        };
        match crate::integrations::windhawk_engine::write_windhawk_theme_bundle(
            app_data_dir,
            &wh_pal,
        ) {
            Ok(_) => synced.push("Windhawk XAML Bundle (Explorer + Start + Notif)".to_string()),
            Err(e) => errors.push(format!("Windhawk Bridge: {e}")),
        }
    }

    // Always synchronize live native Win11 DWM active window border + caption + text palette
    crate::windows::tiler::set_border_palette(crate::windows::tiler::BorderPalette {
        active_rgb: parse_hex_rgb(&pal.accent),
        inactive_rgb: parse_hex_rgb(&pal.border),
        caption_rgb: parse_hex_rgb(&pal.bg),
        text_rgb: parse_hex_rgb(&pal.fg),
    });

    if opts.browser {
        let (b_synced, b_errs) = crate::integrations::dotfiles::sync_chromium_browser_themes(pal.dwm_rgb);
        synced.extend(b_synced);
        errors.extend(b_errs);
    }

    if opts.starship {
        match crate::integrations::dotfiles::sync_starship_prompt_theme(
            &pal.scheme_name,
            &pal.accent,
            &pal.secondary,
            &pal.fg,
        ) {
            Ok(_) => synced.push("Starship Prompt".to_string()),
            Err(e) => errors.push(format!("Starship: {e}")),
        }
    }

    if synced.is_empty() && !errors.is_empty() {
        return Err(errors.join(" | "));
    }

    if !synced.is_empty() {
        save_sync_state(
            app_data_dir,
            &SyncStateRecord {
                last_synced_preset: Some(pal.preset_id.clone()),
                last_synced_targets: synced.clone(),
            },
        );
    }

    let message = if synced.is_empty() {
        "No matching external targets enabled or installed.".to_string()
    } else {
        format!("Synced \"{}\" -> {}", pal.scheme_name, synced.join(", "))
    };

    Ok(ThemeSyncReport {
        preset_id: pal.preset_id,
        scheme_name: pal.scheme_name,
        synced_apps: synced,
        message,
    })
}

pub fn apply_border_palette_for_preset(preset_id: &str, app_data_dir: &Path) {
    let pal = resolve_palette(preset_id, app_data_dir);
    crate::windows::tiler::set_border_palette(crate::windows::tiler::BorderPalette {
        active_rgb: parse_hex_rgb(&pal.accent),
        inactive_rgb: parse_hex_rgb(&pal.border),
        caption_rgb: parse_hex_rgb(&pal.bg),
        text_rgb: parse_hex_rgb(&pal.fg),
    });
}

pub fn write_windhawk_bundle_for_preset(
    preset_id: &str,
    app_data_dir: &Path,
) -> Result<PathBuf, String> {
    let pal = resolve_palette(preset_id, app_data_dir);
    let wh_pal = crate::integrations::windhawk_engine::WindhawkThemePalette {
        scheme_name: &pal.scheme_name,
        bg: &pal.bg,
        bg_elevated: &pal.bg_elevated,
        border: &pal.border,
        fg: &pal.fg,
        accent: &pal.accent,
        dwm_rgb: pal.dwm_rgb,
    };
    crate::integrations::windhawk_engine::write_windhawk_theme_bundle(app_data_dir, &wh_pal)
}

pub fn restore_global_themes(app_data_dir: &Path) -> Result<ThemeSyncReport, String> {
    let mut restored = Vec::new();

    #[cfg(windows)]
    if let Ok(true) = restore_windows_dwm_accent(app_data_dir) {
        restored.push("Windows 11 DWM".to_string());
    }
    if crate::integrations::windhawk_engine::restore_themed_folder_icons() > 0 {
        restored.push("Folder Icons".to_string());
    }

    #[cfg(windows)]
    if let Ok(true) = restore_windows_wallpaper(app_data_dir) {
        restored.push("Wallpaper".to_string());
    }

    for (label, path) in find_windows_terminal_configs() {
        let bak = path.with_extension("json.veliq.bak");
        if bak.is_file() {
            if let Ok(raw) = std::fs::read_to_string(&bak) {
                if std::fs::write(&path, raw).is_ok() {
                    let _ = std::fs::remove_file(&bak);
                    restored.push(label.to_string());
                }
            }
        }
    }

    if let Some(alacritty_path) = find_alacritty_config() {
        if let Ok(raw) = std::fs::read_to_string(&alacritty_path) {
            if raw.contains(ALACRITTY_BEGIN) {
                let cleaned = strip_delimited_block(&raw, ALACRITTY_BEGIN, ALACRITTY_END);
                if std::fs::write(&alacritty_path, cleaned).is_ok() {
                    let _ = std::fs::remove_file(alacritty_path.with_extension("toml.veliq.bak"));
                    restored.push("Alacritty".to_string());
                }
            }
        }
    }

    for (label, path) in find_vscode_family_configs() {
        if let Ok(true) = clear_veliq_keys_from_editor_file(&path) {
            let _ = std::fs::remove_file(path.with_extension("json.veliq.bak"));
            restored.push(label.to_string());
        }
    }

    if let Some(zed_path) = find_zed_config() {
        if let Ok(true) = clear_zed_overrides(&zed_path) {
            let _ = std::fs::remove_file(zed_path.with_extension("json.veliq.bak"));
            restored.push("Zed".to_string());
        }
    }

    restored.extend(crate::integrations::dotfiles::restore_chromium_browser_themes());
    if crate::integrations::dotfiles::restore_starship_prompt_theme() {
        restored.push("Starship Prompt".to_string());
    }

    let _ = std::fs::remove_file(app_data_dir.join("theme_sync_state.json"));

    let message = if restored.is_empty() {
        "No Veliq global theme overrides to restore.".to_string()
    } else {
        format!("Restored original theme on {}", restored.join(", "))
    };

    Ok(ThemeSyncReport {
        preset_id: "restored".to_string(),
        scheme_name: "Original".to_string(),
        synced_apps: restored,
        message,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_32_byte_win11_accent_palette() {
        let blob = build_win11_accent_palette((208, 128, 48));
        assert_eq!(blob.len(), 32);
        // Base entry at index 3 (bytes 12..15)
        assert_eq!(blob[12], 208);
        assert_eq!(blob[13], 128);
        assert_eq!(blob[14], 48);
        // Light3 should be brighter than Base; Dark3 darker than Base
        assert!(blob[0] > blob[12]);
        assert!(blob[24] < blob[12]);
    }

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
    fn upserts_and_restores_terminal_and_editor_files() {
        let dir = std::env::temp_dir().join(format!(
            "veliq-theme-sync-v2-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("settings.json");
        std::fs::write(&file, r#"{"profiles":{"defaults":{}},"schemes":[]}"#).unwrap();

        let pal = resolve_palette("nixie-tube", &dir);
        apply_scheme_to_terminal_file(&file, &pal.scheme_name, &pal.terminal_scheme).unwrap();
        let saved: Value =
            serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        assert_eq!(saved["profiles"]["defaults"]["colorScheme"], "VELIQ Amber Nixie");

        let community_pal = resolve_palette("tokyo-night", &dir);
        assert!(community_pal.is_community);
        assert_eq!(community_pal.scheme_name, "VELIQ Tokyo Night");

        let ed_file = dir.join("editor.json");
        std::fs::write(&ed_file, r#"{"editor.fontSize": 14}"#).unwrap();
        apply_palette_to_editor_file(&ed_file, &pal).unwrap();
        assert!(clear_veliq_keys_from_editor_file(&ed_file).unwrap());
        let ed_restored: Value =
            serde_json::from_str(&std::fs::read_to_string(&ed_file).unwrap()).unwrap();
        assert!(ed_restored.get("workbench.colorCustomizations").is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
