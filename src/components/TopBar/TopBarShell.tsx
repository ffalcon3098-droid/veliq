import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Battery,
  BatteryCharging,
  Bot,
  Check,
  ChevronUp,
  ClipboardList,
  Cloud,
  CloudRain,
  Coffee,
  Eye,
  FolderOpen,
  Layers,
  ListTodo,
  Monitor,
  Moon,
  Palette,
  Pause,
  Play,
  Plus,
  Search,
  Settings,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Square,
  Sun,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import { useDockState } from "../../hooks/useDockState";
import type { PowerStatusSnapshot, WorkspaceSnapshot } from "../../types/dock";
import "./topbar.css";

function formatClock(now: Date): { time: string; date: string } {
  const time = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const date = now.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
  return { time, date };
}

function formatMmSs(totalSec: number): string {
  const m = Math.floor(Math.max(0, totalSec) / 60);
  const s = Math.max(0, totalSec) % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function loadTone(pct: number): "is-ok" | "is-warn" | "is-high" {
  if (pct >= 80) return "is-high";
  if (pct >= 55) return "is-warn";
  return "is-ok";
}

function WeatherMiniIcon({ code }: { code: number }) {
  if (code === 0) return <Sun size={12} className="tb-accent-amber" />;
  if (code >= 51 && code <= 82) return <CloudRain size={12} className="tb-accent-cyan" />;
  return <Cloud size={12} className="tb-accent-cyan" />;
}

export const TopBarShell: React.FC = () => {
  const {
    settings,
    settingsOpen,
    activePopover,
    telemetry,
    notes,
    workLayout,
    pomodoroSeconds,
    pomodoroRunning,
    vibeActive,
    vibePaused,
    vibeTotalSeconds,
    vibeSeconds,
    vibeIntention,
    agentSnapshot,
    statusMessage,
    setSettingsOpen,
    setActivePopover,
    toggleAgentCenter,
    mediaControl,
    decideApproval,
    focusAgentWorkspace,
    toggleDeepVibe,
    pauseResumeVibe,
    extendVibeMinutes,
    openDockMenu,
    updateSettings,
    syncContentWidth,
    initialized,
  } = useDockState("topbar");

  const pillRef = useRef<HTMLElement | null>(null);
  const lastSizeRef = useRef<{ w: number; h: number } | null>(null);
  const lastWheelSwitchRef = useRef<number>(0);
  const lastVolWheelRef = useRef<number>(0);
  const volDraftRef = useRef<number>(telemetry.system.volumePercent ?? 50);
  const [now, setNow] = useState(() => new Date());
  const [islandToast, setIslandToast] = useState<string | null>(null);
  const [wsSnap, setWsSnap] = useState<WorkspaceSnapshot>({
    active: 1,
    counts: [0, 0, 0, 0, 0],
    autoTiling: false,
    gapPx: 10,
    activeBorder: true,
    sharpCorners: false,
    masterRatioPct: 55,
    monocle: false,
    floatingCount: 0,
    activeTitle: "",
  });
  const [powerStatus, setPowerStatus] = useState<PowerStatusSnapshot | null>(null);
  const prevDoneCountRef = useRef<number>(agentSnapshot.analytics.doneCount);
  const chargeGuardAlertedRef = useRef<boolean>(false);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof telemetry.system.volumePercent === "number") {
      volDraftRef.current = telemetry.system.volumePercent;
    }
  }, [telemetry.system.volumePercent]);

  const showToast = (msg: string) => {
    setIslandToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setIslandToast(null), 3200);
  };

  useEffect(() => {
    let alive = true;
    dockBridge
      .getPowerStatus()
      .then((snap) => {
        if (alive) setPowerStatus(snap);
      })
      .catch(() => {});
    let unlisten: (() => void) | null = null;
    dockBridge
      .onPowerUpdated((snap) => {
        if (alive) setPowerStatus(snap);
      })
      .then((fn) => {
        if (!alive) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    const poll = window.setInterval(() => {
      dockBridge
        .getPowerStatus()
        .then((snap) => {
          if (alive) setPowerStatus(snap);
        })
        .catch(() => {});
    }, 30_000);
    return () => {
      alive = false;
      unlisten?.();
      window.clearInterval(poll);
    };
  }, []);

  useEffect(() => {
    const guardOn = Boolean(powerStatus?.chargeGuard80);
    const charging = Boolean(telemetry.system.isCharging);
    const pct = telemetry.system.batteryPercent;
    if (!guardOn || !charging || pct == null || pct < 78) {
      chargeGuardAlertedRef.current = false;
      return;
    }
    if (pct >= 80 && !chargeGuardAlertedRef.current) {
      chargeGuardAlertedRef.current = true;
      showToast(
        settings.language === "tr"
          ? "Batarya %80 oldu — sağlık için prizden çekebilirsiniz"
          : "Battery reached 80% — unplug to preserve health"
      );
    }
  }, [
    powerStatus?.chargeGuard80,
    telemetry.system.isCharging,
    telemetry.system.batteryPercent,
    settings.language,
  ]);

  useEffect(() => {
    if (agentSnapshot.analytics.doneCount > prevDoneCountRef.current) {
      showToast("AI task completed");
    }
    prevDoneCountRef.current = agentSnapshot.analytics.doneCount;
  }, [agentSnapshot.analytics.doneCount]);

  useEffect(() => {
    if (statusMessage && statusMessage.trim()) {
      showToast(statusMessage.trim());
    }
  }, [statusMessage]);

  useEffect(() => {
    let alive = true;
    dockBridge
      .getWorkspaceSnapshot()
      .then((snap) => {
        if (alive) setWsSnap(snap);
      })
      .catch(() => {});
    let unWs: (() => void) | null = null;
    dockBridge
      .onWorkspacesUpdated((snap) => {
        if (alive) setWsSnap(snap);
      })
      .then((fn) => {
        if (!alive) fn();
        else unWs = fn;
      })
      .catch(() => {});
    return () => {
      alive = false;
      unWs?.();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 10_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const el = pillRef.current;
    if (settings.veliqOsMode) {
      lastSizeRef.current = null;
      return;
    }
    if (!el || !initialized) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      const naturalW = Math.max(rect.width, el.scrollWidth, el.offsetWidth);
      const targetW = Math.max(220, Math.ceil(naturalW + 28));
      const targetH = Math.max(36, Math.ceil(rect.height + 6));
      const prev = lastSizeRef.current;
      if (prev && Math.abs(prev.w - targetW) < 4 && Math.abs(prev.h - targetH) < 2) {
        return;
      }
      lastSizeRef.current = { w: targetW, h: targetH };
      void syncContentWidth(targetW, targetH);
    };

    const raf = window.requestAnimationFrame(measure);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [
    initialized,
    syncContentWidth,
    vibeActive,
    vibePaused,
    agentSnapshot.pendingApprovals?.[0]?.id,
    agentSnapshot.analytics.workingCount,
    telemetry.media?.active,
    telemetry.media?.title,
    telemetry.media?.playing,
    telemetry.weather.status,
    settings.enabledWidgets,
    islandToast,
    powerStatus?.caffeineActive,
    powerStatus?.nightLightEnabled,
    settings.activeCommunityTheme,
    settings.veliqOsMode,
  ]);

  const activeApproval = agentSnapshot.pendingApprovals?.[0] ?? null;

  const openNotesCount = useMemo(
    () => notes.filter((n) => !n.done).length,
    [notes]
  );

  const { time, date } = formatClock(now);
  const enabled = settings.enabledWidgets ?? [];
  const showAgents = enabled.includes("agents");
  const isMediaPlaying = Boolean(telemetry.media?.playing);
  const mediaTitle = telemetry.media?.title?.trim() ?? "";
  const showMedia =
    enabled.includes("media") && Boolean(telemetry.media?.active && mediaTitle);
  const showWeather =
    enabled.includes("weather") && telemetry.weather?.status === "ok";
  const showNotes = enabled.includes("notes");
  const showVibe = enabled.includes("vibe") || enabled.includes("pomodoro");

  const workingAgents = agentSnapshot.analytics.workingCount;
  const themeClass = `theme-${settings.theme}`;
  const isLight = settings.theme === "light-glass";

  const vibePct = vibeActive
    ? Math.max(
        0,
        Math.min(
          100,
          ((Math.max(1, vibeTotalSeconds) - vibeSeconds) /
            Math.max(1, vibeTotalSeconds)) *
            100
        )
      )
    : 0;

  return (
    <div
      className={`topbar-viewport ${isLight ? "is-light" : "is-dark"}${
        settings.veliqOsMode ? " is-omarchy-waybar" : ""
      }${settings.veliqOsMode && settings.minimalBarMode ? " is-minimal-waybar" : ""}`}
      data-dock-theme={settings.theme}
      onContextMenu={(e) => {
        e.preventDefault();
        void openDockMenu();
      }}
    >
      <header
        ref={pillRef}
        className={`topbar-pill ${themeClass}${
          activeApproval ? " is-approval" : ""
        }${vibeActive ? " is-vibe" : ""}${
          workingAgents > 0 ? " is-agent-working" : ""
        }`}
        aria-label="Veliq Top Bar"
      >
        {vibeActive && !activeApproval && (
          <span
            className="topbar-vibe-fill"
            style={{ width: `${vibePct}%` }}
            aria-hidden="true"
          />
        )}

        {activeApproval ? (
          <div className="topbar-approval-row">
            <span className="topbar-dot is-amber is-pulse" />
            <span className="topbar-approval-label">
              <strong>{activeApproval.provider}</strong>
              <span className="topbar-approval-summary">
                {activeApproval.summary || "Needs approval"}
              </span>
            </span>
            <div className="topbar-approval-actions">
              <button
                type="button"
                className="topbar-chip-btn is-allow"
                onClick={() => void decideApproval(activeApproval.id, true)}
                title="Allow"
              >
                <Check size={12} />
                <span>Allow</span>
              </button>
              <button
                type="button"
                className="topbar-chip-btn is-deny"
                onClick={() => void decideApproval(activeApproval.id, false)}
                title="Deny"
              >
                <X size={12} />
              </button>
              <button
                type="button"
                className="topbar-icon-btn"
                onClick={() =>
                  void focusAgentWorkspace(
                    activeApproval.workspacePath ?? null,
                    activeApproval.provider
                  )
                }
                title="Focus workspace"
              >
                <Eye size={12} />
              </button>
            </div>
          </div>
        ) : islandToast ? (
          <div className="topbar-toast-row" role="status">
            <span className="topbar-dot is-cyan" />
            <span className="topbar-toast-text">{islandToast}</span>
            <button
              type="button"
              className="topbar-icon-btn"
              onClick={() => setIslandToast(null)}
              aria-label="Dismiss"
            >
              <X size={11} />
            </button>
          </div>
        ) : settings.veliqOsMode && settings.minimalBarMode ? (
          <>
            {/* PURE 3-CLUSTER OMARCHY WAYBAR — Left: Menu + 1..5 Workspaces + BSP/MON + Active Window */}
            <div className="topbar-section topbar-left">
              <button
                type="button"
                className="topbar-item topbar-os-btn"
                onClick={() => void dockBridge.openPanel("os-launcher", null).catch(() => {})}
                title="Menu (Win)"
                style={{ color: "var(--q-accent)", fontWeight: 700 }}
              >
                <span>◆</span>
              </button>

              <div
                className="topbar-ws-strip"
                role="tablist"
                aria-label="Workspaces"
                onWheel={(e) => {
                  const nowMs = Date.now();
                  if (nowMs - lastWheelSwitchRef.current < 240) return;
                  lastWheelSwitchRef.current = nowMs;
                  const delta = e.deltaY > 0 ? 1 : -1;
                  const nextWs = ((wsSnap.active - 1 + delta + 5) % 5) + 1;
                  void dockBridge.switchTilerWorkspace(nextWs).catch(() => {});
                }}
              >
                {[1, 2, 3, 4, 5].map((n) => {
                  const count = wsSnap.counts[n - 1] ?? 0;
                  const isActive = wsSnap.active === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      className={`topbar-ws-pill ${isActive ? "is-active" : ""}${
                        count > 0 ? " has-windows" : ""
                      }`}
                      onClick={() => void dockBridge.switchTilerWorkspace(n).catch(() => {})}
                      title={`Workspace ${n} (${count} · Win+Alt+${n})`}
                    >
                      <span>{n}</span>
                      {count > 0 && !isActive && <i className="topbar-ws-dot" />}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                className={`topbar-item topbar-bsp-pill ${
                  settings.autoTiling ? "is-on" : ""
                }`}
                onClick={() =>
                  void updateSettings({
                    ...settings,
                    autoTiling: !settings.autoTiling,
                  })
                }
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  void dockBridge.retileNow().catch(() => {});
                }}
                title={
                  settings.autoTiling
                    ? `BSP ${wsSnap.masterRatioPct}% (Click off · Right-click retile · Win+Alt+T)`
                    : "Floating (Click to enable BSP Auto-Tiling · Win+Alt+T)"
                }
              >
                <span className="topbar-mono">
                  {wsSnap.monocle ? "MON" : settings.autoTiling ? "BSP" : "FLT"}
                </span>
              </button>

              {wsSnap.activeTitle && (
                <span className="topbar-active-title" title={wsSnap.activeTitle}>
                  {wsSnap.activeTitle}
                </span>
              )}
            </div>

            {/* Center: Crisp Monospace Clock or Live Vibe Countdown */}
            <div className="topbar-section topbar-center">
              {vibeActive ? (
                <button
                  type="button"
                  className="topbar-clock"
                  onClick={() =>
                    setActivePopover(activePopover === "vibe" ? null : "vibe")
                  }
                  title={vibeIntention || "Deep Vibe Flow"}
                >
                  <Sparkles size={11} className="tb-accent-amber" />
                  <span className="topbar-clock-time">{formatMmSs(vibeSeconds)}</span>
                </button>
              ) : (
                <button
                  type="button"
                  className={`topbar-clock ${
                    activePopover === "calendar" ? "is-open" : ""
                  }`}
                  onClick={() =>
                    setActivePopover(
                      activePopover === "calendar" ? null : "calendar"
                    )
                  }
                  title="Calendar"
                >
                  <span className="topbar-clock-time">{time}</span>
                  <span className="topbar-clock-dot" aria-hidden="true" />
                  <span className="topbar-clock-date">{date}</span>
                </button>
              )}
            </div>

            {/* Right: Minimal Monochrome Telemetry + Active Agents + Scroll Volume + Power */}
            <div className="topbar-section topbar-right">
              {workingAgents > 0 && (
                <button
                  type="button"
                  className="topbar-item topbar-mono-cluster"
                  onClick={() => void toggleAgentCenter()}
                  title="AI Agent Center"
                >
                  <Bot size={11} />
                  <span>{workingAgents}</span>
                </button>
              )}

              <button
                type="button"
                className={`topbar-item topbar-mono-cluster ${
                  activePopover === "system" ? "is-open" : ""
                }`}
                onClick={() =>
                  setActivePopover(activePopover === "system" ? null : "system")
                }
                title="Activity Monitor (CPU · RAM)"
              >
                <span>CPU {Math.round(telemetry.system.cpuPercent)}%</span>
                <span className="topbar-mono-div">·</span>
                <span>RAM {Math.round(telemetry.system.ramPercent)}%</span>
              </button>

              <button
                type="button"
                className={`topbar-item topbar-mono-cluster ${
                  activePopover === "controls" ? "is-open" : ""
                }`}
                onClick={() =>
                  setActivePopover(
                    activePopover === "controls" ? null : "controls"
                  )
                }
                onWheel={(e) => {
                  const nowMs = Date.now();
                  if (nowMs - lastVolWheelRef.current < 65) return;
                  lastVolWheelRef.current = nowMs;
                  const delta = e.deltaY < 0 ? 5 : -5;
                  const nextVol = Math.max(0, Math.min(100, Math.round(volDraftRef.current + delta)));
                  volDraftRef.current = nextVol;
                  void dockBridge.setSystemVolume(nextVol).catch(() => {});
                }}
                title="Audio & Network (Scroll to adjust volume)"
              >
                {telemetry.system.wifiConnected ? (
                  <Wifi size={11} />
                ) : (
                  <WifiOff size={11} className="tb-muted" />
                )}
                {telemetry.system.isMuted ? (
                  <VolumeX size={11} className="tb-muted" />
                ) : (
                  <Volume2 size={11} />
                )}
                <span>
                  {telemetry.system.isMuted
                    ? "MUTE"
                    : `${telemetry.system.volumePercent ?? volDraftRef.current}%`}
                </span>
              </button>

              <button
                type="button"
                className={`topbar-item topbar-mono-cluster ${
                  activePopover === "tray" ? "is-open" : ""
                }`}
                onClick={() =>
                  setActivePopover(activePopover === "tray" ? null : "tray")
                }
                onContextMenu={(e) => {
                  e.preventDefault();
                  void dockBridge.openWindowsTrayOverflow().catch(() => {});
                }}
                title="System Tray (Left-click: VELIQ Tray · Right-click: Windows Hidden Icons)"
              >
                <ChevronUp size={12} />
              </button>

              <button
                type="button"
                className={`topbar-item topbar-mono-cluster ${
                  activePopover === "monitors" ? "is-open" : ""
                }`}
                onClick={() =>
                  setActivePopover(activePopover === "monitors" ? null : "monitors")
                }
                title="Displays (Resolution · Hz · Rotate · Extend)"
              >
                <Monitor size={11} />
              </button>

              <button
                type="button"
                className={`topbar-item topbar-mono-cluster ${
                  activePopover === "audio" ? "is-open" : ""
                }`}
                onClick={() =>
                  setActivePopover(activePopover === "audio" ? null : "audio")
                }
                title="Per-App Audio Mixer"
              >
                <SlidersHorizontal size={11} />
              </button>

              <button
                type="button"
                className={`topbar-item topbar-mono-cluster ${
                  activePopover === "power" ? "is-open" : ""
                }`}
                onClick={() =>
                  setActivePopover(activePopover === "power" ? null : "power")
                }
                title="Power & Display"
              >
                {telemetry.system.isLaptop && telemetry.system.batteryPercent !== null ? (
                  <>
                    {telemetry.system.isCharging ? (
                      <BatteryCharging size={11} />
                    ) : (
                      <Battery size={11} />
                    )}
                    <span>{Math.round(telemetry.system.batteryPercent)}%</span>
                  </>
                ) : (
                  <Zap size={11} />
                )}
              </button>
            </div>
          </>
        ) : (
          <>
            {/* LEFT SLOT: VELIQ OS Launcher + Files + Workspaces + Contextual live items */}
            <div className="topbar-section topbar-left">
              <button
                type="button"
                className="topbar-item topbar-os-btn"
                onClick={() => void dockBridge.openPanel("os-launcher", null).catch(() => {})}
                title="Launcher"
                style={{
                  color: "var(--q-accent)",
                  fontWeight: 700,
                }}
              >
                <span>◆</span>
              </button>

              <button
                type="button"
                className="topbar-item"
                onClick={() => void dockBridge.openVeliqFilesWindow().catch(() => {})}
                title="Files"
              >
                <FolderOpen size={12} />
              </button>

              {settings.veliqOsMode ? (
                <>
                  <div
                    className="topbar-ws-strip"
                    role="tablist"
                    aria-label="Workspaces"
                    onWheel={(e) => {
                      const nowMs = Date.now();
                      if (nowMs - lastWheelSwitchRef.current < 240) return;
                      lastWheelSwitchRef.current = nowMs;
                      const delta = e.deltaY > 0 ? 1 : -1;
                      const nextWs = ((wsSnap.active - 1 + delta + 5) % 5) + 1;
                      void dockBridge.switchTilerWorkspace(nextWs).catch(() => {});
                    }}
                  >
                    {[1, 2, 3, 4, 5].map((n) => {
                      const count = wsSnap.counts[n - 1] ?? 0;
                      const isActive = wsSnap.active === n;
                      return (
                        <button
                          key={n}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          className={`topbar-ws-pill ${isActive ? "is-active" : ""}${
                            count > 0 ? " has-windows" : ""
                          }`}
                          onClick={() => void dockBridge.switchTilerWorkspace(n).catch(() => {})}
                          title={`Workspace ${n} (${count} windows · Win+Alt+${n})`}
                        >
                          <span>{n}</span>
                          {count > 0 && !isActive && <i className="topbar-ws-dot" />}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    className={`topbar-item topbar-bsp-pill ${
                      settings.autoTiling ? "is-on" : ""
                    }`}
                    onClick={() =>
                      void updateSettings({
                        ...settings,
                        autoTiling: !settings.autoTiling,
                      })
                    }
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      void dockBridge.retileNow().catch(() => {});
                    }}
                    title={
                      settings.autoTiling
                        ? "BSP Auto-Tiling ON (Click to disable · Right-click to retile · Win+Alt+T)"
                        : "Floating Mode (Click to enable BSP Auto-Tiling · Win+Alt+T)"
                    }
                  >
                    <span className="topbar-mono">
                      {wsSnap.monocle ? "MON" : settings.autoTiling ? "BSP" : "FLT"}
                    </span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className={`topbar-item topbar-ws-btn ${
                    activePopover === "workspaces" ? "is-open" : ""
                  }`}
                  onClick={() =>
                    setActivePopover(
                      activePopover === "workspaces" ? null : "workspaces"
                    )
                  }
                  onWheel={(e) => {
                    const nowMs = Date.now();
                    if (nowMs - lastWheelSwitchRef.current < 260) return;
                    lastWheelSwitchRef.current = nowMs;
                    void dockBridge
                      .switchVirtualDesktop(e.deltaY > 0 ? "next" : "prev")
                      .catch(() => {});
                  }}
                  title="Workspaces (Scroll to switch virtual desktops)"
                >
                  <Layers size={12} />
                  {workLayout?.name && (
                    <span className="topbar-ws-name">{workLayout.name}</span>
                  )}
                </button>
              )}

              {showAgents && (
                <button
                  type="button"
                  className={`topbar-item topbar-agent-btn ${
                    workingAgents > 0 ? "is-active-pulse" : ""
                  }`}
                  onClick={() => void toggleAgentCenter()}
                  title="AI Agent Center"
                >
                  <span
                    className={`topbar-dot ${
                      workingAgents > 0 ? "is-cyan is-pulse" : "is-emerald"
                    }`}
                  />
                  <Bot size={13} className="tb-accent-cyan" />
                  {workingAgents > 0 && (
                    <span className="topbar-count-pill is-cyan">{workingAgents}</span>
                  )}
                </button>
              )}

              {showMedia && (
                <div className={`topbar-media-chip ${isMediaPlaying ? "is-playing" : ""}`}>
                  {telemetry.media?.thumbnailDataUrl && (
                    <img
                      src={telemetry.media.thumbnailDataUrl}
                      alt=""
                      className="topbar-media-art"
                      draggable={false}
                    />
                  )}
                  {isMediaPlaying && (
                    <span className="topbar-wave" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                  )}
                  <button
                    type="button"
                    className="topbar-media-title"
                    onClick={() =>
                      setActivePopover(activePopover === "media" ? null : "media")
                    }
                    title={mediaTitle}
                  >
                    {mediaTitle}
                  </button>
                  <span className="topbar-media-controls">
                    <button
                      type="button"
                      className="topbar-icon-btn"
                      onClick={() => void mediaControl("prev")}
                      title="Previous"
                    >
                      <SkipBack size={10} />
                    </button>
                    <button
                      type="button"
                      className="topbar-icon-btn"
                      onClick={() => void mediaControl("play_pause")}
                      title={isMediaPlaying ? "Pause" : "Play"}
                    >
                      {isMediaPlaying ? <Pause size={10} /> : <Play size={10} />}
                    </button>
                    <button
                      type="button"
                      className="topbar-icon-btn"
                      onClick={() => void mediaControl("next")}
                      title="Next"
                    >
                      <SkipForward size={10} />
                    </button>
                  </span>
                </div>
              )}

              {showWeather && !vibeActive && (
                <button
                  type="button"
                  className={`topbar-item ${
                    activePopover === "weather" ? "is-open" : ""
                  }`}
                  onClick={() =>
                    setActivePopover(activePopover === "weather" ? null : "weather")
                  }
                  title={`${telemetry.weather.city}: ${telemetry.weather.condition}`}
                >
                  <WeatherMiniIcon code={telemetry.weather.weatherCode} />
                  <span className="topbar-mono">
                    {Math.round(telemetry.weather.temperatureC)}°
                  </span>
                </button>
              )}
            </div>

            <span className="topbar-sep" aria-hidden="true" />

            {/* CENTER SLOT: Active Vibe Focus or Clock (SwayOSD floats independently) */}
            <div className="topbar-section topbar-center">
              {vibeActive ? (
                <div className="topbar-vibe-inline">
                  <button
                    type="button"
                    className="topbar-item is-vibe-btn"
                    onClick={() =>
                      setActivePopover(activePopover === "vibe" ? null : "vibe")
                    }
                    title={vibeIntention || "Deep Vibe Flow"}
                  >
                    <Sparkles size={12} className="tb-accent-amber" />
                    <span className="topbar-mono topbar-vibe-time">
                      {formatMmSs(vibeSeconds)}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="topbar-icon-btn"
                    onClick={() => pauseResumeVibe()}
                    title={vibePaused ? "Resume" : "Pause"}
                  >
                    {vibePaused ? <Play size={10} /> : <Pause size={10} />}
                  </button>
                  <button
                    type="button"
                    className="topbar-icon-btn"
                    onClick={() => extendVibeMinutes(5)}
                    title="+5 min"
                  >
                    <Plus size={10} />
                  </button>
                  <button
                    type="button"
                    className="topbar-icon-btn is-danger"
                    onClick={() => void toggleDeepVibe()}
                    title="Stop Deep Vibe"
                  >
                    <Square size={9} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className={`topbar-clock ${
                    activePopover === "calendar" ? "is-open" : ""
                  }`}
                  onClick={() =>
                    setActivePopover(
                      activePopover === "calendar" ? null : "calendar"
                    )
                  }
                  title="Calendar & Tray"
                >
                  <span className="topbar-clock-time">{time}</span>
                  <span className="topbar-clock-dot" aria-hidden="true" />
                  <span className="topbar-clock-date">{date}</span>
                </button>
              )}
            </div>

            <span className="topbar-sep" aria-hidden="true" />

            {/* RIGHT SLOT: Quick Notes, Focus, Control Center, Settings */}
            <div className="topbar-section topbar-right">
              <button
                type="button"
                className={`topbar-item ${
                  activePopover === "os_themes" ? "is-open" : ""
                }`}
                onClick={() =>
                  setActivePopover(
                    activePopover === "os_themes" ? null : "os_themes"
                  )
                }
                title="Themes"
                style={{ color: "var(--q-accent)" }}
              >
                <Palette size={12} />
                <span className="topbar-mono" style={{ fontSize: 10 }}>
                  {settings.activeCommunityTheme
                    ? settings.activeCommunityTheme.split("-")[0].toUpperCase()
                    : "THEME"}
                </span>
              </button>

              <button
                type="button"
                className={`topbar-item ${
                  activePopover === "clipboard" ? "is-open" : ""
                }`}
                onClick={() =>
                  setActivePopover(
                    activePopover === "clipboard" ? null : "clipboard"
                  )
                }
                title="Clipboard History (RAM-Only)"
              >
                <ClipboardList size={12} />
              </button>

              <button
                type="button"
                className={`topbar-item ${
                  activePopover === "downloads" ? "is-open" : ""
                }`}
                onClick={() =>
                  setActivePopover(
                    activePopover === "downloads" ? null : "downloads"
                  )
                }
                title="Quick Folders (Downloads · Desktop · Documents)"
              >
                <FolderOpen size={12} />
              </button>

              {showNotes && (
                <button
                  type="button"
                  className={`topbar-item ${
                    activePopover === "notes" ? "is-open" : ""
                  }`}
                  onClick={() =>
                    setActivePopover(activePopover === "notes" ? null : "notes")
                  }
                  title="Quick Notes & To-Dos"
                >
                  <ListTodo size={13} className="tb-accent-green" />
                  {openNotesCount > 0 && (
                    <span className="topbar-count-pill">{openNotesCount}</span>
                  )}
                </button>
              )}

              {showVibe && !vibeActive && (
                <button
                  type="button"
                  className={`topbar-item ${
                    activePopover === "vibe" || pomodoroRunning ? "is-open" : ""
                  }`}
                  onClick={() =>
                    setActivePopover(activePopover === "vibe" ? null : "vibe")
                  }
                  title="Deep Vibe / Focus"
                >
                  <Sparkles size={13} className="tb-accent-amber" />
                  {pomodoroRunning && (
                    <span className="topbar-mono">
                      {formatMmSs(pomodoroSeconds)}
                    </span>
                  )}
                </button>
              )}

              {enabled.includes("system") && (
                <button
                  type="button"
                  className={`topbar-item topbar-sys-pill ${
                    activePopover === "system" ? "is-open" : ""
                  }`}
                  onClick={() =>
                    setActivePopover(
                      activePopover === "system" ? null : "system"
                    )
                  }
                  title="System Monitor (CPU · RAM · GPU)"
                >
                  <span className={`topbar-metric ${loadTone(telemetry.system.cpuPercent)}`}>
                    <i className="topbar-metric-dot" aria-hidden="true" />
                    <em>C</em>
                    <b>{Math.round(telemetry.system.cpuPercent)}%</b>
                  </span>
                  <span className={`topbar-metric ${loadTone(telemetry.system.ramPercent)}`}>
                    <i className="topbar-metric-dot" aria-hidden="true" />
                    <em>R</em>
                    <b>{Math.round(telemetry.system.ramPercent)}%</b>
                  </span>
                  {telemetry.system.gpuPercent != null && (
                    <span className={`topbar-metric ${loadTone(telemetry.system.gpuPercent)}`}>
                      <i className="topbar-metric-dot" aria-hidden="true" />
                      <em>G</em>
                      <b>{Math.round(telemetry.system.gpuPercent)}%</b>
                    </span>
                  )}
                </button>
              )}

              {powerStatus?.caffeineActive && (
                <button
                  type="button"
                  className={`topbar-item ${
                    activePopover === "power" ? "is-open" : ""
                  }`}
                  onClick={() =>
                    setActivePopover(activePopover === "power" ? null : "power")
                  }
                  title="Caffeine Active — Keep Awake"
                >
                  <Coffee size={12} className="tb-accent-amber" />
                </button>
              )}

              <button
                type="button"
                className={`topbar-item ${
                  activePopover === "tray" ? "is-open" : ""
                }`}
                onClick={() =>
                  setActivePopover(activePopover === "tray" ? null : "tray")
                }
                onContextMenu={(e) => {
                  e.preventDefault();
                  void dockBridge.openWindowsTrayOverflow().catch(() => {});
                }}
                title="System Tray (Left-click: Active Tray Apps · Right-click: Windows Hidden Icons)"
              >
                <ChevronUp size={13} />
              </button>

              <button
                type="button"
                className={`topbar-item ${
                  activePopover === "monitors" ? "is-open" : ""
                }`}
                onClick={() =>
                  setActivePopover(activePopover === "monitors" ? null : "monitors")
                }
                title="Displays & Monitors (Res · Hz · Rotate · Extend)"
              >
                <Monitor size={12} />
              </button>

              <button
                type="button"
                className={`topbar-item ${
                  activePopover === "audio" ? "is-open" : ""
                }`}
                onClick={() =>
                  setActivePopover(activePopover === "audio" ? null : "audio")
                }
                title="Audio Mixer (Per-App Volume · Mic)"
              >
                <SlidersHorizontal size={12} />
              </button>

              <button
                type="button"
                className={`topbar-item ${
                  activePopover === "power" ? "is-open" : ""
                }`}
                onClick={() =>
                  setActivePopover(activePopover === "power" ? null : "power")
                }
                title={
                  telemetry.system.isLaptop && telemetry.system.batteryPercent !== null
                    ? "Power & Battery Health"
                    : "Power Profiles · Caffeine · Night Light"
                }
              >
                {telemetry.system.isLaptop &&
                telemetry.system.batteryPercent !== null ? (
                  <span className="topbar-sys-stat">
                    {telemetry.system.isCharging ? (
                      <BatteryCharging size={12} className="tb-accent-green" />
                    ) : (
                      <Battery size={12} />
                    )}
                    <span className="topbar-mono">
                      {Math.round(telemetry.system.batteryPercent)}%
                    </span>
                  </span>
                ) : powerStatus?.nightLightEnabled ? (
                  <Moon size={12} className="tb-accent-amber" />
                ) : (
                  <Zap size={12} />
                )}
              </button>

              <button
                type="button"
                className={`topbar-control-trigger ${
                  activePopover === "controls" ? "is-open" : ""
                }`}
                onClick={() =>
                  setActivePopover(
                    activePopover === "controls" ? null : "controls"
                  )
                }
                title="Control Center (Wi-Fi, Volume, System)"
              >
                {telemetry.system.wifiConnected ? (
                  <Wifi size={12} className="tb-accent-cyan" />
                ) : (
                  <WifiOff size={12} className="tb-muted" />
                )}
                {telemetry.system.isMuted ? (
                  <VolumeX size={12} className="tb-muted" />
                ) : (
                  <Volume2 size={12} />
                )}
                <SlidersHorizontal size={12} />
              </button>

              <button
                type="button"
                className="topbar-icon-btn"
                onClick={() => void dockBridge.openPanel("command-palette")}
                title="Spotlight Command Palette (Alt+Space)"
                aria-label="Search"
              >
                <Search size={12} />
              </button>

              <button
                type="button"
                className={`topbar-icon-btn ${settingsOpen ? "is-open" : ""}`}
                onClick={() => setSettingsOpen(!settingsOpen)}
                title="Settings"
                aria-label="Settings"
              >
                <Settings size={13} />
              </button>
            </div>
          </>
        )}
      </header>
    </div>
  );
};
