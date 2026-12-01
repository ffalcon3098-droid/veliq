use crate::agents::adapters::normalize_raw_payload;
use crate::agents::model::{
    AgentCenterSnapshot, AgentEventType, PipeRequest, PipeResponse, PIPE_NAME,
};
use crate::agents::store::AgentStore;
use crate::agents::PendingApprovalHub;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};
use tracing::{debug, info, warn};
use windows::core::PCWSTR;
use windows::Win32::Foundation::{
    CloseHandle, GetLastError, LocalFree, ERROR_BROKEN_PIPE, ERROR_PIPE_CONNECTED, HANDLE, HLOCAL,
};
use windows::Win32::Security::Authorization::{
    ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1,
};
use windows::Win32::Security::{PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES};
use windows::Win32::Storage::FileSystem::{
    FlushFileBuffers, ReadFile, WriteFile, FILE_FLAG_FIRST_PIPE_INSTANCE, PIPE_ACCESS_DUPLEX,
};
use windows::Win32::System::Pipes::{
    ConnectNamedPipe, CreateNamedPipeW, DisconnectNamedPipe, PeekNamedPipe, PIPE_READMODE_BYTE,
    PIPE_REJECT_REMOTE_CLIENTS, PIPE_TYPE_BYTE, PIPE_WAIT,
};

static HITL_SEQ: AtomicU64 = AtomicU64::new(1);

fn pipe_client_disconnected(handle: HANDLE) -> bool {
    let mut avail = 0u32;
    let ok = unsafe { PeekNamedPipe(handle, None, 0, None, Some(&mut avail), None).is_ok() };
    if ok {
        false
    } else {
        unsafe { GetLastError() == ERROR_BROKEN_PIPE }
    }
}

pub fn start_pipe_server<F, R>(
    store: Arc<AgentStore>,
    approval_hub: Arc<PendingApprovalHub>,
    can_remote_approve: R,
    shutdown: Arc<AtomicBool>,
    on_snapshot: F,
) where
    F: Fn(AgentCenterSnapshot) + Send + Sync + 'static,
    R: Fn() -> bool + Send + Sync + 'static,
{
    let pipe_wide: Vec<u16> = format!("{PIPE_NAME}\0").encode_utf16().collect();
    let sddl_wide: Vec<u16> = "D:(A;;GA;;;OW)(A;;GA;;;BA)(A;;GA;;;SY)\0"
        .encode_utf16()
        .collect();
    let on_snapshot = Arc::new(on_snapshot);
    let can_remote_approve = Arc::new(can_remote_approve);

    thread::Builder::new()
        .name("veliq-agent-pipe".to_string())
        .spawn(move || {
            info!(pipe = PIPE_NAME, "Starting AI Agent Named Pipe server");

            let mut is_first_instance = true;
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

                    if !has_sd {
                        warn!("Failed to build Named Pipe security descriptor; refusing to start fail-open");
                        thread::sleep(std::time::Duration::from_secs(2));
                        continue;
                    }

                    let sa = SECURITY_ATTRIBUTES {
                        nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
                        lpSecurityDescriptor: psd.0,
                        bInheritHandle: false.into(),
                    };

                    let open_mode = if is_first_instance {
                        PIPE_ACCESS_DUPLEX | FILE_FLAG_FIRST_PIPE_INSTANCE
                    } else {
                        PIPE_ACCESS_DUPLEX
                    };

                    let h = CreateNamedPipeW(
                        PCWSTR(pipe_wide.as_ptr()),
                        open_mode,
                        PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
                        32,
                        4096,
                        8192,
                        0,
                        Some(&sa),
                    );

                    if !psd.0.is_null() {
                        let _ = LocalFree(HLOCAL(psd.0));
                    }
                    h
                };

                if handle.is_invalid() {
                    warn!("CreateNamedPipeW failed; retrying in 1s");
                    thread::sleep(std::time::Duration::from_secs(1));
                    continue;
                }
                is_first_instance = false;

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
                    // Hand client I/O + SQLite write off to a worker thread immediately so a slow
                    // client never starves other AI agent hooks on `CreateNamedPipeW`.
                    let raw_handle = handle.0 as isize;
                    let worker_store = Arc::clone(&store);
                    let worker_hub = Arc::clone(&approval_hub);
                    let worker_remote = Arc::clone(&can_remote_approve);
                    let worker_cb = on_snapshot.clone();
                    let spawn_res = thread::Builder::new()
                        .name("veliq-pipe-client".to_string())
                        .spawn(move || {
                            let h = HANDLE(raw_handle as *mut _);
                            handle_pipe_client(
                                h,
                                &worker_store,
                                &worker_hub,
                                &*worker_remote,
                                &*worker_cb,
                            );
                            unsafe {
                                let _ = DisconnectNamedPipe(h);
                                let _ = CloseHandle(h);
                            }
                        });
                    if spawn_res.is_err() {
                        unsafe {
                            let _ = DisconnectNamedPipe(handle);
                            let _ = CloseHandle(handle);
                        }
                    }
                } else {
                    unsafe {
                        let _ = DisconnectNamedPipe(handle);
                        let _ = CloseHandle(handle);
                    }
                }
            }
            info!("AI Agent Named Pipe server stopped");
        })
        .expect("Failed to spawn veliq-agent-pipe thread");
}

fn handle_pipe_client<F, R>(
    handle: HANDLE,
    store: &AgentStore,
    approval_hub: &PendingApprovalHub,
    can_remote_approve: &R,
    on_snapshot: &F,
) where
    F: Fn(AgentCenterSnapshot),
    R: Fn() -> bool,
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
            data: None,
        },
        Ok(PipeRequest::EmitRaw {
            provider,
            raw,
            await_decision,
        }) => {
            match normalize_raw_payload(&provider, raw).and_then(|ev| {
                let is_remote_apr = await_decision
                    && ev.event_type == AgentEventType::ApprovalRequested
                    && can_remote_approve()
                    && store.has_active_approver_device();
                let mut approval_id: Option<String> = None;
                let mut rx = None;
                if is_remote_apr {
                    let tool_name = ev
                        .metadata
                        .get("toolName")
                        .and_then(|v| v.as_str())
                        .unwrap_or("tool")
                        .to_string();
                    let summary = ev
                        .metadata
                        .get("approvalSummary")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.trim().is_empty())
                        .map(str::to_string)
                        .or_else(|| ev.task_title.clone())
                        .unwrap_or_else(|| format!("Approve {tool_name}"));
                    if let Ok(item) = store.open_pending_approval(
                        &ev.session_id,
                        &ev.provider,
                        ev.workspace_path.as_deref(),
                        &tool_name,
                        &summary,
                        true,
                        25,
                    ) {
                        rx = Some(approval_hub.register(&item.id));
                        approval_id = Some(item.id);
                    }
                }
                let snap = store.record_event(ev)?;
                Ok((snap, approval_id, rx))
            }) {
                Ok((snap, approval_id, rx)) => {
                    on_snapshot(snap);
                    let mut decision_data = None;
                    if let (Some(aid), Some(receiver)) = (approval_id, rx) {
                        match receiver.recv_timeout(Duration::from_secs(24)) {
                            Ok(allow) => {
                                let behavior = if allow { "allow" } else { "deny" };
                                let _ = store.resolve_pending_approval(&aid, behavior);
                                if let Ok(after) = store.snapshot() {
                                    on_snapshot(after);
                                }
                                decision_data = Some(serde_json::json!({ "behavior": behavior }));
                            }
                            Err(_) => {
                                approval_hub.cancel(&aid);
                                let _ = store.resolve_pending_approval(&aid, "timeout_fallback");
                                if let Ok(after) = store.snapshot() {
                                    on_snapshot(after);
                                }
                            }
                        }
                    }
                    PipeResponse {
                        ok: true,
                        message: None,
                        data: decision_data,
                    }
                }
                Err(err) => {
                    debug!(error = %err, "Failed to process EmitRaw");
                    PipeResponse {
                        ok: false,
                        message: Some(err),
                        data: None,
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
                    data: None,
                }
            }
            Err(err) => PipeResponse {
                ok: false,
                message: Some(err),
                data: None,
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
                    data: None,
                }
            }
            Err(err) => PipeResponse {
                ok: false,
                message: Some(err),
                data: None,
            },
        },
        Ok(PipeRequest::TaskComplete { task_id }) => match store.toggle_task(&task_id) {
            Ok(snap) => {
                on_snapshot(snap);
                PipeResponse {
                    ok: true,
                    message: None,
                    data: None,
                }
            }
            Err(err) => PipeResponse {
                ok: false,
                message: Some(err),
                data: None,
            },
        },
        Ok(PipeRequest::TaskList { workspace_path }) => match store.snapshot() {
            Ok(snap) => {
                let tasks: Vec<_> = match workspace_path.as_deref() {
                    Some(ws) if !ws.trim().is_empty() => {
                        let pid = crate::agents::adapters::project_id_from_workspace(ws);
                        snap.tasks.into_iter().filter(|t| t.project_id == pid).collect()
                    }
                    _ => snap.tasks,
                };
                PipeResponse {
                    ok: true,
                    message: None,
                    data: serde_json::to_value(tasks).ok(),
                }
            }
            Err(err) => PipeResponse {
                ok: false,
                message: Some(err),
                data: None,
            },
        },
        Ok(PipeRequest::SetStatus {
            state,
            workspace_path,
            session_id,
            label,
            provider,
        }) => match store.set_cli_status(
            &state,
            workspace_path.as_deref(),
            session_id.as_deref(),
            label.as_deref(),
            provider.as_deref(),
        ) {
            Ok(snap) => {
                on_snapshot(snap);
                PipeResponse {
                    ok: true,
                    message: Some(format!("status={state}")),
                    data: None,
                }
            }
            Err(err) => PipeResponse {
                ok: false,
                message: Some(err),
                data: None,
            },
        },
        Ok(PipeRequest::RequestApproval {
            title,
            command,
            workspace_path,
            tool_name,
            timeout_secs,
            provider,
            session_id,
            approval_id,
        }) => {
            let timeout = timeout_secs.unwrap_or(60).clamp(5, 300);
            let tool = tool_name
                .as_deref()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or("Automation");
            let prov = provider
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("veliq-flow");
            let summary = match command.as_deref().filter(|s| !s.trim().is_empty()) {
                Some(cmd) => format!("{title} — {cmd}"),
                None => title.clone(),
            };
            let seq = HITL_SEQ.fetch_add(1, Ordering::Relaxed);
            let now_ep = crate::agents::model::now_epoch_secs();
            let sid = session_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| format!("hitl-{now_ep}-{seq}"));
            let aid = approval_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| format!("apr-{now_ep}-{seq}"));
            // Register in hub BEFORE inserting into SQLite so an immediate click never races registration
            let rx = approval_hub.register(&aid);
            match store.open_pending_approval_with_id(
                &aid,
                &sid,
                prov,
                workspace_path.as_deref(),
                tool,
                &summary,
                true,
                timeout as i64,
            ) {
                Ok(_item) => {
                    if let Ok(snap) = store.snapshot() {
                        on_snapshot(snap);
                    }
                    let deadline = Instant::now() + Duration::from_secs(timeout);
                    let mut decided: Option<bool> = None;
                    let mut cancelled_or_disconnected = false;
                    loop {
                        let rem = deadline.saturating_duration_since(Instant::now());
                        if rem.is_zero() {
                            break;
                        }
                        let step = rem.min(Duration::from_millis(250));
                        match rx.recv_timeout(step) {
                            Ok(allow) => {
                                decided = Some(allow);
                                break;
                            }
                            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
                                cancelled_or_disconnected = true;
                                break;
                            }
                            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                                if pipe_client_disconnected(handle) {
                                    cancelled_or_disconnected = true;
                                    break;
                                }
                            }
                        }
                    }
                    if let Some(allow) = decided {
                        let behavior = if allow { "allow" } else { "deny" };
                        let _ = store.resolve_pending_approval(&aid, behavior);
                        if let Ok(after) = store.snapshot() {
                            on_snapshot(after);
                        }
                        PipeResponse {
                            ok: true,
                            message: Some(behavior.to_string()),
                            data: Some(serde_json::json!({
                                "approved": allow,
                                "behavior": behavior,
                                "approvalId": aid,
                            })),
                        }
                    } else {
                        approval_hub.cancel(&aid);
                        let reason = if cancelled_or_disconnected { "cancelled" } else { "timeout_fallback" };
                        let _ = store.resolve_pending_approval(&aid, reason);
                        if let Ok(after) = store.snapshot() {
                            on_snapshot(after);
                        }
                        PipeResponse {
                            ok: false,
                            message: Some(reason.to_string()),
                            data: Some(serde_json::json!({
                                "approved": false,
                                "behavior": reason,
                                "approvalId": aid,
                            })),
                        }
                    }
                }
                Err(err) => {
                    approval_hub.cancel(&aid);
                    PipeResponse {
                        ok: false,
                        message: Some(err),
                        data: None,
                    }
                }
            }
        }
        Ok(PipeRequest::CancelApproval {
            approval_id,
            session_id,
            reason,
        }) => {
            let rsn = reason
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("cancelled");
            match store.cancel_pending_approvals(approval_id.as_deref(), session_id.as_deref(), rsn) {
                Ok(cancelled_ids) => {
                    for cid in &cancelled_ids {
                        approval_hub.cancel(cid);
                    }
                    if let Ok(after) = store.snapshot() {
                        on_snapshot(after);
                    }
                    PipeResponse {
                        ok: true,
                        message: Some(format!("cancelled={}", cancelled_ids.len())),
                        data: Some(serde_json::json!({ "cancelledIds": cancelled_ids })),
                    }
                }
                Err(err) => PipeResponse {
                    ok: false,
                    message: Some(err),
                    data: None,
                },
            }
        }
        Err(err) => PipeResponse {
            ok: false,
            message: Some(format!("Invalid pipe JSON: {err}")),
            data: None,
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
