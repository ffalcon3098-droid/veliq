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
    pub ral: String,
    pub ral_alternatives: Vec<String>,
    pub r: u8,
    pub g: u8,
    pub b: u8,
}

const RAL_CLASSIC_TOKENS: &[(&str, (u8, u8, u8))] = &[
    ("RAL 1001 Beige", (208, 176, 132)),
    ("RAL 1003 Signal Yellow", (249, 168, 0)),
    ("RAL 1013 Oyster White", (227, 217, 198)),
    ("RAL 1015 Light Ivory", (230, 210, 181)),
    ("RAL 1018 Zinc Yellow", (248, 243, 53)),
    ("RAL 1021 Rape Yellow", (243, 218, 11)),
    ("RAL 1023 Traffic Yellow", (247, 181, 0)),
    ("RAL 2000 Yellow Orange", (218, 110, 0)),
    ("RAL 2004 Pure Orange", (244, 70, 17)),
    ("RAL 2009 Traffic Orange", (245, 64, 33)),
    ("RAL 2011 Deep Orange", (236, 124, 38)),
    ("RAL 3000 Flame Red", (175, 43, 30)),
    ("RAL 3003 Ruby Red", (134, 26, 34)),
    ("RAL 3004 Purple Red", (107, 28, 35)),
    ("RAL 3005 Wine Red", (89, 25, 31)),
    ("RAL 3020 Traffic Red", (204, 6, 5)),
    ("RAL 4005 Blue Lilac", (118, 104, 154)),
    ("RAL 4008 Signal Violet", (132, 76, 130)),
    ("RAL 5002 Ultramarine Blue", (32, 33, 79)),
    ("RAL 5003 Sapphire Blue", (29, 30, 51)),
    ("RAL 5005 Signal Blue", (30, 45, 110)),
    ("RAL 5007 Brilliant Blue", (62, 95, 138)),
    ("RAL 5010 Gentian Blue", (14, 41, 75)),
    ("RAL 5011 Steel Blue", (35, 43, 59)),
    ("RAL 5012 Light Blue", (59, 131, 189)),
    ("RAL 5015 Sky Blue", (34, 113, 179)),
    ("RAL 5017 Traffic Blue", (6, 57, 113)),
    ("RAL 5018 Turquoise Blue", (63, 136, 143)),
    ("RAL 6002 Leaf Green", (45, 87, 44)),
    ("RAL 6005 Moss Green", (15, 67, 54)),
    ("RAL 6011 Reseda Green", (88, 114, 70)),
    ("RAL 6018 Yellow Green", (87, 166, 57)),
    ("RAL 6019 Pastel Green", (189, 236, 182)),
    ("RAL 6024 Traffic Green", (48, 132, 70)),
    ("RAL 6027 Light Green", (129, 192, 187)),
    ("RAL 7001 Silver Grey", (140, 150, 157)),
    ("RAL 7004 Signal Grey", (155, 155, 155)),
    ("RAL 7011 Iron Grey", (67, 75, 77)),
    ("RAL 7012 Basalt Grey", (78, 87, 84)),
    ("RAL 7015 Slate Grey", (79, 83, 88)),
    ("RAL 7016 Anthracite Grey", (41, 49, 51)),
    ("RAL 7021 Black Grey", (35, 40, 43)),
    ("RAL 7024 Graphite Grey", (71, 74, 81)),
    ("RAL 7030 Stone Grey", (139, 140, 122)),
    ("RAL 7032 Pebble Grey", (184, 183, 153)),
    ("RAL 7035 Light Grey", (215, 215, 215)),
    ("RAL 7037 Dusty Grey", (125, 127, 125)),
    ("RAL 7038 Agate Grey", (181, 184, 177)),
    ("RAL 7040 Window Grey", (157, 161, 170)),
    ("RAL 7042 Traffic Grey A", (141, 148, 141)),
    ("RAL 8003 Clay Brown", (126, 75, 38)),
    ("RAL 8011 Nut Brown", (91, 58, 41)),
    ("RAL 8014 Sepia Brown", (56, 44, 30)),
    ("RAL 8017 Chocolate Brown", (69, 50, 46)),
    ("RAL 9001 Cream", (253, 244, 227)),
    ("RAL 9002 Grey White", (231, 235, 218)),
    ("RAL 9003 Signal White", (244, 244, 244)),
    ("RAL 9005 Jet Black", (10, 10, 10)),
    ("RAL 9006 White Aluminium", (165, 165, 165)),
    ("RAL 9007 Grey Aluminium", (143, 143, 143)),
    ("RAL 9010 Pure White", (247, 247, 247)),
    ("RAL 9016 Traffic White", (246, 246, 246)),
];

/// Redmean perceptual color distance (significantly closer to human vision than raw RGB Euclidean).
fn perceptual_color_dist_sq(r1: u8, g1: u8, b1: u8, r2: u8, g2: u8, b2: u8) -> i64 {
    let rmean = ((r1 as i64) + (r2 as i64)) / 2;
    let dr = (r1 as i64) - (r2 as i64);
    let dg = (g1 as i64) - (g2 as i64);
    let db = (b1 as i64) - (b2 as i64);
    (((512 + rmean) * dr * dr) >> 8) + 4 * dg * dg + (((767 - rmean) * db * db) >> 8)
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

    let mut ral_scored: Vec<(&str, i64)> = RAL_CLASSIC_TOKENS
        .iter()
        .map(|(name, (tr, tg, tb))| (*name, perceptual_color_dist_sq(r, g, b, *tr, *tg, *tb)))
        .collect();
    ral_scored.sort_by_key(|&(_, d)| d);
    let ral = ral_scored
        .first()
        .map(|(name, _)| (*name).to_string())
        .unwrap_or_else(|| "RAL 7035 Light Grey".to_string());
    let ral_alternatives: Vec<String> = ral_scored
        .iter()
        .take(3)
        .map(|(name, d)| {
            // Max perceptual dist sq is roughly 9 * 255^2 ≈ 585225
            let sim = (100.0 - (((*d as f64).sqrt() / 765.0) * 100.0)).clamp(0.0, 100.0).round() as u32;
            format!("{name} ({sim}%)")
        })
        .collect();

    PickedColor {
        hex,
        rgb,
        tailwind,
        ral,
        ral_alternatives,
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

        let light_grey = format_picked_color(215, 215, 215);
        assert!(light_grey.ral.starts_with("RAL 7035"));
        assert_eq!(light_grey.ral_alternatives.len(), 3);
        assert!(light_grey.ral_alternatives[0].starts_with("RAL 7035"));

        let traffic_orange = format_picked_color(245, 64, 33);
        assert!(traffic_orange.ral.starts_with("RAL 2009"));
    }
}
