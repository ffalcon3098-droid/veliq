use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DebloatTweakItem {
    pub id: String,
    pub title: String,
    pub tr_title: String,
    pub description: String,
    pub tr_description: String,
    pub category: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DebloatSnapshot {
    pub tweaks: Vec<DebloatTweakItem>,
    pub has_backup: bool,
    pub applied_count: usize,
    pub total_count: usize,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct DebloatBackup {
    // Key format: "subkey||value_name" -> Option<u32> (None means value did not exist originally)
    dwords: HashMap<String, Option<u32>>,
    classic_menu_existed: Option<bool>,
}

const CLASSIC_MENU_KEY: &str =
    "Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\\InprocServer32";
const CLASSIC_MENU_PARENT: &str =
    "Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}";

const EXPLORER_POL_KEY: &str = "Software\\Policies\\Microsoft\\Windows\\Explorer";
const SEARCH_KEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Search";
const CDM_KEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager";
const ADV_KEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced";
const AD_KEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\AdvertisingInfo";
const SIUF_KEY: &str = "Software\\Microsoft\\Siuf\\Rules";

#[cfg(windows)]
fn read_hkcu_dword(subkey: &str, name: &str) -> Option<u32> {
    use windows::core::PCWSTR;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER, KEY_READ, REG_DWORD,
        REG_VALUE_TYPE,
    };
    let sub_w: Vec<u16> = subkey.encode_utf16().chain(std::iter::once(0)).collect();
    let name_w: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
    let mut hkey = HKEY::default();
    if unsafe {
        RegOpenKeyExW(HKEY_CURRENT_USER, PCWSTR(sub_w.as_ptr()), 0, KEY_READ, &mut hkey).is_err()
    } {
        return None;
    }
    let mut val: u32 = 0;
    let mut size: u32 = std::mem::size_of::<u32>() as u32;
    let mut ty = REG_VALUE_TYPE(0);
    let ok = unsafe {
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
    if ok && ty == REG_DWORD {
        Some(val)
    } else {
        None
    }
}

#[cfg(windows)]
fn write_hkcu_dword(subkey: &str, name: &str, value: u32) -> Result<(), String> {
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
fn delete_hkcu_value(subkey: &str, name: &str) {
    use windows::core::PCWSTR;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegDeleteValueW, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER, KEY_WRITE,
    };
    let sub_w: Vec<u16> = subkey.encode_utf16().chain(std::iter::once(0)).collect();
    let name_w: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
    let mut hkey = HKEY::default();
    if unsafe {
        RegOpenKeyExW(HKEY_CURRENT_USER, PCWSTR(sub_w.as_ptr()), 0, KEY_WRITE, &mut hkey).is_ok()
    } {
        unsafe {
            let _ = RegDeleteValueW(hkey, PCWSTR(name_w.as_ptr()));
            let _ = RegCloseKey(hkey);
        }
    }
}

#[cfg(windows)]
fn hkcu_key_exists(subkey: &str) -> bool {
    use windows::core::PCWSTR;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER, KEY_READ,
    };
    let sub_w: Vec<u16> = subkey.encode_utf16().chain(std::iter::once(0)).collect();
    let mut hkey = HKEY::default();
    let ok = unsafe {
        RegOpenKeyExW(HKEY_CURRENT_USER, PCWSTR(sub_w.as_ptr()), 0, KEY_READ, &mut hkey).is_ok()
    };
    if ok {
        unsafe {
            let _ = RegCloseKey(hkey);
        }
    }
    ok
}

#[cfg(windows)]
fn set_classic_context_menu(enabled: bool) -> Result<(), String> {
    use windows::core::PCWSTR;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegCreateKeyExW, RegDeleteTreeW, RegSetValueExW, HKEY, HKEY_CURRENT_USER,
        KEY_WRITE, REG_OPTION_NON_VOLATILE, REG_SZ,
    };
    if enabled {
        let sub_w: Vec<u16> = CLASSIC_MENU_KEY
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect();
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
            .map_err(|e| format!("Classic menu key create failed: {e}"))?;
            let empty_wide: [u8; 2] = [0, 0];
            let _ = RegSetValueExW(hkey, PCWSTR::null(), 0, REG_SZ, Some(&empty_wide));
            let _ = RegCloseKey(hkey);
        }
        Ok(())
    } else {
        let parent_w: Vec<u16> = CLASSIC_MENU_PARENT
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect();
        unsafe {
            let _ = RegDeleteTreeW(HKEY_CURRENT_USER, PCWSTR(parent_w.as_ptr()));
        }
        Ok(())
    }
}

fn load_backup(app_data_dir: &Path) -> DebloatBackup {
    let p = app_data_dir.join("debloat_backup.json");
    std::fs::read_to_string(p)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_backup(app_data_dir: &Path, bak: &DebloatBackup) {
    let p = app_data_dir.join("debloat_backup.json");
    if let Ok(s) = serde_json::to_string_pretty(bak) {
        let _ = std::fs::create_dir_all(app_data_dir);
        let _ = std::fs::write(p, s);
    }
}

fn backup_dword_once(bak: &mut DebloatBackup, subkey: &str, name: &str) {
    let key = format!("{subkey}||{name}");
    if !bak.dwords.contains_key(&key) {
        #[cfg(windows)]
        let cur = read_hkcu_dword(subkey, name);
        #[cfg(not(windows))]
        let cur = None;
        bak.dwords.insert(key, cur);
    }
}

fn apply_single_tweak(bak: &mut DebloatBackup, id: &str, enabled: bool) -> Result<(), String> {
    match id {
        "disable_bing_search" => {
            backup_dword_once(bak, EXPLORER_POL_KEY, "DisableSearchBoxSuggestions");
            backup_dword_once(bak, SEARCH_KEY, "BingSearchEnabled");
            #[cfg(windows)]
            if enabled {
                write_hkcu_dword(EXPLORER_POL_KEY, "DisableSearchBoxSuggestions", 1)?;
                let _ = write_hkcu_dword(SEARCH_KEY, "BingSearchEnabled", 0);
            } else {
                write_hkcu_dword(EXPLORER_POL_KEY, "DisableSearchBoxSuggestions", 0)?;
                let _ = write_hkcu_dword(SEARCH_KEY, "BingSearchEnabled", 1);
            }
            Ok(())
        }
        "disable_windows_ads" => {
            let names = [
                "SubscribedContent-338389Enabled",
                "SubscribedContent-338393Enabled",
                "SubscribedContent-353694Enabled",
                "SubscribedContent-353696Enabled",
                "SoftLandingEnabled",
                "SystemPaneSuggestionsEnabled",
            ];
            for n in names {
                backup_dword_once(bak, CDM_KEY, n);
                #[cfg(windows)]
                {
                    let _ = write_hkcu_dword(CDM_KEY, n, if enabled { 0 } else { 1 });
                }
            }
            Ok(())
        }
        "disable_widgets" => {
            backup_dword_once(bak, ADV_KEY, "TaskbarDa");
            #[cfg(windows)]
            write_hkcu_dword(ADV_KEY, "TaskbarDa", if enabled { 0 } else { 1 })?;
            Ok(())
        }
        "dev_file_explorer" => {
            backup_dword_once(bak, ADV_KEY, "HideFileExt");
            backup_dword_once(bak, ADV_KEY, "Hidden");
            backup_dword_once(bak, ADV_KEY, "LaunchTo");
            #[cfg(windows)]
            if enabled {
                write_hkcu_dword(ADV_KEY, "HideFileExt", 0)?;
                write_hkcu_dword(ADV_KEY, "Hidden", 1)?;
                let _ = write_hkcu_dword(ADV_KEY, "LaunchTo", 1);
            } else {
                write_hkcu_dword(ADV_KEY, "HideFileExt", 1)?;
                write_hkcu_dword(ADV_KEY, "Hidden", 2)?;
                let _ = write_hkcu_dword(ADV_KEY, "LaunchTo", 2);
            }
            Ok(())
        }
        "classic_context_menu" => {
            if bak.classic_menu_existed.is_none() {
                #[cfg(windows)]
                {
                    bak.classic_menu_existed = Some(hkcu_key_exists(CLASSIC_MENU_KEY));
                }
            }
            #[cfg(windows)]
            set_classic_context_menu(enabled)?;
            Ok(())
        }
        "disable_ad_tracking" => {
            backup_dword_once(bak, AD_KEY, "Enabled");
            backup_dword_once(bak, SIUF_KEY, "NumberOfSIUFInPeriod");
            #[cfg(windows)]
            {
                let _ = write_hkcu_dword(AD_KEY, "Enabled", if enabled { 0 } else { 1 });
                if enabled {
                    let _ = write_hkcu_dword(SIUF_KEY, "NumberOfSIUFInPeriod", 0);
                } else {
                    delete_hkcu_value(SIUF_KEY, "NumberOfSIUFInPeriod");
                }
            }
            Ok(())
        }
        "hide_desktop_icons" => {
            backup_dword_once(bak, ADV_KEY, "HideIcons");
            #[cfg(windows)]
            {
                let _ = write_hkcu_dword(ADV_KEY, "HideIcons", if enabled { 1 } else { 0 });
                set_desktop_icons_visible(!enabled);
            }
            Ok(())
        }
        _ => Err(format!("Unknown tweak: {id}")),
    }
}

#[cfg(windows)]
fn set_desktop_icons_visible(should_be_visible: bool) {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM, WPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, FindWindowExW, FindWindowW, GetWindow, IsWindowVisible, SendMessageTimeoutW,
        GW_CHILD, SMTO_ABORTIFHUNG, WM_COMMAND,
    };

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    unsafe extern "system" fn enum_workerw(hwnd: HWND, lparam: LPARAM) -> BOOL {
        use windows::Win32::UI::WindowsAndMessaging::GetClassNameW;
        let mut cls = [0u16; 32];
        let n = GetClassNameW(hwnd, &mut cls);
        if n <= 0 || String::from_utf16_lossy(&cls[..n as usize]) != "WorkerW" {
            return BOOL(1);
        }
        let out = &mut *(lparam.0 as *mut HWND);
        let def_w = wide("SHELLDLL_DefView");
        if let Ok(dv) = FindWindowExW(hwnd, HWND::default(), PCWSTR(def_w.as_ptr()), PCWSTR::null()) {
            if !dv.0.is_null() {
                *out = dv;
                return BOOL(0);
            }
        }
        BOOL(1)
    }

    unsafe {
        let prog_w = wide("Progman");
        let def_w = wide("SHELLDLL_DefView");
        let mut def_view = HWND::default();
        if let Ok(progman) = FindWindowW(PCWSTR(prog_w.as_ptr()), PCWSTR::null()) {
            if !progman.0.is_null() {
                if let Ok(dv) = FindWindowExW(progman, HWND::default(), PCWSTR(def_w.as_ptr()), PCWSTR::null()) {
                    def_view = dv;
                }
            }
        }
        if def_view.0.is_null() {
            let _ = EnumWindows(Some(enum_workerw), LPARAM(&mut def_view as *mut HWND as isize));
        }
        if !def_view.0.is_null() {
            if let Ok(list_view) = GetWindow(def_view, GW_CHILD) {
                if !list_view.0.is_null() {
                    let currently_visible = IsWindowVisible(list_view).as_bool();
                    if currently_visible != should_be_visible {
                        let mut _res = 0usize;
                        let _ = SendMessageTimeoutW(
                            def_view,
                            WM_COMMAND,
                            WPARAM(0x7402),
                            LPARAM(0),
                            SMTO_ABORTIFHUNG,
                            500,
                            Some(&mut _res),
                        );
                    }
                }
            }
        }
    }
}

pub fn get_debloat_status(app_data_dir: &Path) -> DebloatSnapshot {
    #[cfg(windows)]
    let (bing_off, ads_off, widgets_off, dev_exp, classic_menu, tracking_off, icons_hidden) = (
        read_hkcu_dword(EXPLORER_POL_KEY, "DisableSearchBoxSuggestions") == Some(1),
        read_hkcu_dword(CDM_KEY, "SystemPaneSuggestionsEnabled") == Some(0)
            && read_hkcu_dword(CDM_KEY, "SoftLandingEnabled") == Some(0),
        read_hkcu_dword(ADV_KEY, "TaskbarDa") == Some(0),
        read_hkcu_dword(ADV_KEY, "HideFileExt") == Some(0)
            && read_hkcu_dword(ADV_KEY, "Hidden") == Some(1),
        hkcu_key_exists(CLASSIC_MENU_KEY),
        read_hkcu_dword(AD_KEY, "Enabled") == Some(0),
        read_hkcu_dword(ADV_KEY, "HideIcons") == Some(1),
    );
    #[cfg(not(windows))]
    let (bing_off, ads_off, widgets_off, dev_exp, classic_menu, tracking_off, icons_hidden) =
        (false, false, false, false, false, false, false);

    let tweaks = vec![
        DebloatTweakItem {
            id: "disable_bing_search".into(),
            title: "Disable Start Menu Bing Web Search".into(),
            tr_title: "Başlat Menüsü Bing Web Aramasını Kapat".into(),
            description: "Keep Start search 100% local — stop sending keystrokes to Bing.".into(),
            tr_description: "Başlat aramasını %100 yerel tutar, tuşları Bing'e göndermez.".into(),
            category: "Privacy".into(),
            enabled: bing_off,
        },
        DebloatTweakItem {
            id: "disable_windows_ads".into(),
            title: "Disable Windows Ads, Tips & Suggested Apps".into(),
            tr_title: "Windows Reklam, İpucu ve Önerilen Uygulamaları Kapat".into(),
            description: "Turns off Start recommendations, lock screen tips & promoted apps.".into(),
            tr_description: "Başlat önerilerini, kilit ekranı ipuçlarını ve reklamları kapatır.".into(),
            category: "Clean".into(),
            enabled: ads_off,
        },
        DebloatTweakItem {
            id: "disable_widgets".into(),
            title: "Disable Windows Widgets & News Feed".into(),
            tr_title: "Windows Widget ve Haber Akışını Kapat".into(),
            description: "Removes background MSN News & Widgets feed from Windows Taskbar.".into(),
            tr_description: "Arka plandaki MSN Haber ve Widget akışını devre dışı bırakır.".into(),
            category: "Clean".into(),
            enabled: widgets_off,
        },
        DebloatTweakItem {
            id: "dev_file_explorer".into(),
            title: "Developer File Explorer (Extensions + Hidden + This PC)".into(),
            tr_title: "Geliştirici Dosya Gezgini (Uzantılar + Gizli Dosyalar)".into(),
            description: "Always show file extensions, hidden dotfiles, and open to This PC.".into(),
            tr_description: "Dosya uzantılarını ve gizli dosyaları gösterir, Bu Bilgisayar ile açar.".into(),
            category: "Dev".into(),
            enabled: dev_exp,
        },
        DebloatTweakItem {
            id: "classic_context_menu".into(),
            title: "Classic Instant Right-Click Menu".into(),
            tr_title: "Klasik Anında Sağ Tık Menüsü".into(),
            description: "Restores full Win11 right-click menu (no 'Show more options' click).".into(),
            tr_description: "'Daha fazla seçenek göster' adımını kaldırır, tam menüyü anında açar.".into(),
            category: "Dev".into(),
            enabled: classic_menu,
        },
        DebloatTweakItem {
            id: "disable_ad_tracking".into(),
            title: "Disable Advertising ID & Feedback Popups".into(),
            tr_title: "Reklam Kimliği ve Geri Bildirim Uyarılarını Kapat".into(),
            description: "Disables Windows Advertising ID and 'How likely are you...' nags.".into(),
            tr_description: "Windows Reklam Kimliğini ve geri bildirim pop-up'larını kapatır.".into(),
            category: "Privacy".into(),
            enabled: tracking_off,
        },
        DebloatTweakItem {
            id: "hide_desktop_icons".into(),
            title: "Clean Minimal Desktop (Hide Windows Desktop Icons)".into(),
            tr_title: "Sade Masaüstü (Masaüstü İkonlarını Gizle)".into(),
            description: "Hides desktop shortcut clutter instantly for a pure calm canvas (1-click reversible).".into(),
            tr_description: "Masaüstü ikon karmaşasını anında gizler (tek tıkla geri alınabilir).".into(),
            category: "OS".into(),
            enabled: icons_hidden,
        },
    ];

    let applied_count = tweaks.iter().filter(|t| t.enabled).count();
    let total_count = tweaks.len();
    let has_backup = app_data_dir.join("debloat_backup.json").is_file();

    DebloatSnapshot {
        tweaks,
        has_backup,
        applied_count,
        total_count,
        message: None,
    }
}

pub fn set_debloat_tweak(
    app_data_dir: &Path,
    id: &str,
    enabled: bool,
) -> Result<DebloatSnapshot, String> {
    let mut bak = load_backup(app_data_dir);
    apply_single_tweak(&mut bak, id, enabled)?;
    save_backup(app_data_dir, &bak);
    let mut snap = get_debloat_status(app_data_dir);
    snap.message = Some(format!(
        "{} ({})",
        id,
        if enabled { "enabled" } else { "reverted" }
    ));
    Ok(snap)
}

pub fn apply_dev_debloat_profile(app_data_dir: &Path) -> Result<DebloatSnapshot, String> {
    let mut bak = load_backup(app_data_dir);
    for id in [
        "disable_bing_search",
        "disable_windows_ads",
        "disable_widgets",
        "dev_file_explorer",
        "classic_context_menu",
        "disable_ad_tracking",
    ] {
        apply_single_tweak(&mut bak, id, true)?;
    }
    save_backup(app_data_dir, &bak);
    let mut snap = get_debloat_status(app_data_dir);
    snap.message = Some("VELIQ Dev Profile applied (all 6 tweaks active, original values backed up).".into());
    Ok(snap)
}

pub fn restore_all_debloat_defaults(app_data_dir: &Path) -> Result<DebloatSnapshot, String> {
    let p = app_data_dir.join("debloat_backup.json");
    if p.is_file() {
        let bak = load_backup(app_data_dir);
        #[cfg(windows)]
        {
            let hide_icons_key = format!("{ADV_KEY}||HideIcons");
            let orig_hide_icons = bak.dwords.get(&hide_icons_key).copied();
            for (compound, orig) in bak.dwords {
                if let Some((subkey, name)) = compound.split_once("||") {
                    match orig {
                        Some(v) => {
                            let _ = write_hkcu_dword(subkey, name, v);
                        }
                        None => {
                            delete_hkcu_value(subkey, name);
                        }
                    }
                }
            }
            if let Some(existed) = bak.classic_menu_existed {
                let _ = set_classic_context_menu(existed);
            }
            if let Some(orig_val) = orig_hide_icons {
                set_desktop_icons_visible(orig_val != Some(1));
            }
        }
        let _ = std::fs::remove_file(&p);
    }
    let mut snap = get_debloat_status(app_data_dir);
    snap.message = Some("Restored original Windows user settings cleanly.".into());
    Ok(snap)
}
