pub mod cert;
pub mod macros;
pub mod network;
pub mod pairing;
pub mod server;

use crate::agents::model::AgentCenterSnapshot;
use crate::agents::store::AgentStore;
use crate::companion::cert::load_or_create_tls_identity;
use crate::companion::network::{inspect_firewall_rule, FirewallStatus};
use crate::companion::pairing::{PairingCoordinator, PairingSessionInfo, PendingPairRequest};
use crate::companion::server::{build_router, CompanionServerState, CompanionUiBridge};
use crate::commands::AppState;
use crate::events::{emit_agents_updated, emit_vibe_toggled, emit_widgets_updated};
use crate::settings::DockSettings;
use crate::widgets::ports::detect_lan_ipv4;
use crate::widgets::WidgetTelemetrySnapshot;
use axum_server::Handle;
use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};
use tokio::sync::broadcast;
use tracing::{info, warn};

pub const EVENT_COMPANION_UPDATED: &str = "dock://companion-updated";

pub fn emit_companion_changed(app: &AppHandle) {
    let _ = app.emit(EVENT_COMPANION_UPDATED, ());
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionHostStatus {
    pub enabled: bool,
    pub running: bool,
    pub bind_url: Option<String>,
    pub lan_ip: Option<String>,
    pub port: u16,
    pub cert_fingerprint: Option<String>,
    pub mdns_active: bool,
    pub firewall: FirewallStatus,
    pub last_error: Option<String>,
    pub active_device_count: usize,
}

pub struct CompanionManager {
    pub pairing: Arc<PairingCoordinator>,
    pub ws_tx: broadcast::Sender<String>,
    pub active_ws_devices: Arc<Mutex<HashMap<String, usize>>>,
    status: Arc<Mutex<CompanionHostStatus>>,
    shutdown_handle: Arc<Mutex<Option<Handle>>>,
    mdns_daemon: Arc<Mutex<Option<mdns_sd::ServiceDaemon>>>,
    desired_running: Arc<AtomicBool>,
}

impl CompanionManager {
    pub fn new() -> Self {
        let (ws_tx, _) = broadcast::channel(64);
        Self {
            pairing: Arc::new(PairingCoordinator::default()),
            ws_tx,
            active_ws_devices: Arc::new(Mutex::new(HashMap::new())),
            status: Arc::new(Mutex::new(CompanionHostStatus::default())),
            shutdown_handle: Arc::new(Mutex::new(None)),
            mdns_daemon: Arc::new(Mutex::new(None)),
            desired_running: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn has_connected_approver(&self, store: &AgentStore) -> bool {
        let active_ids: Vec<String> = self
            .active_ws_devices
            .lock()
            .map(|g| {
                g.iter()
                    .filter(|(_, &cnt)| cnt > 0)
                    .map(|(id, _)| id.clone())
                    .collect()
            })
            .unwrap_or_default();
        if active_ids.is_empty() {
            return false;
        }
        store
            .list_devices()
            .unwrap_or_default()
            .into_iter()
            .any(|d| !d.revoked && d.role.can_decide_approvals() && active_ids.iter().any(|id| id == &d.id))
    }

    pub fn status(&self) -> CompanionHostStatus {
        let mut st = self.status.lock().map(|g| g.clone()).unwrap_or_default();
        st.active_device_count = self
            .active_ws_devices
            .lock()
            .map(|g| g.values().filter(|&&cnt| cnt > 0).count())
            .unwrap_or(0);
        st
    }

    pub fn broadcast_agents_changed(&self) {
        let _ = self.ws_tx.send("{\"type\":\"agents_updated\"}".to_string());
    }

    pub fn broadcast_device_revoked(&self, device_id: &str) {
        let msg = serde_json::json!({ "revokedDevice": device_id }).to_string();
        let _ = self.ws_tx.send(msg);
    }

    pub fn create_pairing_session(&self) -> Result<PairingSessionInfo, String> {
        let st = self.status();
        if !st.running {
            return Err("Enable Companion Host first to generate a pairing QR code.".into());
        }
        let base_url = st
            .bind_url
            .ok_or_else(|| "Companion host URL unavailable".to_string())?;
        let fp = st.cert_fingerprint.unwrap_or_default();
        self.pairing.create_pairing_session(&base_url, &fp)
    }

    pub fn pending_requests(&self) -> Vec<PendingPairRequest> {
        self.pairing.list_pending_requests()
    }

    pub fn sync_with_settings(
        &self,
        app: &AppHandle,
        app_state: &Arc<AppState>,
        settings: &DockSettings,
    ) {
        let should_run = settings.companion_enabled;
        let current = self.status();
        if !should_run {
            if self.desired_running.swap(false, Ordering::SeqCst) || current.running {
                self.stop();
                emit_companion_changed(app);
            }
            return;
        }

        let target_ip = if settings.companion_lan_access {
            detect_lan_ipv4().unwrap_or_else(|| "127.0.0.1".into())
        } else {
            "127.0.0.1".into()
        };
        let target_url = format!("https://{target_ip}:{}", settings.companion_port);

        if current.running
            && current.port == settings.companion_port
            && current.bind_url.as_deref() == Some(target_url.as_str())
        {
            return;
        }

        self.stop();
        self.start(app.clone(), Arc::clone(app_state), settings.clone(), target_ip);
    }

    /// Detects LAN IP transitions after Windows sleep/wake or Wi-Fi changes and cleanly rebinds TLS + mDNS.
    pub fn refresh_if_network_changed(&self, app: &AppHandle, app_state: &Arc<AppState>) {
        if !self.desired_running.load(Ordering::Relaxed) {
            return;
        }
        let settings = match app_state.settings.read() {
            Ok(g) => g.clone(),
            Err(_) => return,
        };
        if settings.companion_enabled {
            self.sync_with_settings(app, app_state, &settings);
        }
    }

    pub fn stop(&self) {
        self.desired_running.store(false, Ordering::SeqCst);
        if let Ok(mut guard) = self.shutdown_handle.lock() {
            if let Some(h) = guard.take() {
                h.shutdown();
            }
        }
        if let Ok(mut guard) = self.mdns_daemon.lock() {
            if let Some(daemon) = guard.take() {
                let _ = daemon.shutdown();
            }
        }
        if let Ok(mut st) = self.status.lock() {
            st.running = false;
            st.mdns_active = false;
        }
    }

    fn start(
        &self,
        app: AppHandle,
        app_state: Arc<AppState>,
        settings: DockSettings,
        lan_ip: String,
    ) {
        self.desired_running.store(true, Ordering::SeqCst);
        let port = settings.companion_port;
        let bind_addr: SocketAddr = if settings.companion_lan_access {
            SocketAddr::from(([0, 0, 0, 0], port))
        } else {
            SocketAddr::from(([127, 0, 0, 1], port))
        };
        let status_arc = Arc::clone(&self.status);
        let handle_arc = Arc::clone(&self.shutdown_handle);
        let mdns_arc = Arc::clone(&self.mdns_daemon);
        let pairing = Arc::clone(&self.pairing);
        let ws_tx = self.ws_tx.clone();
        let active_ws_devices = Arc::clone(&self.active_ws_devices);

        let dev_dist = find_dev_dist_dir();

        tauri::async_runtime::spawn(async move {
            let identity = match load_or_create_tls_identity(&app_state.app_data_dir, Some(&lan_ip)).await {
                Ok(id) => id,
                Err(err) => {
                    warn!(error = %err, "Failed to initialize Companion TLS identity");
                    if let Ok(mut st) = status_arc.lock() {
                        st.enabled = true;
                        st.running = false;
                        st.port = port;
                        st.last_error = Some(err);
                    }
                    emit_companion_changed(&app);
                    return;
                }
            };

            let handle = Handle::new();
            if let Ok(mut g) = handle_arc.lock() {
                *g = Some(handle.clone());
            }

            let mut mdns_active = false;
            if settings.companion_mdns_enabled && settings.companion_lan_access {
                if let Ok(daemon) = mdns_sd::ServiceDaemon::new() {
                    let host_label = "veliq.local.";
                    let svc = mdns_sd::ServiceInfo::new(
                        "_veliq._tcp.local.",
                        "veliq Companion",
                        host_label,
                        lan_ip.as_str(),
                        port,
                        &[("ver", env!("CARGO_PKG_VERSION"))][..],
                    );
                    if let Ok(svc_info) = svc {
                        if daemon.register(svc_info).is_ok() {
                            mdns_active = true;
                            if let Ok(mut g) = mdns_arc.lock() {
                                *g = Some(daemon);
                            }
                        }
                    }
                }
            }

            let bind_url = format!("https://{lan_ip}:{port}");
            let firewall = inspect_firewall_rule(port);
            if let Ok(mut st) = status_arc.lock() {
                *st = CompanionHostStatus {
                    enabled: true,
                    running: true,
                    bind_url: Some(bind_url.clone()),
                    lan_ip: Some(lan_ip.clone()),
                    port,
                    cert_fingerprint: Some(identity.fingerprint_sha256.clone()),
                    mdns_active,
                    firewall,
                    last_error: None,
                    active_device_count: 0,
                };
            }
            info!(url = %bind_url, mdns_active, "Started encrypted Companion HTTPS/WSS host");
            emit_companion_changed(&app);

            let router = build_router(CompanionServerState {
                ui_bridge: Some(Arc::new(TauriCompanionUiBridge(app.clone()))),
                app_state,
                pairing,
                ws_tx,
                pair_rate: Arc::new(Mutex::new(VecDeque::new())),
                auth_fail_rate: Arc::new(Mutex::new(VecDeque::new())),
                active_ws_devices,
                ws_tickets: Arc::new(Mutex::new(HashMap::new())),
                dev_dist_dir: dev_dist,
            });

            if let Err(err) = axum_server::bind_rustls(bind_addr, identity.rustls_config)
                .handle(handle)
                .serve(router.into_make_service())
                .await
            {
                warn!(error = %err, "Companion HTTPS server exited with error");
                if let Ok(mut st) = status_arc.lock() {
                    st.running = false;
                    st.last_error = Some(err.to_string());
                }
                emit_companion_changed(&app);
            }
        });
    }
}

struct TauriCompanionUiBridge(AppHandle);

impl CompanionUiBridge for TauriCompanionUiBridge {
    fn emit_agents(&self, snap: &AgentCenterSnapshot) {
        emit_agents_updated(&self.0, snap);
    }

    fn emit_companion(&self) {
        emit_companion_changed(&self.0);
    }

    fn emit_widgets(&self, snap: &WidgetTelemetrySnapshot) {
        emit_widgets_updated(&self.0, snap);
    }

    fn emit_vibe_toggled(&self) {
        emit_vibe_toggled(&self.0);
    }

    fn load_embedded_asset(&self, clean_rel_path: &str) -> Option<Vec<u8>> {
        self.0
            .asset_resolver()
            .get(clean_rel_path.to_string())
            .map(|a| a.bytes.to_vec())
    }
}

#[cfg(debug_assertions)]
fn find_dev_dist_dir() -> Option<PathBuf> {
    let manifest_dist = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../dist");
    if manifest_dist.is_dir() {
        return Some(manifest_dist);
    }
    None
}

#[cfg(not(debug_assertions))]
fn find_dev_dist_dir() -> Option<PathBuf> {
    None
}
