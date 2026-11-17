# veliq.

Windows 10/11 multi-monitor desktop dock, **AI Agent Center**, and **Deep Vibe Mode** suite built with Tauri 2, Rust (Win32 + SQLite), and React/TypeScript.

## Core Capabilities

- **Multi-Monitor Per-DPI Dock (`dock` / `dock-*`)**: Automatic resolution and DPI scaling (`GetDpiForMonitor`) with viewport auto-fit, native Windows taskbar replacement mode (`ShowWindowAsync` + `WinEvent` suppression), and per-monitor AppBar workspace reservation.
- **Multi-Provider AI Agent Center (`dockctl` + Named Pipe + SQLite)**:
  - Provider-agnostic normalized contract (`working`, `needs_approval`, `done`, `error`, `idle`, `disconnected`) with `confirmed` / `inferred` confidence tracking.
  - Supports lifecycle hooks for **Antigravity**, **Claude Code**, **Cursor**, **Gemini CLI**, **Codex CLI (`notify`)**, and **FreeForge** via backed-up (`.veliq.bak`), idempotent Hook Manager setup.
  - ACL-protected Windows Named Pipe (`\\.\pipe\veliq-agent-events`) + `dockctl.exe` CLI (`emit`, `task`, `ping`, `mcp`).
- **Edge Panel (`agent-center`, `Ctrl+Alt+A`)**:
  - **Agents**: Live sessions sorted by `Needs approval` first, project filter chips, 1-click **Focus IDE**.
  - **Tasks & Dev**: Repo-grouped tasks, live **Git Pulse & WIP Stash/Commit**, TCP **Dev Port Radar** (`GetExtendedTcpTable` + LAN IP + guarded kill), **Docker** container controls, and **Live Log Tailer**.
  - **Focus & Stats (Deep Vibe Mode, `Ctrl+Alt+V`)**: `25 / 50 / 90m` flow timer, Web Audio procedural ambient mixer, optional distraction minimization, Prompt Vault & Screen Eyedropper (`#HEX` + Tailwind match), and strictly separated **Your Active Focus** vs **Agent Execution Time** analytics.

## Local MCP Server (`dockctl mcp`)

Configure your AI tool to spawn `dockctl.exe mcp` over stdio to read, add, or complete `veliq.` project tasks (`veliq_list_tasks`, `veliq_add_task`, `veliq_complete_task`, `veliq_emit_status`).

## Development & Build

```bash
npm install
npm test
npx tsc --noEmit
cargo test --manifest-path src-tauri/Cargo.toml --lib
npm run tauri build
```
