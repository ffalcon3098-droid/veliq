pub mod adapters;
pub mod discovery;
pub mod hooks;
pub mod model;
pub mod pipe;
pub mod store;

pub use model::{AgentCenterSnapshot, ProviderHookStatus};
pub use store::AgentStore;

use std::collections::HashMap;
use std::sync::{mpsc, Mutex};

/// Coordinates live remote/desktop approval decisions for hooks that support synchronous blocking
/// (such as Claude Code `PermissionRequest` via `dockctl`).
#[derive(Default)]
pub struct PendingApprovalHub {
    waiters: Mutex<HashMap<String, mpsc::SyncSender<bool>>>,
}

impl PendingApprovalHub {
    pub fn register(&self, approval_id: &str) -> mpsc::Receiver<bool> {
        let (tx, rx) = mpsc::sync_channel(1);
        if let Ok(mut guard) = self.waiters.lock() {
            guard.insert(approval_id.to_string(), tx);
        }
        rx
    }

    pub fn decide(&self, approval_id: &str, allow: bool) -> bool {
        let tx = self
            .waiters
            .lock()
            .ok()
            .and_then(|mut guard| guard.remove(approval_id));
        if let Some(sender) = tx {
            sender.send(allow).is_ok()
        } else {
            false
        }
    }

    pub fn cancel(&self, approval_id: &str) {
        if let Ok(mut guard) = self.waiters.lock() {
            guard.remove(approval_id);
        }
    }
}
