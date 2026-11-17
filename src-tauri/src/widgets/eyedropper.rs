use serde::Serialize;
use std::thread;
use std::time::{Duration, Instant};
use windows::Win32::Foundation::POINT;
use windows::Win32::Graphics::Gdi::{GetDC, GetPixel, ReleaseDC};
use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_ESCAPE, VK_LBUTTON, VK_RBUTTON};
use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedColor {
    pub hex: String,
    pub rgb: String,
    pub tailwind: String,
    pub r: u8,
    pub g: u8,
    pub b: u8,
}

const TAILWIND_TOKENS: &[(&str, (u8, u8, u8))] = &[
    ("slate-950", (2, 6, 23)),
    ("slate-900", (15, 23, 42)),
    ("slate-700", (51, 65, 85)),
    ("slate-500", (100, 116, 139)),
    ("slate-300", (203, 213, 225)),
    ("white", (255, 255, 255)),
    ("black", (0, 0, 0)),
    ("red-500", (239, 68, 68)),
    ("amber-400", (251, 191, 36)),
    ("amber-500", (245, 158, 11)),
    ("emerald-400", (52, 211, 153)),
    ("emerald-500", (16, 185, 129)),
    ("sky-400", (56, 189, 248)),
    ("sky-500", (14, 165, 233)),
    ("blue-500", (59, 130, 246)),
    ("indigo-500", (99, 102, 241)),
    ("violet-500", (139, 92, 246)),
    ("purple-400", (192, 132, 252)),
    ("rose-500", (244, 63, 94)),
];

pub fn format_picked_color(r: u8, g: u8, b: u8) -> PickedColor {
    let hex = format!("#{r:02X}{g:02X}{b:02X}");
    let rgb = format!("rgb({r}, {g}, {b})");
    let tailwind = TAILWIND_TOKENS
        .iter()
        .min_by_key(|(_, (tr, tg, tb))| {
            let dr = (r as i32) - (*tr as i32);
            let dg = (g as i32) - (*tg as i32);
            let db = (b as i32) - (*tb as i32);
            dr * dr + dg * dg + db * db
        })
        .map(|(name, _)| (*name).to_string())
        .unwrap_or_else(|| "custom".to_string());

    PickedColor {
        hex,
        rgb,
        tailwind,
        r,
        g,
        b,
    }
}

pub fn sample_pixel_under_cursor() -> Result<PickedColor, String> {
    let mut pt = POINT::default();
    // SAFETY: `GetCursorPos`, `GetDC(None)`, `GetPixel`, and `ReleaseDC` safely sample 1 screen pixel.
    unsafe {
        GetCursorPos(&mut pt).map_err(|e| format!("GetCursorPos failed: {e}"))?;
        let hdc = GetDC(None);
        if hdc.0.is_null() {
            return Err("Failed to acquire screen DC".into());
        }
        let color_ref = GetPixel(hdc, pt.x, pt.y).0;
        let _ = ReleaseDC(None, hdc);
        if color_ref == 0xFFFF_FFFF {
            return Err("Pixel outside readable screen surface".into());
        }
        let r = (color_ref & 0xFF) as u8;
        let g = ((color_ref >> 8) & 0xFF) as u8;
        let b = ((color_ref >> 16) & 0xFF) as u8;
        Ok(format_picked_color(r, g, b))
    }
}

/// Waits up to 8 seconds for the user to left-click any pixel on screen (Esc/Right-click cancels).
pub fn wait_and_pick_screen_color<F>(on_preview: F) -> Result<Option<PickedColor>, String>
where
    F: Fn(&PickedColor),
{
    let start = Instant::now();
    // Ensure the initiating button click is fully released before arming pixel click capture.
    while start.elapsed() < Duration::from_secs(2) {
        let lbtn_down = unsafe { (GetAsyncKeyState(VK_LBUTTON.0 as i32) as u16 & 0x8000) != 0 };
        if !lbtn_down {
            break;
        }
        thread::sleep(Duration::from_millis(20));
    }
    thread::sleep(Duration::from_millis(45));
    let mut last_hex = String::new();

    while start.elapsed() < Duration::from_secs(8) {
        unsafe {
            if (GetAsyncKeyState(VK_ESCAPE.0 as i32) as u16 & 0x8000) != 0
                || (GetAsyncKeyState(VK_RBUTTON.0 as i32) as u16 & 0x8000) != 0
            {
                return Ok(None);
            }
            if let Ok(c) = sample_pixel_under_cursor() {
                if c.hex != last_hex {
                    last_hex = c.hex.clone();
                    on_preview(&c);
                }
                if (GetAsyncKeyState(VK_LBUTTON.0 as i32) as u16 & 0x8000) != 0 {
                    return Ok(Some(c));
                }
            }
        }
        thread::sleep(Duration::from_millis(35));
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_nearest_tailwind_token() {
        let sky = format_picked_color(56, 189, 248);
        assert_eq!(sky.hex, "#38BDF8");
        assert_eq!(sky.tailwind, "sky-400");

        let amber = format_picked_color(250, 190, 38);
        assert_eq!(amber.tailwind, "amber-400");
    }
}
