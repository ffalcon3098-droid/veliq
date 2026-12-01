use crate::agents::adapters::{
    capabilities_for_provider, project_id_from_workspace, project_name_from_workspace,
    status_transition,
};
use crate::agents::model::{
    iso_utc_to_epoch_secs, now_epoch_secs, now_iso_utc, AgentAnalyticsSummary, AgentCenterSnapshot,
    AgentEvent, AgentProject, AgentSession, AgentStatus, AgentTask, AuditLogEntry,
    CompanionDeviceInfo, DeviceRole, MacroTileConfig, PendingApprovalItem, QaIssueItem,
    SafeMacroKind, StatusConfidence,
};
use rusqlite::{params, Connection, OptionalExtension};
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ApprovalClaimError {
    NotFound,
    AlreadyDecided,
    Expired,
    RemoteNotAllowed,
    SessionMismatch,
    SessionNotAwaiting,
    Db(String),
}

impl std::fmt::Display for ApprovalClaimError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NotFound => write!(f, "Approval request not found"),
            Self::AlreadyDecided => write!(f, "Approval request already decided (replay rejected)"),
            Self::Expired => write!(f, "Approval request has expired"),
            Self::RemoteNotAllowed => write!(f, "Remote approval is not permitted for this provider/session"),
            Self::SessionMismatch => write!(f, "Approval request does not match specified session or provider"),
            Self::SessionNotAwaiting => write!(f, "Target agent session is no longer awaiting approval"),
            Self::Db(s) => write!(f, "Database error: {s}"),
        }
    }
}

pub fn hash_device_token(token: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(token.as_bytes());
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(64);
    for b in digest {
        hex.push_str(&format!("{b:02x}"));
    }
    hex
}

static STORE_ID_SEQ: AtomicU64 = AtomicU64::new(1);

fn next_uid(prefix: &str, epoch: i64) -> String {
    let seq = STORE_ID_SEQ.fetch_add(1, Ordering::Relaxed);
    format!("{prefix}-{epoch}-{seq}")
}

fn local_day_start_epoch(now_epoch: i64) -> i64 {
    #[cfg(windows)]
    {
        // SAFETY: `GetLocalTime` writes the current local wall-clock time into `SYSTEMTIME`.
        let st = unsafe { windows::Win32::System::SystemInformation::GetLocalTime() };
        let secs_since_midnight =
            (st.wHour as i64) * 3_600 + (st.wMinute as i64) * 60 + (st.wSecond as i64);
        return (now_epoch - secs_since_midnight).max(0);
    }
    #[cfg(not(windows))]
    {
        now_epoch - now_epoch.rem_euclid(86_400)
    }
}

pub struct AgentStore {
    conn: Mutex<Connection>,
}

fn upsert_project(
    conn: &Connection,
    explicit_id: Option<&str>,
    workspace_path: &str,
    now_ts: &str,
) -> Result<String, String> {
    let ws = workspace_path.trim();
    // Always key projects canonically by normalized workspace_path unless already present under explicit_id.
    let canonical_id = project_id_from_workspace(ws);
    let existing_by_ws: Option<String> = conn
        .query_row(
            "SELECT id FROM projects WHERE workspace_path = ?1",
            params![ws],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let pid = existing_by_ws
        .or_else(|| explicit_id.map(str::trim).filter(|s| !s.is_empty()).map(str::to_string))
        .unwrap_or(canonical_id);
    let pname = project_name_from_workspace(ws);
    conn.execute(
        "INSERT INTO projects (id, name, workspace_path, last_active_at)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           workspace_path = excluded.workspace_path,
           last_active_at = excluded.last_active_at",
        params![pid, pname, ws, now_ts],
    )
    .map_err(|e| e.to_string())?;
    Ok(pid)
}

impl AgentStore {
    pub fn open(app_data_dir: &PathBuf) -> Result<Self, String> {
        std::fs::create_dir_all(app_data_dir)
            .map_err(|e| format!("Failed to create agent db directory: {e}"))?;
        let db_path = app_data_dir.join("veliq.db");
        let conn = Connection::open(&db_path)
            .map_err(|e| format!("Failed to open SQLite {}: {e}", db_path.display()))?;
        Self::init_connection(conn)
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self, String> {
        let conn = Connection::open_in_memory().map_err(|e| format!("SQLite memory err: {e}"))?;
        Self::init_connection(conn)
    }

    fn init_connection(conn: Connection) -> Result<Self, String> {
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;

            CREATE TABLE IF NOT EXISTS projects (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                workspace_path TEXT UNIQUE NOT NULL,
                last_active_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS agent_sessions (
                id TEXT PRIMARY KEY,
                provider TEXT NOT NULL,
                project_id TEXT,
                workspace_path TEXT,
                status TEXT NOT NULL,
                status_confidence TEXT NOT NULL,
                current_task TEXT,
                started_at TEXT NOT NULL,
                last_event_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS agent_events (
                id TEXT PRIMARY KEY,
                provider TEXT NOT NULL,
                session_id TEXT NOT NULL,
                event_type TEXT NOT NULL,
                task_title TEXT,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS agent_work_spans (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                provider TEXT NOT NULL,
                project_id TEXT,
                started_epoch INTEGER NOT NULL,
                ended_epoch INTEGER
            );

            CREATE TABLE IF NOT EXISTS tasks (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL,
                title TEXT NOT NULL,
                done INTEGER NOT NULL DEFAULT 0,
                source_provider TEXT,
                created_at TEXT NOT NULL,
                completed_at TEXT
            );

            CREATE TABLE IF NOT EXISTS focus_sessions (
                id TEXT PRIMARY KEY,
                project_id TEXT,
                preset_minutes INTEGER NOT NULL,
                started_epoch INTEGER NOT NULL,
                ended_epoch INTEGER,
                completed INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS companion_devices (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                device_type TEXT NOT NULL,
                role TEXT NOT NULL,
                token_hash TEXT UNIQUE NOT NULL,
                created_at TEXT NOT NULL,
                last_seen_at TEXT NOT NULL,
                revoked INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS pending_approvals (
                id TEXT PRIMARY KEY,
                session_id TEXT NOT NULL,
                provider TEXT NOT NULL,
                project_id TEXT,
                workspace_path TEXT,
                tool_name TEXT NOT NULL,
                summary TEXT NOT NULL,
                can_remote_decide INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                expires_epoch INTEGER NOT NULL,
                decision TEXT
            );

            CREATE TABLE IF NOT EXISTS qa_issues (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL,
                session_id TEXT,
                title TEXT NOT NULL,
                severity TEXT NOT NULL,
                notes TEXT NOT NULL,
                attachment_id TEXT,
                annotations_json TEXT,
                task_id TEXT,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS audit_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT NOT NULL,
                actor TEXT NOT NULL,
                device_id TEXT,
                action TEXT NOT NULL,
                workspace_path TEXT,
                outcome TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS macro_configs (
                id TEXT PRIMARY KEY,
                label TEXT NOT NULL,
                kind TEXT NOT NULL,
                workspace_path TEXT,
                requires_confirm INTEGER NOT NULL DEFAULT 0,
                sort_order INTEGER NOT NULL DEFAULT 0
            );
            ",
        )
        .map_err(|e| format!("Failed to initialize veliq SQLite schema: {e}"))?;

        let macro_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM macro_configs", [], |r| r.get(0))
            .unwrap_or(0);
        if macro_count == 0 {
            let defaults = [
                ("macro-tests", "Run Tests", SafeMacroKind::RunTests, false, 1),
                ("macro-build", "Build Project", SafeMacroKind::BuildProject, true, 2),
                ("macro-git", "Git Status", SafeMacroKind::GitStatus, false, 3),
                ("macro-wip", "WIP Stash", SafeMacroKind::GitWipCheckpoint, true, 4),
                ("macro-err", "Latest Error", SafeMacroKind::ViewLatestError, false, 5),
                ("macro-focus", "Focus IDE", SafeMacroKind::FocusProject, false, 6),
                ("macro-vibe-start", "Start Focus", SafeMacroKind::StartFocusTimer, false, 7),
                ("macro-qa", "Bug Report", SafeMacroKind::CaptureBugReport, false, 8),
            ];
            for (id, label, kind, confirm, order) in defaults {
                let _ = conn.execute(
                    "INSERT INTO macro_configs (id, label, kind, workspace_path, requires_confirm, sort_order)
                     VALUES (?1, ?2, ?3, NULL, ?4, ?5)",
                    params![id, label, kind.as_str(), confirm as i32, order],
                );
            }
        }

        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub fn record_event(&self, event: AgentEvent) -> Result<AgentCenterSnapshot, String> {
        {
            let conn = self.conn.lock().map_err(|_| "AgentStore mutex poisoned".to_string())?;
            let dup: Option<i32> = conn
                .query_row(
                    "SELECT 1 FROM agent_events WHERE id = ?1",
                    params![event.event_id],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;
            if dup.is_some() {
                drop(conn);
                return self.snapshot();
            }
        }

        let mut conn = self.conn.lock().map_err(|_| "AgentStore mutex poisoned".to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let now_ts = if event.timestamp.is_empty() {
            now_iso_utc()
        } else {
            event.timestamp.clone()
        };
        let now_epoch = iso_utc_to_epoch_secs(&now_ts).unwrap_or_else(now_epoch_secs);

        // Upsert project when workspacePath is provided
        let mut resolved_project_id = event.project_id.clone();
        if let Some(ws) = event
            .workspace_path
            .as_deref()
            .filter(|s| !s.trim().is_empty())
        {
            resolved_project_id = Some(upsert_project(
                &tx,
                resolved_project_id.as_deref(),
                ws,
                &now_ts,
            )?);
        }

        // Lookup existing session state
        let existing: Option<(String, Option<String>, Option<String>, String)> = tx
            .query_row(
                "SELECT status, project_id, workspace_path, started_at FROM agent_sessions WHERE id = ?1",
                params![event.session_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;

        let prev_status = existing
            .as_ref()
            .map(|e| AgentStatus::from_str_lossy(&e.0));
        let (next_status, confidence) = status_transition(event.event_type, prev_status);
        let final_project_id = resolved_project_id.or_else(|| existing.as_ref().and_then(|e| e.1.clone()));
        let final_workspace = event
            .workspace_path
            .clone()
            .or_else(|| existing.as_ref().and_then(|e| e.2.clone()));

        tx.execute(
            "INSERT INTO agent_sessions
                (id, provider, project_id, workspace_path, status, status_confidence, current_task, started_at, last_event_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(id) DO UPDATE SET
                provider = excluded.provider,
                project_id = COALESCE(excluded.project_id, agent_sessions.project_id),
                workspace_path = COALESCE(excluded.workspace_path, agent_sessions.workspace_path),
                status = excluded.status,
                status_confidence = excluded.status_confidence,
                current_task = COALESCE(excluded.current_task, agent_sessions.current_task),
                last_event_at = excluded.last_event_at",
            params![
                event.session_id,
                event.provider,
                final_project_id,
                final_workspace,
                next_status.as_str(),
                confidence.as_str(),
                event.task_title,
                now_ts,
                now_ts,
            ],
        )
        .map_err(|e| e.to_string())?;

        // Track separate agent_work_spans strictly for Working state intervals
        let was_working = prev_status == Some(AgentStatus::Working);
        let is_working = next_status == AgentStatus::Working;
        if !was_working && is_working {
            tx.execute(
                "INSERT INTO agent_work_spans (session_id, provider, project_id, started_epoch)
                 VALUES (?1, ?2, ?3, ?4)",
                params![event.session_id, event.provider, final_project_id, now_epoch],
            )
            .map_err(|e| e.to_string())?;
        } else if was_working && !is_working {
            tx.execute(
                "UPDATE agent_work_spans SET ended_epoch = ?1
                 WHERE session_id = ?2 AND ended_epoch IS NULL",
                params![now_epoch, event.session_id],
            )
            .map_err(|e| e.to_string())?;
        }

        tx.execute(
            "INSERT OR IGNORE INTO agent_events (id, provider, session_id, event_type, task_title, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                event.event_id,
                event.provider,
                event.session_id,
                event.event_type.as_str(),
                event.task_title,
                now_ts,
            ],
        )
        .map_err(|e| e.to_string())?;

        // Supersede any stale open approvals when the session transitions out of `needs_approval`
        if next_status != AgentStatus::NeedsApproval {
            tx.execute(
                "UPDATE pending_approvals SET decision = 'superseded'
                 WHERE session_id = ?1 AND decision IS NULL",
                params![event.session_id],
            )
            .map_err(|e| e.to_string())?;
        }

        // Keep event history compact (latest 500 events)
        tx.execute(
            "DELETE FROM agent_events WHERE id NOT IN (
                SELECT id FROM agent_events ORDER BY created_at DESC LIMIT 500
             )",
            [],
        )
        .map_err(|e| e.to_string())?;

        tx.commit().map_err(|e| e.to_string())?;
        drop(conn);
        self.snapshot()
    }

    pub fn sweep_stale_sessions(
        &self,
        idle_after_secs: i64,
        disconnect_after_secs: i64,
    ) -> Result<bool, String> {
        let conn = self.conn.lock().map_err(|_| "AgentStore mutex poisoned".to_string())?;
        let now_epoch = now_epoch_secs();
        let mut changed = false;

        let mut stmt = conn
            .prepare("SELECT id, status, last_event_at FROM agent_sessions")
            .map_err(|e| e.to_string())?;
        let rows: Vec<(String, String, String)> = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .collect();

        for (id, status_str, last_iso) in rows {
            if id.starts_with("disc-") {
                continue;
            }
            let status = AgentStatus::from_str_lossy(&status_str);
            let Some(last_epoch) = iso_utc_to_epoch_secs(&last_iso) else {
                continue;
            };
            let age = now_epoch - last_epoch;

            if matches!(status, AgentStatus::Working | AgentStatus::NeedsApproval)
                && age > idle_after_secs
            {
                conn.execute(
                    "UPDATE agent_sessions SET status = 'idle', status_confidence = 'inferred' WHERE id = ?1",
                    params![id],
                )
                .map_err(|e| e.to_string())?;
                conn.execute(
                    "UPDATE agent_work_spans SET ended_epoch = ?1 WHERE session_id = ?2 AND ended_epoch IS NULL",
                    params![last_epoch + idle_after_secs, id],
                )
                .map_err(|e| e.to_string())?;
                changed = true;
            } else if matches!(status, AgentStatus::Idle | AgentStatus::Done)
                && age > disconnect_after_secs
            {
                conn.execute(
                    "UPDATE agent_sessions SET status = 'disconnected', status_confidence = 'inferred' WHERE id = ?1",
                    params![id],
                )
                .map_err(|e| e.to_string())?;
                changed = true;
            }
        }

        // Expire overdue pending approvals so zombie ribbons never stick on the Dock
        let expired_aprs = conn
            .execute(
                "UPDATE pending_approvals SET decision = 'expired'
                 WHERE decision IS NULL AND expires_epoch < ?1",
                params![now_epoch],
            )
            .map_err(|e| e.to_string())?;
        if expired_aprs > 0 {
            changed = true;
        }
        // Prune decided approvals older than 24 hours to bound table size
        let _ = conn.execute(
            "DELETE FROM pending_approvals WHERE decision IS NOT NULL AND expires_epoch < ?1",
            params![now_epoch - 86_400],
        );

        Ok(changed)
    }

    /// Reconciles live OS-discovered AI sessions (`disc-*`) without ever overwriting hook-confirmed sessions.
    pub fn sync_discovered_sessions(
        &self,
        discovered: &[crate::agents::discovery::DiscoveredSession],
    ) -> Result<bool, String> {
        let mut conn = self.conn.lock().map_err(|_| "AgentStore mutex poisoned".to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;

        let mut confirmed_providers = std::collections::HashSet::new();
        {
            let mut stmt = tx
                .prepare(
                    "SELECT DISTINCT LOWER(provider) FROM agent_sessions
                     WHERE id NOT LIKE 'disc-%'
                       AND status IN ('working', 'needs_approval', 'idle', 'done')",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([], |r| r.get::<_, String>(0))
                .map_err(|e| e.to_string())?;
            for p in rows.flatten() {
                confirmed_providers.insert(p);
            }
        }

        let mut desired: std::collections::HashMap<String, &crate::agents::discovery::DiscoveredSession> =
            std::collections::HashMap::new();
        for item in discovered {
            if !confirmed_providers.contains(&item.provider.to_ascii_lowercase()) {
                desired.insert(item.id.clone(), item);
            }
        }

        let mut existing_disc: std::collections::HashMap<String, (String, Option<String>, Option<String>)> =
            std::collections::HashMap::new();
        {
            let mut stmt = tx
                .prepare(
                    "SELECT id, status, current_task, workspace_path
                     FROM agent_sessions WHERE id LIKE 'disc-%'",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        (
                            r.get::<_, String>(1)?,
                            r.get::<_, Option<String>>(2)?,
                            r.get::<_, Option<String>>(3)?,
                        ),
                    ))
                })
                .map_err(|e| e.to_string())?;
            for (k, v) in rows.flatten() {
                existing_disc.insert(k, v);
            }
        }

        let mut changed = false;
        for old_id in existing_disc.keys() {
            if !desired.contains_key(old_id) {
                tx.execute("DELETE FROM agent_sessions WHERE id = ?1", params![old_id])
                    .map_err(|e| e.to_string())?;
                changed = true;
            }
        }

        for (id, item) in &desired {
            let next_status = item.status.as_str();
            let same = existing_disc
                .get(id)
                .map(|(st, task, ws)| {
                    st == next_status
                        && task.as_deref() == Some(item.task_title.as_str())
                        && ws.as_deref() == item.workspace_path.as_deref()
                })
                .unwrap_or(false);
            if same {
                continue;
            }

            let pid = if let Some(ws) = item.workspace_path.as_deref().filter(|s| !s.trim().is_empty()) {
                Some(upsert_project(&tx, None, ws, &item.timestamp)?)
            } else {
                None
            };

            tx.execute(
                "INSERT INTO agent_sessions
                    (id, provider, project_id, workspace_path, status, status_confidence, current_task, started_at, last_event_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, 'inferred', ?6, ?7, ?7)
                 ON CONFLICT(id) DO UPDATE SET
                    project_id = excluded.project_id,
                    workspace_path = excluded.workspace_path,
                    status = excluded.status,
                    status_confidence = 'inferred',
                    current_task = excluded.current_task,
                    last_event_at = excluded.last_event_at",
                params![
                    item.id,
                    item.provider,
                    pid,
                    item.workspace_path,
                    next_status,
                    item.task_title,
                    item.timestamp
                ],
            )
            .map_err(|e| e.to_string())?;
            changed = true;
        }

        tx.commit().map_err(|e| e.to_string())?;
        Ok(changed)
    }

    pub fn add_task(
        &self,
        workspace_path: &str,
        title: &str,
        source_provider: Option<&str>,
    ) -> Result<AgentCenterSnapshot, String> {
        let trimmed = title.trim();
        if trimmed.is_empty() {
            return Err("Task title cannot be empty".into());
        }
        let now_ts = now_iso_utc();
        let task_id = next_uid("task", now_epoch_secs());

        {
            let conn = self.conn.lock().map_err(|_| "AgentStore mutex poisoned".to_string())?;
            let project_id = upsert_project(&conn, None, workspace_path, &now_ts)?;

            conn.execute(
                "INSERT INTO tasks (id, project_id, title, done, source_provider, created_at)
                 VALUES (?1, ?2, ?3, 0, ?4, ?5)",
                params![task_id, project_id, trimmed, source_provider, now_ts],
            )
            .map_err(|e| e.to_string())?;
        }
        self.snapshot()
    }

    pub fn toggle_task(&self, task_id: &str) -> Result<AgentCenterSnapshot, String> {
        let now_ts = now_iso_utc();
        {
            let conn = self.conn.lock().map_err(|_| "AgentStore mutex poisoned".to_string())?;
            conn.execute(
                "UPDATE tasks
                 SET done = CASE WHEN done = 0 THEN 1 ELSE 0 END,
                     completed_at = CASE WHEN done = 0 THEN ?1 ELSE NULL END
                 WHERE id = ?2",
                params![now_ts, task_id],
            )
            .map_err(|e| e.to_string())?;
        }
        self.snapshot()
    }

    pub fn delete_task(&self, task_id: &str) -> Result<AgentCenterSnapshot, String> {
        {
            let conn = self.conn.lock().map_err(|_| "AgentStore mutex poisoned".to_string())?;
            conn.execute("DELETE FROM tasks WHERE id = ?1", params![task_id])
                .map_err(|e| e.to_string())?;
        }
        self.snapshot()
    }

    pub fn dismiss_session(&self, session_id: &str) -> Result<AgentCenterSnapshot, String> {
        {
            let conn = self.conn.lock().map_err(|_| "AgentStore mutex poisoned".to_string())?;
            let now_epoch = now_epoch_secs();
            conn.execute(
                "UPDATE agent_work_spans SET ended_epoch = ?1 WHERE session_id = ?2 AND ended_epoch IS NULL",
                params![now_epoch, session_id],
            )
            .map_err(|e| e.to_string())?;
            conn.execute("DELETE FROM agent_sessions WHERE id = ?1", params![session_id])
                .map_err(|e| e.to_string())?;
        }
        self.snapshot()
    }

    /// Records a user Deep Vibe focus span separately from `agent_work_spans`.
    pub fn record_user_focus_span(
        &self,
        project_id: Option<&str>,
        preset_minutes: u32,
        duration_secs: i64,
        completed: bool,
    ) -> Result<(), String> {
        let end_epoch = now_epoch_secs();
        let start_epoch = (end_epoch - duration_secs.max(0)).max(0);
        let id = next_uid("focus", end_epoch);
        let conn = self.conn.lock().map_err(|_| "AgentStore mutex poisoned".to_string())?;
        conn.execute(
            "INSERT INTO focus_sessions (id, project_id, preset_minutes, started_epoch, ended_epoch, completed)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![id, project_id, preset_minutes, start_epoch, end_epoch, completed as i32],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn snapshot(&self) -> Result<AgentCenterSnapshot, String> {
        let conn = self.conn.lock().map_err(|_| "AgentStore mutex poisoned".to_string())?;

        let mut projects = Vec::new();
        {
            let mut stmt = conn
                .prepare("SELECT id, name, workspace_path, last_active_at FROM projects ORDER BY last_active_at DESC")
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([], |r| {
                    Ok(AgentProject {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        workspace_path: r.get(2)?,
                        last_active_at: r.get(3)?,
                    })
                })
                .map_err(|e| e.to_string())?;
            for p in rows.flatten() {
                projects.push(p);
            }
        }

        let mut sessions = Vec::new();
        {
            let mut stmt = conn
                .prepare(
                    "SELECT s.id, s.provider, s.project_id, p.name, s.workspace_path,
                            s.status, s.status_confidence, s.current_task, s.started_at, s.last_event_at
                     FROM agent_sessions s
                     LEFT JOIN projects p ON s.project_id = p.id",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([], |r| {
                    let provider: String = r.get(1)?;
                    let status = AgentStatus::from_str_lossy(&r.get::<_, String>(5)?);
                    let confidence = StatusConfidence::from_str_lossy(&r.get::<_, String>(6)?);
                    let ws: Option<String> = r.get(4)?;
                    let pname: Option<String> = r.get(3)?;
                    let capabilities = capabilities_for_provider(&provider);
                    Ok(AgentSession {
                        id: r.get(0)?,
                        provider,
                        project_id: r.get(2)?,
                        project_name: pname.or_else(|| ws.as_deref().map(project_name_from_workspace)),
                        workspace_path: ws,
                        status,
                        status_confidence: confidence,
                        current_task: r.get(7)?,
                        started_at: r.get(8)?,
                        last_event_at: r.get(9)?,
                        capabilities,
                    })
                })
                .map_err(|e| e.to_string())?;
            for s in rows.flatten() {
                sessions.push(s);
            }
        }

        sessions.sort_by(|a, b| {
            a.status
                .sort_rank()
                .cmp(&b.status.sort_rank())
                .then_with(|| b.last_event_at.cmp(&a.last_event_at))
        });

        let mut tasks = Vec::new();
        {
            let mut stmt = conn
                .prepare(
                    "SELECT id, project_id, title, done, source_provider, created_at, completed_at
                     FROM tasks ORDER BY done ASC, created_at DESC LIMIT 200",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([], |r| {
                    Ok(AgentTask {
                        id: r.get(0)?,
                        project_id: r.get(1)?,
                        title: r.get(2)?,
                        done: r.get::<_, i32>(3)? != 0,
                        source_provider: r.get(4)?,
                        created_at: r.get(5)?,
                        completed_at: r.get(6)?,
                    })
                })
                .map_err(|e| e.to_string())?;
            for t in rows.flatten() {
                tasks.push(t);
            }
        }

        let now_epoch = now_epoch_secs();
        let day_start = local_day_start_epoch(now_epoch);

        let user_focus_secs: i64 = conn
            .query_row(
                "SELECT COALESCE(SUM(MAX(0, MIN(COALESCE(ended_epoch, ?1), ?1) - MAX(started_epoch, ?2))), 0)
                 FROM focus_sessions WHERE COALESCE(ended_epoch, ?1) >= ?2",
                params![now_epoch, day_start],
                |r| r.get(0),
            )
            .unwrap_or(0);

        let agent_work_secs: i64 = conn
            .query_row(
                "SELECT COALESCE(SUM(MAX(0, MIN(COALESCE(ended_epoch, ?1), ?1) - MAX(started_epoch, ?2))), 0)
                 FROM agent_work_spans WHERE COALESCE(ended_epoch, ?1) >= ?2",
                params![now_epoch, day_start],
                |r| r.get(0),
            )
            .unwrap_or(0);

        let mut analytics = AgentAnalyticsSummary {
            user_focus_seconds_today: user_focus_secs.max(0) as u64,
            agent_work_seconds_today: agent_work_secs.max(0) as u64,
            ..AgentAnalyticsSummary::default()
        };
        for s in &sessions {
            match s.status {
                AgentStatus::Working => analytics.working_count += 1,
                AgentStatus::NeedsApproval => analytics.needs_approval_count += 1,
                AgentStatus::Done => analytics.done_count += 1,
                AgentStatus::Error => analytics.error_count += 1,
                AgentStatus::Idle => analytics.idle_count += 1,
                AgentStatus::Disconnected => {}
            }
        }

        let mut pending_approvals = Vec::new();
        {
            let mut stmt = conn
                .prepare(
                    "SELECT a.id, a.session_id, a.provider, a.project_id, p.name, a.workspace_path,
                            a.tool_name, a.summary, a.can_remote_decide, a.created_at
                     FROM pending_approvals a
                     LEFT JOIN projects p ON a.project_id = p.id
                     WHERE a.decision IS NULL AND a.expires_epoch >= ?1
                     ORDER BY a.created_at DESC LIMIT 32",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map(params![now_epoch], |r| {
                    let ws: Option<String> = r.get(5)?;
                    let pname: Option<String> = r.get(4)?;
                    Ok(PendingApprovalItem {
                        id: r.get(0)?,
                        session_id: r.get(1)?,
                        provider: r.get(2)?,
                        project_id: r.get(3)?,
                        project_name: pname.or_else(|| ws.as_deref().map(project_name_from_workspace)),
                        workspace_path: ws,
                        tool_name: r.get(6)?,
                        summary: r.get(7)?,
                        can_remote_decide: r.get::<_, i32>(8)? != 0,
                        created_at: r.get(9)?,
                    })
                })
                .map_err(|e| e.to_string())?;
            for item in rows.flatten() {
                pending_approvals.push(item);
            }
        }

        let mut qa_issues = Vec::new();
        {
            let mut stmt = conn
                .prepare(
                    "SELECT q.id, q.project_id, p.name, q.session_id, q.title, q.severity,
                            q.notes, q.attachment_id, q.annotations_json, q.task_id, q.created_at
                     FROM qa_issues q
                     LEFT JOIN projects p ON q.project_id = p.id
                     ORDER BY q.created_at DESC LIMIT 50",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([], |r| {
                    Ok(QaIssueItem {
                        id: r.get(0)?,
                        project_id: r.get(1)?,
                        project_name: r.get(2)?,
                        session_id: r.get(3)?,
                        title: r.get(4)?,
                        severity: r.get(5)?,
                        notes: r.get(6)?,
                        attachment_id: r.get(7)?,
                        annotations_json: r.get(8)?,
                        task_id: r.get(9)?,
                        created_at: r.get(10)?,
                    })
                })
                .map_err(|e| e.to_string())?;
            for item in rows.flatten() {
                qa_issues.push(item);
            }
        }

        Ok(AgentCenterSnapshot {
            sessions,
            projects,
            tasks,
            analytics,
            pending_approvals,
            qa_issues,
        })
    }

    pub fn open_pending_approval(
        &self,
        session_id: &str,
        provider: &str,
        workspace_path: Option<&str>,
        tool_name: &str,
        summary: &str,
        can_remote_decide: bool,
        ttl_secs: i64,
    ) -> Result<PendingApprovalItem, String> {
        let now_epoch = now_epoch_secs();
        let id = next_uid("apr", now_epoch);
        self.open_pending_approval_with_id(
            &id,
            session_id,
            provider,
            workspace_path,
            tool_name,
            summary,
            can_remote_decide,
            ttl_secs,
        )
    }

    pub fn open_pending_approval_with_id(
        &self,
        approval_id: &str,
        session_id: &str,
        provider: &str,
        workspace_path: Option<&str>,
        tool_name: &str,
        summary: &str,
        can_remote_decide: bool,
        ttl_secs: i64,
    ) -> Result<PendingApprovalItem, String> {
        let now_ts = now_iso_utc();
        let now_epoch = now_epoch_secs();
        let id = approval_id.trim();
        let id = if id.is_empty() {
            next_uid("apr", now_epoch)
        } else {
            id.to_string()
        };
        let project_id = workspace_path.map(project_id_from_workspace);
        let project_name = workspace_path.map(project_name_from_workspace);
        let expires_epoch = now_epoch + ttl_secs.max(5);

        let conn = self.conn.lock().map_err(|_| "AgentStore mutex poisoned".to_string())?;
        conn.execute(
            "INSERT OR REPLACE INTO pending_approvals
                (id, session_id, provider, project_id, workspace_path, tool_name, summary, can_remote_decide, created_at, expires_epoch, decision)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, NULL)",
            params![
                id,
                session_id,
                provider,
                project_id,
                workspace_path,
                tool_name,
                summary,
                can_remote_decide as i32,
                now_ts,
                expires_epoch,
            ],
        )
        .map_err(|e| e.to_string())?;

        Ok(PendingApprovalItem {
            id,
            session_id: session_id.to_string(),
            provider: provider.to_string(),
            project_id,
            project_name,
            workspace_path: workspace_path.map(str::to_string),
            tool_name: tool_name.to_string(),
            summary: summary.to_string(),
            can_remote_decide,
            created_at: now_ts,
        })
    }

    pub fn resolve_pending_approval(&self, approval_id: &str, decision: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "AgentStore mutex poisoned".to_string())?;
        let sid: Option<String> = conn
            .query_row(
                "SELECT session_id FROM pending_approvals WHERE id = ?1",
                params![approval_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        conn.execute(
            "UPDATE pending_approvals SET decision = ?1 WHERE id = ?2 AND decision IS NULL",
            params![decision, approval_id],
        )
        .map_err(|e| e.to_string())?;
        if let Some(session_id) = sid {
            let next_st = if decision == "allow" { "working" } else { "idle" };
            let _ = conn.execute(
                "UPDATE agent_sessions SET status = ?1
                 WHERE id = ?2 AND status = 'needs_approval'
                   AND NOT EXISTS (
                     SELECT 1 FROM pending_approvals WHERE session_id = ?2 AND decision IS NULL
                   )",
                params![next_st, session_id],
            );
        }
        Ok(())
    }

    pub fn cancel_pending_approvals(
        &self,
        approval_id: Option<&str>,
        session_id: Option<&str>,
        reason: &str,
    ) -> Result<Vec<String>, String> {
        let conn = self.conn.lock().map_err(|_| "AgentStore mutex poisoned".to_string())?;
        let mut ids: Vec<String> = Vec::new();
        if let Some(aid) = approval_id.map(str::trim).filter(|s| !s.is_empty()) {
            let changed = conn
                .execute(
                    "UPDATE pending_approvals SET decision = ?1 WHERE id = ?2 AND decision IS NULL",
                    params![reason, aid],
                )
                .map_err(|e| e.to_string())?;
            if changed > 0 {
                ids.push(aid.to_string());
            }
        } else if let Some(sid) = session_id.map(str::trim).filter(|s| !s.is_empty()) {
            let mut stmt = conn
                .prepare("SELECT id FROM pending_approvals WHERE session_id = ?1 AND decision IS NULL")
                .map_err(|e| e.to_string())?;
            let found: Vec<String> = stmt
                .query_map(params![sid], |r| r.get(0))
                .map_err(|e| e.to_string())?
                .filter_map(Result::ok)
                .collect();
            drop(stmt);
            conn.execute(
                "UPDATE pending_approvals SET decision = ?1 WHERE session_id = ?2 AND decision IS NULL",
                params![reason, sid],
            )
            .map_err(|e| e.to_string())?;
            ids.extend(found);
            let _ = conn.execute(
                "UPDATE agent_sessions SET status = 'idle' WHERE id = ?1 AND status = 'needs_approval'",
                params![sid],
            );
        }
        Ok(ids)
    }

    /// Atomically verifies session identity, expiry, remote-approval policy, and single-use
    /// claim before returning `Ok(PendingApprovalItem)`. Eliminates duplicate/replayed/expired approvals.
    pub fn claim_pending_approval(
        &self,
        approval_id: &str,
        decision: &str,
        expected_session_id: Option<&str>,
        expected_provider: Option<&str>,
        require_remote_enabled: bool,
    ) -> Result<PendingApprovalItem, ApprovalClaimError> {
        let mut conn = self
            .conn
            .lock()
            .map_err(|_| ApprovalClaimError::Db("AgentStore mutex poisoned".into()))?;
        let tx = conn
            .transaction()
            .map_err(|e| ApprovalClaimError::Db(e.to_string()))?;
        let now_epoch = now_epoch_secs();

        let row: Option<(
            String,
            String,
            Option<String>,
            Option<String>,
            String,
            String,
            i32,
            String,
            i64,
            Option<String>,
        )> = tx
            .query_row(
                "SELECT session_id, provider, project_id, workspace_path, tool_name, summary,
                        can_remote_decide, created_at, expires_epoch, decision
                 FROM pending_approvals WHERE id = ?1",
                params![approval_id],
                |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                        r.get(6)?,
                        r.get(7)?,
                        r.get(8)?,
                        r.get(9)?,
                    ))
                },
            )
            .optional()
            .map_err(|e| ApprovalClaimError::Db(e.to_string()))?;

        let Some((
            session_id,
            provider,
            project_id,
            workspace_path,
            tool_name,
            summary,
            can_remote,
            created_at,
            expires_epoch,
            existing_decision,
        )) = row
        else {
            return Err(ApprovalClaimError::NotFound);
        };

        if existing_decision.is_some() {
            return Err(ApprovalClaimError::AlreadyDecided);
        }
        if expires_epoch < now_epoch {
            return Err(ApprovalClaimError::Expired);
        }
        if require_remote_enabled && can_remote == 0 {
            return Err(ApprovalClaimError::RemoteNotAllowed);
        }
        if let Some(exp_sid) = expected_session_id {
            if exp_sid != session_id {
                return Err(ApprovalClaimError::SessionMismatch);
            }
        }
        if let Some(exp_prov) = expected_provider {
            if !exp_prov.eq_ignore_ascii_case(&provider) {
                return Err(ApprovalClaimError::SessionMismatch);
            }
        }

        let sess_status: Option<String> = tx
            .query_row(
                "SELECT status FROM agent_sessions WHERE id = ?1",
                params![session_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| ApprovalClaimError::Db(e.to_string()))?;
        // Only reject when an existing agent_sessions row has moved away from `needs_approval`.
        // Standalone HITL approvals (`RequestApproval` / Automation flows) may not have a session row.
        if let Some(st) = sess_status.as_deref() {
            if st != "needs_approval" {
                return Err(ApprovalClaimError::SessionNotAwaiting);
            }
        }

        let changed = tx
            .execute(
                "UPDATE pending_approvals SET decision = ?1 WHERE id = ?2 AND decision IS NULL",
                params![decision, approval_id],
            )
            .map_err(|e| ApprovalClaimError::Db(e.to_string()))?;
        if changed != 1 {
            return Err(ApprovalClaimError::AlreadyDecided);
        }
        if sess_status.is_some() {
            let next_st = if decision == "allow" { "working" } else { "idle" };
            let _ = tx.execute(
                "UPDATE agent_sessions SET status = ?1
                 WHERE id = ?2 AND status = 'needs_approval'
                   AND NOT EXISTS (
                     SELECT 1 FROM pending_approvals WHERE session_id = ?2 AND decision IS NULL
                   )",
                params![next_st, session_id],
            );
        }
        tx.commit()
            .map_err(|e| ApprovalClaimError::Db(e.to_string()))?;

        let project_name = workspace_path.as_deref().map(project_name_from_workspace);
        Ok(PendingApprovalItem {
            id: approval_id.to_string(),
            session_id,
            provider,
            project_id,
            project_name,
            workspace_path,
            tool_name,
            summary,
            can_remote_decide: can_remote != 0,
            created_at,
        })
    }

    pub fn add_device(
        &self,
        id: &str,
        name: &str,
        device_type: &str,
        role: DeviceRole,
        raw_token: &str,
    ) -> Result<CompanionDeviceInfo, String> {
        let now_ts = now_iso_utc();
        let token_hash = hash_device_token(raw_token);
        let conn = self.conn.lock().map_err(|_| "AgentStore mutex poisoned".to_string())?;
        conn.execute(
            "INSERT INTO companion_devices (id, name, device_type, role, token_hash, created_at, last_seen_at, revoked)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0)",
            params![id, name, device_type, role.as_str(), token_hash, now_ts, now_ts],
        )
        .map_err(|e| e.to_string())?;
        Ok(CompanionDeviceInfo {
            id: id.to_string(),
            name: name.to_string(),
            device_type: device_type.to_string(),
            role,
            created_at: now_ts.clone(),
            last_seen_at: now_ts,
            revoked: false,
        })
    }

    pub fn authenticate_device_token(&self, raw_token: &str) -> Option<CompanionDeviceInfo> {
        let token_hash = hash_device_token(raw_token);
        let conn = self.conn.lock().ok()?;
        let device: Option<CompanionDeviceInfo> = conn
            .query_row(
                "SELECT id, name, device_type, role, created_at, last_seen_at, revoked
                 FROM companion_devices WHERE token_hash = ?1 AND revoked = 0",
                params![token_hash],
                |r| {
                    Ok(CompanionDeviceInfo {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        device_type: r.get(2)?,
                        role: DeviceRole::from_str_lossy(&r.get::<_, String>(3)?),
                        created_at: r.get(4)?,
                        last_seen_at: r.get(5)?,
                        revoked: r.get::<_, i32>(6)? != 0,
                    })
                },
            )
            .optional()
            .ok()?;
        if let Some(ref dev) = device {
            let _ = conn.execute(
                "UPDATE companion_devices SET last_seen_at = ?1 WHERE id = ?2",
                params![now_iso_utc(), dev.id],
            );
        }
        device
    }

    pub fn list_devices(&self) -> Result<Vec<CompanionDeviceInfo>, String> {
        let conn = self.conn.lock().map_err(|_| "AgentStore mutex poisoned".to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, name, device_type, role, created_at, last_seen_at, revoked
                 FROM companion_devices ORDER BY revoked ASC, created_at DESC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(CompanionDeviceInfo {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    device_type: r.get(2)?,
                    role: DeviceRole::from_str_lossy(&r.get::<_, String>(3)?),
                    created_at: r.get(4)?,
                    last_seen_at: r.get(5)?,
                    revoked: r.get::<_, i32>(6)? != 0,
                })
            })
            .map_err(|e| e.to_string())?;
        Ok(rows.flatten().collect())
    }

    pub fn update_device_role(&self, device_id: &str, role: DeviceRole) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "AgentStore mutex poisoned".to_string())?;
        conn.execute(
            "UPDATE companion_devices SET role = ?1 WHERE id = ?2",
            params![role.as_str(), device_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn revoke_device(&self, device_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "AgentStore mutex poisoned".to_string())?;
        conn.execute(
            "UPDATE companion_devices SET revoked = 1 WHERE id = ?1",
            params![device_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn has_active_approver_device(&self) -> bool {
        let Ok(conn) = self.conn.lock() else {
            return false;
        };
        let cnt: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM companion_devices WHERE revoked = 0 AND role = 'approver'",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        cnt > 0
    }

    pub fn add_qa_issue(
        &self,
        workspace_path: &str,
        session_id: Option<&str>,
        title: &str,
        severity: &str,
        notes: &str,
        attachment_id: Option<&str>,
        annotations_json: Option<&str>,
        link_task: bool,
    ) -> Result<AgentCenterSnapshot, String> {
        let trimmed_title = title.trim();
        if trimmed_title.is_empty() {
            return Err("QA issue title cannot be empty".into());
        }
        let now_ts = now_iso_utc();
        let now_epoch = now_epoch_secs();
        let qa_id = next_uid("qa", now_epoch);

        {
            let mut conn = self.conn.lock().map_err(|_| "AgentStore mutex poisoned".to_string())?;
            let tx = conn.transaction().map_err(|e| e.to_string())?;
            let project_id = upsert_project(&tx, None, workspace_path, &now_ts)?;
            let task_id = if link_task {
                let tid = next_uid("task", now_epoch);
                let task_title = format!("[QA · {severity}] {trimmed_title}");
                tx.execute(
                    "INSERT INTO tasks (id, project_id, title, done, source_provider, created_at)
                     VALUES (?1, ?2, ?3, 0, 'companion-qa', ?4)",
                    params![tid, project_id, task_title, now_ts],
                )
                .map_err(|e| e.to_string())?;
                Some(tid)
            } else {
                None
            };

            tx.execute(
                "INSERT INTO qa_issues
                    (id, project_id, session_id, title, severity, notes, attachment_id, annotations_json, task_id, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![
                    qa_id,
                    project_id,
                    session_id,
                    trimmed_title,
                    severity,
                    notes.trim(),
                    attachment_id,
                    annotations_json,
                    task_id,
                    now_ts,
                ],
            )
            .map_err(|e| e.to_string())?;
            tx.commit().map_err(|e| e.to_string())?;
        }
        self.snapshot()
    }

    pub fn record_audit(
        &self,
        actor: &str,
        device_id: Option<&str>,
        action: &str,
        workspace_path: Option<&str>,
        outcome: &str,
    ) {
        if let Ok(conn) = self.conn.lock() {
            let _ = conn.execute(
                "INSERT INTO audit_logs (timestamp, actor, device_id, action, workspace_path, outcome)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![now_iso_utc(), actor, device_id, action, workspace_path, outcome],
            );
            let _ = conn.execute(
                "DELETE FROM audit_logs WHERE id NOT IN (
                    SELECT id FROM audit_logs ORDER BY id DESC LIMIT 400
                 )",
                [],
            );
        }
    }

    pub fn list_audit_logs(&self, limit: usize) -> Result<Vec<AuditLogEntry>, String> {
        let conn = self.conn.lock().map_err(|_| "AgentStore mutex poisoned".to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, timestamp, actor, device_id, action, workspace_path, outcome
                 FROM audit_logs ORDER BY id DESC LIMIT ?1",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![limit.min(200) as i64], |r| {
                Ok(AuditLogEntry {
                    id: r.get(0)?,
                    timestamp: r.get(1)?,
                    actor: r.get(2)?,
                    device_id: r.get(3)?,
                    action: r.get(4)?,
                    workspace_path: r.get(5)?,
                    outcome: r.get(6)?,
                })
            })
            .map_err(|e| e.to_string())?;
        Ok(rows.flatten().collect())
    }

    pub fn list_macros(&self) -> Result<Vec<MacroTileConfig>, String> {
        let conn = self.conn.lock().map_err(|_| "AgentStore mutex poisoned".to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, label, kind, workspace_path, requires_confirm, sort_order
                 FROM macro_configs ORDER BY sort_order ASC, id ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                let kind_str: String = r.get(2)?;
                let kind = SafeMacroKind::from_str_lossy(&kind_str)
                    .unwrap_or(SafeMacroKind::RefreshAgentStatus);
                Ok(MacroTileConfig {
                    id: r.get(0)?,
                    label: r.get(1)?,
                    kind,
                    workspace_path: r.get(3)?,
                    requires_confirm: r.get::<_, i32>(4)? != 0,
                    sort_order: r.get(5)?,
                })
            })
            .map_err(|e| e.to_string())?;
        Ok(rows.flatten().collect())
    }

    pub fn save_macros(&self, macros: &[MacroTileConfig]) -> Result<Vec<MacroTileConfig>, String> {
        {
            let mut conn = self.conn.lock().map_err(|_| "AgentStore mutex poisoned".to_string())?;
            let tx = conn.transaction().map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM macro_configs", [])
                .map_err(|e| e.to_string())?;
            for (idx, m) in macros.iter().enumerate() {
                tx.execute(
                    "INSERT INTO macro_configs (id, label, kind, workspace_path, requires_confirm, sort_order)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                    params![
                        m.id,
                        m.label,
                        m.kind.as_str(),
                        m.workspace_path,
                        m.requires_confirm as i32,
                        idx as i32
                    ],
                )
                .map_err(|e| e.to_string())?;
            }
            tx.commit().map_err(|e| e.to_string())?;
        }
        self.list_macros()
    }

    /// Universal CLI / OSC 7501 status reporter (`dockctl status set working|waiting|done|error|idle|clear`).
    pub fn set_cli_status(
        &self,
        state: &str,
        workspace_path: Option<&str>,
        session_id: Option<&str>,
        label: Option<&str>,
        provider: Option<&str>,
    ) -> Result<AgentCenterSnapshot, String> {
        let now_ts = now_iso_utc();
        let now_epoch = now_epoch_secs();
        let ws_clean = workspace_path
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let prov = provider
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("cli-script")
            .to_string();

        let sid = session_id
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| {
                if let Some(ws) = ws_clean.as_deref() {
                    format!("cli-{}", project_id_from_workspace(ws))
                } else {
                    "cli-default".to_string()
                }
            });

        let normalized_state = state.trim().to_ascii_lowercase();
        let target_status = match normalized_state.as_str() {
            "working" | "busy" | "running" => AgentStatus::Working,
            "waiting" | "blocked" | "needs_approval" | "approval" | "input" => {
                AgentStatus::NeedsApproval
            }
            "done" | "finished" | "complete" | "completed" => AgentStatus::Done,
            "error" | "failed" | "fail" => AgentStatus::Error,
            "idle" => AgentStatus::Idle,
            "clear" | "off" | "disconnected" | "stop" => AgentStatus::Disconnected,
            other => {
                return Err(format!(
                    "Unknown status '{other}'. Use: working, waiting, blocked, done, error, idle, clear"
                ));
            }
        };

        {
            let conn = self.conn.lock().map_err(|e| e.to_string())?;
            let project_id = if let Some(ws) = ws_clean.as_deref() {
                Some(upsert_project(&conn, None, ws, &now_ts)?)
            } else {
                None
            };

            if target_status == AgentStatus::Disconnected {
                let _ = conn.execute(
                    "UPDATE agent_work_spans SET ended_epoch = ?1 WHERE session_id = ?2 AND ended_epoch IS NULL",
                    params![now_epoch, sid],
                );
                let _ = conn.execute("DELETE FROM agent_sessions WHERE id = ?1", params![sid]);
            } else {
                let task_label = label
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(|s| s.chars().take(80).collect::<String>());
                let prev_status: Option<String> = conn
                    .query_row(
                        "SELECT status FROM agent_sessions WHERE id = ?1",
                        params![sid],
                        |r| r.get(0),
                    )
                    .optional()
                    .map_err(|e| e.to_string())?;

                conn.execute(
                    "INSERT INTO agent_sessions (id, provider, project_id, workspace_path, status, status_confidence, current_task, started_at, last_event_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, 'confirmed', ?6, ?7, ?7)
                     ON CONFLICT(id) DO UPDATE SET
                       provider = excluded.provider,
                       project_id = COALESCE(excluded.project_id, agent_sessions.project_id),
                       workspace_path = COALESCE(excluded.workspace_path, agent_sessions.workspace_path),
                       status = excluded.status,
                       status_confidence = 'confirmed',
                       current_task = COALESCE(excluded.current_task, agent_sessions.current_task),
                       last_event_at = excluded.last_event_at",
                    params![
                        sid,
                        prov,
                        project_id,
                        ws_clean,
                        target_status.as_str(),
                        task_label,
                        now_ts
                    ],
                )
                .map_err(|e| e.to_string())?;

                if target_status == AgentStatus::Working
                    && prev_status.as_deref() != Some("working")
                {
                    let _ = conn.execute(
                        "INSERT INTO agent_work_spans (session_id, provider, project_id, started_epoch, ended_epoch)
                         VALUES (?1, ?2, ?3, ?4, NULL)",
                        params![sid, prov, project_id, now_epoch],
                    );
                } else if target_status != AgentStatus::Working {
                    let _ = conn.execute(
                        "UPDATE agent_work_spans SET ended_epoch = ?1 WHERE session_id = ?2 AND ended_epoch IS NULL",
                        params![now_epoch, sid],
                    );
                }
            }
        }

        self.snapshot()
    }

    /// Focus-to-Clear: clears any green `done` badge for a specific workspace path.
    pub fn acknowledge_done_for_workspace(
        &self,
        workspace_path: &str,
    ) -> Result<Option<AgentCenterSnapshot>, String> {
        let target = workspace_path
            .trim()
            .replace('/', "\\")
            .trim_end_matches('\\')
            .to_ascii_lowercase();
        if target.is_empty() {
            return Ok(None);
        }
        let changed = {
            let conn = self.conn.lock().map_err(|e| e.to_string())?;
            let mut stmt = conn
                .prepare("SELECT id, workspace_path FROM agent_sessions WHERE status = 'done'")
                .map_err(|e| e.to_string())?;
            let ids: Vec<String> = stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, Option<String>>(1)?.unwrap_or_default(),
                    ))
                })
                .map_err(|e| e.to_string())?
                .flatten()
                .filter(|(_, ws)| {
                    ws.trim()
                        .replace('/', "\\")
                        .trim_end_matches('\\')
                        .to_ascii_lowercase()
                        == target
                })
                .map(|(id, _)| id)
                .collect();
            let mut updated = 0usize;
            for id in ids {
                updated += conn
                    .execute(
                        "UPDATE agent_sessions SET status = 'idle' WHERE id = ?1 AND status = 'done'",
                        params![id],
                    )
                    .unwrap_or(0);
            }
            updated
        };
        if changed > 0 {
            self.snapshot().map(Some)
        } else {
            Ok(None)
        }
    }

    /// Focus-to-Clear: when the user focuses a desktop window matching a project with a `done` agent,
    /// transition that session from `done` to `idle` automatically.
    pub fn acknowledge_done_for_window(
        &self,
        window_title: &str,
        exe_path: &str,
    ) -> Result<Option<AgentCenterSnapshot>, String> {
        let title_low = window_title.to_ascii_lowercase();
        let exe_low = exe_path.to_ascii_lowercase();
        if title_low.is_empty() && exe_low.is_empty() {
            return Ok(None);
        }

        let changed = {
            let conn = self.conn.lock().map_err(|e| e.to_string())?;
            let mut stmt = conn
                .prepare(
                    "SELECT id, provider, workspace_path FROM agent_sessions WHERE status = 'done'",
                )
                .map_err(|e| e.to_string())?;
            let candidates: Vec<(String, String, Option<String>)> = stmt
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
                .map_err(|e| e.to_string())?
                .flatten()
                .collect();

            let mut updated = 0usize;
            for (id, provider, ws_opt) in candidates {
                let folder_match = ws_opt
                    .as_deref()
                    .map(project_name_from_workspace)
                    .map(|n| n.to_ascii_lowercase())
                    .filter(|n| n.len() >= 3)
                    .is_some_and(|folder| title_low.contains(&folder));

                let prov_low = provider.to_ascii_lowercase();
                let provider_window_match = (prov_low.contains("claude")
                    && (title_low.contains("claude") || exe_low.contains("claude")))
                    || (prov_low.contains("cursor") && exe_low.contains("cursor"))
                    || (prov_low.contains("antigravity")
                        && (title_low.contains("antigravity") || exe_low.contains("antigravity")))
                    || (prov_low.contains("codex") && title_low.contains("codex"));

                if folder_match || provider_window_match {
                    updated += conn
                        .execute(
                            "UPDATE agent_sessions SET status = 'idle' WHERE id = ?1 AND status = 'done'",
                            params![id],
                        )
                        .unwrap_or(0);
                }
            }
            updated
        };

        if changed > 0 {
            self.snapshot().map(Some)
        } else {
            Ok(None)
        }
    }

    pub fn has_known_workspace(&self, ws: &str) -> bool {
        let target = ws
            .trim()
            .replace('/', "\\")
            .trim_end_matches('\\')
            .to_ascii_lowercase();
        let Ok(conn) = self.conn.lock() else {
            return false;
        };
        let Ok(mut stmt) = conn.prepare("SELECT workspace_path FROM projects") else {
            return false;
        };
        let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) else {
            return false;
        };
        let found = rows.flatten().any(|p| {
            p.trim()
                .replace('/', "\\")
                .trim_end_matches('\\')
                .to_ascii_lowercase()
                == target
        });
        found
    }

    #[cfg(test)]
    pub fn expire_approval_for_test(&self, approval_id: &str) {
        if let Ok(conn) = self.conn.lock() {
            let _ = conn.execute(
                "UPDATE pending_approvals SET expires_epoch = 1 WHERE id = ?1",
                params![approval_id],
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agents::adapters::normalize_raw_payload;
    use serde_json::json;

    #[test]
    fn sqlite_store_prioritizes_approval_and_separates_focus_vs_agent_time() {
        let store = AgentStore::open_in_memory().unwrap();

        let working_ev = normalize_raw_payload(
            "antigravity",
            json!({
                "conversationId": "s-1",
                "workspacePaths": ["C:\\dev\\veliq"],
                "hookEventName": "PreToolUse",
                "toolName": "write_file"
            }),
        )
        .unwrap();
        store.record_event(working_ev).unwrap();

        let approval_ev = normalize_raw_payload(
            "claude-code",
            json!({
                "session_id": "s-2",
                "cwd": "C:\\dev\\yoliq",
                "hook_event_name": "PermissionRequest",
                "tool_name": "Bash"
            }),
        )
        .unwrap();
        let snap = store.record_event(approval_ev).unwrap();

        assert_eq!(snap.sessions.len(), 2);
        // NeedsApproval always sorted above Working
        assert_eq!(snap.sessions[0].status, AgentStatus::NeedsApproval);
        assert_eq!(snap.sessions[1].status, AgentStatus::Working);
        assert_eq!(snap.analytics.needs_approval_count, 1);
        assert_eq!(snap.analytics.working_count, 1);

        // Record distinct user focus span (25 minutes = 1500s)
        store
            .record_user_focus_span(snap.sessions[0].project_id.as_deref(), 25, 1500, true)
            .unwrap();
        let after = store.snapshot().unwrap();
        assert_eq!(after.analytics.user_focus_seconds_today, 1500);
        // Agent work time stays independent of user focus time
        assert!(after.analytics.agent_work_seconds_today < 10);
    }

    #[test]
    fn sqlite_store_handles_rapid_same_second_tasks_focus_and_workspace_conflicts() {
        let store = AgentStore::open_in_memory().unwrap();
        // Same-length titles added inside the same second must never collide
        store.add_task("C:\\dev\\alpha", "Fix bug A", None).unwrap();
        let snap = store.add_task("C:\\dev\\alpha", "Fix bug B", None).unwrap();
        assert_eq!(snap.tasks.len(), 2);

        // Multiple focus spans recorded in the same second accumulate cleanly
        store.record_user_focus_span(None, 25, 600, true).unwrap();
        store.record_user_focus_span(None, 25, 300, false).unwrap();
        let after = store.snapshot().unwrap();
        assert_eq!(after.analytics.user_focus_seconds_today, 900);

        // Explicit projectId on already-known workspacePath must not trigger UNIQUE(workspace_path) failure
        let mut ev = normalize_raw_payload(
            "cursor",
            json!({
                "session_id": "cur-1",
                "workspace_roots": ["C:\\dev\\alpha"],
                "hook_event_name": "preToolUse"
            }),
        )
        .unwrap();
        ev.project_id = Some("custom-override-id".to_string());
        assert!(store.record_event(ev).is_ok());
    }

    #[test]
    fn sqlite_store_dedupes_events_and_manages_devices_qa_approvals_audit() {
        let store = AgentStore::open_in_memory().unwrap();

        let ev = normalize_raw_payload(
            "claude-code",
            json!({
                "session_id": "s-dup",
                "cwd": "C:\\dev\\veliq",
                "hook_event_name": "PreToolUse",
                "tool_name": "Edit"
            }),
        )
        .unwrap();
        let ev_clone = ev.clone();
        store.record_event(ev).unwrap();
        let after_dup = store.record_event(ev_clone).unwrap();
        assert_eq!(after_dup.sessions.len(), 1);
        assert!(after_dup.sessions[0].capabilities.remote_approval);

        // Device registration + hashed token auth + role + revocation
        store
            .add_device("dev-1", "iPad Pro", "tablet", DeviceRole::Approver, "secret-tok-1")
            .unwrap();
        assert!(store.has_active_approver_device());
        let authed = store.authenticate_device_token("secret-tok-1").unwrap();
        assert_eq!(authed.role, DeviceRole::Approver);
        assert!(store.authenticate_device_token("wrong-tok").is_none());

        store.revoke_device("dev-1").unwrap();
        assert!(store.authenticate_device_token("secret-tok-1").is_none());
        assert!(!store.has_active_approver_device());

        // Pending approval & QA issue linking to task & audit log
        let apr = store
            .open_pending_approval("s-dup", "claude-code", Some("C:\\dev\\veliq"), "Bash", "Run tests", true, 30)
            .unwrap();
        assert_eq!(store.snapshot().unwrap().pending_approvals.len(), 1);
        store.resolve_pending_approval(&apr.id, "allow").unwrap();
        assert_eq!(store.snapshot().unwrap().pending_approvals.len(), 0);

        let qa_snap = store
            .add_qa_issue("C:\\dev\\veliq", Some("s-dup"), "Button clipped at 125% DPI", "high", "Bottom bar overlap", None, None, true)
            .unwrap();
        assert_eq!(qa_snap.qa_issues.len(), 1);
        assert_eq!(qa_snap.tasks.len(), 1);
        assert!(qa_snap.tasks[0].title.contains("[QA · high]"));

        store.record_audit("iPad Pro", Some("dev-1"), "approval:allow", Some("C:\\dev\\veliq"), "ok");
        assert_eq!(store.list_audit_logs(10).unwrap().len(), 1);
        assert!(store.list_macros().unwrap().len() >= 6);
    }

    #[test]
    fn approval_claim_blocks_replay_duplicates_expiry_and_session_mismatch() {
        let store = AgentStore::open_in_memory().unwrap();

        let perm_ev = normalize_raw_payload(
            "claude-code",
            json!({
                "session_id": "s-apr-1",
                "cwd": "C:\\dev\\veliq",
                "hook_event_name": "PermissionRequest",
                "tool_name": "Bash",
                "tool_input": { "command": "cargo test" }
            }),
        )
        .unwrap();
        assert_eq!(
            perm_ev.metadata.get("approvalSummary").and_then(|v| v.as_str()),
            Some("Bash: cargo test")
        );
        store.record_event(perm_ev).unwrap();

        let apr = store
            .open_pending_approval("s-apr-1", "claude-code", Some("C:\\dev\\veliq"), "Bash", "Bash: cargo test", true, 30)
            .unwrap();

        // Wrong session / provider rejected
        assert_eq!(
            store.claim_pending_approval(&apr.id, "allow", Some("wrong-sess"), None, true).unwrap_err(),
            ApprovalClaimError::SessionMismatch
        );
        assert_eq!(
            store.claim_pending_approval(&apr.id, "allow", None, Some("codex"), true).unwrap_err(),
            ApprovalClaimError::SessionMismatch
        );

        // First claim succeeds once
        let claimed = store
            .claim_pending_approval(&apr.id, "allow", Some("s-apr-1"), Some("claude-code"), true)
            .unwrap();
        assert_eq!(claimed.session_id, "s-apr-1");

        // Replay / duplicate immediately rejected
        assert_eq!(
            store.claim_pending_approval(&apr.id, "allow", None, None, true).unwrap_err(),
            ApprovalClaimError::AlreadyDecided
        );

        // Expired approval rejected
        let apr_exp = store
            .open_pending_approval("s-apr-1", "claude-code", Some("C:\\dev\\veliq"), "Bash", "Bash: ls", true, 30)
            .unwrap();
        store.expire_approval_for_test(&apr_exp.id);
        assert_eq!(
            store.claim_pending_approval(&apr_exp.id, "allow", None, None, true).unwrap_err(),
            ApprovalClaimError::Expired
        );

        // Non-remote-decidable approval blocked from remote
        let apr_local = store
            .open_pending_approval("s-apr-1", "gemini-cli", Some("C:\\dev\\veliq"), "Shell", "Local only", false, 30)
            .unwrap();
        assert_eq!(
            store.claim_pending_approval(&apr_local.id, "allow", None, None, true).unwrap_err(),
            ApprovalClaimError::RemoteNotAllowed
        );
    }

    #[test]
    fn cli_status_and_focus_to_clear_work_cleanly() {
        let store = AgentStore::open_in_memory().unwrap();
        let snap1 = store
            .set_cli_status("working", Some("C:\\dev\\my-space"), None, Some("cargo build"), None)
            .unwrap();
        assert_eq!(snap1.sessions.len(), 1);
        assert_eq!(snap1.sessions[0].status, AgentStatus::Working);

        let snap2 = store
            .set_cli_status("done", Some("C:\\dev\\my-space"), None, Some("build finished"), None)
            .unwrap();
        assert_eq!(snap2.sessions[0].status, AgentStatus::Done);

        // Focusing an unrelated window must NOT clear the green done badge
        assert!(store
            .acknowledge_done_for_window("Spotify", "C:\\Spotify.exe")
            .unwrap()
            .is_none());

        // Focusing a window whose title contains the project folder clears `done` -> `idle`
        let cleared = store
            .acknowledge_done_for_window("my-space - Visual Studio Code", "C:\\Code.exe")
            .unwrap()
            .expect("Focus-to-Clear should transition done -> idle");
        assert_eq!(cleared.sessions[0].status, AgentStatus::Idle);

        // `clear` removes the ephemeral CLI session
        let after_clear = store
            .set_cli_status("clear", Some("C:\\dev\\my-space"), None, None, None)
            .unwrap();
        assert!(after_clear.sessions.is_empty());
    }
}
