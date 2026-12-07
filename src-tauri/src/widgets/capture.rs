use image::ImageEncoder;
use serde::Serialize;
use std::fs;
use std::io::Write;
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use windows::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits,
    ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, SRCCOPY,
};
use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXSCREEN, SM_CYSCREEN};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureResult {
    pub path: String,
    pub width: u32,
    pub height: u32,
    pub copied_to_clipboard: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrResult {
    pub text: String,
    pub char_count: usize,
    pub line_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordingStatus {
    pub recording: bool,
    pub ffmpeg_available: bool,
    pub output_path: Option<String>,
    pub elapsed_secs: u64,
}

struct ActiveRecording {
    child: Child,
    output_path: PathBuf,
    started_at: Instant,
}

static RECORDING_STATE: OnceLock<Mutex<Option<ActiveRecording>>> = OnceLock::new();

fn rec_state() -> &'static Mutex<Option<ActiveRecording>> {
    RECORDING_STATE.get_or_init(|| Mutex::new(None))
}

fn timestamp_stamp() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format!("{secs}")
}

fn captures_dir(subdir: &str) -> Result<PathBuf, String> {
    let profile = std::env::var_os("USERPROFILE")
        .map(PathBuf::from)
        .ok_or_else(|| "USERPROFILE not set".to_string())?;
    let dir = profile.join(subdir).join("VeliqCaptures");
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create capture folder: {e}"))?;
    Ok(dir)
}

fn has_ffmpeg() -> bool {
    Command::new("where.exe")
        .arg("ffmpeg")
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

/// Captures the primary display natively via Win32 GDI BitBlt, saves PNG to Pictures\VeliqCaptures,
/// and copies the image directly to the Windows clipboard.
pub fn capture_fullscreen_screenshot() -> Result<CaptureResult, String> {
    let width = unsafe { GetSystemMetrics(SM_CXSCREEN) };
    let height = unsafe { GetSystemMetrics(SM_CYSCREEN) };
    if width <= 0 || height <= 0 {
        return Err("Invalid primary display dimensions.".to_string());
    }

    let w = width as u32;
    let h = height as u32;
    let mut bgra = vec![0u8; (w as usize) * (h as usize) * 4];

    unsafe {
        let screen_dc = GetDC(None);
        if screen_dc.is_invalid() {
            return Err("GetDC(screen) failed.".to_string());
        }
        let mem_dc = CreateCompatibleDC(screen_dc);
        if mem_dc.is_invalid() {
            let _ = ReleaseDC(None, screen_dc);
            return Err("CreateCompatibleDC failed.".to_string());
        }
        let bmp = CreateCompatibleBitmap(screen_dc, width, height);
        if bmp.is_invalid() {
            let _ = DeleteDC(mem_dc);
            let _ = ReleaseDC(None, screen_dc);
            return Err("CreateCompatibleBitmap failed.".to_string());
        }
        let old = SelectObject(mem_dc, bmp);
        let blt_ok = BitBlt(mem_dc, 0, 0, width, height, screen_dc, 0, 0, SRCCOPY).is_ok();

        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width,
                biHeight: -height, // top-down DIB
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };

        let lines = if blt_ok {
            GetDIBits(
                mem_dc,
                bmp,
                0,
                h,
                Some(bgra.as_mut_ptr() as *mut _),
                &mut bmi,
                DIB_RGB_COLORS,
            )
        } else {
            0
        };

        let _ = SelectObject(mem_dc, old);
        let _ = DeleteObject(bmp);
        let _ = DeleteDC(mem_dc);
        let _ = ReleaseDC(None, screen_dc);

        if lines == 0 {
            return Err("Screen pixel capture failed (BitBlt/GetDIBits).".to_string());
        }
    }

    // Convert BGRA -> RGBA for PNG encoding
    for px in bgra.chunks_exact_mut(4) {
        px.swap(0, 2);
        px[3] = 255;
    }

    let dir = captures_dir("Pictures")?;
    let path = dir.join(format!("veliq-shot-{}.png", timestamp_stamp()));
    let mut file = fs::File::create(&path).map_err(|e| format!("Failed to save PNG: {e}"))?;
    image::codecs::png::PngEncoder::new(&mut file)
        .write_image(&bgra, w, h, image::ExtendedColorType::Rgba8)
        .map_err(|e| format!("PNG encode failed: {e}"))?;

    let path_str = path.to_string_lossy().to_string();
    let copied = crate::widgets::clips::copy_image_file_to_clipboard(&path_str).is_ok();

    Ok(CaptureResult {
        path: path_str,
        width: w,
        height: h,
        copied_to_clipboard: copied,
    })
}

/// Runs 100% offline Windows 11 built-in WinRT OCR (`Windows.Media.Ocr.OcrEngine`)
/// on the current clipboard image and copies the extracted text back to the clipboard.
pub fn ocr_clipboard_image() -> Result<OcrResult, String> {
    let script = r#"
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Runtime.WindowsRuntime

$img = [System.Windows.Forms.Clipboard]::GetImage()
if ($null -eq $img) {
  Write-Error "NO_CLIPBOARD_IMAGE"
  exit 2
}

$tmp = [System.IO.Path]::Combine([System.IO.Path]::GetTempPath(), "veliq-ocr-" + [Guid]::NewGuid().ToString("N") + ".png")
try {
  $img.Save($tmp, [System.Drawing.Imaging.ImageFormat]::Png)
  $img.Dispose()

  $null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
  $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
  $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]

  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  })[0]

  function Await-WinRt($op, $resultType) {
    $task = $asTaskGeneric.MakeGenericMethod($resultType).Invoke($null, @($op))
    $task.Wait()
    return $task.Result
  }

  $file = Await-WinRt ([Windows.Storage.StorageFile]::GetFileFromPathAsync($tmp)) ([Windows.Storage.StorageFile])
  $stream = Await-WinRt ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $decoder = Await-WinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bitmap = Await-WinRt ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  if ($null -eq $engine) {
    Write-Error "NO_OCR_ENGINE"
    exit 3
  }
  $res = Await-WinRt ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
  $lines = @()
  foreach ($ln in $res.Lines) { $lines += $ln.Text }
  $outText = ($lines -join "`n").Trim()
  if ($outText.Length -gt 0) {
    [System.Windows.Forms.Clipboard]::SetText($outText)
  }
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
  Write-Output $outText
} finally {
  if (Test-Path $tmp) { Remove-Item -Force $tmp -ErrorAction SilentlyContinue }
}
"#;

    let out = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-STA",
            "-WindowStyle",
            "Hidden",
            "-Command",
            script,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to invoke Windows OCR: {e}"))?;

    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        if stderr.contains("NO_CLIPBOARD_IMAGE") {
            return Err("No image in clipboard. Take a screenshot first (Region or Full Screen).".to_string());
        }
        if stderr.contains("NO_OCR_ENGINE") {
            return Err("Windows OCR language pack is unavailable.".to_string());
        }
        return Err(format!("OCR failed: {}", stderr.trim()));
    }

    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if text.is_empty() {
        return Err("No readable text detected in the clipboard image.".to_string());
    }
    let line_count = text.lines().count();
    let char_count = text.chars().count();
    Ok(OcrResult {
        text,
        char_count,
        line_count,
    })
}

pub fn get_screen_recording_status() -> RecordingStatus {
    let mut guard = rec_state().lock().unwrap_or_else(|p| p.into_inner());
    if let Some(active) = guard.as_mut() {
        if let Ok(Some(_)) = active.child.try_wait() {
            *guard = None;
        }
    }
    if let Some(active) = guard.as_ref() {
        RecordingStatus {
            recording: true,
            ffmpeg_available: true,
            output_path: Some(active.output_path.to_string_lossy().to_string()),
            elapsed_secs: active.started_at.elapsed().as_secs(),
        }
    } else {
        RecordingStatus {
            recording: false,
            ffmpeg_available: has_ffmpeg(),
            output_path: None,
            elapsed_secs: 0,
        }
    }
}

pub fn toggle_screen_recording() -> Result<RecordingStatus, String> {
    let mut guard = rec_state().lock().unwrap_or_else(|p| p.into_inner());

    // Stop if already recording
    if let Some(mut active) = guard.take() {
        if let Some(mut stdin) = active.child.stdin.take() {
            let _ = stdin.write_all(b"q\n");
            let _ = stdin.flush();
        }
        let deadline = Instant::now() + Duration::from_secs(3);
        while Instant::now() < deadline {
            if let Ok(Some(_)) = active.child.try_wait() {
                break;
            }
            std::thread::sleep(Duration::from_millis(80));
        }
        let _ = active.child.kill();
        let _ = active.child.wait();

        return Ok(RecordingStatus {
            recording: false,
            ffmpeg_available: true,
            output_path: Some(active.output_path.to_string_lossy().to_string()),
            elapsed_secs: active.started_at.elapsed().as_secs(),
        });
    }

    if !has_ffmpeg() {
        return Err(
            "FFmpeg is not installed. Run `winget install Gyan.FFmpeg` or install FFmpeg from Setup > Install.".to_string(),
        );
    }

    let dir = captures_dir("Videos")?;
    let out_path = dir.join(format!("veliq-rec-{}.mp4", timestamp_stamp()));
    let out_str = out_path.to_string_lossy().to_string();

    let child = Command::new("ffmpeg.exe")
        .args([
            "-y",
            "-f",
            "gdigrab",
            "-framerate",
            "30",
            "-i",
            "desktop",
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-pix_fmt",
            "yuv420p",
            &out_str,
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("Failed to start FFmpeg screen recording: {e}"))?;

    *guard = Some(ActiveRecording {
        child,
        output_path: out_path,
        started_at: Instant::now(),
    });

    Ok(RecordingStatus {
        recording: true,
        ffmpeg_available: true,
        output_path: Some(out_str),
        elapsed_secs: 0,
    })
}

pub fn cleanup_recording_on_exit() {
    if let Ok(mut guard) = rec_state().lock() {
        if let Some(mut active) = guard.take() {
            if let Some(mut stdin) = active.child.stdin.take() {
                let _ = stdin.write_all(b"q\n");
                let _ = stdin.flush();
            }
            std::thread::sleep(Duration::from_millis(350));
            let _ = active.child.kill();
            let _ = active.child.wait();
        }
    }
}
