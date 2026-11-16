#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde_json::{json, Value};
use std::fs::OpenOptions;
use std::io::{self, Read, Write};
use std::thread;
use std::time::Duration;

const PIPE_NAME: &str = r"\\.\pipe\veliq-agent-events";

#[cfg(windows)]
fn stdin_has_piped_data_or_eof() -> bool {
    // Only read stdin when invoked from a real pipe that actually has buffered input
    // or is not an unclosed parent console/script handle waiting indefinitely.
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
        if PeekNamedPipe(h, std::ptr::null_mut(), 0, std::ptr::null_mut(), &mut avail, std::ptr::null_mut()) != 0 {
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
        thread::sleep(Duration::from_millis(10));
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
                    let mut resp_buf = String::new();
                    let _ = file.read_to_string(&mut resp_buf);
                    if let Ok(v) = serde_json::from_str::<Value>(resp_buf.trim()) {
                        return Some(v);
                    }
                    return Some(json!({ "ok": true }));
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

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let cmd = args.first().map(String::as_str).unwrap_or("ping");

    let req: Option<Value> = match cmd {
        "ping" => Some(json!({ "op": "ping" })),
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

            Some(json!({
                "op": "emit_raw",
                "provider": provider,
                "raw": raw
            }))
        }
        "task" => match args.get(1).map(String::as_str) {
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
    if cmd == "ping" {
        if let Some(r) = pipe_resp {
            println!("{r}");
            return;
        }
    }

    // Hook hosts (Antigravity, Claude Code, Cursor, Gemini CLI) expect valid JSON stdout on exit 0.
    println!("{{}}");
}
