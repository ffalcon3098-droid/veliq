use serde::{Deserialize, Serialize};
use windows::Win32::Foundation::{HWND, POINT, RECT};
use windows::Win32::UI::WindowsAndMessaging::{
    GetWindowPlacement, GetWindowRect, IsIconic, IsWindow, IsZoomed, SetWindowPlacement,
    SetWindowPos, ShowWindow, HWND_TOP, SW_RESTORE, SW_SHOWMAXIMIZED, SW_SHOWMINIMIZED,
    SW_SHOWNORMAL, SWP_NOACTIVATE, SWP_SHOWWINDOW, WINDOWPLACEMENT, WINDOWPLACEMENT_FLAGS,
};

const SKIP_STEMS: &[&str] = &[
    "applicationframehost",
    "shellexperiencehost",
    "searchhost",
    "startmenuexperiencehost",
    "textinputhost",
    "lockapp",
    "systemsettings",
    "runtimebroker",
    "dllhost",
    "sihost",
    "ctfmon",
    "conhost",
    "msedgewebview2",
    "veliq",
    "widgetservice",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutWindow {
    pub exe_path: String,
    pub title: String,
    pub app_name: String,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub minimized: bool,
    pub maximized: bool,
    /// Win32 `WINDOWPLACEMENT.showCmd`. Zero means the older minimized/maximized flags.
    #[serde(default)]
    pub show_cmd: u32,
    /// `WINDOWPLACEMENT.flags` without `WPF_ASYNCWINDOWPLACEMENT`.
    #[serde(default)]
    pub placement_flags: u32,
    #[serde(default)]
    pub min_x: i32,
    #[serde(default)]
    pub min_y: i32,
    /// Screen rectangle while the window is open. Maximized windows keep their restore size in `x`/`y`.
    #[serde(default)]
    pub visual_x: i32,
    #[serde(default)]
    pub visual_y: i32,
    #[serde(default)]
    pub visual_width: i32,
    #[serde(default)]
    pub visual_height: i32,
}

#[derive(Debug, Clone)]
pub struct LiveWindow {
    pub hwnd: isize,
    pub exe_path: String,
    pub title: String,
}

pub struct WindowFrame {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub minimized: bool,
    pub maximized: bool,
    pub show_cmd: u32,
    pub placement_flags: u32,
    pub min_x: i32,
    pub min_y: i32,
    pub visual_x: i32,
    pub visual_y: i32,
    pub visual_width: i32,
    pub visual_height: i32,
}

pub fn norm_exe(path: &str) -> String {
    path.trim()
        .trim_start_matches(r"\\?\")
        .replace('/', "\\")
        .to_lowercase()
}

pub fn layout_skips_exe(path: &str) -> bool {
    let stem = std::path::Path::new(path.trim().trim_start_matches(r"\\?\"))
        .file_stem()
        .and_then(|name| name.to_str())
        .unwrap_or("")
        .to_lowercase();
    SKIP_STEMS.iter().any(|name| stem == *name)
}

pub fn read_frame(hwnd_val: isize) -> Option<WindowFrame> {
    let hwnd = HWND(hwnd_val as *mut _);
    unsafe {
        if hwnd.0.is_null() || !IsWindow(hwnd).as_bool() {
            return None;
        }
        let mut placement = WINDOWPLACEMENT {
            length: std::mem::size_of::<WINDOWPLACEMENT>() as u32,
            flags: WINDOWPLACEMENT_FLAGS(0),
            showCmd: 0,
            ptMinPosition: POINT { x: 0, y: 0 },
            ptMaxPosition: POINT { x: 0, y: 0 },
            rcNormalPosition: RECT::default(),
        };
        if GetWindowPlacement(hwnd, &mut placement).is_err() {
            return None;
        }
        let rect = placement.rcNormalPosition;
        let width = rect.right - rect.left;
        let height = rect.bottom - rect.top;
        if width < 40 || height < 40 {
            return None;
        }
        let show = placement.showCmd;
        let mut minimized = show == SW_SHOWMINIMIZED.0 as u32 || show == 7;
        let mut maximized = show == SW_SHOWMAXIMIZED.0 as u32;
        if IsIconic(hwnd).as_bool() {
            minimized = true;
            maximized = false;
        } else if !minimized && IsZoomed(hwnd).as_bool() {
            maximized = true;
        }
        let mut screen = RECT::default();
        let visual = if minimized || GetWindowRect(hwnd, &mut screen).is_err() {
            (0, 0, 0, 0)
        } else {
            let visual_width = screen.right - screen.left;
            let visual_height = screen.bottom - screen.top;
            if visual_width > 40 && visual_height > 30 {
                (screen.left, screen.top, visual_width, visual_height)
            } else {
                (rect.left, rect.top, width, height)
            }
        };
        Some(WindowFrame {
            x: rect.left,
            y: rect.top,
            width,
            height,
            minimized,
            maximized,
            show_cmd: show,
            placement_flags: placement.flags.0 & !0x0004,
            min_x: placement.ptMinPosition.x,
            min_y: placement.ptMinPosition.y,
            visual_x: visual.0,
            visual_y: visual.1,
            visual_width: visual.2,
            visual_height: visual.3,
        })
    }
}

pub fn place_window(hwnd_val: isize, saved: &LayoutWindow) -> bool {
    let hwnd = HWND(hwnd_val as *mut _);
    let show = if saved.minimized {
        SW_SHOWMINIMIZED
    } else if saved.maximized {
        SW_SHOWMAXIMIZED
    } else {
        SW_SHOWNORMAL
    };
    unsafe {
        if hwnd.0.is_null() || !IsWindow(hwnd).as_bool() {
            return false;
        }
        let show_cmd = if saved.show_cmd != 0 {
            saved.show_cmd
        } else {
            show.0 as u32
        };
        let maximized = saved.maximized || show_cmd == SW_SHOWMAXIMIZED.0 as u32;
        let minimized = saved.minimized || show_cmd == SW_SHOWMINIMIZED.0 as u32 || show_cmd == 7;
        // Put a maximized window back on the monitor where it actually was, not its restore rectangle.
        if maximized && !minimized && saved.visual_width > 80 && saved.visual_height > 60 {
            if IsIconic(hwnd).as_bool() || IsZoomed(hwnd).as_bool() {
                let _ = ShowWindow(hwnd, SW_RESTORE);
            }
            let _ = SetWindowPos(
                hwnd,
                HWND_TOP,
                saved.visual_x,
                saved.visual_y,
                saved.visual_width,
                saved.visual_height,
                SWP_NOACTIVATE | SWP_SHOWWINDOW,
            );
            let _ = ShowWindow(hwnd, SW_SHOWMAXIMIZED);
            return true;
        }
        // A window that is already maximized ignores a new monitor until it is restored.
        if maximized {
            let _ = ShowWindow(hwnd, SW_RESTORE);
        }
        let placement = WINDOWPLACEMENT {
            length: std::mem::size_of::<WINDOWPLACEMENT>() as u32,
            flags: WINDOWPLACEMENT_FLAGS(saved.placement_flags & !0x0004),
            showCmd: show_cmd,
            ptMinPosition: POINT {
                x: saved.min_x,
                y: saved.min_y,
            },
            ptMaxPosition: POINT { x: 0, y: 0 },
            rcNormalPosition: RECT {
                left: saved.x,
                top: saved.y,
                right: saved.x.saturating_add(saved.width.max(40)),
                bottom: saved.y.saturating_add(saved.height.max(40)),
            },
        };
        if SetWindowPlacement(hwnd, &placement).is_err() {
            return false;
        }
        let follow = if minimized {
            SW_SHOWMINIMIZED
        } else if maximized {
            SW_SHOWMAXIMIZED
        } else {
            SW_SHOWNORMAL
        };
        let _ = ShowWindow(hwnd, follow);
        true
    }
}

fn exe_key(path: &str) -> String {
    norm_exe(path)
}

pub fn desks_differ(saved: &[LayoutWindow], live: &[LayoutWindow]) -> bool {
    if saved.is_empty() {
        return false;
    }
    if saved.len() != live.len() {
        return true;
    }
    let mut used = vec![false; live.len()];
    for item in saved {
        let key = exe_key(&item.exe_path);
        let mut best: Option<(usize, i32)> = None;
        for (index, other) in live.iter().enumerate() {
            if used[index] || exe_key(&other.exe_path) != key {
                continue;
            }
            if other.minimized != item.minimized || other.maximized != item.maximized {
                continue;
            }
            let (ax, ay, aw, ah, bx, by, bw, bh) = if item.maximized
                && other.maximized
                && item.visual_width > 40
                && item.visual_height > 30
                && other.visual_width > 40
                && other.visual_height > 30
            {
                (
                    item.visual_x,
                    item.visual_y,
                    item.visual_width,
                    item.visual_height,
                    other.visual_x,
                    other.visual_y,
                    other.visual_width,
                    other.visual_height,
                )
            } else {
                (
                    item.x,
                    item.y,
                    item.width,
                    item.height,
                    other.x,
                    other.y,
                    other.width,
                    other.height,
                )
            };
            let dx = (bx - ax).abs();
            let dy = (by - ay).abs();
            let dw = (bw - aw).abs();
            let dh = (bh - ah).abs();
            if dx > 24 || dy > 24 || dw > 48 || dh > 48 {
                continue;
            }
            let score = dx + dy;
            if best.map(|(_, prev)| score < prev).unwrap_or(true) {
                best = Some((index, score));
            }
        }
        match best {
            Some((index, _)) => used[index] = true,
            None => return true,
        }
    }
    false
}

fn title_rank(saved: &str, live: &str) -> u8 {
    let saved = saved.trim();
    let live = live.trim();
    if saved.is_empty() || live.is_empty() {
        return 0;
    }
    if saved.eq_ignore_ascii_case(live) {
        3
    } else if live.to_lowercase().contains(&saved.to_lowercase())
        || saved.to_lowercase().contains(&live.to_lowercase())
    {
        2
    } else {
        1
    }
}

pub fn pair_windows(saved: &[LayoutWindow], live: &[LiveWindow]) -> Vec<(usize, isize)> {
    let mut used = vec![false; live.len()];
    let mut pairs = Vec::new();
    for (index, item) in saved.iter().enumerate() {
        let key = exe_key(&item.exe_path);
        let mut best: Option<(usize, u8)> = None;
        for (live_index, window) in live.iter().enumerate() {
            if used[live_index] || exe_key(&window.exe_path) != key {
                continue;
            }
            let rank = title_rank(&item.title, &window.title);
            if best.map(|(_, rank_now)| rank > rank_now).unwrap_or(true) {
                best = Some((live_index, rank));
            }
        }
        if let Some((live_index, _)) = best {
            used[live_index] = true;
            pairs.push((index, live[live_index].hwnd));
        }
    }
    pairs
}

#[cfg(test)]
mod tests {
    use super::*;

    fn saved(exe: &str, title: &str) -> LayoutWindow {
        LayoutWindow {
            exe_path: exe.into(),
            title: title.into(),
            app_name: "App".into(),
            x: 10,
            y: 20,
            width: 800,
            height: 600,
            minimized: false,
            maximized: false,
            show_cmd: 1,
            placement_flags: 0,
            min_x: 0,
            min_y: 0,
            visual_x: 0,
            visual_y: 0,
            visual_width: 0,
            visual_height: 0,
        }
    }

    #[test]
    fn pairs_same_exe_by_closest_title() {
        let saved = vec![saved(r"C:\Apps\Code.exe", "veliq — Visual Studio Code")];
        let live = vec![
            LiveWindow {
                hwnd: 1,
                exe_path: r"c:\apps\code.exe".into(),
                title: "notes.txt — Visual Studio Code".into(),
            },
            LiveWindow {
                hwnd: 2,
                exe_path: r"C:\Apps\Code.exe".into(),
                title: "veliq — Visual Studio Code".into(),
            },
        ];
        assert_eq!(pair_windows(&saved, &live), vec![(0, 2)]);
    }

    #[test]
    fn shell_hosts_are_not_layout_programs() {
        assert!(layout_skips_exe(r"C:\Windows\System32\ApplicationFrameHost.exe"));
        assert!(!layout_skips_exe(r"C:\Apps\Code.exe"));
        assert_eq!(
            norm_exe(r"\\?\C:\Apps\Code.exe"),
            norm_exe(r"c:\apps\code.exe")
        );
    }

    #[test]
    fn moved_window_counts_as_a_different_desk() {
        let saved = vec![saved(r"C:\Apps\Code.exe", "veliq")];
        let mut live = saved.clone();
        assert!(!desks_differ(&saved, &live));
        live[0].x += 200;
        assert!(desks_differ(&saved, &live));
    }

    #[test]
    fn maximized_window_drift_checks_visual_bounds() {
        let mut a = saved(r"C:\Apps\Code.exe", "veliq");
        a.maximized = true;
        a.visual_x = 0;
        a.visual_y = 0;
        a.visual_width = 1920;
        a.visual_height = 1040;
        let mut b = a.clone();
        assert!(!desks_differ(&[a.clone()], &[b.clone()]));
        b.visual_x = 1920;
        assert!(desks_differ(&[a], &[b]));
    }
}
