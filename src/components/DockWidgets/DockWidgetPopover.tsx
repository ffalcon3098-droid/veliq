import React, { useEffect, useState } from "react";
import {
  Activity,
  Check,
  Copy,
  Cpu,
  ExternalLink,
  KeyRound,
  MemoryStick,
  Music,
  PanelRightOpen,
  Pause,
  Pipette,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  SkipBack,
  SkipForward,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  Wind,
  X,
} from "lucide-react";
import { emit } from "@tauri-apps/api/event";
import { dockBridge } from "../../bridge/dockBridge";
import { requestEdgePanelTab } from "../../utils/picoStore";
import { useI18n } from "../../i18n/useI18n";
import type {
  AmbientLayerId,
  AmbientMix,
  AmbientPreset,
} from "../../audio/ambientEngine";
import type { VibeDebrief } from "../../hooks/useDockState";
import type {
  ActivePopover,
  AgentCenterSnapshot,
  AppGroup,
  DockSettings,
  DockerSnapshot,
  GitHubSnapshot,
  GitWorkspaceStatus,
  LogTailSnapshot,
  MediaSnapshot,
  PickedColor,
  PortsSnapshot,
  PromptSnippet,
  ProviderHookStatus,
  QuickNote,
  SystemMetrics,
  SystemProcessDetails,
  WeatherSnapshot,
} from "../../types/dock";
import {
  WIDGET_REGISTRY,
  partitionEnabledWidgets,
} from "../../widgets/registry";
import { filterWidgetsForKit } from "../../kits/workspaceKits";
import { AgentCenterPopover } from "./AgentCenterPopover";
import { IosControlCenter } from "./IosControlCenter";
import { DownloadsStackPopover } from "./DownloadsStackPopover";
import { SystemMonitorPopover } from "./SystemMonitorPopover";
import { PowerBatteryPopover } from "./PowerBatteryPopover";
import { MonitorsPopover } from "./MonitorsPopover";
import { AudioMixerPopover } from "./AudioMixerPopover";
import { SystemTrayPopover } from "./SystemTrayPopover";
import { ClipboardHistoryPopover } from "./ClipboardHistoryPopover";
import { WorkspacesPopover } from "./WorkspacesPopover";
import { PicoPopover } from "./PicoPopover";
import { NotesBoard } from "../Notes/NotesBoard";
import { TrayCenter } from "../TrayCenter/TrayCenter";

interface DockWidgetPopoverProps {
  activePopover: Exclude<ActivePopover, null>;
  enabledWidgets?: string[];
  settings?: DockSettings;
  apps?: AppGroup[];
  onUpdateSettings?: (next: DockSettings) => Promise<void> | void;
  onSelectPopover?: (popover: ActivePopover) => void;
  agentSnapshot: AgentCenterSnapshot;
  hookStatuses: ProviderHookStatus[];
  system: SystemMetrics;
  media?: MediaSnapshot;
  weather: WeatherSnapshot;
  github: GitHubSnapshot;
  ports: PortsSnapshot;
  git: GitWorkspaceStatus | null;
  docker: DockerSnapshot;
  logs: LogTailSnapshot;
  snippets: PromptSnippet[];
  pickedColor: PickedColor | null;
  eyedropperActive: boolean;
  weatherCity: string;
  githubUsername: string;
  notes: QuickNote[];
  layoutId?: string;
  layoutName?: string;
  layoutNoteIds?: string[];
  pomodoroSeconds: number;
  pomodoroRunning: boolean;
  vibeActive: boolean;
  vibePaused?: boolean;
  vibeTotalSeconds?: number;
  vibeSeconds: number;
  vibeIntention?: string;
  vibePresetMinutes: number;
  ambientPreset: AmbientPreset;
  ambientMix?: AmbientMix;
  ambientVolume: number;
  vibeMinimizedCount?: number;
  vibeDebrief?: VibeDebrief | null;
  onToggleDeepVibe: (presetMins?: number, intentionOverride?: string) => void;
  onPauseResumeVibe?: () => void;
  onExtendVibeMinutes?: (extraMins: number) => void;
  onSetVibeIntention?: (text: string) => void;
  onToggleAmbientLayer?: (layer: AmbientLayerId) => void;
  onUpdateAmbient: (preset: AmbientPreset, volume: number) => void;
  onRestoreVibeDistractions?: () => void;
  onDismissVibeDebrief?: () => void;
  onKillDevPort: (pid: number) => void;
  onTriggerGitCheckpoint: (
    workspacePath: string,
    mode: "stash" | "commit"
  ) => void;
  onRefreshDevTelemetry: () => void;
  onAddSnippet: (title: string, category: string, body: string) => void;
  onDeleteSnippet: (id: string) => void;
  onPickScreenColor: () => Promise<PickedColor | null>;
  onDockerAction: (
    containerId: string,
    action: "start" | "stop" | "restart"
  ) => void;
  onFocusAgentWorkspace: (
    workspacePath: string | null | undefined,
    provider: string
  ) => void;
  onDismissAgentSession: (sessionId: string) => void;
  onAddAgentTask: (workspacePath: string, title: string) => void;
  onToggleAgentTask: (taskId: string) => void;
  onDeleteAgentTask: (taskId: string) => void;
  onInstallAgentHook: (provider: string) => void;
  onUninstallAgentHook: (provider: string) => void;
  onUpdateCity: (city: string) => void;
  onUpdateGitHubUser: (username: string) => void;
  onSaveGitHubToken: (token: string) => void;
  onRefreshIntegrations: () => void;
  onAddNote: (text: string, body?: string, kind?: "todo" | "note", dueDate?: string) => void;
  onUpdateNote: (id: string, patch: Partial<QuickNote>) => void;
  onToggleNote: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onClearDoneNotes: () => void;
  onTogglePomodoro: () => void;
  onResetPomodoro: (minutes: number) => void;
  onMediaAction?: (action: "play_pause" | "next" | "prev") => void;
  onClose: () => void;
}

function formatTimer(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export const DockWidgetPopover: React.FC<DockWidgetPopoverProps> = ({
  activePopover,
  enabledWidgets = [],
  settings,
  apps: _apps = [],
  onUpdateSettings,
  onSelectPopover,
  agentSnapshot,
  hookStatuses,
  system,
  media = { active: false, title: "", artist: "", playing: false },
  weather,
  github,
  ports,
  git,
  docker,
  logs,
  snippets,
  pickedColor,
  eyedropperActive,
  weatherCity,
  githubUsername,
  notes,
  layoutId = "",
  layoutName = "",
  layoutNoteIds = [],
  pomodoroSeconds,
  pomodoroRunning,
  vibeActive,
  vibePaused = false,
  vibeTotalSeconds = 50 * 60,
  vibeSeconds,
  vibeIntention = "",
  vibePresetMinutes,
  ambientPreset,
  ambientMix = {},
  ambientVolume,
  vibeMinimizedCount = 0,
  vibeDebrief = null,
  onToggleDeepVibe,
  onPauseResumeVibe,
  onExtendVibeMinutes,
  onSetVibeIntention,
  onToggleAmbientLayer,
  onUpdateAmbient,
  onRestoreVibeDistractions,
  onDismissVibeDebrief,
  onKillDevPort,
  onTriggerGitCheckpoint,
  onRefreshDevTelemetry,
  onAddSnippet,
  onDeleteSnippet,
  onPickScreenColor,
  onDockerAction,
  onFocusAgentWorkspace,
  onDismissAgentSession,
  onAddAgentTask,
  onToggleAgentTask,
  onDeleteAgentTask,
  onInstallAgentHook,
  onUninstallAgentHook,
  onUpdateCity,
  onUpdateGitHubUser,
  onSaveGitHubToken,
  onRefreshIntegrations,
  onAddNote,
  onUpdateNote,
  onToggleNote,
  onDeleteNote,
  onClearDoneNotes,
  onTogglePomodoro,
  onResetPomodoro,
  onMediaAction,
  onClose,
}) => {

  const { lang } = useI18n();
  const isTr = lang === "tr";
  const [snipTitle, setSnipTitle] = useState("");
  const [snipBody, setSnipBody] = useState("");
  const [cityDraft, setCityDraft] = useState(weatherCity);
  const [ghUserDraft, setGhUserDraft] = useState(githubUsername);
  const [ghTokenDraft, setGhTokenDraft] = useState("");
  const [copiedPort, setCopiedPort] = useState<number | null>(null);
  const [sysProcDetails, setSysProcDetails] = useState<SystemProcessDetails | null>(null);
  const [sysFocusMetric, setSysFocusMetric] = useState<"cpu" | "ram">(() =>
    activePopover === "sys_hover_cpu" ? "cpu" : "ram"
  );

  const isSysView =
    activePopover === "system" ||
    activePopover === "sys_hover_cpu" ||
    activePopover === "sys_hover_ram";
  const isHoverSys =
    activePopover === "sys_hover_cpu" || activePopover === "sys_hover_ram";

  useEffect(() => {
    if (activePopover === "sys_hover_cpu") setSysFocusMetric("cpu");
    else if (activePopover === "sys_hover_ram") setSysFocusMetric("ram");
  }, [activePopover]);

  useEffect(() => {
    if (!isSysView) return;
    let alive = true;
    const poll = () => {
      dockBridge
        .getSystemProcessDetails()
        .then((res) => {
          if (alive) setSysProcDetails(res);
        })
        .catch(() => {});
    };
    poll();
    const id = window.setInterval(poll, 1600);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [isSysView]);

  useEffect(() => {
    setCityDraft(weatherCity);
  }, [weatherCity]);

  useEffect(() => {
    setGhUserDraft(githubUsername);
  }, [githubUsername]);

  const titleMap: Record<Exclude<ActivePopover, null>, string> = {
    agents: "AI Agent Center",
    pico_ai: isTr ? "Pico Yerel AI Merkezi" : "Pico Embedded AI",
    pico_voice: isTr ? "PicoVoice · Ses & Konuşma" : "PicoVoice Studio",
    pico_docs: isTr ? "PicoDocs · Belge Kasası" : "PicoDocs Vault",
    vibe: "Deep Vibe Mode",
    ports: "Dev Port Radar",
    git: "Git WIP Checkpoint",
    snippets: "Prompt Vault",
    eyedropper: "Screen Eyedropper",
    logs: "Live Log Tailer",
    docker: "Docker Containers",
    hub: "Vibe Widget Hub",
    controls: "Control Center",
    power: isTr ? "Güç ve Batarya" : "Power & Battery",
    monitors: isTr ? "Ekranlar" : "Displays",
    audio: isTr ? "Ses Mikseri" : "Audio Mixer",
    tray: isTr ? "Sistem Tepsisi" : "System Tray",
    clipboard: isTr ? "Pano Geçmişi" : "Clipboard History",
    downloads: isTr ? "Hızlı Klasörler" : "Quick Folders",
    workspaces: isTr ? "Çalışma Alanları" : "Workspaces",
    media: isTr ? "Medya Oynatıcı" : "Now Playing",
    system: "System Telemetry",
    sys_hover_cpu: isTr ? "CPU Kullanan Uygulamalar" : "Top CPU Apps",
    sys_hover_ram: isTr ? "RAM Kullanan Uygulamalar" : "Top Memory Apps",
    weather: "Weather",
    github: "GitHub Activity",
    calendar: "Notifications",
    notes: "Quick To-Do & Notes",
    pomodoro: "Focus Timer",
    ind_net: "NIC & PLC Radar",
    ind_calc: "Eng Calc & Pitch Shield",
    mmo_events: "MMO Events & Watchdog",
    os_themes: isTr ? "OS Temaları" : "OS Themes",
  };

  return (
    <div
      key={isHoverSys ? "sys_hover" : activePopover}
      className={`widget-popover ${isHoverSys ? "is-sys-hover-card" : ""}`}
      data-popover={activePopover}
      role="dialog"
      aria-label={titleMap[activePopover]}
      onMouseLeave={
        isHoverSys
          ? () => {
              window.setTimeout(() => {
                dockBridge.closeHoverPanelIfOutside().catch(() => {});
              }, 140);
            }
          : undefined
      }
    >
      {activePopover !== "calendar" &&
        activePopover !== "downloads" &&
        activePopover !== "workspaces" &&
        activePopover !== "system" &&
        activePopover !== "monitors" &&
        activePopover !== "audio" &&
        activePopover !== "tray" &&
        activePopover !== "power" &&
        activePopover !== "clipboard" && <div className="settings-header">
        <span className="settings-title">{titleMap[activePopover]}</span>
        <div className="settings-header-actions">
          {(activePopover === "pico_ai" ||
            activePopover === "pico_docs" ||
            activePopover === "pico_voice" ||
            activePopover === "notes") && (
            <button
              type="button"
              className="settings-icon-btn"
              onClick={async () => {
                const targetTab = activePopover === "notes" ? "notes" : "assist";
                requestEdgePanelTab(targetTab);
                try {
                  await emit("dock://edge-tab", targetTab);
                } catch {
                  // ignore outside Tauri
                }
                await dockBridge.setAgentCenterDetached(false).catch(() => {});
                if (settings && onUpdateSettings) {
                  if (settings.edgePanelSide !== "right" || !settings.edgePanelPinned) {
                    await onUpdateSettings({
                      ...settings,
                      edgePanelSide: "right",
                      edgePanelPinned: true,
                    });
                  }
                }
                // Let Rust toggle_agent_center(true) atomically close dock-panel and show agent-center
                // (calling onClose() before toggleAgentCenter kills this webview mid-invoke!).
                await dockBridge.toggleAgentCenter(true);
              }}
              title={
                isTr
                  ? "Sağ kenara sabitle (Tüm pencerelerin üzerinde kalır)"
                  : "Dock to Right Edge (Always on Top)"
              }
            >
              <PanelRightOpen size={13} />
            </button>
          )}
          {(activePopover === "weather" || activePopover === "github") && (
            <button
              type="button"
              className="settings-icon-btn"
              onClick={onRefreshIntegrations}
              title="Refresh"
            >
              <RefreshCw size={13} />
            </button>
          )}
          <button
            type="button"
            className="settings-icon-btn"
            onClick={onClose}
            title="Close"
          >
            <X size={13} />
          </button>
        </div>
      </div>}

      {activePopover === "hub" && (
        <div className="popover-body">
          <div className="agent-list">
            {(() => {
              const allowedEnabled = filterWidgetsForKit(
                enabledWidgets,
                settings?.activeKit
              );
              const overflow = partitionEnabledWidgets(allowedEnabled, 7).overflowDefs;
              const items =
                overflow.length > 0
                  ? overflow
                  : WIDGET_REGISTRY.filter(
                      (w) =>
                        w.hasPopover &&
                        filterWidgetsForKit([w.id], settings?.activeKit).length > 0
                    );
              return items.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  className="agent-hook-card"
                  onClick={() =>
                    onSelectPopover?.(w.id as Exclude<ActivePopover, null>)
                  }
                >
                  <span className="agent-provider-name">{w.label}</span>
                  <span className="settings-hint">{w.description}</span>
                </button>
              ));
            })()}
          </div>
        </div>
      )}

      {activePopover === "agents" && (
        <AgentCenterPopover
          agentSnapshot={agentSnapshot}
          hookStatuses={hookStatuses}
          onFocusWorkspace={onFocusAgentWorkspace}
          onDismissSession={onDismissAgentSession}
          onAddTask={onAddAgentTask}
          onToggleTask={onToggleAgentTask}
          onDeleteTask={onDeleteAgentTask}
          onInstallHook={onInstallAgentHook}
          onUninstallHook={onUninstallAgentHook}
        />
      )}

      {(activePopover === "pico_ai" ||
        activePopover === "pico_docs" ||
        activePopover === "pico_voice") && (
        <PicoPopover
          mode={
            activePopover === "pico_docs"
              ? "docs"
              : activePopover === "pico_voice"
              ? "voice"
              : "hub"
          }
          notes={notes}
          tasks={agentSnapshot.tasks}
          weather={weather}
          weatherCity={weatherCity}
          agentSessions={agentSnapshot.sessions}
          defaultWorkspacePath={agentSnapshot.projects[0]?.workspacePath ?? ""}
          onAddNote={(txt) => onAddNote(txt)}
          onAddTask={onAddAgentTask}
        />
      )}

      {activePopover === "vibe" && (
        <div className="popover-body vibe-popover-body">
          <div className="vibe-timer-header">
            <div className="popover-timer-display">{formatTimer(vibeSeconds)}</div>
            <span className="vibe-phase-badge">
              {vibeActive ? (vibePaused ? "Paused" : "In Flow") : "Ready"}
            </span>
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

          {onSetVibeIntention && (
            <div className="vibe-intention-box">
              <input
                type="text"
                className="vibe-intention-input"
                value={vibeIntention}
                onChange={(e) => onSetVibeIntention(e.target.value)}
                placeholder="Sprint intention (e.g. Auth refactor)"
                maxLength={60}
              />
              {!vibeActive &&
                agentSnapshot.tasks.filter((t) => !t.done).slice(0, 2).length > 0 && (
                  <div className="vibe-task-chips">
                    {agentSnapshot.tasks
                      .filter((t) => !t.done)
                      .slice(0, 2)
                      .map((task) => (
                        <button
                          key={task.id}
                          type="button"
                          className="agent-proj-chip"
                          onClick={() => onSetVibeIntention(task.title)}
                          title={`Use task: ${task.title}`}
                        >
                          {task.title}
                        </button>
                      ))}
                  </div>
                )}
            </div>
          )}

          <div className="popover-preset-row">
            {[25, 50, 90].map((m) => (
              <button
                key={m}
                type="button"
                className={`settings-btn ${vibePresetMinutes === m ? "is-selected" : ""}`}
                onClick={() => onToggleDeepVibe(m)}
              >
                {m}m
              </button>
            ))}
          </div>

          <div className="vibe-controls-row">
            <button
              type="button"
              className={`vibe-main-btn ${vibeActive ? "is-stop" : ""}`}
              onClick={() => onToggleDeepVibe(vibePresetMinutes)}
            >
              {vibeActive ? "Stop Flow" : `Start ${vibePresetMinutes}m Flow`}
            </button>
            {vibeActive && onPauseResumeVibe && (
              <button
                type="button"
                className="settings-btn"
                onClick={onPauseResumeVibe}
                title={vibePaused ? "Resume" : "Pause"}
              >
                {vibePaused ? <Play size={12} /> : <Pause size={12} />}
              </button>
            )}
            {vibeActive && onExtendVibeMinutes && (
              <button
                type="button"
                className="settings-btn"
                onClick={() => onExtendVibeMinutes(5)}
                title="Add 5 minutes"
              >
                +5m
              </button>
            )}
          </div>

          <div className="vibe-mixer-section">
            <div className="vibe-mixer-head">
              <span className="settings-hint">Ambient Mixer (layer multiple)</span>
              <span className="settings-hint">{Math.round(ambientVolume * 100)}%</span>
            </div>
            <div className="vibe-ambient-chips">
              {(
                [
                  ["lofi", "Lo-Fi"],
                  ["rain", "Rain"],
                  ["cafe", "Cafe"],
                  ["brown", "Brown"],
                  ["binaural", "40Hz"],
                ] as Array<[AmbientLayerId, string]>
              ).map(([layer, label]) => {
                const active =
                  (ambientMix[layer] ?? 0) > 0.01 || ambientPreset === layer;
                return (
                  <button
                    key={layer}
                    type="button"
                    className={`agent-proj-chip ${active ? "is-selected" : ""}`}
                    onClick={() =>
                      onToggleAmbientLayer
                        ? onToggleAmbientLayer(layer)
                        : onUpdateAmbient(active ? "off" : layer, ambientVolume)
                    }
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
          </div>

          {vibeMinimizedCount > 0 && onRestoreVibeDistractions && (
            <button
              type="button"
              className="settings-btn"
              onClick={onRestoreVibeDistractions}
            >
              <RotateCcw size={12} />
              <span>Restore {vibeMinimizedCount} minimized app(s)</span>
            </button>
          )}

          {vibeDebrief && !vibeActive && (
            <div className="vibe-debrief-card">
              <div className="vibe-debrief-head">
                <strong>
                  {vibeDebrief.completed ? "Sprint Complete" : "Sprint Summary"} ·{" "}
                  {Math.max(1, Math.round(vibeDebrief.elapsedSeconds / 60))}m
                </strong>
                {onDismissVibeDebrief && (
                  <button
                    type="button"
                    className="settings-icon-btn"
                    onClick={onDismissVibeDebrief}
                    title="Dismiss"
                  >
                    <X size={11} />
                  </button>
                )}
              </div>
              <span className="settings-hint">
                {vibeDebrief.intention ? `${vibeDebrief.intention} · ` : ""}
                {vibeDebrief.dirtyFiles} dirty Git file(s) · {vibeDebrief.agentsDone} agent done
              </span>
              <div className="vibe-debrief-actions">
                {git?.isGitRepo && (
                  <button
                    type="button"
                    className="settings-btn is-selected"
                    onClick={() =>
                      onTriggerGitCheckpoint(git.workspacePath, "commit")
                    }
                  >
                    Save Git WIP
                  </button>
                )}
                {vibeDebrief.minimizedCount > 0 && onRestoreVibeDistractions && (
                  <button
                    type="button"
                    className="settings-btn"
                    onClick={onRestoreVibeDistractions}
                  >
                    Restore Apps
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {activePopover === "ports" && (
        <div className="popover-body">
          <div className="agent-session-top">
            <span className="settings-hint">
              {ports.lanIp ? `LAN · ${ports.lanIp}` : "Local dev servers"}
            </span>
            <button
              type="button"
              className="settings-btn"
              onClick={onRefreshDevTelemetry}
            >
              <RefreshCw size={11} />
              <span>Scan</span>
            </button>
          </div>
          <div className="agent-ports-list">
            {ports.ports.length === 0 ? (
              <span className="notes-empty">No dev servers listening.</span>
            ) : (
              ports.ports.map((p) => (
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
                      title={p.localUrl}
                    >
                      <ExternalLink size={11} />
                      <span>Open</span>
                    </button>
                    <button
                      type="button"
                      className="settings-icon-btn"
                      title={`Copy ${p.lanUrl ?? p.localUrl}`}
                      onClick={() => {
                        navigator.clipboard
                          ?.writeText(p.lanUrl ?? p.localUrl)
                          .catch(() => {});
                        setCopiedPort(p.port);
                        window.setTimeout(
                          () =>
                            setCopiedPort((curr) =>
                              curr === p.port ? null : curr
                            ),
                          1200
                        );
                      }}
                    >
                      {copiedPort === p.port ? (
                        <Check size={11} />
                      ) : (
                        <Copy size={11} />
                      )}
                    </button>
                    {p.killable && (
                      <button
                        type="button"
                        className="settings-btn is-danger-subtle"
                        onClick={() => onKillDevPort(p.pid)}
                        title={`Stop ${p.processName}`}
                      >
                        <Square size={10} />
                        <span>Stop</span>
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {activePopover === "git" && (
        <div className="popover-body">
          {git?.isGitRepo ? (
            <>
              <div className="popover-stat-card">
                <div className="popover-stat-head">
                  <span>{git.repoName}</span>
                  <span className="widget-mono-val">{git.branch}</span>
                </div>
                <span className="settings-hint">
                  {git.dirtyCount} uncommitted · ahead {git.ahead} / behind{" "}
                  {git.behind}
                </span>
                {git.lastCommit && (
                  <span className="settings-hint">{git.lastCommit}</span>
                )}
              </div>
              <div className="popover-preset-row">
                <button
                  type="button"
                  className="settings-btn"
                  onClick={() =>
                    onTriggerGitCheckpoint(git.workspacePath, "stash")
                  }
                >
                  WIP Stash
                </button>
                <button
                  type="button"
                  className="settings-btn"
                  onClick={() =>
                    onTriggerGitCheckpoint(git.workspacePath, "commit")
                  }
                >
                  WIP Commit
                </button>
              </div>
            </>
          ) : (
            <span className="notes-empty">
              Set a repo path in Agent Center or Settings to track Git status.
            </span>
          )}
        </div>
      )}

      {activePopover === "snippets" && (
        <div className="popover-body">
          <form
            className="snippet-add-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!snipBody.trim()) return;
              onAddSnippet(snipTitle || "Quick Prompt", "Prompt", snipBody.trim());
              setSnipTitle("");
              setSnipBody("");
            }}
          >
            <input
              type="text"
              className="notes-input"
              placeholder="Title (e.g. Debug race)"
              value={snipTitle}
              onChange={(e) => setSnipTitle(e.target.value)}
            />
            <div className="notes-input-row">
              <input
                type="text"
                className="notes-input"
                placeholder="Prompt body..."
                value={snipBody}
                onChange={(e) => setSnipBody(e.target.value)}
              />
              <button type="submit" className="notes-add-btn">
                <Plus size={14} />
              </button>
            </div>
          </form>
          <div className="agent-list">
            {snippets.map((s) => (
              <div key={s.id} className="agent-hook-card">
                <div className="agent-session-top">
                  <span className="agent-provider-name">{s.title}</span>
                  <div className="agent-action-btns">
                    <button
                      type="button"
                      className="settings-btn"
                      onClick={() => navigator.clipboard?.writeText(s.body)}
                    >
                      <Copy size={11} /> Copy
                    </button>
                    <button
                      type="button"
                      className="note-del-btn"
                      onClick={() => onDeleteSnippet(s.id)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
                <span className="settings-hint">{s.body}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {activePopover === "eyedropper" && (
        <div className="popover-body">
          <button
            type="button"
            className="vibe-main-btn"
            disabled={eyedropperActive}
            onClick={onPickScreenColor}
          >
            <Pipette size={14} />
            {eyedropperActive
              ? "Click any pixel on screen (Esc cancels)..."
              : "Pick Pixel Color"}
          </button>
          {pickedColor && (
            <div className="eyedropper-result">
              <span
                className="eyedropper-swatch"
                style={{ backgroundColor: pickedColor.hex }}
              />
              <div className="eyedropper-vals">
                <strong>{pickedColor.hex}</strong>
                <span>{pickedColor.rgb}</span>
                <span className="settings-hint">
                  Tailwind ~ {pickedColor.tailwind}
                </span>
                {pickedColor.ral && (
                  <span className="settings-hint ind-ral-line">
                    {pickedColor.ral}
                  </span>
                )}
                {(pickedColor.ralAlternatives ?? []).length > 1 && (
                  <span className="settings-hint">
                    {pickedColor.ralAlternatives!.slice(0, 3).join(" · ")}
                  </span>
                )}
              </div>
              <div className="eyedropper-copy-stack">
                <button
                  type="button"
                  className="settings-btn"
                  onClick={() =>
                    navigator.clipboard?.writeText(pickedColor.hex)
                  }
                >
                  <Copy size={11} /> HEX
                </button>
                {pickedColor.ral && (
                  <button
                    type="button"
                    className="settings-btn"
                    onClick={() =>
                      navigator.clipboard?.writeText(pickedColor.ral!)
                    }
                  >
                    <Copy size={11} /> RAL
                  </button>
                )}
                {pickedColor.ral && (
                  <button
                    type="button"
                    className="settings-btn"
                    title="Copy industrial powder-coat specification line"
                    onClick={() =>
                      navigator.clipboard?.writeText(
                        `${pickedColor.ral} (${pickedColor.hex} · Electrostatic Powder Coat)`
                      )
                    }
                  >
                    <Copy size={11} /> Spec
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {activePopover === "logs" && (
        <div className="popover-body">
          <div className="agent-session-top">
            <span className="settings-hint">
              ERR: {logs.errorCount} · WARN: {logs.warnCount}
            </span>
            <button
              type="button"
              className="settings-btn"
              onClick={() =>
                navigator.clipboard?.writeText(logs.lines.slice(-16).join("\n"))
              }
            >
              <Copy size={11} /> Copy Tail
            </button>
          </div>
          <pre className="log-tail-pre">
            {logs.exists && logs.lines.length > 0
              ? logs.lines.slice(-14).join("\n")
              : "No log entries read yet."}
          </pre>
        </div>
      )}

      {activePopover === "docker" && (
        <div className="popover-body">
          {!docker.available ? (
            <span className="notes-empty">
              Docker CLI/daemon unavailable or not running.
            </span>
          ) : docker.containers.length === 0 ? (
            <span className="notes-empty">No containers found.</span>
          ) : (
            <div className="agent-ports-list">
              {docker.containers.map((c) => (
                <div key={c.id} className="agent-port-row">
                  <div className="agent-port-info">
                    <strong>{c.name}</strong>
                    <span className="settings-hint">{c.state}</span>
                  </div>
                  <div className="agent-action-btns">
                    {!c.running ? (
                      <button
                        type="button"
                        className="settings-btn"
                        onClick={() => onDockerAction(c.id, "start")}
                      >
                        <Play size={10} /> Start
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="settings-btn is-danger-subtle"
                        onClick={() => onDockerAction(c.id, "stop")}
                      >
                        <Square size={10} /> Stop
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activePopover === "controls" && (
        <IosControlCenter
          system={system}
          media={media}
          vibeActive={vibeActive}
          onToggleDeepVibe={() => onToggleDeepVibe(vibePresetMinutes)}
          onMediaAction={onMediaAction ?? (() => {})}
          onOpenPower={() => onSelectPopover?.("power")}
        />
      )}

      {activePopover === "power" && (
        <PowerBatteryPopover onClose={onClose} />
      )}

      {activePopover === "monitors" && (
        <MonitorsPopover onClose={onClose} />
      )}

      {activePopover === "audio" && (
        <AudioMixerPopover onClose={onClose} />
      )}

      {activePopover === "tray" && (
        <SystemTrayPopover onClose={onClose} />
      )}

      {activePopover === "clipboard" && (
        <ClipboardHistoryPopover onClose={onClose} />
      )}

      {activePopover === "media" && (() => {
        const dur = Math.max(0, media.durationSecs ?? 0);
        const pos = Math.min(dur || 0, Math.max(0, media.positionSecs ?? 0));
        const fmtSec = (s: number) => {
          const total = Math.max(0, Math.floor(s));
          return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
        };
        const vol = system.volumePercent ?? 75;
        return (
          <div className="popover-body media-popover-card">
            {media.thumbnailDataUrl && (
              <div
                className="media-popover-backdrop"
                style={{ backgroundImage: `url(${media.thumbnailDataUrl})` }}
                aria-hidden="true"
              />
            )}
            <div className="media-popover-top">
              <div className="media-popover-art-wrap">
                {media.thumbnailDataUrl ? (
                  <img
                    src={media.thumbnailDataUrl}
                    alt={media.title || "Album Art"}
                    className="media-popover-art"
                    draggable={false}
                  />
                ) : (
                  <div className="media-popover-art-fallback">
                    <Music size={24} />
                  </div>
                )}
              </div>
              <div className="media-popover-meta">
                <div className="media-popover-source-row">
                  <span className="media-popover-source">
                    {media.sourceApp || (isTr ? "Medya" : "Media")}
                  </span>
                  {media.playing && (
                    <span className="media-eq-bars" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                  )}
                </div>
                <strong className="media-popover-title">
                  {media.active && media.title
                    ? media.title
                    : isTr
                      ? "Aktif medya yok"
                      : "Nothing playing"}
                </strong>
                <span className="media-popover-artist">
                  {media.artist ||
                    (media.active
                      ? media.album || ""
                      : isTr
                        ? "Spotify, YouTube veya VLC başlatın"
                        : "Start Spotify, YouTube, or VLC")}
                </span>
              </div>
            </div>

            {dur > 0 && (
              <div className="media-seek-wrap">
                <input
                  type="range"
                  className="media-seek-range"
                  min={0}
                  max={Math.floor(dur)}
                  step={1}
                  value={Math.floor(pos)}
                  disabled={!media.canSeek}
                  onChange={(e) => {
                    const nextPos = Number(e.target.value);
                    dockBridge.mediaSeek(nextPos).catch(() => {});
                  }}
                  aria-label="Seek track position"
                />
                <div className="media-seek-times">
                  <span>{fmtSec(pos)}</span>
                  <span>{fmtSec(dur)}</span>
                </div>
              </div>
            )}

            <div className="media-transport-row">
              <button
                type="button"
                className="media-ctrl-btn"
                disabled={!media.active}
                onClick={() => onMediaAction?.("prev")}
                title={isTr ? "Önceki" : "Previous"}
              >
                <SkipBack size={16} />
              </button>
              <button
                type="button"
                className="media-ctrl-btn is-primary"
                disabled={!media.active}
                onClick={() => onMediaAction?.("play_pause")}
                title={media.playing ? (isTr ? "Duraklat" : "Pause") : (isTr ? "Oynat" : "Play")}
              >
                {media.playing ? <Pause size={18} /> : <Play size={18} />}
              </button>
              <button
                type="button"
                className="media-ctrl-btn"
                disabled={!media.active}
                onClick={() => onMediaAction?.("next")}
                title={isTr ? "Sonraki" : "Next"}
              >
                <SkipForward size={16} />
              </button>
            </div>

            <div className="media-vol-row">
              <button
                type="button"
                className="media-vol-mute"
                onClick={() => dockBridge.setSystemMuted(!system.isMuted).catch(() => {})}
                title={system.isMuted ? (isTr ? "Sesi Aç" : "Unmute") : (isTr ? "Sessize Al" : "Mute")}
              >
                {system.isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              </button>
              <input
                type="range"
                className="media-vol-slider"
                min={0}
                max={100}
                value={system.isMuted ? 0 : Math.round(vol)}
                onChange={(e) => {
                  const nextVol = Number(e.target.value);
                  dockBridge.setSystemVolume(nextVol).catch(() => {});
                }}
                aria-label="Master Volume"
              />
              <span className="media-vol-pct">
                {system.isMuted ? "0%" : `${Math.round(vol)}%`}
              </span>
            </div>
          </div>
        );
      })()}

      {activePopover === "system" && (
        <SystemMonitorPopover
          system={system}
          procDetails={sysProcDetails}
          onClose={onClose}
        />
      )}

      {isHoverSys && (
        <div className="popover-system-grid">
          <div className="sys-focus-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={sysFocusMetric === "ram"}
              className={`sys-focus-tab ${sysFocusMetric === "ram" ? "is-active" : ""}`}
              onClick={() => setSysFocusMetric("ram")}
            >
              <MemoryStick size={12} />
              <span>
                RAM {(sysProcDetails?.ramUsedGb ?? system.ramUsedGb).toFixed(1)}/
                {(sysProcDetails?.ramTotalGb ?? system.ramTotalGb).toFixed(0)}G
              </span>
              <b>{Math.round(sysProcDetails?.ramPercent ?? system.ramPercent)}%</b>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={sysFocusMetric === "cpu"}
              className={`sys-focus-tab ${sysFocusMetric === "cpu" ? "is-active" : ""}`}
              onClick={() => setSysFocusMetric("cpu")}
            >
              <Cpu size={12} />
              <span>CPU ({sysProcDetails?.logicalCores ?? "-"}t)</span>
              <b>{Math.round(sysProcDetails?.cpuPercent ?? system.cpuPercent)}%</b>
            </button>
          </div>

          <div className="sys-proc-list">
            {(sysFocusMetric === "cpu"
              ? sysProcDetails?.topCpu ?? []
              : sysProcDetails?.topRam ?? []
            ).map((proc) => {
              const barPct =
                sysFocusMetric === "cpu"
                  ? Math.min(100, Math.max(2, proc.cpuPercent))
                  : Math.min(100, Math.max(3, proc.ramPercent * 2.2));
              const metricText =
                sysFocusMetric === "cpu"
                  ? `${proc.cpuPercent.toFixed(1)}%`
                  : proc.ramMb >= 1024
                    ? `${(proc.ramMb / 1024).toFixed(2)} GB`
                    : `${Math.round(proc.ramMb)} MB`;
              return (
                <div key={proc.name} className="sys-proc-row">
                  <div className="sys-proc-meta">
                    <span className="sys-proc-name">{proc.name}</span>
                    {proc.pidCount > 1 && (
                      <span className="sys-proc-count">×{proc.pidCount}</span>
                    )}
                    <span className="sys-proc-val">{metricText}</span>
                  </div>
                  <div className="sys-proc-track">
                    <div
                      className={`sys-proc-fill ${
                        sysFocusMetric === "cpu" ? "is-cpu" : "is-ram"
                      }`}
                      style={{ width: `${barPct.toFixed(1)}%` }}
                    />
                  </div>
                </div>
              );
            })}

            {!sysProcDetails && (
              <div className="popover-empty">
                {isTr ? "İşlemler örnekleniyor..." : "Sampling running processes..."}
              </div>
            )}
          </div>

          {system.batteryPercent !== null && !isHoverSys && (
            <div className="popover-stat-card">
              <div className="popover-stat-head">
                <span>
                  Battery {system.isCharging ? "(Charging)" : "(On Battery)"}
                </span>
                <span className="widget-mono-val">{system.batteryPercent}%</span>
              </div>
              <div className="popover-bar-track">
                <div
                  className="popover-bar-fill fill-green"
                  style={{ width: `${system.batteryPercent}%` }}
                />
              </div>
            </div>
          )}

          <div className="sys-proc-footer">
            <button
              type="button"
              className="settings-btn is-selected"
              onClick={() => {
                dockBridge.openTaskManager().catch(() => {});
                onClose();
              }}
            >
              <Activity size={12} />
              <span>{isTr ? "Görev Yöneticisi" : "Task Manager"}</span>
            </button>
            <button
              type="button"
              className="settings-btn"
              onClick={() => {
                dockBridge.openResourceMonitor().catch(() => {});
                onClose();
              }}
            >
              <span>{isTr ? "Kaynak İzleyicisi" : "ResMon"}</span>
            </button>
          </div>
        </div>
      )}

      {activePopover === "weather" && (
        <div className="popover-weather">
          <div className="weather-hero">
            <div>
              <div className="weather-temp">
                {weather.status === "ready"
                  ? `${Math.round(weather.temperatureC)}°C`
                  : "--°C"}
              </div>
              <div className="weather-cond">
                {weather.city} · {weather.condition}
              </div>
            </div>
            {weather.status === "ready" && (
              <div className="weather-meta">
                <span>Feels {Math.round(weather.apparentC)}°C</span>
                <span className="weather-wind">
                  <Wind size={11} /> {Math.round(weather.windKmh)} km/h
                </span>
              </div>
            )}
          </div>

          {weather.errorMessage && (
            <div className="popover-error">{weather.errorMessage}</div>
          )}

          <form
            className="notes-input-row"
            onSubmit={(e) => {
              e.preventDefault();
              onUpdateCity(cityDraft.trim() || "Istanbul");
            }}
          >
            <input
              type="text"
              value={cityDraft}
              onChange={(e) => setCityDraft(e.target.value)}
              placeholder="City (e.g. Istanbul, London)"
              className="notes-input"
            />
            <button type="submit" className="pomodoro-sec-btn">
              Set
            </button>
          </form>
        </div>
      )}

      {activePopover === "github" && (
        <div className="popover-github">
          <form
            className="notes-input-row"
            onSubmit={(e) => {
              e.preventDefault();
              onUpdateGitHubUser(ghUserDraft.trim());
            }}
          >
            <input
              type="text"
              value={ghUserDraft}
              onChange={(e) => setGhUserDraft(e.target.value)}
              placeholder="GitHub username"
              className="notes-input"
            />
            <button type="submit" className="pomodoro-sec-btn">
              Save
            </button>
          </form>

          <form
            className="notes-input-row"
            onSubmit={(e) => {
              e.preventDefault();
              onSaveGitHubToken(ghTokenDraft);
              setGhTokenDraft("");
            }}
          >
            <input
              type="password"
              value={ghTokenDraft}
              onChange={(e) => setGhTokenDraft(e.target.value)}
              placeholder={
                github.hasToken
                  ? "PAT stored in Windows Vault (leave blank to clear)"
                  : "Optional PAT (stored in Windows Vault)"
              }
              className="notes-input"
            />
            <button
              type="submit"
              className="pomodoro-sec-btn"
              title="Store in Windows Credential Manager"
            >
              <KeyRound size={12} />
            </button>
          </form>

          {github.errorMessage && (
            <div className="popover-error">{github.errorMessage}</div>
          )}

          {github.ciRuns && github.ciRuns.length > 0 && (
            <div className="notes-list">
              {github.ciRuns.slice(0, 3).map((ci) => (
                <div key={ci.id} className="note-row">
                  <span
                    className={`gh-ci-dot ${
                      ci.conclusion === "success"
                        ? "is-ok"
                        : ci.conclusion === "failure"
                        ? "is-fail"
                        : "is-run"
                    }`}
                  />
                  <span className="note-text">
                    {ci.name} · {ci.conclusion ?? ci.status}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="notes-list">
            {github.status === "unconfigured" ? (
              <span className="notes-empty">
                Enter a GitHub username to view recent activity.
              </span>
            ) : github.events.length === 0 ? (
              <span className="notes-empty">No recent public events.</span>
            ) : (
              github.events.map((ev) => (
                <div key={ev.id} className="note-row">
                  <span className="gh-event-badge">{ev.eventType}</span>
                  <span className="note-text">{ev.repoName}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {activePopover === "downloads" && (
        <DownloadsStackPopover onClose={onClose} />
      )}

      {activePopover === "workspaces" && (
        <WorkspacesPopover activeLayoutId={layoutId} onClose={onClose} />
      )}

      {activePopover === "calendar" && (
        <TrayCenter
          notes={notes}
          sessions={agentSnapshot.sessions}
          system={system}
          weather={weather}
          vibeActive={vibeActive}
          vibeSeconds={vibeSeconds}
          onAddNoteForDay={(text, dueDate) => onAddNote(text, "", "todo", dueDate)}
          onOpenNotes={() => onSelectPopover?.("notes")}
          onOpenAgents={() => {
            onClose();
            void dockBridge.toggleAgentCenter(true);
          }}
          onClose={onClose}
        />
      )}

      {activePopover === "pomodoro" && (
        <div className="popover-pomodoro">
          <div className="pomodoro-readout">{formatTimer(pomodoroSeconds)}</div>
          <div className="pomodoro-actions">
            <button
              type="button"
              className="pomodoro-primary-btn"
              onClick={onTogglePomodoro}
            >
              {pomodoroRunning ? <Pause size={14} /> : <Play size={14} />}
              <span>{pomodoroRunning ? "Pause" : "Start"}</span>
            </button>
            <button
              type="button"
              className="pomodoro-sec-btn"
              onClick={() => onResetPomodoro(25)}
            >
              <RotateCcw size={13} />
              <span>25m</span>
            </button>
            <button
              type="button"
              className="pomodoro-sec-btn"
              onClick={() => onResetPomodoro(5)}
            >
              <span>5m Break</span>
            </button>
          </div>
        </div>
      )}

      {activePopover === "notes" && (
        <NotesBoard
          notes={notes}
          layoutId={layoutId}
          layoutName={layoutName}
          noteIds={layoutNoteIds}
          onAdd={onAddNote}
          onToggle={onToggleNote}
          onUpdate={onUpdateNote}
          onDelete={onDeleteNote}
          onClearDone={onClearDoneNotes}
          onStartFocus={(taskTitle) => {
            onSetVibeIntention?.(taskTitle);
            if (!vibeActive) {
              void onToggleDeepVibe();
            }
            onClose();
          }}
        />
      )}
    </div>
  );
};

