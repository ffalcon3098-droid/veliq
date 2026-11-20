import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Bot,
  Check,
  CheckCircle2,
  ExternalLink,
  FolderGit2,
  Plug,
  Plus,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import type {
  AgentCenterSnapshot,
  AgentStatus,
  ProviderHookStatus,
} from "../../types/dock";

interface AgentCenterPopoverProps {
  agentSnapshot: AgentCenterSnapshot;
  hookStatuses: ProviderHookStatus[];
  onFocusWorkspace: (
    workspacePath: string | null | undefined,
    provider: string
  ) => void;
  onDismissSession: (sessionId: string) => void;
  onAddTask: (workspacePath: string, title: string) => void;
  onToggleTask: (taskId: string) => void;
  onDeleteTask: (taskId: string) => void;
  onInstallHook: (provider: string) => void;
  onUninstallHook: (provider: string) => void;
}

type AgentTab = "live" | "tasks" | "hooks";

function formatDurationMinutes(secs: number): string {
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${m}m`;
}

function statusLabel(status: AgentStatus): string {
  switch (status) {
    case "needs_approval":
      return "Needs approval";
    case "working":
      return "Working";
    case "done":
      return "Done";
    case "error":
      return "Error";
    case "idle":
      return "Idle";
    default:
      return "Disconnected";
  }
}

function providerDisplay(provider: string): string {
  switch (provider.toLowerCase()) {
    case "claude-code":
      return "Claude Code";
    case "antigravity":
      return "Antigravity";
    case "grok":
      return "Grok";
    case "cursor":
      return "Cursor";
    case "gemini-cli":
      return "Gemini CLI";
    case "codex":
      return "Codex CLI";
    case "freeforge":
      return "FreeForge";
    default:
      return provider;
  }
}

function formatAge(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const sec = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  return `${Math.floor(min / 60)}h ago`;
}

export const AgentCenterPopover: React.FC<AgentCenterPopoverProps> = ({
  agentSnapshot,
  hookStatuses,
  onFocusWorkspace,
  onDismissSession,
  onAddTask,
  onToggleTask,
  onDeleteTask,
  onInstallHook,
  onUninstallHook,
}) => {
  const [tab, setTab] = useState<AgentTab>("live");
  const [taskWorkspace, setTaskWorkspace] = useState<string>("");
  const [taskTitle, setTaskTitle] = useState("");
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const [, setAgeTick] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => setAgeTick((t) => t + 1), 10_000);
    return () => window.clearInterval(id);
  }, []);

  const effectiveWorkspace = useMemo(() => {
    if (taskWorkspace.trim()) return taskWorkspace.trim();
    return agentSnapshot.projects[0]?.workspacePath ?? "General";
  }, [taskWorkspace, agentSnapshot.projects]);

  const projectMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of agentSnapshot.projects) {
      m.set(p.id, p.name);
    }
    return m;
  }, [agentSnapshot.projects]);

  const { analytics, sessions, tasks, projects } = agentSnapshot;

  return (
    <div className="popover-body agent-center-body">
      <div className="agent-analytics-bar">
        <div className="agent-metric-chip">
          <span className="agent-metric-k">Focus</span>
          <span className="agent-metric-v">
            {formatDurationMinutes(analytics.userFocusSecondsToday)}
          </span>
        </div>
        <div className="agent-metric-chip">
          <span className="agent-metric-k">Agents</span>
          <span className="agent-metric-v">
            {formatDurationMinutes(analytics.agentWorkSecondsToday)}
          </span>
        </div>
        <div className="agent-metric-chip">
          <span className="agent-metric-k">Status</span>
          <span className="agent-metric-v">
            {analytics.needsApprovalCount > 0
              ? `${analytics.needsApprovalCount} waiting`
              : analytics.workingCount > 0
              ? `${analytics.workingCount} coding`
              : "Quiet"}
          </span>
        </div>
      </div>

      <div className="agent-tabs">
        <button
          type="button"
          className={`agent-tab-btn ${tab === "live" ? "is-active" : ""}`}
          onClick={() => setTab("live")}
        >
          Live ({sessions.length})
        </button>
        <button
          type="button"
          className={`agent-tab-btn ${tab === "tasks" ? "is-active" : ""}`}
          onClick={() => setTab("tasks")}
        >
          Checklist ({tasks.filter((t) => !t.done).length})
        </button>
        <button
          type="button"
          className={`agent-tab-btn ${tab === "hooks" ? "is-active" : ""}`}
          onClick={() => setTab("hooks")}
        >
          Connect ({hookStatuses.filter((h) => h.installed).length})
        </button>
      </div>

      {tab === "live" && (
        <div className="agent-list">
          {sessions.length === 0 ? (
            <div className="agent-empty">
              <Bot size={20} className="widget-accent-cyan" />
              <span>Workspace is quiet right now.</span>
              <span className="settings-hint">
                Start Claude Code, Cursor, Codex, or Antigravity — or connect 1-click hooks.
              </span>
              <button
                type="button"
                className="settings-btn"
                onClick={() => setTab("hooks")}
              >
                <Plug size={11} />
                <span>Connect AI CLI</span>
              </button>
            </div>
          ) : (
            sessions.map((s) => (
              <div
                key={s.id}
                className={`agent-session-card status-${s.status}`}
              >
                <div className="agent-session-top">
                  <span className="agent-provider-name">
                    {providerDisplay(s.provider)}
                  </span>
                  <span className={`agent-status-pill status-${s.status}`}>
                    {s.status === "needs_approval" && (
                      <ShieldAlert size={11} />
                    )}
                    {s.status === "done" && <CheckCircle2 size={11} />}
                    {s.status === "error" && <AlertCircle size={11} />}
                    {statusLabel(s.status)}
                  </span>
                </div>

                <div className="agent-session-project">
                  <FolderGit2 size={11} />
                  <span>{s.projectName ?? "Workspace"}</span>
                  <span className="agent-confidence-tag">
                    {formatAge(s.lastEventAt)}
                  </span>
                </div>

                {s.currentTask && (
                  <div className="agent-session-task">{s.currentTask}</div>
                )}

                <div className="agent-session-actions">
                  <button
                    type="button"
                    className="settings-btn"
                    onClick={() =>
                      onFocusWorkspace(s.workspacePath, s.provider)
                    }
                  >
                    <ExternalLink size={11} />
                    <span>Open IDE</span>
                  </button>
                  <button
                    type="button"
                    className="settings-icon-btn"
                    onClick={() => onDismissSession(s.id)}
                    title="Dismiss session"
                  >
                    <X size={12} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === "tasks" && (
        <div className="agent-tasks-pane">
          {projects.length > 0 && (
            <select
              className="settings-select"
              value={taskWorkspace || projects[0].workspacePath}
              onChange={(e) => setTaskWorkspace(e.target.value)}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.workspacePath}>
                  {p.name} ({p.workspacePath})
                </option>
              ))}
            </select>
          )}
          <form
            className="notes-input-row"
            onSubmit={(e) => {
              e.preventDefault();
              if (!taskTitle.trim()) return;
              onAddTask(effectiveWorkspace, taskTitle.trim());
              setTaskTitle("");
            }}
          >
            <input
              type="text"
              className="notes-input"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="Add project task..."
            />
            <button type="submit" className="notes-add-btn" title="Add task">
              <Plus size={14} />
            </button>
          </form>

          <div className="notes-list">
            {tasks.length === 0 ? (
              <span className="notes-empty">No project tasks yet.</span>
            ) : (
              tasks.map((t) => (
                <div key={t.id} className={`note-row ${t.done ? "is-done" : ""}`}>
                  <button
                    type="button"
                    className="note-check-btn"
                    onClick={() => onToggleTask(t.id)}
                  >
                    {t.done && <Check size={11} />}
                  </button>
                  <span className="note-text">
                    {t.title}
                    <small className="agent-task-proj">
                      {" "}
                      · {projectMap.get(t.projectId) ?? "Project"}
                    </small>
                  </span>
                  <button
                    type="button"
                    className="note-del-btn"
                    onClick={() => onDeleteTask(t.id)}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === "hooks" && (
        <div className="agent-list">
          <div className="settings-hint">
            User-approved install. Existing config files are backed up as{" "}
            <code>.veliq.bak</code> before editing.
          </div>
          {hookStatuses.map((h) => (
            <div key={h.provider} className="agent-hook-card">
              <div className="agent-session-top">
                <span className="agent-provider-name">
                  <Plug size={11} /> {h.displayName}
                </span>
                <button
                  type="button"
                  disabled={busyProvider === h.provider}
                  className={`settings-btn ${
                    h.installed ? "is-danger-subtle" : ""
                  }`}
                  onClick={async () => {
                    setBusyProvider(h.provider);
                    try {
                      if (h.installed) {
                        await onUninstallHook(h.provider);
                      } else {
                        await onInstallHook(h.provider);
                      }
                    } finally {
                      setBusyProvider(null);
                    }
                  }}
                >
                  {busyProvider === h.provider
                    ? "..."
                    : h.installed
                    ? "Remove"
                    : "Install"}
                </button>
              </div>
              <span className="settings-hint">{h.notes}</span>
              <span className="agent-hook-path">{h.configPath}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
