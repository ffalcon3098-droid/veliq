import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { DockShellView, type DockShellState } from '../../src/components/DockShell/DockShell';
import { DEFAULT_SETTINGS } from '../../src/hooks/useDockState';
import type {
  ActivePopover,
  AppGroupingMode,
  DockTheme,
  DockZoneLayout,
} from '../../src/types/dock';
import '../../src/styles/dock.css';
import './dock-preview.css';
import { useDemoWorkspace } from './demo-workspace';

const ARCH_THEMES: { id: Extract<DockTheme, 'split-islands' | 'monolith-hud' | 'kinetic-shelf' | 'editorial-mono'>; label: string }[] = [
  { id: 'split-islands', label: 'Split Islands' },
  { id: 'monolith-hud', label: 'Monolith HUD' },
  { id: 'kinetic-shelf', label: 'Kinetic Shelf' },
  { id: 'editorial-mono', label: 'Editorial Mono' },
];

const ZONE_PRESETS: Record<'classic' | 'balanced' | 'centered', DockZoneLayout> = {
  classic: {
    left: ['start', 'apps'],
    center: [],
    right: ['agents', 'widgets', 'layouts', 'clock', 'settings'],
  },
  balanced: {
    left: ['start', 'agents'],
    center: ['apps'],
    right: ['widgets', 'layouts', 'clock', 'settings'],
  },
  centered: {
    left: ['agents', 'widgets'],
    center: ['start', 'apps'],
    right: ['layouts', 'clock', 'settings'],
  },
};

const initialThemeParam = new URLSearchParams(location.search).get('theme');
const INITIAL_THEME: DockTheme =
  initialThemeParam === 'monolith-hud' ||
  initialThemeParam === 'kinetic-shelf' ||
  initialThemeParam === 'editorial-mono' ||
  initialThemeParam === 'split-islands'
    ? initialThemeParam
    : 'split-islands';

const baseSettings = {
  ...DEFAULT_SETTINGS,
  iconSize: 38,
  enabledWidgets: ['agents', 'git', 'ports', 'pomodoro'],
};
const ignore = () => {};
const appNames = ['Editor', 'Terminal', 'Browser', 'Files'];

function Preview() {
  const { agents, telemetry, running, finished, runTests, stamp } = useDemoWorkspace();
  const [active, setActive] = useState(0);
  const [panel, setPanel] = useState<ActivePopover>(null);
  const [archTheme, setArchTheme] = useState<DockTheme>(INITIAL_THEME);
  const [zonePreset, setZonePreset] = useState<'classic' | 'balanced' | 'centered'>('balanced');
  const [appGrouping, setAppGrouping] = useState<AppGroupingMode>('split');
  const [selectedAgent, setSelectedAgent] = useState(agents.sessions[0].id);
  const [approvalDismissed, setApprovalDismissed] = useState<'allow' | 'deny' | null>(null);
  const [message, setMessage] = useState('');

  const settings = {
    ...baseSettings,
    theme: archTheme,
    dockLayout: ZONE_PRESETS[zonePreset],
    appGrouping,
  };

  const pendingApprovals =
    approvalDismissed === null
      ? [
          {
            id: 'demo-apr-1',
            sessionId: 'claude-code',
            provider: 'Claude Code',
            projectId: 'atlas',
            projectName: 'Atlas',
            workspacePath: 'Atlas',
            toolName: 'Bash',
            summary: 'cargo test --manifest-path src-tauri/Cargo.toml',
            canRemoteDecide: true,
            createdAt: stamp,
          },
        ]
      : [];

  const liveAgents = {
    ...agents,
    pendingApprovals,
    analytics: {
      ...agents.analytics,
      needsApprovalCount: pendingApprovals.length,
    },
  };

  const apps = appNames.map((appName, index) => ({
    appKey: appName,
    appName,
    exePath: '',
    iconDataUrl: '/dock-app-' + appName.toLowerCase() + '.png',
    isActive: index === active,
    isPinned: index < 2,
    windows: [
      {
        hwnd: index + 1,
        pid: 0,
        title: appName,
        appKey: appName,
        appName,
        exePath: '',
        isMinimized: false,
        isActive: index === active,
      },
    ],
  }));
  const session = liveAgents.sessions.find((agent) => agent.id === selectedAgent);

  const state: DockShellState = {
    snapshot: {
      apps,
      activeHwnd: active + 1,
      compositionEnabled: true,
      isFullscreenHidden: false,
    },
    settings,
    telemetry,
    agentSnapshot: liveAgents,
    companionStatus: {
      enabled: false,
      running: false,
      port: 47832,
      mdnsActive: false,
      activeDeviceCount: 0,
    },
    notes: [],
    pomodoroSeconds: 25 * 60,
    pomodoroRunning: false,
    vibeActive: false,
    vibeSeconds: 0,
    statusMessage: null,
    settingsOpen: false,
    panelState: { kind: 'none', popoverId: null, contextAppKey: null, sourceLabel: 'preview' },
    openTaskbarSettings: async () => setMessage('Taskbar settings open in Windows.'),
    quit: async () => setMessage('This dock is a browser preview.'),
    activePopover: panel,
    initialized: true,
    activateAppGroup: async (app) => {
      setActive(apps.findIndex((item) => item.appKey === app.appKey));
      setPanel(null);
      setMessage('');
    },
    openContextMenu: async () => setMessage('Window menus are available in the Windows app.'),
    openDockMenu: async () => setMessage('The dock menu opens in the Windows app.'),
    reorderPinned: async () => setMessage('Manage pinned apps in the Windows app.'),
    setSettingsOpen: async () => setMessage('Dock settings open in the Windows app.'),
    setActivePopover: async (next) => {
      setPanel(next);
      setMessage('');
    },
    toggleAgentCenter: async () => {
      setPanel((current) => (current === 'agents' ? null : 'agents'));
      return false;
    },
    mediaControl: async () => setMessage('Media controls require the Windows app.'),
    openWindowsStart: async () => setMessage('Windows Start opens in the Windows app.'),
    decideApproval: async (_id, allow) => {
      setApprovalDismissed(allow ? 'allow' : 'deny');
      setMessage(
        allow
          ? 'Allowed Claude Code tool call via inline dock ribbon.'
          : 'Denied Claude Code tool call safely.'
      );
    },
    focusAgentWorkspace: async () => setMessage('Focus IDE requires the Windows app.'),
    toggleDeepVibe: async () => setMessage('Deep Vibe runs natively in the Windows app.'),
    openFolder: async () => setMessage('App folders open in the Windows app.'),
    createAppFolder: async () => null,
    addAppToFolder: async () => setMessage('App folders require the Windows app.'),
    syncContentWidth: ignore,
  };

  return (
    <div className="preview">
      <div className="preview-label">
        ATLAS <span>{ARCH_THEMES.find((t) => t.id === archTheme)?.label ?? 'Dock'}</span>
      </div>
      <div className="preview-zone-bar" role="group" aria-label="Edit Dock preview">
        {ARCH_THEMES.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={archTheme === item.id}
            className={archTheme === item.id ? 'is-active' : ''}
            onClick={() => setArchTheme(item.id)}
          >
            {item.label}
          </button>
        ))}
        {(['balanced', 'centered'] as const).map((preset) => (
          <button
            key={preset}
            type="button"
            aria-pressed={zonePreset === preset}
            className={zonePreset === preset ? 'is-active' : ''}
            onClick={() => setZonePreset(preset)}
          >
            {preset[0].toUpperCase() + preset.slice(1)}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={appGrouping === 'split'}
          className={appGrouping === 'split' ? 'is-active' : ''}
          onClick={() => setAppGrouping((g) => (g === 'split' ? 'combined' : 'split'))}
          title="Split pinned and open apps"
        >
          Split
        </button>
        {approvalDismissed !== null && (
          <button
            type="button"
            onClick={() => {
              setApprovalDismissed(null);
              setMessage('');
            }}
          >
            Prompt
          </button>
        )}
      </div>
      <div className="demo-dock-panel" key={panel}>
        {panel === null && (
          <section key={active} aria-label={apps[active].appName} className="demo-window">
            <div className="demo-window-title">
              <img src={apps[active].iconDataUrl} alt="" width="22" height="22" />
              <strong>{apps[active].appName}</strong>
              <small>Atlas</small>
            </div>
            {active === 0 && (
              <>
                <p className="demo-file-tab">src / workspace.ts</p>
                <pre>
                  <code>
                    {
                      'import { createWorkspace } from "./core";\n\nexport const atlas = createWorkspace({\n  name: "Atlas",\n  branch: "feature/workspace",\n});'
                    }
                  </code>
                </pre>
                <button type="button" onClick={() => setActive(1)}>
                  Open Terminal
                </button>
              </>
            )}
            {active === 1 && (
              <>
                <pre className="demo-terminal" aria-live="polite">
                  <code>
                    {'PS Atlas> npm test\n\n' +
                      (running
                        ? 'Discovering workspace tests…\nRunning 3 test suites…'
                        : finished
                        ? '✓ workspace.spec.ts\n✓ settings.spec.ts\n✓ companion.spec.ts\n\n12 passed · test-report.json saved'
                        : 'Ready to run the test suite.')}
                  </code>
                </pre>
                {running && (
                  <div className="demo-test-progress" aria-hidden="true">
                    <span />
                  </div>
                )}
                <button type="button" disabled={running} onClick={runTests}>
                  {finished ? 'Run again' : 'Run tests'}
                </button>
                {finished && (
                  <button type="button" onClick={() => setPanel('git')}>
                    See Git changes
                  </button>
                )}
              </>
            )}
            {active === 2 && (
              <>
                <p className="demo-file-tab">localhost:3000 / Atlas</p>
                <p>{finished ? 'Workspace checks passed.' : 'Workspace checks are ready.'}</p>
                <button type="button" onClick={() => setActive(1)}>
                  Open test console
                </button>
              </>
            )}
            {active === 3 && (
              <>
                <p className="demo-file-tab">Atlas / project files</p>
                <pre>{'src/\ntests/\npackage.json' + (finished ? '\ntest-report.json' : '')}</pre>
                {finished && (
                  <button type="button" onClick={() => setPanel('git')}>
                    Inspect changed files
                  </button>
                )}
              </>
            )}
          </section>
        )}
        {panel === 'agents' && (
          <>
            <strong>
              {liveAgents.analytics.workingCount} working
              {pendingApprovals.length > 0 ? ' · 1 needs approval' : ''}
            </strong>
            <div className="demo-agent-list">
              {liveAgents.sessions.map((agent, index) => (
                <button
                  key={agent.id}
                  type="button"
                  aria-pressed={selectedAgent === agent.id}
                  aria-label={agent.provider + ': ' + agent.status.replace(/_/g, ' ')}
                  onClick={() => setSelectedAgent(agent.id)}
                  className={agent.status === 'working' ? 'is-working' : 'needs-review'}
                >
                  <i aria-hidden="true" />
                  {['Codex', 'Claude', 'Cursor', 'Gemini', 'Antigravity'][index]}
                </button>
              ))}
            </div>
            <p>
              {session?.currentTask} · {session?.status.replace(/_/g, ' ')}
            </p>
          </>
        )}
        {panel === 'git' && (
          <>
            <strong>Git · Atlas</strong>
            <p>{telemetry.git?.branch}</p>
            <p>
              {telemetry.git?.dirtyCount} changed files · {telemetry.git?.ahead} ahead
            </p>
            {finished && <p>New: test-report.json · Claude Code is waiting for review.</p>}
          </>
        )}
        {panel === 'ports' && (
          <>
            <strong>Dev Port Radar · {telemetry.ports.lanIp}</strong>
            <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
              {telemetry.ports.ports.map((p) => (
                <div
                  key={p.port}
                  className="agent-port-row"
                  style={{ background: '#eee6ef', borderColor: '#c9bad4', color: '#322447' }}
                >
                  <div className="agent-port-info">
                    <span className="port-live-dot" aria-hidden="true" />
                    <strong style={{ fontFamily: 'ui-monospace, monospace' }}>:{p.port}</strong>
                    <span>{p.processName}</span>
                  </div>
                  <span style={{ fontSize: 10, color: '#584079', fontWeight: 600 }}>
                    Open · Copy · Stop
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
        {panel === 'pomodoro' && (
          <>
            <strong>Focus timer</strong>
            <p>25 minute focus session</p>
          </>
        )}
        {panel === 'calendar' && (
          <>
            <strong>Calendar</strong>
            <p>{new Date().toLocaleDateString(undefined, { dateStyle: 'full' })}</p>
          </>
        )}
      </div>
      <div role="status">{message && <span className="preview-message" key={message}>{message}</span>}</div>
      <DockShellView state={state} />
    </div>
  );
}

document.body.classList.toggle(
  'editorial-preview',
  new URLSearchParams(location.search).get('scene') === 'editorial'
);

const DEMO_HOOKS = [
  { provider: 'claude-code', displayName: 'Claude Code', configPath: '~/.claude/settings.json', installed: true },
  { provider: 'codex', displayName: 'Codex CLI', configPath: '~/.codex/config.toml', installed: true },
  { provider: 'cursor', displayName: 'Cursor', configPath: '~/.cursor/hooks.json', installed: true },
  { provider: 'antigravity', displayName: 'Antigravity', configPath: '~/.gemini/config/hooks.json', installed: true },
  { provider: 'gemini-cli', displayName: 'Gemini CLI', configPath: '~/.gemini/settings.json', installed: false },
];

function AgentPreview() {
  const { agents, telemetry } = useDemoWorkspace();
  const [tab, setTab] = useState<'vibe' | 'workspace' | 'connect'>('vibe');
  const [vibeMinutes, setVibeMinutes] = useState<25 | 50 | 90>(50);
  const [ambient, setAmbient] = useState<'Lo-Fi' | 'Rain' | 'Cafe'>('Lo-Fi');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [hookState, setHookState] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(DEMO_HOOKS.map((h) => [h.provider, h.installed]))
  );
  const [notice, setNotice] = useState('');

  return (
    <main className="agent-preview-surface modern-agent-preview">
      <div className="modern-agent-head">
        <div>
          <h1>Agent Center</h1>
          <p>Atlas · Vibe / Workspace / Connect</p>
        </div>
        <div className="modern-agent-tabs" role="tablist" aria-label="Agent Center tabs">
          {(['vibe', 'workspace', 'connect'] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              className={`agent-tab-btn ${tab === t ? 'is-active' : ''}`}
              onClick={() => setTab(t)}
            >
              {t[0].toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {tab === 'vibe' && (
        <div className="modern-agent-body" role="tabpanel">
          <div className="vibe-strip-card">
            <div className="vibe-strip-row">
              <strong>Deep Vibe Focus · {vibeMinutes}m</strong>
              <div className="vibe-pills">
                {([25, 50, 90] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={vibeMinutes === m ? 'is-selected' : ''}
                    onClick={() => setVibeMinutes(m)}
                  >
                    {m}m
                  </button>
                ))}
              </div>
            </div>
            <div className="vibe-strip-row">
              <span>Ambient: {ambient}</span>
              <div className="vibe-pills">
                {(['Lo-Fi', 'Rain', 'Cafe'] as const).map((track) => (
                  <button
                    key={track}
                    type="button"
                    className={ambient === track ? 'is-selected' : ''}
                    onClick={() => setAmbient(track)}
                  >
                    {track}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="agent-prompt-box">
            <span>Prompt Vault · 1-Click Copy</span>
            <button
              type="button"
              onClick={() => {
                setCopiedPrompt(true);
                setTimeout(() => setCopiedPrompt(false), 1200);
              }}
            >
              {copiedPrompt ? 'Copied!' : 'Copy Review Prompt'}
            </button>
          </div>

          <div className="agent-session-mini-list">
            {agents.sessions.slice(0, 3).map((s) => (
              <div key={s.id} className="agent-session-mini">
                <i className={`dot-${s.status}`} aria-hidden="true" />
                <div>
                  <b>{s.provider}</b>
                  <small>{s.currentTask}</small>
                </div>
                <span>{s.status.replace(/_/g, ' ')}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'workspace' && (
        <div className="modern-agent-body" role="tabpanel">
          <div className="vibe-strip-card">
            <div className="vibe-strip-row">
              <strong>Dev Port Radar · {telemetry.ports.lanIp}</strong>
              <span className="git-pill">{telemetry.git?.branch} · {telemetry.git?.dirtyCount} dirty</span>
            </div>
            <div className="port-mini-list">
              {telemetry.ports.ports.map((p) => (
                <div key={p.port} className="port-mini-row">
                  <span>
                    <i className="port-dot" aria-hidden="true" />
                    <code>:{p.port}</code> {p.processName}
                  </span>
                  <button
                    type="button"
                    onClick={() => setNotice(`Simulated LAN copy: ${p.lanUrl}`)}
                  >
                    Copy LAN
                  </button>
                </div>
              ))}
            </div>
          </div>
          <div className="agent-prompt-box">
            <span>Git WIP Checkpoint · {telemetry.git?.lastCommit}</span>
            <button
              type="button"
              onClick={() => setNotice('WIP Checkpoint runs on Windows host.')}
            >
              Save WIP
            </button>
          </div>
        </div>
      )}

      {tab === 'connect' && (
        <div className="modern-agent-body" role="tabpanel">
          <div className="hook-mini-grid">
            {DEMO_HOOKS.map((h) => (
              <div key={h.provider} className="hook-mini-row">
                <div>
                  <b>{h.displayName}</b>
                  <small>{h.configPath}</small>
                </div>
                <button
                  type="button"
                  className={hookState[h.provider] ? 'is-installed' : ''}
                  onClick={() => {
                    setHookState((prev) => ({ ...prev, [h.provider]: !prev[h.provider] }));
                    setNotice(`${h.displayName} hook ${hookState[h.provider] ? 'paused' : 'enabled'} in demo.`);
                  }}
                >
                  {hookState[h.provider] ? 'Installed' : '1-Click Hook'}
                </button>
              </div>
            ))}
          </div>
          <pre className="dockctl-mini-card">{`$ dockctl fetch\nDaemon: online (\\\\.\\pipe\\veliq-agent-events)\nSurface: timeline · Dock: split-islands`}</pre>
        </div>
      )}

      {notice && <p className="modern-agent-notice" role="status">{notice}</p>}
    </main>
  );
}

const showAgents = new URLSearchParams(location.search).get('view') === 'agent-center';
createRoot(document.getElementById('root')!).render(showAgents ? <AgentPreview /> : <Preview />);
