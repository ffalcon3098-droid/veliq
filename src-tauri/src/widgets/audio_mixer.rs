use serde::Serialize;
use std::collections::HashMap;
use windows::core::Interface;
use windows::Win32::Foundation::{CloseHandle, BOOL};
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::{
    eCapture, eCommunications, eConsole, eRender, AudioSessionStateActive, IAudioSessionControl2,
    IAudioSessionManager2, IMMDeviceEnumerator, ISimpleAudioVolume, MMDeviceEnumerator,
};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED,
};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppAudioSession {
    pub pid: u32,
    pub app_name: String,
    pub volume_percent: u8,
    pub muted: bool,
    pub is_active: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioMixerSnapshot {
    pub sessions: Vec<AppAudioSession>,
    pub mic_muted: bool,
    pub mic_available: bool,
    pub master_volume: u8,
    pub master_muted: bool,
}

struct ComGuard(bool);

impl ComGuard {
    fn init() -> Self {
        // SAFETY: Standard per-thread COM initialization for CoreAudio queries.
        let hr = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        Self(hr.is_ok())
    }
}

impl Drop for ComGuard {
    fn drop(&mut self) {
        if self.0 {
            unsafe { CoUninitialize() };
        }
    }
}

/// Passive PID -> process name lookup via ToolHelp snapshot (never opens any game process handle).
fn process_name_map() -> HashMap<u32, String> {
    let mut map = HashMap::new();
    // SAFETY: Standard read-only Win32 ToolHelp process enumeration.
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return map;
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        if Process32FirstW(snap, &mut entry).is_ok() {
            loop {
                let len = entry
                    .szExeFile
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(entry.szExeFile.len());
                let raw = String::from_utf16_lossy(&entry.szExeFile[..len]);
                let clean = friendly_process_name(&raw);
                if !clean.is_empty() {
                    map.insert(entry.th32ProcessID, clean);
                }
                if Process32NextW(snap, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
    }
    map
}

pub fn friendly_process_name(raw: &str) -> String {
    let trimmed = raw.trim();
    let base = trimmed
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or(trimmed);
    let stem = base
        .strip_suffix(".exe")
        .or_else(|| base.strip_suffix(".EXE"))
        .unwrap_or(base)
        .trim();
    if stem.is_empty() {
        return String::new();
    }
    let mut chars = stem.chars();
    match chars.next() {
        Some(first) => format!("{}{}", first.to_uppercase(), chars.as_str()),
        None => String::new(),
    }
}

fn get_capture_endpoint() -> Option<IAudioEndpointVolume> {
    // SAFETY: Activates default capture (microphone) endpoint volume COM interface.
    unsafe {
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
        let device = enumerator
            .GetDefaultAudioEndpoint(eCapture, eCommunications)
            .or_else(|_| enumerator.GetDefaultAudioEndpoint(eCapture, eConsole))
            .ok()?;
        device.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None).ok()
    }
}

pub fn read_mic_mute() -> (bool, bool) {
    let _com = ComGuard::init();
    let Some(ep) = get_capture_endpoint() else {
        return (false, false);
    };
    let muted = unsafe { ep.GetMute().map(|b| b.as_bool()).unwrap_or(false) };
    (muted, true)
}

pub fn set_mic_mute(muted: bool) -> Result<bool, String> {
    let _com = ComGuard::init();
    let ep = get_capture_endpoint()
        .ok_or_else(|| "No default microphone capture device found.".to_string())?;
    unsafe {
        ep.SetMute(BOOL::from(muted), std::ptr::null())
            .map_err(|e| format!("Failed to update microphone mute: {e}"))?;
    }
    Ok(muted)
}

fn get_session_manager() -> Option<IAudioSessionManager2> {
    unsafe {
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
        let device = enumerator.GetDefaultAudioEndpoint(eRender, eConsole).ok()?;
        device
            .Activate::<IAudioSessionManager2>(CLSCTX_ALL, None)
            .ok()
    }
}

pub fn get_audio_mixer_snapshot() -> AudioMixerSnapshot {
    let _com = ComGuard::init();
    let (master_volume, master_muted) = crate::widgets::system::read_master_volume();
    let (mic_muted, mic_available) = read_mic_mute();

    let Some(manager) = get_session_manager() else {
        return AudioMixerSnapshot {
            sessions: Vec::new(),
            mic_muted,
            mic_available,
            master_volume,
            master_muted,
        };
    };

    let proc_names = process_name_map();
    let mut by_pid: HashMap<u32, AppAudioSession> = HashMap::new();

    // SAFETY: Standard CoreAudio session enumeration on default render device.
    unsafe {
        if let Ok(enumerator) = manager.GetSessionEnumerator() {
            let count = enumerator.GetCount().unwrap_or(0);
            for i in 0..count {
                let Ok(ctrl) = enumerator.GetSession(i) else {
                    continue;
                };
                let Ok(ctrl2) = ctrl.cast::<IAudioSessionControl2>() else {
                    continue;
                };
                if ctrl2.IsSystemSoundsSession().is_ok() {
                    continue;
                }
                let pid = ctrl2.GetProcessId().unwrap_or(0);
                if pid == 0 {
                    continue;
                }
                let Ok(vol) = ctrl.cast::<ISimpleAudioVolume>() else {
                    continue;
                };
                let scalar = vol.GetMasterVolume().unwrap_or(1.0);
                let pct = (scalar * 100.0).round().clamp(0.0, 100.0) as u8;
                let muted = vol.GetMute().map(|b| b.as_bool()).unwrap_or(false);
                let is_active = ctrl
                    .GetState()
                    .map(|st| st == AudioSessionStateActive)
                    .unwrap_or(false);

                let app_name = proc_names
                    .get(&pid)
                    .cloned()
                    .unwrap_or_else(|| format!("App #{pid}"));

                by_pid
                    .entry(pid)
                    .and_modify(|existing| {
                        existing.is_active |= is_active;
                        existing.volume_percent = pct;
                        existing.muted = muted;
                    })
                    .or_insert(AppAudioSession {
                        pid,
                        app_name,
                        volume_percent: pct,
                        muted,
                        is_active,
                    });
            }
        }
    }

    let mut sessions: Vec<AppAudioSession> = by_pid.into_values().collect();
    sessions.sort_by(|a, b| {
        b.is_active
            .cmp(&a.is_active)
            .then_with(|| a.app_name.to_lowercase().cmp(&b.app_name.to_lowercase()))
    });

    AudioMixerSnapshot {
        sessions,
        mic_muted,
        mic_available,
        master_volume,
        master_muted,
    }
}

pub fn set_app_session_volume(target_pid: u32, volume_percent: u8) -> Result<u8, String> {
    let _com = ComGuard::init();
    let clamped = volume_percent.min(100);
    let manager =
        get_session_manager().ok_or_else(|| "No active audio output device.".to_string())?;
    let mut updated = false;
    unsafe {
        let enumerator = manager
            .GetSessionEnumerator()
            .map_err(|e| format!("Audio session enum failed: {e}"))?;
        let count = enumerator.GetCount().unwrap_or(0);
        for i in 0..count {
            let Ok(ctrl) = enumerator.GetSession(i) else {
                continue;
            };
            let Ok(ctrl2) = ctrl.cast::<IAudioSessionControl2>() else {
                continue;
            };
            if ctrl2.GetProcessId().unwrap_or(0) != target_pid {
                continue;
            }
            if let Ok(vol) = ctrl.cast::<ISimpleAudioVolume>() {
                vol.SetMasterVolume((clamped as f32) / 100.0, std::ptr::null())
                    .map_err(|e| format!("SetMasterVolume failed: {e}"))?;
                if clamped > 0 {
                    let _ = vol.SetMute(BOOL::from(false), std::ptr::null());
                }
                updated = true;
            }
        }
    }
    if !updated {
        return Err(format!("No audio session found for PID {target_pid}."));
    }
    Ok(clamped)
}

pub fn set_app_session_mute(target_pid: u32, muted: bool) -> Result<bool, String> {
    let _com = ComGuard::init();
    let manager =
        get_session_manager().ok_or_else(|| "No active audio output device.".to_string())?;
    let mut updated = false;
    unsafe {
        let enumerator = manager
            .GetSessionEnumerator()
            .map_err(|e| format!("Audio session enum failed: {e}"))?;
        let count = enumerator.GetCount().unwrap_or(0);
        for i in 0..count {
            let Ok(ctrl) = enumerator.GetSession(i) else {
                continue;
            };
            let Ok(ctrl2) = ctrl.cast::<IAudioSessionControl2>() else {
                continue;
            };
            if ctrl2.GetProcessId().unwrap_or(0) != target_pid {
                continue;
            }
            if let Ok(vol) = ctrl.cast::<ISimpleAudioVolume>() {
                vol.SetMute(BOOL::from(muted), std::ptr::null())
                    .map_err(|e| format!("SetMute failed: {e}"))?;
                updated = true;
            }
        }
    }
    if !updated {
        return Err(format!("No audio session found for PID {target_pid}."));
    }
    Ok(muted)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn friendly_name_strips_exe_suffix_cleanly() {
        assert_eq!(friendly_process_name("Discord.exe"), "Discord");
        assert_eq!(friendly_process_name(r"C:\Apps\spotify.EXE"), "Spotify");
        assert_eq!(friendly_process_name("cs2.exe"), "Cs2");
    }

    #[test]
    fn snapshot_enumerates_audio_sessions_without_crashing() {
        let snap = get_audio_mixer_snapshot();
        assert!(snap.master_volume <= 100);
        for s in &snap.sessions {
            assert!(s.pid > 0);
            assert!(s.volume_percent <= 100);
            assert!(!s.app_name.is_empty());
        }
    }
}
