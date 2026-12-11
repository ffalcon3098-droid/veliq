<div align="center">

<img src="docs/assets/veliq-hero.png" alt="veliq. — Windows AI Desktop Dock & Local Copilot" width="100%" />

# veliq.

**The AI-Native Desktop Dock, Project Spaces & Local Copilot for Windows 10/11.**

*Built with Rust (Win32 + SQLite), Tauri 2, and React/TypeScript — zero cloud lock-in, per-monitor DPI crispness, and native AI agent orchestration.*

[![Windows 10/11](https://img.shields.io/badge/Windows-10%20%2F%2011-0078D4?style=flat-square&logo=windows)](https://veliq.online)
[![Tauri 2](https://img.shields.io/badge/Tauri-2.x-24C8DB?style=flat-square&logo=tauri)](https://tauri.app)
[![Rust](https://img.shields.io/badge/Rust-Win32%20%2B%20SQLite-DEA584?style=flat-square&logo=rust)](https://www.rust-lang.org)
[![React + TS](https://img.shields.io/badge/React-18%20%2B%20TypeScript-3178C6?style=flat-square&logo=typescript)](https://react.dev)
[![Website](https://img.shields.io/badge/Website-veliq.online-34D399?style=flat-square)](https://veliq.online)

[Website & Download](https://veliq.online) · [Local AI Copilot](#-1-os-aware-local-copilot) · [Local Flows](#-4-100-local-automations-flows--dockctl-approve) · [Project Spaces](#-2-project-spaces--layout-orbit-ctrlaltl) · [AI Agent Center](#-3-ai-agent-center--dockctl-cli-ctrlalta) · [Optional Ecosystem](#-optional-local-ai-ecosystem)

</div>

---

<p align="center">
  <a href="https://veliq.online">
    <img src="website/public/veliq-demo-poster.jpg" alt="VELIQ v0.6.4 Real Windows 11 Capture — Top Bar, Live 2.5K Themes, Task Manager, Displays, System Tray & Files Inspector" width="96%" />
  </a>
  <br />
  <sub>
    <strong>Real Windows 11 60 FPS Showcase:</strong> Watch live on <a href="https://veliq.online">veliq.online</a> or open <a href="docs/assets/veliq-v0.6.4-demo.mp4"><code>docs/assets/veliq-v0.6.4-demo.mp4</code></a>
  </sub>
</p>

## Why veliq.?

Modern developers run multiple AI coding agents, local dev servers, terminals, PDFs, and multi-monitor workspaces — yet Windows still gives you a 1995 taskbar.

**veliq.** replaces or augments the Windows taskbar with a native, GPU-composited **command shell** that actually understands what you are building:

- **11 Signature Dock Themes** — including `Split Islands`, `Monolith HUD`, `Kinetic Shelf`, `Editorial Mono`, `Aurora Glass`, and `Light Glass`, with true per-monitor DPI scaling (`GetDpiForMonitor`) and automatic fullscreen hiding.
- **OS-Aware Local Copilot (`Pico AI`)** — embedded streaming local AI (`~2.8s` cold start) that can attach your **Clipboard**, **Active Window**, **Git Diff / Project**, or **Private PDF/DOCX Vault** in one click — 100% offline.
- **100% Local Automations (`Flows`) & Human-in-the-Loop Gate** — built-in **Scheduled Morning Brief**, **Drop-Folder PDF/DOCX Analyzer** (`Inbox_Docs`), **Voice Note → Dock To-Do** (`Inbox_Voice`), and universal `dockctl approve` so any local script can ask for **Allow / Deny** right on your dock or phone.
- **Project Spaces & Layout Orbit (`Ctrl+Alt+L`)** — folder-bound workspaces with live git branch/dirty badges, dev port badges, priority agent status roll-up dots, **Focus-to-Clear**, and **Resume-Aware** terminal/agent restoration.
- **Multi-Provider AI Agent Center (`Ctrl+Alt+A`)** — always-on-top draggable edge panel tracking **Claude Code**, **Cursor**, **Codex CLI**, **Gemini CLI**, **Antigravity**, and any custom script via `dockctl status`.

---

## Live Architecture

```mermaid
flowchart LR
    Dock["veliq. Dock (Multi-Monitor Win32)"] --> Center["Edge Agent Center (Ctrl+Alt+A)"]
    Dock --> Orbit["Project Spaces / Macro Ring (Ctrl+Alt+L)"]
    Dock --> Copilot["OS-Aware Local Copilot (Chat · Vault · Engine)"]

    Agents["Claude / Cursor / Codex / Antigravity / Scripts"] -->|"dockctl.exe (Named Pipe)"| Store["SQLite Agent Store"]
    Store --> Dock
    Store --> Center
    Store --> Orbit

    Copilot -->|"SSE Streaming (~2.8s start)"| PicoCode["PicoCode (:8080 Vulkan GGUF)"]
    Copilot -->|"Offline Hybrid RAG"| PicoDocs["PicoDocs (:7890 PDF/DOCX)"]
    Copilot -->|"Whisper STT + Piper TTS"| PicoVoice["PicoVoice (:7880)"]
```

---

## Core Features

### 1. OS-Aware Local Copilot
Not a generic web wrapper — an embedded desktop assistant wired directly into Windows:
- **Live Context Chips**: Attach **Clipboard** (Win32 `CF_UNICODETEXT`, zero permission prompts), **Active Desktop Window**, **Active Project (`git status` + `git diff --stat` + ports + agents)**, or any **Private PDF/DOCX** with one click.
- **Real-Time SSE Token Streaming**: Live streaming responses with instant **Stop**, **Regenerate**, **Markdown Export (`.md`)**, **+Note**, **+Extract Tasks**, and **🔊 Read Aloud**.
- **2-Surface Simplicity**: `Chat` + `Vault` (Private Document RAG), with a collapsible **`●●●` Engine Drawer** for 1-click `Wake All`, `Sleep All (Free RAM/VRAM)`, and `~3s` local GGUF model hot-swapping.
- **Zero-Latency Persistence**: Multi-thread chat history with search, pin, and inline rename persists seamlessly across compact popover and extended side-panel modes.

### 2. Project Spaces & Layout Orbit (`Ctrl+Alt+L`)
Inspired by desktop multiplexers like Omarchy Spaces, engineered natively for Windows Win32:
- **Folder-Bound Project Spaces**: Pick any repository folder — auto-named from the folder, isolates other windows on switch (`minimize_others`), and pins your workspace.
- **Priority Agent Roll-Up Dots**: Every Space orb and sidebar row surfaces the highest-urgency status across all agents in that repo:
  - 🔴 **Pulsing Red** — Waiting for approval / input
  - 🟡 **Breathing Amber** — Agent actively working
  - 🟢 **Green** — Finished while you were away (**Focus-to-Clear**: clears automatically the moment you focus that project's window)
- **Live Space Micro-Badges**: Inline `git branch +dirty`, active `:port`, and agent count under every Space.
- **Resume-Aware Restore**: Optionally launches/resumes Windows Terminal, `claude --continue`, or `codex` directly inside the Space's project directory.

### 3. AI Agent Center & `dockctl` CLI (`Ctrl+Alt+A`)
- **Normalized Multi-Provider Tracking**: Supports **Claude Code**, **Antigravity**, **Cursor**, **Gemini CLI**, **Codex CLI**, and **FreeForge** via backed-up (`.veliq.bak`), idempotent one-click Hook installation.
- **Universal Script / Build Reporting**: Any build script, CI job, or custom CLI agent can light up your dock & Space badges without hooks:
  ```powershell
  dockctl status set working --label "cargo build"
  dockctl status set waiting --label "Needs review"
  dockctl status set done    --label "Build succeeded"
  dockctl status clear
  ```
- **Built-In Local MCP Server (`dockctl mcp`)**: Stdio JSON-RPC 2.0 MCP server exposing `veliq_list_tasks`, `veliq_add_task`, `veliq_complete_task`, and `veliq_emit_status`.
- **Developer Telemetry Built In**: Live **Dev Port Radar** (`GetExtendedTcpTable` + LAN IP + guarded process stop), **Git WIP Stash/Commit**, **Docker Containers**, **Live Log Tailer**, **Screen Eyedropper** (`#HEX` + Tailwind token match), and **Deep Vibe Flow Timer (`Ctrl+Alt+V`)** with procedural Web Audio ambient layers.

### 4. 100% Local Automations (`Flows`) & `dockctl approve`
No Zapier, no cloud webhooks, no monthly fees — built right into **Agent Center → Flows (`⚡`)**:
- **Scheduled Morning Brief**: Runs daily at your chosen time (`08:45`) or on-demand — scans every Project Space's git status, open dev ports, Dock To-Dos, and SQLite agent tasks, generates a local Markdown report (`Documents\VELIQ\Reports\morning_brief_*.md`), optionally reads it aloud offline, and lights up a green Focus-to-Clear badge.
- **Drop-Folder Document Analyzer (`Inbox_Docs`)**: Drop any `.pdf`, `.docx`, `.txt`, or `.md` into your watched folder → 2-second settling guard prevents partial reads → indexes & writes `<file>_veliq_brief.md` locally.
- **Voice Note → Dock To-Do (`Inbox_Voice`)**: Drop a voice recording → offline transcription → extracts crisp action items → syncs directly to your Dock **To-Do (`dock_notes.json`)** and SQLite task board (with optional Allow/Deny approval first).
- **Universal Human-in-the-Loop Gate (`dockctl approve`)**: Pause any PowerShell, Python, Rust, or Docker automation until you click **Allow** or **Deny** on the VELIQ dock or LAN Companion phone:
  ```powershell
  dockctl approve --title "Deploy release?" --command "git push origin main"
  if ($LASTEXITCODE -eq 0) { git push origin main }
  ```

---

## Optional Local AI Ecosystem

**veliq. works 100% standalone out of the box.** If you also run any of these local-first companion tools, veliq. automatically detects them inside the **`●●●` Engine & Ecosystem Drawer** for 1-click launch, health status, and RAM management:

| Module | Default Port | Role | Link |
|---|---|---|---|
| **PicoCode** | `:8080` | Local Vulkan GGUF LLM server (`~2.8s` mmap fast-start & model hot-swap) | [ffalcon3098-droid/PicoCode](https://github.com/ffalcon3098-droid/PicoCode) |
| **PicoStudio IDE** | `:7900` | Optional local agentic coding IDE | [ffalcon3098-droid/PicoStudio](https://github.com/ffalcon3098-droid/PicoStudio) |
| **localVid Studio** | `:7860` | Optional offline AI video cinema studio | [ffalcon3098-droid/localVid](https://github.com/ffalcon3098-droid/localVid) |
| **PicoDocs** | `:7890` | Private offline PDF/DOCX RAG vault & Word exporter | Optional local service |
| **PicoVoice** | `:7880` | Local Whisper `large-v3-turbo` STT & Piper TTS | Optional local service |

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl + Alt + A` | Toggle Always-on-Top Edge **Agent Center / Local Copilot** |
| `Ctrl + Alt + L` | Open **Layout Orbit / Project Spaces** (`1`–`8` switch, `0` resume last state) |
| `Ctrl + Alt + V` | Toggle **Deep Vibe Focus Mode** |
| `n: <text>` / `t: <text>` / `? <query>` | Quick note, quick task, or offline vault search directly from Chat |

---

## Development & Building from Source

### Prerequisites
- **Windows 10 / 11** (x64)
- **Node.js 20+** & **Rust (stable MSVC toolchain)**

```powershell
# 1. Install frontend dependencies
npm install

# 2. Run frontend tests & TypeScript check
npm test
npm run build

# 3. Run Rust backend unit tests (Win32 + SQLite + Layouts + Companion)
cargo test --manifest-path src-tauri/Cargo.toml --lib

# 4. Build production Windows installer & standalone binaries (veliq.exe + dockctl.exe)
npm run tauri build
```

---

<div align="center">
  <sub>Crafted for builders who want a calm, local-first, AI-native Windows desktop — <a href="https://veliq.online">veliq.online</a></sub>
</div>
