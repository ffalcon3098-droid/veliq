use base64::Engine;
use serde::Serialize;
use std::time::{SystemTime, UNIX_EPOCH};
use windows::Win32::Foundation::HWND;
use windows::Win32::UI::WindowsAndMessaging::{
    GetWindowTextW, IsHungAppWindow, IsIconic, IsWindow,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchdogStatus {
    pub watched_hwnd: Option<isize>,
    pub watched_title: Option<String>,
    /// `"idle" | "alive" | "hung" | "closed" | "minimized"`
    pub state: String,
    pub game_auto_sleep_active: bool,
    pub is_fullscreen: bool,
    pub checked_at_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchdogSnapshotResult {
    pub status: WatchdogStatus,
    pub image_data_url: Option<String>,
    pub frame_hash: Option<u64>,
    pub frame_changed: Option<bool>,
    pub static_streak: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GamePingResult {
    pub host: String,
    pub resolved_ip: Option<String>,
    pub min_ms: Option<u32>,
    pub avg_ms: Option<u32>,
    pub max_ms: Option<u32>,
    pub jitter_ms: Option<u32>,
    pub loss_percent: u8,
    pub samples: Vec<Option<u32>>,
    pub detail: String,
}

pub fn summarize_ping_samples(
    host: &str,
    resolved_ip: Option<String>,
    samples: Vec<Option<u32>>,
) -> GamePingResult {
    let total = samples.len().max(1);
    let ok_vals: Vec<u32> = samples.iter().copied().flatten().collect();
    let lost = total.saturating_sub(ok_vals.len());
    let loss_percent = ((lost * 100) / total).min(100) as u8;

    if ok_vals.is_empty() {
        return GamePingResult {
            host: host.to_string(),
            resolved_ip,
            min_ms: None,
            avg_ms: None,
            max_ms: None,
            jitter_ms: None,
            loss_percent: 100,
            samples,
            detail: "No ICMP reply (100% loss)".to_string(),
        };
    }

    let min_ms = *ok_vals.iter().min().unwrap_or(&0);
    let max_ms = *ok_vals.iter().max().unwrap_or(&0);
    let sum: u64 = ok_vals.iter().map(|&v| v as u64).sum();
    let avg_ms = (sum / ok_vals.len() as u64) as u32;
    let jitter_ms = if ok_vals.len() >= 2 {
        let mut delta_sum: u64 = 0;
        for w in ok_vals.windows(2) {
            delta_sum += w[0].abs_diff(w[1]) as u64;
        }
        (delta_sum / (ok_vals.len() - 1) as u64) as u32
    } else {
        0
    };

    GamePingResult {
        host: host.to_string(),
        resolved_ip,
        min_ms: Some(min_ms),
        avg_ms: Some(avg_ms),
        max_ms: Some(max_ms),
        jitter_ms: Some(jitter_ms),
        loss_percent,
        samples,
        detail: format!("{avg_ms}ms avg · ±{jitter_ms}ms jitter · {loss_percent}% loss"),
    }
}

/// Sends 3 lightweight sequential ICMP echo packets to measure latency, jitter, and packet loss.
pub fn ping_game_server(host: &str) -> GamePingResult {
    let trimmed = host.trim();
    if trimmed.is_empty() {
        return GamePingResult {
            host: String::new(),
            resolved_ip: None,
            min_ms: None,
            avg_ms: None,
            max_ms: None,
            jitter_ms: None,
            loss_percent: 100,
            samples: Vec::new(),
            detail: "Enter a host or IP".to_string(),
        };
    }
    let Some(ip) = crate::widgets::industrial::resolve_ipv4(trimmed) else {
        return GamePingResult {
            host: trimmed.to_string(),
            resolved_ip: None,
            min_ms: None,
            avg_ms: None,
            max_ms: None,
            jitter_ms: None,
            loss_percent: 100,
            samples: vec![None, None, None],
            detail: "Unresolved host".to_string(),
        };
    };

    let mut samples = Vec::with_capacity(3);
    for idx in 0..3 {
        let rtt = crate::widgets::industrial::icmp_ping_ipv4(ip, 500).ok();
        samples.push(rtt);
        if idx < 2 {
            std::thread::sleep(std::time::Duration::from_millis(60));
        }
    }
    summarize_ping_samples(trimmed, Some(ip.to_string()), samples)
}

pub fn compute_frame_hash(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in bytes {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn read_window_title(hwnd: HWND) -> Option<String> {
    let mut buf = [0u16; 256];
    // SAFETY: Standard Win32 user-space window title read (zero process/memory hooks).
    let len = unsafe { GetWindowTextW(hwnd, &mut buf) };
    if len > 0 {
        let title = String::from_utf16_lossy(&buf[..len as usize]).trim().to_string();
        if !title.is_empty() {
            return Some(title);
        }
    }
    None
}

/// Passive, anti-cheat-safe window watchdog inspection.
/// Uses ONLY standard Win32 user-space window flags (`IsWindow`, `IsHungAppWindow`, `IsIconic`).
/// Never opens game processes, never reads game memory, never injects input.
pub fn inspect_watched_window(
    watched_hwnd: Option<isize>,
    last_title: Option<String>,
    game_auto_sleep_enabled: bool,
    is_fullscreen: bool,
) -> WatchdogStatus {
    let game_auto_sleep_active = game_auto_sleep_enabled && is_fullscreen;
    let Some(raw_hwnd) = watched_hwnd else {
        return WatchdogStatus {
            watched_hwnd: None,
            watched_title: None,
            state: "idle".to_string(),
            game_auto_sleep_active,
            is_fullscreen,
            checked_at_ms: now_ms(),
        };
    };

    if raw_hwnd == 0 {
        return WatchdogStatus {
            watched_hwnd: Some(0),
            watched_title: last_title,
            state: "closed".to_string(),
            game_auto_sleep_active,
            is_fullscreen,
            checked_at_ms: now_ms(),
        };
    }

    let hwnd = HWND(raw_hwnd as *mut _);
    // SAFETY: Passive Win32 HWND validity/responsiveness check.
    let (exists, hung, minimized, live_title) = unsafe {
        if !IsWindow(hwnd).as_bool() {
            (false, false, false, None)
        } else {
            let hung = IsHungAppWindow(hwnd).as_bool();
            let minimized = IsIconic(hwnd).as_bool();
            let title = read_window_title(hwnd);
            (true, hung, minimized, title)
        }
    };

    let state = if !exists {
        "closed"
    } else if hung {
        "hung"
    } else if minimized {
        "minimized"
    } else {
        "alive"
    };

    WatchdogStatus {
        watched_hwnd: Some(raw_hwnd),
        watched_title: live_title.or(last_title),
        state: state.to_string(),
        game_auto_sleep_active,
        is_fullscreen,
        checked_at_ms: now_ms(),
    }
}

/// Captures a lightweight thumbnail ONLY for the single user-selected watched window
/// and computes a lightweight frame hash to detect frozen/static screens passively.
pub fn capture_watched_window_snapshot(
    watched_hwnd: Option<isize>,
    last_title: Option<String>,
    game_auto_sleep_enabled: bool,
    is_fullscreen: bool,
    prev_frame: Option<(u64, u32)>,
) -> (WatchdogSnapshotResult, Option<(u64, u32)>) {
    let status = inspect_watched_window(
        watched_hwnd,
        last_title,
        game_auto_sleep_enabled,
        is_fullscreen,
    );
    let raw_png = if status.state == "alive" {
        watched_hwnd.and_then(crate::windows::preview::capture_window_png)
    } else {
        None
    };

    let (image_data_url, frame_hash, frame_changed, static_streak, next_frame) = match raw_png {
        Some(png) => {
            let hash = compute_frame_hash(&png);
            let (changed, streak) = match prev_frame {
                Some((prev_h, prev_streak)) if prev_h == hash => {
                    (false, prev_streak.saturating_add(1))
                }
                _ => (true, 0),
            };
            let url = format!(
                "data:image/png;base64,{}",
                base64::engine::general_purpose::STANDARD.encode(png)
            );
            (Some(url), Some(hash), Some(changed), streak, Some((hash, streak)))
        }
        None => (None, None, None, 0, prev_frame),
    };

    (
        WatchdogSnapshotResult {
            status,
            image_data_url,
            frame_hash,
            frame_changed,
            static_streak,
        },
        next_frame,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn idle_status_when_no_window_selected() {
        let status = inspect_watched_window(None, None, true, false);
        assert_eq!(status.state, "idle");
        assert!(status.watched_hwnd.is_none());
        assert!(!status.game_auto_sleep_active);
    }

    #[test]
    fn closed_status_for_invalid_hwnd() {
        let status = inspect_watched_window(Some(0), Some("Knight Online".into()), true, true);
        assert_eq!(status.state, "closed");
        assert_eq!(status.watched_title.as_deref(), Some("Knight Online"));
        assert!(status.game_auto_sleep_active);
    }

    #[test]
    fn game_auto_sleep_requires_both_setting_and_fullscreen() {
        assert!(!inspect_watched_window(None, None, false, true).game_auto_sleep_active);
        assert!(!inspect_watched_window(None, None, true, false).game_auto_sleep_active);
        assert!(inspect_watched_window(None, None, true, true).game_auto_sleep_active);
    }

    #[test]
    fn frame_hash_detects_identical_vs_changed_frames() {
        let h1 = compute_frame_hash(b"frame-a-12345");
        let h2 = compute_frame_hash(b"frame-a-12345");
        let h3 = compute_frame_hash(b"frame-b-12345");
        assert_eq!(h1, h2);
        assert_ne!(h1, h3);
    }

    #[test]
    fn summarizes_ping_jitter_and_loss_accurately() {
        let res = summarize_ping_samples(
            "1.1.1.1",
            Some("1.1.1.1".into()),
            vec![Some(20), Some(26), Some(23)],
        );
        assert_eq!(res.min_ms, Some(20));
        assert_eq!(res.avg_ms, Some(23));
        assert_eq!(res.max_ms, Some(26));
        assert_eq!(res.jitter_ms, Some(4)); // (|20-26| + |26-23|) / 2 = 9 / 2 = 4
        assert_eq!(res.loss_percent, 0);

        let partial = summarize_ping_samples("1.1.1.1", None, vec![Some(30), None, Some(40)]);
        assert_eq!(partial.loss_percent, 33);
        assert_eq!(partial.jitter_ms, Some(10));
    }
}
