import React, { useEffect, useState } from "react";
import {
  Bluetooth,
  Check,
  Copy,
  KeyRound,
  Laptop,
  Monitor,
  Pause,
  Pipette,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Square,
  Trash2,
  Wifi,
  Wind,
  X,
  Zap,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import type { AmbientPreset } from "../../audio/ambientEngine";
import type {
  ActivePopover,
  AgentCenterSnapshot,
  DockerSnapshot,
  GitHubSnapshot,
  GitWorkspaceStatus,
  LogTailSnapshot,
  PickedColor,
  PortsSnapshot,
  PromptSnippet,
  ProviderHookStatus,
  QuickNote,
  SystemMetrics,
  WeatherSnapshot,
} from "../../types/dock";
import {
  WIDGET_REGISTRY,
  partitionEnabledWidgets,
} from "../../widgets/registry";
import { AgentCenterPopover } from "./AgentCenterPopover";

interface DockWidgetPopoverProps {
  activePopover: Exclude<ActivePopover, null>;
  enabledWidgets?: string[];
  onSelectPopover?: (popover: ActivePopover) => void;
  agentSnapshot: AgentCenterSnapshot;
  hookStatuses: ProviderHookStatus[];
  system: SystemMetrics;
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
  pomodoroSeconds: number;
  pomodoroRunning: boolean;
  vibeActive: boolean;
  vibeSeconds: number;
  vibePresetMinutes: number;
  ambientPreset: AmbientPreset;
  ambientVolume: number;
  onToggleDeepVibe: (presetMins?: number) => void;
  onUpdateAmbient: (preset: AmbientPreset, volume: number) => void;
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
  onAddNote: (text: string) => void;
  onToggleNote: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onTogglePomodoro: () => void;
  onResetPomodoro: (minutes: number) => void;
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
  onSelectPopover,
  agentSnapshot,
  hookStatuses,
  system,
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
  pomodoroSeconds,
  pomodoroRunning,
  vibeActive,
  vibeSeconds,
  vibePresetMinutes,
  ambientPreset,
  ambientVolume,
  onToggleDeepVibe,
  onUpdateAmbient,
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
  onToggleNote,
  onDeleteNote,
  onTogglePomodoro,
  onResetPomodoro,
  onClose,
}) => {
  const [noteInput, setNoteInput] = useState("");
  const [snipTitle, setSnipTitle] = useState("");
  const [snipBody, setSnipBody] = useState("");
  const [cityDraft, setCityDraft] = useState(weatherCity);
  const [ghUserDraft, setGhUserDraft] = useState(githubUsername);
  const [ghTokenDraft, setGhTokenDraft] = useState("");

  useEffect(() => {
    setCityDraft(weatherCity);
  }, [weatherCity]);

  useEffect(() => {
    setGhUserDraft(githubUsername);
  }, [githubUsername]);

  const titleMap: Record<Exclude<ActivePopover, null>, string> = {
    agents: "AI Agent Center",
    vibe: "Deep Vibe Mode",
    ports: "Dev Port Radar",
    git: "Git WIP Checkpoint",
    snippets: "Prompt Vault",
    eyedropper: "Screen Eyedropper",
    logs: "Live Log Tailer",
    docker: "Docker Containers",
    hub: "Vibe Widget Hub",
    controls: "Connectivity & Power",
    system: "System Telemetry",
    weather: "Weather",
    github: "GitHub Activity",
    calendar: "Calendar",
    notes: "Quick To-Do & Notes",
    pomodoro: "Focus Timer",
  };

  return (
    <div
      className="widget-popover"
      role="dialog"
      aria-label={titleMap[activePopover]}
    >
      <div className="settings-header">
        <span className="settings-title">{titleMap[activePopover]}</span>
        <div className="settings-header-actions">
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
      </div>

      {activePopover === "hub" && (
        <div className="popover-body">
          <div className="agent-list">
            {(
              partitionEnabledWidgets(enabledWidgets, 7).overflowDefs.length > 0
                ? partitionEnabledWidgets(enabledWidgets, 7).overflowDefs
                : WIDGET_REGISTRY.filter((w) => w.hasPopover)
            ).map((w) => (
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
            ))}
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

      {activePopover === "vibe" && (
        <div className="popover-body">
          <div className="popover-timer-display">{formatTimer(vibeSeconds)}</div>
          <div className="popover-preset-row">
            {[25, 50, 90].map((m) => (
              <button
                key={m}
                type="button"
                className="settings-btn"
                onClick={() => onToggleDeepVibe(m)}
              >
                {m}m
              </button>
            ))}
          </div>
          <button
            type="button"
            className={`vibe-main-btn ${vibeActive ? "is-stop" : ""}`}
            onClick={() => onToggleDeepVibe(vibePresetMinutes)}
          >
            {vibeActive ? "Stop Deep Vibe" : `Start ${vibePresetMinutes}m Flow`}
          </button>
          <div className="vibe-ambient-chips">
            {(["off", "brown", "rain", "cafe", "lofi"] as AmbientPreset[]).map(
              (preset) => (
                <button
                  key={preset}
                  type="button"
                  className={`agent-proj-chip ${
                    ambientPreset === preset ? "is-selected" : ""
                  }`}
                  onClick={() => onUpdateAmbient(preset, ambientVolume)}
                >
                  {preset}
                </button>
              )
            )}
          </div>
        </div>
      )}

      {activePopover === "ports" && (
        <div className="popover-body">
          <div className="agent-session-top">
            <span className="settings-hint">
              {ports.lanIp ? `LAN: ${ports.lanIp}` : "Local listening sockets"}
            </span>
            <button
              type="button"
              className="settings-btn"
              onClick={onRefreshDevTelemetry}
            >
              Scan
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
                    <span>{p.processName}</span>
                  </div>
                  <div className="agent-action-btns">
                    <button
                      type="button"
                      className="settings-btn"
                      onClick={() => window.open(p.localUrl, "_blank")}
                    >
                      Open
                    </button>
                    {p.killable && (
                      <button
                        type="button"
                        className="settings-btn is-danger-subtle"
                        onClick={() => onKillDevPort(p.pid)}
                      >
                        Kill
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
              </div>
              <button
                type="button"
                className="settings-btn"
                onClick={() =>
                  navigator.clipboard?.writeText(pickedColor.hex)
                }
              >
                <Copy size={11} /> HEX
              </button>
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
        <div className="popover-body">
          <div className="agent-session-top">
            <span className="controls-device-pill">
              {system.isLaptop ? <Laptop size={12} /> : <Monitor size={12} />}
              {system.isLaptop ? "Laptop Mode" : "Desktop PC"}
            </span>
            <span className="settings-hint">Auto-detected</span>
          </div>

          <div className="agent-port-row">
            <div className="agent-port-info">
              <span
                className={`control-orb ${system.wifiConnected ? "is-on" : ""}`}
              >
                <Wifi size={12} />
              </span>
              <div className="widget-tile-col">
                <span className="widget-tile-title">Wi-Fi</span>
                <span className="widget-tile-sub">
                  {system.wifiConnected
                    ? system.wifiSsid ?? "Connected"
                    : "Disconnected"}
                </span>
              </div>
            </div>
            <button
              type="button"
              className="settings-btn"
              onClick={() => dockBridge.openWindowsQuickPanel("wifi")}
            >
              Settings
            </button>
          </div>

          <div className="agent-port-row">
            <div className="agent-port-info">
              <span
                className={`control-orb ${
                  system.bluetoothEnabled ? "is-on" : ""
                }`}
              >
                <Bluetooth size={12} />
              </span>
              <div className="widget-tile-col">
                <span className="widget-tile-title">Bluetooth</span>
                <span className="widget-tile-sub">
                  {system.bluetoothEnabled ? "Radio Active" : "Off"}
                </span>
              </div>
            </div>
            <button
              type="button"
              className="settings-btn"
              onClick={() => dockBridge.openWindowsQuickPanel("bluetooth")}
            >
              Settings
            </button>
          </div>

          {system.isLaptop && system.batteryPercent !== null ? (
            <div className="agent-port-row">
              <div className="agent-port-info">
                <span className="control-orb is-on">
                  <Zap size={12} className="widget-accent-green" />
                </span>
                <div className="widget-tile-col">
                  <span className="widget-tile-title">
                    Battery {system.batteryPercent}%
                  </span>
                  <span className="widget-tile-sub">
                    {system.isCharging ? "Plugged in · Charging" : "On Battery"}
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="settings-btn"
                onClick={() => dockBridge.openWindowsQuickPanel("power")}
              >
                Power
              </button>
            </div>
          ) : (
            <div className="agent-port-row">
              <div className="agent-port-info">
                <span className="control-orb">
                  <Monitor size={12} />
                </span>
                <div className="widget-tile-col">
                  <span className="widget-tile-title">Desktop Power</span>
                  <span className="widget-tile-sub">
                    AC Workstation (No Battery)
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="settings-btn"
                onClick={() => dockBridge.openWindowsQuickPanel("power")}
              >
                Power
              </button>
            </div>
          )}
        </div>
      )}

      {activePopover === "system" && (
        <div className="popover-system-grid">
          <div className="popover-rings-row">
            <div className="popover-ring-card">
              <div className="popover-ring-wrap">
                <svg className="popover-ring-svg" viewBox="0 0 46 46">
                  <circle className="widget-ring-track" cx="23" cy="23" r="18" />
                  <circle
                    className="widget-ring-fill"
                    cx="23"
                    cy="23"
                    r="18"
                    stroke="#38bdf8"
                    strokeDasharray={113.1}
                    strokeDashoffset={
                      113.1 * (1 - Math.max(0, Math.min(100, system.cpuPercent)) / 100)
                    }
                  />
                </svg>
                <span className="popover-ring-pct">
                  {Math.round(system.cpuPercent)}%
                </span>
              </div>
              <div className="popover-ring-meta">
                <span className="popover-ring-title">CPU</span>
                <span className="popover-ring-sub">
                  {system.cpuPercent.toFixed(1)}% load
                </span>
              </div>
            </div>

            <div className="popover-ring-card">
              <div className="popover-ring-wrap">
                <svg className="popover-ring-svg" viewBox="0 0 46 46">
                  <circle className="widget-ring-track" cx="23" cy="23" r="18" />
                  <circle
                    className="widget-ring-fill"
                    cx="23"
                    cy="23"
                    r="18"
                    stroke={system.ramPercent >= 70 ? "#fb923c" : "#a855f7"}
                    strokeDasharray={113.1}
                    strokeDashoffset={
                      113.1 * (1 - Math.max(0, Math.min(100, system.ramPercent)) / 100)
                    }
                  />
                </svg>
                <span className="popover-ring-pct">
                  {Math.round(system.ramPercent)}%
                </span>
              </div>
              <div className="popover-ring-meta">
                <span className="popover-ring-title">Memory</span>
                <span className="popover-ring-sub">
                  {system.ramUsedGb.toFixed(1)}/{system.ramTotalGb.toFixed(1)}G
                </span>
              </div>
            </div>
          </div>

          {system.batteryPercent !== null && (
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

      {activePopover === "calendar" && <CalendarView />}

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
        <div className="popover-notes">
          <div className="agent-session-top">
            <span className="settings-hint">
              {notes.filter((n) => !n.done).length} active ·{" "}
              {notes.filter((n) => n.done).length} done
            </span>
          </div>
          <form
            className="notes-input-row"
            onSubmit={(e) => {
              e.preventDefault();
              if (!noteInput.trim()) return;
              onAddNote(noteInput);
              setNoteInput("");
            }}
          >
            <input
              type="text"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="Add a quick note..."
              className="notes-input"
            />
            <button type="submit" className="notes-add-btn" aria-label="Add Note">
              <Plus size={14} />
            </button>
          </form>

          <div className="notes-list">
            {notes.length === 0 ? (
              <span className="notes-empty">No notes yet.</span>
            ) : (
              notes.map((n) => (
                <div key={n.id} className={`note-row ${n.done ? "is-done" : ""}`}>
                  <button
                    type="button"
                    className="note-check-btn"
                    onClick={() => onToggleNote(n.id)}
                    aria-label="Toggle Note"
                  >
                    {n.done && <Check size={11} />}
                  </button>
                  <span className="note-text">{n.text}</span>
                  <button
                    type="button"
                    className="note-del-btn"
                    onClick={() => onDeleteNote(n.id)}
                    aria-label="Delete Note"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const CalendarView: React.FC = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const today = now.getDate();

  const monthLabel = now.toLocaleDateString([], {
    month: "long",
    year: "numeric",
  });

  const firstDay = new Date(year, month, 1).getDay();
  const mondayOffset = (firstDay + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells: Array<number | null> = [];
  for (let i = 0; i < mondayOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  const weekdays = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

  return (
    <div className="popover-calendar">
      <div className="calendar-month-label">{monthLabel}</div>
      <div className="calendar-grid">
        {weekdays.map((wd) => (
          <span key={wd} className="calendar-weekday">
            {wd}
          </span>
        ))}
        {cells.map((day, idx) => (
          <span
            key={idx}
            className={`calendar-day ${day === today ? "is-today" : ""} ${
              day === null ? "is-empty" : ""
            }`}
          >
            {day ?? ""}
          </span>
        ))}
      </div>
    </div>
  );
};
