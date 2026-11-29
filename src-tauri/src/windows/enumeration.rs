use crate::windows::icon_service::NativeIconService;
use crate::windows::WindowInfo;
use std::collections::{HashMap, HashSet};
use std::ffi::OsString;
use std::os::windows::ffi::OsStringExt;
use std::path::Path;
use windows::Win32::Foundation::{BOOL, CloseHandle, HWND, LPARAM, RECT};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
use windows::Win32::System::Threading::{
    OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
    QueryFullProcessImageNameW,
};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GW_OWNER, GWL_EXSTYLE, GetClassNameW, GetForegroundWindow, GetWindow,
    GetWindowLongW, GetWindowRect, GetWindowThreadProcessId, IsIconic, IsWindow,
    IsWindowVisible, GetWindowTextLengthW, GetWindowTextW, WS_EX_APPWINDOW, WS_EX_NOACTIVATE,
    WS_EX_TOOLWINDOW,
};

const EXCLUDED_CLASSES: &[&str] = &[
    "Progman",
    "WorkerW",
    "Shell_TrayWnd",
    "Shell_SecondaryTrayWnd",
    "Windows.UI.Core.CoreWindow",
    "DummyDWMListenerWindow",
    "EdgeUiInputTopWndClass",
    "EdgeUiInputWndClass",
];

pub struct ScanResult {
    pub windows: Vec<WindowInfo>,
    pub active_hwnd: Option<isize>,
    pub new_icons: HashMap<String, Option<String>>,
}

pub fn scan_windows(
    exclude_pid: u32,
    known_icons: &HashSet<String>,
) -> ScanResult {
    let mut raw_hwnds: Vec<HWND> = Vec::new();

    // SAFETY: `raw_hwnds` lives for the entire duration of the synchronous `EnumWindows` call,
    // and `enum_windows_proc` only pushes valid `HWND` values into the vector.
    unsafe {
        let lparam = LPARAM(&mut raw_hwnds as *mut Vec<HWND> as isize);
        let _ = EnumWindows(Some(enum_windows_proc), lparam);
    }

    // SAFETY: `GetForegroundWindow` is a thread-safe Win32 query returning the current foreground HWND or null.
    let fg_hwnd = unsafe { GetForegroundWindow() };
    let active_hwnd = if fg_hwnd.0 != std::ptr::null_mut() {
        Some(fg_hwnd.0 as isize)
    } else {
        None
    };

    let mut windows = Vec::new();
    let mut new_icons: HashMap<String, Option<String>> = HashMap::new();

    for hwnd in raw_hwnds {
        if !is_taskbar_candidate(hwnd, exclude_pid) {
            continue;
        }
        if let Some(info) = extract_window_info(hwnd, active_hwnd) {
            if !known_icons.contains(&info.app_key) && !new_icons.contains_key(&info.app_key) {
                let icon = NativeIconService::extract_app_icon(Some(hwnd), &info.exe_path);
                new_icons.insert(info.app_key.clone(), icon);
            }
            windows.push(info);
        }
    }

    ScanResult {
        windows,
        active_hwnd,
        new_icons,
    }
}

unsafe extern "system" fn enum_windows_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let hwnds = &mut *(lparam.0 as *mut Vec<HWND>);
    hwnds.push(hwnd);
    BOOL(1)
}

fn is_taskbar_candidate(hwnd: HWND, exclude_pid: u32) -> bool {
    // SAFETY: `hwnd` was obtained from `EnumWindows` and checked with `IsWindow` / `IsWindowVisible`.
    unsafe {
        if !IsWindow(hwnd).as_bool() || !IsWindowVisible(hwnd).as_bool() {
            return false;
        }

        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 || pid == exclude_pid {
            return false;
        }

        let ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        let has_appwindow = (ex_style & WS_EX_APPWINDOW.0) != 0;
        let is_toolwindow = (ex_style & WS_EX_TOOLWINDOW.0) != 0;
        let is_noactivate = (ex_style & WS_EX_NOACTIVATE.0) != 0;

        if is_noactivate && !has_appwindow {
            return false;
        }
        if is_toolwindow && !has_appwindow {
            return false;
        }

        let owner = GetWindow(hwnd, GW_OWNER).unwrap_or(HWND(std::ptr::null_mut()));
        if owner.0 != std::ptr::null_mut() && !has_appwindow {
            return false;
        }

        let mut cloaked: u32 = 0;
        let hr = DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED,
            &mut cloaked as *mut u32 as *mut _,
            std::mem::size_of::<u32>() as u32,
        );
        if hr.is_ok() && cloaked != 0 {
            return false;
        }

        let class_name = get_window_class(hwnd);
        if EXCLUDED_CLASSES.contains(&class_name.as_str()) {
            return false;
        }

        if GetWindowTextLengthW(hwnd) == 0 {
            return false;
        }

        if !IsIconic(hwnd).as_bool() {
            let mut rect = RECT::default();
            if GetWindowRect(hwnd, &mut rect).is_ok() {
                if rect.right - rect.left <= 0 || rect.bottom - rect.top <= 0 {
                    return false;
                }
            }
        }

        true
    }
}

fn extract_window_info(hwnd: HWND, active_hwnd: Option<isize>) -> Option<WindowInfo> {
    let title = get_window_title(hwnd);
    if title.trim().is_empty() {
        return None;
    }

    // SAFETY: `GetWindowThreadProcessId` and `IsIconic` take a valid `HWND`.
    let (pid, is_minimized) = unsafe {
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        (pid, IsIconic(hwnd).as_bool())
    };

    let exe_path = get_process_exe_path(pid).unwrap_or_default();
    let (app_key, app_name) = derive_app_identity(&exe_path, &title, pid);
    let hwnd_val = hwnd.0 as isize;

    Some(WindowInfo {
        hwnd: hwnd_val,
        pid,
        title,
        app_key,
        app_name,
        exe_path,
        is_minimized,
        is_active: active_hwnd == Some(hwnd_val),
    })
}

fn get_window_title(hwnd: HWND) -> String {
    // SAFETY: `GetWindowTextLengthW` and `GetWindowTextW` operate on a valid `HWND` with a properly sized buffer.
    unsafe {
        let len = GetWindowTextLengthW(hwnd);
        if len <= 0 {
            return String::new();
        }
        let mut buf = vec![0u16; (len as usize) + 1];
        let copied = GetWindowTextW(hwnd, &mut buf);
        OsString::from_wide(&buf[..copied as usize])
            .to_string_lossy()
            .into_owned()
    }
}

fn get_window_class(hwnd: HWND) -> String {
    // SAFETY: `GetClassNameW` writes at most `buf.len()` UTF-16 code units into `buf`.
    unsafe {
        let mut buf = [0u16; 256];
        let len = GetClassNameW(hwnd, &mut buf);
        if len <= 0 {
            return String::new();
        }
        OsString::from_wide(&buf[..len as usize])
            .to_string_lossy()
            .into_owned()
    }
}

fn get_process_exe_path(pid: u32) -> Option<String> {
    if pid == 0 {
        return None;
    }
    // SAFETY: `OpenProcess` with `PROCESS_QUERY_LIMITED_INFORMATION` is safe; handle is always closed via `CloseHandle`.
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = [0u16; 1024];
        let mut size = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_WIN32,
            windows::core::PWSTR(buf.as_mut_ptr()),
            &mut size,
        )
        .is_ok();
        let _ = CloseHandle(handle);

        if ok && size > 0 {
            Some(
                OsString::from_wide(&buf[..size as usize])
                    .to_string_lossy()
                    .into_owned(),
            )
        } else {
            None
        }
    }
}

fn derive_app_identity(exe_path: &str, title: &str, pid: u32) -> (String, String) {
    if !exe_path.is_empty() {
        let path = Path::new(exe_path);
        let stem = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("App")
            .to_string();

        // UWP apps hosted inside ApplicationFrameHost.exe share the same host executable;
        // group them by window title or stem so distinct UWP apps don't collide.
        if stem.eq_ignore_ascii_case("ApplicationFrameHost") {
            let key = format!("uwp:{}", title.to_lowercase());
            return (key, title.to_string());
        }

        let pretty = prettify_exe_name(&stem);
        (canonical_app_key(exe_path), pretty)
    } else {
        (format!("pid:{pid}"), title.to_string())
    }
}

pub fn canonical_app_key(exe_path: &str) -> String {
    let lower = exe_path.to_lowercase();
    let stem = Path::new(&lower)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("");

    let is_windows_inbox_or_msix =
        lower.contains("\\windows\\system32\\") || lower.contains("\\windowsapps\\");
    if is_windows_inbox_or_msix
        && matches!(
            stem,
            "notepad" | "mspaint" | "calc" | "snippingtool" | "windowsterminal"
        )
    {
        return format!("inbox:{stem}");
    }

    lower
}

fn prettify_exe_name(stem: &str) -> String {
    match stem.to_lowercase().as_str() {
        "msedge" => "Microsoft Edge".to_string(),
        "chrome" => "Google Chrome".to_string(),
        "brave" => "Brave".to_string(),
        "firefox" => "Firefox".to_string(),
        "opera" => "Opera".to_string(),
        "explorer" => "File Explorer".to_string(),
        "code" => "VS Code".to_string(),
        "code - insiders" => "VS Code Insiders".to_string(),
        "cursor" => "Cursor".to_string(),
        "devenv" => "Visual Studio".to_string(),
        "windowsterminal" | "wt" => "Terminal".to_string(),
        "powershell" | "pwsh" => "PowerShell".to_string(),
        "cmd" => "Command Prompt".to_string(),
        "winword" => "Word".to_string(),
        "excel" => "Excel".to_string(),
        "powerpnt" => "PowerPoint".to_string(),
        "olk" | "outlook" => "Outlook".to_string(),
        "ms-teams" | "teams" => "Teams".to_string(),
        "slack" => "Slack".to_string(),
        "discord" => "Discord".to_string(),
        "spotify" => "Spotify".to_string(),
        "telegram" => "Telegram".to_string(),
        "whatsapp" => "WhatsApp".to_string(),
        "obs64" | "obs32" => "OBS Studio".to_string(),
        "taskmgr" => "Task Manager".to_string(),
        "notepad" => "Notepad".to_string(),
        "notepad++" => "Notepad++".to_string(),
        "mspaint" => "Paint".to_string(),
        "snippingtool" => "Snipping Tool".to_string(),
        "calc" | "calculatorapp" => "Calculator".to_string(),
        "sldworks" => "SOLIDWORKS".to_string(),
        "acad" => "AutoCAD".to_string(),
        "blender" => "Blender".to_string(),
        "steam" | "steamwebhelper" => "Steam".to_string(),
        "vlc" => "VLC".to_string(),
        _ => {
            let mut chars = stem.chars();
            match chars.next() {
                None => "App".to_string(),
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
            }
        }
    }
}

pub fn extract_icon_for_exe(exe_path: &str) -> Option<String> {
    NativeIconService::extract_app_icon(None, exe_path)
}
