use serde::Serialize;
use serde_json::json;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindhawkEngineStatus {
    pub installed: bool,
    pub running: bool,
    pub winget_available: bool,
    pub explorer_styler_installed: bool,
    pub start_styler_installed: bool,
    pub notif_styler_installed: bool,
    pub last_reg_path: Option<String>,
    pub export_dir: String,
}

#[derive(Debug, Clone)]
pub struct WindhawkThemePalette<'a> {
    pub scheme_name: &'a str,
    pub bg: &'a str,
    pub bg_elevated: &'a str,
    pub border: &'a str,
    pub fg: &'a str,
    pub accent: &'a str,
    pub dwm_rgb: (u8, u8, u8),
}

pub fn windhawk_exe_path() -> Option<PathBuf> {
    let candidates = [
        PathBuf::from("C:\\Program Files\\Windhawk\\windhawk.exe"),
        PathBuf::from("C:\\Program Files (x86)\\Windhawk\\windhawk.exe"),
    ];
    candidates.into_iter().find(|p| p.is_file())
}

pub fn is_windhawk_installed() -> bool {
    if windhawk_exe_path().is_some() {
        return true;
    }
    let prog_data = std::env::var("ProgramData").unwrap_or_else(|_| "C:\\ProgramData".into());
    PathBuf::from(prog_data).join("Windhawk").is_dir()
}

#[cfg(windows)]
fn hklm_key_exists(subkey: &str) -> bool {
    use windows::core::PCWSTR;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, HKEY, HKEY_LOCAL_MACHINE, KEY_READ,
    };
    let sub_w: Vec<u16> = subkey.encode_utf16().chain(std::iter::once(0)).collect();
    let mut hkey = HKEY::default();
    let ok = unsafe {
        RegOpenKeyExW(
            HKEY_LOCAL_MACHINE,
            PCWSTR(sub_w.as_ptr()),
            0,
            KEY_READ,
            &mut hkey,
        )
        .is_ok()
    };
    if ok {
        unsafe {
            let _ = RegCloseKey(hkey);
        }
    }
    ok
}

#[cfg(not(windows))]
fn hklm_key_exists(_subkey: &str) -> bool {
    false
}

#[cfg(windows)]
fn is_windhawk_running() -> bool {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    std::process::Command::new("tasklist")
        .args(["/FI", "IMAGENAME eq windhawk.exe", "/NH"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()
        .map(|o| {
            String::from_utf8_lossy(&o.stdout)
                .to_ascii_lowercase()
                .contains("windhawk.exe")
        })
        .unwrap_or(false)
}

#[cfg(not(windows))]
fn is_windhawk_running() -> bool {
    false
}

fn is_winget_available() -> bool {
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        if PathBuf::from(local)
            .join("Microsoft")
            .join("WindowsApps")
            .join("winget.exe")
            .is_file()
        {
            return true;
        }
    }
    false
}

pub fn get_windhawk_status(app_data_dir: &Path) -> WindhawkEngineStatus {
    let dir = app_data_dir.join("windhawk");
    let reg_path = dir.join("veliq-os-live-theme.reg");
    WindhawkEngineStatus {
        installed: is_windhawk_installed(),
        running: is_windhawk_running(),
        winget_available: is_winget_available(),
        explorer_styler_installed: hklm_key_exists(
            "SOFTWARE\\Windhawk\\Engine\\Mods\\windows-11-file-explorer-styler",
        ),
        start_styler_installed: hklm_key_exists(
            "SOFTWARE\\Windhawk\\Engine\\Mods\\windows-11-start-menu-styler",
        ),
        notif_styler_installed: hklm_key_exists(
            "SOFTWARE\\Windhawk\\Engine\\Mods\\windows-11-notification-center-styler",
        ),
        last_reg_path: if reg_path.is_file() {
            Some(reg_path.to_string_lossy().to_string())
        } else {
            None
        },
        export_dir: dir.to_string_lossy().to_string(),
    }
}

fn escape_reg_str(s: &str) -> String {
    s.chars()
        .filter(|c| !matches!(c, '\r' | '\n' | '\0') && !c.is_control())
        .collect::<String>()
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
}

fn sanitize_reg_comment(s: &str) -> String {
    s.chars()
        .filter(|c| !matches!(c, '\r' | '\n' | '\0') && !c.is_control())
        .take(80)
        .collect()
}

fn build_windhawk_mod_reg_entries(mod_id: &str, controls: &[(&str, Vec<String>)]) -> String {
    let mut out = String::new();
    out.push_str(&format!(
        "[HKEY_LOCAL_MACHINE\\SOFTWARE\\Windhawk\\Engine\\Mods\\{mod_id}\\Settings]\r\n"
    ));
    out.push_str("\"theme\"=\"\"\r\n");
    for (idx, (target, styles)) in controls.iter().enumerate() {
        out.push_str(&format!(
            "\"controlStyles[{idx}].target\"=\"{}\"\r\n",
            escape_reg_str(target)
        ));
        for (s_idx, st) in styles.iter().enumerate() {
            out.push_str(&format!(
                "\"controlStyles[{idx}].styles[{s_idx}]\"=\"{}\"\r\n",
                escape_reg_str(st)
            ));
        }
    }
    out.push_str("\r\n");
    out
}

/// Syncs classic Win32 selection & highlight colors (`HKCU\Control Panel\Colors`) — zero UAC.
#[cfg(windows)]
pub fn sync_classic_win32_colors(rgb: (u8, u8, u8)) {
    use windows::core::PCWSTR;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegCreateKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER, KEY_SET_VALUE,
        REG_OPTION_NON_VOLATILE, REG_SZ,
    };

    let color_str = format!("{} {} {}", rgb.0, rgb.1, rgb.2);
    let sub_w: Vec<u16> = "Control Panel\\Colors"
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    let val_w: Vec<u16> = color_str.encode_utf16().chain(std::iter::once(0)).collect();
    let bytes = unsafe { std::slice::from_raw_parts(val_w.as_ptr().cast::<u8>(), val_w.len() * 2) };

    let mut hkey = HKEY::default();
    if unsafe {
        RegCreateKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(sub_w.as_ptr()),
            0,
            PCWSTR::null(),
            REG_OPTION_NON_VOLATILE,
            KEY_SET_VALUE,
            None,
            &mut hkey,
            None,
        )
        .is_ok()
    } {
        for name in ["Hilight", "HotTrackingColor", "MenuHilight"] {
            let name_w: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
            unsafe {
                let _ = RegSetValueExW(hkey, PCWSTR(name_w.as_ptr()), 0, REG_SZ, Some(bytes));
            }
        }
        unsafe {
            let _ = RegCloseKey(hkey);
        }
    }
}

#[cfg(not(windows))]
pub fn sync_classic_win32_colors(_rgb: (u8, u8, u8)) {}

/// Generates BOTH Windhawk `.reg` (for live HKLM Registry apply) AND JSON presets
/// for Windows 11 File Explorer Styler, Start Menu Styler, and Notification Center Styler.
pub fn write_windhawk_theme_bundle(
    app_data_dir: &Path,
    pal: &WindhawkThemePalette<'_>,
) -> Result<PathBuf, String> {
    let dir = app_data_dir.join("windhawk");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Create windhawk dir failed: {e}"))?;

    let explorer_controls: Vec<(&str, Vec<String>)> = vec![
        (
            "Grid#TabRootGrid",
            vec![format!("Background={}", pal.bg)],
        ),
        (
            "FileExplorerExtensions.FileExplorerTabControl",
            vec![format!("Background={}", pal.bg)],
        ),
        (
            "Grid#CommandBarControlRootGrid",
            vec![
                format!("Background={}", pal.bg_elevated),
                format!("BorderBrush={}", pal.border),
                "BorderThickness=0,0,0,1".into(),
            ],
        ),
        (
            "CommandBar#FileExplorerCommandBar",
            vec![format!("Background={}", pal.bg_elevated)],
        ),
        (
            "Grid#NavigationBarControlGrid",
            vec![format!("Background={}", pal.bg_elevated)],
        ),
        (
            "Border#AddressBarBorder",
            vec![
                format!("Background={}", pal.bg),
                format!("BorderBrush={}", pal.border),
                "CornerRadius=8".into(),
            ],
        ),
        (
            "Grid#NavigationPane",
            vec![format!("Background={}", pal.bg)],
        ),
        (
            "TabViewItem > Grid > Border#TabContainer",
            vec![
                format!("Background={}", pal.bg_elevated),
                format!("BorderBrush={}", pal.border),
                "CornerRadius=8,8,0,0".into(),
            ],
        ),
        (
            "Border#SelectionBorder",
            vec![format!("BorderBrush={}", pal.accent)],
        ),
        (
            "Grid#DetailsPane",
            vec![
                format!("Background={}", pal.bg_elevated),
                format!("BorderBrush={}", pal.border),
            ],
        ),
        (
            "Grid#StatusBarGrid",
            vec![
                format!("Background={}", pal.bg),
                format!("BorderBrush={}", pal.border),
            ],
        ),
        (
            "ScrollBar",
            vec![format!("Background={}", pal.bg)],
        ),
        (
            "TextBlock",
            vec![format!("Foreground={}", pal.fg)],
        ),
    ];

    let start_controls: Vec<(&str, Vec<String>)> = vec![
        (
            "Border#AcrylicBorder",
            vec![
                format!("Background={}", pal.bg),
                format!("BorderBrush={}", pal.border),
                "BorderThickness=1".into(),
                "CornerRadius=14".into(),
            ],
        ),
        (
            "Border#AcrylicOverlay",
            vec![format!("Background={}", pal.bg_elevated)],
        ),
        (
            "Border#AppBorder",
            vec![
                format!("Background={}", pal.bg),
                format!("BorderBrush={}", pal.border),
            ],
        ),
        (
            "Border#TaskbarSearchBackground",
            vec![
                format!("Background={}", pal.bg_elevated),
                format!("BorderBrush={}", pal.accent),
                "CornerRadius=10".into(),
            ],
        ),
        (
            "TextBlock",
            vec![format!("Foreground={}", pal.fg)],
        ),
    ];

    let notif_controls: Vec<(&str, Vec<String>)> = vec![
        (
            "Grid#NotificationCenterGrid",
            vec![
                format!("Background={}", pal.bg),
                format!("BorderBrush={}", pal.border),
                "BorderThickness=1".into(),
                "CornerRadius=14".into(),
            ],
        ),
        (
            "Grid#CalendarCenterGrid",
            vec![
                format!("Background={}", pal.bg),
                format!("BorderBrush={}", pal.border),
                "BorderThickness=1".into(),
                "CornerRadius=14".into(),
            ],
        ),
        (
            "Windows.UI.Xaml.Controls.Grid#ActionCenterBackground",
            vec![format!("Background={}", pal.bg)],
        ),
        (
            "TextBlock",
            vec![format!("Foreground={}", pal.fg)],
        ),
    ];

    let mut reg_text = String::from("Windows Registry Editor Version 5.00\r\n\r\n");
    reg_text.push_str(&format!(
        "; Generated by VELIQ Live Theme Engine - {}\r\n\r\n",
        sanitize_reg_comment(pal.scheme_name)
    ));
    reg_text.push_str(&build_windhawk_mod_reg_entries(
        "windows-11-file-explorer-styler",
        &explorer_controls,
    ));
    reg_text.push_str(&build_windhawk_mod_reg_entries(
        "windows-11-start-menu-styler",
        &start_controls,
    ));
    reg_text.push_str(&build_windhawk_mod_reg_entries(
        "windows-11-notification-center-styler",
        &notif_controls,
    ));

    let reg_path = dir.join("veliq-os-live-theme.reg");
    // Write UTF-16LE with BOM as required by Windows Registry Editor Version 5.00 for Unicode safety
    let mut utf16_bytes = Vec::with_capacity(2 + reg_text.len() * 2);
    utf16_bytes.extend_from_slice(&[0xFF, 0xFE]);
    for unit in reg_text.encode_utf16() {
        utf16_bytes.extend_from_slice(&unit.to_le_bytes());
    }
    std::fs::write(&reg_path, utf16_bytes)
        .map_err(|e| format!("Failed writing Windhawk .reg bundle: {e}"))?;

    // Also emit clean Windhawk UI JSON files for manual inspection/import
    let to_json_obj = |controls: &[(&str, Vec<String>)]| {
        let mut map = serde_json::Map::new();
        map.insert("theme".into(), json!(""));
        for (i, (t, styles)) in controls.iter().enumerate() {
            map.insert(format!("controlStyles[{i}].target"), json!(t));
            for (si, st) in styles.iter().enumerate() {
                map.insert(format!("controlStyles[{i}].styles[{si}]"), json!(st));
            }
        }
        serde_json::Value::Object(map)
    };

    let _ = std::fs::write(
        dir.join("explorer-styler.json"),
        serde_json::to_string_pretty(&to_json_obj(&explorer_controls)).unwrap_or_default(),
    );
    let _ = std::fs::write(
        dir.join("start-menu-styler.json"),
        serde_json::to_string_pretty(&to_json_obj(&start_controls)).unwrap_or_default(),
    );
    let _ = std::fs::write(
        dir.join("notification-center-styler.json"),
        serde_json::to_string_pretty(&to_json_obj(&notif_controls)).unwrap_or_default(),
    );

    sync_classic_win32_colors(pal.dwm_rgb);
    Ok(reg_path)
}

/// Applies the generated `.reg` file directly to Windhawk's HKLM registry keys.
/// Prompts standard Windows UAC elevation cleanly when needed.
#[cfg(windows)]
pub fn apply_windhawk_registry_elevated(reg_path: &Path) -> Result<(), String> {
    use windows::core::PCWSTR;
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_HIDE;

    let verb: Vec<u16> = "runas".encode_utf16().chain(std::iter::once(0)).collect();
    let file: Vec<u16> = "reg.exe".encode_utf16().chain(std::iter::once(0)).collect();
    let params_str = format!("import \"{}\"", reg_path.to_string_lossy());
    let params: Vec<u16> = params_str.encode_utf16().chain(std::iter::once(0)).collect();

    let h = unsafe {
        ShellExecuteW(
            None,
            PCWSTR(verb.as_ptr()),
            PCWSTR(file.as_ptr()),
            PCWSTR(params.as_ptr()),
            PCWSTR::null(),
            SW_HIDE,
        )
    };
    if (h.0 as isize) <= 32 {
        return Err("UAC prompt was cancelled or reg.exe import failed.".into());
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn apply_windhawk_registry_elevated(_reg_path: &Path) -> Result<(), String> {
    Ok(())
}

/// Launches official winget installer for Windhawk in a visible PowerShell window.
#[cfg(windows)]
pub fn launch_windhawk_winget_install() -> Result<(), String> {
    let script = "Write-Host 'Installing Windhawk (Official Windows 11 XAML Styling Engine)...' -ForegroundColor Cyan; \
winget install --id RamenSoftware.Windhawk --accept-package-agreements --accept-source-agreements; \
Write-Host ''; \
Write-Host 'Done! Next: Open Windhawk and install these 3 mods:' -ForegroundColor Green; \
Write-Host '  1. Windows 11 File Explorer Styler' -ForegroundColor White; \
Write-Host '  2. Windows 11 Start Menu Styler' -ForegroundColor White; \
Write-Host '  3. Windows 11 Notification Center Styler' -ForegroundColor White; \
Write-Host 'Then click [Apply Live to Windhawk] inside VELIQ OS!' -ForegroundColor Cyan; \
pause";

    std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script])
        .spawn()
        .map_err(|e| format!("Failed launching winget installer: {e}"))?;
    Ok(())
}

#[cfg(not(windows))]
pub fn launch_windhawk_winget_install() -> Result<(), String> {
    Ok(())
}

#[cfg(windows)]
pub fn open_windhawk_mod_pages() -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    for url in [
        "https://windhawk.net/mods/windows-11-file-explorer-styler",
        "https://windhawk.net/mods/windows-11-start-menu-styler",
        "https://windhawk.net/mods/windows-11-notification-center-styler",
    ] {
        let _ = std::process::Command::new("cmd")
            .args(["/C", "start", "", url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn open_windhawk_mod_pages() -> Result<(), String> {
    Ok(())
}

/// Generates a crisp 64x64 matte Omarchy folder `.ico` (PNG-in-ICO format supported by Windows Vista+)
/// using the active theme's dark body color + accent tab/stripe.
fn generate_themed_folder_ico(
    bg_rgb: (u8, u8, u8),
    accent_rgb: (u8, u8, u8),
    out_path: &Path,
) -> Result<(), String> {
    use image::{ImageEncoder, Rgba, RgbaImage};
    let size = 64u32;
    let mut img = RgbaImage::from_pixel(size, size, Rgba([0, 0, 0, 0]));

    let body = Rgba([
        bg_rgb.0.saturating_add(16),
        bg_rgb.1.saturating_add(16),
        bg_rgb.2.saturating_add(18),
        255,
    ]);
    let tab = Rgba([accent_rgb.0, accent_rgb.1, accent_rgb.2, 255]);
    let rim = Rgba([
        ((bg_rgb.0 as u16 + accent_rgb.0 as u16) / 2) as u8,
        ((bg_rgb.1 as u16 + accent_rgb.1 as u16) / 2) as u8,
        ((bg_rgb.2 as u16 + accent_rgb.2 as u16) / 2) as u8,
        255,
    ]);

    for y in 0..size {
        for x in 0..size {
            // Folder back tab (top-left)
            let in_tab = x >= 5 && x <= 28 && y >= 11 && y <= 20;
            // Main folder body
            let in_body = x >= 5 && x <= 58 && y >= 18 && y <= 54;
            // Corner rounding cutoffs
            let corner_cut = (x == 5 && (y == 11 || y == 54))
                || (x == 58 && (y == 18 || y == 54))
                || (x == 28 && y == 11);

            if corner_cut {
                continue;
            }
            if in_body {
                if y == 18 || y == 19 {
                    img.put_pixel(x, y, tab);
                } else if y == 54 || x == 5 || x == 58 {
                    img.put_pixel(x, y, rim);
                } else if y >= 24 && y <= 26 && x >= 11 && x <= 25 {
                    img.put_pixel(x, y, tab);
                } else {
                    img.put_pixel(x, y, body);
                }
            } else if in_tab {
                img.put_pixel(x, y, tab);
            }
        }
    }

    let mut png_bytes = Vec::new();
    image::codecs::png::PngEncoder::new(&mut png_bytes)
        .write_image(&img, size, size, image::ExtendedColorType::Rgba8)
        .map_err(|e| format!("Encode folder PNG failed: {e}"))?;

    // Minimal valid ICO container wrapping a 64x64 PNG entry
    let mut ico = Vec::with_capacity(22 + png_bytes.len());
    ico.extend_from_slice(&[0, 0, 1, 0, 1, 0]); // Reserved=0, Type=1 (ICO), Count=1
    ico.push(64); // Width
    ico.push(64); // Height
    ico.push(0); // ColorCount
    ico.push(0); // Reserved
    ico.extend_from_slice(&1u16.to_le_bytes()); // Planes
    ico.extend_from_slice(&32u16.to_le_bytes()); // BitCount
    ico.extend_from_slice(&(png_bytes.len() as u32).to_le_bytes()); // BytesInRes
    ico.extend_from_slice(&22u32.to_le_bytes()); // ImageOffset
    ico.extend_from_slice(&png_bytes);

    if let Some(parent) = out_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    std::fs::write(out_path, ico).map_err(|e| format!("Write folder .ico failed: {e}"))
}

fn parse_hex_rgb_simple(hex: &str) -> (u8, u8, u8) {
    let h = hex.trim().trim_start_matches('#');
    if h.is_ascii() && h.len() >= 6 {
        let r = u8::from_str_radix(&h[0..2], 16).unwrap_or(24);
        let g = u8::from_str_radix(&h[2..4], 16).unwrap_or(24);
        let b = u8::from_str_radix(&h[4..6], 16).unwrap_or(28);
        return (r, g, b);
    }
    (24, 24, 28)
}

fn target_user_folders() -> Vec<PathBuf> {
    let Ok(home) = std::env::var("USERPROFILE") else {
        return Vec::new();
    };
    let h = PathBuf::from(home);
    [h.join("Downloads"), h.join("Documents"), h.join("Pictures")]
        .into_iter()
        .filter(|p| p.is_dir())
        .collect()
}

#[cfg(windows)]
fn set_win_file_attrs(path: &Path, attrs: u32) {
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::{SetFileAttributesW, FILE_FLAGS_AND_ATTRIBUTES};
    let w: Vec<u16> = path
        .to_string_lossy()
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    unsafe {
        let _ = SetFileAttributesW(PCWSTR(w.as_ptr()), FILE_FLAGS_AND_ATTRIBUTES(attrs));
    }
}

#[cfg(windows)]
fn add_win_file_attrs(path: &Path, add_mask: u32) {
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::{
        GetFileAttributesW, SetFileAttributesW, FILE_FLAGS_AND_ATTRIBUTES, INVALID_FILE_ATTRIBUTES,
    };
    let w: Vec<u16> = path
        .to_string_lossy()
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    unsafe {
        let cur = GetFileAttributesW(PCWSTR(w.as_ptr()));
        let next = if cur == INVALID_FILE_ATTRIBUTES {
            add_mask
        } else {
            cur | add_mask
        };
        let _ = SetFileAttributesW(PCWSTR(w.as_ptr()), FILE_FLAGS_AND_ATTRIBUTES(next));
    }
}

fn patch_desktop_ini_icon(existing: Option<&str>, ico_str: &str) -> String {
    let icon_line = format!("IconResource={ico_str},0");
    let Some(raw) = existing else {
        return format!("[.ShellClassInfo]\r\n{icon_line}\r\n");
    };
    let mut out = Vec::new();
    let mut in_shell = false;
    let mut saw_shell = false;
    let mut wrote_icon = false;
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') && trimmed.ends_with(']') {
            if in_shell && !wrote_icon {
                out.push(icon_line.clone());
                wrote_icon = true;
            }
            in_shell = trimmed.eq_ignore_ascii_case("[.ShellClassInfo]");
            if in_shell {
                saw_shell = true;
            }
            out.push(line.to_string());
            continue;
        }
        if in_shell && trimmed.to_ascii_lowercase().starts_with("iconresource=") {
            if !wrote_icon {
                out.push(icon_line.clone());
                wrote_icon = true;
            }
            continue;
        }
        out.push(line.to_string());
    }
    if in_shell && !wrote_icon {
        out.push(icon_line.clone());
    } else if !saw_shell {
        out.push("[.ShellClassInfo]".to_string());
        out.push(icon_line);
    }
    format!("{}\r\n", out.join("\r\n"))
}

#[cfg(windows)]
fn notify_shell_icons_changed() {
    use windows::Win32::UI::Shell::{SHChangeNotify, SHCNE_ASSOCCHANGED, SHCNF_IDLIST};
    unsafe {
        SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None);
    }
}

/// Applies theme-colored folder icons (`desktop.ini`) to key user folders while preserving
/// existing Windows localization (`LocalizedResourceName`) and `FolderType` keys (100% reversible).
pub fn apply_themed_folder_icons(
    app_data_dir: &Path,
    preset_id: &str,
    bg_hex: &str,
    accent_rgb: (u8, u8, u8),
) -> Result<usize, String> {
    let ico_path = app_data_dir
        .join("icons")
        .join(format!("veliq-folder-{preset_id}.ico"));
    generate_themed_folder_ico(parse_hex_rgb_simple(bg_hex), accent_rgb, &ico_path)?;
    let ico_str = ico_path.to_string_lossy().to_string();

    let mut applied = 0usize;
    for dir in target_user_folders() {
        let ini = dir.join("desktop.ini");
        let bak = dir.join("desktop.ini.veliq.bak");
        let existing_raw = if ini.is_file() {
            if !bak.is_file() {
                let _ = std::fs::copy(&ini, &bak);
                #[cfg(windows)]
                set_win_file_attrs(&bak, 0x02 | 0x04); // keep backup hidden+system
            }
            std::fs::read_to_string(&ini).ok()
        } else {
            None
        };
        #[cfg(windows)]
        set_win_file_attrs(&ini, 0x80); // FILE_ATTRIBUTE_NORMAL so we can overwrite hidden/system ini
        let content = patch_desktop_ini_icon(existing_raw.as_deref(), &ico_str);
        if std::fs::write(&ini, content).is_ok() {
            #[cfg(windows)]
            {
                set_win_file_attrs(&ini, 0x02 | 0x04); // HIDDEN | SYSTEM
                add_win_file_attrs(&dir, 0x01); // preserve existing attrs, add READONLY for custom icon
            }
            applied += 1;
        }
    }
    #[cfg(windows)]
    if applied > 0 {
        notify_shell_icons_changed();
    }
    Ok(applied)
}

pub fn restore_themed_folder_icons() -> usize {
    let mut restored = 0usize;
    for dir in target_user_folders() {
        let ini = dir.join("desktop.ini");
        let bak = dir.join("desktop.ini.veliq.bak");
        if bak.is_file() {
            #[cfg(windows)]
            set_win_file_attrs(&ini, 0x80);
            if std::fs::copy(&bak, &ini).is_ok() {
                #[cfg(windows)]
                set_win_file_attrs(&ini, 0x02 | 0x04);
                let _ = std::fs::remove_file(&bak);
                restored += 1;
            }
        } else if ini.is_file() {
            if let Ok(raw) = std::fs::read_to_string(&ini) {
                if raw.contains("veliq-folder-") {
                    #[cfg(windows)]
                    set_win_file_attrs(&ini, 0x80);
                    let _ = std::fs::remove_file(&ini);
                    restored += 1;
                }
            }
        }
    }
    #[cfg(windows)]
    if restored > 0 {
        notify_shell_icons_changed();
    }
    restored
}
