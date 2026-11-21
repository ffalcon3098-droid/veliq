import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { AI_PROVIDERS } from '../data/productData';
import { Shell } from '../components/LayoutShell';
import { Eyebrow, PageHero, SiteLink } from '../components/SiteLink';

const DOC_SECTIONS = [
  [
    'install',
    'Install VELIQ & Auto-Updater',
    'VELIQ is a native Windows desktop application built with Tauri v2 and WebView2. Download either the NSIS .exe setup or .msi installer from the Download page. Future releases update passively via signed Minisign manifests from veliq-releases.',
  ],
  [
    'first-launch',
    'Atelier Studio & Languages',
    'Click the gear icon on the dock or right-click the bar → Edit Dock to open Management Studio. Switch between English, Turkish, Spanish, and German, choose Parchment, Nocturne, or automatic time-of-day Timeline aesthetic, sample a matching accent color from your Windows wallpaper, and fine-tune per-element radius, opacity, shadow depth, and Reduced Motion.',
  ],
  [
    'dock',
    '4 Architectures, Edit Dock & Macro Ring',
    'Switch between Split Islands, Monolith HUD, Kinetic Shelf, and Editorial Mono, reorder modules freely across Left, Center, and Right zones, and split pinned apps from open windows. Click the circular S button or press Ctrl+Alt+L to open the Macro Ring (slots 1–8 plus slot 0 Last-State Resume) and scroll with your mouse wheel to swap desk layouts.',
  ],
  [
    'taskbar',
    'Taskbar Replacement & Crash Recovery',
    'Enable Taskbar Replacement in Behavior & Mode to reserve screen space via Windows SHAppBar and hide the native Windows taskbar cleanly. Every hide/auto-hide change records a local taskbar_recovery.json marker so a crashed or force-closed session automatically restores your Windows taskbar on next launch.',
  ],
  [
    'agents',
    'Vibe-Coder Agent Center & dockctl CLI',
    'Open Agent Center for three views: Vibe (25/50/90m Deep Vibe sprint, Ambient Lo-Fi/Rain/Cafe soundscape, pending Allow/Deny approvals & Prompt Vault), Workspace (To-Do checklist, live Dev Port Radar & Git WIP checkpoints), and Connect (1-click AI CLI hooks & Mobile Companion). Run dockctl fetch, dockctl status, or dockctl mcp anytime.',
  ],
  [
    'companion',
    'Pair a LAN Companion & QA Canvas',
    'Enable HTTPS/WSS Companion Host in Settings → Companion & Mobile or Agent Center → Connect, scan the QR code from Safari or Chrome on the same Wi-Fi, and approve the device on desktop. Use Now / Do / Note modes or upload and annotate screenshots on QA Canvas directly to project tasks.',
  ],
  [
    'troubleshooting',
    'Troubleshooting',
    'If agent activity is missing, open Connect in Agent Center to verify the provider CLI hook is enabled and run dockctl status. If wallpaper accent extraction reports no image, select an image file as your Windows desktop background or pick a curated swatch in Appearance.',
  ],
  [
    'remove',
    'Uninstall and remove local data',
    'Uninstall VELIQ from Windows Settings → Apps → Installed apps. Provider hook setup backs up existing configs as .veliq.bak; dock settings, SQLite agent state, and saved layouts live locally inside your Windows AppData directory.',
  ],
] as const;

export function Docs() {
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const copyCmd = (cmd: string) => {
    navigator.clipboard?.writeText(cmd).catch(() => {});
    setCopiedCmd(cmd);
    window.setTimeout(() => setCopiedCmd((c) => (c === cmd ? null : c)), 1400);
  };

  return (
    <Shell>
      <PageHero
        eyebrow="DOCUMENTATION"
        title={
          <>
            A good place
            <br />
            to <span>start.</span>
          </>
        }
        copy="Get oriented with the 4 dock architectures, 3-zone Edit Dock, Macro Ring, Taskbar Replacement recovery, Vibe Agent Center, dockctl CLI, and LAN Companion."
      />
      <div className="docs-layout">
        <aside className="docs-toc">
          <b>ON THIS PAGE</b>
          {DOC_SECTIONS.map(([id, title]) => (
            <SiteLink href={`#${id}`} key={id}>
              {title}
            </SiteLink>
          ))}
        </aside>
        <div className="docs-content">
          {DOC_SECTIONS.map(([id, title, body], i) => (
            <article id={id} key={id}>
              <Eyebrow>GUIDE {String(i + 1).padStart(2, '0')}</Eyebrow>
              <h2>{title}</h2>
              <p>{body}</p>
              {id === 'install' && (
                <SiteLink href="/download" className="arrow-link">
                  Download v0.2.0 installers <ArrowRight size={15} aria-hidden="true" />
                </SiteLink>
              )}
              {id === 'dock' && (
                <div className="docs-shortcut-strip">
                  <span>
                    <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>L</kbd> Macro Ring
                  </span>
                  <span>
                    <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>V</kbd> Deep Vibe
                  </span>
                  <span>
                    <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>A</kbd> Agent Center
                  </span>
                </div>
              )}
              {id === 'agents' && (
                <>
                  <div className="provider-inline">
                    {AI_PROVIDERS.map((a) => (
                      <span key={a.name}>
                        <i className={`tool-glyph ${a.tone}`}>{a.code[0]}</i>
                        {a.name}
                      </span>
                    ))}
                  </div>
                  <div className="docs-cli-row" role="group" aria-label="Copy dockctl CLI commands">
                    {['dockctl fetch', 'dockctl status', 'dockctl mcp', 'dockctl emit'].map((cmd) => (
                      <button
                        key={cmd}
                        type="button"
                        className="docs-cli-chip"
                        aria-label={`Copy ${cmd} command`}
                        onClick={() => copyCmd(cmd)}
                      >
                        <code>{cmd}</code>
                        <span>{copiedCmd === cmd ? 'Copied' : 'Copy'}</span>
                      </button>
                    ))}
                    <span className="sr-only" aria-live="polite">
                      {copiedCmd ? `${copiedCmd} copied to clipboard` : ''}
                    </span>
                  </div>
                </>
              )}
            </article>
          ))}
        </div>
      </div>
    </Shell>
  );
}
