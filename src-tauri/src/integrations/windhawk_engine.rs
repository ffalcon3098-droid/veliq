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
    s.replace('\\', "\\\\").replace('"', "\\\"")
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
        "; Generated by VELIQ OS Live Theme Engine — {}\r\n\r\n",
        pal.scheme_name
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
    std::fs::write(&reg_path, reg_text)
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
