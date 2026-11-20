import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Container,
  Copy,
  ExternalLink,
  FileWarning,
  FolderGit2,
  FolderOpen,
  GitBranch,
  Globe,
  Pause,
  Pin,
  PinOff,
  Pipette,
  Play,
  Plug,
  Plus,
  QrCode,
  Radio,
  RefreshCw,
  Save,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Square,
  TerminalSquare,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import type { AmbientPreset } from "../../audio/ambientEngine";
import { dockBridge } from "../../bridge/dockBridge";
import { useDockState } from "../../hooks/useDockState";
import type { AgentStatus, DeviceRole, SafeMacroKind } from "../../types/dock";

type EdgeTab = "agents" | "tasks" | "focus" | "companion";

function formatClock(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function formatDurationMinutes(secs: number): string {
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${m}m`;
}

function formatAge(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const sec = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  return `${Math.floor(min / 60)}h`;
}

function providerLabel(provider: string): string {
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

function providerInitial(provider: string): string {
  return providerLabel(provider).charAt(0).toUpperCase();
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

export const AgentCenterWindow: React.FC = () => {
  const {
    settings,
    telemetry,
    agentSnapshot,
    hookStatuses,
    companionStatus,
    companionDevices,
    pendingPairs,
    auditLogs,
    macros,
    pairingQr,
    vibeActive,
    vibeSeconds,
    ambientPreset,
    ambientVolume,
    snippets,
    pickedColor,
    eyedropperActive,
    mcpConfigJson,
    statusMessage,
    updateSettings,
    toggleAgentCenter,
    focusAgentWorkspace,
    dismissAgentSession,
    notes,
    addNote,
    toggleNote,
    deleteNote,
    installAgentHook,
    uninstallAgentHook,
    generatePairingQr,
    approvePairRequest,
    rejectPairRequest,
    updateDeviceRole,
    revokeDevice,
    decideApproval,
    runSafeMacro,
    saveMacrosList,
    selectVibePreset,
    toggleDeepVibe,
    updateAmbient,
    killDevPort,
    triggerGitCheckpoint,
    refreshDevTelemetry,
    pickScreenColor,
    dockerAction,
  } = useDockState();

  const [tab, setTab] = useState<EdgeTab>("agents");
  const [statusFilter, setStatusFilter] = useState<"all" | AgentStatus>("all");
  const [selectedProjectId, setSelectedProjectId] = useState<string>("all");
  const [taskTitle, setTaskTitle] = useState("");
  const [gitRepoDraft, setGitRepoDraft] = useState(settings.trackedGitRepo);
  const [showHooks, setShowHooks] = useState(false);
  const [busyHook, setBusyHook] = useState<string | null>(null);
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);
  const [editMacrosOpen, setEditMacrosOpen] = useState(false);
  const [newMacroLabel, setNewMacroLabel] = useState("");
  const [newMacroKind, setNewMacroKind] = useState<SafeMacroKind>("run_tests");
  const [qaPreviewUrl, setQaPreviewUrl] = useState<Record<string, string>>({});
  const [, setAgeTick] = useState(0);

  useEffect(() => {
    setGitRepoDraft(settings.trackedGitRepo);
  }, [settings.trackedGitRepo]);

  useEffect(() => {
    const id = window.setInterval(() => setAgeTick((t) => t + 1), 10_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        toggleAgentCenter(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleAgentCenter]);

  const { sessions, projects, analytics } = agentSnapshot;

  const filteredSessions = useMemo(() => {
    const byProject =
      selectedProjectId === "all"
        ? sessions
        : sessions.filter((s) => s.projectId === selectedProjectId);
    if (statusFilter === "all") return byProject;
    return byProject.filter((s) => s.status === statusFilter);
  }, [sessions, selectedProjectId, statusFilter]);

  const activeWorkspacePath = useMemo(() => {
    if (selectedProjectId !== "all") {
      const p = projects.find((x) => x.id === selectedProjectId);
      if (p) return p.workspacePath;
    }
    if (settings.trackedGitRepo.trim()) return settings.trackedGitRepo.trim();
    return projects[0]?.workspacePath ?? "";
  }, [selectedProjectId, projects, settings.trackedGitRepo]);

  const copyText = (txt: string, label: string) => {
    navigator.clipboard?.writeText(txt).catch(() => {});
    setCopiedMsg(label);
    window.setTimeout(
      () => setCopiedMsg((curr) => (curr === label ? null : curr)),
      1600
    );
  };

  return (
    <div className="agent-edge-shell">
      <header className="agent-edge-header">
        <div className="agent-edge-title-col">
          <div className="agent-edge-title">
            <Sparkles size={14} className="widget-accent-cyan" />
            <span>veliq. Agent Center</span>
          </div>
          <span className="agent-edge-subtitle">
            {analytics.workingCount} working · {analytics.needsApprovalCount}{" "}
            needs you
          </span>
        </div>

        <div className="settings-header-actions">
          <button
            type="button"
            className="settings-icon-btn"
            onClick={() =>
              updateSettings({
                ...settings,
                edgePanelSide:
                  settings.edgePanelSide === "right" ? "left" : "right",
              })
            }
            title={`Dock edge: ${settings.edgePanelSide} (click to flip)`}
          >
            {settings.edgePanelSide === "right" ? "L⇄" : "⇄R"}
          </button>
          <button
            type="button"
            className={`settings-icon-btn ${
              settings.edgePanelPinned ? "is-active-pin" : ""
            }`}
            onClick={() =>
              updateSettings({
                ...settings,
                edgePanelPinned: !settings.edgePanelPinned,
              })
            }
            title={
              settings.edgePanelPinned ? "Always on top: ON" : "Always on top: OFF"
            }
          >
            {settings.edgePanelPinned ? <Pin size={13} /> : <PinOff size={13} />}
          </button>
          <button
            type="button"
            className="settings-icon-btn"
            onClick={() => refreshDevTelemetry(activeWorkspacePath || undefined)}
            title="Refresh ports & git status"
          >
            <RefreshCw size={13} />
          </button>
          <button
            type="button"
            className="settings-icon-btn"
            onClick={() => toggleAgentCenter(false)}
            title="Close Edge Panel (Esc)"
          >
            <X size={13} />
          </button>
        </div>
      </header>

      {(statusMessage || copiedMsg) && (
        <div className="agent-edge-banner">{copiedMsg ?? statusMessage}</div>
      )}

      {projects.length > 0 && (
        <div className="agent-project-chips">
          <button
            type="button"
            className={`agent-proj-chip ${
              selectedProjectId === "all" ? "is-selected" : ""
            }`}
            onClick={() => setSelectedProjectId("all")}
          >
            All ({sessions.length})
          </button>
          {projects.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`agent-proj-chip ${
                selectedProjectId === p.id ? "is-selected" : ""
              }`}
              onClick={() => {
                setSelectedProjectId(p.id);
                refreshDevTelemetry(p.workspacePath);
              }}
              title={p.workspacePath}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}

      <nav className="agent-edge-tabs">
        <button
          type="button"
          className={`agent-tab-btn ${tab === "agents" ? "is-active" : ""}`}
          onClick={() => setTab("agents")}
        >
          Agents ({filteredSessions.length})
        </button>
        <button
          type="button"
          className={`agent-tab-btn ${tab === "tasks" ? "is-active" : ""}`}
          onClick={() => setTab("tasks")}
        >
          Tasks & Dev
        </button>
        <button
          type="button"
          className={`agent-tab-btn ${tab === "focus" ? "is-active" : ""}`}
          onClick={() => setTab("focus")}
        >
          {vibeActive ? `Vibe ${formatClock(vibeSeconds)}` : "Focus & Stats"}
        </button>
        <button
          type="button"
          className={`agent-tab-btn ${tab === "companion" ? "is-active" : ""}`}
          onClick={() => setTab("companion")}
        >
          Mobile
          {pendingPairs.length > 0
            ? ` (${pendingPairs.length}!)`
            : companionStatus.running
            ? " ●"
            : ""}
        </button>
      </nav>

      <main className="agent-edge-content">
        {pendingPairs.map((req) => (
          <div
            key={req.reqId}
            className="agent-dev-card companion-pair-alert"
          >
            <div className="agent-session-top">
              <span className="agent-provider-name">
                <Smartphone size={13} /> Pair Request: {req.deviceName} (
                {req.deviceType})
              </span>
            </div>
            <div className="agent-action-btns">
              <button
                type="button"
                className="settings-btn"
                onClick={() => approvePairRequest(req.reqId, req.requestedRole)}
              >
                <Check size={11} /> Approve ({req.requestedRole})
              </button>
              <button
                type="button"
                className="settings-btn is-danger-subtle"
                onClick={() => rejectPairRequest(req.reqId)}
              >
                <X size={11} /> Reject
              </button>
            </div>
          </div>
        ))}

        {tab === "agents" && (
          <div className="agent-edge-section">
            <div className="agent-filter-row">
              {(
                [
                  ["all", "All"],
                  ["working", "Working"],
                  ["needs_approval", "Approval"],
                  ["error", "Error"],
                  ["done", "Done"],
                ] as const
              ).map(([id, label]) => {
                const count =
                  id === "all"
                    ? sessions.filter(
                        (s) =>
                          selectedProjectId === "all" ||
                          s.projectId === selectedProjectId
                      ).length
                    : sessions.filter(
                        (s) =>
                          s.status === id &&
                          (selectedProjectId === "all" ||
                            s.projectId === selectedProjectId)
                      ).length;
                return (
                  <button
                    key={id}
                    type="button"
                    className={`agent-filter-chip ${
                      statusFilter === id ? "is-selected" : ""
                    }`}
                    onClick={() => setStatusFilter(id)}
                  >
                    {label}
                    <span>{count}</span>
                  </button>
                );
              })}
            </div>
            {(agentSnapshot.pendingApprovals ?? []).map((apr) => (
              <div
                key={apr.id}
                className="agent-session-card status-needs_approval"
              >
                <div className="agent-session-top">
                  <span className="agent-provider-name">
                    <ShieldAlert size={13} className="widget-accent-amber" />{" "}
                    {providerLabel(apr.provider)} · {apr.toolName}
                  </span>
                  <span className="agent-status-pill status-needs_approval">
                    Approval
                  </span>
                </div>
                <div className="agent-session-task">{apr.summary}</div>
                {apr.canRemoteDecide ? (
                  <div className="agent-action-btns">
                    <button
                      type="button"
                      className="settings-btn"
                      onClick={() => decideApproval(apr.id, true)}
                    >
                      <Check size={11} /> Allow
                    </button>
                    <button
                      type="button"
                      className="settings-btn is-danger-subtle"
                      onClick={() => decideApproval(apr.id, false)}
                    >
                      <X size={11} /> Deny
                    </button>
                  </div>
                ) : (
                  <span className="settings-hint">
                    Terminal confirmation required.
                  </span>
                )}
              </div>
            ))}
            {hookStatuses.some((h) => !h.installed) && (
              <div className="agent-hook-banner">
                <span>
                  Passive discovery is active. Install provider hooks for instant
                  tool-approval alerts.
                </span>
                <button
                  type="button"
                  className="settings-btn"
                  onClick={() => {
                    setTab("focus");
                    setShowHooks(true);
                  }}
                >
                  <Plug size={11} /> Setup
                </button>
              </div>
            )}
            {filteredSessions.length === 0 ? (
              <div className="agent-empty">
                <Sparkles size={20} className="widget-accent-cyan" />
                <span>No active sessions matching filter.</span>
                <button
                  type="button"
                  className="settings-btn"
                  onClick={() => {
                    setTab("focus");
                    setShowHooks(true);
                  }}
                >
                  <Plug size={12} /> Configure Provider Hooks
                </button>
              </div>
            ) : (
              filteredSessions.map((s) => (
                <div
                  key={s.id}
                  className={`agent-session-card status-${s.status}`}
                >
                  <div className="agent-session-top">
                    <div className="agent-provider-row">
                      <span
                        className={`agent-provider-orb provider-${s.provider.toLowerCase()}`}
                      >
                        {providerInitial(s.provider)}
                      </span>
                      <div className="agent-provider-meta">
                        <span className="agent-provider-name">
                          {providerLabel(s.provider)}
                        </span>
                        <span className="agent-project-sub">
                          <FolderGit2 size={10} />{" "}
                          {s.projectName ?? "Unbound Workspace"}
                        </span>
                      </div>
                    </div>
                    <span className={`agent-status-pill status-${s.status}`}>
                      {s.status === "needs_approval" && (
                        <ShieldAlert size={11} />
                      )}
                      {s.status === "done" && <CheckCircle2 size={11} />}
                      {s.status === "error" && <AlertCircle size={11} />}
                      {statusLabel(s.status)}
                    </span>
                  </div>

                  {s.currentTask && (
                    <div className="agent-session-task">{s.currentTask}</div>
                  )}

                  <div className="agent-session-actions">
                    <span className="agent-confidence-tag">
                      {s.statusConfidence === "confirmed"
                        ? "Hook Verified"
                        : "Live Process"}{" "}
                      · {formatAge(s.lastEventAt)} ago
                    </span>
                    <div className="agent-action-btns">
                      <button
                        type="button"
                        className="settings-btn"
                        onClick={() =>
                          focusAgentWorkspace(s.workspacePath, s.provider)
                        }
                      >
                        <ExternalLink size={11} /> Focus IDE
                      </button>
                      {s.workspacePath && (
                        <button
                          type="button"
                          className="settings-btn"
                          onClick={() =>
                            dockBridge
                              .revealWorkspace(s.workspacePath!)
                              .catch((err) =>
                                setCopiedMsg(
                                  err instanceof Error
                                    ? err.message
                                    : "Could not open folder"
                                )
                              )
                          }
                        >
                          <FolderOpen size={11} /> Folder
                        </button>
                      )}
                      {s.currentTask && s.workspacePath && (
                        <button
                          type="button"
                          className="settings-btn"
                          onClick={() =>
                            addNote(s.currentTask!, s.workspacePath!, "todo")
                          }
                        >
                          <Plus size={11} /> Save task
                        </button>
                      )}
                      <button
                        type="button"
                        className="settings-icon-btn"
                        onClick={() => dismissAgentSession(s.id)}
                        title="Dismiss"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === "tasks" && (
          <div className="agent-edge-section">
            <div className="agent-dev-card">
              <div className="agent-session-top">
                <span className="agent-provider-name">
                  <GitBranch size={13} className="widget-accent-green" /> Git
                  Pulse
                </span>
                {telemetry.git?.isGitRepo && (
                  <span className="agent-confidence-tag">
                    {telemetry.git.branch} · ~{telemetry.git.dirtyCount} dirty
                  </span>
                )}
              </div>
              {telemetry.git?.isGitRepo ? (
                <>
                  <div className="agent-git-meta">
                    <span>{telemetry.git.repoName}</span>
                    {telemetry.git.lastCommit && (
                      <span className="settings-hint">
                        {telemetry.git.lastCommit}
                      </span>
                    )}
                  </div>
                  <div className="agent-action-btns">
                    <button
                      type="button"
                      className="settings-btn"
                      onClick={() =>
                        triggerGitCheckpoint(
                          telemetry.git!.workspacePath,
                          "stash"
                        )
                      }
                    >
                      <Save size={11} /> WIP Stash
                    </button>
                    <button
                      type="button"
                      className="settings-btn"
                      onClick={() =>
                        triggerGitCheckpoint(
                          telemetry.git!.workspacePath,
                          "commit"
                        )
                      }
                    >
                      <GitBranch size={11} /> WIP Commit
                    </button>
                  </div>
                </>
              ) : (
                <div className="agent-git-path-row">
                  <input
                    type="text"
                    className="settings-input"
                    placeholder="C:\path\to\git-repo"
                    value={gitRepoDraft}
                    onChange={(e) => setGitRepoDraft(e.target.value)}
                    onBlur={() => {
                      if (gitRepoDraft !== settings.trackedGitRepo) {
                        updateSettings({ ...settings, trackedGitRepo: gitRepoDraft });
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        updateSettings({ ...settings, trackedGitRepo: gitRepoDraft });
                        refreshDevTelemetry(gitRepoDraft);
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="settings-btn"
                    onClick={() => {
                      if (gitRepoDraft !== settings.trackedGitRepo) {
                        updateSettings({ ...settings, trackedGitRepo: gitRepoDraft });
                      }
                      refreshDevTelemetry(gitRepoDraft);
                    }}
                  >
                    Scan
                  </button>
                </div>
              )}
            </div>

            <div className="agent-dev-card">
              <div className="agent-session-top">
                <span className="agent-provider-name">
                  <Radio size={13} className="widget-accent-cyan" /> Dev Ports (
                  {telemetry.ports.ports.length})
                </span>
                {telemetry.ports.lanIp && (
                  <span className="agent-confidence-tag">
                    LAN: {telemetry.ports.lanIp}
                  </span>
                )}
              </div>
              {telemetry.ports.ports.length === 0 ? (
                <span className="settings-hint">
                  No local dev servers detected on TCP LISTEN.
                </span>
              ) : (
                <div className="agent-ports-list">
                  {telemetry.ports.ports.map((p) => (
                    <div key={`${p.port}-${p.pid}`} className="agent-port-row">
                      <div className="agent-port-info">
                        <strong>:{p.port}</strong>
                        <span>{p.processName}</span>
                      </div>
                      <div className="agent-action-btns">
                        <button
                          type="button"
                          className="settings-icon-btn"
                          onClick={() => window.open(p.localUrl, "_blank")}
                          title={`Open ${p.localUrl}`}
                        >
                          <Globe size={12} />
                        </button>
                        <button
                          type="button"
                          className="settings-icon-btn"
                          onClick={() =>
                            copyText(
                              p.lanUrl ?? p.localUrl,
                              `Copied ${p.lanUrl ?? p.localUrl}`
                            )
                          }
                          title={`Copy ${p.lanUrl ?? p.localUrl}`}
                        >
                          <Copy size={12} />
                        </button>
                        {p.killable && (
                          <button
                            type="button"
                            className="settings-icon-btn is-danger-subtle"
                            onClick={() => killDevPort(p.pid)}
                            title={`Stop ${p.processName} (PID ${p.pid})`}
                          >
                            <Square size={11} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="agent-dev-card">
              <span className="agent-provider-name">Tasks</span>
              <form
                className="notes-input-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!taskTitle.trim()) return;
                  addNote(taskTitle.trim(), activeWorkspacePath || "", "todo");
                  setTaskTitle("");
                }}
              >
                <input
                  type="text"
                  className="notes-input"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder={
                    activeWorkspacePath
                      ? `Task for ${
                          activeWorkspacePath.split(/[\\/]/).pop() ?? "repo"
                        }...`
                      : "Add project task..."
                  }
                />
                <button type="submit" className="notes-add-btn">
                  <Plus size={14} />
                </button>
              </form>
              <div className="notes-list">
                {notes.filter((n) => (n.kind ?? "todo") !== "note").length === 0 ? (
                  <span className="notes-empty">No tasks yet.</span>
                ) : (
                  notes
                    .filter((n) => (n.kind ?? "todo") !== "note")
                    .map((n) => (
                    <div
                      key={n.id}
                      className={`note-row ${n.done ? "is-done" : ""}`}
                    >
                      <button
                        type="button"
                        className="note-check-btn"
                        onClick={() => toggleNote(n.id)}
                      >
                        {n.done && <Check size={11} />}
                      </button>
                      <span className="note-text">{n.text}</span>
                      <button
                        type="button"
                        className="note-del-btn"
                        onClick={() => deleteNote(n.id)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="agent-dev-card">
              <div className="agent-session-top">
                <span className="agent-provider-name">
                  <Container size={13} className="widget-accent-cyan" /> Docker
                  ({telemetry.docker.runningCount}/
                  {telemetry.docker.totalCount})
                </span>
                <button
                  type="button"
                  className="settings-btn"
                  disabled={eyedropperActive}
                  onClick={pickScreenColor}
                  title="Pick any screen pixel color"
                >
                  <Pipette size={11} />{" "}
                  {eyedropperActive
                    ? "Click pixel..."
                    : pickedColor
                    ? pickedColor.hex
                    : "Eyedropper"}
                </button>
              </div>
              {telemetry.docker.available &&
              telemetry.docker.containers.length > 0 ? (
                <div className="agent-ports-list">
                  {telemetry.docker.containers.slice(0, 5).map((c) => (
                    <div key={c.id} className="agent-port-row">
                      <div className="agent-port-info">
                        <strong>{c.name}</strong>
                        <span className="settings-hint">{c.state}</span>
                      </div>
                      <button
                        type="button"
                        className={`settings-btn ${
                          c.running ? "is-danger-subtle" : ""
                        }`}
                        onClick={() =>
                          dockerAction(c.id, c.running ? "stop" : "start")
                        }
                      >
                        {c.running ? "Stop" : "Start"}
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <span className="settings-hint">
                  No active Docker daemon detected.
                </span>
              )}
            </div>

            <div className="agent-dev-card">
              <div className="agent-session-top">
                <span className="agent-provider-name">
                  <FileWarning size={13} className="widget-accent-amber" /> Log
                  Tailer (ERR {telemetry.logs.errorCount})
                </span>
                <button
                  type="button"
                  className="settings-btn"
                  onClick={() =>
                    copyText(
                      telemetry.logs.lines.slice(-16).join("\n"),
                      "Copied recent log tail"
                    )
                  }
                >
                  <Copy size={11} /> Copy Errors
                </button>
              </div>
              <pre className="log-tail-pre">
                {telemetry.logs.exists && telemetry.logs.lines.length > 0
                  ? telemetry.logs.lines.slice(-6).join("\n")
                  : "Waiting for log entries..."}
              </pre>
            </div>
          </div>
        )}

        {tab === "focus" && (
          <div className="agent-edge-section">
            <div className={`agent-vibe-hero ${vibeActive ? "is-running" : ""}`}>
              <div className="agent-session-top">
                <span className="agent-provider-name">
                  <Sparkles size={14} className="widget-accent-amber" /> Deep Vibe
                  Mode
                </span>
                <span className="agent-confidence-tag">Ctrl+Alt+V</span>
              </div>

              <div className="vibe-clock-readout">{formatClock(vibeSeconds)}</div>

              <div className="popover-preset-row">
                {[25, 50, 90].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    className={`settings-btn ${
                      settings.vibePresetMinutes === mins ? "is-selected" : ""
                    }`}
                    onClick={() => selectVibePreset(mins)}
                  >
                    {mins}m
                  </button>
                ))}
              </div>

              <button
                type="button"
                className={`vibe-main-btn ${vibeActive ? "is-stop" : ""}`}
                onClick={() => toggleDeepVibe(settings.vibePresetMinutes)}
              >
                {vibeActive ? (
                  <>
                    <Pause size={14} /> Stop Deep Vibe
                  </>
                ) : (
                  <>
                    <Play size={14} /> Start {settings.vibePresetMinutes}m Deep
                    Vibe
                  </>
                )}
              </button>

              <div className="vibe-ambient-box">
                <div className="agent-session-top">
                  <span className="agent-project-sub">
                    <Volume2 size={12} /> Ambient Soundscape
                  </span>
                  <span className="agent-confidence-tag">
                    {Math.round(ambientVolume * 100)}%
                  </span>
                </div>
                <div className="vibe-ambient-chips">
                  {(
                    [
                      ["off", "Off"],
                      ["brown", "Brown"],
                      ["rain", "Rain"],
                      ["cafe", "Cafe"],
                      ["lofi", "Lo-Fi"],
                    ] as Array<[AmbientPreset, string]>
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`agent-proj-chip ${
                        ambientPreset === id ? "is-selected" : ""
                      }`}
                      onClick={() => updateAmbient(id, ambientVolume)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(ambientVolume * 100)}
                  onChange={(e) =>
                    updateAmbient(ambientPreset, Number(e.target.value) / 100)
                  }
                />
              </div>

              <label className="settings-toggle">
                <span>Auto-minimize chat apps on start</span>
                <input
                  type="checkbox"
                  checked={settings.vibeMinimizeDistractions}
                  onChange={(e) =>
                    updateSettings({
                      ...settings,
                      vibeMinimizeDistractions: e.target.checked,
                    })
                  }
                />
              </label>
            </div>

            <div className="agent-analytics-split">
              <div className="agent-metric-chip">
                <span className="agent-metric-k">Your Active Focus</span>
                <span className="agent-metric-v">
                  {formatDurationMinutes(analytics.userFocusSecondsToday)}
                </span>
                <span className="settings-hint">Human Deep Vibe time</span>
              </div>
              <div className="agent-metric-chip">
                <span className="agent-metric-k">Agent Execution Time</span>
                <span className="agent-metric-v">
                  {formatDurationMinutes(analytics.agentWorkSecondsToday)}
                </span>
                <span className="settings-hint">Tracked independently</span>
              </div>
            </div>

            <div className="agent-dev-card">
              <div className="agent-session-top">
                <span className="agent-provider-name">
                  <Plug size={13} /> Provider Hooks (
                  {hookStatuses.filter((h) => h.installed).length}/
                  {hookStatuses.length})
                </span>
                <button
                  type="button"
                  className="settings-btn"
                  onClick={() => setShowHooks((v) => !v)}
                >
                  {showHooks ? "Hide" : "Manage"}
                </button>
              </div>
              {showHooks && (
                <div className="agent-hooks-drawer">
                  <span className="settings-hint">
                    Writes user-approved hooks with automatic <code>.veliq.bak</code>{" "}
                    backups.
                  </span>
                  {hookStatuses.map((h) => (
                    <div key={h.provider} className="agent-hook-card">
                      <div className="agent-session-top">
                        <span className="agent-provider-name">
                          {h.displayName}
                        </span>
                        <button
                          type="button"
                          disabled={busyHook === h.provider}
                          className={`settings-btn ${
                            h.installed ? "is-danger-subtle" : ""
                          }`}
                          onClick={async () => {
                            setBusyHook(h.provider);
                            try {
                              if (h.installed) {
                                await uninstallAgentHook(h.provider);
                              } else {
                                await installAgentHook(h.provider);
                              }
                            } finally {
                              setBusyHook(null);
                            }
                          }}
                        >
                          {busyHook === h.provider
                            ? "..."
                            : h.installed
                            ? "Remove"
                            : "Install"}
                        </button>
                      </div>
                      <span className="settings-hint">{h.notes}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="agent-dev-card">
              <div className="agent-session-top">
                <span className="agent-provider-name">
                  <TerminalSquare size={13} className="widget-accent-purple" />{" "}
                  Prompt Vault & MCP
                </span>
                {mcpConfigJson && (
                  <button
                    type="button"
                    className="settings-btn"
                    onClick={() => copyText(mcpConfigJson, "Copied MCP JSON")}
                  >
                    <Copy size={11} /> MCP Config
                  </button>
                )}
              </div>
              <div className="agent-project-chips">
                {snippets.slice(0, 6).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className="agent-proj-chip"
                    onClick={() => copyText(s.body, `Copied: ${s.title}`)}
                    title={s.body}
                  >
                    {s.title}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === "companion" && (
          <div className="agent-edge-section">
            <div className="agent-dev-card">
              <div className="agent-session-top">
                <span className="agent-provider-name">
                  <Smartphone size={13} className="widget-accent-cyan" />{" "}
                  Companion Host ({companionStatus.running ? "TLS Live" : "Off"})
                </span>
                <label className="agent-confidence-tag">
                  <input
                    type="checkbox"
                    checked={settings.companionEnabled}
                    onChange={(e) =>
                      updateSettings({
                        ...settings,
                        companionEnabled: e.target.checked,
                      })
                    }
                  />{" "}
                  Enabled
                </label>
              </div>
              <label className="agent-confidence-tag" style={{ marginTop: 4 }}>
                <input
                  type="checkbox"
                  checked={settings.companionAllowRemoteApprovals}
                  onChange={(e) =>
                    updateSettings({
                      ...settings,
                      companionAllowRemoteApprovals: e.target.checked,
                    })
                  }
                />{" "}
                Allow Remote Approvals (approver role + live WSS only)
              </label>
              {companionStatus.running && companionStatus.bindUrl && (
                <>
                  <span className="settings-hint">
                    URL: {companionStatus.bindUrl}/companion.html{" "}
                    {companionStatus.mdnsActive ? "· mDNS Active" : ""}
                  </span>
                  {companionStatus.certFingerprint && (
                    <span className="companion-fp-code">
                      TLS SHA-256: {companionStatus.certFingerprint}
                    </span>
                  )}
                  {companionStatus.firewall && !companionStatus.firewall.rulePresent && (
                    <div className="agent-action-btns">
                      <span className="settings-hint">
                        LAN port {companionStatus.port} may need firewall rule:
                      </span>
                      <button
                        type="button"
                        className="settings-btn"
                        onClick={() =>
                          copyText(
                            companionStatus.firewall!.setupHint,
                            "Copied Admin PowerShell firewall rule"
                          )
                        }
                      >
                        <Copy size={11} /> Firewall Cmd
                      </button>
                    </div>
                  )}
                  <div className="agent-action-btns">
                    <button
                      type="button"
                      className="settings-btn"
                      onClick={() => generatePairingQr()}
                    >
                      <QrCode size={12} /> Generate Pairing QR (90s)
                    </button>
                    <button
                      type="button"
                      className="settings-btn"
                      onClick={() =>
                        copyText(
                          `${companionStatus.bindUrl}/companion.html`,
                          "Copied Companion URL"
                        )
                      }
                    >
                      <Copy size={11} /> Copy URL
                    </button>
                  </div>
                </>
              )}
              {companionStatus.lastError && (
                <span className="settings-hint">{companionStatus.lastError}</span>
              )}
            </div>

            {pairingQr && (
              <div className="companion-qr-box">
                <img
                  className="companion-qr-img"
                  src={`data:image/svg+xml;utf8,${encodeURIComponent(
                    pairingQr.qrSvg
                  )}`}
                  alt="veliq Companion Pairing QR"
                />
                <span style={{ fontSize: 11, fontWeight: 600 }}>
                  Scan with phone/tablet, then confirm on Desktop
                </span>
                <code style={{ fontSize: 10 }}>Code: {pairingQr.pairCode}</code>
              </div>
            )}

            <div className="agent-dev-card">
              <span className="agent-provider-name">
                Paired Devices ({companionDevices.filter((d) => !d.revoked).length})
              </span>
              {companionDevices.length === 0 ? (
                <span className="settings-hint">No paired mobile/tablet devices yet.</span>
              ) : (
                companionDevices.map((d) => (
                  <div key={d.id} className="agent-port-row">
                    <div className="agent-port-info">
                      <strong>
                        {d.name} {d.revoked ? "(Revoked)" : ""}
                      </strong>
                      <span className="settings-hint">{d.deviceType}</span>
                    </div>
                    {!d.revoked && (
                      <div className="agent-action-btns">
                        <select
                          className="settings-select"
                          value={d.role}
                          onChange={(e) =>
                            updateDeviceRole(d.id, e.target.value as DeviceRole)
                          }
                        >
                          <option value="read_only">Read Only</option>
                          <option value="qa_writer">QA & Tasks</option>
                          <option value="macro_runner">Macros & QA</option>
                          <option value="approver">Full Approver</option>
                        </select>
                        <button
                          type="button"
                          className="settings-btn is-danger-subtle"
                          onClick={() => revokeDevice(d.id)}
                        >
                          Revoke
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="agent-dev-card">
              <div className="agent-session-top">
                <span className="agent-provider-name">Safe Macro Pad</span>
                <button
                  type="button"
                  className="settings-btn"
                  onClick={() => setEditMacrosOpen((v) => !v)}
                >
                  {editMacrosOpen ? "Done" : "Customize"}
                </button>
              </div>
              <div className="agent-project-chips">
                {macros.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className="agent-proj-chip"
                    onClick={() => {
                      if (
                        m.requiresConfirm &&
                        !window.confirm(`Run macro "${m.label}" (${m.kind})?`)
                      ) {
                        return;
                      }
                      void runSafeMacro(
                        m.id,
                        activeWorkspacePath || undefined,
                        m.requiresConfirm
                      );
                    }}
                    title={`${m.kind} (${m.workspacePath ?? "Active workspace"})`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              {editMacrosOpen && (
                <div className="agent-hooks-drawer">
                  <div className="notes-input-row">
                    <input
                      type="text"
                      className="notes-input"
                      placeholder="Tile label (e.g. Unit Tests)"
                      value={newMacroLabel}
                      onChange={(e) => setNewMacroLabel(e.target.value)}
                    />
                    <select
                      className="settings-select"
                      value={newMacroKind}
                      onChange={(e) =>
                        setNewMacroKind(e.target.value as SafeMacroKind)
                      }
                    >
                      <option value="run_tests">Run Tests</option>
                      <option value="build_project">Build Project</option>
                      <option value="git_status">Git Status</option>
                      <option value="git_wip_checkpoint">WIP Stash</option>
                      <option value="focus_project">Focus IDE</option>
                      <option value="view_latest_error">Latest Error</option>
                      <option value="start_focus_timer">Start Focus</option>
                      <option value="capture_bug_report">Bug Report</option>
                    </select>
                    <button
                      type="button"
                      className="notes-add-btn"
                      onClick={() => {
                        const lbl = newMacroLabel.trim();
                        if (!lbl) return;
                        const next = [
                          ...macros,
                          {
                            id: `macro-${Date.now()}`,
                            label: lbl,
                            kind: newMacroKind,
                            workspacePath: activeWorkspacePath || null,
                            requiresConfirm:
                              newMacroKind === "git_wip_checkpoint" ||
                              newMacroKind === "build_project",
                            sortOrder: macros.length,
                          },
                        ];
                        saveMacrosList(next);
                        setNewMacroLabel("");
                      }}
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                  {macros.map((m, idx) => (
                    <div key={m.id} className="agent-port-row">
                      <span className="settings-hint">
                        {idx + 1}. {m.label} ({m.kind})
                      </span>
                      <div className="agent-action-btns">
                        <button
                          type="button"
                          className="settings-btn"
                          onClick={() => {
                            const copy = [...macros];
                            copy[idx] = { ...m, requiresConfirm: !m.requiresConfirm };
                            saveMacrosList(copy);
                          }}
                        >
                          {m.requiresConfirm ? "Confirm: ON" : "1-Tap"}
                        </button>
                        <button
                          type="button"
                          className="note-del-btn"
                          onClick={() =>
                            saveMacrosList(macros.filter((x) => x.id !== m.id))
                          }
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {(agentSnapshot.qaIssues ?? []).length > 0 && (
              <div className="agent-dev-card">
                <span className="agent-provider-name">
                  QA Bug Reports ({agentSnapshot.qaIssues!.length})
                </span>
                {agentSnapshot.qaIssues!.slice(0, 5).map((q) => (
                  <div key={q.id} className="agent-session-card">
                    <div className="agent-port-row">
                      <div className="agent-port-info">
                        <strong>{q.title}</strong>
                        <span className="settings-hint">
                          {q.severity} · {q.projectName ?? "Workspace"}
                        </span>
                      </div>
                      {q.attachmentId && !qaPreviewUrl[q.id] && (
                        <button
                          type="button"
                          className="settings-btn"
                          onClick={async () => {
                            const url = await dockBridge
                              .getQaAttachmentDataUrl(q.attachmentId!)
                              .catch(() => null);
                            if (url) {
                              setQaPreviewUrl((prev) => ({ ...prev, [q.id]: url }));
                            }
                          }}
                        >
                          View Image
                        </button>
                      )}
                    </div>
                    {qaPreviewUrl[q.id] && (
                      <img
                        src={qaPreviewUrl[q.id]}
                        alt={q.title}
                        style={{
                          width: "100%",
                          maxHeight: 150,
                          objectFit: "cover",
                          borderRadius: 8,
                          marginTop: 4,
                        }}
                      />
                    )}
                  </div>
                ))}
              </div>
            )}

            {auditLogs.length > 0 && (
              <div className="agent-dev-card">
                <span className="agent-provider-name">Audit Trail (Latest)</span>
                {auditLogs.slice(0, 6).map((a) => (
                  <span key={a.id} className="settings-hint">
                    [{a.actor}] {a.action} → {a.outcome}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
