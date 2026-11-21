use base64::Engine;
use image::imageops::FilterType;
use image::ImageEncoder;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use windows::Win32::Foundation::{HANDLE, HWND};
use windows::Win32::Graphics::Gdi::{BITMAPINFOHEADER, BI_RGB};
use windows::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
};
use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};

const CF_DIB: u32 = 8;
const THUMB_LONG_EDGE: u32 = 220;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentClipItem {
    pub path: String,
    pub name: String,
    pub modified_ms: u64,
    pub size_kb: u64,
    pub thumbnail_data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentClipsSnapshot {
    pub folder: String,
    pub items: Vec<RecentClipItem>,
}

pub fn default_screenshots_dir() -> Option<PathBuf> {
    let profile = std::env::var_os("USERPROFILE").map(PathBuf::from)?;
    let candidates = [
        profile.join("Pictures").join("Screenshots"),
        profile.join("Videos").join("Captures"),
        profile.join("Pictures"),
    ];
    candidates.into_iter().find(|p| p.is_dir())
}

pub fn is_supported_image_path(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|ext| matches!(ext.to_ascii_lowercase().as_str(), "png" | "jpg" | "jpeg" | "bmp"))
        .unwrap_or(false)
}

fn resolve_clips_dir(custom_folder: &str) -> Option<PathBuf> {
    let trimmed = custom_folder.trim();
    if !trimmed.is_empty() && !trimmed.starts_with(r"\\") && !trimmed.starts_with("//") {
        let p = PathBuf::from(trimmed);
        if p.is_dir() {
            return Some(p);
        }
    }
    default_screenshots_dir()
}

fn make_thumbnail_data_url(path: &Path) -> Option<String> {
    let img = image::open(path).ok()?;
    let w = img.width().max(1);
    let h = img.height().max(1);
    let long = w.max(h);
    let scale = (THUMB_LONG_EDGE as f32 / long as f32).min(1.0);
    let tw = ((w as f32 * scale).round() as u32).max(1);
    let th = ((h as f32 * scale).round() as u32).max(1);
    let resized = img.resize_exact(tw, th, FilterType::Triangle).to_rgba8();
    let mut png = Vec::new();
    image::codecs::png::PngEncoder::new(&mut png)
        .write_image(resized.as_raw(), tw, th, image::ExtendedColorType::Rgba8)
        .ok()?;
    Some(format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(png)
    ))
}

pub fn list_recent_clips(custom_folder: &str, limit: usize) -> RecentClipsSnapshot {
    let Some(dir) = resolve_clips_dir(custom_folder) else {
        return RecentClipsSnapshot {
            folder: String::new(),
            items: Vec::new(),
        };
    };

    let mut files: Vec<(PathBuf, u64, u64)> = Vec::new();
    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() || !is_supported_image_path(&path) {
                continue;
            }
            if let Ok(meta) = entry.metadata() {
                let len = meta.len();
                // Skip huge files > 20 MB so thumbnail generation stays instant
                if len == 0 || len > 20 * 1024 * 1024 {
                    continue;
                }
                let mod_ms = meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_millis() as u64)
                    .unwrap_or(0);
                files.push((path, mod_ms, (len / 1024).max(1)));
            }
        }
    }

    files.sort_by(|a, b| b.1.cmp(&a.1));
    let cap = limit.clamp(1, 8);
    let items = files
        .into_iter()
        .take(cap)
        .map(|(path, modified_ms, size_kb)| {
            let name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("image.png")
                .to_string();
            let thumbnail_data_url = make_thumbnail_data_url(&path);
            RecentClipItem {
                path: path.to_string_lossy().to_string(),
                name,
                modified_ms,
                size_kb,
                thumbnail_data_url,
            }
        })
        .collect();

    RecentClipsSnapshot {
        folder: dir.to_string_lossy().to_string(),
        items,
    }
}

/// Copies a local PNG/JPG/BMP image directly into the Windows clipboard as `CF_DIB`
/// so the user can paste (`Ctrl+V`) directly into Discord/chat without opening Explorer.
pub fn copy_image_file_to_clipboard(path_str: &str) -> Result<(), String> {
    let trimmed = path_str.trim();
    if trimmed.is_empty() || trimmed.starts_with(r"\\") || trimmed.starts_with("//") {
        return Err("Invalid image path".into());
    }
    let path = Path::new(trimmed);
    if !path.is_file() || !is_supported_image_path(path) {
        return Err("Unsupported or missing image file".into());
    }

    let rgba = image::open(path)
        .map_err(|e| format!("Failed to decode image: {e}"))?
        .to_rgba8();
    let width = rgba.width() as i32;
    let height = rgba.height() as i32;
    if width <= 0 || height <= 0 || width > 7680 || height > 4320 {
        return Err("Image dimensions out of bounds".into());
    }

    let header_size = std::mem::size_of::<BITMAPINFOHEADER>();
    let pixel_bytes = (width as usize) * (height as usize) * 4;
    let total_size = header_size + pixel_bytes;

    let header = BITMAPINFOHEADER {
        biSize: header_size as u32,
        biWidth: width,
        biHeight: height, // positive = bottom-up DIB (standard CF_DIB)
        biPlanes: 1,
        biBitCount: 32,
        biCompression: BI_RGB.0,
        biSizeImage: pixel_bytes as u32,
        ..Default::default()
    };

    // SAFETY: Standard Win32 GlobalAlloc + OpenClipboard + SetClipboardData(CF_DIB) ownership transfer.
    unsafe {
        let hmem = GlobalAlloc(GMEM_MOVEABLE, total_size)
            .map_err(|e| format!("GlobalAlloc failed: {e}"))?;
        let ptr = GlobalLock(hmem) as *mut u8;
        if ptr.is_null() {
            return Err("GlobalLock failed".into());
        }
        std::ptr::copy_nonoverlapping(
            (&header as *const BITMAPINFOHEADER) as *const u8,
            ptr,
            header_size,
        );
        let dst = std::slice::from_raw_parts_mut(ptr.add(header_size), pixel_bytes);
        let src = rgba.as_raw();
        let stride = (width as usize) * 4;
        for y in 0..(height as usize) {
            let src_row = &src[y * stride..(y + 1) * stride];
            let dst_y = (height as usize) - 1 - y;
            let dst_row = &mut dst[dst_y * stride..(dst_y + 1) * stride];
            for x in 0..(width as usize) {
                let i = x * 4;
                dst_row[i] = src_row[i + 2];     // B
                dst_row[i + 1] = src_row[i + 1]; // G
                dst_row[i + 2] = src_row[i];     // R
                dst_row[i + 3] = src_row[i + 3]; // A
            }
        }
        let _ = GlobalUnlock(hmem);

        if OpenClipboard(HWND(std::ptr::null_mut())).is_err() {
            return Err("Clipboard is busy".into());
        }
        let _ = EmptyClipboard();
        let res = SetClipboardData(CF_DIB, HANDLE(hmem.0));
        let _ = CloseClipboard();
        if res.is_err() {
            return Err("SetClipboardData failed".into());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filters_supported_image_extensions_safely() {
        assert!(is_supported_image_path(Path::new("shot.png")));
        assert!(is_supported_image_path(Path::new("capture.JPG")));
        assert!(!is_supported_image_path(Path::new("macro.exe")));
        assert!(!is_supported_image_path(Path::new("notes.txt")));
    }

    #[test]
    fn list_recent_clips_handles_missing_dir_gracefully() {
        let snap = list_recent_clips(r"C:\__veliq_nonexistent_dir_xyz__", 6);
        assert!(snap.items.len() <= 6);
    }
}
