use serde::Serialize;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSessionManager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus,
};
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_MULTITHREADED};

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaSnapshot {
    pub active: bool,
    pub title: String,
    pub artist: String,
    pub playing: bool,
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
    if let Ok(props_op) = session.TryGetMediaPropertiesAsync() {
        if let Ok(props) = props_op.get() {
            snap.title = props.Title().map(|s| s.to_string()).unwrap_or_default();
            snap.artist = props.Artist().map(|s| s.to_string()).unwrap_or_default();
        }
    }
    if let Ok(info) = session.GetPlaybackInfo() {
        if let Ok(status) = info.PlaybackStatus() {
            snap.playing = status
                == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing;
        }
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
