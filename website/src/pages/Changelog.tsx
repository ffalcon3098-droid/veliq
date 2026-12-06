import React from 'react';
import { ArrowRight, Clock3, Sparkles } from 'lucide-react';
import { Shell } from '../components/LayoutShell';
import { PageHero, SiteLink } from '../components/SiteLink';

export function Changelog() {
  return (
    <Shell>
      <PageHero
        eyebrow="PRODUCT UPDATES"
        title={
          <>
            A workspace in
            <br />
            <span>the making.</span>
          </>
        }
        copy="A record of core capabilities shipped in VELIQ for Windows."
      />
      <section className="section changelog-content">
        <div className="timeline-item">
          <span className="timeline-mark">
            <Sparkles aria-hidden="true" />
          </span>
          <div>
            <span className="beta-pill is-live">
              <i /> QUARZ v4.5 (v0.4.5) · LIVE
            </span>
            <h2>Native Power &amp; Display Engine, Optional Global Theme Sync v2, Mini Task Manager, RAM Clipboard &amp; Window Tiling</h2>
            <p>
              Added a 100% native Win32 Power &amp; Display suite directly in the Top Bar &amp; Control Center—real WMI Battery Health (%, design vs. full Wh, cycles, live wattage), silent 80% Charge Guard alert, 1-click Windows Power Profiles (classic + Modern Standby overlays), Caffeine keep-awake (30m / 1h / 2h / ∞), and multi-monitor Night Light (2700K–6500K via SetDeviceGammaRamp with clean 6500K restore on exit). Introduced Optional Global Theme Sync v2 (official Windows 11 32-byte AccentPalette + DWM borders, procedural QHD matte dark wallpapers, Windows Terminal / Alacritty, and VS Code / Cursor / Windsurf / Zed with automatic backups and 1-click Restore). Also shipped a searchable Mini Task Manager with safe 2-click End Task, 3-tab Quick Folders (Downloads · Desktop · Documents), RAM-only Clipboard History with #HEX swatches &amp; privacy pause, 6px-gapped Hyprland-style Window Tiling, and fixed Top Bar Tauri v2 capability ACLs so live CPU/RAM/GPU telemetry updates smoothly every 1.5s across all monitors.
            </p>
            <SiteLink className="arrow-link" href="/download">
              Download Quarz v4.5 for Windows <ArrowRight size={15} aria-hidden="true" />
            </SiteLink>
          </div>
        </div>
        <div className="timeline-item">
          <span className="timeline-mark">
            <Clock3 aria-hidden="true" />
          </span>
          <div>
            <span className="beta-pill">
              <i /> QUARZ v4.4 (v0.4.4)
            </span>
            <h2>Architecture Overhaul — Per-Window Code Splitting, Unified Design Tokens &amp; Streamlined Settings</h2>
            <p>
              Removed 11,000+ lines of dead legacy code and split every window (Top Bar, Dock, Panel, Settings, Agent Center) with React.lazy—slashing Top Bar startup JS to 11.5 KB and scoping event subscriptions per window to cut background re-renders. Introduced a single unified CSS Design Token engine driving 6 refined hardware dark themes (Quarz Obsidian, Nothing Matrix, Analogue 8-Bit, Amber Nixie, Moonlight Silk, Stealth Graphite) in 100% sync across Top Bar, Dock, tooltips, and popovers, alongside a clean 4-tab Quarz Settings window.
            </p>
            <SiteLink className="arrow-link" href="/download">
              Download Quarz v4.4 for Windows <ArrowRight size={15} aria-hidden="true" />
            </SiteLink>
          </div>
        </div>
        <div className="timeline-item">
          <span className="timeline-mark">
            <Clock3 aria-hidden="true" />
          </span>
          <div>
            <span className="beta-pill">
              <i /> QUARZ v4.3 (v0.4.3)
            </span>
            <h2>7 Signature Animated Themes, Live Theme Gallery &amp; Always-Live Top Bar Telemetry</h2>
            <p>
              Added 7 sculptural, animated non-standard themes alongside Quarz Obsidian—8-Bit Pixel Arcade, Dot-Matrix (Nothing LED), Nixie Digital Tube, Pastel Cloud (3D Claymorphism), Paper Cut (Neo-Brutal Ink), Liquid Prism (flowing iridescent rim), and Mecha HUD—each transforming the Top Bar, Bottom Dock, floating tooltips, popovers, and Agent Center with dedicated micro-animations and a Live Preview Theme Gallery in Settings. Also fixed Top Bar CPU/RAM/GPU telemetry so live hardware sampling always runs whenever the Top Bar is visible.
            </p>
            <SiteLink className="arrow-link" href="/download">
              Download Quarz v4.3 for Windows <ArrowRight size={15} aria-hidden="true" />
            </SiteLink>
          </div>
        </div>
        <div className="timeline-item">
          <span className="timeline-mark">
            <Clock3 aria-hidden="true" />
          </span>
          <div>
            <span className="beta-pill">
              <i /> QUARZ v4.2 (v0.4.2)
            </span>
            <h2>Floating Click-Through Dock Tooltips &amp; True OS Drag-and-Drop Spring-Loading</h2>
            <p>
              Replaced in-dock clipped CSS labels with a dedicated TOPMOST, non-activating, click-through floating tooltip cleanly anchored above every Dock app, folder, and Downloads trigger. Added OS-level drag-hover spring-loading: drag any file, image, or text over a dock icon and hold ~400ms to bring that app straight to the foreground without cancelling your drag, or drop single/multiple files directly onto any app icon to open them immediately.
            </p>
            <SiteLink className="arrow-link" href="/download">
              Download Quarz v4.2 for Windows <ArrowRight size={15} aria-hidden="true" />
            </SiteLink>
          </div>
        </div>
        <div className="timeline-item">
          <span className="timeline-mark">
            <Clock3 aria-hidden="true" />
          </span>
          <div>
            <span className="beta-pill">
              <i /> QUARZ v4.1 (v0.4.1)
            </span>
            <h2>Complete Agent Center &amp; Pico AI Overhaul — 3 Focused Tabs, Borderless Chat &amp; Unified Composer</h2>
            <p>
              Streamlined Agent Center to three zero-clutter surfaces (Pico AI · Agents · Notes), removing legacy Work, Flows, and Link bloat while folding One-Click AI CLI Hooks directly into Agents. Rebuilt Pico AI with a single-row 34px toolbar, borderless editorial AI responses, non-clipping obsidian user bubbles, a Raycast-style composer with inline / slash commands and @ desktop context mentions, a custom 34px Piper TTS audio pill, and 1-click Deep Vibe focus from any AI response.
            </p>
            <SiteLink className="arrow-link" href="/download">
              Download Quarz v4.1 for Windows <ArrowRight size={15} aria-hidden="true" />
            </SiteLink>
          </div>
        </div>
        <div className="timeline-item">
          <span className="timeline-mark">
            <Clock3 aria-hidden="true" />
          </span>
          <div>
            <span className="beta-pill">
              <i /> QUARZ v4 (v0.4.0)
            </span>
            <h2>VELIQ · Quarz v4 — Floating Top Bar, Pure App Dock, Workspaces &amp; Live CPU/RAM/GPU Monitor</h2>
            <p>
              Re-architected VELIQ around two calm, focused surfaces: an Apple/Hyprland-inspired centered Top Bar (Workspaces &amp; Windows Virtual Desktops, dynamic green/amber/red CPU/RAM/GPU Activity Monitor with live sparklines, Full Monthly Calendar with day-linked tasks, Things 3-style Notes &amp; 1-click Deep Vibe focus, Spotlight Command Palette with instant calculator &amp; quick capture, Live Media Island, and inline AI Agent approvals) paired with a pure Bottom App Dock featuring Pinned | Running separation, Middle-Click new windows, live window previews, Downloads Stack, drag-off unpin, and native drag-file-to-open.
            </p>
            <SiteLink className="arrow-link" href="/download">
              Download VELIQ for Windows <ArrowRight size={15} aria-hidden="true" />
            </SiteLink>
          </div>
        </div>
        <div className="timeline-item">
          <span className="timeline-mark">
            <Clock3 aria-hidden="true" />
          </span>
          <div>
            <span className="beta-pill">
              <i /> v0.3.7
            </span>
            <h2>Pico AI Persistence, AI Connect for 7 Providers, Centered 5-Tab Settings &amp; Stability Overhaul</h2>
            <p>
              Shipped persistent disk-backed Pico AI chat history that survives panel close and tab switches mid-stream, first-class PicoCode &amp; PicoStudio auto-discovery and named-pipe HITL approval/cancel bridging, a redesigned centered 5-tab Settings modal with progressive Advanced accordions, Aurora Glass surface &amp; Workspace Kits, zero-jitter Dock resizing with cross-DPI scaling fixes, and native focus protection for dropdowns and file pickers.
            </p>
            <SiteLink className="arrow-link" href="/download">
              Download v0.3.7 for Windows <ArrowRight size={15} aria-hidden="true" />
            </SiteLink>
          </div>
        </div>
        <div className="timeline-item">
          <span className="timeline-mark">
            <Clock3 aria-hidden="true" />
          </span>
          <div>
            <span className="beta-pill">
              <i /> v0.2.0 ATELIER EDITION
            </span>
            <h2>4 Dock Architectures, Macro Ring, Approval Ribbon, 15 Widgets &amp; Signed Updates</h2>
            <p>
              Shipped the orbital S Macro Ring (slots 0–8 with mouse-wheel navigation), 3-zone Edit Dock builder (Left / Center / Right modules, split open &amp; pinned apps, custom widget order), automatic time-of-day Timeline surface switching, Windows wallpaper accent extraction, inline dock Allow / Deny Approval Ribbon, 15 developer widgets (Port Radar, Git Pulse, Docker, Live Log Tailer, Screen Eyedropper + Tailwind token matching, Prompt Vault, Ambient Audio), Taskbar Replacement crash recovery, QA Canvas in Mobile Companion, native EN / TR / ES / DE localization, and signed Tauri v2 auto-updates via veliq-releases.
            </p>
          </div>
        </div>
        <div className="timeline-item">
          <span className="timeline-mark">
            <Clock3 aria-hidden="true" />
          </span>
          <div>
            <span className="beta-pill">
              <i /> FOUNDATION
            </span>
            <h2>Spatial Work Layouts Studio &amp; Management Studio</h2>
            <p>
              Built the multi-monitor Work Layouts studio, drag-to-group Dock app folders, 4 modular dock architectures (Split Islands, Monolith HUD, Kinetic Shelf, Editorial Mono), live state agent badges, Deep Vibe Mode, and the HTTPS/WSS local-network Companion.
            </p>
            <SiteLink className="arrow-link" href="/features">
              Explore all capabilities <ArrowRight size={15} aria-hidden="true" />
            </SiteLink>
          </div>
        </div>
      </section>
    </Shell>
  );
}
