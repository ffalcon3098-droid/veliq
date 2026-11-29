use image::imageops::FilterType;
use image::ImageEncoder;
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use windows::Win32::Foundation::{BOOL, HWND, RECT};
use windows::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits,
    ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HDC, SRCCOPY,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetWindowRect, IsIconic, IsWindow, PW_RENDERFULLCONTENT,
};

#[link(name = "user32")]
extern "system" {
    fn PrintWindow(hwnd: HWND, hdcblt: HDC, nflags: u32) -> BOOL;
}

const PREVIEW_LONG_EDGE: u32 = 320;
const PREVIEW_CACHE_TTL: Duration = Duration::from_millis(2200);
const PREVIEW_CACHE_MAX: usize = 24;

struct CachedPreview {
    bytes: Vec<u8>,
    captured_at: Instant,
}

static PREVIEW_CACHE: OnceLock<Mutex<HashMap<isize, CachedPreview>>> = OnceLock::new();

fn cache() -> &'static Mutex<HashMap<isize, CachedPreview>> {
    PREVIEW_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Fast, cached JPEG/PNG preview of a live window.
/// Returns a fresh cached frame within TTL, or last-known frame when minimized so thumbnails don't disappear.
pub fn capture_window_png(hwnd_val: isize) -> Option<Vec<u8>> {
    let hwnd = HWND(hwnd_val as *mut _);
    unsafe {
        if hwnd.0.is_null() || !IsWindow(hwnd).as_bool() {
            if let Ok(mut guard) = cache().lock() {
                guard.remove(&hwnd_val);
            }
            return None;
        }
        let iconic = IsIconic(hwnd).as_bool();
        if let Ok(guard) = cache().lock() {
            if let Some(entry) = guard.get(&hwnd_val) {
                if iconic || entry.captured_at.elapsed() < PREVIEW_CACHE_TTL {
                    return Some(entry.bytes.clone());
                }
            }
        }
        if iconic {
            return None;
        }
        let mut rect = RECT::default();
        if GetWindowRect(hwnd, &mut rect).is_err() {
            return None;
        }
        let width = rect.right - rect.left;
        let height = rect.bottom - rect.top;
        // Support up to 8K / ultrawide monitors (previously capped at 3200x2200 which failed on 4K/3440p).
        if !(80..=8192).contains(&width) || !(60..=4320).contains(&height) {
            return None;
        }
        let pixels = grab_bgra(hwnd, width, height, true)
            .filter(|p| !frame_is_blank(p))
            .or_else(|| grab_bgra(hwnd, width, height, false).filter(|p| !frame_is_blank(p)))?;
        let encoded = encode_preview(pixels, width as u32, height as u32)?;
        if let Ok(mut guard) = cache().lock() {
            if guard.len() >= PREVIEW_CACHE_MAX && !guard.contains_key(&hwnd_val) {
                if let Some(oldest_k) = guard
                    .iter()
                    .min_by_key(|(_, v)| v.captured_at)
                    .map(|(k, _)| *k)
                {
                    guard.remove(&oldest_k);
                }
            }
            guard.insert(
                hwnd_val,
                CachedPreview {
                    bytes: encoded.clone(),
                    captured_at: Instant::now(),
                },
            );
        }
        Some(encoded)
    }
}

unsafe fn grab_bgra(hwnd: HWND, width: i32, height: i32, print: bool) -> Option<Vec<u8>> {
    let screen = GetDC(HWND(std::ptr::null_mut()));
    if screen.is_invalid() {
        return None;
    }
    let mem = CreateCompatibleDC(screen);
    let bitmap = CreateCompatibleBitmap(screen, width, height);
    if mem.is_invalid() || bitmap.is_invalid() {
        let _ = DeleteDC(mem);
        let _ = DeleteObject(bitmap);
        let _ = ReleaseDC(HWND(std::ptr::null_mut()), screen);
        return None;
    }
    let previous = SelectObject(mem, bitmap);
    let copied = if print {
        PrintWindow(hwnd, mem, PW_RENDERFULLCONTENT).as_bool()
    } else {
        let source = windows::Win32::Graphics::Gdi::GetWindowDC(hwnd);
        if source.is_invalid() {
            false
        } else {
            let ok = BitBlt(mem, 0, 0, width, height, source, 0, 0, SRCCOPY).is_ok();
            let _ = ReleaseDC(hwnd, source);
            ok
        }
    };
    SelectObject(mem, previous);
    let mut pixels = vec![0u8; (width * height * 4) as usize];
    let mut info = BITMAPINFO::default();
    info.bmiHeader = BITMAPINFOHEADER {
        biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
        biWidth: width,
        biHeight: -height,
        biPlanes: 1,
        biBitCount: 32,
        biCompression: BI_RGB.0,
        ..Default::default()
    };
    let lines = GetDIBits(
        mem,
        bitmap,
        0,
        height as u32,
        Some(pixels.as_mut_ptr() as *mut _),
        &mut info,
        DIB_RGB_COLORS,
    );
    let _ = DeleteObject(bitmap);
    let _ = DeleteDC(mem);
    let _ = ReleaseDC(HWND(std::ptr::null_mut()), screen);
    if !copied || lines == 0 {
        return None;
    }
    for chunk in pixels.chunks_exact_mut(4) {
        chunk.swap(0, 2);
        if chunk[3] == 0 {
            chunk[3] = 255;
        }
    }
    Some(pixels)
}

fn frame_is_blank(pixels: &[u8]) -> bool {
    let mut seen = 0u8;
    for chunk in pixels.chunks_exact(4).step_by(32) {
        let luma = chunk[0].max(chunk[1]).max(chunk[2]);
        if luma > 10 {
            seen = seen.saturating_add(1);
            if seen > 4 {
                return false;
            }
        }
    }
    true
}

fn encode_preview(pixels: Vec<u8>, width: u32, height: u32) -> Option<Vec<u8>> {
    // Move `pixels` directly into RgbaImage without cloning (halves peak RAM during capture).
    let image = image::RgbaImage::from_raw(width, height, pixels)?;
    let long = width.max(height).max(1);
    let scale = (PREVIEW_LONG_EDGE as f32 / long as f32).min(1.0);
    let target_w = ((width as f32 * scale).round() as u32).max(1);
    let target_h = ((height as f32 * scale).round() as u32).max(1);
    let small = image::imageops::resize(&image, target_w, target_h, FilterType::Triangle);
    // Convert RGBA -> RGB and encode as fast JPEG (5-10x faster and 4x smaller than PNG).
    let mut rgb = Vec::with_capacity((target_w * target_h * 3) as usize);
    for px in small.as_raw().chunks_exact(4) {
        rgb.push(px[0]);
        rgb.push(px[1]);
        rgb.push(px[2]);
    }
    let mut jpg = Vec::with_capacity(16 * 1024);
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpg, 82)
        .write_image(&rgb, target_w, target_h, image::ExtendedColorType::Rgb8)
        .ok()?;
    Some(jpg)
}
