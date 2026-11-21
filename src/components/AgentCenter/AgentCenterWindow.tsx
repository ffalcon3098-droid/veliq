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
  Moon,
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
  Sun,
  TerminalSquare,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import type { AmbientLayerId } from "../../audio/ambientEngine";
import { dockBridge } from "../../bridge/dockBridge";
import { useDockState } from "../../hooks/useDockState";
import { useI18n } from "../../i18n/useI18n";
import type { AgentStatus, DeviceRole, SafeMacroKind } from "../../types/dock";
import { resolveEffectiveSurface } from "../../utils/atelierTheme";

type EdgeTab = "vibe" | "workspace" | "connect";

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
    vibePaused,
    vibeTotalSeconds,
    vibeSeconds,
    vibeIntention,
    ambientPreset,
    ambientMix,
    ambientVolume,
    vibeMinimizedCount,
    vibeDebrief,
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
    pauseResumeVibe,
    extendVibeMinutes,
    setVibeIntention,
    toggleAmbientLayer,
    updateAmbient,
    restoreVibeDistractions,
    dismissVibeDebrief,
    killDevPort,
    triggerGitCheckpoint,
    refreshDevTelemetry,
    pickScreenColor,
    dockerAction,
  } = useDockState();

  const [tab, setTab] = useState<EdgeTab>("vibe");
  const [statusFilter, setStatusFilter] = useState<"all" | AgentStatus>("all");
  const [selectedProjectId, setSelectedProjectId] = useState<string>("all");
  const [taskTitle, setTaskTitle] = useState("");
  const [gitRepoDraft, setGitRepoDraft] = useState(settings.trackedGitRepo);
  const [showMoreDev, setShowMoreDev] = useState(false);
  const [showAdvancedSetup, setShowAdvancedSetup] = useState(false);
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

  const { t } = useI18n(settings.language);
  const studioSurface = resolveEffectiveSurface(settings.studioSurface);

  return (
    <div className="agent-edge-shell" data-studio-surface={studioSurface}>
      <header className="agent-edge-header">
        <div className="agent-edge-title-col">
          <div className="agent-edge-title">
            <Sparkles size={14} className="widget-accent-cyan" />
            <span>veliq. {t("agents.title")}</span>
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
                studioSurface:
                  studioSurface === "parchment" ? "nocturne" : "parchment",
              })
            }
            title={
              studioSurface === "parchment"
                ? t("studio.surface.toNocturne")
                : t("studio.surface.toParchment")
            }
          >
            {studioSurface === "parchment" ? (
              <Moon size={13} />
            ) : (
              <Sun size={13} />
            )}
          </button>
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

      {projects.length > 1 && (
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
          className={`agent-tab-btn ${tab === "vibe" ? "is-active" : ""}`}
          onClick={() => setTab("vibe")}
        >
          Vibe {vibeActive ? `· ${formatClock(vibeSeconds)}` : sessions.length > 0 ? `(${sessions.length})` : ""}
        </button>
        <button
          type="button"
          className={`agent-tab-btn ${tab === "workspace" ? "is-active" : ""}`}
          onClick={() => setTab("workspace")}
        >
          Workspace {telemetry.ports.ports.length > 0 ? `(${telemetry.ports.ports.length})` : ""}
        </button>
        <button
          type="button"
          className={`agent-tab-btn ${tab === "connect" ? "is-active" : ""}`}
          onClick={() => setTab("connect")}
        >
          Connect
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

        {tab === "vibe" && (
          <div className="agent-edge-section">
            <div className={`vibe-hero-strip ${vibeActive ? "is-flowing" : ""}`}>
              <div className="vibe-strip-top">
                <span className="agent-provider-name">
                  <Sparkles size={13} className="widget-accent-amber" />
                  {vibeActive
                    ? `${vibePaused ? "Paused" : "Flowing"} · ${formatClock(vibeSeconds)}`
                    : `Deep Vibe · ${settings.vibePresetMinutes}m`}
                </span>
                <div className="agent-action-btns">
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
                  {vibeActive && (
                    <>
                      <button
                        type="button"
                        className="settings-btn"
                        onClick={pauseResumeVibe}
                        title={vibePaused ? "Resume" : "Pause"}
                      >
                        {vibePaused ? <Play size={11} /> : <Pause size={11} />}
                      </button>
                      <button
                        type="button"
                        className="settings-btn"
                        onClick={() => extendVibeMinutes(5)}
                        title="Add 5m"
                      >
                        +5m
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className={`settings-btn ${vibeActive ? "is-danger-subtle" : "is-selected"}`}
                    onClick={() => toggleDeepVibe(settings.vibePresetMinutes)}
                  >
                    {vibeActive ? <Square size={10} /> : <Play size={11} />}
                    <span>{vibeActive ? "Stop" : "Focus"}</span>
                  </button>
                </div>
              </div>

              <div className="vibe-progress-track" aria-hidden="true">
                <span
                  style={{
                    width: `${
                      vibeActive
                        ? Math.max(
                            0,
                            Math.min(
                              100,
                              ((Math.max(1, vibeTotalSeconds) - vibeSeconds) /
                                Math.max(1, vibeTotalSeconds)) *
                                100
                            )
                          )
                        : 0
                    }%`,
                  }}
                />
              </div>

              <input
                type="text"
                className="vibe-intention-input"
                value={vibeIntention}
                onChange={(e) => setVibeIntention(e.target.value)}
                placeholder="Focus goal (e.g. Ship Vibe Mixer 2.0)"
                maxLength={60}
              />

              <div className="vibe-strip-row">
                <div className="vibe-ambient-chips">
                  {(
                    [
                      ["lofi", "Lo-Fi"],
                      ["rain", "Rain"],
                      ["cafe", "Cafe"],
                      ["brown", "Brown"],
                      ["binaural", "40Hz"],
                    ] as Array<[AmbientLayerId, string]>
                  ).map(([id, label]) => {
                    const active =
                      (ambientMix[id] ?? 0) > 0.01 || ambientPreset === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        className={`agent-proj-chip ${active ? "is-selected" : ""}`}
                        onClick={() => toggleAmbientLayer(id)}
                      >
                        {label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    className={`agent-proj-chip ${
                      ambientPreset === "off" &&
                      !Object.values(ambientMix).some((v) => typeof v === "number" && v > 0.01)
                        ? "is-selected"
                        : ""
                    }`}
                    onClick={() => updateAmbient("off", ambientVolume)}
                  >
                    Mute
                  </button>
                </div>
                <span className="agent-confidence-tag">
                  You {formatDurationMinutes(analytics.userFocusSecondsToday)} · AI{" "}
                  {formatDurationMinutes(analytics.agentWorkSecondsToday)}
                </span>
              </div>

              <div className="vibe-volume-row">
                <Volume2 size={12} />
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(ambientVolume * 100)}
                  aria-label="Ambient volume"
                  className="vibe-volume-slider"
                  onChange={(e) =>
                    updateAmbient(ambientPreset, Number(e.target.value) / 100)
                  }
                />
                <span className="agent-confidence-tag">
                  {Math.round(ambientVolume * 100)}%
                </span>
              </div>

              {vibeDebrief && !vibeActive && (
                <div className="vibe-debrief-card">
                  <div className="vibe-debrief-head">
                    <strong>
                      {vibeDebrief.completed ? "Sprint Complete" : "Sprint Wrapped"} ·{" "}
                      {Math.max(1, Math.round(vibeDebrief.elapsedSeconds / 60))}m
                    </strong>
                    <button
                      type="button"
                      className="settings-icon-btn"
                      onClick={dismissVibeDebrief}
                      title="Dismiss"
                    >
                      <X size={11} />
                    </button>
                  </div>
                  <span className="agent-confidence-tag">
                    {vibeDebrief.intention ? `${vibeDebrief.intention} · ` : ""}
                    {vibeDebrief.dirtyFiles} dirty file(s) · {vibeDebrief.agentsDone} done
                  </span>
                  <div className="vibe-debrief-actions">
                    {telemetry.git?.isGitRepo && (
                      <button
                        type="button"
                        className="settings-btn is-selected"
                        onClick={() =>
                          triggerGitCheckpoint(telemetry.git!.workspacePath, "commit")
                        }
                      >
                        Save Git WIP
                      </button>
                    )}
                    {vibeMinimizedCount > 0 && (
                      <button
                        type="button"
                        className="settings-btn"
                        onClick={restoreVibeDistractions}
                      >
                        Restore Apps ({vibeMinimizedCount})
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {sessions.length > 2 && (
              <div className="agent-filter-row">
                {(
                  [
                    ["all", "All"],
                    ["working", "Working"],
                    ["needs_approval", "Approval"],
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
                      {label} <span>{count}</span>
                    </button>
                  );
                })}
              </div>
            )}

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
                    Needs You
                  </span>
                </div>
                <div className="agent-session-task">{apr.summary}</div>
                {apr.canRemoteDecide ? (
                  <div className="agent-action-btns">
                    <button
                      type="button"
                      className="settings-btn is-selected"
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
                    Confirm directly in your IDE / terminal.
                  </span>
                )}
              </div>
            ))}

            {filteredSessions.length === 0 ? (
              <div className="agent-empty">
                <Sparkles size={20} className="widget-accent-cyan" />
                <span>Quiet workspace — ready whenever you vibe code.</span>
                <span className="settings-hint">
                  Start Claude Code, Cursor, Codex, or Antigravity to see live progress here.
                </span>
                {hookStatuses.some((h) => !h.installed) && (
                  <button
                    type="button"
                    className="settings-btn"
                    onClick={() => setTab("connect")}
                  >
                    <Plug size={11} /> Connect AI CLI Hooks
                  </button>
                )}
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
                          {s.projectName ?? "Workspace"}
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
                      {formatAge(s.lastEventAt)} ago
                    </span>
                    <div className="agent-action-btns">
                      <button
                        type="button"
                        className="settings-btn"
                        onClick={() =>
                          focusAgentWorkspace(s.workspacePath, s.provider)
                        }
                      >
                        <ExternalLink size={11} /> Open IDE
                      </button>
                      {s.workspacePath && (
                        <button
                          type="button"
                          className="settings-icon-btn"
                          title="Open Folder"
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
                          <FolderOpen size={12} />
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

            {snippets.length > 0 && (
              <div className="agent-dev-card">
                <div className="agent-session-top">
                  <span className="agent-provider-name">
                    <TerminalSquare size={12} className="widget-accent-purple" />{" "}
                    1-Click Vibe Prompts
                  </span>
                  {mcpConfigJson && (
                    <button
                      type="button"
                      className="settings-btn"
                      onClick={() => copyText(mcpConfigJson, "Copied MCP JSON")}
                    >
                      <Copy size={11} /> MCP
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
            )}
          </div>
        )}

        {tab === "workspace" && (
          <div className="agent-edge-section">
            <div className="agent-dev-card">
              <span className="agent-provider-name">Vibe Checklist</span>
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
                      : "Next thing to ship..."
                  }
                />
                <button type="submit" className="notes-add-btn">
                  <Plus size={14} />
                </button>
              </form>
              <div className="notes-list">
                {notes.filter((n) => (n.kind ?? "todo") !== "note").length === 0 ? (
                  <span className="notes-empty">No open tasks.</span>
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
                  <Radio size={13} className="widget-accent-cyan" /> Dev Servers (
                  {telemetry.ports.ports.length})
                </span>
                {telemetry.ports.lanIp && (
                  <span className="agent-confidence-tag">
                    LAN {telemetry.ports.lanIp}
                  </span>
                )}
              </div>
              {telemetry.ports.ports.length === 0 ? (
                <span className="settings-hint">
                  No local dev servers running.
                </span>
              ) : (
                <div className="agent-ports-list">
                  {telemetry.ports.ports.map((p) => (
                    <div key={`${p.port}-${p.pid}`} className="agent-port-row">
                      <div className="agent-port-info">
                        <span className="port-live-dot" aria-hidden="true" />
                        <span className="port-badge">:{p.port}</span>
                        <span className="port-proc-name">{p.processName}</span>
                      </div>
                      <div className="agent-action-btns">
                        <button
                          type="button"
                          className="settings-btn"
                          onClick={() => window.open(p.localUrl, "_blank")}
                          title={`Open ${p.localUrl}`}
                        >
                          <ExternalLink size={11} />
                          <span>Open</span>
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
                          <Copy size={11} />
                        </button>
                        {p.killable && (
                          <button
                            type="button"
                            className="settings-btn is-danger-subtle"
                            onClick={() => killDevPort(p.pid)}
                            title={`Stop ${p.processName}`}
                          >
                            <Square size={10} />
                            <span>Stop</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="agent-dev-card">
              <div className="agent-session-top">
                <span className="agent-provider-name">
                  <GitBranch size={13} className="widget-accent-green" /> Git
                  Checkpoint
                </span>
                {telemetry.git?.isGitRepo && (
                  <span className="agent-confidence-tag">
                    {telemetry.git.branch} · {telemetry.git.dirtyCount} changed
                  </span>
                )}
              </div>
              {telemetry.git?.isGitRepo ? (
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
                    <Save size={11} /> Stash WIP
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
                    <GitBranch size={11} /> Save WIP Commit
                  </button>
                </div>
              ) : (
                <div className="agent-git-path-row">
                  <input
                    type="text"
                    className="settings-input"
                    placeholder="C:\path\to\project"
                    value={gitRepoDraft}
                    onChange={(e) => setGitRepoDraft(e.target.value)}
                    onBlur={() => {
                      if (gitRepoDraft !== settings.trackedGitRepo) {
                        updateSettings({ ...settings, trackedGitRepo: gitRepoDraft });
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

            <button
              type="button"
              className="vibe-disclosure-btn"
              onClick={() => setShowMoreDev((v) => !v)}
            >
              <span>More Tools (Docker, Logs, Color Picker)</span>
              <span>{showMoreDev ? "Hide" : "Show"}</span>
            </button>

            {showMoreDev && (
              <>
                <div className="agent-dev-card">
                  <div className="agent-session-top">
                    <span className="agent-provider-name">
                      <Container size={13} className="widget-accent-cyan" /> Docker (
                      {telemetry.docker.runningCount}/{telemetry.docker.totalCount})
                    </span>
                    <button
                      type="button"
                      className="settings-btn"
                      disabled={eyedropperActive}
                      onClick={pickScreenColor}
                    >
                      <Pipette size={11} />{" "}
                      {eyedropperActive
                        ? "Pick..."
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
                    <span className="settings-hint">No Docker containers detected.</span>
                  )}
                </div>

                <div className="agent-dev-card">
                  <div className="agent-session-top">
                    <span className="agent-provider-name">
                      <FileWarning size={13} className="widget-accent-amber" /> Logs (ERR{" "}
                      {telemetry.logs.errorCount})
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
                      <Copy size={11} /> Copy
                    </button>
                  </div>
                  <pre className="log-tail-pre">
                    {telemetry.logs.exists && telemetry.logs.lines.length > 0
                      ? telemetry.logs.lines.slice(-6).join("\n")
                      : "Waiting for log entries..."}
                  </pre>
                </div>

                <div className="agent-dev-card">
                  <div className="vibe-ambient-box">
                    <div className="agent-session-top">
                      <span className="agent-project-sub">
                        <Volume2 size={12} /> Ambient Volume
                      </span>
                      <span className="agent-confidence-tag">
                        {Math.round(ambientVolume * 100)}%
                      </span>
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
                    <span>Auto-minimize chat apps on Focus</span>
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
              </>
            )}
          </div>
        )}

        {tab === "connect" && (
          <div className="agent-edge-section">
            <div className="agent-dev-card">
              <div className="agent-session-top">
                <span className="agent-provider-name">
                  <Plug size={13} /> One-Click AI Hooks
                </span>
                <span className="agent-confidence-tag">
                  {hookStatuses.filter((h) => h.installed).length}/{hookStatuses.length} ready
                </span>
              </div>
              <span className="settings-hint">
                Connect your AI coding CLIs for live approvals. Safe <code>.veliq.bak</code> backups created automatically.
              </span>
              {hookStatuses.map((h) => (
                <div key={h.provider} className="agent-hook-card">
                  <div className="agent-session-top">
                    <span className="agent-provider-name">{h.displayName}</span>
                    <button
                      type="button"
                      disabled={busyHook === h.provider}
                      className={`settings-btn ${
                        h.installed ? "is-danger-subtle" : "is-selected"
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
                        ? "Disconnect"
                        : "Connect"}
                    </button>
                  </div>
                  <span className="settings-hint">{h.notes}</span>
                </div>
              ))}
            </div>

            <div className="agent-dev-card">
              <div className="agent-session-top">
                <span className="agent-provider-name">
                  <Smartphone size={13} className="widget-accent-cyan" />{" "}
                  Mobile Companion ({companionStatus.running ? "Live" : "Off"})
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
              {companionStatus.running && companionStatus.bindUrl && (
                <>
                  <div className="agent-action-btns">
                    <button
                      type="button"
                      className="settings-btn"
                      onClick={() => generatePairingQr()}
                    >
                      <QrCode size={12} /> Show Pair QR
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
                  {companionStatus.firewall && !companionStatus.firewall.rulePresent && (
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
                      <Copy size={11} /> Copy Windows Firewall Cmd
                    </button>
                  )}
                </>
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
                  Scan with phone, then approve above
                </span>
                <code style={{ fontSize: 10 }}>Code: {pairingQr.pairCode}</code>
              </div>
            )}

            <button
              type="button"
              className="vibe-disclosure-btn"
              onClick={() => setShowAdvancedSetup((v) => !v)}
            >
              <span>Paired Devices, Macro Pad &amp; Audit</span>
              <span>{showAdvancedSetup ? "Hide" : "Show"}</span>
            </button>

            {showAdvancedSetup && (
              <>
                <div className="agent-dev-card">
                  <span className="agent-provider-name">
                    Paired Devices ({companionDevices.filter((d) => !d.revoked).length})
                  </span>
                  {companionDevices.length === 0 ? (
                    <span className="settings-hint">No paired devices yet.</span>
                  ) : (
                    companionDevices.map((d) => (
                      <div key={d.id} className="agent-port-row">
                        <div className="agent-port-info">
                          <strong>
                            {d.name} {d.revoked ? "(Revoked)" : ""}
                          </strong>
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
                              <option value="qa_writer">QA &amp; Tasks</option>
                              <option value="macro_runner">Macros &amp; QA</option>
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
                      {editMacrosOpen ? "Done" : "Edit"}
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
                          placeholder="Macro label..."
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
                          <option value="build_project">Build</option>
                          <option value="git_status">Git Status</option>
                          <option value="git_wip_checkpoint">WIP Stash</option>
                          <option value="focus_project">Focus IDE</option>
                        </select>
                        <button
                          type="button"
                          className="notes-add-btn"
                          onClick={() => {
                            const lbl = newMacroLabel.trim();
                            if (!lbl) return;
                            saveMacrosList([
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
                            ]);
                            setNewMacroLabel("");
                          }}
                        >
                          <Plus size={13} />
                        </button>
                      </div>
                      {macros.map((m) => (
                        <div key={m.id} className="agent-port-row">
                          <span className="settings-hint">{m.label}</span>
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
                      ))}
                    </div>
                  )}
                </div>

                {(agentSnapshot.qaIssues ?? []).length > 0 && (
                  <div className="agent-dev-card">
                    <span className="agent-provider-name">
                      QA Reports ({agentSnapshot.qaIssues!.length})
                    </span>
                    {agentSnapshot.qaIssues!.slice(0, 3).map((q) => (
                      <div key={q.id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                        <div className="agent-port-row">
                          <span className="agent-port-info">
                            <strong>{q.title}</strong>
                          </span>
                          {q.attachmentId && (
                            <button
                              type="button"
                              className="settings-btn"
                              onClick={async () => {
                                if (qaPreviewUrl[q.id]) {
                                  setQaPreviewUrl((prev) => {
                                    const next = { ...prev };
                                    delete next[q.id];
                                    return next;
                                  });
                                  return;
                                }
                                const url = await dockBridge
                                  .getQaAttachmentDataUrl(q.attachmentId!)
                                  .catch(() => null);
                                if (url) {
                                  setQaPreviewUrl((prev) => ({ ...prev, [q.id]: url }));
                                }
                              }}
                            >
                              {qaPreviewUrl[q.id] ? "Hide" : "View"}
                            </button>
                          )}
                        </div>
                        {qaPreviewUrl[q.id] && (
                          <img
                            src={qaPreviewUrl[q.id]}
                            alt={q.title}
                            style={{
                              width: "100%",
                              maxHeight: 160,
                              objectFit: "contain",
                              borderRadius: 6,
                              border: "1px solid var(--at-rule-strong)",
                            }}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {auditLogs.length > 0 && (
                  <div className="agent-dev-card">
                    <span className="agent-provider-name">Recent Activity Log</span>
                    {auditLogs.slice(0, 4).map((a) => (
                      <span key={a.id} className="settings-hint">
                        [{a.actor}] {a.action} → {a.outcome}
                      </span>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
