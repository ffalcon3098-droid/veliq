use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledAppEntry {
    pub id: String,
    pub name: String,
    pub path: String,
    pub category: String, // "dev" | "browser" | "media" | "system" | "app"
    pub icon_data_url: Option<String>,
}

static APPS_CACHE: OnceLock<Mutex<Option<(Instant, Vec<InstalledAppEntry>)>>> = OnceLock::new();

fn categorize_app(name: &str) -> &'static str {
    let n = name.to_ascii_lowercase();
    if n.contains("code")
        || n.contains("cursor")
        || n.contains("windsurf")
        || n.contains("zed")
        || n.contains("terminal")
        || n.contains("powershell")
        || n.contains("git")
        || n.contains("docker")
        || n.contains("postman")
        || n.contains("studio")
        || n.contains("intellij")
        || n.contains("pycharm")
        || n.contains("webstorm")
        || n.contains("sublime")
        || n.contains("wsl")
        || n.contains("node")
        || n.contains("python")
        || n.contains("claude")
        || n.contains("antigravity")
    {
        "dev"
    } else if n.contains("chrome")
        || n.contains("edge")
        || n.contains("firefox")
        || n.contains("brave")
        || n.contains("arc")
        || n.contains("opera")
        || n.contains("zen")
    {
        "browser"
    } else if n.contains("spotify")
        || n.contains("vlc")
        || n.contains("obs")
        || n.contains("discord")
        || n.contains("steam")
        || n.contains("figma")
        || n.contains("blender")
        || n.contains("photoshop")
        || n.contains("league")
        || n.contains("riot")
    {
        "media"
    } else if n.contains("task manager")
        || n.contains("settings")
        || n.contains("control panel")
        || n.contains("registry")
        || n.contains("command prompt")
        || n.contains("notepad")
        || n.contains("calculator")
    {
        "system"
    } else {
        "app"
    }
}

fn is_noise_shortcut(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    n.contains("uninstall")
        || n.contains("readme")
        || n.contains("documentation")
        || n.contains("manual")
        || n.contains("help")
        || n.contains("license")
        || n.contains("website")
        || n.contains("release notes")
        || n.contains("kaldır")
        || n.contains("kaldir")
}

fn scan_start_menu_dir(
    dir: &Path,
    depth: usize,
    seen: &mut HashSet<String>,
    out: &mut Vec<InstalledAppEntry>,
) {
    if depth > 3 {
        return;
    }
    let Ok(rd) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in rd.flatten() {
        let p = entry.path();
        if p.is_dir() {
            scan_start_menu_dir(&p, depth + 1, seen, out);
            continue;
        }
        let ext = p
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if ext != "lnk" && ext != "exe" {
            continue;
        }
        let Some(stem) = p.file_stem().and_then(|s| s.to_str()) else {
            continue;
        };
        let name = stem.trim().to_string();
        if name.is_empty() || is_noise_shortcut(&name) {
            continue;
        }
        let key = name.to_ascii_lowercase();
        if !seen.insert(key.clone()) {
            continue;
        }
        out.push(InstalledAppEntry {
            id: key,
            category: categorize_app(&name).to_string(),
            name,
            path: p.to_string_lossy().to_string(),
            icon_data_url: None,
        });
    }
}

fn resolve_builtin_icon_path(path: &str) -> Option<String> {
    let sys32 = PathBuf::from("C:\\Windows\\System32");
    match path {
        "powershell.exe" => Some(
            sys32
                .join("WindowsPowerShell\\v1.0\\powershell.exe")
                .to_string_lossy()
                .to_string(),
        ),
        "taskmgr.exe" => Some(sys32.join("Taskmgr.exe").to_string_lossy().to_string()),
        "calc.exe" => Some(sys32.join("calc.exe").to_string_lossy().to_string()),
        "notepad.exe" => Some(sys32.join("notepad.exe").to_string_lossy().to_string()),
        "wt.exe" => {
            if let Ok(local) = std::env::var("LOCALAPPDATA") {
                let p = PathBuf::from(local).join("Microsoft\\WindowsApps\\wt.exe");
                if p.is_file() {
                    return Some(p.to_string_lossy().to_string());
                }
            }
            None
        }
        _ => None,
    }
}

pub fn list_installed_apps() -> Vec<InstalledAppEntry> {
    let cache = APPS_CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = cache.lock() {
        if let Some((ts, ref cached)) = *guard {
            if ts.elapsed() < Duration::from_secs(300) {
                return cached.clone();
            }
        }
    }

    let mut seen = HashSet::new();
    let mut out = Vec::new();

    if let Ok(prog_data) = std::env::var("ProgramData") {
        let common_start = PathBuf::from(prog_data)
            .join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs");
        scan_start_menu_dir(&common_start, 0, &mut seen, &mut out);
    }
    if let Ok(appdata) = std::env::var("APPDATA") {
        let user_start = PathBuf::from(appdata)
            .join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs");
        scan_start_menu_dir(&user_start, 0, &mut seen, &mut out);
    }

    let builtins = [
        ("Windows Terminal", "wt.exe", "dev"),
        ("PowerShell", "powershell.exe", "dev"),
        ("Task Manager", "taskmgr.exe", "system"),
        ("Windows Settings", "ms-settings:", "system"),
        ("Calculator", "calc.exe", "system"),
        ("Notepad", "notepad.exe", "app"),
    ];
    for (name, path, cat) in builtins {
        let key = name.to_ascii_lowercase();
        if seen.insert(key.clone()) {
            out.push(InstalledAppEntry {
                id: key,
                name: name.to_string(),
                path: path.to_string(),
                category: cat.to_string(),
                icon_data_url: None,
            });
        }
    }

    out.sort_by(|a, b| {
        let rank = |c: &str| match c {
            "dev" => 0,
            "browser" => 1,
            "media" => 2,
            "app" => 3,
            _ => 4,
        };
        rank(&a.category)
            .cmp(&rank(&b.category))
            .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
    });

    // Extract real native Windows icons for the top 84 apps (cached in memory for 5 min)
    #[cfg(windows)]
    for entry in out.iter_mut().take(84) {
        let icon_src = if Path::new(&entry.path).is_file() {
            Some(entry.path.clone())
        } else {
            resolve_builtin_icon_path(&entry.path)
        };
        if let Some(src) = icon_src {
            entry.icon_data_url =
                crate::windows::icon_service::NativeIconService::extract_app_icon(None, &src);
        }
    }

    if let Ok(mut guard) = cache.lock() {
        *guard = Some((Instant::now(), out.clone()));
    }
    out
}

pub fn launch_installed_app(path: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows::core::PCWSTR;
        use windows::Win32::UI::Shell::ShellExecuteW;
        use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        let trimmed = path.trim();
        if trimmed.is_empty() || trimmed.contains('\0') {
            return Err("Empty launch path".into());
        }
        if trimmed.starts_with("\\\\") || trimmed.starts_with("//") {
            return Err("Refusing to launch UNC network path.".into());
        }
        let verb: Vec<u16> = "open".encode_utf16().chain(std::iter::once(0)).collect();
        let target: Vec<u16> = trimmed.encode_utf16().chain(std::iter::once(0)).collect();
        let h = unsafe {
            ShellExecuteW(
                None,
                PCWSTR(verb.as_ptr()),
                PCWSTR(target.as_ptr()),
                PCWSTR::null(),
                PCWSTR::null(),
                SW_SHOWNORMAL,
            )
        };
        if (h.0 as isize) <= 32 {
            return Err(format!("Launch failed (code {})", h.0 as isize));
        }
    }
    Ok(())
}

pub fn run_power_action(action: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        use windows::Win32::System::Power::SetSuspendState;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        match action {
            "lock" => {
                std::process::Command::new("rundll32.exe")
                    .args(["user32.dll,LockWorkStation"])
                    .creation_flags(CREATE_NO_WINDOW)
                    .spawn()
                    .map_err(|e| format!("Lock failed: {e}"))?;
            }
            "sleep" => {
                // Direct Win32 SetSuspendState(hibernate=false) avoids rundll32's infamous hibernate bug
                let ok = unsafe { SetSuspendState(false, false, false) };
                if !ok.as_bool() {
                    return Err("Sleep request failed.".into());
                }
            }
            "restart" => {
                std::process::Command::new("shutdown.exe")
                    .args(["/r", "/t", "2"])
                    .creation_flags(CREATE_NO_WINDOW)
                    .spawn()
                    .map_err(|e| format!("Restart failed: {e}"))?;
            }
            "shutdown" => {
                std::process::Command::new("shutdown.exe")
                    .args(["/s", "/t", "2"])
                    .creation_flags(CREATE_NO_WINDOW)
                    .spawn()
                    .map_err(|e| format!("Shutdown failed: {e}"))?;
            }
            _ => return Err(format!("Unknown power action: {action}")),
        }
    }
    Ok(())
}
