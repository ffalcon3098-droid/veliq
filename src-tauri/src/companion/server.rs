use crate::agents::adapters::normalize_raw_payload;
use crate::agents::model::{AgentCenterSnapshot, AuditLogEntry, CompanionDeviceInfo, DeviceRole, MacroTileConfig};
use crate::agents::store::ApprovalClaimError;
use crate::commands::AppState;
use crate::companion::macros::{execute_safe_macro, MacroExecResult};
use crate::companion::pairing::{csprng_hex, PairPollResponse, PairingCoordinator};
use crate::widgets::WidgetTelemetrySnapshot;
use crate::windows::activation;
use axum::body::Body;
use axum::extract::ws::{Message, WebSocket};
use axum::extract::{DefaultBodyLimit, Multipart, Path as AxumPath, Query, State, WebSocketUpgrade};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::{HashMap, VecDeque};
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tokio::sync::broadcast;

pub trait CompanionUiBridge: Send + Sync {
    fn emit_agents(&self, snap: &AgentCenterSnapshot);
    fn emit_companion(&self);
    fn emit_widgets(&self, snap: &WidgetTelemetrySnapshot);
    fn emit_vibe_toggled(&self);
    fn load_embedded_asset(&self, clean_rel_path: &str) -> Option<Vec<u8>>;
}

#[derive(Clone)]
pub struct CompanionServerState {
    pub ui_bridge: Option<Arc<dyn CompanionUiBridge>>,
    pub app_state: Arc<AppState>,
    pub pairing: Arc<PairingCoordinator>,
    pub ws_tx: broadcast::Sender<String>,
    pub pair_rate: Arc<Mutex<VecDeque<Instant>>>,
    pub auth_fail_rate: Arc<Mutex<VecDeque<Instant>>>,
    pub active_ws_devices: Arc<Mutex<HashMap<String, usize>>>,
    pub ws_tickets: Arc<Mutex<HashMap<String, (CompanionDeviceInfo, Instant)>>>,
    pub dev_dist_dir: Option<PathBuf>,
}

impl CompanionServerState {
    fn emit_agents(&self, snap: &AgentCenterSnapshot) {
        if let Some(ref b) = self.ui_bridge {
            b.emit_agents(snap);
        }
    }

    fn emit_companion(&self) {
        if let Some(ref b) = self.ui_bridge {
            b.emit_companion();
        }
    }

    fn emit_widgets(&self, snap: &WidgetTelemetrySnapshot) {
        if let Some(ref b) = self.ui_bridge {
            b.emit_widgets(snap);
        }
    }

    fn is_device_ws_connected(&self, device_id: &str) -> bool {
        self.active_ws_devices
            .lock()
            .map(|g| g.get(device_id).copied().unwrap_or(0) > 0)
            .unwrap_or(false)
    }
}

struct WsActiveGuard {
    map: Arc<Mutex<HashMap<String, usize>>>,
    device_id: String,
    ui_bridge: Option<Arc<dyn CompanionUiBridge>>,
}

impl Drop for WsActiveGuard {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.map.lock() {
            if let Some(cnt) = guard.get_mut(&self.device_id) {
                *cnt = cnt.saturating_sub(1);
                if *cnt == 0 {
                    guard.remove(&self.device_id);
                }
            }
        }
        if let Some(ref bridge) = self.ui_bridge {
            bridge.emit_companion();
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionSnapshotPayload {
    pub host_name: String,
    pub version: String,
    pub active_kit: String,
    pub device: CompanionDeviceInfo,
    pub agents: AgentCenterSnapshot,
    pub telemetry: WidgetTelemetrySnapshot,
    pub macros: Vec<MacroTileConfig>,
    pub recent_audit: Vec<AuditLogEntry>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairSubmitBody {
    pub pair_code: String,
    pub device_name: String,
    #[serde(default = "default_phone")]
    pub device_type: String,
    #[serde(default = "default_read_role")]
    pub requested_role: DeviceRole,
}

fn default_phone() -> String {
    "phone".into()
}

fn default_read_role() -> DeviceRole {
    DeviceRole::ReadOnly
}

#[derive(Deserialize)]
pub struct WsAuthQuery {
    pub ticket: Option<String>,
    pub token: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskCreateBody {
    pub workspace_path: String,
    pub title: String,
    pub source_provider: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalDecisionBody {
    pub allow: bool,
    pub expected_session_id: Option<String>,
    pub expected_provider: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroRunBody {
    pub workspace_path: Option<String>,
    #[serde(default)]
    pub confirmed: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QaIssueBody {
    pub workspace_path: String,
    pub session_id: Option<String>,
    pub title: String,
    #[serde(default = "default_med")]
    pub severity: String,
    #[serde(default)]
    pub notes: String,
    pub attachment_id: Option<String>,
    pub annotations_json: Option<String>,
    #[serde(default = "default_true_flag")]
    pub link_task: bool,
}

fn default_med() -> String {
    "medium".into()
}

fn default_true_flag() -> bool {
    true
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionAppAudioBody {
    pub pid: u32,
    pub volume: Option<u8>,
    pub muted: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionMicBody {
    pub muted: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionPitchFocusBody {
    pub hwnd: isize,
}

pub fn build_router(state: CompanionServerState) -> Router {
    Router::new()
        .route("/", get(serve_companion_index))
        .route("/companion.html", get(serve_companion_index))
        .route("/assets/*path", get(serve_companion_asset))
        .route("/api/pair/request", post(handle_pair_request))
        .route("/api/pair/status/:req_id", get(handle_pair_status))
        .route("/api/snapshot", get(handle_get_snapshot))
        .route("/api/companion/window-snapshot", get(handle_get_window_snapshot))
        .route("/api/companion/audio", get(handle_get_audio_mixer))
        .route("/api/companion/audio/app", post(handle_set_app_audio))
        .route("/api/companion/audio/mic", post(handle_set_mic_mute))
        .route("/api/companion/pitch", get(handle_get_pitch_state))
        .route("/api/companion/pitch/focus", post(handle_focus_pitch_window))
        .route("/api/tasks", post(handle_create_task))
        .route("/api/tasks/:id/toggle", post(handle_toggle_task))
        .route("/api/approvals/:id/decide", post(handle_decide_approval))
        .route("/api/sessions/:id/focus", post(handle_focus_session))
        .route("/api/sessions/:id/cancel", post(handle_cancel_session))
        .route("/api/macros/:id/run", post(handle_run_macro))
        .route("/api/qa/issues", post(handle_create_qa_issue))
        .route("/api/qa/upload", post(handle_upload_qa_image))
        .route("/api/qa/attachments/:id", get(handle_get_qa_attachment))
        .route("/api/ws-ticket", post(handle_create_ws_ticket))
        .route("/ws", get(handle_ws_upgrade))
        .layer(DefaultBodyLimit::max(9 * 1024 * 1024))
        .with_state(state)
}

fn extract_bearer(headers: &HeaderMap) -> Option<&str> {
    let val = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    val.strip_prefix("Bearer ").map(str::trim)
}

fn verify_same_origin(headers: &HeaderMap) -> Result<(), Response> {
    let Some(origin_raw) = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok()) else {
        return Ok(());
    };
    let origin_auth = origin_raw
        .trim()
        .strip_prefix("https://")
        .map(|s| s.split('/').next().unwrap_or(s).to_ascii_lowercase());
    let host_auth = headers
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_ascii_lowercase());
    match (origin_auth, host_auth) {
        (Some(orig), Some(host)) if !orig.is_empty() && orig == host => Ok(()),
        _ => Err((
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Cross-origin request rejected" })),
        )
            .into_response()),
    }
}

fn check_auth_rate_limited(state: &CompanionServerState) -> Result<(), Response> {
    if let Ok(mut guard) = state.auth_fail_rate.lock() {
        let now = Instant::now();
        while guard.front().map(|t| now.duration_since(*t).as_secs() > 30).unwrap_or(false) {
            guard.pop_front();
        }
        if guard.len() >= 30 {
            return Err((
                StatusCode::TOO_MANY_REQUESTS,
                Json(json!({ "error": "Too many failed authentication attempts; wait 30s" })),
            )
                .into_response());
        }
    }
    Ok(())
}

fn record_auth_failure(state: &CompanionServerState) {
    if let Ok(mut guard) = state.auth_fail_rate.lock() {
        guard.push_back(Instant::now());
    }
}

fn auth_device(
    headers: &HeaderMap,
    state: &CompanionServerState,
) -> Result<CompanionDeviceInfo, Response> {
    check_auth_rate_limited(state)?;
    let Some(tok) = extract_bearer(headers) else {
        record_auth_failure(state);
        return Err((StatusCode::UNAUTHORIZED, Json(json!({ "error": "Missing bearer token" }))).into_response());
    };
    match state.app_state.agent_store.authenticate_device_token(tok) {
        Some(dev) => Ok(dev),
        None => {
            record_auth_failure(state);
            Err((StatusCode::UNAUTHORIZED, Json(json!({ "error": "Unauthorized or revoked device" }))).into_response())
        }
    }
}

pub fn is_valid_attachment_id(id: &str) -> bool {
    let Some((stem, ext)) = id.split_once('.') else {
        return false;
    };
    !stem.is_empty()
        && stem.len() <= 64
        && stem.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')
        && matches!(ext, "png" | "jpg" | "webp")
}

fn guess_content_type(path: &str) -> &'static str {
    if path.ends_with(".html") {
        "text/html; charset=utf-8"
    } else if path.ends_with(".js") || path.ends_with(".mjs") {
        "application/javascript; charset=utf-8"
    } else if path.ends_with(".css") {
        "text/css; charset=utf-8"
    } else if path.ends_with(".svg") {
        "image/svg+xml"
    } else if path.ends_with(".png") {
        "image/png"
    } else if path.ends_with(".json") || path.ends_with(".webmanifest") {
        "application/json; charset=utf-8"
    } else {
        "application/octet-stream"
    }
}

fn load_frontend_asset(state: &CompanionServerState, rel_path: &str) -> Option<Vec<u8>> {
    let clean = rel_path.trim_start_matches('/');
    if clean.is_empty() || clean.contains("..") || clean.contains('\\') {
        return None;
    }
    if let Some(ref bridge) = state.ui_bridge {
        if let Some(bytes) = bridge.load_embedded_asset(clean) {
            return Some(bytes);
        }
    }
    if let Some(ref dist_dir) = state.dev_dist_dir {
        if let (Ok(base_canon), Ok(cand_canon)) = (
            dist_dir.canonicalize(),
            dist_dir.join(clean).canonicalize(),
        ) {
            if cand_canon.starts_with(&base_canon) && cand_canon.is_file() {
                if let Ok(bytes) = fs::read(cand_canon) {
                    return Some(bytes);
                }
            }
        }
    }
    None
}

const COMPANION_CSP: &str = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' wss: https:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'";

async fn serve_companion_index(State(state): State<CompanionServerState>) -> Response {
    if let Some(bytes) = load_frontend_asset(&state, "companion.html") {
        return (
            [
                (header::CONTENT_TYPE, "text/html; charset=utf-8"),
                (header::CONTENT_SECURITY_POLICY, COMPANION_CSP),
                (header::X_FRAME_OPTIONS, "DENY"),
                (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
                (header::REFERRER_POLICY, "no-referrer"),
            ],
            bytes,
        )
            .into_response();
    }
    let fallback = r#"<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>veliq. Companion</title></head><body style="background:#0b1120;color:#e2e8f0;font-family:system-ui;padding:24px"><h2>veliq. Companion Host Active</h2><p>Build frontend assets (<code>npm run build</code>) so companion.html is available.</p></body></html>"#;
    (
        [
            (header::CONTENT_TYPE, "text/html; charset=utf-8"),
            (header::CONTENT_SECURITY_POLICY, COMPANION_CSP),
            (header::X_FRAME_OPTIONS, "DENY"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            (header::REFERRER_POLICY, "no-referrer"),
        ],
        fallback,
    )
        .into_response()
}

async fn serve_companion_asset(
    AxumPath(path): AxumPath<String>,
    State(state): State<CompanionServerState>,
) -> Response {
    let rel = format!("assets/{path}");
    if let Some(bytes) = load_frontend_asset(&state, &rel) {
        return ([(header::CONTENT_TYPE, guess_content_type(&rel))], bytes).into_response();
    }
    StatusCode::NOT_FOUND.into_response()
}

async fn handle_pair_request(
    headers: HeaderMap,
    State(state): State<CompanionServerState>,
    Json(body): Json<PairSubmitBody>,
) -> Response {
    if let Err(resp) = verify_same_origin(&headers) {
        return resp;
    }
    // Simple sliding rate limit: max 12 pairing requests per 30 seconds
    if let Ok(mut guard) = state.pair_rate.lock() {
        let now = Instant::now();
        while guard.front().map(|t| now.duration_since(*t).as_secs() > 30).unwrap_or(false) {
            guard.pop_front();
        }
        if guard.len() >= 12 {
            return (
                StatusCode::TOO_MANY_REQUESTS,
                Json(json!({ "error": "Too many pairing attempts; wait 30s" })),
            )
                .into_response();
        }
        guard.push_back(now);
    }

    match state.pairing.submit_pair_request(
        &body.pair_code,
        &body.device_name,
        &body.device_type,
        body.requested_role,
    ) {
        Ok(pending) => {
            state.emit_companion();
            (StatusCode::OK, Json(pending)).into_response()
        }
        Err(msg) => (StatusCode::BAD_REQUEST, Json(json!({ "error": msg }))).into_response(),
    }
}

async fn handle_pair_status(
    AxumPath(req_id): AxumPath<String>,
    State(state): State<CompanionServerState>,
) -> Json<PairPollResponse> {
    Json(state.pairing.poll_pair_status(&req_id))
}

fn build_companion_snapshot(
    state: &CompanionServerState,
    device: CompanionDeviceInfo,
) -> Result<CompanionSnapshotPayload, String> {
    let agents = state.app_state.agent_store.snapshot()?;
    let telemetry = state
        .app_state
        .telemetry
        .read()
        .map(|g| g.clone())
        .unwrap_or_default();
    let macros = state.app_state.agent_store.list_macros()?;
    let recent_audit = state.app_state.agent_store.list_audit_logs(25)?;
    let host_name = std::env::var("COMPUTERNAME").unwrap_or_else(|_| "Windows Host".into());
    let active_kit = state
        .app_state
        .settings
        .read()
        .map(|s| s.active_kit.clone())
        .unwrap_or_else(|_| "builder".to_string());

    Ok(CompanionSnapshotPayload {
        host_name,
        version: "0.3.3".into(),
        active_kit,
        device,
        agents,
        telemetry,
        macros,
        recent_audit,
    })
}

async fn handle_get_snapshot(
    headers: HeaderMap,
    State(state): State<CompanionServerState>,
) -> Response {
    let device = match auth_device(&headers, &state) {
        Ok(d) => d,
        Err(resp) => return resp,
    };
    match build_companion_snapshot(&state, device) {
        Ok(snap) => (StatusCode::OK, Json(snap)).into_response(),
        Err(err) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": err }))).into_response(),
    }
}

async fn handle_get_window_snapshot(
    headers: HeaderMap,
    State(state): State<CompanionServerState>,
) -> Response {
    let device = match auth_device(&headers, &state) {
        Ok(d) => d,
        Err(resp) => return resp,
    };
    let watched = state
        .app_state
        .watched_game_hwnd
        .lock()
        .ok()
        .and_then(|g| g.clone());
    let Some((hwnd, title)) = watched else {
        return (
            StatusCode::CONFLICT,
            Json(json!({ "error": "No watched window opted in on desktop" })),
        )
            .into_response();
    };
    {
        let mut last = state
            .app_state
            .last_watchdog_capture
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(prev) = *last {
            if prev.elapsed() < std::time::Duration::from_secs(3) {
                return (
                    StatusCode::TOO_MANY_REQUESTS,
                    Json(json!({ "error": "Window snapshot rate-limited (wait 3s)" })),
                )
                    .into_response();
            }
        }
        *last = Some(Instant::now());
    }
    let game_auto_sleep = state
        .app_state
        .settings
        .read()
        .map(|s| s.game_auto_sleep)
        .unwrap_or(true);
    let is_fullscreen = state
        .app_state
        .any_fullscreen_active
        .load(std::sync::atomic::Ordering::Relaxed)
        || state
            .app_state
            .is_fullscreen_hidden
            .load(std::sync::atomic::Ordering::Relaxed);
    let store = Arc::clone(&state.app_state.agent_store);
    let app_state_arc = Arc::clone(&state.app_state);
    let device_id = device.id.clone();
    let prev_frame = state
        .app_state
        .watchdog_frame_state
        .lock()
        .ok()
        .and_then(|g| *g);
    match tokio::task::spawn_blocking(move || {
        let (res, next_frame) = crate::widgets::gaming::capture_watched_window_snapshot(
            Some(hwnd),
            Some(title),
            game_auto_sleep,
            is_fullscreen,
            prev_frame,
        );
        if let Ok(mut guard) = app_state_arc.watchdog_frame_state.lock() {
            *guard = next_frame;
        }
        store.record_audit(
            "companion",
            Some(&device_id),
            "window:snapshot",
            None,
            &res.status.state,
        );
        res
    })
    .await
    {
        Ok(res) => (StatusCode::OK, Json(res)).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

async fn handle_get_audio_mixer(
    headers: HeaderMap,
    State(state): State<CompanionServerState>,
) -> Response {
    if let Err(resp) = auth_device(&headers, &state) {
        return resp;
    }
    match tokio::task::spawn_blocking(crate::widgets::audio_mixer::get_audio_mixer_snapshot).await {
        Ok(snap) => (StatusCode::OK, Json(snap)).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

async fn handle_set_app_audio(
    headers: HeaderMap,
    State(state): State<CompanionServerState>,
    Json(body): Json<CompanionAppAudioBody>,
) -> Response {
    if let Err(resp) = verify_same_origin(&headers) {
        return resp;
    }
    let device = match auth_device(&headers, &state) {
        Ok(d) => d,
        Err(resp) => return resp,
    };
    if !matches!(device.role, DeviceRole::MacroRunner | DeviceRole::Approver) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Audio control requires Macro Runner or Approver role" })),
        )
            .into_response();
    }
    let store = Arc::clone(&state.app_state.agent_store);
    let device_id = device.id.clone();
    match tokio::task::spawn_blocking(move || -> Result<_, String> {
        if let Some(vol) = body.volume {
            crate::widgets::audio_mixer::set_app_session_volume(body.pid, vol)?;
        }
        if let Some(muted) = body.muted {
            crate::widgets::audio_mixer::set_app_session_mute(body.pid, muted)?;
        }
        store.record_audit("companion", Some(&device_id), "audio:app", None, "updated");
        Ok(crate::widgets::audio_mixer::get_audio_mixer_snapshot())
    })
    .await
    {
        Ok(Ok(snap)) => (StatusCode::OK, Json(snap)).into_response(),
        Ok(Err(msg)) => (StatusCode::BAD_REQUEST, Json(json!({ "error": msg }))).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

async fn handle_set_mic_mute(
    headers: HeaderMap,
    State(state): State<CompanionServerState>,
    Json(body): Json<CompanionMicBody>,
) -> Response {
    if let Err(resp) = verify_same_origin(&headers) {
        return resp;
    }
    let device = match auth_device(&headers, &state) {
        Ok(d) => d,
        Err(resp) => return resp,
    };
    if !matches!(device.role, DeviceRole::MacroRunner | DeviceRole::Approver) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Mic mute requires Macro Runner or Approver role" })),
        )
            .into_response();
    }
    let store = Arc::clone(&state.app_state.agent_store);
    let device_id = device.id.clone();
    match tokio::task::spawn_blocking(move || -> Result<_, String> {
        let _ = crate::widgets::audio_mixer::set_mic_mute(body.muted)?;
        store.record_audit(
            "companion",
            Some(&device_id),
            "audio:mic",
            None,
            if body.muted { "muted" } else { "unmuted" },
        );
        Ok(crate::widgets::audio_mixer::get_audio_mixer_snapshot())
    })
    .await
    {
        Ok(Ok(snap)) => (StatusCode::OK, Json(snap)).into_response(),
        Ok(Err(msg)) => (StatusCode::BAD_REQUEST, Json(json!({ "error": msg }))).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

async fn handle_get_pitch_state(
    headers: HeaderMap,
    State(state): State<CompanionServerState>,
) -> Response {
    if let Err(resp) = auth_device(&headers, &state) {
        return resp;
    }
    let active = state
        .app_state
        .settings
        .read()
        .map(|s| s.client_pitch_mode)
        .unwrap_or(false);
    let allowed_set: std::collections::HashSet<isize> = state
        .app_state
        .pitch_allowed_hwnds
        .lock()
        .map(|g| g.iter().copied().collect())
        .unwrap_or_default();
    let allowed_windows: Vec<serde_json::Value> = if active && !allowed_set.is_empty() {
        state
            .app_state
            .registry
            .read()
            .map(|reg| {
                reg.windows
                    .iter()
                    .filter(|w| allowed_set.contains(&w.hwnd))
                    .map(|w| {
                        json!({
                            "hwnd": w.hwnd,
                            "appName": w.app_name,
                            "title": w.title,
                            "isActive": w.is_active
                        })
                    })
                    .collect()
            })
            .unwrap_or_default()
    } else {
        Vec::new()
    };
    (
        StatusCode::OK,
        Json(json!({ "active": active, "allowedWindows": allowed_windows })),
    )
        .into_response()
}

async fn handle_focus_pitch_window(
    headers: HeaderMap,
    State(state): State<CompanionServerState>,
    Json(body): Json<CompanionPitchFocusBody>,
) -> Response {
    if let Err(resp) = verify_same_origin(&headers) {
        return resp;
    }
    let device = match auth_device(&headers, &state) {
        Ok(d) => d,
        Err(resp) => return resp,
    };
    if !matches!(device.role, DeviceRole::MacroRunner | DeviceRole::Approver) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Pitch remote requires Macro Runner or Approver role" })),
        )
            .into_response();
    }
    let active = state
        .app_state
        .settings
        .read()
        .map(|s| s.client_pitch_mode)
        .unwrap_or(false);
    let is_allowed = active
        && state
            .app_state
            .pitch_allowed_hwnds
            .lock()
            .map(|g| g.contains(&body.hwnd))
            .unwrap_or(false);
    if !is_allowed {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Window is not in the active Pitch Shield allowlist" })),
        )
            .into_response();
    }
    let store = Arc::clone(&state.app_state.agent_store);
    let device_id = device.id.clone();
    let hwnd = body.hwnd;
    let res = tokio::task::spawn_blocking(move || {
        let act = crate::windows::activation::activate_window(hwnd);
        store.record_audit("companion", Some(&device_id), "pitch:focus", None, "focused");
        act
    })
    .await;
    match res {
        Ok(act) => (StatusCode::OK, Json(act)).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

fn is_allowed_note_or_known_workspace(state: &CompanionServerState, ws: &str) -> bool {
    let trimmed = ws.trim();
    trimmed.eq_ignore_ascii_case("general")
        || state.app_state.agent_store.has_known_workspace(trimmed)
}

async fn handle_create_task(
    headers: HeaderMap,
    State(state): State<CompanionServerState>,
    Json(body): Json<TaskCreateBody>,
) -> Response {
    if let Err(resp) = verify_same_origin(&headers) {
        return resp;
    }
    let device = match auth_device(&headers, &state) {
        Ok(d) => d,
        Err(resp) => return resp,
    };
    if !device.role.can_write_qa() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "Device lacks task/QA permission" }))).into_response();
    }
    if !is_allowed_note_or_known_workspace(&state, &body.workspace_path) {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Workspace is not in the authorized project registry" })),
        )
            .into_response();
    }
    let prov = body.source_provider.as_deref().unwrap_or("companion");
    match state
        .app_state
        .agent_store
        .add_task(&body.workspace_path, &body.title, Some(prov))
    {
        Ok(snap) => {
            state.app_state.agent_store.record_audit(
                &device.name,
                Some(&device.id),
                "task:add",
                Some(&body.workspace_path),
                &body.title,
            );
            state.emit_agents(&snap);
            let _ = state.ws_tx.send(json!({ "type": "agents_updated" }).to_string());
            (StatusCode::OK, Json(snap)).into_response()
        }
        Err(err) => (StatusCode::BAD_REQUEST, Json(json!({ "error": err }))).into_response(),
    }
}

async fn handle_toggle_task(
    AxumPath(task_id): AxumPath<String>,
    headers: HeaderMap,
    State(state): State<CompanionServerState>,
) -> Response {
    if let Err(resp) = verify_same_origin(&headers) {
        return resp;
    }
    let device = match auth_device(&headers, &state) {
        Ok(d) => d,
        Err(resp) => return resp,
    };
    if !device.role.can_write_qa() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "Device lacks task permission" }))).into_response();
    }
    match state.app_state.agent_store.toggle_task(&task_id) {
        Ok(snap) => {
            state
                .app_state
                .agent_store
                .record_audit(&device.name, Some(&device.id), "task:toggle", None, &task_id);
            state.emit_agents(&snap);
            let _ = state.ws_tx.send(json!({ "type": "agents_updated" }).to_string());
            (StatusCode::OK, Json(snap)).into_response()
        }
        Err(err) => (StatusCode::BAD_REQUEST, Json(json!({ "error": err }))).into_response(),
    }
}

async fn handle_decide_approval(
    AxumPath(approval_id): AxumPath<String>,
    headers: HeaderMap,
    State(state): State<CompanionServerState>,
    Json(body): Json<ApprovalDecisionBody>,
) -> Response {
    if let Err(resp) = verify_same_origin(&headers) {
        return resp;
    }
    let device = match auth_device(&headers, &state) {
        Ok(d) => d,
        Err(resp) => return resp,
    };
    if !device.role.can_decide_approvals() {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Device requires `approver` role for remote decisions" })),
        )
            .into_response();
    }
    let remote_enabled = state
        .app_state
        .settings
        .read()
        .map(|s| s.companion_allow_remote_approvals)
        .unwrap_or(false);
    if !remote_enabled {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Remote approvals are disabled in desktop settings" })),
        )
            .into_response();
    }
    if !state.is_device_ws_connected(&device.id) {
        return (
            StatusCode::CONFLICT,
            Json(json!({ "error": "Approver device must have an active Companion WebSocket connection" })),
        )
            .into_response();
    }

    let label = if body.allow { "allow" } else { "deny" };
    let claimed = match state.app_state.agent_store.claim_pending_approval(
        &approval_id,
        label,
        body.expected_session_id.as_deref(),
        body.expected_provider.as_deref(),
        true,
    ) {
        Ok(item) => item,
        Err(ApprovalClaimError::NotFound) => {
            return (StatusCode::NOT_FOUND, Json(json!({ "error": "Approval request not found" }))).into_response();
        }
        Err(ApprovalClaimError::AlreadyDecided) => {
            return (StatusCode::CONFLICT, Json(json!({ "error": "Approval already decided" }))).into_response();
        }
        Err(ApprovalClaimError::Expired) => {
            return (StatusCode::GONE, Json(json!({ "error": "Approval request expired" }))).into_response();
        }
        Err(ApprovalClaimError::RemoteNotAllowed) => {
            return (StatusCode::FORBIDDEN, Json(json!({ "error": "Provider does not allow remote approval" }))).into_response();
        }
        Err(ApprovalClaimError::SessionMismatch) => {
            return (StatusCode::CONFLICT, Json(json!({ "error": "Approval session or provider mismatch" }))).into_response();
        }
        Err(ApprovalClaimError::SessionNotAwaiting) => {
            return (StatusCode::CONFLICT, Json(json!({ "error": "Session is no longer awaiting approval" }))).into_response();
        }
        Err(ApprovalClaimError::Db(err)) => {
            return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": err }))).into_response();
        }
    };

    let delivered = state.app_state.approval_hub.decide(&approval_id, body.allow);
    state.app_state.agent_store.record_audit(
        &device.name,
        Some(&device.id),
        &format!("approval:{label}"),
        claimed.workspace_path.as_deref(),
        if delivered { "dispatched_to_hook" } else { "no_active_waiter" },
    );
    if let Ok(snap) = state.app_state.agent_store.snapshot() {
        state.emit_agents(&snap);
    }
    let _ = state.ws_tx.send(json!({ "type": "agents_updated" }).to_string());
    if delivered {
        (StatusCode::OK, Json(json!({ "ok": true, "decision": label }))).into_response()
    } else {
        (
            StatusCode::GONE,
            Json(json!({ "error": "Approval waiter already timed out or resolved on desktop" })),
        )
            .into_response()
    }
}

async fn handle_focus_session(
    AxumPath(session_id): AxumPath<String>,
    headers: HeaderMap,
    State(state): State<CompanionServerState>,
) -> Response {
    if let Err(resp) = verify_same_origin(&headers) {
        return resp;
    }
    let device = match auth_device(&headers, &state) {
        Ok(d) => d,
        Err(resp) => return resp,
    };
    let snap = match state.app_state.agent_store.snapshot() {
        Ok(s) => s,
        Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e }))).into_response(),
    };
    let Some(sess) = snap.sessions.into_iter().find(|s| s.id == session_id) else {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": "Session not found" }))).into_response();
    };
    let ws_hint = sess
        .workspace_path
        .as_deref()
        .and_then(|p| std::path::Path::new(p).file_name())
        .map(|n| n.to_string_lossy().to_ascii_lowercase());
    let prov = sess.provider.to_ascii_lowercase();
    let target_hwnd = state.app_state.registry.read().ok().and_then(|reg| {
        reg.windows
            .iter()
            .find(|w| {
                ws_hint
                    .as_ref()
                    .map(|h| w.title.to_ascii_lowercase().contains(h))
                    .unwrap_or(false)
            })
            .or_else(|| {
                reg.windows.iter().find(|w| {
                    let ak = w.app_key.to_ascii_lowercase();
                    match prov.as_str() {
                        "cursor" => ak.contains("cursor"),
                        "antigravity" => ak.contains("antigravity"),
                        "grok" => ak.contains("grok") || ak.contains("windowsterminal") || ak.contains("powershell"),
                        _ => ak.contains("windowsterminal") || ak.contains("powershell") || ak.contains("code"),
                    }
                })
            })
            .map(|w| w.hwnd)
    });

    if let Some(hwnd) = target_hwnd {
        let res = activation::activate_window(hwnd);
        state.app_state.agent_store.record_audit(
            &device.name,
            Some(&device.id),
            "session:focus",
            sess.workspace_path.as_deref(),
            &res.message,
        );
        (StatusCode::OK, Json(res)).into_response()
    } else {
        (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Matching desktop IDE or terminal window not open" })),
        )
            .into_response()
    }
}

async fn handle_cancel_session(
    AxumPath(session_id): AxumPath<String>,
    headers: HeaderMap,
    State(state): State<CompanionServerState>,
) -> Response {
    if let Err(resp) = verify_same_origin(&headers) {
        return resp;
    }
    let device = match auth_device(&headers, &state) {
        Ok(d) => d,
        Err(resp) => return resp,
    };
    if !device.role.can_decide_approvals() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "Insufficient permissions" }))).into_response();
    }
    let snap = match state.app_state.agent_store.snapshot() {
        Ok(s) => s,
        Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e }))).into_response(),
    };
    let Some(sess) = snap.sessions.into_iter().find(|s| s.id == session_id) else {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": "Session not found" }))).into_response();
    };
    if !sess.capabilities.cancellation {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": format!("Provider `{}` does not support remote cancellation", sess.provider) })),
        )
            .into_response();
    }
    // Emit turn_finished/session_ended for cancellation-capable integrations (FreeForge / managed Codex App Server)
    if let Ok(ev) = normalize_raw_payload(
        &sess.provider,
        json!({
            "session_id": sess.id,
            "workspace_path": sess.workspace_path,
            "hook_event_name": "session_ended",
            "taskTitle": "Cancelled from Companion"
        }),
    ) {
        if let Ok(next) = state.app_state.agent_store.record_event(ev) {
            state.emit_agents(&next);
        }
    }
    state.app_state.agent_store.record_audit(
        &device.name,
        Some(&device.id),
        "session:cancel",
        sess.workspace_path.as_deref(),
        "requested",
    );
    let _ = state.ws_tx.send(json!({ "type": "agents_updated" }).to_string());
    (StatusCode::OK, Json(json!({ "ok": true }))).into_response()
}

async fn handle_run_macro(
    AxumPath(macro_id): AxumPath<String>,
    headers: HeaderMap,
    State(state): State<CompanionServerState>,
    Json(body): Json<MacroRunBody>,
) -> Response {
    if let Err(resp) = verify_same_origin(&headers) {
        return resp;
    }
    let device = match auth_device(&headers, &state) {
        Ok(d) => d,
        Err(resp) => return resp,
    };
    if !device.role.can_run_macros() {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Device requires `macro_runner` or `approver` role" })),
        )
            .into_response();
    }
    let bridge = state.ui_bridge.clone();
    let app_state = Arc::clone(&state.app_state);
    let actor = device.name.clone();
    let dev_id = device.id.clone();
    let res: Result<MacroExecResult, String> = tokio::task::spawn_blocking(move || {
        execute_safe_macro(
            &macro_id,
            body.workspace_path.as_deref(),
            body.confirmed,
            &actor,
            Some(&dev_id),
            move || {
                if let Some(ref b) = bridge {
                    b.emit_vibe_toggled();
                }
            },
            &app_state,
        )
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|r| r);

    match res {
        Ok(out) => {
            if let Ok(guard) = state.app_state.telemetry.read() {
                state.emit_widgets(&guard);
            }
            let _ = state.ws_tx.send(json!({ "type": "agents_updated" }).to_string());
            (StatusCode::OK, Json(out)).into_response()
        }
        Err(err) => (StatusCode::BAD_REQUEST, Json(json!({ "error": err }))).into_response(),
    }
}

async fn handle_upload_qa_image(
    headers: HeaderMap,
    State(state): State<CompanionServerState>,
    mut multipart: Multipart,
) -> Response {
    if let Err(resp) = verify_same_origin(&headers) {
        return resp;
    }
    let device = match auth_device(&headers, &state) {
        Ok(d) => d,
        Err(resp) => return resp,
    };
    if !device.role.can_write_qa() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "Device lacks QA upload permission" }))).into_response();
    }

    while let Ok(Some(field)) = multipart.next_field().await {
        if field.name() == Some("image") || field.name() == Some("file") {
            let bytes = match field.bytes().await {
                Ok(b) => b,
                Err(e) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": e.to_string() }))).into_response(),
            };
            if bytes.len() > 8 * 1024 * 1024 {
                return (StatusCode::PAYLOAD_TOO_LARGE, Json(json!({ "error": "Image exceeds 8 MiB limit" }))).into_response();
            }
            // Validate image magic bytes rather than trusting filenames/extensions
            let ext = if bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47]) {
                "png"
            } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
                "jpg"
            } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
                "webp"
            } else {
                return (
                    StatusCode::UNSUPPORTED_MEDIA_TYPE,
                    Json(json!({ "error": "Only valid PNG, JPEG, or WebP images are accepted" })),
                )
                    .into_response();
            };

            let qa_dir = state.app_state.app_data_dir.join("qa_attachments");
            if let Err(e) = fs::create_dir_all(&qa_dir) {
                return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response();
            }
            let rand_id = match csprng_hex(12) {
                Ok(id) => id,
                Err(e) => {
                    return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e }))).into_response();
                }
            };
            let attachment_id = format!("{rand_id}.{ext}");
            let target = qa_dir.join(&attachment_id);
            if let Err(e) = fs::write(&target, &bytes) {
                return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response();
            }
            state.app_state.agent_store.record_audit(
                &device.name,
                Some(&device.id),
                "qa:upload_image",
                None,
                &attachment_id,
            );
            return (StatusCode::OK, Json(json!({ "attachmentId": attachment_id }))).into_response();
        }
    }
    (StatusCode::BAD_REQUEST, Json(json!({ "error": "Missing `image` multipart field" }))).into_response()
}

async fn handle_get_qa_attachment(
    AxumPath(attachment_id): AxumPath<String>,
    headers: HeaderMap,
    State(state): State<CompanionServerState>,
) -> Response {
    if let Err(resp) = auth_device(&headers, &state) {
        return resp;
    }
    if !is_valid_attachment_id(&attachment_id) {
        return StatusCode::BAD_REQUEST.into_response();
    }
    let target = state.app_state.app_data_dir.join("qa_attachments").join(&attachment_id);
    match fs::read(&target) {
        Ok(bytes) => {
            let ct = if attachment_id.ends_with(".png") {
                "image/png"
            } else if attachment_id.ends_with(".webp") {
                "image/webp"
            } else {
                "image/jpeg"
            };
            Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, ct)
                .header(header::CACHE_CONTROL, "private, no-store")
                .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
                .header(header::X_FRAME_OPTIONS, "DENY")
                .header(header::REFERRER_POLICY, "no-referrer")
                .body(Body::from(bytes))
                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
        }
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn handle_create_qa_issue(
    headers: HeaderMap,
    State(state): State<CompanionServerState>,
    Json(body): Json<QaIssueBody>,
) -> Response {
    if let Err(resp) = verify_same_origin(&headers) {
        return resp;
    }
    let device = match auth_device(&headers, &state) {
        Ok(d) => d,
        Err(resp) => return resp,
    };
    if !device.role.can_write_qa() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "Device lacks QA report permission" }))).into_response();
    }
    if !is_allowed_note_or_known_workspace(&state, &body.workspace_path) {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Workspace is not in the authorized project registry" })),
        )
            .into_response();
    }
    if let Some(ref att) = body.attachment_id {
        if !is_valid_attachment_id(att) {
            return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Invalid attachmentId" }))).into_response();
        }
    }
    match state.app_state.agent_store.add_qa_issue(
        &body.workspace_path,
        body.session_id.as_deref(),
        &body.title,
        &body.severity,
        &body.notes,
        body.attachment_id.as_deref(),
        body.annotations_json.as_deref(),
        body.link_task,
    ) {
        Ok(snap) => {
            state.app_state.agent_store.record_audit(
                &device.name,
                Some(&device.id),
                "qa:create_issue",
                Some(&body.workspace_path),
                &body.title,
            );
            state.emit_agents(&snap);
            let _ = state.ws_tx.send(json!({ "type": "agents_updated" }).to_string());
            (StatusCode::OK, Json(snap)).into_response()
        }
        Err(err) => (StatusCode::BAD_REQUEST, Json(json!({ "error": err }))).into_response(),
    }
}

async fn handle_create_ws_ticket(
    headers: HeaderMap,
    State(state): State<CompanionServerState>,
) -> Response {
    if let Err(resp) = verify_same_origin(&headers) {
        return resp;
    }
    let device = match auth_device(&headers, &state) {
        Ok(d) => d,
        Err(resp) => return resp,
    };
    let ticket = match csprng_hex(16) {
        Ok(t) => t,
        Err(e) => {
            return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e }))).into_response();
        }
    };
    if let Ok(mut guard) = state.ws_tickets.lock() {
        let now = Instant::now();
        guard.retain(|_, (_, exp)| *exp > now);
        if guard.len() >= 128 {
            return (
                StatusCode::TOO_MANY_REQUESTS,
                Json(json!({ "error": "Too many pending WS tickets" })),
            )
                .into_response();
        }
        guard.insert(ticket.clone(), (device, now + std::time::Duration::from_secs(15)));
    }
    (StatusCode::OK, Json(json!({ "ticket": ticket }))).into_response()
}

async fn handle_ws_upgrade(
    ws: WebSocketUpgrade,
    headers: HeaderMap,
    Query(q): Query<WsAuthQuery>,
    State(state): State<CompanionServerState>,
) -> Response {
    if let Err(resp) = verify_same_origin(&headers) {
        return resp;
    }
    if let Err(resp) = check_auth_rate_limited(&state) {
        return resp;
    }
    let ticket_device = q.ticket.as_deref().and_then(|t| {
        let mut guard = state.ws_tickets.lock().ok()?;
        let now = Instant::now();
        guard.retain(|_, (_, exp)| *exp > now);
        guard.remove(t).map(|(d, _)| d)
    });
    let device = if let Some(d) = ticket_device {
        d
    } else if let Some(token) = q.token.as_deref() {
        let Some(d) = state.app_state.agent_store.authenticate_device_token(token) else {
            record_auth_failure(&state);
            return StatusCode::UNAUTHORIZED.into_response();
        };
        d
    } else {
        record_auth_failure(&state);
        return StatusCode::UNAUTHORIZED.into_response();
    };
    ws.on_upgrade(move |socket| handle_ws_socket(socket, device, state))
}

async fn handle_ws_socket(
    mut socket: WebSocket,
    device: CompanionDeviceInfo,
    state: CompanionServerState,
) {
    let mut rx = state.ws_tx.subscribe();
    let device_id = device.id.clone();
    if let Ok(mut guard) = state.active_ws_devices.lock() {
        *guard.entry(device_id.clone()).or_insert(0) += 1;
    }
    let _ws_guard = WsActiveGuard {
        map: Arc::clone(&state.active_ws_devices),
        device_id: device_id.clone(),
        ui_bridge: state.ui_bridge.clone(),
    };
    state.emit_companion();

    if let Ok(initial) = build_companion_snapshot(&state, device.clone()) {
        if let Ok(msg) = serde_json::to_string(&json!({ "type": "snapshot", "payload": initial })) {
            let _ = socket.send(Message::Text(msg)).await;
        }
    }

    loop {
        tokio::select! {
            evt = rx.recv() => {
                match evt {
                    Ok(raw) => {
                        // Terminate live socket immediately if this device was revoked on desktop
                        if raw.contains(&format!("\"revokedDevice\":\"{device_id}\"")) {
                            let _ = socket.close().await;
                            break;
                        }
                        if let Some(fresh_dev) = state
                            .app_state
                            .agent_store
                            .list_devices()
                            .ok()
                            .and_then(|l| l.into_iter().find(|d| d.id == device_id && !d.revoked))
                        {
                            if let Ok(snap) = build_companion_snapshot(&state, fresh_dev) {
                                if let Ok(msg) = serde_json::to_string(&json!({ "type": "snapshot", "payload": snap })) {
                                    if socket.send(Message::Text(msg)).await.is_err() {
                                        break;
                                    }
                                }
                            }
                        } else {
                            let _ = socket.close().await;
                            break;
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(_) => break,
                }
            }
            incoming = socket.recv() => {
                match incoming {
                    Some(Ok(Message::Ping(p))) => {
                        let _ = socket.send(Message::Pong(p)).await;
                    }
                    Some(Ok(Message::Text(txt))) if txt == "ping" => {
                        let _ = socket.send(Message::Text(json!({ "type": "pong" }).to_string())).await;
                    }
                    Some(Ok(Message::Close(_))) | None => break,
                    _ => {}
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agents::model::{AgentEvent, AgentEventType};
    use crate::agents::{AgentStore, PendingApprovalHub};
    use crate::dock::controller::SharedDockState;
    use crate::settings::DockSettings;
    use crate::windows::WindowRegistry;
    use std::sync::atomic::AtomicBool;
    use std::sync::RwLock;

    fn test_server_state(allow_remote: bool) -> (CompanionServerState, String) {
        let store = Arc::new(AgentStore::open_in_memory().unwrap());
        let mut settings = DockSettings::default();
        settings.companion_allow_remote_approvals = allow_remote;
        let dir = std::env::temp_dir().join(format!(
            "veliq_srv_test_{}",
            csprng_hex(4).unwrap_or_else(|_| "0000".into())
        ));
        let _ = std::fs::create_dir_all(&dir);
        let ws = dir.to_string_lossy().to_string();
        store
            .record_event(AgentEvent {
                event_id: "ev-reg".into(),
                provider: "claude_code".into(),
                session_id: "sess-1".into(),
                project_id: None,
                workspace_path: Some(ws.clone()),
                event_type: AgentEventType::ApprovalRequested,
                task_title: Some("Run cargo test".into()),
                timestamp: "2026-11-17T00:00:00Z".into(),
                metadata: Default::default(),
            })
            .unwrap();

        let app_state = Arc::new(AppState {
            registry: Arc::new(RwLock::new(WindowRegistry::default())),
            dock_state: Mutex::new(SharedDockState::default()),
            settings: RwLock::new(settings),
            telemetry: RwLock::new(WidgetTelemetrySnapshot::default()),
            agent_store: store,
            approval_hub: Arc::new(PendingApprovalHub::default()),
            automations: Arc::new(crate::automations::AutomationsManager::new(dir.clone())),
            app_data_dir: dir,
            exclude_pid: 0,
            tracker: Mutex::new(None),
            sync_queued: AtomicBool::new(false),
            is_fullscreen_hidden: AtomicBool::new(false),
            any_fullscreen_active: AtomicBool::new(false),
            industrial_probe_busy: AtomicBool::new(false),
            composition_enabled: AtomicBool::new(false),
            appbar_registered: AtomicBool::new(false),
            vibe_hidden_hwnds: Mutex::new(Vec::new()),
            pitch_hidden_hwnds: Mutex::new(Vec::new()),
            pitch_allowed_hwnds: Mutex::new(Vec::new()),
            watched_game_hwnd: Mutex::new(None),
            last_watchdog_capture: Mutex::new(None),
            watchdog_frame_state: Mutex::new(None),
            previous_kit_before_game: Mutex::new(None),
            ping_probe_busy: AtomicBool::new(false),
        });
        let (ws_tx, _) = broadcast::channel(16);
        (
            CompanionServerState {
                ui_bridge: None,
                app_state,
                pairing: Arc::new(PairingCoordinator::default()),
                ws_tx,
                pair_rate: Arc::new(Mutex::new(VecDeque::new())),
                auth_fail_rate: Arc::new(Mutex::new(VecDeque::new())),
                active_ws_devices: Arc::new(Mutex::new(HashMap::new())),
                ws_tickets: Arc::new(Mutex::new(HashMap::new())),
                dev_dist_dir: None,
            },
            ws,
        )
    }

    async fn http_req(
        addr: std::net::SocketAddr,
        method: &str,
        path: &str,
        token: Option<&str>,
        origin: Option<&str>,
        json_body: Option<serde_json::Value>,
    ) -> u16 {
        let url = format!("http://{addr}{path}");
        let m = method.to_string();
        let tok = token.map(str::to_string);
        let orig = origin.map(str::to_string);
        tokio::task::spawn_blocking(move || {
            let mut req = ureq::request(&m, &url);
            if let Some(t) = tok {
                req = req.set("Authorization", &format!("Bearer {t}"));
            }
            if let Some(o) = orig {
                req = req.set("Origin", &o);
            }
            let res = match json_body {
                Some(b) => req.set("Content-Type", "application/json").send_json(b),
                None => {
                    if m == "POST" {
                        req.send_string("")
                    } else {
                        req.call()
                    }
                }
            };
            match res {
                Ok(r) => r.status(),
                Err(ureq::Error::Status(code, _)) => code,
                Err(e) => panic!("HTTP error: {e}"),
            }
        })
        .await
        .unwrap()
    }

    #[test]
    fn attachment_id_and_bearer_validators_block_traversal() {
        assert!(is_valid_attachment_id("a1b2c3d4e5f6.png"));
        assert!(is_valid_attachment_id("deadbeef-01.webp"));
        assert!(!is_valid_attachment_id("../dock_settings.json"));
        assert!(!is_valid_attachment_id("..\\secret.png"));
        assert!(!is_valid_attachment_id("evil.exe"));
        assert!(!is_valid_attachment_id("noext"));

        let mut hdrs = HeaderMap::new();
        hdrs.insert(header::AUTHORIZATION, "Bearer vq_secret123".parse().unwrap());
        assert_eq!(extract_bearer(&hdrs), Some("vq_secret123"));
        hdrs.insert(header::AUTHORIZATION, "Basic abc".parse().unwrap());
        assert_eq!(extract_bearer(&hdrs), None);
    }

    #[tokio::test]
    async fn router_enforces_auth_revocation_origin_roles_and_workspace_scope() {
        let (srv_state, ws) = test_server_state(false);
        let ro_tok = "vq_readonly_tok";
        let qa_tok = "vq_qawriter_tok";
        let ro_dev = srv_state
            .app_state
            .agent_store
            .add_device("dev-ro", "Phone RO", "phone", DeviceRole::ReadOnly, ro_tok)
            .unwrap();
        let _qa_dev = srv_state
            .app_state
            .agent_store
            .add_device("dev-qa", "Phone QA", "phone", DeviceRole::QaWriter, qa_tok)
            .unwrap();

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let router = build_router(srv_state.clone());
        tokio::spawn(async move {
            let _ = axum::serve(listener, router).await;
        });

        // 1. Unauthorized & query-token leakage rejected
        assert_eq!(http_req(addr, "GET", "/api/snapshot", None, None, None).await, 401);
        assert_eq!(http_req(addr, "GET", "/api/snapshot", Some("vq_bogus"), None, None).await, 401);
        assert_eq!(
            http_req(addr, "GET", &format!("/api/qa/attachments/a1b2.png?token={qa_tok}"), None, None, None).await,
            401
        );

        // 2. Cross-origin CSRF blocked with 403
        assert_eq!(
            http_req(
                addr,
                "POST",
                "/api/tasks",
                Some(qa_tok),
                Some("https://evil.example"),
                Some(json!({ "workspacePath": ws, "title": "x" })),
            )
            .await,
            403
        );

        // 3. Read-only device blocked on mutations
        assert_eq!(
            http_req(
                addr,
                "POST",
                "/api/tasks",
                Some(ro_tok),
                None,
                Some(json!({ "workspacePath": ws, "title": "x" })),
            )
            .await,
            403
        );
        assert_eq!(
            http_req(
                addr,
                "POST",
                "/api/macros/git_status/run",
                Some(ro_tok),
                None,
                Some(json!({ "confirmed": true })),
            )
            .await,
            403
        );

        // 4. QA writer cannot register unknown filesystem workspace via /api/tasks
        assert_eq!(
            http_req(
                addr,
                "POST",
                "/api/tasks",
                Some(qa_tok),
                None,
                Some(json!({ "workspacePath": "C:\\Windows\\System32", "title": "inject" })),
            )
            .await,
            400
        );
        // Allowed for registered workspace
        assert_eq!(
            http_req(
                addr,
                "POST",
                "/api/tasks",
                Some(qa_tok),
                None,
                Some(json!({ "workspacePath": ws, "title": "valid qa task" })),
            )
            .await,
            200
        );

        // 5. Revoked device fails safely with 401
        srv_state.app_state.agent_store.revoke_device(&ro_dev.id).unwrap();
        assert_eq!(http_req(addr, "GET", "/api/snapshot", Some(ro_tok), None, None).await, 401);
    }

    #[tokio::test]
    async fn router_enforces_approval_opt_in_online_device_and_single_use() {
        let (srv_state, ws) = test_server_state(false);
        let apr_tok = "vq_approver_tok";
        let qa_tok = "vq_qa_only_tok";
        let apr_dev = srv_state
            .app_state
            .agent_store
            .add_device("dev-apr", "Desk Tablet", "tablet", DeviceRole::Approver, apr_tok)
            .unwrap();
        let _qa_dev = srv_state
            .app_state
            .agent_store
            .add_device("dev-qa2", "Phone QA", "phone", DeviceRole::QaWriter, qa_tok)
            .unwrap();

        let item = srv_state
            .app_state
            .agent_store
            .open_pending_approval("sess-1", "claude_code", Some(&ws), "Bash", "cargo test", true, 30)
            .unwrap();
        let _rx = srv_state.app_state.approval_hub.register(&item.id);

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let router = build_router(srv_state.clone());
        tokio::spawn(async move {
            let _ = axum::serve(listener, router).await;
        });

        let url = format!("/api/approvals/{}/decide", item.id);
        let body = json!({ "allow": true, "expectedSessionId": "sess-1", "expectedProvider": "claude_code" });

        // 1. Default OFF setting rejects even approver devices (403)
        assert_eq!(http_req(addr, "POST", &url, Some(apr_tok), None, Some(body.clone())).await, 403);

        // 2. Enable remote approvals in settings; qa_writer still gets 403
        srv_state.app_state.settings.write().unwrap().companion_allow_remote_approvals = true;
        assert_eq!(http_req(addr, "POST", &url, Some(qa_tok), None, Some(body.clone())).await, 403);

        // 3. Disconnected approver (no active WS) gets 409 Conflict
        assert_eq!(http_req(addr, "POST", &url, Some(apr_tok), None, Some(body.clone())).await, 409);

        // 4. Mark approver active on WS; mismatched session gets 409
        srv_state.active_ws_devices.lock().unwrap().insert(apr_dev.id.clone(), 1);
        assert_eq!(
            http_req(
                addr,
                "POST",
                &url,
                Some(apr_tok),
                None,
                Some(json!({ "allow": true, "expectedSessionId": "wrong-sess", "expectedProvider": "claude_code" })),
            )
            .await,
            409
        );

        // 5. Valid approval succeeds once (200), immediate replay gets 409 Conflict
        assert_eq!(http_req(addr, "POST", &url, Some(apr_tok), None, Some(body.clone())).await, 200);
        assert_eq!(http_req(addr, "POST", &url, Some(apr_tok), None, Some(body)).await, 409);
    }

    #[tokio::test]
    async fn router_enforces_window_snapshot_auth_opt_in_rate_limit_and_audit() {
        let (srv_state, _ws) = test_server_state(false);
        let store = &srv_state.app_state.agent_store;
        let tok = "vq_watchdog_tok_123456";
        let dev = store
            .add_device("dev-watch", "Phone", "phone", DeviceRole::ReadOnly, tok)
            .unwrap();

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let router = build_router(srv_state.clone());
        tokio::spawn(async move {
            let _ = axum::serve(listener, router).await;
        });

        // 1. Unauthenticated -> 401
        assert_eq!(
            http_req(addr, "GET", "/api/companion/window-snapshot", None, None, None).await,
            401
        );

        // 2. Authenticated without desktop opt-in -> 409 Conflict
        assert_eq!(
            http_req(addr, "GET", "/api/companion/window-snapshot", Some(tok), None, None).await,
            409
        );

        // 3. Opt in to a watched window -> 200 OK, immediate retry -> 429 Too Many Requests
        *srv_state.app_state.watched_game_hwnd.lock().unwrap() =
            Some((12345, "Test Game".to_string()));
        assert_eq!(
            http_req(addr, "GET", "/api/companion/window-snapshot", Some(tok), None, None).await,
            200
        );
        assert_eq!(
            http_req(addr, "GET", "/api/companion/window-snapshot", Some(tok), None, None).await,
            429
        );

        // 4. Audit trail recorded the snapshot request
        let audits = store.list_audit_logs(10).unwrap();
        assert!(audits
            .iter()
            .any(|a| a.action == "window:snapshot" && a.device_id.as_deref() == Some(dev.id.as_str())));

        // 5. Companion audio mixer requires auth, and mutations block ReadOnly (403)
        assert_eq!(
            http_req(addr, "GET", "/api/companion/audio", None, None, None).await,
            401
        );
        assert_eq!(
            http_req(addr, "GET", "/api/companion/audio", Some(tok), None, None).await,
            200
        );
        assert_eq!(
            http_req(
                addr,
                "POST",
                "/api/companion/audio/mic",
                Some(tok),
                None,
                Some(json!({ "muted": true })),
            )
            .await,
            403
        );

        // 6. Pitch Remote enforces allowlist & role
        let macro_tok = "vq_pitch_macro_tok";
        let _mdev = store
            .add_device("dev-pitch", "Tablet", "tablet", DeviceRole::MacroRunner, macro_tok)
            .unwrap();
        assert_eq!(
            http_req(addr, "GET", "/api/companion/pitch", Some(macro_tok), None, None).await,
            200
        );
        // Pitch Shield inactive -> focus blocked (403)
        assert_eq!(
            http_req(
                addr,
                "POST",
                "/api/companion/pitch/focus",
                Some(macro_tok),
                None,
                Some(json!({ "hwnd": 9999 })),
            )
            .await,
            403
        );
        // Active Pitch Shield with allowlisted HWND -> non-allowlisted blocked (403), allowlisted allowed (200)
        srv_state.app_state.settings.write().unwrap().client_pitch_mode = true;
        *srv_state.app_state.pitch_allowed_hwnds.lock().unwrap() = vec![4242];
        assert_eq!(
            http_req(
                addr,
                "POST",
                "/api/companion/pitch/focus",
                Some(macro_tok),
                None,
                Some(json!({ "hwnd": 9999 })),
            )
            .await,
            403
        );
        assert_eq!(
            http_req(
                addr,
                "POST",
                "/api/companion/pitch/focus",
                Some(macro_tok),
                None,
                Some(json!({ "hwnd": 4242 })),
            )
            .await,
            200
        );
    }
}
