use serde::Serialize;
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::Command;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCliTool {
    pub id: String,
    pub name: String,
    pub description: String,
    pub binary: String,
    pub install_hint: String,
    pub installed: bool,
}

struct AiCliSpec {
    id: &'static str,
    name: &'static str,
    description: &'static str,
    binary: &'static str,
    install_cmd: &'static str,
}

const AI_CLI_SPECS: &[AiCliSpec] = &[
    AiCliSpec {
        id: "claude",
        name: "Claude Code",
        description: "Anthropic agentic terminal coding CLI",
        binary: "claude",
        install_cmd: "npm install -g @anthropic-ai/claude-code",
    },
    AiCliSpec {
        id: "codex",
        name: "Codex CLI",
        description: "OpenAI terminal coding agent",
        binary: "codex",
        install_cmd: "npm install -g @openai/codex",
    },
    AiCliSpec {
        id: "gemini",
        name: "Gemini CLI",
        description: "Google Gemini agentic terminal CLI",
        binary: "gemini",
        install_cmd: "npm install -g @google/gemini-cli",
    },
    AiCliSpec {
        id: "opencode",
        name: "OpenCode",
        description: "Open-source multi-provider TUI coding agent",
        binary: "opencode",
        install_cmd: "npm install -g opencode-ai",
    },
    AiCliSpec {
        id: "aider",
        name: "Aider",
        description: "Git-native AI pair programmer in terminal",
        binary: "aider",
        install_cmd: "pip install -U aider-chat",
    },
    AiCliSpec {
        id: "ollama",
        name: "Ollama",
        description: "Local LLM runtime (Llama, Qwen, DeepSeek)",
        binary: "ollama",
        install_cmd: "winget install --id Ollama.Ollama -e --accept-source-agreements --accept-package-agreements",
    },
];

fn binary_on_path(bin: &str) -> bool {
    Command::new("where.exe")
        .arg(bin)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

pub fn list_ai_cli_tools() -> Vec<AiCliTool> {
    AI_CLI_SPECS
        .iter()
        .map(|s| AiCliTool {
            id: s.id.to_string(),
            name: s.name.to_string(),
            description: s.description.to_string(),
            binary: s.binary.to_string(),
            install_hint: s.install_cmd.to_string(),
            installed: binary_on_path(s.binary),
        })
        .collect()
}

pub fn install_ai_cli_tool(id: &str) -> Result<String, String> {
    let spec = AI_CLI_SPECS
        .iter()
        .find(|s| s.id == id)
        .ok_or_else(|| format!("Unknown AI CLI tool: {id}"))?;

    let ps_cmd = format!(
        "Write-Host 'Installing {}...' -ForegroundColor Cyan; {}; Write-Host ''; Write-Host 'Done. Press any key to close.' -ForegroundColor Green; $null = $Host.UI.RawUI.ReadKey('NoEcho,IncludeKeyDown')",
        spec.name, spec.install_cmd
    );

    if binary_on_path("wt.exe") {
        Command::new("wt.exe")
            .args(["new-tab", "--title", &format!("Install {}", spec.name), "powershell.exe", "-NoProfile", "-Command", &ps_cmd])
            .spawn()
            .map_err(|e| format!("Failed to launch Windows Terminal: {e}"))?;
    } else {
        Command::new("powershell.exe")
            .args(["-NoProfile", "-NoExit", "-Command", &ps_cmd])
            .spawn()
            .map_err(|e| format!("Failed to launch PowerShell: {e}"))?;
    }

    Ok(format!("Launched installer for {}.", spec.name))
}

/// Omarchy `tdl` / `tsl` equivalent for Windows:
/// Launches Editor (VS Code / Cursor) + Windows Terminal single or multi-pane AI Agent Swarm.
pub fn launch_ai_dev_layout(
    project_path: &str,
    editor: &str,
    agent_id: &str,
    swarm_panes: u8,
) -> Result<String, String> {
    let resolved_dir = {
        let trimmed = project_path.trim();
        if !trimmed.is_empty() && Path::new(trimmed).is_dir() {
            trimmed.to_string()
        } else {
            std::env::var("USERPROFILE").unwrap_or_else(|_| "C:\\".to_string())
        }
    };

    let agent_cmd: Option<&'static str> = match agent_id {
        "claude" => Some("claude"),
        "codex" => Some("codex"),
        "gemini" => Some("gemini"),
        "opencode" => Some("opencode"),
        "aider" => Some("aider"),
        "ollama" => Some("ollama list"),
        "shell" | "" => None,
        _ => return Err(format!("Unsupported agent identifier: {agent_id}")),
    };

    // Launch chosen editor first if requested
    match editor {
        "code" => {
            let _ = Command::new("cmd.exe")
                .args(["/C", "start", "", "code", &resolved_dir])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn();
        }
        "cursor" => {
            let _ = Command::new("cmd.exe")
                .args(["/C", "start", "", "cursor", &resolved_dir])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn();
        }
        "none" | "" => {}
        _ => return Err(format!("Unsupported editor: {editor}")),
    }

    let shell_exe = if binary_on_path("pwsh.exe") {
        "pwsh.exe"
    } else {
        "powershell.exe"
    };

    let pane_args = |cmd: Option<&str>| -> Vec<String> {
        if let Some(c) = cmd {
            vec![
                shell_exe.to_string(),
                "-NoLogo".to_string(),
                "-NoExit".to_string(),
                "-Command".to_string(),
                c.to_string(),
            ]
        } else {
            vec![shell_exe.to_string(), "-NoLogo".to_string()]
        }
    };

    let panes = swarm_panes.clamp(1, 4);

    if binary_on_path("wt.exe") {
        let mut args: Vec<String> = vec![
            "-w".to_string(),
            "new".to_string(),
            "new-tab".to_string(),
            "-d".to_string(),
            resolved_dir.clone(),
            "--title".to_string(),
            if panes > 1 {
                format!("Swarm ×{panes}")
            } else {
                agent_cmd.unwrap_or("Dev Shell").to_string()
            },
        ];
        args.extend(pane_args(agent_cmd));

        if panes == 2 {
            args.push(";".to_string());
            args.extend([
                "split-pane".to_string(),
                "-V".to_string(),
                "-d".to_string(),
                resolved_dir.clone(),
            ]);
            args.extend(pane_args(agent_cmd));
        } else if panes >= 3 {
            // 2x2 Swarm Grid inside Windows Terminal
            args.push(";".to_string());
            args.extend([
                "split-pane".to_string(),
                "-V".to_string(),
                "-d".to_string(),
                resolved_dir.clone(),
            ]);
            args.extend(pane_args(agent_cmd));

            args.push(";".to_string());
            args.extend([
                "split-pane".to_string(),
                "-H".to_string(),
                "-d".to_string(),
                resolved_dir.clone(),
            ]);
            args.extend(pane_args(None));

            if panes >= 4 {
                args.push(";".to_string());
                args.extend(["move-focus".to_string(), "left".to_string()]);
                args.push(";".to_string());
                args.extend([
                    "split-pane".to_string(),
                    "-H".to_string(),
                    "-d".to_string(),
                    resolved_dir.clone(),
                ]);
                args.extend(pane_args(None));
            }
        }

        Command::new("wt.exe")
            .args(&args)
            .spawn()
            .map_err(|e| format!("Failed to launch Windows Terminal layout: {e}"))?;
    } else {
        Command::new(shell_exe)
            .current_dir(&resolved_dir)
            .args(&pane_args(agent_cmd)[1..])
            .spawn()
            .map_err(|e| format!("Failed to launch shell: {e}"))?;
    }

    Ok(format!(
        "Launched {} layout in {}",
        if panes > 1 {
            format!("Swarm ×{panes}")
        } else {
            agent_cmd.unwrap_or("Dev").to_string()
        },
        resolved_dir
    ))
}
