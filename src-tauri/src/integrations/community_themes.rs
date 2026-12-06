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
    /// Procedural wallpaper art preset:
    /// "auto" | "ridges" | "aurora" | "waves" | "orbital" | "dunes" | "sakura" | "minimal"
    #[serde(default)]
    pub wallpaper_style: Option<String>,
    /// Optional local path to a custom PNG/JPG/WEBP wallpaper image bundled or chosen by user.
    #[serde(default)]
    pub wallpaper_image: Option<String>,
}

/// Minimal / ergonomic JSON schema so community creators can share themes in 5-8 lines
/// OR export a full `CommunityThemeManifest`.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FlexibleThemeInput {
    pub id: String,
    pub name: String,
    pub author: Option<String>,
    pub version: Option<String>,
    pub badge: Option<String>,
    pub tagline: Option<String>,
    pub bg_hex: Option<String>,
    pub bg_elevated_hex: Option<String>,
    pub border_hex: Option<String>,
    pub fg_hex: Option<String>,
    pub accent_hex: Option<String>,
    pub secondary_hex: Option<String>,
    pub accent_fg_hex: Option<String>,
    pub swatches: Option<[String; 3]>,
    pub dwm_rgb: Option<[u8; 3]>,
    pub bar_radius: Option<u32>,
    pub surface_radius: Option<u32>,
    pub topbar_radius: Option<u32>,
    pub opacity: Option<u8>,
    pub wallpaper_style: Option<String>,
    pub wallpaper_image: Option<String>,
    pub tokens: Option<CommunityThemeTokens>,
}

fn default_author() -> String {
    "Community".to_string()
}

fn default_version() -> String {
    "1.0.0".to_string()
}

fn default_badge() -> String {
    "CUSTOM".to_string()
}

fn default_accent_fg() -> String {
    "#0B0C0E".to_string()
}

fn parse_hex_tuple(hex: &str, fallback: (u8, u8, u8)) -> (u8, u8, u8) {
    let h = hex.trim().trim_start_matches('#');
    if h.is_ascii() && h.len() == 6 {
        if let (Ok(r), Ok(g), Ok(b)) = (
            u8::from_str_radix(&h[0..2], 16),
            u8::from_str_radix(&h[2..4], 16),
            u8::from_str_radix(&h[4..6], 16),
        ) {
            return (r, g, b);
        }
    }
    fallback
}

fn sanitize_single_line(s: &str, max_len: usize) -> String {
    s.chars()
        .filter(|c| !matches!(c, '\r' | '\n' | '\0') && !c.is_control())
        .take(max_len)
        .collect::<String>()
        .trim()
        .to_string()
}

fn sanitize_hex_color(raw: &str, fallback: &str) -> String {
    let h = raw.trim().trim_start_matches('#');
    if h.is_ascii() && h.len() == 6 && h.chars().all(|c| c.is_ascii_hexdigit()) {
        format!("#{}", h.to_ascii_uppercase())
    } else {
        fallback.to_string()
    }
}

fn sanitize_wallpaper_image(raw: Option<String>) -> Option<String> {
    let s = raw.map(|v| sanitize_single_line(&v, 400)).unwrap_or_default();
    if s.is_empty() || s.starts_with("\\\\") || s.starts_with("//") {
        return None;
    }
    let ext = Path::new(&s)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    if matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp" | "bmp") {
        Some(s)
    } else {
        None
    }
}

fn sanitize_manifest_fields(m: &mut CommunityThemeManifest) {
    m.name = sanitize_single_line(&m.name, 64);
    m.author = sanitize_single_line(&m.author, 48);
    m.version = sanitize_single_line(&m.version, 24);
    m.badge = sanitize_single_line(&m.badge, 16).to_uppercase();
    m.tagline = sanitize_single_line(&m.tagline, 140);
    m.bg_hex = sanitize_hex_color(&m.bg_hex, "#161822");
    m.bg_elevated_hex = sanitize_hex_color(&m.bg_elevated_hex, "#1E2130");
    m.border_hex = sanitize_hex_color(&m.border_hex, "#2F3549");
    m.fg_hex = sanitize_hex_color(&m.fg_hex, "#ECEFF6");
    m.accent_hex = sanitize_hex_color(&m.accent_hex, "#7AA2F7");
    m.accent_fg_hex = sanitize_hex_color(&m.accent_fg_hex, "#0B0C0E");
    m.swatches = [
        sanitize_hex_color(&m.swatches[0], &m.bg_elevated_hex),
        sanitize_hex_color(&m.swatches[1], &m.accent_hex),
        sanitize_hex_color(&m.swatches[2], &m.accent_hex),
    ];
    m.tokens.text = sanitize_single_line(&m.tokens.text, 64);
    m.tokens.text_muted = sanitize_single_line(&m.tokens.text_muted, 64);
    m.tokens.accent = sanitize_hex_color(&m.tokens.accent, &m.accent_hex);
    m.tokens.clock_color = sanitize_hex_color(&m.tokens.clock_color, &m.accent_hex);
    m.tokens.bar_bg = sanitize_single_line(&m.tokens.bar_bg, 220);
    m.tokens.surface_bg = sanitize_single_line(&m.tokens.surface_bg, 220);
    m.tokens.surface_elevated = sanitize_single_line(&m.tokens.surface_elevated, 120);
    m.tokens.border = sanitize_single_line(&m.tokens.border, 120);
    m.wallpaper_style = m
        .wallpaper_style
        .as_deref()
        .map(|s| sanitize_single_line(s, 24).to_ascii_lowercase())
        .filter(|s| {
            matches!(
                s.as_str(),
                "auto" | "ridges" | "aurora" | "waves" | "orbital" | "dunes" | "sakura" | "minimal"
            )
        });
    m.wallpaper_image = sanitize_wallpaper_image(m.wallpaper_image.take());
}

fn fmt_hex(rgb: (u8, u8, u8)) -> String {
    format!("#{:02X}{:02X}{:02X}", rgb.0, rgb.1, rgb.2)
}

fn shift_rgb(rgb: (u8, u8, u8), delta: i16) -> (u8, u8, u8) {
    let apply = |v: u8| -> u8 { (v as i16 + delta).clamp(0, 255) as u8 };
    (apply(rgb.0), apply(rgb.1), apply(rgb.2))
}

fn blend_rgb(a: (u8, u8, u8), b: (u8, u8, u8), t: f32) -> (u8, u8, u8) {
    let lerp = |x: u8, y: u8| -> u8 {
        ((x as f32) * (1.0 - t) + (y as f32) * t)
            .round()
            .clamp(0.0, 255.0) as u8
    };
    (lerp(a.0, b.0), lerp(a.1, b.1), lerp(a.2, b.2))
}

fn luminance(rgb: (u8, u8, u8)) -> f32 {
    0.299 * (rgb.0 as f32) + 0.587 * (rgb.1 as f32) + 0.114 * (rgb.2 as f32)
}

fn build_manifest_from_flexible(input: FlexibleThemeInput) -> Result<CommunityThemeManifest, String> {
    let id = sanitize_theme_id(&input.id);
    if id.is_empty() || input.name.trim().is_empty() {
        return Err("Theme manifest requires non-empty `id` and `name`.".to_string());
    }

    let bg_hex = input
        .bg_hex
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "#161822".to_string());
    let accent_hex = input
        .accent_hex
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "#7AA2F7".to_string());

    let bg_rgb = parse_hex_tuple(&bg_hex, (22, 24, 34));
    let acc_rgb = parse_hex_tuple(&accent_hex, (122, 162, 247));
    let bg_elev_rgb = input
        .bg_elevated_hex
        .as_deref()
        .map(|h| parse_hex_tuple(h, shift_rgb(bg_rgb, 11)))
        .unwrap_or_else(|| shift_rgb(bg_rgb, 11));
    let border_rgb = input
        .border_hex
        .as_deref()
        .map(|h| parse_hex_tuple(h, blend_rgb(bg_elev_rgb, acc_rgb, 0.28)))
        .unwrap_or_else(|| blend_rgb(bg_elev_rgb, acc_rgb, 0.28));

    let bg_elevated_hex = input
        .bg_elevated_hex
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| fmt_hex(bg_elev_rgb));
    let border_hex = input
        .border_hex
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| fmt_hex(border_rgb));
    let fg_hex = input
        .fg_hex
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| {
            if luminance(bg_rgb) > 145.0 {
                "#181A20".to_string()
            } else {
                "#ECEFF6".to_string()
            }
        });
    let fg_rgb = parse_hex_tuple(&fg_hex, (236, 239, 246));
    let accent_fg_hex = input
        .accent_fg_hex
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| {
            if luminance(acc_rgb) > 132.0 {
                "#101218".to_string()
            } else {
                "#F8FAFC".to_string()
            }
        });

    let secondary_hex = input
        .secondary_hex
        .filter(|s| !s.trim().is_empty())
        .or_else(|| input.swatches.as_ref().map(|s| s[2].clone()))
        .unwrap_or_else(|| fmt_hex(blend_rgb(acc_rgb, (255, 255, 255), 0.28)));

    let swatches = input.swatches.unwrap_or_else(|| {
        [
            bg_elevated_hex.clone(),
            accent_hex.clone(),
            secondary_hex.clone(),
        ]
    });
    let dwm_rgb = input.dwm_rgb.unwrap_or([acc_rgb.0, acc_rgb.1, acc_rgb.2]);

    let alpha_top = (input.opacity.unwrap_or(96).clamp(72, 100) as f32) / 100.0;
    let alpha_bot = (alpha_top + 0.02).min(0.99);
    let bar_radius = input.bar_radius.unwrap_or(14).min(28);
    let surface_radius = input.surface_radius.unwrap_or(14).min(28);
    let topbar_radius = input.topbar_radius.unwrap_or(999);

    let tokens = input.tokens.unwrap_or_else(|| CommunityThemeTokens {
        bar_bg: format!(
            "linear-gradient(180deg, rgba({}, {}, {}, {:.2}) 0%, rgba({}, {}, {}, {:.2}) 100%)",
            bg_elev_rgb.0,
            bg_elev_rgb.1,
            bg_elev_rgb.2,
            alpha_top,
            bg_rgb.0,
            bg_rgb.1,
            bg_rgb.2,
            alpha_bot
        ),
        surface_bg: format!(
            "linear-gradient(180deg, rgba({}, {}, {}, {:.2}) 0%, rgba({}, {}, {}, {:.2}) 100%)",
            bg_elev_rgb.0,
            bg_elev_rgb.1,
            bg_elev_rgb.2,
            (alpha_top + 0.01).min(0.99),
            shift_rgb(bg_rgb, -5).0,
            shift_rgb(bg_rgb, -5).1,
            shift_rgb(bg_rgb, -5).2,
            0.99
        ),
        surface_elevated: format!("rgba({}, {}, {}, 0.08)", acc_rgb.0, acc_rgb.1, acc_rgb.2),
        border: format!("1px solid rgba({}, {}, {}, 0.24)", acc_rgb.0, acc_rgb.1, acc_rgb.2),
        text: fg_hex.clone(),
        text_muted: format!("rgba({}, {}, {}, 0.65)", fg_rgb.0, fg_rgb.1, fg_rgb.2),
        accent: accent_hex.clone(),
        clock_color: accent_hex.clone(),
        bar_radius,
        surface_radius,
        topbar_radius,
    });

    let mut manifest = CommunityThemeManifest {
        id,
        name: sanitize_single_line(&input.name, 64),
        author: input.author.filter(|s| !s.trim().is_empty()).unwrap_or_else(default_author),
        version: input.version.filter(|s| !s.trim().is_empty()).unwrap_or_else(default_version),
        badge: input
            .badge
            .filter(|s| !s.trim().is_empty())
            .map(|s| s.trim().to_uppercase())
            .unwrap_or_else(default_badge),
        tagline: input
            .tagline
            .unwrap_or_else(|| "Custom community theme".to_string()),
        built_in: false,
        swatches,
        dwm_rgb,
        tokens,
        bg_hex,
        bg_elevated_hex,
        border_hex,
        fg_hex,
        accent_hex,
        accent_fg_hex,
        wallpaper_style: input.wallpaper_style.filter(|s| !s.trim().is_empty()),
        wallpaper_image: input.wallpaper_image.filter(|s| !s.trim().is_empty()),
    };
    sanitize_manifest_fields(&mut manifest);
    Ok(manifest)
}

pub fn builtin_community_themes() -> Vec<CommunityThemeManifest> {
    vec![
        CommunityThemeManifest {
            id: "catppuccin-mocha".into(),
            name: "Catppuccin Mocha".into(),
            author: "Community".into(),
            version: "1.0.0".into(),
            badge: "PASTEL".into(),
            tagline: "Warm espresso dark · mauve accent & soft orbital bloom".into(),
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
            wallpaper_style: Some("orbital".into()),
            wallpaper_image: None,
        },
        CommunityThemeManifest {
            id: "tokyo-night".into(),
            name: "Tokyo Night".into(),
            author: "Community".into(),
            version: "1.0.0".into(),
            badge: "MIDNIGHT".into(),
            tagline: "Deep midnight navy · cobalt silk aurora & crisp cyan".into(),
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
            wallpaper_style: Some("aurora".into()),
            wallpaper_image: None,
        },
        CommunityThemeManifest {
            id: "gruvbox-matte".into(),
            name: "Gruvbox Matte".into(),
            author: "Community".into(),
            version: "1.0.0".into(),
            badge: "RETRO".into(),
            tagline: "Warm roasted charcoal · ochre sunset ridges & sage".into(),
            built_in: true,
            swatches: ["#282828".into(), "#FABD2F".into(), "#98971A".into()],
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
            wallpaper_style: Some("ridges".into()),
            wallpaper_image: None,
        },
        CommunityThemeManifest {
            id: "nord-polar".into(),
            name: "Nord Polar".into(),
            author: "Community".into(),
            version: "1.0.0".into(),
            badge: "ARCTIC".into(),
            tagline: "Calm polar slate · frost aurora & Nordic fjord peaks".into(),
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
            wallpaper_style: Some("ridges".into()),
            wallpaper_image: None,
        },
        CommunityThemeManifest {
            id: "everforest-deep".into(),
            name: "Everforest Deep".into(),
            author: "Community".into(),
            version: "1.0.0".into(),
            badge: "FOREST".into(),
            tagline: "Misty pine slate · soft moss green & warm parchment".into(),
            built_in: true,
            swatches: ["#272E33".into(), "#A7C080".into(), "#83C092".into()],
            dwm_rgb: [132, 166, 102],
            tokens: CommunityThemeTokens {
                bar_bg: "linear-gradient(180deg, rgba(39, 46, 51, 0.96) 0%, rgba(30, 35, 38, 0.99) 100%)".into(),
                surface_bg: "linear-gradient(180deg, rgba(35, 42, 46, 0.98) 0%, rgba(25, 30, 33, 0.99) 100%)".into(),
                surface_elevated: "rgba(167, 192, 128, 0.07)".into(),
                border: "1px solid rgba(167, 192, 128, 0.22)".into(),
                text: "#D3C6AA".into(),
                text_muted: "rgba(211, 198, 170, 0.62)".into(),
                accent: "#A7C080".into(),
                clock_color: "#A7C080".into(),
                bar_radius: 12,
                surface_radius: 12,
                topbar_radius: 16,
            },
            bg_hex: "#1E2326".into(),
            bg_elevated_hex: "#272E33".into(),
            border_hex: "#384B55".into(),
            fg_hex: "#D3C6AA".into(),
            accent_hex: "#A7C080".into(),
            accent_fg_hex: "#1E2326".into(),
            wallpaper_style: Some("ridges".into()),
            wallpaper_image: None,
        },
        CommunityThemeManifest {
            id: "rose-pine".into(),
            name: "Rosé Pine Moon".into(),
            author: "Community".into(),
            version: "1.0.0".into(),
            badge: "BLOOM".into(),
            tagline: "Velvet plum dusk · rose-gold crescent & iris mist".into(),
            built_in: true,
            swatches: ["#232136".into(), "#EA9A97".into(), "#C4A7E7".into()],
            dwm_rgb: [216, 146, 146],
            tokens: CommunityThemeTokens {
                bar_bg: "linear-gradient(180deg, rgba(35, 33, 54, 0.96) 0%, rgba(25, 23, 36, 0.99) 100%)".into(),
                surface_bg: "linear-gradient(180deg, rgba(31, 29, 46, 0.98) 0%, rgba(21, 19, 32, 0.99) 100%)".into(),
                surface_elevated: "rgba(234, 154, 151, 0.07)".into(),
                border: "1px solid rgba(234, 154, 151, 0.24)".into(),
                text: "#E0DEF4".into(),
                text_muted: "rgba(224, 222, 244, 0.62)".into(),
                accent: "#EA9A97".into(),
                clock_color: "#EBBCBA".into(),
                bar_radius: 18,
                surface_radius: 16,
                topbar_radius: 999,
            },
            bg_hex: "#191724".into(),
            bg_elevated_hex: "#232136".into(),
            border_hex: "#393552".into(),
            fg_hex: "#E0DEF4".into(),
            accent_hex: "#EA9A97".into(),
            accent_fg_hex: "#191724".into(),
            wallpaper_style: Some("aurora".into()),
            wallpaper_image: None,
        },
        CommunityThemeManifest {
            id: "kanagawa-wave".into(),
            name: "Kanagawa Wave".into(),
            author: "Community".into(),
            version: "1.0.0".into(),
            badge: "UKIYO-E".into(),
            tagline: "Sumi ink night · crystal ocean waves & carp gold rim".into(),
            built_in: true,
            swatches: ["#1F1F28".into(), "#7E9CD8".into(), "#E6C384".into()],
            dwm_rgb: [120, 148, 206],
            tokens: CommunityThemeTokens {
                bar_bg: "linear-gradient(180deg, rgba(31, 31, 40, 0.96) 0%, rgba(22, 22, 29, 0.99) 100%)".into(),
                surface_bg: "linear-gradient(180deg, rgba(28, 28, 37, 0.98) 0%, rgba(19, 19, 26, 0.99) 100%)".into(),
                surface_elevated: "rgba(126, 156, 216, 0.07)".into(),
                border: "1px solid rgba(230, 195, 132, 0.20)".into(),
                text: "#DCD7BA".into(),
                text_muted: "rgba(220, 215, 186, 0.60)".into(),
                accent: "#7E9CD8".into(),
                clock_color: "#E6C384".into(),
                bar_radius: 12,
                surface_radius: 12,
                topbar_radius: 14,
            },
            bg_hex: "#16161D".into(),
            bg_elevated_hex: "#1F1F28".into(),
            border_hex: "#363646".into(),
            fg_hex: "#DCD7BA".into(),
            accent_hex: "#7E9CD8".into(),
            accent_fg_hex: "#16161D".into(),
            wallpaper_style: Some("waves".into()),
            wallpaper_image: None,
        },
        CommunityThemeManifest {
            id: "dracula-nocturne".into(),
            name: "Dracula Nocturne".into(),
            author: "Community".into(),
            version: "1.0.0".into(),
            badge: "NEON".into(),
            tagline: "Obsidian violet · orchid plasma ribbons & crisp white".into(),
            built_in: true,
            swatches: ["#282A36".into(), "#BD93F9".into(), "#FF79C6".into()],
            dwm_rgb: [176, 126, 240],
            tokens: CommunityThemeTokens {
                bar_bg: "linear-gradient(180deg, rgba(40, 42, 54, 0.96) 0%, rgba(28, 29, 39, 0.99) 100%)".into(),
                surface_bg: "linear-gradient(180deg, rgba(33, 35, 46, 0.98) 0%, rgba(22, 23, 31, 0.99) 100%)".into(),
                surface_elevated: "rgba(189, 147, 249, 0.07)".into(),
                border: "1px solid rgba(189, 147, 249, 0.25)".into(),
                text: "#F8F8F2".into(),
                text_muted: "rgba(248, 248, 242, 0.62)".into(),
                accent: "#BD93F9".into(),
                clock_color: "#FF79C6".into(),
                bar_radius: 14,
                surface_radius: 14,
                topbar_radius: 999,
            },
            bg_hex: "#1E1F29".into(),
            bg_elevated_hex: "#282A36".into(),
            border_hex: "#44475A".into(),
            fg_hex: "#F8F8F2".into(),
            accent_hex: "#BD93F9".into(),
            accent_fg_hex: "#1E1F29".into(),
            wallpaper_style: Some("aurora".into()),
            wallpaper_image: None,
        },
        CommunityThemeManifest {
            id: "solarized-dune".into(),
            name: "Solarized Dune".into(),
            author: "Community".into(),
            version: "1.0.0".into(),
            badge: "DESERT".into(),
            tagline: "Deep oasis teal · starlit desert dunes & amber gold".into(),
            built_in: true,
            swatches: ["#073642".into(), "#2AA198".into(), "#B58900".into()],
            dwm_rgb: [42, 161, 152],
            tokens: CommunityThemeTokens {
                bar_bg: "linear-gradient(180deg, rgba(7, 54, 66, 0.96) 0%, rgba(0, 43, 54, 0.99) 100%)".into(),
                surface_bg: "linear-gradient(180deg, rgba(5, 48, 59, 0.98) 0%, rgba(0, 35, 44, 0.99) 100%)".into(),
                surface_elevated: "rgba(42, 161, 152, 0.08)".into(),
                border: "1px solid rgba(42, 161, 152, 0.26)".into(),
                text: "#EEE8D5".into(),
                text_muted: "rgba(238, 232, 213, 0.64)".into(),
                accent: "#2AA198".into(),
                clock_color: "#B58900".into(),
                bar_radius: 10,
                surface_radius: 12,
                topbar_radius: 12,
            },
            bg_hex: "#002B36".into(),
            bg_elevated_hex: "#073642".into(),
            border_hex: "#184E5C".into(),
            fg_hex: "#EEE8D5".into(),
            accent_hex: "#2AA198".into(),
            accent_fg_hex: "#002B36".into(),
            wallpaper_style: Some("dunes".into()),
            wallpaper_image: None,
        },
        CommunityThemeManifest {
            id: "sakura-ink".into(),
            name: "Sakura Ink".into(),
            author: "Community".into(),
            version: "1.0.0".into(),
            badge: "ZEN".into(),
            tagline: "Dark sumi plum · soft cherry blossom mist & drifting petals".into(),
            built_in: true,
            swatches: ["#211B27".into(), "#F29CB8".into(), "#F5C2E7".into()],
            dwm_rgb: [228, 146, 174],
            tokens: CommunityThemeTokens {
                bar_bg: "linear-gradient(180deg, rgba(33, 27, 39, 0.96) 0%, rgba(22, 19, 26, 0.99) 100%)".into(),
                surface_bg: "linear-gradient(180deg, rgba(29, 23, 35, 0.98) 0%, rgba(19, 15, 23, 0.99) 100%)".into(),
                surface_elevated: "rgba(242, 156, 184, 0.07)".into(),
                border: "1px solid rgba(242, 156, 184, 0.24)".into(),
                text: "#F4EAF0".into(),
                text_muted: "rgba(244, 234, 240, 0.64)".into(),
                accent: "#F29CB8".into(),
                clock_color: "#F5C2E7".into(),
                bar_radius: 18,
                surface_radius: 16,
                topbar_radius: 999,
            },
            bg_hex: "#16131A".into(),
            bg_elevated_hex: "#211B27".into(),
            border_hex: "#382D42".into(),
            fg_hex: "#F4EAF0".into(),
            accent_hex: "#F29CB8".into(),
            accent_fg_hex: "#16131A".into(),
            wallpaper_style: Some("sakura".into()),
            wallpaper_image: None,
        },
    ]
}

pub fn themes_dir(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("themes")
}

pub fn ensure_themes_readme(app_data_dir: &Path) -> PathBuf {
    let dir = themes_dir(app_data_dir);
    let _ = std::fs::create_dir_all(&dir);
    let readme = dir.join("README.txt");
    if !readme.exists() {
        let content = r##"COMMUNITY THEMES FOLDER
=======================

Drop any `.json` theme file here and reload Themes in Settings or Start Menu!

Minimal example (save as `cyber-mint.json`):
{
  "id": "cyber-mint",
  "name": "Cyber Mint",
  "author": "@yourname",
  "badge": "CYBER",
  "tagline": "Dark slate & electric mint aurora",
  "bgHex": "#0E1418",
  "accentHex": "#34D399",
  "secondaryHex": "#38BDF8",
  "wallpaperStyle": "aurora"
}

Available `wallpaperStyle` values (auto-generates 2560x1440 wallpaper):
  "ridges" | "aurora" | "waves" | "orbital" | "dunes" | "sakura" | "minimal"

Or specify your own wallpaper image:
  "wallpaperImage": "C:\\Users\\You\\Pictures\\my-wallpaper.png"
"##;
        let _ = std::fs::write(&readme, content);
    }
    dir
}

fn sanitize_theme_id(raw: &str) -> String {
    let cleaned: String = raw
        .trim()
        .to_ascii_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '-' })
        .take(64)
        .collect();
    let trimmed = cleaned.trim_matches(['-', '_', '.']).to_string();
    const RESERVED: &[&str] = &[
        "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7",
        "com8", "com9", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
    ];
    if RESERVED.contains(&trimmed.as_str()) {
        format!("theme-{trimmed}")
    } else {
        trimmed
    }
}

pub fn list_community_themes(app_data_dir: &Path) -> Vec<CommunityThemeManifest> {
    let mut list = builtin_community_themes();
    let dir = themes_dir(app_data_dir);
    if let Ok(entries) = std::fs::read_dir(&dir) {
        let mut custom: Vec<CommunityThemeManifest> = Vec::new();
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            if let Ok(raw) = std::fs::read_to_string(&path) {
                let parsed = serde_json::from_str::<CommunityThemeManifest>(&raw)
                    .ok()
                    .or_else(|| {
                        serde_json::from_str::<FlexibleThemeInput>(&raw)
                            .ok()
                            .and_then(|f| build_manifest_from_flexible(f).ok())
                    });
                if let Some(mut manifest) = parsed {
                    manifest.id = sanitize_theme_id(&manifest.id);
                    if manifest.id.is_empty() {
                        continue;
                    }
                    manifest.built_in = false;
                    sanitize_manifest_fields(&mut manifest);
                    custom.push(manifest);
                }
            }
        }
        custom.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        for manifest in custom {
            if let Some(existing) = list.iter_mut().find(|t| t.id == manifest.id) {
                *existing = manifest;
            } else {
                list.push(manifest);
            }
        }
    }
    list
}

pub fn find_community_theme(app_data_dir: &Path, id: &str) -> Option<CommunityThemeManifest> {
    let target = sanitize_theme_id(id);
    if target.is_empty() {
        return None;
    }
    list_community_themes(app_data_dir)
        .into_iter()
        .find(|t| t.id == target)
}

pub fn import_community_theme_json(
    app_data_dir: &Path,
    raw_json: &str,
) -> Result<CommunityThemeManifest, String> {
    let manifest = match serde_json::from_str::<CommunityThemeManifest>(raw_json) {
        Ok(mut full) => {
            full.id = sanitize_theme_id(&full.id);
            sanitize_manifest_fields(&mut full);
            if full.id.is_empty() || full.name.trim().is_empty() {
                return Err("Theme manifest requires non-empty `id` and `name`.".to_string());
            }
            full.built_in = false;
            full
        }
        Err(_) => {
            let flex: FlexibleThemeInput = serde_json::from_str(raw_json)
                .map_err(|e| format!("Invalid theme JSON: {e}"))?;
            build_manifest_from_flexible(flex)?
        }
    };
    let dir = ensure_themes_readme(app_data_dir);
    let target = dir.join(format!("{}.json", manifest.id));
    let formatted = serde_json::to_string_pretty(&manifest)
        .map_err(|e| format!("Serialize theme failed: {e}"))?;
    std::fs::write(&target, formatted).map_err(|e| format!("Write theme file failed: {e}"))?;
    Ok(manifest)
}

pub fn delete_community_theme(app_data_dir: &Path, id: &str) -> Result<(), String> {
    let clean = sanitize_theme_id(id);
    let dir = themes_dir(app_data_dir);
    let mut removed = false;
    let direct = dir.join(format!("{clean}.json"));
    if direct.is_file() {
        std::fs::remove_file(&direct).map_err(|e| format!("Delete theme failed: {e}"))?;
        removed = true;
    } else if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            if let Ok(raw) = std::fs::read_to_string(&path) {
                if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                    if let Some(fid) = val.get("id").and_then(|v| v.as_str()) {
                        if sanitize_theme_id(fid) == clean {
                            std::fs::remove_file(&path)
                                .map_err(|e| format!("Delete theme failed: {e}"))?;
                            removed = true;
                            break;
                        }
                    }
                }
            }
        }
    }
    if !removed {
        return Err("Only custom user-installed themes can be deleted.".to_string());
    }
    // Prune cached generated wallpapers for the deleted theme so disk does not leak.
    let wp_dir = app_data_dir.join("wallpapers");
    let prefix = format!("quarz-v4-community-{clean}-");
    let legacy_prefix = format!("quarz-v3-community-{clean}");
    if let Ok(entries) = std::fs::read_dir(&wp_dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with(&prefix) || name.starts_with(&legacy_prefix) {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
    Ok(())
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
        "cyan": m.swatches[2],
        "white": m.fg_hex,
        "brightBlack": "#585B70",
        "brightRed": "#F38BA8",
        "brightGreen": "#A6E3A1",
        "brightYellow": "#F9E2AF",
        "brightBlue": "#89B4FA",
        "brightPurple": m.accent_hex,
        "brightCyan": m.swatches[2],
        "brightWhite": "#FFFFFF"
    })
}

pub fn detect_windhawk_installed() -> bool {
    crate::integrations::windhawk_engine::is_windhawk_installed()
}
