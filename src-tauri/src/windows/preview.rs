use image::imageops::FilterType;
use image::ImageEncoder;
use windows::Win32::Foundation::HWND;
use windows::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits,
    ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, SRCCOPY,
};
use windows::Win32::Foundation::BOOL;
use windows::Win32::Graphics::Gdi::HDC;
use windows::Win32::UI::WindowsAndMessaging::{
    GetWindowRect, IsIconic, IsWindow, PW_RENDERFULLCONTENT,
};

#[link(name = "user32")]
extern "system" {
    fn PrintWindow(hwnd: HWND, hdcblt: HDC, nflags: u32) -> BOOL;
}

const PREVIEW_LONG_EDGE: u32 = 280;

/// Small PNG of a live window. Empty when the window is minimized or the capture is blank.
pub fn capture_window_png(hwnd_val: isize) -> Option<Vec<u8>> {
    let hwnd = HWND(hwnd_val as *mut _);
    unsafe {
        if hwnd.0.is_null() || !IsWindow(hwnd).as_bool() || IsIconic(hwnd).as_bool() {
            return None;
        }
        let mut rect = windows::Win32::Foundation::RECT::default();
        if GetWindowRect(hwnd, &mut rect).is_err() {
            return None;
        }
        let width = rect.right - rect.left;
        let height = rect.bottom - rect.top;
        if !(80..=3200).contains(&width) || !(60..=2200).contains(&height) {
            return None;
        }
        let pixels = grab_bgra(hwnd, width, height, true).or_else(|| grab_bgra(hwnd, width, height, false))?;
        if frame_is_blank(&pixels) {
            return None;
        }
        encode_preview(&pixels, width as u32, height as u32)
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
    for chunk in pixels.chunks_exact(4).step_by(24) {
        let luma = chunk[0].max(chunk[1]).max(chunk[2]);
        if luma > 18 {
            seen = seen.saturating_add(1);
            if seen > 6 {
                return false;
            }
        }
    }
    true
}

fn encode_preview(pixels: &[u8], width: u32, height: u32) -> Option<Vec<u8>> {
    let image = image::RgbaImage::from_raw(width, height, pixels.to_vec())?;
    let long = width.max(height).max(1);
    let scale = (PREVIEW_LONG_EDGE as f32 / long as f32).min(1.0);
    let target_w = ((width as f32 * scale).round() as u32).max(1);
    let target_h = ((height as f32 * scale).round() as u32).max(1);
    let small = image::imageops::resize(&image, target_w, target_h, FilterType::Triangle);
    let mut png = Vec::new();
    image::codecs::png::PngEncoder::new(&mut png)
        .write_image(small.as_raw(), target_w, target_h, image::ExtendedColorType::Rgba8)
        .ok()?;
    Some(png)
}
