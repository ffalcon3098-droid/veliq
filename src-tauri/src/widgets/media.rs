use base64::Engine;
use image::imageops::FilterType;
use serde::Serialize;
use std::io::Cursor;
use std::sync::{Mutex, OnceLock};
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSessionManager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus,
};
use windows::Storage::Streams::{Buffer, InputStreamOptions};
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_MULTITHREADED};

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaSnapshot {
    pub active: bool,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub source_app: String,
    pub playing: bool,
    pub position_secs: f64,
    pub duration_secs: f64,
    pub can_seek: bool,
    pub thumbnail_data_url: Option<String>,
}

struct MtaComGuard(bool);

impl MtaComGuard {
    fn init() -> Self {
        let hr = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        Self(hr.is_ok())
    }
}

impl Drop for MtaComGuard {
    fn drop(&mut self) {
        if self.0 {
            unsafe { CoUninitialize() };
        }
    }
}

static THUMB_CACHE: OnceLock<Mutex<(String, Option<String>)>> = OnceLock::new();

fn friendly_source_app(aumid: &str) -> String {
    let lower = aumid.to_lowercase();
    if lower.contains("spotify") {
        return "Spotify".into();
    }
    if lower.contains("chrome") {
        return "Chrome".into();
    }
    if lower.contains("msedge") || lower.contains("edge") {
        return "Edge".into();
    }
    if lower.contains("firefox") {
        return "Firefox".into();
    }
    if lower.contains("brave") {
        return "Brave".into();
    }
    if lower.contains("opera") {
        return "Opera".into();
    }
    if lower.contains("vlc") {
        return "VLC".into();
    }
    if lower.contains("applemusic") || lower.contains("itunes") {
        return "Apple Music".into();
    }
    if lower.contains("tidal") {
        return "TIDAL".into();
    }
    if lower.contains("foobar") {
        return "foobar2000".into();
    }
    if lower.contains("zune") || lower.contains("mediaplayer") {
        return "Media Player".into();
    }
    let clean = aumid
        .rsplit(['\\', '/', '!'])
        .next()
        .unwrap_or(aumid)
        .trim_end_matches(".exe")
        .trim_end_matches(".EXE")
        .trim();
    if clean.is_empty() {
        "Media".into()
    } else {
        clean.to_string()
    }
}

fn read_thumbnail_data_url(
    props: &windows::Media::Control::GlobalSystemMediaTransportControlsSessionMediaProperties,
) -> Option<String> {
    let thumb_ref = props.Thumbnail().ok()?;
    let stream = thumb_ref.OpenReadAsync().ok()?.get().ok()?;
    let size = stream.Size().ok()? as usize;
    if size == 0 || size > 4 * 1024 * 1024 {
        return None;
    }
    let buf = Buffer::Create(size as u32).ok()?;
    let filled = stream
        .ReadAsync(&buf, size as u32, InputStreamOptions::ReadAhead)
        .ok()?
        .get()
        .ok()?;
    let len = filled.Length().ok()? as usize;
    if len == 0 {
        return None;
    }
    let reader = windows::Storage::Streams::DataReader::FromBuffer(&filled).ok()?;
    let mut raw = vec![0u8; len];
    reader.ReadBytes(&mut raw).ok()?;

    // Downscale album art to 112x112 JPEG to keep IPC payload and WebView RAM tiny.
    if let Ok(img) = image::load_from_memory(&raw) {
        let thumb = img.resize_to_fill(112, 112, FilterType::Triangle);
        let rgb = thumb.to_rgb8();
        let mut out = Cursor::new(Vec::with_capacity(6144));
        if image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 80)
            .encode(
                rgb.as_raw(),
                rgb.width(),
                rgb.height(),
                image::ExtendedColorType::Rgb8,
            )
            .is_ok()
        {
            let b64 = base64::engine::general_purpose::STANDARD.encode(out.into_inner());
            return Some(format!("data:image/jpeg;base64,{b64}"));
        }
    }
    None
}

pub fn read_media_session() -> MediaSnapshot {
    let _com = MtaComGuard::init();
    let Ok(op) = GlobalSystemMediaTransportControlsSessionManager::RequestAsync() else {
        return MediaSnapshot::default();
    };
    let Ok(manager) = op.get() else {
        return MediaSnapshot::default();
    };
    let Ok(session) = manager.GetCurrentSession() else {
        return MediaSnapshot::default();
    };
    let mut snap = MediaSnapshot {
        active: true,
        ..MediaSnapshot::default()
    };
    if let Ok(aumid) = session.SourceAppUserModelId() {
        snap.source_app = friendly_source_app(&aumid.to_string());
    }
    if let Ok(props_op) = session.TryGetMediaPropertiesAsync() {
        if let Ok(props) = props_op.get() {
            snap.title = props.Title().map(|s| s.to_string()).unwrap_or_default();
            snap.artist = props.Artist().map(|s| s.to_string()).unwrap_or_default();
            snap.album = props.AlbumTitle().map(|s| s.to_string()).unwrap_or_default();
            let cache_key = format!("{}|{}|{}", snap.title, snap.artist, snap.album);
            let cache = THUMB_CACHE.get_or_init(|| Mutex::new((String::new(), None)));
            let cached = cache
                .lock()
                .ok()
                .and_then(|g| if g.0 == cache_key { Some(g.1.clone()) } else { None });
            snap.thumbnail_data_url = match cached {
                Some(hit) => hit,
                None => {
                    let loaded = read_thumbnail_data_url(&props);
                    if let Ok(mut g) = cache.lock() {
                        g.0 = cache_key;
                        g.1 = loaded.clone();
                    }
                    loaded
                }
            };
        }
    }
    if let Ok(info) = session.GetPlaybackInfo() {
        if let Ok(status) = info.PlaybackStatus() {
            snap.playing = status
                == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing;
        }
        if let Ok(controls) = info.Controls() {
            snap.can_seek = controls.IsPlaybackPositionEnabled().unwrap_or(false);
        }
    }
    if let Ok(tl) = session.GetTimelineProperties() {
        let start_ticks = tl.StartTime().map(|t| t.Duration).unwrap_or(0);
        let end_ticks = tl.EndTime().map(|t| t.Duration).unwrap_or(0);
        let pos_ticks = tl.Position().map(|t| t.Duration).unwrap_or(0);
        let dur_ticks = (end_ticks - start_ticks).max(0);
        let rel_ticks = (pos_ticks - start_ticks).clamp(0, dur_ticks);
        snap.duration_secs = (dur_ticks as f64) / 10_000_000.0;
        snap.position_secs = (rel_ticks as f64) / 10_000_000.0;
    }
    snap
}

pub fn control_media_session(action: &str) -> Result<(), String> {
    let _com = MtaComGuard::init();
    let manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
        .map_err(|e| e.to_string())?
        .get()
        .map_err(|e| e.to_string())?;
    let session = manager
        .GetCurrentSession()
        .map_err(|_| "No media session is playing.".to_string())?;
    let op = match action {
        "play_pause" => session
            .TryTogglePlayPauseAsync()
            .map_err(|e| e.to_string())?,
        "next" => session.TrySkipNextAsync().map_err(|e| e.to_string())?,
        "prev" => session.TrySkipPreviousAsync().map_err(|e| e.to_string())?,
        _ => return Err(format!("Unsupported media action: {action}")),
    };
    let ok = op.get().map_err(|e| e.to_string())?;
    if ok {
        Ok(())
    } else {
        Err("The media app rejected the command.".into())
    }
}

pub fn seek_media_session(position_secs: f64) -> Result<(), String> {
    if !position_secs.is_finite() || position_secs < 0.0 {
        return Err("Invalid seek position.".into());
    }
    let _com = MtaComGuard::init();
    let manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
        .map_err(|e| e.to_string())?
        .get()
        .map_err(|e| e.to_string())?;
    let session = manager
        .GetCurrentSession()
        .map_err(|_| "No media session is playing.".to_string())?;
    let start_ticks = session
        .GetTimelineProperties()
        .ok()
        .and_then(|tl| tl.StartTime().ok())
        .map(|t| t.Duration)
        .unwrap_or(0);
    let target_ticks = start_ticks + (position_secs * 10_000_000.0).round() as i64;
    let op = session
        .TryChangePlaybackPositionAsync(target_ticks)
        .map_err(|e| e.to_string())?;
    let ok = op.get().map_err(|e| e.to_string())?;
    if ok {
        Ok(())
    } else {
        Err("The media app does not support seeking.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_common_media_source_app_ids() {
        assert_eq!(friendly_source_app("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"), "Spotify");
        assert_eq!(friendly_source_app("Chrome"), "Chrome");
        assert_eq!(friendly_source_app("MSEdge"), "Edge");
        assert_eq!(friendly_source_app("C:\\Program Files\\VideoLAN\\VLC\\vlc.exe"), "VLC");
    }
}
