import { useEffect, useState } from 'react';
import { DEFAULT_TELEMETRY, EMPTY_AGENTS } from '../../src/hooks/useDockState';
import type { AgentCenterSnapshot, AgentSession, WidgetTelemetrySnapshot } from '../../src/types/dock';

const providers = [
  ['codex', 'Run the test suite'],
  ['claude-code', 'Review the settings flow'],
  ['cursor', 'Update the component library'],
  ['gemini-cli', 'Check the build output'],
  ['antigravity', 'Review the desktop layout'],
] as const;

const testKey = 'veliq.website.demo-test-start';
const duration = 2400;

function readTestStart() {
  const value = Number(window.localStorage.getItem(testKey));
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function useDemoWorkspace() {
  const [started, setStarted] = useState(readTestStart);
  const [finished, setFinished] = useState(() => started > 0 && Date.now() - started >= duration);

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === testKey || event.key === null) setStarted(readTestStart());
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  useEffect(() => {
    const remaining = started ? duration - (Date.now() - started) : Infinity;
    setFinished(remaining <= 0);
    if (remaining <= 0 || !Number.isFinite(remaining)) return;
    const timer = window.setTimeout(() => setFinished(true), remaining);
    return () => window.clearTimeout(timer);
  }, [started]);

  function runTests() {
    const next = Date.now();
    window.localStorage.setItem(testKey, String(next));
    setFinished(false);
    setStarted(next);
  }

  const running = started > 0 && !finished;
  const stamp = new Date(started || Date.now() - 45_000).toISOString();
  const sessions: AgentSession[] = providers.map(([provider, task], index) => ({
    id: provider, provider, currentTask: task, projectId: 'atlas', projectName: 'Atlas',
    startedAt: stamp, lastEventAt: stamp, statusConfidence: 'confirmed',
    status: index === 0
      ? (running ? 'working' : finished ? 'done' : 'idle')
      : index === 1 && finished ? 'needs_approval' : 'working',
  }));
  const agents: AgentCenterSnapshot = {
    ...EMPTY_AGENTS, sessions,
    projects: [{ id: 'atlas', name: 'Atlas', workspacePath: 'Atlas', lastActiveAt: stamp }],
    analytics: { ...EMPTY_AGENTS.analytics,
      workingCount: sessions.filter(session => session.status === 'working').length,
      needsApprovalCount: finished ? 1 : 0, doneCount: finished ? 1 : 0, idleCount: started ? 0 : 1 },
  };
  const telemetry: WidgetTelemetrySnapshot = {
    ...DEFAULT_TELEMETRY,
    ports: {
      lanIp: '192.168.1.42',
      ports: [
        { port: 1420, pid: 4120, processName: 'vite', exePath: null, localUrl: 'http://localhost:1420', lanUrl: 'http://192.168.1.42:1420', killable: true },
        { port: 3000, pid: 8820, processName: 'node', exePath: null, localUrl: 'http://localhost:3000', lanUrl: 'http://192.168.1.42:3000', killable: true },
      ],
    },
    git: { workspacePath: 'Atlas', repoName: 'Atlas', branch: 'feature/workspace',
      dirtyCount: finished ? 3 : 2, ahead: 1, behind: 0, lastCommit: 'Tidy workspace controls', isGitRepo: true },
  };
  return { agents, telemetry, stamp, running, finished, runTests };
}
