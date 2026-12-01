use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::{SystemTime, UNIX_EPOCH};

pub const PIPE_NAME: &str = r"\\.\pipe\veliq-agent-events";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AgentStatus {
    Working,
    NeedsApproval,
    Done,
    Error,
    Idle,
    Disconnected,
}

impl AgentStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Working => "working",
            Self::NeedsApproval => "needs_approval",
            Self::Done => "done",
            Self::Error => "error",
            Self::Idle => "idle",
            Self::Disconnected => "disconnected",
        }
    }

    pub fn from_str_lossy(s: &str) -> Self {
        match s {
            "working" => Self::Working,
            "needs_approval" => Self::NeedsApproval,
            "done" => Self::Done,
            "error" => Self::Error,
            "idle" => Self::Idle,
            _ => Self::Disconnected,
        }
    }

    /// Lower sort rank appears first in UI (`NeedsApproval` highest priority).
    pub fn sort_rank(&self) -> u8 {
        match self {
            Self::NeedsApproval => 0,
            Self::Working => 1,
            Self::Error => 2,
            Self::Done => 3,
            Self::Idle => 4,
            Self::Disconnected => 5,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AgentEventType {
    SessionStarted,
    TurnStarted,
    ToolStarted,
    ToolFinished,
    ApprovalRequested,
    TurnFinished,
    SessionEnded,
    Heartbeat,
    Error,
}

impl AgentEventType {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::SessionStarted => "session_started",
            Self::TurnStarted => "turn_started",
            Self::ToolStarted => "tool_started",
            Self::ToolFinished => "tool_finished",
            Self::ApprovalRequested => "approval_requested",
            Self::TurnFinished => "turn_finished",
            Self::SessionEnded => "session_ended",
            Self::Heartbeat => "heartbeat",
            Self::Error => "error",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StatusConfidence {
    Confirmed,
    Inferred,
}

impl StatusConfidence {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Confirmed => "confirmed",
            Self::Inferred => "inferred",
        }
    }

    pub fn from_str_lossy(s: &str) -> Self {
        match s {
            "confirmed" => Self::Confirmed,
            _ => Self::Inferred,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentEvent {
    pub event_id: String,
    pub provider: String,
    pub session_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub workspace_path: Option<String>,
    #[serde(rename = "type")]
    pub event_type: AgentEventType,
    pub timestamp: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub task_title: Option<String>,
    #[serde(default, skip_serializing_if = "HashMap::is_empty")]
    pub metadata: HashMap<String, serde_json::Value>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProviderCapabilities {
    pub session_discovery: bool,
    pub activity_tracking: bool,
    pub tool_events: bool,
    pub approval_detection: bool,
    pub remote_approval: bool,
    pub completion_detection: bool,
    pub error_reporting: bool,
    pub project_identification: bool,
    pub task_submission: bool,
    pub cancellation: bool,
    pub focus_desktop_app: bool,
    pub mechanism: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingApprovalItem {
    pub id: String,
    pub session_id: String,
    pub provider: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub workspace_path: Option<String>,
    pub tool_name: String,
    pub summary: String,
    pub can_remote_decide: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DeviceRole {
    ReadOnly,
    QaWriter,
    MacroRunner,
    Approver,
}

impl DeviceRole {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::ReadOnly => "read_only",
            Self::QaWriter => "qa_writer",
            Self::MacroRunner => "macro_runner",
            Self::Approver => "approver",
        }
    }

    pub fn from_str_lossy(s: &str) -> Self {
        match s {
            "qa_writer" => Self::QaWriter,
            "macro_runner" => Self::MacroRunner,
            "approver" => Self::Approver,
            _ => Self::ReadOnly,
        }
    }

    pub fn can_write_qa(&self) -> bool {
        matches!(self, Self::QaWriter | Self::MacroRunner | Self::Approver)
    }

    pub fn can_run_macros(&self) -> bool {
        matches!(self, Self::MacroRunner | Self::Approver)
    }

    pub fn can_decide_approvals(&self) -> bool {
        matches!(self, Self::Approver)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionDeviceInfo {
    pub id: String,
    pub name: String,
    pub device_type: String, // "tablet" | "phone" | "web"
    pub role: DeviceRole,
    pub created_at: String,
    pub last_seen_at: String,
    pub revoked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QaIssueItem {
    pub id: String,
    pub project_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
    pub title: String,
    pub severity: String, // "low" | "medium" | "high" | "critical"
    pub notes: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub attachment_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub annotations_json: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub task_id: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditLogEntry {
    pub id: i64,
    pub timestamp: String,
    pub actor: String, // "desktop" | device name
    #[serde(skip_serializing_if = "Option::is_none")]
    pub device_id: Option<String>,
    pub action: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub workspace_path: Option<String>,
    pub outcome: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SafeMacroKind {
    RunTests,
    BuildProject,
    GitStatus,
    GitWipCheckpoint,
    FocusProject,
    ViewLatestError,
    StartFocusTimer,
    StopFocusTimer,
    CaptureBugReport,
    RefreshAgentStatus,
}

impl SafeMacroKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::RunTests => "run_tests",
            Self::BuildProject => "build_project",
            Self::GitStatus => "git_status",
            Self::GitWipCheckpoint => "git_wip_checkpoint",
            Self::FocusProject => "focus_project",
            Self::ViewLatestError => "view_latest_error",
            Self::StartFocusTimer => "start_focus_timer",
            Self::StopFocusTimer => "stop_focus_timer",
            Self::CaptureBugReport => "capture_bug_report",
            Self::RefreshAgentStatus => "refresh_agent_status",
        }
    }

    pub fn from_str_lossy(s: &str) -> Option<Self> {
        match s {
            "run_tests" => Some(Self::RunTests),
            "build_project" => Some(Self::BuildProject),
            "git_status" => Some(Self::GitStatus),
            "git_wip_checkpoint" => Some(Self::GitWipCheckpoint),
            "focus_project" => Some(Self::FocusProject),
            "view_latest_error" => Some(Self::ViewLatestError),
            "start_focus_timer" => Some(Self::StartFocusTimer),
            "stop_focus_timer" => Some(Self::StopFocusTimer),
            "capture_bug_report" => Some(Self::CaptureBugReport),
            "refresh_agent_status" => Some(Self::RefreshAgentStatus),
            _ => None,
        }
    }

    pub fn default_requires_confirm(&self) -> bool {
        matches!(self, Self::GitWipCheckpoint | Self::BuildProject)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroTileConfig {
    pub id: String,
    pub label: String,
    pub kind: SafeMacroKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub workspace_path: Option<String>,
    pub requires_confirm: bool,
    pub sort_order: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSession {
    pub id: String,
    pub provider: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub workspace_path: Option<String>,
    pub status: AgentStatus,
    pub status_confidence: StatusConfidence,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_task: Option<String>,
    pub started_at: String,
    pub last_event_at: String,
    pub capabilities: ProviderCapabilities,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentProject {
    pub id: String,
    pub name: String,
    pub workspace_path: String,
    pub last_active_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentTask {
    pub id: String,
    pub project_id: String,
    pub title: String,
    pub done: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_provider: Option<String>,
    pub created_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub completed_at: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentAnalyticsSummary {
    pub working_count: usize,
    pub needs_approval_count: usize,
    pub done_count: usize,
    pub error_count: usize,
    pub idle_count: usize,
    pub user_focus_seconds_today: u64,
    pub agent_work_seconds_today: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderHookStatus {
    pub provider: String,
    pub display_name: String,
    pub config_path: String,
    pub config_exists: bool,
    pub installed: bool,
    pub supports_approval: bool,
    pub notes: String,
    pub capabilities: ProviderCapabilities,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentCenterSnapshot {
    pub sessions: Vec<AgentSession>,
    pub projects: Vec<AgentProject>,
    pub tasks: Vec<AgentTask>,
    pub analytics: AgentAnalyticsSummary,
    #[serde(default)]
    pub pending_approvals: Vec<PendingApprovalItem>,
    #[serde(default)]
    pub qa_issues: Vec<QaIssueItem>,
}

/// Wire protocol accepted over the Windows Named Pipe (`\\.\pipe\veliq-agent-events`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum PipeRequest {
    Ping,
    EmitRaw {
        provider: String,
        raw: serde_json::Value,
        #[serde(default)]
        await_decision: bool,
    },
    EmitEvent {
        event: AgentEvent,
    },
    TaskAdd {
        workspace_path: String,
        title: String,
        #[serde(default)]
        source_provider: Option<String>,
    },
    TaskComplete {
        task_id: String,
    },
    TaskList {
        #[serde(default)]
        workspace_path: Option<String>,
    },
    SetStatus {
        state: String,
        #[serde(default)]
        workspace_path: Option<String>,
        #[serde(default)]
        session_id: Option<String>,
        #[serde(default)]
        label: Option<String>,
        #[serde(default)]
        provider: Option<String>,
    },
    RequestApproval {
        title: String,
        #[serde(default)]
        command: Option<String>,
        #[serde(default)]
        workspace_path: Option<String>,
        #[serde(default)]
        tool_name: Option<String>,
        #[serde(default)]
        timeout_secs: Option<u64>,
        #[serde(default)]
        provider: Option<String>,
        #[serde(default)]
        session_id: Option<String>,
        #[serde(default)]
        approval_id: Option<String>,
    },
    CancelApproval {
        #[serde(default)]
        approval_id: Option<String>,
        #[serde(default)]
        session_id: Option<String>,
        #[serde(default)]
        reason: Option<String>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PipeResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<serde_json::Value>,
}

pub fn now_epoch_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

pub fn now_iso_utc() -> String {
    epoch_secs_to_iso(now_epoch_secs())
}

pub fn epoch_secs_to_iso(secs: i64) -> String {
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let hour = rem / 3_600;
    let minute = (rem % 3_600) / 60;
    let second = rem % 60;

    // Howard Hinnant civil-from-days algorithm
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if m <= 2 { 1 } else { 0 };
    format!("{year:04}-{m:02}-{d:02}T{hour:02}:{minute:02}:{second:02}Z")
}

pub fn iso_utc_to_epoch_secs(iso: &str) -> Option<i64> {
    let bytes = iso.as_bytes();
    if bytes.len() < 19 {
        return None;
    }
    let year: i64 = iso.get(0..4)?.parse().ok()?;
    let month: i64 = iso.get(5..7)?.parse().ok()?;
    let day: i64 = iso.get(8..10)?.parse().ok()?;
    let hour: i64 = iso.get(11..13)?.parse().ok()?;
    let minute: i64 = iso.get(14..16)?.parse().ok()?;
    let second: i64 = iso.get(17..19)?.parse().ok()?;

    // Howard Hinnant days-from-civil algorithm
    let y = year - if month <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * (month + if month > 2 { -3 } else { 9 }) + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    Some(days * 86_400 + hour * 3_600 + minute * 60 + second)
}
