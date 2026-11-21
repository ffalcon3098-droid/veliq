use crate::agents::model::{now_epoch_secs, CompanionDeviceInfo, DeviceRole};
use crate::agents::AgentStore;
use qrcode::render::svg;
use qrcode::QrCode;
use ring::rand::{SecureRandom, SystemRandom};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;

pub fn csprng_hex(num_bytes: usize) -> Result<String, String> {
    let rng = SystemRandom::new();
    let mut bytes = vec![0u8; num_bytes];
    rng.fill(&mut bytes)
        .map_err(|_| "OS CSPRNG failure; refusing to generate predictable secret".to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairingSessionInfo {
    pub pair_code: String,
    pub join_url: String,
    pub qr_svg: String,
    pub cert_fingerprint: String,
    pub expires_in_secs: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingPairRequest {
    pub req_id: String,
    pub device_name: String,
    pub device_type: String,
    pub requested_role: DeviceRole,
    pub expires_epoch: i64,
}

#[derive(Debug, Clone)]
enum PairOutcome {
    Pending,
    Approved { device_id: String, token: String, role: DeviceRole },
    Rejected,
}

#[derive(Debug, Clone)]
struct PairCodeSlot {
    expires_epoch: i64,
    used: bool,
}

#[derive(Debug, Clone)]
struct PairRequestRecord {
    meta: PendingPairRequest,
    outcome: PairOutcome,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PairPollResponse {
    pub status: String, // "pending" | "approved" | "rejected" | "expired"
    #[serde(skip_serializing_if = "Option::is_none")]
    pub device_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub token: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub role: Option<DeviceRole>,
}

/// Manages single-use QR pairing codes and desktop mutual confirmation.
/// Scanning a QR code alone NEVER grants API access until approved on the Windows host.
#[derive(Default)]
pub struct PairingCoordinator {
    codes: Mutex<HashMap<String, PairCodeSlot>>,
    requests: Mutex<HashMap<String, PairRequestRecord>>,
}

impl PairingCoordinator {
    pub fn create_pairing_session(
        &self,
        base_url: &str,
        cert_fingerprint: &str,
    ) -> Result<PairingSessionInfo, String> {
        let now = now_epoch_secs();
        let pair_code = csprng_hex(12)?;
        let ttl = 90i64;

        if let Ok(mut guard) = self.codes.lock() {
            guard.retain(|_, v| !v.used && v.expires_epoch >= now);
            guard.insert(
                pair_code.clone(),
                PairCodeSlot {
                    expires_epoch: now + ttl,
                    used: false,
                },
            );
        }

        let join_url = format!("{base_url}/companion.html?pair={pair_code}");
        let code = QrCode::new(join_url.as_bytes()).map_err(|e| format!("QR error: {e}"))?;
        let qr_svg = code
            .render::<svg::Color>()
            .min_dimensions(180, 180)
            .dark_color(svg::Color("#0f172a"))
            .light_color(svg::Color("#ffffff"))
            .build();

        Ok(PairingSessionInfo {
            pair_code,
            join_url,
            qr_svg,
            cert_fingerprint: cert_fingerprint.to_string(),
            expires_in_secs: ttl,
        })
    }

    pub fn submit_pair_request(
        &self,
        pair_code: &str,
        device_name: &str,
        device_type: &str,
        requested_role: DeviceRole,
    ) -> Result<PendingPairRequest, String> {
        let now = now_epoch_secs();
        {
            let mut codes = self.codes.lock().map_err(|_| "Pairing lock poisoned".to_string())?;
            let slot = codes
                .get_mut(pair_code.trim())
                .ok_or_else(|| "Invalid pairing code".to_string())?;
            if slot.used || slot.expires_epoch < now {
                return Err("Pairing code expired or already used".into());
            }
            // Mark single-use immediately to prevent QR replay
            slot.used = true;
        }

        let clean_name = device_name.trim();
        let safe_name = if clean_name.is_empty() {
            "Mobile Companion".to_string()
        } else {
            clean_name.chars().take(48).collect()
        };
        let safe_type = match device_type.trim().to_ascii_lowercase().as_str() {
            "tablet" | "phone" | "web" => device_type.trim().to_ascii_lowercase(),
            _ => "phone".to_string(),
        };

        let meta = PendingPairRequest {
            req_id: format!("pair-{}", csprng_hex(10)?),
            device_name: safe_name,
            device_type: safe_type,
            requested_role,
            expires_epoch: now + 120,
        };

        let mut reqs = self
            .requests
            .lock()
            .map_err(|_| "Pairing requests lock poisoned".to_string())?;
        reqs.retain(|_, r| r.meta.expires_epoch >= now);
        if reqs.len() >= 16 {
            return Err("Too many pending pairing requests; approve or clear existing requests first".into());
        }
        reqs.insert(
            meta.req_id.clone(),
            PairRequestRecord {
                meta: meta.clone(),
                outcome: PairOutcome::Pending,
            },
        );
        Ok(meta)
    }

    pub fn list_pending_requests(&self) -> Vec<PendingPairRequest> {
        let now = now_epoch_secs();
        let Ok(mut guard) = self.requests.lock() else {
            return Vec::new();
        };
        guard.retain(|_, r| r.meta.expires_epoch >= now);
        guard
            .values()
            .filter(|r| matches!(r.outcome, PairOutcome::Pending))
            .map(|r| r.meta.clone())
            .collect()
    }

    pub fn approve_pair_request(
        &self,
        req_id: &str,
        granted_role: DeviceRole,
        store: &AgentStore,
    ) -> Result<CompanionDeviceInfo, String> {
        let now = now_epoch_secs();
        let meta = {
            let guard = self
                .requests
                .lock()
                .map_err(|_| "Pairing lock poisoned".to_string())?;
            let rec = guard
                .get(req_id)
                .ok_or_else(|| "Pairing request not found or expired".to_string())?;
            if rec.meta.expires_epoch < now {
                return Err("Pairing request expired".into());
            }
            rec.meta.clone()
        };

        let device_id = format!("dev-{}", csprng_hex(8)?);
        let raw_token = format!("vq_{}", csprng_hex(24)?);
        let dev = store.add_device(
            &device_id,
            &meta.device_name,
            &meta.device_type,
            granted_role,
            &raw_token,
        )?;
        store.record_audit(
            "desktop",
            Some(&device_id),
            &format!("pair:approve:{}", granted_role.as_str()),
            None,
            &meta.device_name,
        );

        let mut guard = self
            .requests
            .lock()
            .map_err(|_| "Pairing lock poisoned".to_string())?;
        if let Some(rec) = guard.get_mut(req_id) {
            rec.outcome = PairOutcome::Approved {
                device_id: dev.id.clone(),
                token: raw_token,
                role: granted_role,
            };
        }
        Ok(dev)
    }

    pub fn reject_pair_request(&self, req_id: &str, store: &AgentStore) {
        if let Ok(mut guard) = self.requests.lock() {
            if let Some(rec) = guard.get_mut(req_id) {
                let name = rec.meta.device_name.clone();
                rec.outcome = PairOutcome::Rejected;
                store.record_audit("desktop", None, "pair:reject", None, &name);
            }
        }
    }

    /// Consumes the approved plaintext token once so it is never kept retrievable in RAM afterwards.
    pub fn poll_pair_status(&self, req_id: &str) -> PairPollResponse {
        let now = now_epoch_secs();
        let Ok(mut guard) = self.requests.lock() else {
            return PairPollResponse {
                status: "expired".into(),
                device_id: None,
                token: None,
                role: None,
            };
        };
        let Some(rec) = guard.get_mut(req_id) else {
            return PairPollResponse {
                status: "expired".into(),
                device_id: None,
                token: None,
                role: None,
            };
        };
        if rec.meta.expires_epoch < now {
            return PairPollResponse {
                status: "expired".into(),
                device_id: None,
                token: None,
                role: None,
            };
        }
        match rec.outcome.clone() {
            PairOutcome::Pending => PairPollResponse {
                status: "pending".into(),
                device_id: None,
                token: None,
                role: None,
            },
            PairOutcome::Rejected => PairPollResponse {
                status: "rejected".into(),
                device_id: None,
                token: None,
                role: None,
            },
            PairOutcome::Approved {
                device_id,
                token,
                role,
            } => {
                // Remove request record once token has been handed over to the paired device.
                guard.remove(req_id);
                PairPollResponse {
                    status: "approved".into(),
                    device_id: Some(device_id),
                    token: Some(token),
                    role: Some(role),
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn qr_pairing_requires_explicit_desktop_approval_and_prevents_replay() {
        let store = AgentStore::open_in_memory().unwrap();
        let coord = PairingCoordinator::default();

        let session = coord
            .create_pairing_session("https://192.168.1.25:47832", "AA:BB")
            .unwrap();
        assert!(session.qr_svg.contains("<svg"));

        // Device scans QR & submits request
        let pending = coord
            .submit_pair_request(&session.pair_code, "Pixel 9", "phone", DeviceRole::Approver)
            .unwrap();
        assert_eq!(coord.list_pending_requests().len(), 1);

        // QR replay must fail immediately
        assert!(coord
            .submit_pair_request(&session.pair_code, "Evil", "phone", DeviceRole::Approver)
            .is_err());

        // Before desktop approval, token is NOT issued
        assert_eq!(coord.poll_pair_status(&pending.req_id).status, "pending");

        // Desktop downgrades requested Approver role to MacroRunner and approves
        let dev = coord
            .approve_pair_request(&pending.req_id, DeviceRole::MacroRunner, &store)
            .unwrap();
        assert_eq!(dev.role, DeviceRole::MacroRunner);

        // Device collects token once; second poll is gone
        let first_poll = coord.poll_pair_status(&pending.req_id);
        assert_eq!(first_poll.status, "approved");
        assert!(first_poll.token.as_deref().unwrap().starts_with("vq_"));
        assert_eq!(coord.poll_pair_status(&pending.req_id).status, "expired");
    }
}
