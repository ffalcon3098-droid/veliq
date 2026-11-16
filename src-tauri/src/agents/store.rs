use crate::agents::adapters::{
    project_id_from_workspace, project_name_from_workspace, status_transition,
};
use crate::agents::model::{
    iso_utc_to_epoch_secs, now_epoch_secs, now_iso_utc, AgentAnalyticsSummary, AgentCenterSnapshot,
    AgentEvent, AgentProject, AgentSession, AgentStatus, AgentTask, StatusConfidence,
};
use rusqlite::{params, Connection, OptionalExtension};
use std::path::PathBuf;
use std::sync::Mutex;

pub struct AgentStore {
    conn: Mutex<Connection>,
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
            ",
        )
        .map_err(|e| format!("Failed to initialize veliq SQLite schema: {e}"))?;

        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub fn record_event(&self, event: AgentEvent) -> Result<AgentCenterSnapshot, String> {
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
            let pid = resolved_project_id
                .clone()
                .unwrap_or_else(|| project_id_from_workspace(ws));
            let pname = project_name_from_workspace(ws);
            tx.execute(
                "INSERT INTO projects (id, name, workspace_path, last_active_at)
                 VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(id) DO UPDATE SET
                   name = excluded.name,
                   workspace_path = excluded.workspace_path,
                   last_active_at = excluded.last_active_at",
                params![pid, pname, ws, now_ts],
            )
            .map_err(|e| e.to_string())?;
            resolved_project_id = Some(pid);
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
        let project_id = project_id_from_workspace(workspace_path);
        let project_name = project_name_from_workspace(workspace_path);
        let task_id = format!("task-{}-{}", now_epoch_secs(), trimmed.len());

        {
            let conn = self.conn.lock().map_err(|_| "AgentStore mutex poisoned".to_string())?;
            conn.execute(
                "INSERT INTO projects (id, name, workspace_path, last_active_at)
                 VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(id) DO UPDATE SET last_active_at = excluded.last_active_at",
                params![project_id, project_name, workspace_path, now_ts],
            )
            .map_err(|e| e.to_string())?;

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
        let id = format!("focus-{end_epoch}");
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
                    let status = AgentStatus::from_str_lossy(&r.get::<_, String>(5)?);
                    let confidence = StatusConfidence::from_str_lossy(&r.get::<_, String>(6)?);
                    let ws: Option<String> = r.get(4)?;
                    let pname: Option<String> = r.get(3)?;
                    Ok(AgentSession {
                        id: r.get(0)?,
                        provider: r.get(1)?,
                        project_id: r.get(2)?,
                        project_name: pname.or_else(|| ws.as_deref().map(project_name_from_workspace)),
                        workspace_path: ws,
                        status,
                        status_confidence: confidence,
                        current_task: r.get(7)?,
                        started_at: r.get(8)?,
                        last_event_at: r.get(9)?,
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
        let day_start = now_epoch - now_epoch.rem_euclid(86_400);

        let user_focus_secs: i64 = conn
            .query_row(
                "SELECT COALESCE(SUM(COALESCE(ended_epoch, ?1) - started_epoch), 0)
                 FROM focus_sessions WHERE started_epoch >= ?2",
                params![now_epoch, day_start],
                |r| r.get(0),
            )
            .unwrap_or(0);

        let agent_work_secs: i64 = conn
            .query_row(
                "SELECT COALESCE(SUM(COALESCE(ended_epoch, ?1) - started_epoch), 0)
                 FROM agent_work_spans WHERE started_epoch >= ?2",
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

        Ok(AgentCenterSnapshot {
            sessions,
            projects,
            tasks,
            analytics,
        })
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
}
