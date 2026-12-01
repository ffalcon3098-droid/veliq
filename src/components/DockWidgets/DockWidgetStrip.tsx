import React, { useEffect, useMemo, useRef, useState } from "react";
import { dockBridge, type LocalAiStatusSnapshot } from "../../bridge/dockBridge";
import { CustomPluginPills } from "./CustomPluginPills";
import {
  Bluetooth,
  Bot,
  Calculator,
  Cloud,
  CloudRain,
  Container,
  FileSearch,
  FileWarning,
  GitBranch,
  Layers,
  ListTodo,
  Mic,
  Music,
  Network,
  Pause,
  Pipette,
  Play,
  Radio,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Sparkles,
  Sun,
  Swords,
  TerminalSquare,
  Timer,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  Zap,
} from "lucide-react";
import type {
  ActivePopover,
  AgentAnalyticsSummary,
  AgentSession,
  DockerSnapshot,
  GitHubSnapshot,
  GitWorkspaceStatus,
  LogTailSnapshot,
  MediaSnapshot,
  MmoEventPreset,
  PortsSnapshot,
  SystemMetrics,
  WeatherSnapshot,
} from "../../types/dock";
import {
  computeUpcomingMmoEvents,
  formatMmoCountdown,
} from "../../kits/mmoSchedule";
import { partitionEnabledWidgets } from "../../widgets/registry";

interface DockWidgetStripProps {
  enabledWidgets: string[];
  renderMode?: "all" | "agents-only" | "widgets-only";
  agentAnalytics: AgentAnalyticsSummary;
  agentSessions?: AgentSession[];
  system: SystemMetrics;
  weather: WeatherSnapshot;
  github: GitHubSnapshot;
  ports: PortsSnapshot;
  git: GitWorkspaceStatus | null;
  docker: DockerSnapshot;
  logs: LogTailSnapshot;
  activePopover: ActivePopover;
  pomodoroSeconds: number;
  pomodoroRunning: boolean;
  vibeActive: boolean;
  vibeSeconds: number;
  clientPitchMode?: boolean;
  mmoEventSchedule?: MmoEventPreset[];
  openNotesCount: number;
  latestNoteText?: string | null;
  onOpenAgentCenter: () => void;
  onTogglePopover: (popover: ActivePopover) => void;
  media?: MediaSnapshot;
  onMediaControl: (action: "play_pause" | "next" | "prev") => void;
}

function formatTimer(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function providerShortName(provider: string): string {
  switch (provider.toLowerCase()) {
    case "claude-code":
      return "Claude";
    case "antigravity":
      return "Antigravity";
    case "grok":
      return "Grok";
    case "cursor":
      return "Cursor";
    case "gemini-cli":
      return "Gemini";
    case "codex":
      return "Codex";
    default:
      return provider;
  }
}

function pickPrimaryAgent(sessions: AgentSession[]): AgentSession | null {
  if (sessions.length === 0) return null;
  const priority = (status: AgentSession["status"]): number => {
    switch (status) {
      case "needs_approval":
        return 0;
      case "working":
        return 1;
      case "error":
        return 2;
      case "idle":
        return 3;
      case "done":
        return 4;
      default:
        return 5;
    }
  };
  return [...sessions].sort((a, b) => {
    const diff = priority(a.status) - priority(b.status);
    if (diff !== 0) return diff;
    return Date.parse(b.lastEventAt) - Date.parse(a.lastEventAt);
  })[0];
}

function WeatherGlyph({ code }: { code: number }) {
  if (code === 0) return <Sun size={13} className="widget-accent-amber" />;
  if (code >= 51 && code <= 82)
    return <CloudRain size={13} className="widget-accent-cyan" />;
  return <Cloud size={13} className="widget-accent-cyan" />;
}

export const DockWidgetStrip: React.FC<DockWidgetStripProps> = React.memo(({
  enabledWidgets,
  renderMode = "all",
  agentAnalytics,
  agentSessions = [],
  system,
  weather,
  github,
  ports,
  git,
  docker,
  logs,
  activePopover,
  pomodoroSeconds,
  pomodoroRunning,
  vibeActive,
  vibeSeconds,
  clientPitchMode = false,
  mmoEventSchedule = [],
  openNotesCount,
  latestNoteText,
  onOpenAgentCenter,
  onTogglePopover,
  media,
  onMediaControl,
}) => {
  const effectiveIds =
    renderMode === "agents-only"
      ? enabledWidgets.includes("agents")
        ? ["agents"]
        : []
      : renderMode === "widgets-only"
        ? enabledWidgets.filter((id) => id !== "agents")
        : enabledWidgets;

  const sysEnterTimerRef = useRef<number | null>(null);
  const sysLeaveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (sysEnterTimerRef.current !== null) window.clearTimeout(sysEnterTimerRef.current);
      if (sysLeaveTimerRef.current !== null) window.clearTimeout(sysLeaveTimerRef.current);
    };
  }, []);

  const clearSysTimers = () => {
    if (sysEnterTimerRef.current !== null) {
      window.clearTimeout(sysEnterTimerRef.current);
      sysEnterTimerRef.current = null;
    }
    if (sysLeaveTimerRef.current !== null) {
      window.clearTimeout(sysLeaveTimerRef.current);
      sysLeaveTimerRef.current = null;
    }
  };

  const handleSystemZoneEnter = (target: "sys_hover_ram" | "sys_hover_cpu") => {
    clearSysTimers();
    const alreadyHover =
      activePopover === "sys_hover_ram" || activePopover === "sys_hover_cpu";
    if (alreadyHover) {
      if (activePopover !== target) {
        onTogglePopover(target);
      }
      return;
    }
    if (activePopover !== null) return;
    sysEnterTimerRef.current = window.setTimeout(() => {
      onTogglePopover(target);
    }, 115);
  };

  const handleSystemZoneLeave = () => {
    if (sysEnterTimerRef.current !== null) {
      window.clearTimeout(sysEnterTimerRef.current);
      sysEnterTimerRef.current = null;
    }
    if (sysLeaveTimerRef.current !== null) window.clearTimeout(sysLeaveTimerRef.current);
    sysLeaveTimerRef.current = window.setTimeout(() => {
      dockBridge.closeHoverPanelIfOutside().catch(() => {});
    }, 260);
  };

  const handleOpenTaskManager = () => {
    clearSysTimers();
    if (activePopover === "sys_hover_ram" || activePopover === "sys_hover_cpu") {
      onTogglePopover(null);
    }
    dockBridge.openTaskManager().catch(() => {});
  };

  const hasMmoWidget =
    effectiveIds.includes("mmo_events") && mmoEventSchedule.length > 0;
  const hasPicoWidget =
    effectiveIds.includes("pico_ai") ||
    effectiveIds.includes("pico_voice") ||
    effectiveIds.includes("pico_docs");
  const [mmoNowMs, setMmoNowMs] = useState(() => Date.now());
  const [picoStatus, setPicoStatus] = useState<LocalAiStatusSnapshot | null>(null);

  useEffect(() => {
    if (!hasMmoWidget) return;
    setMmoNowMs(Date.now());
    const id = window.setInterval(() => setMmoNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [hasMmoWidget]);

  useEffect(() => {
    if (!hasPicoWidget) return;
    let alive = true;
    const poll = () => {
      dockBridge
        .localAiStatus()
        .then((s) => {
          if (alive) setPicoStatus(s);
        })
        .catch(() => {});
    };
    poll();
    const id = window.setInterval(poll, 30_000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [hasPicoWidget]);

  if (effectiveIds.length === 0) return null;

  const { inlineIds, overflowDefs } = partitionEnabledWidgets(effectiveIds, 7);
  const nextMmo = hasMmoWidget
    ? computeUpcomingMmoEvents(mmoEventSchedule, new Date(mmoNowMs))[0] ?? null
    : null;

  const totalAgents = Math.max(
    agentSessions.length,
    agentAnalytics.workingCount +
      agentAnalytics.needsApprovalCount +
      agentAnalytics.doneCount +
      agentAnalytics.errorCount +
      agentAnalytics.idleCount
  );
  const primaryAgent = useMemo(
    () => pickPrimaryAgent(agentSessions),
    [agentSessions]
  );
  const uniqueProviders = useMemo(
    () => Array.from(new Set(agentSessions.map((s) => providerShortName(s.provider)))),
    [agentSessions]
  );
  const agentTileTitle =
    agentAnalytics.needsApprovalCount > 0
      ? `${agentAnalytics.needsApprovalCount} needs you`
      : agentAnalytics.workingCount > 0
      ? `${agentAnalytics.workingCount} Working`
      : uniqueProviders.length > 1
      ? uniqueProviders.slice(0, 2).join(" · ")
      : primaryAgent
      ? providerShortName(primaryAgent.provider)
      : "Agents";
  const agentTileSub =
    agentAnalytics.needsApprovalCount > 0
      ? primaryAgent?.currentTask ?? "Tap to review"
      : primaryAgent?.currentTask ??
        primaryAgent?.projectName ??
        (totalAgents > 0 ? `${totalAgents} live` : "No active CLI");
  const ramPctClamped = Math.max(0, Math.min(100, system.ramPercent));
  const ringCircumference = 62.83;
  const ringOffset = ringCircumference * (1 - ramPctClamped / 100);
  const batPctClamped =
    system.batteryPercent !== null
      ? Math.max(0, Math.min(100, system.batteryPercent))
      : 0;
  const batRingOffset = ringCircumference * (1 - batPctClamped / 100);

  const renderWidget = (id: string): React.ReactNode => {
    switch (id) {
      case "agents":
        return (
        <button
          type="button"
          className={`widget-pill widget-pill-agents ${
            activePopover === "agents" ? "is-active" : ""
          } ${
            agentAnalytics.needsApprovalCount > 0
              ? "is-needs-approval is-elevated"
              : agentAnalytics.workingCount > 0
              ? "is-working is-elevated"
              : agentAnalytics.errorCount > 0
              ? "is-elevated"
              : totalAgents > 0
              ? "is-live-idle"
              : ""
          }`}
          onClick={onOpenAgentCenter}
          title={`${agentTileTitle} — ${agentTileSub}`}
        >
          {primaryAgent ? (
            <span
              className={`agent-provider-orb provider-${primaryAgent.provider.toLowerCase()}`}
            >
              {providerShortName(primaryAgent.provider).charAt(0).toUpperCase()}
            </span>
          ) : (
            <Bot size={14} className="widget-accent-cyan" />
          )}
          <div className="widget-tile-col">
            <span
              className={
                agentAnalytics.needsApprovalCount > 0
                  ? "agent-pill-alert"
                  : "widget-tile-title"
              }
            >
              {agentTileTitle}
              {agentAnalytics.workingCount > 0 && (
                <span className="agent-flow-wave" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
              )}
            </span>
            <span className="widget-tile-sub">{agentTileSub}</span>
          </div>
          {totalAgents > 0 && (
            <span className="agent-tile-progress" aria-hidden="true">
              <span
                className={`agent-tile-progress-fill ${
                  agentAnalytics.workingCount > 0 ? "is-working" : ""
                }`}
                style={{
                  width:
                    agentAnalytics.workingCount > 0 ||
                    agentAnalytics.needsApprovalCount > 0
                      ? "78%"
                      : "45%",
                }}
              />
            </span>
          )}
        </button>
        );
      case "pico_ai": {
        const codeOn = Boolean(picoStatus?.picocode?.online);
        const docsOn = Boolean(picoStatus?.picodocs?.online);
        const voiceOn = Boolean(picoStatus?.picovoice?.online);
        const onlineCount = (codeOn ? 1 : 0) + (docsOn ? 1 : 0) + (voiceOn ? 1 : 0);
        return (
          <button
            type="button"
            className={`widget-pill widget-pill-pico ${
              activePopover === "pico_ai" ? "is-active" : ""
            } ${onlineCount > 0 ? "is-live" : ""}`}
            onClick={() =>
              onTogglePopover(activePopover === "pico_ai" ? null : "pico_ai")
            }
            title={`Pico Embedded AI (${onlineCount}/3 online) · Code: ${
              codeOn ? "Live" : "Off"
            } · Docs: ${docsOn ? "Live" : "Off"} · Voice: ${voiceOn ? "Live" : "Off"}`}
          >
            <Sparkles size={13} className="widget-pico-ico" />
            <span className="widget-pico-label">Pico AI</span>
            <span className="pico-dots" aria-hidden="true">
              <i className={`pico-dot ${codeOn ? "is-on" : ""}`} title="PicoCode" />
              <i className={`pico-dot ${docsOn ? "is-on" : ""}`} title="PicoDocs" />
              <i className={`pico-dot ${voiceOn ? "is-on" : ""}`} title="PicoVoice" />
            </span>
          </button>
        );
      }
      case "pico_voice": {
        const voiceOn = Boolean(picoStatus?.picovoice?.online);
        return (
          <button
            type="button"
            className={`widget-pill widget-pill-pico-icon ${
              activePopover === "pico_voice" ? "is-active" : ""
            }`}
            onClick={() =>
              onTogglePopover(activePopover === "pico_voice" ? null : "pico_voice")
            }
            title={`PicoVoice (${voiceOn ? "Live · Whisper + Turkish TTS" : "Offline"})`}
            aria-label="PicoVoice"
          >
            <Mic size={13} className="widget-pico-ico" />
            <span className={`pico-dot ${voiceOn ? "is-on" : ""}`} aria-hidden="true" />
          </button>
        );
      }
      case "pico_docs": {
        const docsOn = Boolean(picoStatus?.picodocs?.online);
        return (
          <button
            type="button"
            className={`widget-pill widget-pill-pico-icon ${
              activePopover === "pico_docs" ? "is-active" : ""
            }`}
            onClick={() =>
              onTogglePopover(activePopover === "pico_docs" ? null : "pico_docs")
            }
            title={`PicoDocs (${docsOn ? picoStatus?.picodocs?.detail ?? "Live" : "Offline"})`}
            aria-label="PicoDocs"
          >
            <FileSearch size={13} className="widget-pico-ico" />
            <span className={`pico-dot ${docsOn ? "is-on" : ""}`} aria-hidden="true" />
          </button>
        );
      }
      case "vibe":
        return (
        <button
          type="button"
          className={`widget-pill widget-pill-vibe ${
            vibeActive ? "is-vibe-running" : ""
          } ${activePopover === "vibe" ? "is-active" : ""}`}
          onClick={() =>
            onTogglePopover(activePopover === "vibe" ? null : "vibe")
          }
          title="Deep Vibe Mode (Ctrl+Alt+V)"
        >
          <Sparkles size={13} className="widget-accent-amber" />
          <span className="widget-mono-val">
            {vibeActive ? formatTimer(vibeSeconds) : "Vibe"}
          </span>
        </button>
        );
      case "ports":
        return (
        <button
          type="button"
          className={`widget-pill ${
            activePopover === "ports" ? "is-active" : ""
          }`}
          onClick={() =>
            onTogglePopover(activePopover === "ports" ? null : "ports")
          }
          title="Dev Server & Port Radar"
        >
          <Radio size={13} className="widget-accent-cyan" />
          <span className="widget-mono-val">
            {ports.ports.length > 0 ? `${ports.ports.length}P` : "Ports"}
          </span>
        </button>
        );
      case "git":
        return (
        <button
          type="button"
          className={`widget-pill ${
            activePopover === "git" ? "is-active" : ""
          }`}
          onClick={() =>
            onTogglePopover(activePopover === "git" ? null : "git")
          }
          title="Git Pulse & WIP Checkpoint"
        >
          <GitBranch size={13} className="widget-accent-green" />
          <span className="widget-mono-val">
            {git?.isGitRepo
              ? `${git.branch}${git.dirtyCount > 0 ? ` ~${git.dirtyCount}` : ""}`
              : "Git"}
          </span>
        </button>
        );
      case "ind_net":
        return (
        <button
          type="button"
          className={`widget-pill ${
            activePopover === "ind_net" ? "is-active" : ""
          }`}
          onClick={() =>
            onTogglePopover(activePopover === "ind_net" ? null : "ind_net")
          }
          title="NIC & PLC Radar"
        >
          <Network size={13} className="widget-accent-cyan" />
          <span className="widget-mono-val">PLC</span>
        </button>
        );
      case "ind_calc":
        return (
        <button
          type="button"
          className={`widget-pill ${
            activePopover === "ind_calc" ? "is-active" : ""
          } ${clientPitchMode ? "is-pitch-active" : ""}`}
          onClick={() =>
            onTogglePopover(activePopover === "ind_calc" ? null : "ind_calc")
          }
          title={
            clientPitchMode
              ? "Pitch Shield Active — Click to manage or restore"
              : "Eng Calc & Pitch Shield"
          }
        >
          {clientPitchMode ? (
            <ShieldCheck size={13} className="widget-accent-green" />
          ) : (
            <Calculator size={13} className="widget-accent-amber" />
          )}
          <span className="widget-mono-val">
            {clientPitchMode ? "Pitch" : "Eng"}
          </span>
        </button>
        );
      case "mmo_events":
        return (
        <button
          type="button"
          className={`widget-pill ${
            activePopover === "mmo_events" ? "is-active" : ""
          } ${nextMmo?.isSoon ? "is-mmo-soon" : ""}`}
          onClick={() =>
            onTogglePopover(activePopover === "mmo_events" ? null : "mmo_events")
          }
          title={
            nextMmo
              ? `${nextMmo.event.name} @ ${nextMmo.nextTime} (${formatMmoCountdown(nextMmo.remainingSec)})`
              : "MMO Events & AFK Watchdog"
          }
        >
          <Swords
            size={13}
            className={
              nextMmo?.isSoon ? "widget-accent-amber" : "widget-accent-purple"
            }
          />
          <span className="widget-mono-val">
            {nextMmo
              ? `${nextMmo.event.name} ${formatMmoCountdown(nextMmo.remainingSec, true)}`
              : "Events"}
          </span>
        </button>
        );
      case "snippets":
        return (
        <button
          type="button"
          className={`widget-pill ${
            activePopover === "snippets" ? "is-active" : ""
          }`}
          onClick={() =>
            onTogglePopover(activePopover === "snippets" ? null : "snippets")
          }
          title="Prompt Vault & Snippets"
        >
          <TerminalSquare size={13} className="widget-accent-purple" />
        </button>
        );
      case "eyedropper":
        return (
        <button
          type="button"
          className={`widget-pill ${
            activePopover === "eyedropper" ? "is-active" : ""
          }`}
          onClick={() =>
            onTogglePopover(activePopover === "eyedropper" ? null : "eyedropper")
          }
          title="Screen Eyedropper (#HEX)"
        >
          <Pipette size={13} className="widget-accent-amber" />
        </button>
        );
      case "logs":
        return (
        <button
          type="button"
          className={`widget-pill ${
            activePopover === "logs" ? "is-active" : ""
          }`}
          onClick={() =>
            onTogglePopover(activePopover === "logs" ? null : "logs")
          }
          title="Live Log Tailer"
        >
          <FileWarning
            size={13}
            className={
              logs.errorCount > 0 ? "widget-accent-amber" : "widget-accent-cyan"
            }
          />
          {logs.errorCount > 0 && (
            <span className="widget-count-badge">{logs.errorCount}</span>
          )}
        </button>
        );
      case "docker":
        return (
        <button
          type="button"
          className={`widget-pill ${
            activePopover === "docker" ? "is-active" : ""
          }`}
          onClick={() =>
            onTogglePopover(activePopover === "docker" ? null : "docker")
          }
          title="Docker Containers"
        >
          <Container size={13} className="widget-accent-cyan" />
          {docker.available && (
            <span className="widget-mono-val">
              {docker.runningCount}/{docker.totalCount}
            </span>
          )}
        </button>
        );
      case "controls":
        return (
        <button
          type="button"
          className={`widget-pill widget-controls-pill ${
            activePopover === "controls" ? "is-active" : ""
          }`}
          onClick={() =>
            onTogglePopover(activePopover === "controls" ? null : "controls")
          }
          title={`${system.isLaptop ? "Laptop" : "Desktop"} · Wi-Fi: ${
            system.wifiConnected ? system.wifiSsid ?? "Connected" : "Off"
          } · BT: ${system.bluetoothEnabled ? "On" : "Off"} · Sound: ${
            system.isMuted ? "Muted" : `${system.volumePercent ?? 75}%`
          }`}
        >
          <span
            className={`control-orb ${system.wifiConnected ? "is-on" : ""}`}
            aria-label="Wi-Fi"
          >
            {system.wifiConnected ? <Wifi size={12} /> : <WifiOff size={12} />}
          </span>
          <span
            className={`control-orb ${system.bluetoothEnabled ? "is-on" : ""}`}
            aria-label="Bluetooth"
          >
            <Bluetooth size={12} />
          </span>
          <span
            className={`control-orb ${!system.isMuted ? "is-on" : ""}`}
            aria-label="Sound"
          >
            {system.isMuted ? <VolumeX size={12} /> : <Volume2 size={12} />}
          </span>
        </button>
        );
      case "system":
        return (
        <div
          role="button"
          tabIndex={0}
          className={`widget-pill widget-pill-system ${
            activePopover === "system" ||
            activePopover === "sys_hover_ram" ||
            activePopover === "sys_hover_cpu"
              ? "is-active"
              : ""
          }`}
          onClick={handleOpenTaskManager}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              handleOpenTaskManager();
            }
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            clearSysTimers();
            onTogglePopover(activePopover === "system" ? null : "system");
          }}
          onMouseLeave={handleSystemZoneLeave}
          title={`${system.isLaptop ? "Laptop" : "Desktop"} · RAM ${system.ramUsedGb.toFixed(1)}/${system.ramTotalGb.toFixed(1)} GB · CPU ${Math.round(system.cpuPercent)}% (Hover: Top Apps · Click: Task Manager)`}
        >
          <span
            className="widget-ring-wrap"
            aria-hidden="true"
            onMouseEnter={() => handleSystemZoneEnter("sys_hover_ram")}
          >
            <svg className="widget-ring-svg" viewBox="0 0 26 26">
              <circle className="widget-ring-track" cx="13" cy="13" r="10" />
              <circle
                className={`widget-ring-fill ${ramPctClamped >= 75 ? "is-high" : ""}`}
                cx="13"
                cy="13"
                r="10"
                stroke={
                  ramPctClamped >= 75
                    ? "#f59e0b"
                    : "var(--dock-ring-stroke, rgb(var(--veliq-accent-rgb, 56, 189, 248)))"
                }
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
              />
            </svg>
            <span className="widget-ring-val">{Math.round(ramPctClamped)}</span>
          </span>
          <div className="widget-metrics-col">
            <span
              className="widget-metric-line is-hover-zone"
              onMouseEnter={() => handleSystemZoneEnter("sys_hover_ram")}
            >
              <span className="widget-metric-label">RAM</span>
              <span className="widget-metric-val">
                {system.ramUsedGb.toFixed(0)}G
              </span>
            </span>
            <span
              className="widget-metric-line is-hover-zone"
              onMouseEnter={() => handleSystemZoneEnter("sys_hover_cpu")}
            >
              <span className="widget-metric-label">CPU</span>
              <span className="widget-metric-val">
                {Math.round(system.cpuPercent)}%
              </span>
            </span>
          </div>
          {system.isLaptop && system.batteryPercent !== null && (
            <span
              className="widget-ring-wrap battery-ring-wrap"
              title={`Battery ${system.batteryPercent}%${
                system.isCharging ? " (Charging)" : ""
              }`}
            >
              <svg className="widget-ring-svg" viewBox="0 0 26 26">
                <circle className="widget-ring-track" cx="13" cy="13" r="10" />
                <circle
                  className="widget-ring-fill"
                  cx="13"
                  cy="13"
                  r="10"
                  stroke={batPctClamped <= 20 ? "#f87171" : "#4ade80"}
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={batRingOffset}
                />
              </svg>
              <span className="widget-ring-val battery-ring-val">
                {system.isCharging ? (
                  <Zap size={8} className="battery-zap-icon" />
                ) : null}
                {system.batteryPercent}
              </span>
            </span>
          )}
        </div>
        );
      case "weather":
        return (
        <button
          type="button"
          className={`widget-pill ${
            activePopover === "weather" ? "is-active" : ""
          }`}
          onClick={() =>
            onTogglePopover(activePopover === "weather" ? null : "weather")
          }
          title={`${weather.city}: ${weather.condition}`}
        >
          <WeatherGlyph code={weather.weatherCode} />
          <span className="widget-mono-val">
            {weather.status === "ready"
              ? `${Math.round(weather.temperatureC)}°`
              : "--°"}
          </span>
        </button>
        );
      case "github":
        return (
        <button
          type="button"
          className={`widget-pill ${
            activePopover === "github" ? "is-active" : ""
          }`}
          onClick={() =>
            onTogglePopover(activePopover === "github" ? null : "github")
          }
          title="GitHub Activity"
        >
          <GitBranch size={13} className="widget-accent-green" />
          {github.events.length > 0 && (
            <span className="widget-mono-val">{github.events.length}</span>
          )}
        </button>
        );
      case "media":
        if (!media?.active) {
          return (
            <button
              type="button"
              className={`widget-pill widget-media-compact ${
                activePopover === "media" ? "is-active" : ""
              }`}
              onClick={() =>
                onTogglePopover(activePopover === "media" ? null : "media")
              }
              title="Media Player (Nothing playing)"
              aria-label="Open Media Player"
            >
              <Music size={14} className="widget-media-idle-ico" />
            </button>
          );
        }
        return (
        <div
          className={`widget-pill widget-media-pill ${
            activePopover === "media" ? "is-active" : ""
          } ${
            media.playing ? "is-media-playing is-elevated" : "is-media-active"
          }`}
          title={`${media.title}${media.artist ? ` — ${media.artist}` : ""}${media.sourceApp ? ` (${media.sourceApp})` : ""}`}
        >
          <button
            type="button"
            className="widget-media-open"
            onClick={() => onTogglePopover(activePopover === "media" ? null : "media")}
            aria-label="Open Media Player"
          >
            {media.thumbnailDataUrl ? (
              <img
                src={media.thumbnailDataUrl}
                alt=""
                className="widget-media-art"
                draggable={false}
              />
            ) : media.playing ? (
              <span className="media-eq-bars" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
            ) : (
              <Music size={13} className="widget-media-idle-ico" />
            )}
            <span className="widget-media-title">
              {media.title || "Media"}
            </span>
          </button>
          <button
            type="button"
            className="widget-media-btn"
            onClick={() => onMediaControl("prev")}
            aria-label="Previous Track"
          >
            <SkipBack size={12} />
          </button>
          <button
            type="button"
            className="widget-media-btn widget-media-play"
            onClick={() => onMediaControl("play_pause")}
            aria-label="Play or Pause"
          >
            {media.playing ? <Pause size={12} /> : <Play size={12} />}
          </button>
          <button
            type="button"
            className="widget-media-btn"
            onClick={() => onMediaControl("next")}
            aria-label="Next Track"
          >
            <SkipForward size={12} />
          </button>
        </div>
        );
      case "pomodoro":
        return (
        <button
          type="button"
          className={`widget-pill ${
            activePopover === "pomodoro" ? "is-active" : ""
          }`}
          onClick={() =>
            onTogglePopover(activePopover === "pomodoro" ? null : "pomodoro")
          }
          title="Pomodoro Focus Timer"
        >
          {pomodoroRunning ? (
            <Pause size={12} className="widget-accent-amber" />
          ) : (
            <Timer size={13} className="widget-accent-amber" />
          )}
          <span className="widget-mono-val">{formatTimer(pomodoroSeconds)}</span>
        </button>
        );
      case "notes": {
        const hasOpenNote = openNotesCount > 0 || Boolean(latestNoteText);
        return (
        <button
          type="button"
          className={`widget-pill widget-pill-notes ${
            hasOpenNote ? "" : "is-compact"
          } ${activePopover === "notes" ? "is-active" : ""}`}
          onClick={() =>
            onTogglePopover(activePopover === "notes" ? null : "notes")
          }
          title={latestNoteText ? `To-Do: ${latestNoteText}` : "Quick Notes & Tasks"}
        >
          <span className="widget-notes-icon" aria-hidden="true">
            <ListTodo size={13} strokeWidth={2.1} />
          </span>
          {hasOpenNote ? (
            <div className="widget-tile-col">
              <span className="widget-tile-title">
                To-Do{openNotesCount > 0 ? ` (${openNotesCount})` : ""}
              </span>
              <span className="widget-tile-sub">
                {latestNoteText || `${openNotesCount} open`}
              </span>
            </div>
          ) : (
            <span className="widget-mono-val">Tasks</span>
          )}
        </button>
        );
      }
      default:
        return null;
    }
  };

  return (
    <div className="dock-widget-strip">
      {inlineIds.map((id) => (
        <React.Fragment key={id}>{renderWidget(id)}</React.Fragment>
      ))}
      {renderMode !== "agents-only" && <CustomPluginPills />}
      {overflowDefs.length > 0 && (
        <button
          type="button"
          className={`widget-pill ${activePopover === "hub" ? "is-active" : ""}`}
          onClick={() =>
            onTogglePopover(activePopover === "hub" ? null : "hub")
          }
          title="More widgets"
        >
          <Layers size={13} className="widget-accent-cyan" />
          <span className="widget-mono-val">+{overflowDefs.length}</span>
        </button>
      )}
    </div>
  );
});
