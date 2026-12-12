<div align="center">

<a href="https://veliq.online">
  <img src="docs/assets/real-files-inspector.jpg" alt="VELIQ v0.6.4 — Real Windows 11 Capture: Top Bar, Tokyo Night 2.5K Wallpaper, Floating HUD, Files + Live Inspector & Bottom Dock" width="100%" />
</a>

# VELIQ

**An Omarchy-grade, native Rust desktop shell for Windows 10 & 11.**

*Full-width AppBar Waybar · Auto-BSP Tiling & 1–5 Workspaces · 10 Curated Themes with Auto 2.5K Wallpapers · Native System Tray (`^`) · Displays (`Hz / Rotate`) · 2-Tab Task Manager · Files + Live Inspector · Per-App Audio Mixer · AI Coding CLIs & Terminal Swarms · Offline WinRT OCR — 100% local-first & 1-click reversible.*

[![Release](https://img.shields.io/badge/Release-v0.6.4-34D399?style=flat-square)](https://github.com/ffalcon3098-droid/veliq-releases/releases/latest)
[![Windows 10/11](https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-0078D4?style=flat-square&logo=windows)](https://veliq.online/download)
[![Rust + Tauri 2](https://img.shields.io/badge/Rust-Win32%20%2B%20Tauri%202-DEA584?style=flat-square&logo=rust)](https://tauri.app)
[![Installer](https://img.shields.io/badge/Installer-~11.3%20MB%20Signed-4D416E?style=flat-square)](https://veliq.online/download)
[![Website](https://img.shields.io/badge/Live%20Demo-veliq.online-38BDF8?style=flat-square)](https://veliq.online)

[**Watch 60 FPS Real Windows 11 Demo → veliq.online**](https://veliq.online) · [**Download `.exe` / `.msi`**](https://veliq.online/download) · [**Raw 60 FPS MP4 (`1.99 MB`)**](docs/assets/veliq-v0.6.4-demo.mp4) · [**Changelog**](https://veliq.online/changelog)

</div>

---

## Install in 10 Seconds

```powershell
irm 'https://veliq.online/install.ps1' | iex
```

Or download the signed **NSIS `.exe`** (`11.36 MB`) or **`.msi`** (`11.50 MB`) installer from [veliq.online/download](https://veliq.online/download) or [GitHub Releases](https://github.com/ffalcon3098-droid/veliq-releases/releases/latest). Every update is cryptographically verified with **Minisign**.

> **100% Reversible by Design:** Before changing your wallpaper, Windows accent, folder icons, or registry tweaks, VELIQ saves clean backups automatically. One click on **Restore Windows** returns your PC to stock Windows 11 immediately.

---

## Real Windows 11 Captures (Zero Mockups)

Every screenshot below is captured directly from **VELIQ v0.6.4** running live on Windows 11 (`1920×1080`, 60 FPS — see [docs/assets/veliq-v0.6.4-demo.mp4](docs/assets/veliq-v0.6.4-demo.mp4) or watch with interactive chapter scrubbing on [veliq.online](https://veliq.online)).

<table>
  <tr>
    <td width="50%">
      <img src="docs/assets/real-themes.jpg" alt="10 Curated Themes + Auto 2.5K Wallpapers + Theme Studio" width="100%" />
      <p align="center"><strong>10 Curated Themes + Auto 2.5K Wallpapers</strong><br/><sub>Tokyo Night, Gruvbox Matte, Catppuccin Mocha, Nord, Everforest, Rosé Pine & Visual Theme Studio</sub></p>
    </td>
    <td width="50%">
      <img src="docs/assets/real-ai-tools.jpg" alt="Start Menu AI & Tools Hub" width="100%" />
      <p align="center"><strong>AI &amp; Tools Hub (TDL / TSL + Capture)</strong><br/><sub>1-click AI CLI install/launch, VS Code/Cursor + Agent Swarms, WinRT Offline OCR, MP4 Recorder &amp; Screensaver</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/assets/real-task-manager.jpg" alt="2-Tab Task Manager with Live Performance Graphs" width="100%" />
      <p align="center"><strong>Rebuilt 2-Tab Task Manager</strong><br/><sub>Searchable 60-process table + Live CPU / RAM / GPU area charts, Pause/Live freeze &amp; safe 2-step End Task</sub></p>
    </td>
    <td width="50%">
      <img src="docs/assets/real-displays.jpg" alt="Native Win32 Displays Panel" width="100%" />
      <p align="center"><strong>Native Win32 Displays Panel</strong><br/><sub>Multi-monitor resolution, 60–240Hz refresh pills, 0–270° rotation with <code>CDS_TEST</code> safety &amp; PC/Extend/Duplicate</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/assets/real-system-tray.jpg" alt="Native Windows System Tray Popover" width="100%" />
      <p align="center"><strong>Native Windows System Tray (<code>^</code>)</strong><br/><sub>Live background tray apps with real extracted icons + right-click native Windows Hidden Icons Overflow (<code>Win+B</code>)</sub></p>
    </td>
    <td width="50%">
      <img src="docs/assets/real-files-inspector.jpg" alt="Redesigned File Explorer with Live Inspector" width="100%" />
      <p align="center"><strong>Multi-Tab Files + Live Inspector (<code>Space</code>)</strong><br/><sub>Unified titlebar tabs, <code>Ctrl+L</code> path bar, instant code/image/folder preview, right-click context menu &amp; Recycle Bin</sub></p>
    </td>
  </tr>
</table>

---

## What's Inside VELIQ v0.6.4

### 1. Pure Omarchy Mode & Auto-BSP Tiling
- **Native Win32 BSP Auto-Tiler:** Automatic dwindle tiling with adjustable `0–32px` gaps, invisible Windows 11 drop-shadow compensation, floating exceptions, **Monocle** focus (`Win+Alt+Z`), live Master split resize (`Win+Alt+[ / ]`), and directional focus/swap (`Win+Alt+Arrows`).
- **Instant 1–5 Workspaces:** Switch workspaces via `Win+Alt+1..5` (or scroll on the Top Bar workspace strip) and move active windows with `Win+Alt+Shift+1..5`, backed by crash-safe `workspace_recovery.json`.
- **Full-Width AppBar Waybar (`Normal` or `30px Minimal`):** True Win32 `SHAppBarMessage` screen reservation so maximized browsers and IDEs never hide under the bar, with automatic fullscreen game detection.
- **Native Win11 DWM Borders & 0px Sharp Corners:** Hardware-accelerated active borders (`DWMWA_BORDER_COLOR`), themed titlebars, optional sharp `0px` corners (`DWMWCP_DONOTROUND`), and floating click-through **SwayOSD** feedback pills.

### 2. System-Wide Theme Cascade & Visual Studio
- **10 Curated Themes + Procedural 2.5K Wallpapers:** One click generates a `2560×1440` wallpaper and cascades colors across the Top Bar, Bottom Dock, Desktop HUD, Windows 11 DWM accent, Windows Terminal, VS Code / Cursor, Chrome/Brave/Edge, and Starship prompt (with automatic `.veliq.bak` backups).
- **Visual Theme Studio & Dotfiles:** Remix any theme with live color/radius sliders, drop 6-line `.json` themes into `%APPDATA%\veliq\themes\`, or export/import your full setup via `veliq-dotfiles.json`.

### 3. Native Hardware, Audio, Capture & Tray Suite
- **Native System Tray (`^`):** Reads `HKCU\Control Panel\NotifyIconSettings` matched with running processes, extracts real app icons, supports click-to-focus & 2-step quit, and right-click invokes native Windows Hidden Icons Overflow (`Win+B`).
- **Displays Panel:** Enumerates all monitors via Win32 `EnumDisplaySettingsW`, switches resolution, refresh rate (`60Hz–240Hz`), orientation (`0°/90°/180°/270°` with `CDS_TEST` pre-validation), and multi-monitor topology (`PC Only`, `Duplicate`, `Extend`, `2nd Only`).
- **Per-App CoreAudio Mixer:** Adjust individual application volumes and mute states directly from the Top Bar via Windows `IAudioSessionManager2`.
- **Capture & Offline WinRT OCR:** Instant GDI fullscreen PNG capture + clipboard copy, **100% offline Windows WinRT OCR** (`Windows.Media.Ocr.OcrEngine`) directly from clipboard images, and built-in FFmpeg MP4 screen recording.
- **Power, Hibernate & Minimal ASCII Screensaver:** Power profiles, Caffeine keep-awake, Night Light, 80% Charge Guard, native Hibernation control, and a theme-colored fullscreen animated ASCII Screensaver.

### 4. AI Coding CLIs, Dev Layouts & Agent Ecosystem
- **AI & Tools Hub (`Start Menu → AI & Tools`):** 1-click detect, install, or launch **Claude Code**, **Codex CLI**, **Gemini CLI**, **OpenCode**, **Aider**, and **Ollama**.
- **TDL / TSL Dev Layouts & Terminal Swarms:** Spawn `VS Code + Claude`, `Cursor + Claude`, `VS Code + Codex/Gemini`, or `2×2` Windows Terminal AI Swarms in one click.
- **AI Agent Center & `dockctl` CLI:** Named-pipe event bridge (`\\.\pipe\veliq-agent-events`) + local stdio **MCP Server** (`dockctl mcp`) for real-time coding agent status badges and inline **Allow / Deny** approvals (plus optional HTTPS/WSS **LAN Companion** for phone/tablet control).

---

## Essential Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Win + Alt + 1..5` | Switch Workspace 1–5 (`+ Shift` moves focused window) |
| `Win + Alt + T` / `F` / `Z` | Toggle Auto-BSP Tiling / Float window / Monocle zoom |
| `Win + Alt + [` / `]` / `S` | Resize Master split (`±5%`) / Swap with Master |
| `Win + Alt + ← ↑ ↓ →` | Directional pane focus (`+ Shift` swaps panes) |
| `Win + Alt + Enter` / `Q` | Open Terminal / Close focused window |
| `Ctrl + Alt + Space` | Open Walker-style Omarchy Command Menu |
| `Space` (in Files) | Toggle Live Inspector / HD Image Preview |
| `Ctrl + L` / `Ctrl + T` (in Files) | Edit path bar / Open new tab |

---

## Architecture & Privacy

```mermaid
flowchart LR
    TopBar["AppBar Waybar + Tray ^"] <--> Core["Rust Win32 Core (Tauri v2)"]
    Dock["Floating Dock + HUD"] <--> Core
    Popovers["Task Manager · Displays · Audio · Files · Start Menu"] <--> Core
    Core <--> Win32["Win32 DWM · CoreAudio · GDI · WinRT OCR · BSP Tiler"]
    Agents["Claude · Codex · Gemini · Cursor · dockctl CLI"] -->|"Named Pipe / MCP"| Core
```

- **Zero accounts, zero cloud sync, zero telemetry.**
- All configuration, themes, notes, and backups stay locally under `%APPDATA%\com.veliq.dock\`.
- Signed Windows releases are published transparently at [`ffalcon3098-droid/veliq-releases`](https://github.com/ffalcon3098-droid/veliq-releases/releases).

---

## Build from Source

Prerequisites: **Windows 10/11 (x64)**, **Node.js 20+**, **Rust stable (`x86_64-pc-windows-msvc`)**, and **WebView2 Runtime**.

```powershell
git clone https://github.com/ffalcon3098-droid/veliq.git
cd veliq
npm install
npm test
npm run tauri dev
```

To build a production installer:

```powershell
npm run tauri build
```

---

<div align="center">
  <a href="https://veliq.online">veliq.online</a> ·
  <a href="https://veliq.online/download">Download</a> ·
  <a href="https://veliq.online/docs">Docs</a> ·
  <a href="https://veliq.online/changelog">Changelog</a> ·
  <a href="https://github.com/ffalcon3098-droid/veliq/issues">Issues</a>
</div>
