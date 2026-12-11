import React from 'react';
import { ArrowRight } from 'lucide-react';
import { Shell } from '../components/LayoutShell';
import { PageHero, SiteLink } from '../components/SiteLink';

const RELEASES = [
  {
    version: 'v0.6.4',
    tag: 'LATEST · HOTFIX',
    latest: true,
    title: 'Critical Stability Hotfix: Fixed Screensaver & AI & Tools Main-Thread Deadlock (Application Hang 1002)',
    summary:
      'Resolved a Windows Tauri v2 UI-thread deadlock where launching the Minimal ASCII Screensaver from Start Menu → AI & Tools synchronously invoked WebviewWindowBuilder::build() on the Win32 message pump, freezing VELIQ (Application Hang Event 1002). Moved veliq-screensaver creation onto a dedicated background thread with an atomic creation guard and dark native background fill (eliminating any white flash), and converted get_screen_recording_status, install_ai_cli_tool, set_display_topology, and hibernate_now to non-blocking async spawn_blocking commands so every single tile in AI & Tools responds instantaneously without ever blocking the UI.',
  },
  {
    version: 'v0.6.3',
    tag: 'SYSTEM TRAY',
    latest: false,
    title: 'Native Windows System Tray (^ Hidden Icons), Top Bar Displays & Audio Mixer Buttons, Start Menu AI & Tools Tab & Task Manager Column Fix',
    summary:
      'Added native Windows System Tray support directly in the Top Bar (^ button in both Normal & 30px Minimal Waybar): left-click opens the live System Tray popover listing active background tray apps (Discord, Steam, NVIDIA, Tailscale, OBS, etc.) with real extracted icons, click-to-focus/restore, and 2-step quit; right-click (or the top button) summons the real Windows 11 Hidden Icons Overflow flyout (Win+B) for native tray context menus. Surfaced 1-click Displays and Per-App Audio Mixer icons directly on the Top Bar, added a dedicated AI & Tools tab to the Start Menu (AI CLI 1-click install/launch, TDL/Swarm layouts, Offline WinRT OCR, Screenshot, MP4 Recorder, Screensaver), and fixed a CSS grid-column shift bug in Task Manager process rows so names, CPU%, RAM, and End Task align pixel-perfectly.',
  },
  {
    version: 'v0.6.2',
    tag: 'OMARCHY SUITE',
    latest: false,
    title: 'Omarchy Hardware & AI Suite: Native Displays Panel, 2-Tab Task Manager, Redesigned Files & Start Menu, AI CLI/Swarm Layouts, Offline WinRT OCR, MP4 Recorder, Per-App Audio Mixer & Minimal Screensaver',
    summary:
      'Rebuilt the core desktop surfaces and added full Omarchy-grade Windows hardware modules: (1) Full-height 2-tab Task Manager (Processes + Performance live area charts, 60-process searchable table, fixed 368px popover clamp, selected-process End Task bar); (2) Redesigned File Explorer with unified titlebar tabs, click-to-edit Ctrl+L path bar, collapsible Inspector, and full right-click context menu; (3) Full-width Start Menu removing duplicate sidebars with segmented Apps/Themes/Desktop tabs and live calculator; (4) Native Win32 Displays Panel (resolution, 60–240Hz refresh pills, 0–270° rotation with CDS_TEST safety, PC Only/Duplicate/Extend/2nd Only topology); (5) Power & Sleep Pro with native Hibernation toggle/trigger and a theme-colored fullscreen Minimal ASCII Screensaver; (6) AI Agents & Dev Layouts (1-click install/launch for Claude Code, Codex, Gemini CLI, OpenCode, Aider, Ollama + TDL/TSL Editor + multi-pane Terminal Swarm launcher); (7) Capture Suite (instant GDI fullscreen PNG save+copy, 100% offline Windows WinRT OCR from clipboard images, and clean FFmpeg MP4 screen recorder) plus Desktop Per-App CoreAudio Mixer.',
  },
  {
    version: 'v0.6.1',
    tag: 'PURE OMARCHY',
    latest: false,
    title: 'Pure Omarchy Escape: 3-Cluster 30px Waybar, Walker Keyboard Menu, Floating SwayOSD, Sharp 0px Corners, Borderless Web Apps & Hardened Audit Fixes',
    summary:
      'Shipped 1-click Pure Omarchy Mode combining auto-BSP tiling, 30px edge-to-edge 3-cluster Waybar (with active window title & scroll volume), hidden bottom dock, sharp 0px Win11 DWM window corners (DWMWCP_DONOTROUND), themed DWM borders/captions/text, and global sharp matte UI across every popover and window. Added a dedicated click-through floating SwayOSD pill, keyboard-first hierarchical Omarchy Menu (Apps, Borderless --app=URL Web Apps, Style, Window, Setup, Dev Stack, Tools, System) with 2-step destructive confirmation, Monocle focus (Win+Alt+Z), live Master split resize (Win+Alt+[ / ]), and directional pane swap (Win+Alt+Shift+Arrows). Hardened the entire engine via a full Win32 & React audit: crash-safe workspace_recovery.json + panic hook, AltGr-safe & VS Code-safe dynamic Win+Alt hotkeys, per-HWND DWM syscall caching, fullscreen game protection, non-destructive Chromium Preferences restore, and 33/33 unit tests passing.',
  },
  {
    version: 'v0.6.0',
    tag: 'TILING ENGINE',
    latest: false,
    title: 'Auto-BSP Tiling, Native Win11 DWM Borders, 1–5 Workspaces, Minimal 30px Waybar, Dev Stack & Dotfiles',
    summary:
      'Introduced a native Hyprland-style BSP auto-tiler with invisible Win11 shadow compensation, adjustable 0–32px gaps, smart floating exceptions, and instant 1–5 virtual workspaces (Ctrl+Alt+1..5 to switch, Ctrl+Alt+Shift+1..5 to move, Ctrl+Alt+T/F/S/Q/Enter and Alt+Shift+Arrows). Added zero-lag native Win11 DWM active window borders and themed titlebars (cleanly restored on exit). Shipped Minimal 30px edge-to-edge Waybar mode, Hide Bottom Dock pure-tiling option, and Top Bar SwayOSD feedback pill. Expanded system-wide theme cascade to Chrome/Brave/Edge Preferences and ~/.config/starship.toml with automatic .veliq.bak backups. Added curated winget Dev Stack installer (Starship, btop4win, Lazygit, Fastfetch, Ripgrep, fzf, Zoxide, Neovim) and 1-click shareable veliq-dotfiles.json export & import.',
  },
  {
    version: 'v0.5.1',
    tag: 'OUT-OF-THE-BOX',
    latest: false,
    title: 'Instant Out-of-the-Box Full Desktop Experience (Tokyo Night + 2.5K Wallpaper + Waybar + HUD)',
    summary:
      'Fresh installs now launch straight into VELIQ’s unified full-width AppBar Waybar, Tokyo Night palette, automatic 2560×1440 aurora wallpaper, Windows 11 DWM accent sync, and Desktop HUD out of the box—while backing up your original Windows wallpaper & colors first so Restore Windows remains 1-click reversible.',
  },
  {
    version: 'v0.5.0',
    tag: 'STUDIO RELEASE',
    latest: false,
    title: '10 Curated Themes, Automatic 2.5K Wallpapers, Visual Theme Studio, Live Files Inspector & Activity Monitor',
    summary:
      'Expanded the built-in palette to 10 curated themes (adding Everforest Deep, Rosé Pine Moon, Kanagawa Wave, Dracula Nocturne, Solarized Dune, and Sakura Ink) with bespoke 2560×1440 procedural wallpapers that switch automatically on click. Launched the Visual Community Theme Studio with live color pickers, 1-click Remix, 7 automatic wallpaper styles, and friendly 6-line .json theme sharing. Upgraded Files with sortable Name/Type/Size/Date columns, Grid View image thumbnails, HD/SVG Live Inspector with Lightbox zoom, and syntax-highlighted code previews. Rebuilt Task Manager as a full Activity Monitor with uptime/threads strip, Pause/Live mode, inline heat bars, and safe 2-step End Task. Added Running Now pills and an instant math calculator to the Start Menu. Completed a full security & stability audit across Rust backend and React frontend (fixing JSONC UTF-8 preservation, Win32 ShellExecuteW launches, native SetSuspendState sleep, Win+L hook safety, and async non-blocking file operations).',
  },
  {
    version: 'v0.4.5',
    tag: 'QUARZ v4.5',
    latest: false,
    title: 'Native Power & Display Engine, Optional Global Theme Sync v2 & Window Tiling',
    summary:
      'Added native WMI Battery Health, 80% Charge Guard, Windows Power Profiles, Caffeine keep-awake, multi-monitor Night Light (2700K–6500K), Global Theme Sync (Windows 11 DWM AccentPalette, Windows Terminal, Alacritty, VS Code/Cursor/Windsurf/Zed), RAM-only Clipboard History with #HEX swatches, and Hyprland-style gapped Window Tiling.',
  },
  {
    version: 'v0.4.0 – v0.4.4',
    tag: 'QUARZ v4',
    latest: false,
    title: 'Dual-Surface Architecture, Per-Window Code Splitting & Unified Design Tokens',
    summary:
      'Re-architected VELIQ around a centered floating Top Bar and pure Bottom App Dock with React.lazy per-window code splitting, unified CSS design tokens, OS drag-and-drop spring-loading, floating click-through tooltips, and streamlined 3-tab Agent Center.',
  },
  {
    version: 'v0.3.7',
    tag: 'FOUNDATION',
    latest: false,
    title: 'Persistent Pico AI, 7 Coding CLI Providers & LAN Companion',
    summary:
      'Shipped disk-backed Pico AI chat history, local named-pipe agent hooks for 7 providers, HTTPS/WSS LAN Companion with QA Canvas, and signed Minisign Tauri v2 auto-updates.',
  },
] as const;

export function Changelog() {
  return (
    <Shell>
      <PageHero
        eyebrow="RELEASE HISTORY"
        title={
          <>
            Built in the open,
            <br />
            <span>shipped fast.</span>
          </>
        }
        copy="Every milestone shipped in VELIQ for Windows 10 & 11."
      />

      <div className="v-container" style={{ paddingBottom: 64 }}>
        <div className="v-timeline">
          {RELEASES.map((rel) => (
            <article key={rel.version} className={`v-timeline-card ${rel.latest ? 'is-latest' : ''}`}>
              <div className="v-eyebrow">
                <span className="v-eyebrow-dot" /> {rel.version} · {rel.tag}
              </div>
              <h2>{rel.title}</h2>
              <p>{rel.summary}</p>
              {rel.latest && (
                <SiteLink href="/download" className="v-btn v-btn-primary">
                  <span>Download {rel.version}</span>
                  <ArrowRight size={14} />
                </SiteLink>
              )}
            </article>
          ))}
        </div>
      </div>
    </Shell>
  );
}
