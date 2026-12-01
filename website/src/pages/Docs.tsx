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
    '5-Tab Centered Settings & Atelier Surfaces',
    'Click the gear icon on the dock or right-click the bar → Edit Dock to open the centered 5-tab Settings studio (General & Dock, Appearance, Widgets & Kits, AI & Connect, System). Switch between English, Turkish, Spanish, and German, pick Parchment, Nocturne, Aurora Glass, or automatic Timeline surfaces, and expand Advanced accordions only when you need fine-grained tuning.',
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
    'Agent Center, Pico AI & dockctl CLI',
    'Open Agent Center for six focused views: Pico AI (persistent local LLM chat & document Vault), Notes, Agents (live sessions, Deep Vibe sprint, pending Allow/Deny approvals & Prompt Vault), Work (Dev Port Radar & Git WIP checkpoints), Flows, and Link (1-click hooks for 5 CLIs, auto-connected PicoCode & PicoStudio, plus Mobile Companion). Run dockctl fetch, dockctl status, or dockctl mcp anytime.',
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
  [
    'developers',
    'Developer Kit & Open Interfaces',
    'VELIQ exposes its integration surface openly so developers can inspect installer verification, automate workspace tasks, and connect custom AI CLIs or MCP clients without touching the desktop core.',
  ],
  [
    'pipe-protocol',
    'dockctl CLI, Named Pipe & Hook Schema',
    'External scripts and AI providers talk to the running desktop host over the local Windows Named Pipe \\\\.\\pipe\\veliq-agent-events or via the bundled dockctl binary.',
  ],
  [
    'mcp-tools',
    'Built-in stdio MCP Server (dockctl mcp)',
    'Run dockctl mcp as a standard stdio Model Context Protocol (2024-11-05) server so editors and autonomous agents can query tasks, create todos, mark work done, or emit live status updates.',
  ],
] as const;

const HOOK_PAYLOAD_SAMPLE = `{
  "hook_event_name": "PermissionRequest",
  "session_id": "sess-01",
  "cwd": "C:\\\\Projects\\\\my-app",
  "tool_name": "Bash",
  "taskTitle": "Run test suite"
}`;

const MCP_CONFIG_SAMPLE = `{
  "mcpServers": {
    "veliq": {
      "command": "dockctl",
      "args": ["mcp"]
    }
  }
}`;

const VERIFY_INSTALLER_SAMPLE = `irm 'https://veliq.online/install.ps1' -OutFile install.ps1
(Get-FileHash .\\veliq_0.3.7_x64-setup.exe -Algorithm SHA256).Hash`;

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
                  Download v0.3.7 installers <ArrowRight size={15} aria-hidden="true" />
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
              {id === 'developers' && (
                <>
                  <div className="docs-spec-grid">
                    <div className="docs-spec-card">
                      <b>Open Contracts</b>
                      <p>
                        Named Pipe events, <code>dockctl</code> CLI &amp; stdio MCP tools, AI hook adapters (<code>claude-code</code>, <code>codex</code>, <code>cursor</code>, <code>antigravity</code>), and installer verification scripts.
                      </p>
                    </div>
                    <div className="docs-spec-card">
                      <b>Local State Paths</b>
                      <p>
                        <code>%APPDATA%\com.veliq.dock\dock_settings.json</code>, <code>dock_layouts.json</code>, and <code>%LOCALAPPDATA%\veliq\taskbar_recovery.json</code>.
                      </p>
                    </div>
                  </div>
                  <div className="docs-code-card">
                    <div className="docs-code-head">
                      <span>Inspectable Installer &amp; SHA-256 Check</span>
                      <div className="docs-code-actions">
                        <a
                          href="/install.ps1"
                          target="_blank"
                          rel="noreferrer"
                          className="docs-inline-link"
                        >
                          View install.ps1
                        </a>
                        <button
                          type="button"
                          className="docs-code-copy"
                          onClick={() => copyCmd(VERIFY_INSTALLER_SAMPLE)}
                        >
                          {copiedCmd === VERIFY_INSTALLER_SAMPLE ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    </div>
                    <pre className="docs-code-pre">
                      <code>{VERIFY_INSTALLER_SAMPLE}</code>
                    </pre>
                  </div>
                </>
              )}
              {id === 'pipe-protocol' && (
                <>
                  <div className="docs-cli-row" role="group" aria-label="Copy dockctl task commands">
                    {[
                      'dockctl emit --provider custom --event session_started --workspace "C:\\repo" --task "Indexing"',
                      'dockctl task list',
                      'dockctl task add "C:\\repo" "Ship release" custom',
                    ].map((cmd) => (
                      <button
                        key={cmd}
                        type="button"
                        className="docs-cli-chip"
                        aria-label={`Copy ${cmd}`}
                        onClick={() => copyCmd(cmd)}
                      >
                        <code>{cmd}</code>
                        <span>{copiedCmd === cmd ? 'Copied' : 'Copy'}</span>
                      </button>
                    ))}
                  </div>
                  <div className="docs-code-card">
                    <div className="docs-code-head">
                      <span>Stdin Hook JSON Payload (\\.\pipe\veliq-agent-events)</span>
                      <button
                        type="button"
                        className="docs-code-copy"
                        onClick={() => copyCmd(HOOK_PAYLOAD_SAMPLE)}
                      >
                        {copiedCmd === HOOK_PAYLOAD_SAMPLE ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <pre className="docs-code-pre">
                      <code>{HOOK_PAYLOAD_SAMPLE}</code>
                    </pre>
                  </div>
                </>
              )}
              {id === 'mcp-tools' && (
                <>
                  <div className="docs-spec-grid">
                    <div className="docs-spec-card">
                      <b>veliq_list_tasks / veliq_add_task / veliq_complete_task</b>
                      <p>
                        Read workspace-scoped project tasks, create follow-up items with optional <code>provider</code> metadata, or toggle completion by <code>taskId</code>.
                      </p>
                    </div>
                    <div className="docs-spec-card">
                      <b>veliq_emit_status</b>
                      <p>
                        Push live <code>provider</code>, <code>event</code>, <code>sessionId</code>, <code>workspacePath</code>, and <code>taskTitle</code> updates directly to the dock ribbon.
                      </p>
                    </div>
                  </div>
                  <div className="docs-code-card">
                    <div className="docs-code-head">
                      <span>MCP Client Config (stdio)</span>
                      <button
                        type="button"
                        className="docs-code-copy"
                        onClick={() => copyCmd(MCP_CONFIG_SAMPLE)}
                      >
                        {copiedCmd === MCP_CONFIG_SAMPLE ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <pre className="docs-code-pre">
                      <code>{MCP_CONFIG_SAMPLE}</code>
                    </pre>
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
