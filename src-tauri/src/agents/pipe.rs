use crate::agents::adapters::normalize_raw_payload;
use crate::agents::model::{AgentCenterSnapshot, PipeRequest, PipeResponse, PIPE_NAME};
use crate::agents::store::AgentStore;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use tracing::{debug, info, warn};
use windows::core::PCWSTR;
use windows::Win32::Foundation::{
    CloseHandle, GetLastError, LocalFree, ERROR_PIPE_CONNECTED, HANDLE, HLOCAL,
};
use windows::Win32::Security::Authorization::{
    ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1,
};
use windows::Win32::Security::{PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES};
use windows::Win32::Storage::FileSystem::{
    FlushFileBuffers, ReadFile, WriteFile, PIPE_ACCESS_DUPLEX,
};
use windows::Win32::System::Pipes::{
    ConnectNamedPipe, CreateNamedPipeW, DisconnectNamedPipe, PIPE_READMODE_BYTE, PIPE_TYPE_BYTE,
    PIPE_WAIT,
};

pub fn start_pipe_server<F>(
    store: Arc<AgentStore>,
    shutdown: Arc<AtomicBool>,
    on_snapshot: F,
) where
    F: Fn(AgentCenterSnapshot) + Send + Sync + 'static,
{
    let pipe_wide: Vec<u16> = format!("{PIPE_NAME}\0").encode_utf16().collect();
    let sddl_wide: Vec<u16> = "D:(A;;GA;;;OW)(A;;GA;;;BA)(A;;GA;;;SY)\0"
        .encode_utf16()
        .collect();

    thread::Builder::new()
        .name("veliq-agent-pipe".to_string())
        .spawn(move || {
            info!(pipe = PIPE_NAME, "Starting AI Agent Named Pipe server");

            while !shutdown.load(Ordering::Relaxed) {
                let handle = unsafe {
                    let mut psd = PSECURITY_DESCRIPTOR::default();
                    let has_sd = ConvertStringSecurityDescriptorToSecurityDescriptorW(
                        PCWSTR(sddl_wide.as_ptr()),
                        SDDL_REVISION_1,
                        &mut psd,
                        None,
                    )
                    .is_ok();

                    let sa = SECURITY_ATTRIBUTES {
                        nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
                        lpSecurityDescriptor: if has_sd { psd.0 } else { std::ptr::null_mut() },
                        bInheritHandle: false.into(),
                    };

                    let h = CreateNamedPipeW(
                        PCWSTR(pipe_wide.as_ptr()),
                        PIPE_ACCESS_DUPLEX,
                        PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT,
                        8,
                        4096,
                        8192,
                        0,
                        if has_sd { Some(&sa) } else { None },
                    );

                    if has_sd && !psd.0.is_null() {
                        let _ = LocalFree(HLOCAL(psd.0));
                    }
                    h
                };

                if handle.is_invalid() {
                    warn!("CreateNamedPipeW failed; retrying in 1s");
                    thread::sleep(std::time::Duration::from_secs(1));
                    continue;
                }

                let connected = unsafe {
                    match ConnectNamedPipe(handle, None) {
                        Ok(()) => true,
                        Err(_) => GetLastError() == ERROR_PIPE_CONNECTED,
                    }
                };

                if shutdown.load(Ordering::Relaxed) {
                    unsafe {
                        let _ = DisconnectNamedPipe(handle);
                        let _ = CloseHandle(handle);
                    }
                    break;
                }

                if connected {
                    handle_pipe_client(handle, &store, &on_snapshot);
                }

                unsafe {
                    let _ = DisconnectNamedPipe(handle);
                    let _ = CloseHandle(handle);
                }
            }
            info!("AI Agent Named Pipe server stopped");
        })
        .expect("Failed to spawn veliq-agent-pipe thread");
}

fn handle_pipe_client<F>(handle: HANDLE, store: &AgentStore, on_snapshot: &F)
where
    F: Fn(AgentCenterSnapshot),
{
    let mut payload_bytes = Vec::with_capacity(1024);
    let mut chunk = [0u8; 2048];
    loop {
        let mut read = 0u32;
        let ok = unsafe { ReadFile(handle, Some(&mut chunk), Some(&mut read), None).is_ok() };
        if !ok || read == 0 {
            break;
        }
        payload_bytes.extend_from_slice(&chunk[..read as usize]);
        if payload_bytes.contains(&b'\n') || payload_bytes.len() > 65_536 {
            break;
        }
    }

    let raw_text = String::from_utf8_lossy(&payload_bytes);
    let line = raw_text.trim();
    if line.is_empty() {
        return;
    }

    let resp = match serde_json::from_str::<PipeRequest>(line) {
        Ok(PipeRequest::Ping) => PipeResponse {
            ok: true,
            message: Some("pong".into()),
        },
        Ok(PipeRequest::EmitRaw { provider, raw }) => {
            match normalize_raw_payload(&provider, raw).and_then(|ev| store.record_event(ev)) {
                Ok(snap) => {
                    on_snapshot(snap);
                    PipeResponse {
                        ok: true,
                        message: None,
                    }
                }
                Err(err) => {
                    debug!(error = %err, "Failed to process EmitRaw");
                    PipeResponse {
                        ok: false,
                        message: Some(err),
                    }
                }
            }
        }
        Ok(PipeRequest::EmitEvent { event }) => match store.record_event(event) {
            Ok(snap) => {
                on_snapshot(snap);
                PipeResponse {
                    ok: true,
                    message: None,
                }
            }
            Err(err) => PipeResponse {
                ok: false,
                message: Some(err),
            },
        },
        Ok(PipeRequest::TaskAdd {
            workspace_path,
            title,
            source_provider,
        }) => match store.add_task(&workspace_path, &title, source_provider.as_deref()) {
            Ok(snap) => {
                on_snapshot(snap);
                PipeResponse {
                    ok: true,
                    message: None,
                }
            }
            Err(err) => PipeResponse {
                ok: false,
                message: Some(err),
            },
        },
        Ok(PipeRequest::TaskComplete { task_id }) => match store.toggle_task(&task_id) {
            Ok(snap) => {
                on_snapshot(snap);
                PipeResponse {
                    ok: true,
                    message: None,
                }
            }
            Err(err) => PipeResponse {
                ok: false,
                message: Some(err),
            },
        },
        Err(err) => PipeResponse {
            ok: false,
            message: Some(format!("Invalid pipe JSON: {err}")),
        },
    };

    if let Ok(mut out) = serde_json::to_vec(&resp) {
        out.push(b'\n');
        let mut written = 0u32;
        unsafe {
            let _ = WriteFile(handle, Some(&out), Some(&mut written), None);
            let _ = FlushFileBuffers(handle);
        }
    }
}
