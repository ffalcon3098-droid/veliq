import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FolderGit2,
  FolderOpen,
  Pause,
  Play,
  Plug,
  ShieldAlert,
  Sparkles,
  Square,
  Timer,
  Volume2,
  X,
} from "lucide-react";
import type { AmbientLayerId, AmbientMix, AmbientPreset } from "../../audio/ambientEngine";
import { dockBridge } from "../../bridge/dockBridge";
import type { VibeDebrief } from "../../hooks/useDockState";
import type {
  AgentCenterSnapshot,
  AgentStatus,
  DockSettings,
  ProviderHookStatus,
  WidgetTelemetrySnapshot,
} from "../../types/dock";

export function formatClock(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function formatDurationMinutes(secs: number): string {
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
    case "picocode":
      return "PicoCode";
    case "picostudio":
      return "PicoStudio";
    default:
      return provider;
  }
}

function statusLabel(status: AgentStatus): string {
  switch (status) {
    case "needs_approval":
      return "Approval";
    case "working":
      return "Working";
    case "done":
      return "Done";
    case "error":
      return "Error";
    case "idle":
      return "Idle";
    default:
      return "Offline";
  }
}

interface AgentsLiveTabProps {
  agentSnapshot: AgentCenterSnapshot;
  hookStatuses: ProviderHookStatus[];
  selectedProjectId: string;
  settings: DockSettings;
  telemetry: WidgetTelemetrySnapshot;
  vibeActive: boolean;
  vibePaused: boolean;
  vibeTotalSeconds: number;
  vibeSeconds: number;
  vibeIntention: string;
  ambientPreset: AmbientPreset;
  ambientMix: AmbientMix;
  ambientVolume: number;
  vibeMinimizedCount: number;
  vibeDebrief: VibeDebrief | null;
  ageTick: number;
  hooksOpen: boolean;
  onToggleHooksOpen: () => void;
  onInstallHook: (provider: string) => Promise<void> | void;
  onUninstallHook: (provider: string) => Promise<void> | void;
  onDecideApproval: (id: string, approved: boolean) => void;
  onFocusWorkspace: (workspacePath: string | null | undefined, provider: string) => void;
  onDismissSession: (sessionId: string) => void;
  onSelectVibePreset: (mins: number) => void;
  onToggleDeepVibe: (mins: number) => void;
  onPauseResumeVibe: () => void;
  onExtendVibeMinutes: (mins: number) => void;
  onSetVibeIntention: (text: string) => void;
  onToggleAmbientLayer: (layer: AmbientLayerId) => void;
  onUpdateAmbient: (preset: AmbientPreset, volume: number) => void;
  onRestoreVibeDistractions: () => void;
  onDismissVibeDebrief: () => void;
  onTriggerGitCheckpoint: (workspacePath: string, mode: "stash" | "commit") => void;
  onCopyText: (txt: string, label: string) => void;
}

export const AgentsLiveTab: React.FC<AgentsLiveTabProps> = React.memo(({
  agentSnapshot,
  hookStatuses,
  selectedProjectId,
  settings,
  telemetry,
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
  ageTick: _ageTick,
  hooksOpen,
  onToggleHooksOpen,
  onInstallHook,
  onUninstallHook,
  onDecideApproval,
  onFocusWorkspace,
  onDismissSession,
  onSelectVibePreset,
  onToggleDeepVibe,
  onPauseResumeVibe,
  onExtendVibeMinutes,
  onSetVibeIntention,
  onToggleAmbientLayer,
  onUpdateAmbient,
  onRestoreVibeDistractions,
  onDismissVibeDebrief,
  onTriggerGitCheckpoint,
  onCopyText,
}) => {
  const [statusFilter, setStatusFilter] = useState<"all" | AgentStatus>("all");
  const [vibeExpanded, setVibeExpanded] = useState(false);
  const [busyHook, setBusyHook] = useState<string | null>(null);

  const { sessions, analytics } = agentSnapshot;
  const pendingApprovals = agentSnapshot.pendingApprovals ?? [];

  const projectSessions = useMemo(
    () =>
      selectedProjectId === "all"
        ? sessions
        : sessions.filter((s) => s.projectId === selectedProjectId),
    [sessions, selectedProjectId]
  );

  const statusCounts = useMemo(() => {
    let working = 0;
    let needs_approval = 0;
    let done = 0;
    for (const s of projectSessions) {
      if (s.status === "working") working++;
      else if (s.status === "needs_approval") needs_approval++;
      else if (s.status === "done") done++;
    }
    return {
      all: projectSessions.length,
      working,
      needs_approval,
      done,
    };
  }, [projectSessions]);

  const filteredSessions = useMemo(() => {
    if (statusFilter === "all") return projectSessions;
    return projectSessions.filter((s) => s.status === statusFilter);
  }, [projectSessions, statusFilter]);

  const installedHookCount = useMemo(
    () => hookStatuses.filter((h) => h.installed).length,
    [hookStatuses]
  );

  const showVibePanel = vibeActive || vibeExpanded || Boolean(vibeDebrief);

  return (
    <div className="q-agents-wrap">
      {/* 1. Urgent Pending Approvals */}
      {pendingApprovals.map((apr) => (
        <div key={apr.id} className="q-card is-approval">
          <div className="q-card-top">
            <div className="q-provider-head">
              <ShieldAlert size={13} className="q-tone-amber" />
              <strong>{providerLabel(apr.provider)}</strong>
              <span className="q-muted">· {apr.toolName}</span>
            </div>
            <span className="q-pill is-amber">Needs you</span>
          </div>
          <p className="q-task-text">{apr.summary}</p>
          {apr.canRemoteDecide ? (
            <div className="q-row-actions">
              <button
                type="button"
                className="q-btn is-primary"
                onClick={() => onDecideApproval(apr.id, true)}
              >
                <Check size={11} /> Allow
              </button>
              <button
                type="button"
                className="q-btn is-danger"
                onClick={() => onDecideApproval(apr.id, false)}
              >
                <X size={11} /> Deny
              </button>
            </div>
          ) : (
            <span className="q-hint">Confirm directly in your IDE or terminal.</span>
          )}
        </div>
      ))}

      {/* 2. Status Filter Pills */}
      {projectSessions.length > 1 && (
        <div className="q-filter-strip">
          {(
            [
              ["all", "All", statusCounts.all],
              ["working", "Working", statusCounts.working],
              ["needs_approval", "Approval", statusCounts.needs_approval],
              ["done", "Done", statusCounts.done],
            ] as const
          ).map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              className={`q-filter-pill ${statusFilter === id ? "is-active" : ""}`}
              onClick={() => setStatusFilter(id)}
            >
              <span>{label}</span>
              <em>{count}</em>
            </button>
          ))}
        </div>
      )}

      {/* 3. Live Agent Sessions */}
      {filteredSessions.length === 0 ? (
        <div className="q-empty-card">
          <Sparkles size={16} className="q-muted" />
          <strong>No active agent sessions</strong>
          <p>
            Start Claude Code, Cursor, Codex, Gemini CLI, or Antigravity to monitor live work and approve actions here.
          </p>
        </div>
      ) : (
        <div className="q-session-list">
          {filteredSessions.map((s) => (
            <div key={s.id} className={`q-card is-status-${s.status}`}>
              <div className="q-card-top">
                <div className="q-provider-head">
                  <span className={`q-status-dot is-${s.status}`} aria-hidden="true" />
                  <div className="q-provider-titles">
                    <strong>{providerLabel(s.provider)}</strong>
                    <span className="q-sub-meta">
                      <FolderGit2 size={10} />
                      {s.projectName ?? "Workspace"}
                    </span>
                  </div>
                </div>
                <span className={`q-pill is-${s.status}`}>
                  {s.status === "needs_approval" && <ShieldAlert size={10} />}
                  {s.status === "done" && <CheckCircle2 size={10} />}
                  {s.status === "error" && <AlertCircle size={10} />}
                  {statusLabel(s.status)}
                </span>
              </div>

              {s.currentTask && (
                <p className="q-task-text" title={s.currentTask}>
                  {s.currentTask}
                </p>
              )}

              <div className="q-card-foot">
                <span className="q-age">{formatAge(s.lastEventAt)} ago</span>
                <div className="q-row-actions">
                  <button
                    type="button"
                    className="q-btn"
                    onClick={() => onFocusWorkspace(s.workspacePath, s.provider)}
                  >
                    <ExternalLink size={11} /> Focus
                  </button>
                  {s.workspacePath && (
                    <button
                      type="button"
                      className="q-icon-mini"
                      title="Open Folder"
                      onClick={() =>
                        dockBridge
                          .revealWorkspace(s.workspacePath!)
                          .catch((err) =>
                            onCopyText(
                              "",
                              err instanceof Error ? err.message : "Could not open folder"
                            )
                          )
                      }
                    >
                      <FolderOpen size={12} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="q-icon-mini"
                    onClick={() => onDismissSession(s.id)}
                    title="Dismiss"
                  >
                    <X size={12} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 4. Collapsible Deep Vibe Focus */}
      <section className={`q-card q-collapsible ${vibeActive ? "is-flowing" : ""}`}>
        <div className="q-collapse-head">
          <button
            type="button"
            className="q-collapse-trigger"
            onClick={() => setVibeExpanded((v) => !v)}
          >
            <Timer size={13} className={vibeActive ? "q-tone-emerald" : "q-muted"} />
            <strong>
              {vibeActive
                ? `${vibePaused ? "Paused" : "Deep Vibe"} · ${formatClock(vibeSeconds)}`
                : `Deep Vibe · ${settings.vibePresetMinutes}m`}
            </strong>
            {showVibePanel ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>

          <div className="q-row-actions">
            {vibeActive && (
              <>
                <button
                  type="button"
                  className="q-icon-mini"
                  onClick={onPauseResumeVibe}
                  title={vibePaused ? "Resume" : "Pause"}
                >
                  {vibePaused ? <Play size={11} /> : <Pause size={11} />}
                </button>
                <button
                  type="button"
                  className="q-btn"
                  onClick={() => onExtendVibeMinutes(5)}
                  title="Add 5m"
                >
                  +5m
                </button>
              </>
            )}
            <button
              type="button"
              className={`q-btn ${vibeActive ? "is-danger" : "is-primary"}`}
              onClick={() => onToggleDeepVibe(settings.vibePresetMinutes)}
            >
              {vibeActive ? <Square size={9} /> : <Play size={10} />}
              <span>{vibeActive ? "Stop" : "Focus"}</span>
            </button>
          </div>
        </div>

        {showVibePanel && (
          <div className="q-vibe-body">
            <div className="q-vibe-track" aria-hidden="true">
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

            <div className="q-vibe-meta-row">
              <div className="q-row-actions">
                {[25, 50, 90].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    className={`q-chip-btn ${
                      settings.vibePresetMinutes === mins ? "is-active" : ""
                    }`}
                    onClick={() => onSelectVibePreset(mins)}
                  >
                    {mins}m
                  </button>
                ))}
              </div>
              <span className="q-age">
                Focus {formatDurationMinutes(analytics.userFocusSecondsToday)}
              </span>
            </div>

            <input
              type="text"
              className="q-input"
              value={vibeIntention}
              onChange={(e) => onSetVibeIntention(e.target.value)}
              placeholder="Current focus goal..."
              maxLength={60}
            />

            <div className="q-ambient-row">
              {(
                [
                  ["lofi", "Lo-Fi"],
                  ["rain", "Rain"],
                  ["cafe", "Cafe"],
                  ["brown", "Brown"],
                  ["binaural", "40Hz"],
                ] as Array<[AmbientLayerId, string]>
              ).map(([id, label]) => {
                const active = (ambientMix[id] ?? 0) > 0.01 || ambientPreset === id;
                return (
                  <button
                    key={id}
                    type="button"
                    className={`q-chip-btn ${active ? "is-active" : ""}`}
                    onClick={() => onToggleAmbientLayer(id)}
                  >
                    {label}
                  </button>
                );
              })}
              <button
                type="button"
                className={`q-chip-btn ${
                  ambientPreset === "off" &&
                  !Object.values(ambientMix).some((v) => typeof v === "number" && v > 0.01)
                    ? "is-active"
                    : ""
                }`}
                onClick={() => onUpdateAmbient("off", ambientVolume)}
              >
                Mute
              </button>
            </div>

            <div className="q-vol-row">
              <Volume2 size={12} className="q-muted" />
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(ambientVolume * 100)}
                aria-label="Ambient volume"
                className="q-slider"
                onChange={(e) =>
                  onUpdateAmbient(ambientPreset, Number(e.target.value) / 100)
                }
              />
              <span className="q-age">{Math.round(ambientVolume * 100)}%</span>
            </div>

            {vibeDebrief && !vibeActive && (
              <div className="q-debrief">
                <div className="q-card-top">
                  <strong>
                    {vibeDebrief.completed ? "Session complete" : "Session ended"} ·{" "}
                    {Math.max(1, Math.round(vibeDebrief.elapsedSeconds / 60))}m
                  </strong>
                  <button
                    type="button"
                    className="q-icon-mini"
                    onClick={onDismissVibeDebrief}
                    title="Dismiss"
                  >
                    <X size={11} />
                  </button>
                </div>
                <span className="q-hint">
                  {vibeDebrief.intention ? `${vibeDebrief.intention} · ` : ""}
                  {vibeDebrief.dirtyFiles} modified · {vibeDebrief.agentsDone} done
                </span>
                <div className="q-row-actions">
                  {telemetry.git?.isGitRepo && (
                    <button
                      type="button"
                      className="q-btn is-primary"
                      onClick={() =>
                        onTriggerGitCheckpoint(telemetry.git!.workspacePath, "commit")
                      }
                    >
                      Save Git WIP
                    </button>
                  )}
                  {vibeMinimizedCount > 0 && (
                    <button
                      type="button"
                      className="q-btn"
                      onClick={onRestoreVibeDistractions}
                    >
                      Restore Apps ({vibeMinimizedCount})
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 5. Collapsible AI CLI Hooks (replaces entire Link tab cleanly) */}
      <section className="q-card q-collapsible">
        <div className="q-collapse-head">
          <button
            type="button"
            className="q-collapse-trigger"
            onClick={onToggleHooksOpen}
          >
            <Plug size={12} className="q-muted" />
            <strong>AI CLI Hooks</strong>
            <span className="q-age">
              {installedHookCount}/{hookStatuses.length} connected
            </span>
            {hooksOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>
        </div>

        {hooksOpen && (
          <div className="q-hooks-list">
            {hookStatuses.map((h) => (
              <div key={h.provider} className="q-hook-row">
                <div className="q-hook-info">
                  <strong>{h.displayName}</strong>
                  <span>{h.notes}</span>
                </div>
                <button
                  type="button"
                  disabled={busyHook === h.provider}
                  className={`q-btn ${h.installed ? "is-danger" : "is-primary"}`}
                  onClick={async () => {
                    setBusyHook(h.provider);
                    try {
                      if (h.installed) await onUninstallHook(h.provider);
                      else await onInstallHook(h.provider);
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
            ))}
            <div className="q-hook-row is-auto">
              <div className="q-hook-info">
                <strong>PicoCode &amp; PicoStudio</strong>
                <span>Auto-connected over local VELIQ pipe</span>
              </div>
              <span className="q-pill is-done">Auto</span>
            </div>
          </div>
        )}
      </section>
    </div>
  );
});
