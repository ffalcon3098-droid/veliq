use crate::agents::model::{
    now_iso_utc, AgentEvent, AgentEventType, AgentStatus, ProviderCapabilities, StatusConfidence,
};
use serde_json::Value;
use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};

static EVENT_SEQ: AtomicU64 = AtomicU64::new(1);

fn next_event_id(provider: &str) -> String {
    let seq = EVENT_SEQ.fetch_add(1, Ordering::Relaxed);
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    format!("{provider}-{nanos}-{seq}")
}

fn pick_str<'a>(val: &'a Value, keys: &[&str]) -> Option<&'a str> {
    for k in keys {
        if let Some(s) = val.get(*k).and_then(|v| v.as_str()) {
            let trimmed = s.trim();
            if !trimmed.is_empty() {
                return Some(trimmed);
            }
        }
    }
    None
}

fn extract_workspace(raw: &Value) -> Option<String> {
    if let Some(s) = pick_str(
        raw,
        &["workspacePath", "workspace_path", "cwd", "projectPath", "workdir"],
    ) {
        return Some(s.to_string());
    }
    for arr_key in ["workspacePaths", "workspace_roots", "workspaceFolders"] {
        if let Some(first) = raw
            .get(arr_key)
            .and_then(|v| v.as_array())
            .and_then(|a| a.first())
            .and_then(|v| v.as_str())
        {
            if !first.trim().is_empty() {
                return Some(first.trim().to_string());
            }
        }
    }
    None
}

pub fn project_id_from_workspace(path: &str) -> String {
    let norm = path.trim().replace('\\', "/").trim_end_matches('/').to_lowercase();
    let mut hash: u64 = 0xcbf29ce484222325;
    for b in norm.as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("proj-{hash:016x}")
}

pub fn project_name_from_workspace(path: &str) -> String {
    Path::new(path.trim().trim_end_matches(['\\', '/']))
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| path.to_string())
}

fn sanitize_task_label(raw_label: Option<&str>, fallback: &str) -> Option<String> {
    let s = raw_label?.trim();
    if s.is_empty() {
        return Some(fallback.to_string());
    }
    // Never retain huge prompt blobs; keep concise tool/step label <= 80 chars.
    let single_line = s.lines().next().unwrap_or(fallback).trim();
    if single_line.chars().count() > 80 {
        let truncated: String = single_line.chars().take(77).collect();
        Some(format!("{truncated}..."))
    } else {
        Some(single_line.to_string())
    }
}

/// Extracts a short, secret-redacted target summary strictly for permission confirmation UI.
pub fn extract_sanitized_approval_summary(raw: &Value, tool_name: Option<&str>) -> String {
    let tool = tool_name.unwrap_or("action");
    let params = raw.get("params").unwrap_or(raw);
    let input = raw.get("tool_input").or_else(|| params.get("tool_input"));

    let raw_detail = input
        .and_then(|v| {
            pick_str(
                v,
                &["command", "CommandLine", "file_path", "path", "TargetFile", "url"],
            )
        })
        .or_else(|| pick_str(params, &["command", "justification", "file_path"]));

    let Some(detail) = raw_detail else {
        return format!("Approve {tool}");
    };
    let single_line = detail.lines().next().unwrap_or("").trim();
    // Redact common secret/token assignment forms before surfacing to confirmation UI
    let redacted = if single_line.contains("Bearer ")
        || single_line.contains("TOKEN=")
        || single_line.contains("KEY=")
        || single_line.contains("SECRET=")
        || single_line.contains("PASSWORD=")
    {
        "[command/input contains redacted credentials]"
    } else {
        single_line
    };
    let short: String = redacted.chars().take(84).collect();
    if short.is_empty() {
        format!("Approve {tool}")
    } else {
        format!("{tool}: {short}")
    }
}

/// Declares documented, non-simulated integration capabilities for each AI provider.
pub fn capabilities_for_provider(provider: &str) -> ProviderCapabilities {
    match provider.trim().to_ascii_lowercase().as_str() {
        "claude-code" | "claude" => ProviderCapabilities {
            session_discovery: true,
            activity_tracking: true,
            tool_events: true,
            approval_detection: true,
            remote_approval: true,
            completion_detection: true,
            error_reporting: true,
            project_identification: true,
            task_submission: false,
            cancellation: false,
            focus_desktop_app: true,
            mechanism: "Claude Code Lifecycle & PermissionRequest decision hooks".into(),
        },
        "antigravity" => ProviderCapabilities {
            session_discovery: true,
            activity_tracking: true,
            tool_events: true,
            approval_detection: false,
            remote_approval: false,
            completion_detection: true,
            error_reporting: true,
            project_identification: true,
            task_submission: true,
            cancellation: false,
            focus_desktop_app: true,
            mechanism: "Antigravity lifecycle hooks + dockctl MCP task server".into(),
        },
        "cursor" => ProviderCapabilities {
            session_discovery: true,
            activity_tracking: true,
            tool_events: true,
            approval_detection: false,
            remote_approval: false,
            completion_detection: true,
            error_reporting: true,
            project_identification: true,
            task_submission: false,
            cancellation: false,
            focus_desktop_app: true,
            mechanism: "Cursor Agent hooks (~/.cursor/hooks.json)".into(),
        },
        "gemini-cli" | "gemini" => ProviderCapabilities {
            session_discovery: true,
            activity_tracking: true,
            tool_events: true,
            approval_detection: true,
            remote_approval: false,
            completion_detection: true,
            error_reporting: true,
            project_identification: true,
            task_submission: false,
            cancellation: false,
            focus_desktop_app: true,
            mechanism: "Gemini CLI hooks (Notification alert; terminal approval required)".into(),
        },
        "codex-app-server" => ProviderCapabilities {
            session_discovery: true,
            activity_tracking: true,
            tool_events: true,
            approval_detection: true,
            remote_approval: true,
            completion_detection: true,
            error_reporting: true,
            project_identification: true,
            task_submission: true,
            cancellation: true,
            focus_desktop_app: true,
            mechanism: "Managed Codex App Server JSON-RPC stream".into(),
        },
        "codex" | "codex-cli" => ProviderCapabilities {
            session_discovery: false,
            activity_tracking: false,
            tool_events: false,
            approval_detection: false,
            remote_approval: false,
            completion_detection: true,
            error_reporting: false,
            project_identification: true,
            task_submission: false,
            cancellation: false,
            focus_desktop_app: true,
            mechanism: "Codex CLI notify (turn completion only; read-only)".into(),
        },
        "freeforge" => ProviderCapabilities {
            session_discovery: true,
            activity_tracking: true,
            tool_events: true,
            approval_detection: true,
            remote_approval: true,
            completion_detection: true,
            error_reporting: true,
            project_identification: true,
            task_submission: true,
            cancellation: true,
            focus_desktop_app: true,
            mechanism: "FreeForge direct extension IPC".into(),
        },
        "picocode" | "picostudio" => ProviderCapabilities {
            session_discovery: true,
            activity_tracking: true,
            tool_events: true,
            approval_detection: true,
            remote_approval: true,
            completion_detection: true,
            error_reporting: true,
            project_identification: true,
            task_submission: true,
            cancellation: true,
            focus_desktop_app: true,
            mechanism: "VELIQ Named Pipe bridge (RequestApproval + CancelApproval)".into(),
        },
        "grok" => ProviderCapabilities {
            session_discovery: true,
            activity_tracking: true,
            tool_events: false,
            approval_detection: false,
            remote_approval: false,
            completion_detection: false,
            error_reporting: false,
            project_identification: true,
            task_submission: false,
            cancellation: false,
            focus_desktop_app: true,
            mechanism: "Grok active_sessions.json & live Windows process monitor".into(),
        },
        _ => ProviderCapabilities {
            session_discovery: true,
            activity_tracking: true,
            tool_events: true,
            approval_detection: false,
            remote_approval: false,
            completion_detection: true,
            error_reporting: true,
            project_identification: true,
            task_submission: false,
            cancellation: false,
            focus_desktop_app: true,
            mechanism: "Generic dockctl event bridge (monitoring only)".into(),
        },
    }
}

/// Computes the confirmed/inferred status transition from a normalized `AgentEventType`.
pub fn status_transition(
    event_type: AgentEventType,
    current_status: Option<AgentStatus>,
) -> (AgentStatus, StatusConfidence) {
    match event_type {
        AgentEventType::TurnStarted | AgentEventType::ToolStarted => {
            (AgentStatus::Working, StatusConfidence::Confirmed)
        }
        AgentEventType::ToolFinished => (AgentStatus::Working, StatusConfidence::Inferred),
        AgentEventType::ApprovalRequested => {
            (AgentStatus::NeedsApproval, StatusConfidence::Confirmed)
        }
        AgentEventType::TurnFinished => (AgentStatus::Done, StatusConfidence::Confirmed),
        AgentEventType::SessionStarted | AgentEventType::SessionEnded => {
            (AgentStatus::Idle, StatusConfidence::Confirmed)
        }
        AgentEventType::Error => (AgentStatus::Error, StatusConfidence::Confirmed),
        AgentEventType::Heartbeat => match current_status {
            Some(st) if st != AgentStatus::Disconnected => (st, StatusConfidence::Inferred),
            _ => (AgentStatus::Idle, StatusConfidence::Inferred),
        },
    }
}

/// Normalizes provider-specific JSON hook/CLI payloads into a unified `AgentEvent`.
/// Sensitive fields (`prompt`, `lastUserInput`, `tool_input`, `tool_response`) are intentionally ignored.
pub fn normalize_raw_payload(provider_hint: &str, raw: Value) -> Result<AgentEvent, String> {
    if let Ok(mut direct) = serde_json::from_value::<AgentEvent>(raw.clone()) {
        if direct.provider.trim().is_empty() {
            direct.provider = provider_hint.to_string();
        }
        if direct.event_id.trim().is_empty() {
            direct.event_id = next_event_id(&direct.provider);
        }
        if direct.timestamp.trim().is_empty() {
            direct.timestamp = now_iso_utc();
        }
        if direct.project_id.is_none() {
            if let Some(ws) = &direct.workspace_path {
                direct.project_id = Some(project_id_from_workspace(ws));
            }
        }
        return Ok(direct);
    }

    let provider = pick_str(&raw, &["provider"])
        .unwrap_or(provider_hint)
        .trim()
        .to_lowercase();

    let hook_name = pick_str(
        &raw,
        &[
            "hook_event_name",
            "hookEventName",
            "event",
            "type",
            "method",
        ],
    )
    .unwrap_or("heartbeat");

    let params_val = raw.get("params").unwrap_or(&raw);
    let workspace_path = extract_workspace(&raw).or_else(|| extract_workspace(params_val));
    let project_id = pick_str(&raw, &["projectId", "project_id"])
        .or_else(|| pick_str(params_val, &["projectId", "project_id"]))
        .map(str::to_string)
        .or_else(|| workspace_path.as_deref().map(project_id_from_workspace));

    let session_id = pick_str(
        &raw,
        &[
            "session_id",
            "sessionId",
            "conversationId",
            "conversation_id",
            "thread-id",
            "threadId",
        ],
    )
    .or_else(|| pick_str(params_val, &["threadId", "sessionId", "session_id"]))
    .map(str::to_string)
    .or_else(|| {
        project_id
            .as_ref()
            .map(|pid| format!("{provider}-{pid}"))
    })
    .unwrap_or_else(|| format!("{provider}-default"));

    let tool_name = pick_str(&raw, &["tool_name", "toolName", "stepType"])
        .or_else(|| pick_str(params_val, &["toolName", "tool_name", "itemType"]));
    let explicit_task = pick_str(&raw, &["taskTitle", "task_title", "title", "statusText"])
        .or_else(|| pick_str(params_val, &["justification", "title"]));
    let notif_type = pick_str(&raw, &["notification_type", "notificationType"]);

    let (event_type, default_label) = match provider.as_str() {
        "claude-code" | "claude" => map_claude_event(hook_name, notif_type, tool_name),
        "antigravity" => map_antigravity_event(hook_name, tool_name),
        "cursor" => map_cursor_event(hook_name, tool_name),
        "gemini-cli" | "gemini" => map_gemini_event(hook_name, notif_type, tool_name),
        "codex" | "codex-cli" | "codex-app-server" => map_codex_event(hook_name, tool_name),
        _ => map_generic_event(hook_name, tool_name),
    };

    let task_title = sanitize_task_label(explicit_task.or(default_label.as_deref()), &provider);

    let mut metadata = HashMap::new();
    if let Some(model) = pick_str(&raw, &["model", "modelName"]) {
        metadata.insert("model".to_string(), Value::String(model.to_string()));
    }
    if let Some(tool) = tool_name {
        metadata.insert("toolName".to_string(), Value::String(tool.to_string()));
    }
    if event_type == AgentEventType::ApprovalRequested {
        let approval_summary = extract_sanitized_approval_summary(&raw, tool_name);
        metadata.insert(
            "approvalSummary".to_string(),
            Value::String(approval_summary),
        );
    }
    metadata.insert(
        "rawEvent".to_string(),
        Value::String(hook_name.to_string()),
    );

    Ok(AgentEvent {
        event_id: next_event_id(&provider),
        provider,
        session_id,
        project_id,
        workspace_path,
        event_type,
        timestamp: now_iso_utc(),
        task_title,
        metadata,
    })
}

fn map_claude_event(
    hook_name: &str,
    notif_type: Option<&str>,
    tool_name: Option<&str>,
) -> (AgentEventType, Option<String>) {
    match hook_name {
        "SessionStart" => (AgentEventType::SessionStarted, Some("Session active".into())),
        "PreToolUse" => (
            AgentEventType::ToolStarted,
            Some(format!("Running {}", tool_name.unwrap_or("tool"))),
        ),
        "PostToolUse" => (
            AgentEventType::ToolFinished,
            Some(format!("Finished {}", tool_name.unwrap_or("tool"))),
        ),
        "PostToolUseFailure" => (
            AgentEventType::Error,
            Some(format!("Tool failed: {}", tool_name.unwrap_or("tool"))),
        ),
        "PermissionRequest" => (
            AgentEventType::ApprovalRequested,
            Some(format!("Approve {}", tool_name.unwrap_or("action"))),
        ),
        "Notification" => {
            if matches!(
                notif_type,
                Some("permission_prompt" | "elicitation_dialog")
            ) {
                (
                    AgentEventType::ApprovalRequested,
                    Some("Waiting for your input".into()),
                )
            } else {
                (AgentEventType::Heartbeat, Some("Notification".into()))
            }
        }
        "Stop" | "SubagentStop" => (AgentEventType::TurnFinished, Some("Turn completed".into())),
        "SessionEnd" => (AgentEventType::SessionEnded, Some("Session ended".into())),
        _ => map_generic_event(hook_name, tool_name),
    }
}

fn map_antigravity_event(hook_name: &str, tool_name: Option<&str>) -> (AgentEventType, Option<String>) {
    match hook_name {
        "SessionStart" => (AgentEventType::SessionStarted, Some("Session active".into())),
        "PreInvocation" => (AgentEventType::TurnStarted, Some("Thinking & planning".into())),
        "PreToolUse" => (
            AgentEventType::ToolStarted,
            Some(format!("Using {}", tool_name.unwrap_or("tool"))),
        ),
        "PostToolUse" => (
            AgentEventType::ToolFinished,
            Some(format!("Completed {}", tool_name.unwrap_or("tool"))),
        ),
        "PostInvocation" => (AgentEventType::TurnStarted, Some("Continuing turn".into())),
        "Stop" => (AgentEventType::TurnFinished, Some("Turn completed".into())),
        "SessionEnd" => (AgentEventType::SessionEnded, Some("Session ended".into())),
        _ => map_generic_event(hook_name, tool_name),
    }
}

fn map_cursor_event(hook_name: &str, tool_name: Option<&str>) -> (AgentEventType, Option<String>) {
    match hook_name {
        "sessionStart" => (AgentEventType::SessionStarted, Some("Session active".into())),
        "beforeSubmitPrompt" => (AgentEventType::TurnStarted, Some("Processing prompt".into())),
        "preToolUse" | "beforeShellExecution" | "beforeMCPExecution" => (
            AgentEventType::ToolStarted,
            Some(format!("Running {}", tool_name.unwrap_or("tool"))),
        ),
        "postToolUse" | "afterShellExecution" | "afterMCPExecution" => (
            AgentEventType::ToolFinished,
            Some(format!("Completed {}", tool_name.unwrap_or("tool"))),
        ),
        "stop" => (AgentEventType::TurnFinished, Some("Agent finished".into())),
        "sessionEnd" => (AgentEventType::SessionEnded, Some("Session ended".into())),
        _ => map_generic_event(hook_name, tool_name),
    }
}

fn map_gemini_event(
    hook_name: &str,
    notif_type: Option<&str>,
    tool_name: Option<&str>,
) -> (AgentEventType, Option<String>) {
    match hook_name {
        "SessionStart" => (AgentEventType::SessionStarted, Some("Session active".into())),
        "BeforeAgent" => (AgentEventType::TurnStarted, Some("Running agent turn".into())),
        "AfterAgent" => (AgentEventType::TurnFinished, Some("Turn completed".into())),
        "BeforeTool" => (
            AgentEventType::ToolStarted,
            Some(format!("Running {}", tool_name.unwrap_or("tool"))),
        ),
        "AfterTool" => (
            AgentEventType::ToolFinished,
            Some(format!("Completed {}", tool_name.unwrap_or("tool"))),
        ),
        "Notification" => {
            if notif_type == Some("ToolPermission") {
                (
                    AgentEventType::ApprovalRequested,
                    Some("Tool permission needed".into()),
                )
            } else {
                (AgentEventType::Heartbeat, Some("Notification".into()))
            }
        }
        "SessionEnd" => (AgentEventType::SessionEnded, Some("Session ended".into())),
        _ => map_generic_event(hook_name, tool_name),
    }
}

fn map_codex_event(hook_name: &str, tool_name: Option<&str>) -> (AgentEventType, Option<String>) {
    match hook_name {
        // Codex CLI `notify` emits `agent-turn-complete` without tool/approval granularity.
        "agent-turn-complete" | "turn/completed" => {
            (AgentEventType::TurnFinished, Some("Codex turn completed".into()))
        }
        "turn/started" => (AgentEventType::TurnStarted, Some("Codex turn running".into())),
        "turn/cancelled" | "turn/interrupted" => {
            (AgentEventType::SessionEnded, Some("Codex turn cancelled".into()))
        }
        "item/commandExecution/requestApproval" | "item/fileEdit/requestApproval" => (
            AgentEventType::ApprovalRequested,
            Some(format!("Codex approval: {}", tool_name.unwrap_or("action"))),
        ),
        "item/started" => (
            AgentEventType::ToolStarted,
            Some(format!("Codex {}", tool_name.unwrap_or("step"))),
        ),
        "item/completed" => (
            AgentEventType::ToolFinished,
            Some(format!("Codex {}", tool_name.unwrap_or("step"))),
        ),
        _ => map_generic_event(hook_name, tool_name),
    }
}

fn map_generic_event(hook_name: &str, tool_name: Option<&str>) -> (AgentEventType, Option<String>) {
    match hook_name.to_lowercase().as_str() {
        "session_started" => (AgentEventType::SessionStarted, Some("Session active".into())),
        "turn_started" | "working" => (AgentEventType::TurnStarted, Some("Working".into())),
        "tool_started" => (
            AgentEventType::ToolStarted,
            Some(format!("Running {}", tool_name.unwrap_or("tool"))),
        ),
        "tool_finished" => (
            AgentEventType::ToolFinished,
            Some(format!("Completed {}", tool_name.unwrap_or("tool"))),
        ),
        "approval_requested" | "needs_approval" => (
            AgentEventType::ApprovalRequested,
            Some("Needs approval".into()),
        ),
        "turn_finished" | "done" => (AgentEventType::TurnFinished, Some("Completed".into())),
        "session_ended" | "idle" => (AgentEventType::SessionEnded, Some("Idle".into())),
        "error" => (AgentEventType::Error, Some("Error occurred".into())),
        _ => (AgentEventType::Heartbeat, None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn normalizes_claude_permission_and_strips_prompts() {
        let ev = normalize_raw_payload(
            "claude-code",
            json!({
                "hook_event_name": "PermissionRequest",
                "session_id": "cl-123",
                "cwd": "C:\\Projects\\YOLIQ",
                "tool_name": "Bash",
                "tool_input": { "command": "rm -rf secret" }
            }),
        )
        .unwrap();
        assert_eq!(ev.provider, "claude-code");
        assert_eq!(ev.session_id, "cl-123");
        assert_eq!(ev.event_type, AgentEventType::ApprovalRequested);
        assert_eq!(ev.task_title.as_deref(), Some("Approve Bash"));
        assert!(!ev.metadata.contains_key("tool_input"));
    }

    #[test]
    fn normalizes_antigravity_camelcase_payload() {
        let ev = normalize_raw_payload(
            "antigravity",
            json!({
                "conversationId": "agy-42",
                "workspacePaths": ["C:\\dev\\veliq"],
                "hookEventName": "PreToolUse",
                "toolName": "run_command",
                "lastUserInput": "secret prompt must not persist"
            }),
        )
        .unwrap();
        assert_eq!(ev.session_id, "agy-42");
        assert_eq!(ev.workspace_path.as_deref(), Some("C:\\dev\\veliq"));
        assert_eq!(ev.event_type, AgentEventType::ToolStarted);
        assert_eq!(
            status_transition(ev.event_type, None),
            (AgentStatus::Working, StatusConfidence::Confirmed)
        );
    }

    #[test]
    fn codex_notify_never_fakes_approval() {
        let ev = normalize_raw_payload(
            "codex",
            json!({
                "type": "agent-turn-complete",
                "thread-id": "cdx-99",
                "cwd": "C:\\dev\\veliq"
            }),
        )
        .unwrap();
        assert_eq!(ev.event_type, AgentEventType::TurnFinished);
        assert_eq!(
            status_transition(ev.event_type, None),
            (AgentStatus::Done, StatusConfidence::Confirmed)
        );
        let cli_caps = capabilities_for_provider("codex");
        assert!(!cli_caps.approval_detection);
        assert!(!cli_caps.remote_approval);
        assert!(!cli_caps.cancellation);

        let claude_caps = capabilities_for_provider("claude-code");
        assert!(claude_caps.approval_detection);
        assert!(claude_caps.remote_approval);

        // Managed Codex App Server JSON-RPC requestApproval + nested params
        let app_srv = normalize_raw_payload(
            "codex-app-server",
            json!({
                "id": 42,
                "method": "item/commandExecution/requestApproval",
                "params": {
                    "threadId": "thr-1",
                    "workdir": "C:\\dev\\veliq",
                    "justification": "Run test suite"
                }
            }),
        )
        .unwrap();
        assert_eq!(app_srv.event_type, AgentEventType::ApprovalRequested);
        assert_eq!(app_srv.session_id, "thr-1");
        assert_eq!(app_srv.workspace_path.as_deref(), Some("C:\\dev\\veliq"));
    }
}
