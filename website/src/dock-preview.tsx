import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { DockShellView, type DockShellState } from '../../src/components/DockShell/DockShell';
import { DEFAULT_SETTINGS } from '../../src/hooks/useDockState';
import type { ActivePopover } from '../../src/types/dock';
import { AgentCenterPopover } from '../../src/components/DockWidgets/AgentCenterPopover';
import '../../src/styles/dock.css';
import './dock-preview.css';
import { useDemoWorkspace } from './demo-workspace';

const settings = { ...DEFAULT_SETTINGS, theme: "midnight-glass" as const, iconSize: 38, enabledWidgets: ['agents', 'git', 'pomodoro'] };
const ignore = () => {};
const appNames = ['Editor', 'Terminal', 'Browser', 'Files'];

function Preview() {
  const { agents, telemetry, running, finished, runTests } = useDemoWorkspace();
  const [active, setActive] = useState(0);
  const [panel, setPanel] = useState<ActivePopover>(null);
  const [selectedAgent, setSelectedAgent] = useState(agents.sessions[0].id);
  const [message, setMessage] = useState('');
  const apps = appNames.map((appName, index) => ({
    appKey: appName, appName, exePath: '', iconDataUrl: '/dock-app-' + appName.toLowerCase() + '.png',
    isActive: index === active, isPinned: false,
    windows: [{ hwnd: index + 1, pid: 0, title: appName, appKey: appName, appName,
      exePath: '', isMinimized: false, isActive: index === active }],
  }));
  const session = agents.sessions.find(agent => agent.id === selectedAgent);
  const state: DockShellState = {
    snapshot: {
      apps, activeHwnd: active + 1,
      compositionEnabled: true, isFullscreenHidden: false,
    },
    settings,
    telemetry,
    agentSnapshot: agents,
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
    activateAppGroup: async app => {
      setActive(apps.findIndex(item => item.appKey === app.appKey));
      setPanel(null);
      setMessage('');
    },
    openContextMenu: async () => setMessage('Window menus are available in the Windows app.'),
    openDockMenu: async () => setMessage('The dock menu opens in the Windows app.'),
    reorderPinned: async () => setMessage('Manage pinned apps in the Windows app.'),
    setSettingsOpen: async () => setMessage('Dock settings open in the Windows app.'),
    setActivePopover: async next => { setPanel(next); setMessage(''); },
    toggleAgentCenter: async () => {
      setPanel(current => current === 'agents' ? null : 'agents');
      return false;
    },
    mediaControl: async () => setMessage('Media controls require the Windows app.'),
    openWindowsStart: async () => setMessage('Windows Start opens in the Windows app.'),
    decideApproval: async () => setMessage('Agent approvals require the Windows app.'),
    focusAgentWorkspace: async () => setMessage('Focus IDE requires the Windows app.'),
    toggleDeepVibe: async () => setMessage('Deep Vibe requires the Windows app.'),
    openFolder: async () => setMessage('App folders open in the Windows app.'),
    createAppFolder: async () => null,
    addAppToFolder: async () => setMessage('App folders require the Windows app.'),
    syncContentWidth: ignore,
  };

  return (
    <div className="preview">
      <div className="preview-label">ATLAS <span>Demo workspace</span></div>
      <div className="demo-dock-panel" key={panel}>
        {panel === null && <section key={active} aria-label={apps[active].appName} className="demo-window">
          <div className="demo-window-title">
            <img src={apps[active].iconDataUrl} alt="" width="22" height="22"/>
            <strong>{apps[active].appName}</strong><small>Atlas</small>
          </div>
          {active === 0 && <><p className="demo-file-tab">src / workspace.ts</p>
            <pre><code>{'import { createWorkspace } from "./core";\n\nexport const atlas = createWorkspace({\n  name: "Atlas",\n  branch: "feature/workspace",\n});'}</code></pre>
            <button type="button" onClick={() => setActive(1)}>Open Terminal</button></>}
          {active === 1 && <>
            <pre className="demo-terminal" aria-live="polite"><code>{'PS Atlas> npm test\n\n' + (running ? 'Discovering workspace tests…\nRunning 3 test suites…' : finished ? '✓ workspace.spec.ts\n✓ settings.spec.ts\n✓ companion.spec.ts\n\n12 passed · test-report.json saved' : 'Ready to run the test suite.')}</code></pre>
            {running && <div className="demo-test-progress" aria-hidden="true"><span/></div>}
            <button type="button" disabled={running} onClick={runTests}>{finished ? 'Run again' : 'Run tests'}</button>
            {finished && <button type="button" onClick={() => setPanel('git')}>See Git changes</button>}
          </>}
          {active === 2 && <><p className="demo-file-tab">localhost:3000 / Atlas</p><p>{finished ? 'Workspace checks passed.' : 'Workspace checks are ready.'}</p><button type="button" onClick={() => setActive(1)}>Open test console</button></>}
          {active === 3 && <><p className="demo-file-tab">Atlas / project files</p><pre>{'src/\ntests/\npackage.json' + (finished ? '\ntest-report.json' : '')}</pre>
            {finished && <button type="button" onClick={() => setPanel('git')}>Inspect changed files</button>}</>}
        </section>}
        {panel === 'agents' && <>
          <strong>{agents.analytics.workingCount} working{finished ? ' · 1 needs review' : ''}</strong>
          <div className="demo-agent-list">
            {agents.sessions.map((agent, index) => (
              <button key={agent.id} type="button" aria-pressed={selectedAgent === agent.id}
                aria-label={agent.provider + ': ' + agent.status.replace(/_/g, ' ')}
                onClick={() => setSelectedAgent(agent.id)}
                className={agent.status === 'working' ? 'is-working' : 'needs-review'}>
                <i aria-hidden="true"/>{['Codex', 'Claude', 'Cursor', 'Gemini', 'Antigravity'][index]}
              </button>
            ))}
          </div>
          <p>{session?.currentTask} · {session?.status.replace(/_/g, ' ')}</p>
        </>}
        {panel === 'git' && <><strong>Git · Atlas</strong><p>{telemetry.git?.branch}</p>
          <p>{telemetry.git?.dirtyCount} changed files · {telemetry.git?.ahead} ahead</p>
          {finished && <p>New: test-report.json · Claude Code is waiting for review.</p>}</>}
        {panel === 'pomodoro' && <><strong>Focus timer</strong><p>25 minute focus session</p></>}
        {panel === 'calendar' && <><strong>Calendar</strong><p>{new Date().toLocaleDateString(undefined, { dateStyle: 'full' })}</p></>}
      </div>
      <div role="status">{message && <span className="preview-message" key={message}>{message}</span>}</div>
      <DockShellView state={state} />
    </div>
  );
}

document.body.classList.toggle('editorial-preview', new URLSearchParams(location.search).get('scene') === 'editorial');
function AgentPreview() {
  const { agents } = useDemoWorkspace();
  const [notice, setNotice] = useState('');
  const requiresHost = () => setNotice('Open VELIQ on Windows to manage workspace data.');
  return (
    <main className="agent-preview-surface">
      <h1>Agent Center</h1>
      <p>Interactive demo · Atlas</p>
      <AgentCenterPopover agentSnapshot={agents} hookStatuses={[]}
        onFocusWorkspace={requiresHost} onDismissSession={requiresHost}
        onAddTask={requiresHost} onToggleTask={requiresHost} onDeleteTask={requiresHost}
        onInstallHook={requiresHost} onUninstallHook={requiresHost}/>
      <p role="status">{notice}</p>
    </main>
  );
}

const showAgents = new URLSearchParams(location.search).get('view') === 'agent-center';
createRoot(document.getElementById('root')!).render(showAgents ? <AgentPreview /> : <Preview />);
