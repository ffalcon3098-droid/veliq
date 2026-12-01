#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde_json::{json, Value};
use std::fs::OpenOptions;
use std::io::{self, BufRead, Read, Write};
use std::thread;
use std::time::Duration;

const PIPE_NAME: &str = r"\\.\pipe\veliq-agent-events";

#[cfg(windows)]
fn stdin_has_piped_data_or_eof() -> bool {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetStdHandle(nStdHandle: u32) -> isize;
        fn GetFileType(hFile: isize) -> u32;
        fn PeekNamedPipe(
            hNamedPipe: isize,
            lpBuffer: *mut u8,
            nBufferSize: u32,
            lpBytesRead: *mut u32,
            lpTotalBytesAvail: *mut u32,
            lpBytesLeftThisMessage: *mut u32,
        ) -> i32;
    }
    const STD_INPUT_HANDLE: u32 = (-10i32) as u32;
    const FILE_TYPE_PIPE: u32 = 0x0003;
    const FILE_TYPE_DISK: u32 = 0x0001;
    unsafe {
        let h = GetStdHandle(STD_INPUT_HANDLE);
        if h == 0 || h == -1 {
            return false;
        }
        let ftype = GetFileType(h);
        if ftype == FILE_TYPE_DISK {
            return true;
        }
        if ftype != FILE_TYPE_PIPE {
            return false;
        }
        let mut avail: u32 = 0;
        if PeekNamedPipe(
            h,
            std::ptr::null_mut(),
            0,
            std::ptr::null_mut(),
            &mut avail,
            std::ptr::null_mut(),
        ) != 0
        {
            return avail > 0;
        }
        false
    }
}

#[cfg(not(windows))]
fn stdin_has_piped_data_or_eof() -> bool {
    false
}

fn read_stdin_if_piped() -> Option<String> {
    if !stdin_has_piped_data_or_eof() {
        for _ in 0..50 {
            thread::sleep(Duration::from_millis(5));
            if stdin_has_piped_data_or_eof() {
                break;
            }
        }
        if !stdin_has_piped_data_or_eof() {
            return None;
        }
    }
    let mut buf = String::new();
    if io::stdin().lock().read_to_string(&mut buf).is_ok() {
        let trimmed = buf.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    None
}

fn send_pipe_message(payload: &Value) -> Option<Value> {
    let mut bytes = serde_json::to_vec(payload).ok()?;
    bytes.push(b'\n');

    for attempt in 0..4 {
        match OpenOptions::new().read(true).write(true).open(PIPE_NAME) {
            Ok(mut file) => {
                if file.write_all(&bytes).is_ok() {
                    let _ = file.flush();
                    let (tx, rx) = std::sync::mpsc::channel();
                    thread::spawn(move || {
                        let mut resp_buf = String::new();
                        let _ = file.read_to_string(&mut resp_buf);
                        let _ = tx.send(resp_buf);
                    });
                    let read_timeout_secs = if let Some(t) = payload.get("timeout_secs").and_then(|v| v.as_u64()) {
                        t.clamp(5, 300) + 5
                    } else if payload.get("await_decision").and_then(|v| v.as_bool()).unwrap_or(false) {
                        30
                    } else {
                        2
                    };
                    if let Ok(resp_buf) = rx.recv_timeout(Duration::from_secs(read_timeout_secs)) {
                        if let Ok(v) = serde_json::from_str::<Value>(resp_buf.trim()) {
                            return Some(v);
                        }
                        return Some(json!({ "ok": true }));
                    }
                    return None;
                }
            }
            Err(_) => {
                if attempt < 3 {
                    thread::sleep(Duration::from_millis(8));
                }
            }
        }
    }
    None
}

#[cfg(windows)]
fn attach_parent_console_if_needed() -> Option<std::fs::File> {
    #[link(name = "kernel32")]
    extern "system" {
        fn AttachConsole(dwProcessId: u32) -> i32;
        fn GetStdHandle(nStdHandle: u32) -> isize;
        fn GetFileType(hFile: isize) -> u32;
    }
    const ATTACH_PARENT_PROCESS: u32 = u32::MAX;
    const STD_OUTPUT_HANDLE: u32 = (-11i32) as u32;
    const FILE_TYPE_UNKNOWN: u32 = 0x0000;
    unsafe {
        let h = GetStdHandle(STD_OUTPUT_HANDLE);
        if h == 0 || h == -1 || GetFileType(h) == FILE_TYPE_UNKNOWN {
            let _ = AttachConsole(ATTACH_PARENT_PROCESS);
            return OpenOptions::new().write(true).open("CONOUT$").ok();
        }
    }
    None
}

#[cfg(not(windows))]
fn attach_parent_console_if_needed() -> Option<std::fs::File> {
    None
}

fn emit_cli_line(con: &mut Option<std::fs::File>, text: &str) {
    if let Some(f) = con.as_mut() {
        let _ = writeln!(f, "{text}");
    } else {
        println!("{text}");
    }
}

/// Lightweight stdio JSON-RPC 2.0 MCP server so AI agents can list, add, and complete veliq tasks.
fn run_mcp_stdio_server() {
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut out = stdout.lock();

    for line_res in stdin.lock().lines() {
        let Ok(line) = line_res else {
            break;
        };
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(req) = serde_json::from_str::<Value>(trimmed) else {
            continue;
        };

        let id = req.get("id").cloned();
        let method = req.get("method").and_then(|v| v.as_str()).unwrap_or("");

        let result: Option<Value> = match method {
            "initialize" => Some(json!({
                "protocolVersion": "2024-11-05",
                "capabilities": { "tools": {} },
                "serverInfo": { "name": "veliq-agent-mcp", "version": env!("CARGO_PKG_VERSION") }
            })),
            "notifications/initialized" => None,
            "tools/list" => Some(json!({
                "tools": [
                    {
                        "name": "veliq_list_tasks",
                        "description": "List tasks tracked in veliq. Agent Center, optionally filtered by workspacePath.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "workspacePath": { "type": "string" }
                            }
                        }
                    },
                    {
                        "name": "veliq_add_task",
                        "description": "Create a project task in veliq. Agent Center.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "workspacePath": { "type": "string" },
                                "title": { "type": "string" },
                                "provider": { "type": "string" }
                            },
                            "required": ["workspacePath", "title"]
                        }
                    },
                    {
                        "name": "veliq_complete_task",
                        "description": "Toggle completion status of a veliq task by taskId.",
                        "inputSchema": {
                            "type": "object",
                            "properties": { "taskId": { "type": "string" } },
                            "required": ["taskId"]
                        }
                    },
                    {
                        "name": "veliq_emit_status",
                        "description": "Report live AI agent status to veliq. Agent Center.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "provider": { "type": "string" },
                                "event": { "type": "string" },
                                "sessionId": { "type": "string" },
                                "workspacePath": { "type": "string" },
                                "taskTitle": { "type": "string" }
                            },
                            "required": ["provider", "event"]
                        }
                    }
                ]
            })),
            "tools/call" => {
                let tool = req["params"]["name"].as_str().unwrap_or("");
                let args = &req["params"]["arguments"];
                let pipe_req = match tool {
                    "veliq_list_tasks" => Some(json!({
                        "op": "task_list",
                        "workspace_path": args.get("workspacePath").and_then(|v| v.as_str())
                    })),
                    "veliq_add_task" => Some(json!({
                        "op": "task_add",
                        "workspace_path": args["workspacePath"].as_str().unwrap_or("General"),
                        "title": args["title"].as_str().unwrap_or("Untitled task"),
                        "source_provider": args.get("provider").and_then(|v| v.as_str())
                    })),
                    "veliq_complete_task" => Some(json!({
                        "op": "task_complete",
                        "task_id": args["taskId"].as_str().unwrap_or("")
                    })),
                    "veliq_emit_status" => Some(json!({
                        "op": "emit_raw",
                        "provider": args["provider"].as_str().unwrap_or("mcp"),
                        "raw": args
                    })),
                    _ => None,
                };
                match pipe_req {
                    None => Some(json!({
                        "isError": true,
                        "content": [{ "type": "text", "text": format!("Unknown MCP tool: {tool}") }]
                    })),
                    Some(req_payload) => match send_pipe_message(&req_payload) {
                        Some(v) => {
                            let is_err = !v.get("ok").and_then(|b| b.as_bool()).unwrap_or(true);
                            Some(json!({
                                "isError": is_err,
                                "content": [{ "type": "text", "text": serde_json::to_string_pretty(&v).unwrap_or_default() }]
                            }))
                        }
                        None => Some(json!({
                            "isError": true,
                            "content": [{ "type": "text", "text": "veliq. Named Pipe unavailable — ensure veliq. is running." }]
                        })),
                    },
                }
            }
            _ => Some(json!({})),
        };

        if let (Some(req_id), Some(res_val)) = (id, result) {
            let reply = json!({
                "jsonrpc": "2.0",
                "id": req_id,
                "result": res_val
            });
            let _ = writeln!(out, "{reply}");
            let _ = out.flush();
        }
    }
}

fn run_fetch_card() {
    let app_data = std::env::var_os("APPDATA")
        .map(std::path::PathBuf::from)
        .map(|p| p.join("com.veliq.dock"));
    let settings: Option<Value> = app_data
        .as_ref()
        .and_then(|dir| std::fs::read_to_string(dir.join("dock_settings.json")).ok())
        .and_then(|raw| serde_json::from_str(&raw).ok());

    let ping = send_pipe_message(&json!({ "op": "ping" }));
    let running = ping
        .as_ref()
        .and_then(|v| v.get("ok"))
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let tasks_resp = send_pipe_message(&json!({ "op": "task_list" }));
    let task_count = tasks_resp
        .as_ref()
        .and_then(|v| v.get("data"))
        .and_then(|d| d.as_array())
        .map(|a| a.len())
        .unwrap_or(0);

    let surface = settings
        .as_ref()
        .and_then(|s| s.get("studioSurface"))
        .and_then(|v| v.as_str())
        .unwrap_or("parchment");
    let theme = settings
        .as_ref()
        .and_then(|s| s.get("theme"))
        .and_then(|v| v.as_str())
        .unwrap_or("dark-glass");
    let accent = settings
        .as_ref()
        .and_then(|s| s.get("accentColor"))
        .and_then(|v| v.as_str())
        .unwrap_or("atelier-plum");
    let lang = settings
        .as_ref()
        .and_then(|s| s.get("language"))
        .and_then(|v| v.as_str())
        .unwrap_or("en");

    let trunc32 = |s: &str| -> String {
        let count = s.chars().count();
        if count <= 32 {
            s.to_string()
        } else {
            let mut out: String = s.chars().take(29).collect();
            out.push_str("...");
            out
        }
    };
    let host = std::env::var("COMPUTERNAME").unwrap_or_else(|_| "windows-host".into());
    let mut con = attach_parent_console_if_needed();
    let lines = [
        "╭──────────────────────────────────────────────╮".to_string(),
        "│  veliq. Atelier Status Card                  │".to_string(),
        "├──────────────────────────────────────────────┤".to_string(),
        format!("│  Host     : {:<32} │", trunc32(&host)),
        format!(
            "│  Daemon   : {:<32} │",
            if running { "online (named pipe)" } else { "offline" }
        ),
        format!("│  Surface  : {:<32} │", trunc32(surface)),
        format!("│  Dock     : {:<32} │", trunc32(theme)),
        format!("│  Accent   : {:<32} │", trunc32(accent)),
        format!("│  Language : {:<32} │", trunc32(lang)),
        format!("│  Tasks    : {:<32} │", task_count),
        "╰──────────────────────────────────────────────╯".to_string(),
    ];
    for line in lines {
        emit_cli_line(&mut con, &line);
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let cmd = args.first().map(String::as_str).unwrap_or("ping");

    if cmd == "mcp" {
        run_mcp_stdio_server();
        return;
    }
    if cmd == "fetch" {
        run_fetch_card();
        return;
    }

    let req: Option<Value> = match cmd {
        "ping" => Some(json!({ "op": "ping" })),
        "status" => match args.get(1).map(String::as_str) {
            None => Some(json!({ "op": "ping" })),
            Some("set") | Some("clear") => {
                let is_clear = args[1] == "clear";
                let state = if is_clear {
                    "clear".to_string()
                } else {
                    args.get(2)
                        .cloned()
                        .unwrap_or_else(|| "working".to_string())
                };
                let mut workspace = std::env::current_dir()
                    .ok()
                    .map(|p| p.to_string_lossy().to_string());
                let mut session_id: Option<String> = None;
                let mut label: Option<String> = None;
                let mut provider: Option<String> = None;

                let mut i = if is_clear { 2 } else { 3 };
                while i < args.len() {
                    match args[i].as_str() {
                        "--workspace" | "-w" if i + 1 < args.len() => {
                            workspace = Some(args[i + 1].clone());
                            i += 2;
                        }
                        "--session" | "-s" if i + 1 < args.len() => {
                            session_id = Some(args[i + 1].clone());
                            i += 2;
                        }
                        "--label" | "-l" | "--task" | "-t" if i + 1 < args.len() => {
                            label = Some(args[i + 1].clone());
                            i += 2;
                        }
                        "--provider" | "-p" if i + 1 < args.len() => {
                            provider = Some(args[i + 1].clone());
                            i += 2;
                        }
                        other if !other.starts_with('-') && label.is_none() => {
                            label = Some(other.to_string());
                            i += 1;
                        }
                        _ => {
                            i += 1;
                        }
                    }
                }
                Some(json!({
                    "op": "set_status",
                    "state": state,
                    "workspace_path": workspace,
                    "session_id": session_id,
                    "label": label,
                    "provider": provider
                }))
            }
            Some(direct_state) => {
                let workspace = std::env::current_dir()
                    .ok()
                    .map(|p| p.to_string_lossy().to_string());
                Some(json!({
                    "op": "set_status",
                    "state": direct_state,
                    "workspace_path": workspace
                }))
            }
        },
        "emit" => {
            let mut provider = "generic".to_string();
            let mut event_name: Option<String> = None;
            let mut session_id: Option<String> = None;
            let mut workspace: Option<String> = None;
            let mut task_title: Option<String> = None;
            let mut positional_json: Option<String> = None;

            let mut i = 1;
            while i < args.len() {
                match args[i].as_str() {
                    "--provider" | "-p" if i + 1 < args.len() => {
                        provider = args[i + 1].clone();
                        i += 2;
                    }
                    "--event" | "-e" if i + 1 < args.len() => {
                        event_name = Some(args[i + 1].clone());
                        i += 2;
                    }
                    "--session" | "-s" if i + 1 < args.len() => {
                        session_id = Some(args[i + 1].clone());
                        i += 2;
                    }
                    "--workspace" | "-w" if i + 1 < args.len() => {
                        workspace = Some(args[i + 1].clone());
                        i += 2;
                    }
                    "--task" | "-t" if i + 1 < args.len() => {
                        task_title = Some(args[i + 1].clone());
                        i += 2;
                    }
                    other => {
                        if other.trim_start().starts_with('{') {
                            positional_json = Some(other.to_string());
                        }
                        i += 1;
                    }
                }
            }

            let raw_input = if positional_json.is_some() {
                positional_json
            } else if event_name.is_none() {
                read_stdin_if_piped()
            } else {
                None
            };

            let mut raw = raw_input
                .and_then(|s| serde_json::from_str::<Value>(&s).ok())
                .unwrap_or_else(|| json!({}));

            if let Some(obj) = raw.as_object_mut() {
                if let Some(ev) = event_name {
                    obj.insert("hook_event_name".into(), Value::String(ev));
                }
                if let Some(sid) = session_id {
                    obj.insert("session_id".into(), Value::String(sid));
                }
                if let Some(ws) = workspace {
                    obj.insert("cwd".into(), Value::String(ws));
                }
                if let Some(tt) = task_title {
                    obj.insert("taskTitle".into(), Value::String(tt));
                }
            }

            let await_decision = provider == "claude-code"
                && raw
                    .get("hook_event_name")
                    .and_then(|v| v.as_str())
                    == Some("PermissionRequest");

            Some(json!({
                "op": "emit_raw",
                "provider": provider,
                "raw": raw,
                "await_decision": await_decision
            }))
        }
        "approve" => {
            let mut title = "Automation Approval".to_string();
            let mut command: Option<String> = None;
            let mut workspace: Option<String> = std::env::current_dir()
                .ok()
                .map(|p| p.to_string_lossy().to_string());
            let mut tool_name: Option<String> = None;
            let mut timeout_secs: u64 = 60;
            let mut i = 1;
            while i < args.len() {
                match args[i].as_str() {
                    "--title" | "-t" if i + 1 < args.len() => {
                        title = args[i + 1].clone();
                        i += 2;
                    }
                    "--command" | "-c" if i + 1 < args.len() => {
                        command = Some(args[i + 1].clone());
                        i += 2;
                    }
                    "--workspace" | "-w" if i + 1 < args.len() => {
                        workspace = Some(args[i + 1].clone());
                        i += 2;
                    }
                    "--tool" if i + 1 < args.len() => {
                        tool_name = Some(args[i + 1].clone());
                        i += 2;
                    }
                    "--timeout" if i + 1 < args.len() => {
                        if let Ok(sec) = args[i + 1].parse::<u64>() {
                            timeout_secs = sec;
                        }
                        i += 2;
                    }
                    other => {
                        if command.is_none() {
                            command = Some(other.to_string());
                        }
                        i += 1;
                    }
                }
            }
            Some(json!({
                "op": "request_approval",
                "title": title,
                "command": command,
                "workspace_path": workspace,
                "tool_name": tool_name,
                "timeout_secs": timeout_secs
            }))
        }
        "task" => match args.get(1).map(String::as_str) {
            Some("list") => Some(json!({
                "op": "task_list",
                "workspace_path": args.get(2).cloned()
            })),
            Some("add") if args.len() >= 4 => Some(json!({
                "op": "task_add",
                "workspace_path": args[2],
                "title": args[3],
                "source_provider": args.get(4).cloned()
            })),
            Some("done") if args.len() >= 3 => Some(json!({
                "op": "task_complete",
                "task_id": args[2]
            })),
            _ => None,
        },
        _ => None,
    };

    let pipe_resp = req.as_ref().and_then(send_pipe_message);
    if cmd == "approve" {
        let mut con = attach_parent_console_if_needed();
        match pipe_resp {
            Some(r) => {
                emit_cli_line(&mut con, &r.to_string());
                let approved = r
                    .get("data")
                    .and_then(|d| d.get("approved"))
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                if !approved {
                    std::process::exit(1);
                }
            }
            None => {
                emit_cli_line(
                    &mut con,
                    &json!({ "ok": false, "approved": false, "message": "veliq pipe unavailable" }).to_string(),
                );
                std::process::exit(1);
            }
        }
        return;
    }
    if cmd == "ping" || cmd == "status" || cmd == "task" {
        let mut con = attach_parent_console_if_needed();
        match pipe_resp {
            Some(r) => emit_cli_line(&mut con, &r.to_string()),
            None => emit_cli_line(&mut con, &json!({ "ok": false, "message": "veliq pipe unavailable" }).to_string()),
        }
        return;
    }

    if cmd == "emit" {
        if let Some(behavior) = pipe_resp
            .as_ref()
            .and_then(|r| r.get("data"))
            .and_then(|d| d.get("behavior"))
            .and_then(|b| b.as_str())
        {
            println!(
                "{}",
                json!({
                    "hookSpecificOutput": {
                        "hookEventName": "PermissionRequest",
                        "decision": { "behavior": behavior }
                    }
                })
            );
            return;
        }
    }

    // Hook hosts (Antigravity, Claude Code, Cursor, Gemini CLI) expect valid JSON stdout on exit 0.
    println!("{{}}");
}
