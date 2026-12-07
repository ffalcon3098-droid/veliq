pub mod activation;
pub mod picker;
pub mod placement;
pub mod preview;
pub mod enumeration;
pub mod icon_service;
pub mod monitors;
pub mod shell_hooks;
pub mod taskbar;
pub mod tiler;
pub mod tracking;
pub mod wallpaper;

use crate::settings::PinnedApp;
use crate::windows::enumeration::extract_icon_for_exe;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, RwLock};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowInfo {
    pub hwnd: isize,
    pub pid: u32,
    pub title: String,
    pub app_key: String,
    pub app_name: String,
    pub exe_path: String,
    pub is_minimized: bool,
    pub is_active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppGroup {
    pub app_key: String,
    pub app_name: String,
    pub exe_path: String,
    pub icon_data_url: Option<String>,
    pub windows: Vec<WindowInfo>,
    pub is_active: bool,
    pub is_pinned: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfo {
    pub index: usize,
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub work_x: i32,
    pub work_y: i32,
    pub work_width: i32,
    pub work_height: i32,
    pub dpi: u32,
    pub scale_factor: f64,
    pub is_primary: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DockSnapshot {
    pub apps: Vec<AppGroup>,
    pub active_hwnd: Option<isize>,
    pub composition_enabled: bool,
    pub is_fullscreen_hidden: bool,
}

#[derive(Debug, Default)]
pub struct WindowRegistry {
    pub windows: Vec<WindowInfo>,
    pub active_hwnd: Option<isize>,
    /// Last foreground window that belongs to another program. The orbit and the dock are not it.
    pub last_user_hwnd: Option<isize>,
    pub icon_cache: HashMap<String, Option<String>>,
    pub app_order: Vec<String>,
}

impl WindowRegistry {
    pub fn new() -> Arc<RwLock<Self>> {
        Arc::new(RwLock::new(Self::default()))
    }

    pub fn update_from_scan(
        &mut self,
        scanned: Vec<WindowInfo>,
        active_hwnd: Option<isize>,
        new_icons: HashMap<String, Option<String>>,
    ) -> bool {
        let icons_added = !new_icons.is_empty();
        for (k, v) in new_icons {
            // Do not permanently cache `None` (window icons may appear after startup), and cap cache size.
            if v.is_some() {
                if self.icon_cache.len() >= 128 && !self.icon_cache.contains_key(&k) {
                    if let Some(evict_k) = self.icon_cache.keys().next().cloned() {
                        self.icon_cache.remove(&evict_k);
                    }
                }
                self.icon_cache.insert(k, v);
            }
        }

        let changed = icons_added || self.windows != scanned || self.active_hwnd != active_hwnd;

        // Maintain stable ordering of apps as they appear, removing closed ones.
        let present_keys: std::collections::HashSet<String> =
            scanned.iter().map(|w| w.app_key.clone()).collect();

        self.app_order.retain(|k| present_keys.contains(k));
        for w in &scanned {
            if !self.app_order.contains(&w.app_key) {
                self.app_order.push(w.app_key.clone());
            }
        }

        if scanned.iter().any(|window| Some(window.hwnd) == active_hwnd) {
            self.last_user_hwnd = active_hwnd;
        } else if self
            .last_user_hwnd
            .is_some_and(|hwnd| !scanned.iter().any(|window| window.hwnd == hwnd))
        {
            self.last_user_hwnd = None;
        }

        self.windows = scanned;
        self.active_hwnd = active_hwnd;
        changed
    }

    pub fn build_app_groups(&mut self, pinned_apps: &[PinnedApp]) -> Vec<AppGroup> {
        let mut grouped: BTreeMap<String, Vec<WindowInfo>> = BTreeMap::new();
        for win in &self.windows {
            grouped
                .entry(win.app_key.clone())
                .or_default()
                .push(win.clone());
        }

        let mut result = Vec::new();
        let mut seen = std::collections::HashSet::new();

        // First emit pinned apps in user order (both running and closed)
        for pinned in pinned_apps {
            let norm = pinned.app_key.to_lowercase();
            seen.insert(norm.clone());

            let icon = if let Some(cached) = self.icon_cache.get(&norm) {
                cached.clone()
            } else {
                let extracted = extract_icon_for_exe(&pinned.exe_path);
                self.icon_cache.insert(norm.clone(), extracted.clone());
                extracted
            };

            if let Some(wins) = grouped.remove(&norm) {
                let first = &wins[0];
                let is_active = wins.iter().any(|w| w.is_active);
                let display_name = if !pinned.app_name.trim().is_empty() {
                    pinned.app_name.clone()
                } else {
                    first.app_name.clone()
                };
                result.push(AppGroup {
                    app_key: norm,
                    app_name: display_name,
                    exe_path: first.exe_path.clone(),
                    icon_data_url: icon,
                    windows: wins,
                    is_active,
                    is_pinned: true,
                });
            } else {
                result.push(AppGroup {
                    app_key: norm,
                    app_name: pinned.app_name.clone(),
                    exe_path: pinned.exe_path.clone(),
                    icon_data_url: icon,
                    windows: Vec::new(),
                    is_active: false,
                    is_pinned: true,
                });
            }
        }

        // Then emit running unpinned apps in stable discovery order
        for app_key in &self.app_order {
            if seen.contains(app_key) {
                continue;
            }
            if let Some(wins) = grouped.remove(app_key) {
                let first = &wins[0];
                let is_active = wins.iter().any(|w| w.is_active);
                result.push(AppGroup {
                    app_key: app_key.clone(),
                    app_name: first.app_name.clone(),
                    exe_path: first.exe_path.clone(),
                    icon_data_url: self.icon_cache.get(app_key).cloned().flatten(),
                    windows: wins,
                    is_active,
                    is_pinned: false,
                });
            }
        }

        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn groups_multiple_windows_and_removes_closed_apps() {
        let mut reg = WindowRegistry::default();
        let w1 = WindowInfo {
            hwnd: 101,
            pid: 1000,
            title: "Doc 1".to_string(),
            app_key: "c:\\app\\editor.exe".to_string(),
            app_name: "Editor".to_string(),
            exe_path: "C:\\App\\editor.exe".to_string(),
            is_minimized: false,
            is_active: false,
        };
        let w2 = WindowInfo {
            hwnd: 102,
            pid: 1000,
            title: "Doc 2".to_string(),
            app_key: "c:\\app\\editor.exe".to_string(),
            app_name: "Editor".to_string(),
            exe_path: "C:\\App\\editor.exe".to_string(),
            is_minimized: false,
            is_active: true,
        };
        let w3 = WindowInfo {
            hwnd: 201,
            pid: 2000,
            title: "Browser".to_string(),
            app_key: "c:\\app\\browser.exe".to_string(),
            app_name: "Browser".to_string(),
            exe_path: "C:\\App\\browser.exe".to_string(),
            is_minimized: false,
            is_active: false,
        };

        let mut icons = HashMap::new();
        icons.insert("c:\\app\\editor.exe".to_string(), Some("data:image/png;base64,AA==".to_string()));
        reg.update_from_scan(vec![w1.clone(), w2.clone(), w3], Some(102), icons);

        let groups = reg.build_app_groups(&[]);
        assert_eq!(groups.len(), 2);
        assert_eq!(groups[0].windows.len(), 2);
        assert!(groups[0].is_active);
        assert!(!groups[1].is_active);

        // Simulate browser closing
        reg.update_from_scan(vec![w1, w2], Some(102), HashMap::new());
        let groups_after = reg.build_app_groups(&[]);
        assert_eq!(groups_after.len(), 1);
        assert_eq!(groups_after[0].app_name, "Editor");
    }

    #[test]
    fn live_windows_and_monitors_enumeration_succeeds() {
        let monitors = monitors::get_monitors();
        assert!(!monitors.is_empty(), "Expected at least one monitor on Windows");
        let scan = enumeration::scan_windows(std::process::id(), &HashSet::new());
        // Verify scan completes without panicking and returns valid structured entries
        for w in &scan.windows {
            assert_ne!(w.hwnd, 0);
            assert!(!w.title.is_empty());
        }
    }

    #[test]
    fn live_notepad_discovery_minimize_restore_and_close() {
        use std::process::Command;
        use std::thread;
        use std::time::Duration;
        use ::windows::Win32::Foundation::HWND;
        use ::windows::Win32::UI::WindowsAndMessaging::IsIconic;

        let mut child = Command::new("notepad.exe")
            .spawn()
            .expect("Failed to launch notepad.exe");

        let mut found_hwnd: Option<isize> = None;
        for _ in 0..30 {
            thread::sleep(Duration::from_millis(120));
            let scan = enumeration::scan_windows(std::process::id(), &HashSet::new());
            if let Some(w) = scan
                .windows
                .iter()
                .find(|w| w.exe_path.to_lowercase().ends_with("notepad.exe"))
            {
                found_hwnd = Some(w.hwnd);
                break;
            }
        }

        let hwnd_val = found_hwnd.expect("Notepad window was not discovered by scan_windows");
        let hwnd = HWND(hwnd_val as *mut _);

        // Minimize (poll briefly for Windows 11 animation/state transition)
        assert!(activation::minimize_window(hwnd_val));
        let mut minimized = false;
        for _ in 0..15 {
            thread::sleep(Duration::from_millis(100));
            if unsafe { IsIconic(hwnd).as_bool() } {
                minimized = true;
                break;
            }
        }
        assert!(minimized, "Expected Notepad to be minimized");

        // Restore via activate_window
        let res = activation::activate_window(hwnd_val);
        assert!(res.restored, "Expected activate_window to restore minimized Notepad");
        let mut restored = false;
        for _ in 0..15 {
            thread::sleep(Duration::from_millis(100));
            if !unsafe { IsIconic(hwnd).as_bool() } {
                restored = true;
                break;
            }
        }
        assert!(restored, "Expected Notepad to be restored");

        // Close politely via WM_CLOSE
        assert!(activation::close_window(hwnd_val));
        for _ in 0..20 {
            if let Ok(Some(_)) = child.try_wait() {
                break;
            }
            thread::sleep(Duration::from_millis(100));
        }
        let _ = child.kill();
        let _ = child.wait();
    }

    #[test]
    fn default_pinned_apps_extract_crisp_icons() {
        let defaults = crate::settings::default_pinned_apps();
        assert!(!defaults.is_empty(), "Expected at least one default Windows app");
        for app in &defaults {
            let icon = icon_service::NativeIconService::extract_app_icon(None, &app.exe_path);
            assert!(
                icon.as_ref().map(|s| s.starts_with("data:image/png;base64,")).unwrap_or(false),
                "Expected PNG icon data URL for {}",
                app.app_name
            );
        }
    }
}
