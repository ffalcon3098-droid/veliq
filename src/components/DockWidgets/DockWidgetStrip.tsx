import React from "react";
import {
  Battery,
  BatteryCharging,
  Bot,
  Cloud,
  CloudRain,
  Container,
  Cpu,
  FileWarning,
  GitBranch,
  Layers,
  Pause,
  Pipette,
  Play,
  Radio,
  SkipBack,
  SkipForward,
  Sparkles,
  StickyNote,
  Sun,
  TerminalSquare,
  Timer,
} from "lucide-react";
import type {
  ActivePopover,
  AgentAnalyticsSummary,
  DockerSnapshot,
  GitHubSnapshot,
  GitWorkspaceStatus,
  LogTailSnapshot,
  PortsSnapshot,
  SystemMetrics,
  WeatherSnapshot,
} from "../../types/dock";
import { partitionEnabledWidgets } from "../../widgets/registry";

interface DockWidgetStripProps {
  enabledWidgets: string[];
  agentAnalytics: AgentAnalyticsSummary;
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
  openNotesCount: number;
  onOpenAgentCenter: () => void;
  onTogglePopover: (popover: ActivePopover) => void;
  onMediaControl: (action: "play_pause" | "next" | "prev") => void;
}

function formatTimer(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function WeatherGlyph({ code }: { code: number }) {
  if (code === 0) return <Sun size={13} className="widget-accent-amber" />;
  if (code >= 51 && code <= 82)
    return <CloudRain size={13} className="widget-accent-cyan" />;
  return <Cloud size={13} className="widget-accent-cyan" />;
}

export const DockWidgetStrip: React.FC<DockWidgetStripProps> = ({
  enabledWidgets,
  agentAnalytics,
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
  openNotesCount,
  onOpenAgentCenter,
  onTogglePopover,
  onMediaControl,
}) => {
  if (enabledWidgets.length === 0) return null;

  const { inlineIds, overflowDefs } = partitionEnabledWidgets(enabledWidgets, 7);
  const showAgents = inlineIds.includes("agents");
  const showVibe = inlineIds.includes("vibe");
  const showPorts = inlineIds.includes("ports");
  const showGit = inlineIds.includes("git");
  const showSnippets = inlineIds.includes("snippets");
  const showEyedropper = inlineIds.includes("eyedropper");
  const showLogs = inlineIds.includes("logs");
  const showDocker = inlineIds.includes("docker");
  const showSystem = inlineIds.includes("system");
  const showWeather = inlineIds.includes("weather");
  const showGitHub = inlineIds.includes("github");
  const showMedia = inlineIds.includes("media");
  const showPomodoro = inlineIds.includes("pomodoro");
  const showNotes = inlineIds.includes("notes");

  const totalAgents =
    agentAnalytics.workingCount +
    agentAnalytics.needsApprovalCount +
    agentAnalytics.doneCount +
    agentAnalytics.errorCount +
    agentAnalytics.idleCount;

  return (
    <div className="dock-widget-strip">
      {showAgents && (
        <button
          type="button"
          className={`widget-pill widget-pill-agents ${
            activePopover === "agents" ? "is-active" : ""
          } ${
            agentAnalytics.needsApprovalCount > 0
              ? "is-needs-approval"
              : agentAnalytics.workingCount > 0
              ? "is-working"
              : ""
          }`}
          onClick={onOpenAgentCenter}
          title="Open veliq. Agent Center (Ctrl+Alt+A)"
        >
          <Bot
            size={14}
            className={
              agentAnalytics.needsApprovalCount > 0
                ? "widget-accent-amber"
                : "widget-accent-cyan"
            }
          />
          {agentAnalytics.needsApprovalCount > 0 ? (
            <span className="agent-pill-alert">
              {agentAnalytics.needsApprovalCount} needs you
              {agentAnalytics.workingCount > 0
                ? ` · ${agentAnalytics.workingCount}W`
                : ""}
            </span>
          ) : agentAnalytics.workingCount > 0 ? (
            <span className="widget-mono-val">
              {agentAnalytics.workingCount} working
            </span>
          ) : agentAnalytics.doneCount > 0 ? (
            <span className="widget-mono-val">
              {agentAnalytics.doneCount} done
            </span>
          ) : (
            <span className="widget-mono-val">
              {totalAgents > 0 ? `${totalAgents} idle` : "Agents"}
            </span>
          )}
        </button>
      )}
      {showVibe && (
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
      )}
      {showPorts && (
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
      )}
      {showGit && (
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
      )}
      {showSnippets && (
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
      )}
      {showEyedropper && (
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
      )}
      {showLogs && (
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
      )}
      {showDocker && (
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
      )}
      {showSystem && (
        <button
          type="button"
          className={`widget-pill ${
            activePopover === "system" ? "is-active" : ""
          }`}
          onClick={() =>
            onTogglePopover(activePopover === "system" ? null : "system")
          }
          title="System Telemetry (CPU / RAM)"
        >
          <Cpu size={13} className="widget-accent-cyan" />
          <div className="widget-metrics-col">
            <span className="widget-metric-line">
              <span className="widget-metric-label">CPU</span>
              <span className="widget-metric-val">
                {Math.round(system.cpuPercent)}%
              </span>
            </span>
            <span className="widget-metric-line">
              <span className="widget-metric-label">RAM</span>
              <span className="widget-metric-val">
                {Math.round(system.ramPercent)}%
              </span>
            </span>
          </div>
          {system.batteryPercent !== null && (
            <span className="widget-battery-chip">
              {system.isCharging ? (
                <BatteryCharging size={12} className="widget-accent-green" />
              ) : (
                <Battery size={12} className="widget-accent-green" />
              )}
              <span>{system.batteryPercent}%</span>
            </span>
          )}
        </button>
      )}

      {showWeather && (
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
      )}

      {showGitHub && (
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
      )}

      {showMedia && (
        <div className="widget-pill widget-media-pill" title="Media Controls">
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
            <Play size={12} />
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
      )}

      {showPomodoro && (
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
      )}

      {showNotes && (
        <button
          type="button"
          className={`widget-pill ${
            activePopover === "notes" ? "is-active" : ""
          }`}
          onClick={() =>
            onTogglePopover(activePopover === "notes" ? null : "notes")
          }
          title="Quick Notes"
        >
          <StickyNote size={13} className="widget-accent-purple" />
          {openNotesCount > 0 && (
            <span className="widget-count-badge">{openNotesCount}</span>
          )}
        </button>
      )}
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
};
