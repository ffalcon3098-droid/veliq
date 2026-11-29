use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use image::ImageEncoder;
use windows::core::PCWSTR;
use windows::Win32::Foundation::{HWND, LPARAM, SIZE, WPARAM};
use windows::Win32::Graphics::Gdi::{
    CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP,
    BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HBITMAP,
};
use windows::Win32::System::Com::{
    CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED,
};
use windows::Win32::UI::Shell::{
    IShellItemImageFactory, SHCreateItemFromParsingName, SHGetFileInfoW, SHFILEINFOW, SHGFI_ICON,
    SHGFI_LARGEICON, SIIGBF_BIGGERSIZEOK, SIIGBF_ICONONLY,
};
use windows::Win32::UI::WindowsAndMessaging::{
    DestroyIcon, GCLP_HICON, GCLP_HICONSM, GetClassLongPtrW, GetIconInfo, HICON, ICONINFO,
    ICON_BIG, ICON_SMALL2, SMTO_ABORTIFHUNG, SendMessageTimeoutW, WM_GETICON,
};

pub struct NativeIconService;

struct ComGuard {
    should_uninit: bool,
}

impl ComGuard {
    fn init() -> Self {
        // SAFETY: Initializes COM STA on the calling thread; uninitialized on Drop only if S_OK/S_FALSE.
        unsafe {
            let hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            Self {
                should_uninit: hr.is_ok(),
            }
        }
    }
}

impl Drop for ComGuard {
    fn drop(&mut self) {
        if self.should_uninit {
            // SAFETY: Balances a successful `CoInitializeEx` call on the same thread.
            unsafe {
                CoUninitialize();
            }
        }
    }
}

impl NativeIconService {
    /// Extracts a crisp (64x64) PNG data URL for an application.
    /// For generic host executables (UWP, Electron, Java, Python), prefers per-window `WM_GETICON` first.
    pub fn extract_app_icon(hwnd: Option<HWND>, exe_path: &str) -> Option<String> {
        let lower = exe_path.to_lowercase();
        let is_generic_host = lower.ends_with("\\applicationframehost.exe")
            || lower.ends_with("\\javaw.exe")
            || lower.ends_with("\\java.exe")
            || lower.ends_with("\\pythonw.exe")
            || lower.ends_with("\\electron.exe")
            || lower.ends_with("\\rundll32.exe");

        if is_generic_host {
            if let Some(h) = hwnd {
                if let Some(url) = Self::extract_via_window_handle(h) {
                    return Some(url);
                }
            }
        }

        if !exe_path.is_empty() {
            if let Some(url) = Self::extract_via_shell_image_factory(exe_path, 64) {
                return Some(url);
            }
            if let Some(url) = Self::extract_via_shgetfileinfo(exe_path) {
                return Some(url);
            }
        }

        if !is_generic_host {
            if let Some(h) = hwnd {
                if let Some(url) = Self::extract_via_window_handle(h) {
                    return Some(url);
                }
            }
        }

        None
    }

    fn extract_via_shell_image_factory(exe_path: &str, size_px: i32) -> Option<String> {
        let _com = ComGuard::init();
        let wide: Vec<u16> = exe_path.encode_utf16().chain(std::iter::once(0)).collect();

        // SAFETY: `SHCreateItemFromParsingName` and `IShellItemImageFactory::GetImage`
        // return an owned `HBITMAP` which is converted and deleted via `DeleteObject`.
        unsafe {
            let factory: IShellItemImageFactory =
                SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None).ok()?;
            let hbitmap = factory
                .GetImage(
                    SIZE {
                        cx: size_px,
                        cy: size_px,
                    },
                    SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK,
                )
                .ok()?;

            if hbitmap.0.is_null() {
                return None;
            }

            let url = hbitmap_to_png_data_url(hbitmap, false);
            let _ = DeleteObject(hbitmap);
            url
        }
    }

    fn extract_via_shgetfileinfo(exe_path: &str) -> Option<String> {
        let wide: Vec<u16> = exe_path.encode_utf16().chain(std::iter::once(0)).collect();
        let mut shfi = SHFILEINFOW::default();

        // SAFETY: `SHGetFileInfoW` returns an `HICON` that we destroy via `DestroyIcon`.
        let res = unsafe {
            SHGetFileInfoW(
                PCWSTR(wide.as_ptr()),
                windows::Win32::Storage::FileSystem::FILE_FLAGS_AND_ATTRIBUTES(0),
                Some(&mut shfi),
                std::mem::size_of::<SHFILEINFOW>() as u32,
                SHGFI_ICON | SHGFI_LARGEICON,
            )
        };
        if res != 0 && !shfi.hIcon.0.is_null() {
            let url = hicon_to_png_data_url(shfi.hIcon);
            // SAFETY: `shfi.hIcon` was allocated by `SHGetFileInfoW`.
            unsafe {
                let _ = DestroyIcon(shfi.hIcon);
            }
            return url;
        }
        None
    }

    fn extract_via_window_handle(hwnd: HWND) -> Option<String> {
        // SAFETY: Queries window/class icon handles without taking ownership.
        let mut hicon = unsafe {
            let mut res: usize = 0;
            let ok = SendMessageTimeoutW(
                hwnd,
                WM_GETICON,
                WPARAM(ICON_BIG as usize),
                LPARAM(0),
                SMTO_ABORTIFHUNG,
                60,
                Some(&mut res),
            );
            if ok.0 != 0 && res != 0 {
                HICON(res as *mut _)
            } else {
                HICON(std::ptr::null_mut())
            }
        };

        if hicon.0.is_null() {
            // SAFETY: Reads class icon pointers for a valid `HWND`.
            hicon = unsafe {
                let ptr = GetClassLongPtrW(hwnd, GCLP_HICON);
                if ptr != 0 {
                    HICON(ptr as *mut _)
                } else {
                    let ptr_sm = GetClassLongPtrW(hwnd, GCLP_HICONSM);
                    if ptr_sm != 0 {
                        HICON(ptr_sm as *mut _)
                    } else {
                        let mut res: usize = 0;
                        let ok = SendMessageTimeoutW(
                            hwnd,
                            WM_GETICON,
                            WPARAM(ICON_SMALL2 as usize),
                            LPARAM(0),
                            SMTO_ABORTIFHUNG,
                            60,
                            Some(&mut res),
                        );
                        if ok.0 != 0 && res != 0 {
                            HICON(res as *mut _)
                        } else {
                            HICON(std::ptr::null_mut())
                        }
                    }
                }
            };
        }

        if !hicon.0.is_null() {
            hicon_to_png_data_url(hicon)
        } else {
            None
        }
    }
}

fn hicon_to_png_data_url(hicon: HICON) -> Option<String> {
    // SAFETY: `GetIconInfo` allocates `hbmColor` and `hbmMask`, both freed via `DeleteObject`.
    unsafe {
        let mut icon_info = ICONINFO::default();
        if GetIconInfo(hicon, &mut icon_info).is_err() {
            return None;
        }
        let hbm_color = icon_info.hbmColor;
        let hbm_mask = icon_info.hbmMask;

        let url = if !hbm_color.0.is_null() {
            hbitmap_to_png_data_url(hbm_color, false)
        } else if !hbm_mask.0.is_null() {
            hbitmap_to_png_data_url(hbm_mask, true)
        } else {
            None
        };

        if !hbm_color.0.is_null() {
            let _ = DeleteObject(hbm_color);
        }
        if !hbm_mask.0.is_null() {
            let _ = DeleteObject(hbm_mask);
        }
        url
    }
}

unsafe fn hbitmap_to_png_data_url(hbm: HBITMAP, is_monochrome_mask: bool) -> Option<String> {
    let mut bmp = BITMAP::default();
    let got_obj = GetObjectW(
        hbm,
        std::mem::size_of::<BITMAP>() as i32,
        Some(&mut bmp as *mut BITMAP as *mut _),
    );
    if got_obj == 0 || bmp.bmWidth <= 0 || bmp.bmHeight <= 0 {
        return None;
    }

    let width = bmp.bmWidth;
    let height = if is_monochrome_mask {
        bmp.bmHeight / 2
    } else {
        bmp.bmHeight
    };
    if width <= 0 || height <= 0 || width > 512 || height > 512 {
        return None;
    }

    let screen_dc = GetDC(HWND(std::ptr::null_mut()));
    let mem_dc = CreateCompatibleDC(screen_dc);

    let mut bmi = BITMAPINFO::default();
    bmi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
    bmi.bmiHeader.biWidth = width;
    bmi.bmiHeader.biHeight = -height; // top-down DIB
    bmi.bmiHeader.biPlanes = 1;
    bmi.bmiHeader.biBitCount = 32;
    bmi.bmiHeader.biCompression = BI_RGB.0;

    let mut pixels = vec![0u8; (width * height * 4) as usize];
    let lines = GetDIBits(
        mem_dc,
        hbm,
        0,
        height as u32,
        Some(pixels.as_mut_ptr() as *mut _),
        &mut bmi,
        DIB_RGB_COLORS,
    );

    let _ = DeleteDC(mem_dc);
    let _ = ReleaseDC(HWND(std::ptr::null_mut()), screen_dc);

    if lines == 0 {
        return None;
    }

    let mut has_alpha = false;
    for chunk in pixels.chunks_exact_mut(4) {
        chunk.swap(0, 2); // BGRA -> RGBA
        if chunk[3] != 0 {
            has_alpha = true;
        }
    }
    if !has_alpha {
        for chunk in pixels.chunks_exact_mut(4) {
            if chunk[0] != 0 || chunk[1] != 0 || chunk[2] != 0 {
                chunk[3] = 255;
            }
        }
    }

    let mut png_bytes = Vec::new();
    let encoder = image::codecs::png::PngEncoder::new(&mut png_bytes);
    encoder
        .write_image(
            &pixels,
            width as u32,
            height as u32,
            image::ExtendedColorType::Rgba8,
        )
        .ok()?;

    Some(format!("data:image/png;base64,{}", BASE64.encode(png_bytes)))
}
