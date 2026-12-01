import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FolderGit2,
  FolderOpen,
  Pause,
  Play,
  Plug,
  ShieldAlert,
  Sparkles,
  Square,
  TerminalSquare,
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
  PromptSnippet,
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

interface AgentsLiveTabProps {
  agentSnapshot: AgentCenterSnapshot;
  hookStatuses: ProviderHookStatus[];
  selectedProjectId: string;
  settings: DockSettings;
  telemetry: WidgetTelemetrySnapshot;
  snippets: PromptSnippet[];
  mcpConfigJson: string;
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
  onOpenConnectTab: () => void;
}

export const AgentsLiveTab: React.FC<AgentsLiveTabProps> = React.memo(({
  agentSnapshot,
  hookStatuses,
  selectedProjectId,
  settings,
  telemetry,
  snippets,
  mcpConfigJson,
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
  onOpenConnectTab,
}) => {
  const [statusFilter, setStatusFilter] = useState<"all" | AgentStatus>("all");
  const [vibeExpanded, setVibeExpanded] = useState(false);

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

  const hasUninstalledHooks = useMemo(
    () => hookStatuses.some((h) => !h.installed),
    [hookStatuses]
  );

  const showVibePanel = vibeActive || vibeExpanded || Boolean(vibeDebrief);

  return (
    <div className="agent-edge-section">
      {/* 1. Urgent Pending Approvals — Always First */}
      {pendingApprovals.map((apr) => (
        <div key={apr.id} className="agent-session-card status-needs_approval">
          <div className="agent-session-top">
            <span className="agent-provider-name">
              <ShieldAlert size={13} className="widget-accent-amber" />
              {providerLabel(apr.provider)} · {apr.toolName}
            </span>
            <span className="agent-status-pill status-needs_approval">Needs You</span>
          </div>
          <div className="agent-session-task is-multiline">{apr.summary}</div>
          {apr.canRemoteDecide ? (
            <div className="agent-action-btns">
              <button
                type="button"
                className="settings-btn is-selected"
                onClick={() => onDecideApproval(apr.id, true)}
              >
                <Check size={11} /> Allow
              </button>
              <button
                type="button"
                className="settings-btn is-danger-subtle"
                onClick={() => onDecideApproval(apr.id, false)}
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

      {/* 2. Filter Bar (when > 1 session) */}
      {projectSessions.length > 1 && (
        <div className="agent-filter-row">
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
              className={`agent-filter-chip ${statusFilter === id ? "is-selected" : ""}`}
              onClick={() => setStatusFilter(id)}
            >
              {label} <span>{count}</span>
            </button>
          ))}
        </div>
      )}

      {/* 3. Live Agent Sessions — Immediately Above the Fold */}
      {filteredSessions.length === 0 ? (
        <div className="agent-empty">
          <Sparkles size={18} className="widget-accent-cyan" />
          <span>Quiet workspace — ready for your AI agents.</span>
          <span className="settings-hint">
            Start Claude Code, Cursor, Codex, Gemini CLI, or Antigravity to track live sessions here.
          </span>
          {hasUninstalledHooks && (
            <button
              type="button"
              className="settings-btn is-selected"
              onClick={onOpenConnectTab}
            >
              <Plug size={11} /> Connect AI CLI Hooks
            </button>
          )}
        </div>
      ) : (
        filteredSessions.map((s) => (
          <div
            key={s.id}
            className={`agent-session-card status-${s.status} ${
              s.status === "working" ? "is-working" : ""
            }`}
          >
            <div className="agent-session-top">
              <div className="agent-provider-row">
                <span className={`agent-provider-orb provider-${s.provider.toLowerCase()}`}>
                  {providerInitial(s.provider)}
                </span>
                <div className="agent-provider-meta">
                  <span className="agent-provider-name">{providerLabel(s.provider)}</span>
                  <span className="agent-project-sub">
                    <FolderGit2 size={10} /> {s.projectName ?? "Workspace"}
                  </span>
                </div>
              </div>
              <span className={`agent-status-pill status-${s.status}`}>
                {s.status === "needs_approval" && <ShieldAlert size={11} />}
                {s.status === "done" && <CheckCircle2 size={11} />}
                {s.status === "error" && <AlertCircle size={11} />}
                {statusLabel(s.status)}
              </span>
            </div>

            {s.currentTask && (
              <div className="agent-session-task is-multiline" title={s.currentTask}>
                {s.currentTask}
              </div>
            )}

            <div className="agent-session-actions">
              <span className="agent-confidence-tag">{formatAge(s.lastEventAt)} ago</span>
              <div className="agent-action-btns">
                <button
                  type="button"
                  className="settings-btn"
                  onClick={() => onFocusWorkspace(s.workspacePath, s.provider)}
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
                  className="settings-icon-btn"
                  onClick={() => onDismissSession(s.id)}
                  title="Dismiss"
                >
                  <X size={12} />
                </button>
              </div>
            </div>
          </div>
        ))
      )}

      {/* 4. Sleek Collapsible Deep Vibe Strip */}
      <div className={`vibe-hero-strip ${vibeActive ? "is-flowing" : "is-compact"}`}>
        <div className="vibe-strip-top">
          <button
            type="button"
            className="vibe-compact-toggle"
            onClick={() => setVibeExpanded((v) => !v)}
            title="Expand or collapse Deep Vibe controls"
          >
            <Sparkles size={13} className="widget-accent-amber" />
            <span>
              {vibeActive
                ? `${vibePaused ? "Paused" : "Flowing"} · ${formatClock(vibeSeconds)}`
                : `Deep Vibe · ${settings.vibePresetMinutes}m`}
            </span>
            {showVibePanel ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>

          <div className="agent-action-btns">
            {vibeActive && (
              <>
                <button
                  type="button"
                  className="settings-btn"
                  onClick={onPauseResumeVibe}
                  title={vibePaused ? "Resume" : "Pause"}
                >
                  {vibePaused ? <Play size={11} /> : <Pause size={11} />}
                </button>
                <button
                  type="button"
                  className="settings-btn"
                  onClick={() => onExtendVibeMinutes(5)}
                  title="Add 5m"
                >
                  +5m
                </button>
              </>
            )}
            <button
              type="button"
              className={`settings-btn ${vibeActive ? "is-danger-subtle" : "is-selected"}`}
              onClick={() => onToggleDeepVibe(settings.vibePresetMinutes)}
            >
              {vibeActive ? <Square size={10} /> : <Play size={11} />}
              <span>{vibeActive ? "Stop" : "Focus"}</span>
            </button>
          </div>
        </div>

        {showVibePanel && (
          <>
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

            <div className="vibe-strip-row">
              <div className="agent-action-btns">
                {[25, 50, 90].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    className={`settings-btn ${
                      settings.vibePresetMinutes === mins ? "is-selected" : ""
                    }`}
                    onClick={() => onSelectVibePreset(mins)}
                  >
                    {mins}m
                  </button>
                ))}
              </div>
              <span className="agent-confidence-tag">
                You {formatDurationMinutes(analytics.userFocusSecondsToday)} · AI{" "}
                {formatDurationMinutes(analytics.agentWorkSecondsToday)}
              </span>
            </div>

            <input
              type="text"
              className="vibe-intention-input"
              value={vibeIntention}
              onChange={(e) => onSetVibeIntention(e.target.value)}
              placeholder="Focus goal (e.g. Ship Vibe Mixer 2.0)"
              maxLength={60}
            />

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
                const active = (ambientMix[id] ?? 0) > 0.01 || ambientPreset === id;
                return (
                  <button
                    key={id}
                    type="button"
                    className={`agent-proj-chip ${active ? "is-selected" : ""}`}
                    onClick={() => onToggleAmbientLayer(id)}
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
                onClick={() => onUpdateAmbient("off", ambientVolume)}
              >
                Mute
              </button>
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
                  onUpdateAmbient(ambientPreset, Number(e.target.value) / 100)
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
                    onClick={onDismissVibeDebrief}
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
                        onTriggerGitCheckpoint(telemetry.git!.workspacePath, "commit")
                      }
                    >
                      Save Git WIP
                    </button>
                  )}
                  {vibeMinimizedCount > 0 && (
                    <button
                      type="button"
                      className="settings-btn"
                      onClick={onRestoreVibeDistractions}
                    >
                      Restore Apps ({vibeMinimizedCount})
                    </button>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* 5. Quick Prompt Snippets */}
      {snippets.length > 0 && (
        <div className="agent-dev-card">
          <div className="agent-session-top">
            <span className="agent-provider-name">
              <TerminalSquare size={12} className="widget-accent-purple" /> 1-Click Prompts
            </span>
            {mcpConfigJson && (
              <button
                type="button"
                className="settings-btn"
                onClick={() => onCopyText(mcpConfigJson, "Copied MCP JSON")}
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
                onClick={() => onCopyText(s.body, `Copied: ${s.title}`)}
                title={s.body}
              >
                {s.title}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
});
