import React, { useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { Check, Eye, FolderDown, Pause, Play, Plus, Sparkles, Square, Swords, X } from "lucide-react";
import { playEventAlertChime } from "../../audio/alertChime";
import { dockBridge } from "../../bridge/dockBridge";
import { useDockState } from "../../hooks/useDockState";
import { computeUpcomingMmoEvents, formatMmoCountdown } from "../../kits/mmoSchedule";
import { DockAppGroup, type AppLiveMeta } from "../DockAppGroup/DockAppGroup";
import { DockDivider } from "../DockDivider/DockDivider";
import { DockStartButton } from "../DockStartButton/DockStartButton";
import {
  DockClockButton,
  DockSettingsButton,
} from "../DockUtilityArea/DockUtilityArea";
import { DockWidgetStrip } from "../DockWidgets/DockWidgetStrip";
import { filterWidgetsForKit } from "../../kits/workspaceKits";
import { useI18n } from "../../i18n/useI18n";
import { groupModulesIntoIslands } from "../../utils/dockIslands";
import type { AgentSession, DockModuleId, DockZoneLayout } from "../../types/dock";

const VIEWPORT_HORIZ_PADDING = 56;

export const DockShell: React.FC = () => {
  const state = useDockState("dock");
  return <DockShellView state={state} nativeChrome />;
};

export type DockShellState = Pick<ReturnType<typeof useDockState>,
  | "snapshot" | "settings" | "settingsOpen" | "activePopover" | "telemetry"
  | "notes" | "pomodoroSeconds" | "pomodoroRunning" | "vibeActive" | "vibeSeconds"
  | "agentSnapshot" | "companionStatus" | "statusMessage" | "activateAppGroup" | "openContextMenu" | "openDockMenu" | "panelState" | "openTaskbarSettings" | "quit"
  | "reorderPinned" | "setSettingsOpen" | "setActivePopover" | "toggleAgentCenter"
  | "mediaControl" | "openWindowsStart" | "decideApproval" | "focusAgentWorkspace" | "toggleDeepVibe"
  | "openFolder" | "createAppFolder" | "addAppToFolder"
  | "syncContentWidth" | "initialized"
> & Partial<Pick<ReturnType<typeof useDockState>,
  | "togglePin"
  | "vibePaused" | "vibeTotalSeconds" | "vibeIntention" | "ambientPreset" | "ambientMix"
  | "pauseResumeVibe" | "extendVibeMinutes"
>>;

function matchAppAgent(
  sessions: AgentSession[],
  appKey: string,
  appName: string,
  exePath: string,
  titles: string[]
): AgentSession | null {
  if (sessions.length === 0) return null;
  const hay = `${appKey} ${appName} ${exePath}`.toLowerCase();
  const titleHay = titles.join(" ").toLowerCase();
  const priority = (s: AgentSession["status"]) =>
    s === "needs_approval"
      ? 0
      : s === "working"
      ? 1
      : s === "error"
      ? 2
      : s === "done"
      ? 3
      : s === "idle"
      ? 4
      : 5;

  const isTerminalOrIde =
    hay.includes("windowsterminal") ||
    hay.includes("pwsh") ||
    hay.includes("powershell") ||
    hay.includes("cmd") ||
    hay.includes("code");

  const matches = sessions.filter((s) => {
    if (s.status === "disconnected") return false;
    const prov = s.provider.toLowerCase();
    const provShort = prov.replace(/-cli|-code/g, "").replace(/_/g, " ").trim();
    const proj = (s.projectName ?? "").toLowerCase();
    if (proj && titleHay.includes(proj)) return true;
    if (prov.includes("cursor") && hay.includes("cursor")) return true;
    if (prov.includes("antigravity") && hay.includes("antigravity")) return true;
    if (prov.includes("codex") && (hay.includes("codex") || hay.includes("chatgpt"))) return true;
    if (prov.includes("claude") && hay.includes("claude")) return true;
    if (isTerminalOrIde && provShort && titleHay.includes(provShort)) return true;
    return false;
  });
  if (matches.length === 0) return null;
  return [...matches].sort((a, b) => priority(a.status) - priority(b.status))[0];
}

function formatClockMmSs(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function DockShellView({ state, nativeChrome = false }: {
  state: DockShellState;
  nativeChrome?: boolean;
}) {
  const {
    snapshot,
    settings,
    settingsOpen,
    activePopover,
    telemetry,
    notes,
    pomodoroSeconds,
    pomodoroRunning,
    vibeActive,
    vibePaused = false,
    vibeTotalSeconds = 50 * 60,
    vibeSeconds,
    vibeIntention = "",
    ambientPreset = "off",
    ambientMix = {},
    agentSnapshot,
    companionStatus,
    statusMessage,
    activateAppGroup,
    openContextMenu,
    openDockMenu,
    reorderPinned,
    togglePin,
    setSettingsOpen,
    setActivePopover,
    toggleAgentCenter,
    mediaControl,
    openWindowsStart,
    decideApproval,
    focusAgentWorkspace,
    toggleDeepVibe,
    pauseResumeVibe,
    extendVibeMinutes,
    openFolder,
    createAppFolder,
    addAppToFolder,
    syncContentWidth,
    initialized,
  } = state;

  const { t } = useI18n();
  const barRef = useRef<HTMLElement | null>(null);
  const lastReportedRef = useRef<string>("");
  const lastSizeRef = useRef<{ w: number; h: number } | null>(null);
  const [fitScale, setFitScale] = useState(1);
  const [chromePhase, setChromePhase] = useState<"in" | "out">("in");
  const [mmoTickMs, setMmoTickMs] = useState(() => Date.now());
  const [dismissedMmoKey, setDismissedMmoKey] = useState<string | null>(null);
  const chimedMmoKeyRef = useRef<string | null>(null);

  const mmoRibbonEnabled = useMemo(() => {
    const allowed = filterWidgetsForKit(settings.enabledWidgets, settings.activeKit);
    return (
      allowed.includes("mmo_events") &&
      (settings.mmoEventSchedule ?? []).length > 0
    );
  }, [settings.enabledWidgets, settings.activeKit, settings.mmoEventSchedule]);

  useEffect(() => {
    if (!mmoRibbonEnabled) return;
    setMmoTickMs(Date.now());
    const id = window.setInterval(() => setMmoTickMs(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, [mmoRibbonEnabled]);

  const urgentMmoEvent = useMemo(() => {
    if (!mmoRibbonEnabled) return null;
    const next = computeUpcomingMmoEvents(
      settings.mmoEventSchedule ?? [],
      new Date(mmoTickMs)
    )[0];
    if (!next || !next.isSoon) return null;
    const occKey = `${next.event.id}@${next.nextTime}`;
    if (dismissedMmoKey === occKey) return null;
    return { ...next, occKey };
  }, [mmoRibbonEnabled, settings.mmoEventSchedule, mmoTickMs, dismissedMmoKey]);

  useEffect(() => {
    if (!urgentMmoEvent || !nativeChrome) return;
    if (chimedMmoKeyRef.current !== urgentMmoEvent.occKey) {
      chimedMmoKeyRef.current = urgentMmoEvent.occKey;
      playEventAlertChime();
    }
  }, [urgentMmoEvent, nativeChrome]);

  useEffect(() => {
    if (!nativeChrome) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    const currentWin = getCurrentWebviewWindow();
    currentWin
      .listen<{ phase?: string; target?: string }>("dock-chrome", (event) => {
        if (event.payload.target && event.payload.target !== currentWin.label) {
          return;
        }
        setChromePhase(event.payload.phase === "out" ? "out" : "in");
      })
      .then((fn) => {
        if (cancelled) {
          fn();
        } else {
          unlisten = fn;
        }
      });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [nativeChrome]);

  useEffect(() => {
    lastSizeRef.current = null;
    lastReportedRef.current = "";
  }, [settings.position, settings.layoutStyle, settings.theme]);

  useEffect(() => {
    const el = barRef.current;
    if (!el || !initialized) return;

    const report = (
      neededW: number,
      targetH: number,
      keyPrefix: string,
      asymmetric = false,
      maxAllowedW?: number
    ) => {
      const prev = lastSizeRef.current;
      let finalW = neededW;
      if (asymmetric) {
        if (prev) {
          // Symmetric tight deadband: grow immediately with 16px slack, shrink once >=24px narrower
          // (eliminates both right-edge clipping and 95px invisible hitbox dead zones).
          if (neededW > prev.w - 6) {
            finalW = Math.ceil((neededW + 16) / 16) * 16;
          } else if (prev.w - neededW >= 24) {
            finalW = Math.ceil((neededW + 12) / 16) * 16;
          } else {
            finalW = prev.w;
          }
        } else {
          finalW = Math.ceil((neededW + 16) / 16) * 16;
        }
      }
      if (maxAllowedW && finalW > maxAllowedW) {
        finalW = maxAllowedW;
      }

      if (
        prev &&
        finalW === prev.w &&
        Math.abs(prev.h - targetH) < 2
      ) {
        return;
      }
      const key = `${keyPrefix}:${finalW}:${targetH}`;
      if (lastReportedRef.current === key) return;
      lastReportedRef.current = key;
      lastSizeRef.current = { w: finalW, h: targetH };
      syncContentWidth(finalW, targetH);
    };

    const measureNaturalBarWidth = (bar: HTMLElement): number => {
      const style = window.getComputedStyle(bar);
      const padL = parseFloat(style.paddingLeft) || 0;
      const padR = parseFloat(style.paddingRight) || 0;
      const gap = parseFloat(style.columnGap || style.gap) || 0;
      const children = Array.from(bar.children) as HTMLElement[];
      let sum = padL + padR;
      if (children.length > 0) {
        let visibleCount = 0;
        for (const child of children) {
          const rectW = Math.ceil(child.getBoundingClientRect().width);
          const w = Math.max(child.offsetWidth, rectW);
          if (w > 0) {
            sum += w;
            visibleCount += 1;
          }
        }
        if (visibleCount > 1) {
          sum += gap * (visibleCount - 1);
        }
      }
      // Also check leaf slots inside .dock-items so nested flex containers never under-report width
      const dockItems = bar.querySelector(".dock-items") as HTMLElement | null;
      const startBtn = bar.querySelector(".dock-start-btn") as HTMLElement | null;
      const dlBtn = bar.querySelector(".dock-downloads-btn") as HTMLElement | null;
      let leafSum = padL + padR + 16;
      if (startBtn) {
        leafSum += Math.max(startBtn.offsetWidth, 40) + 18;
      }
      if (dlBtn) {
        leafSum += Math.max(dlBtn.offsetWidth, 40) + 18;
      }
      if (dockItems) {
        const itemChildren = Array.from(dockItems.children) as HTMLElement[];
        for (const item of itemChildren) {
          leafSum += Math.ceil(item.getBoundingClientRect().width || item.offsetWidth) + 5;
        }
      }
      const barRectW = Math.ceil(bar.getBoundingClientRect().width);
      return Math.ceil(
        Math.max(bar.offsetWidth || 0, barRectW, sum, leafSum)
      );
    };

    const measureAndSync = () => {
      const isVertical =
        settings.position === "left" || settings.position === "right";
      const naturalHeight = Math.ceil(
        Math.max(el.offsetHeight || 54, el.getBoundingClientRect().height || 54) + 10
      );
      const naturalWidth = measureNaturalBarWidth(el);

      if (isVertical) {
        const vertBarW = Math.ceil(el.offsetWidth || 50);
        const screenH = window.screen?.availHeight || window.screen?.height || 1080;
        const availH = Math.max(300, screenH - 40);
        const vScale =
          naturalHeight > availH
            ? Math.max(0.55, Number((availH / naturalHeight).toFixed(4)))
            : 1;
        setFitScale((prev) => (Math.abs(prev - vScale) > 0.005 ? vScale : prev));
        const targetW = Math.ceil(vertBarW) + 16;
        const targetH =
          settings.layoutStyle === "full-width"
            ? availH
            : Math.ceil(naturalHeight * vScale) + 32;
        report(targetW, targetH, `vert:${settings.position}:${settings.layoutStyle}`);
        return;
      }

      if (settings.layoutStyle === "full-width") {
        setFitScale(1);
        report(Math.ceil(window.innerWidth), naturalHeight, "full");
        return;
      }

      if (naturalWidth <= 0) return;

      if (!nativeChrome) {
        setFitScale(Math.min(1, Math.max(1, window.innerWidth - 16) / naturalWidth));
        return;
      }

      // Compute scale against the MONITOR's logical width (NEVER against the current small OS window!),
      // eliminating the fitScale <-> window.innerWidth oscillation & right-edge clipping.
      const monitorLogicalW = Math.max(
        360,
        (window.screen?.availWidth || window.screen?.width || 1920) - 16
      );
      const maxUnscaledBar = Math.max(240, monitorLogicalW - VIEWPORT_HORIZ_PADDING);
      const horizScale = naturalWidth > maxUnscaledBar ? maxUnscaledBar / naturalWidth : 1;
      const screenH = window.screen?.height || 1080;
      const maxBarH = Math.max(54, screenH * 0.22);
      const vertScale = naturalHeight > maxBarH ? maxBarH / naturalHeight : 1;
      const nextScale = Math.max(0.55, Number(Math.min(1, horizScale, vertScale).toFixed(4)));

      setFitScale((prev) => (Math.abs(prev - nextScale) > 0.005 ? nextScale : prev));

      const neededWindowW = Math.min(
        monitorLogicalW,
        Math.ceil(naturalWidth * nextScale + VIEWPORT_HORIZ_PADDING)
      );
      const scaledBarHeight = Math.ceil(naturalHeight * nextScale);
      report(
        neededWindowW,
        scaledBarHeight,
        `pill:${window.devicePixelRatio}`,
        true,
        monitorLogicalW
      );
    };

    let debounce = 0;
    const schedule = () => {
      window.clearTimeout(debounce);
      debounce = window.setTimeout(measureAndSync, 48);
    };
    const raf = window.requestAnimationFrame(schedule);
    const lateTimer = window.setTimeout(measureAndSync, 180);
    const resizeObs = new ResizeObserver(schedule);
    resizeObs.observe(el);
    const itemsEl = el.querySelector(".dock-items");
    if (itemsEl) resizeObs.observe(itemsEl);
    const listenWinResize = settings.layoutStyle === "full-width";
    if (listenWinResize) {
      window.addEventListener("resize", schedule);
    }

    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(debounce);
      window.clearTimeout(lateTimer);
      resizeObs.disconnect();
      if (listenWinResize) {
        window.removeEventListener("resize", schedule);
      }
    };
  }, [
    nativeChrome,
    initialized,
    snapshot.apps.length,
    settings.iconSize,
    settings.showStartButton,
    settings.showTopBar,
    settings.appGrouping,
    settings.position,
    settings.layoutStyle,
    settings.theme,
    settings.activeKit,
    settings.enabledWidgets.length,
    settings.appFolders?.length,
    settings.companionOffload,
    vibeActive,
    telemetry.media?.active,
    Boolean(urgentMmoEvent),
    agentSnapshot.pendingApprovals?.[0]?.id,
    syncContentWidth,
  ]);

  const useGlass =
    settings.transparentMode &&
    snapshot.compositionEnabled &&
    settings.theme !== "solid-dark";

  const themeClass = `theme-${settings.theme}`;
  const glassModeClass = useGlass ? "is-glass" : "is-opaque";

  const positionClass =
    settings.position === "top"
      ? "dock-position-top"
      : settings.position === "left"
      ? "dock-position-left"
      : settings.position === "right"
      ? "dock-position-right"
      : "dock-position-bottom";
  const layoutClass =
    settings.layoutStyle === "full-width"
      ? "dock-layout-full"
      : "dock-layout-pill";

  const openNotes = notes.filter((n) => !n.done);
  const openNotesCount = openNotes.length;
  const latestNoteText = openNotes[0]?.text ?? notes[0]?.text ?? null;

  const activeApproval = agentSnapshot.pendingApprovals?.[0] ?? null;
  const companionOffloaded = Boolean(
    settings.companionOffload &&
      (companionStatus?.activeDeviceCount ?? 0) > 0 &&
      !activeApproval &&
      !vibeActive
  );
  const isVibeMorph = vibeActive && !activeApproval;

  const liveMetaByApp = useMemo<Record<string, AppLiveMeta>>(() => {
    const map: Record<string, AppLiveMeta> = {};
    const portsByPid = new Map<number, number>();
    for (const entry of telemetry.ports.ports) {
      if (!portsByPid.has(entry.pid)) {
        portsByPid.set(entry.pid, entry.port);
      }
    }
    for (const app of snapshot.apps) {
      let port: number | null = null;
      for (const win of app.windows) {
        const hit = portsByPid.get(win.pid);
        if (hit) {
          port = hit;
          break;
        }
      }
      const agent = matchAppAgent(
        agentSnapshot.sessions,
        app.appKey,
        app.appName,
        app.exePath,
        app.windows.map((w) => w.title)
      );
      if (port || agent) {
        map[app.appKey] = { port, agent };
      }
    }
    return map;
  }, [snapshot.apps, telemetry.ports.ports, agentSnapshot.sessions]);

  const edgePad = 0;

  return (
    <div
      className={`dock-viewport ${positionClass} ${layoutClass} chrome-${chromePhase}${
        nativeChrome ? " is-native-dock" : ""
      }`}
      data-dock-theme={settings.theme}
      style={{ "--dock-edge-pad": `${edgePad}px` } as React.CSSProperties}
      onContextMenu={(event) => {
        event.preventDefault();
        void openDockMenu();
      }}
    >
      {statusMessage && (
        <div className="dock-toast" role="status">
          {statusMessage}
        </div>
      )}

      {(() => {
        const topBarActive =
          settings.showTopBar !== false && settings.position !== "top";
        const defaultZones: DockZoneLayout = topBarActive
          ? {
              left: ["start", "apps"],
              center: [],
              right: [],
            }
          : {
              left: ["start", "apps"],
              center: [],
              right: ["agents", "widgets", "clock", "settings"],
            };
        const zones: DockZoneLayout = topBarActive
          ? {
              left: settings.showStartButton ? ["start", "apps"] : ["apps"],
              center: [],
              right: [],
            }
          : (settings.dockLayout ?? defaultZones);
        const noticeCount =
          agentSnapshot.analytics.needsApprovalCount +
          agentSnapshot.analytics.errorCount;
        const hasCenterZone = zones.center.length > 0;
        const kitFilteredWidgets = filterWidgetsForKit(
          settings.enabledWidgets,
          settings.activeKit
        );
        const nonAgentWidgets = kitFilteredWidgets.filter(
          (id) => id !== "agents"
        );
        const agentsEnabled = kitFilteredWidgets.includes("agents");

        const renderMorphOrAgents = (): React.ReactNode => {
          if (activeApproval) {
            return (
              <div className="dock-approval-ribbon" role="alert">
                <span className="dock-approval-pill">
                  <span className="dock-approval-dot" />
                  <strong>{activeApproval.provider}</strong>
                  <span className="dock-approval-tool">
                    {activeApproval.toolName}
                  </span>
                </span>
                <span
                  className="dock-approval-summary"
                  title={activeApproval.summary}
                >
                  {activeApproval.summary}
                </span>
                <div className="dock-approval-actions">
                  <button
                    type="button"
                    className="dock-morph-btn is-allow"
                    onClick={() => {
                      void decideApproval(activeApproval.id, true);
                    }}
                    title="Approve"
                  >
                    <Check size={12} />
                    <span>Allow</span>
                  </button>
                  <button
                    type="button"
                    className="dock-morph-btn is-deny"
                    onClick={() => {
                      void decideApproval(activeApproval.id, false);
                    }}
                    title="Deny"
                  >
                    <X size={12} />
                    <span>Deny</span>
                  </button>
                  <button
                    type="button"
                    className="dock-morph-btn"
                    onClick={() => {
                      void focusAgentWorkspace(
                        activeApproval.workspacePath ?? null,
                        activeApproval.provider
                      );
                    }}
                    title="Switch to IDE"
                  >
                    <Eye size={12} />
                  </button>
                </div>
              </div>
            );
          }
          if (isVibeMorph) {
            const audioPlaying =
              !vibePaused &&
              (ambientPreset !== "off" ||
                Object.values(ambientMix).some((v) => typeof v === "number" && v > 0.01));
            const total = Math.max(1, vibeTotalSeconds);
            const pct = Math.max(0, Math.min(100, ((total - vibeSeconds) / total) * 100));
            const workingAgents = agentSnapshot.analytics.workingCount;
            return (
              <div className={`dock-vibe-capsule ${vibePaused ? "is-paused" : ""}`}>
                <span
                  className="dock-vibe-progress"
                  style={{ width: `${pct}%` }}
                  aria-hidden="true"
                />
                <button
                  type="button"
                  className="dock-vibe-status"
                  onClick={() => setActivePopover("vibe")}
                  title="Deep Vibe details & mixer"
                >
                  {audioPlaying ? (
                    <span className="dock-vibe-wave" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                      <i />
                    </span>
                  ) : (
                    <Sparkles size={13} className="widget-accent-amber" />
                  )}
                  <span className="dock-vibe-label">
                    {vibePaused ? "PAUSED" : "FLOW"}
                  </span>
                  {vibeIntention.trim() && (
                    <span className="dock-vibe-goal" title={vibeIntention}>
                      {vibeIntention.trim()}
                    </span>
                  )}
                  <span className="dock-vibe-timer">
                    {formatClockMmSs(vibeSeconds)}
                  </span>
                  {workingAgents > 0 && (
                    <span className="dock-vibe-ai" title={`${workingAgents} AI agent(s) working`}>
                      {workingAgents} AI
                    </span>
                  )}
                </button>
                {pauseResumeVibe && (
                  <button
                    type="button"
                    className="dock-morph-btn"
                    onClick={() => pauseResumeVibe()}
                    title={vibePaused ? "Resume sprint" : "Pause sprint"}
                  >
                    {vibePaused ? <Play size={10} /> : <Pause size={10} />}
                  </button>
                )}
                {extendVibeMinutes && (
                  <button
                    type="button"
                    className="dock-morph-btn"
                    onClick={() => extendVibeMinutes(5)}
                    title="Add 5 minutes"
                  >
                    <Plus size={10} />
                    <span>5m</span>
                  </button>
                )}
                <button
                  type="button"
                  className="dock-morph-btn is-deny"
                  onClick={() => {
                    void toggleDeepVibe();
                  }}
                  title="End Deep Vibe"
                >
                  <Square size={10} />
                  <span>Stop</span>
                </button>
              </div>
            );
          }
          if (companionOffloaded || !agentsEnabled) return null;
          return (
            <DockWidgetStrip
              enabledWidgets={settings.enabledWidgets}
              renderMode="agents-only"
              agentAnalytics={agentSnapshot.analytics}
              agentSessions={agentSnapshot.sessions}
              system={telemetry.system}
              weather={telemetry.weather}
              github={telemetry.github}
              ports={telemetry.ports}
              git={telemetry.git}
              docker={telemetry.docker}
              logs={telemetry.logs}
              activePopover={activePopover}
              pomodoroSeconds={pomodoroSeconds}
              pomodoroRunning={pomodoroRunning}
              vibeActive={vibeActive}
              vibeSeconds={vibeSeconds}
              openNotesCount={openNotesCount}
              latestNoteText={latestNoteText}
              onOpenAgentCenter={() => toggleAgentCenter()}
              onTogglePopover={setActivePopover}
              media={telemetry.media}
              onMediaControl={mediaControl}
            />
          );
        };

        const renderModule = (modId: DockModuleId): React.ReactNode => {
          switch (modId) {
            case "start":
              if (!settings.showStartButton) return null;
              return (
                <DockStartButton
                  iconSize={settings.iconSize}
                  onClick={() => {
                    void dockBridge.openPanel("os-launcher", null).catch(() => {
                      void openWindowsStart();
                    });
                  }}
                />
              );
            case "apps":
              return (
                <DockAppGroup
                  apps={snapshot.apps}
                  folders={settings.appFolders ?? []}
                  appGrouping={topBarActive ? "split" : (settings.appGrouping ?? "combined")}
                  iconSize={settings.iconSize}
                  isVertical={
                    settings.position === "left" || settings.position === "right"
                  }
                  vibeActive={vibeActive}
                  liveMetaByApp={liveMetaByApp}
                  onActivate={activateAppGroup}
                  onContextMenu={(g) => openContextMenu(g)}
                  onReorderPinned={reorderPinned}
                  onUnpin={(g) => {
                    if (g.isPinned) void togglePin?.(g);
                  }}
                  onOpenFolder={(folderId) => {
                    void openFolder(folderId);
                  }}
                  onDropAppOnFolder={(folderId, sourceKey) => {
                    void addAppToFolder(folderId, sourceKey);
                  }}
                  onCreateFolderWith={(sourceKey, targetKey) => {
                    void createAppFolder(t("dockMenu.defaultFolder"), [sourceKey, targetKey]);
                  }}
                />
              );
            case "agents":
              return renderMorphOrAgents();
            case "widgets":
              if (
                isVibeMorph ||
                companionOffloaded ||
                nonAgentWidgets.length === 0
              ) {
                return null;
              }
              return (
                <>
                  {urgentMmoEvent && (
                    <div className="dock-mmo-ribbon" role="status">
                      <button
                        type="button"
                        className="dock-mmo-ribbon-main"
                        onClick={() => setActivePopover("mmo_events")}
                        title={`${urgentMmoEvent.event.name} @ ${urgentMmoEvent.nextTime}`}
                      >
                        <Swords size={12} className="widget-accent-amber" />
                        <strong>{urgentMmoEvent.event.name}</strong>
                        <span className="dock-mmo-ribbon-time">
                          {formatMmoCountdown(urgentMmoEvent.remainingSec, true)}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="dock-mmo-ribbon-dismiss"
                        onClick={() => setDismissedMmoKey(urgentMmoEvent.occKey)}
                        aria-label="Dismiss alert"
                      >
                        <X size={10} />
                      </button>
                    </div>
                  )}
                  <DockWidgetStrip
                  enabledWidgets={kitFilteredWidgets}
                  renderMode="widgets-only"
                  agentAnalytics={agentSnapshot.analytics}
                  agentSessions={agentSnapshot.sessions}
                  system={telemetry.system}
                  weather={telemetry.weather}
                  github={telemetry.github}
                  ports={telemetry.ports}
                  git={telemetry.git}
                  docker={telemetry.docker}
                  logs={telemetry.logs}
                  activePopover={activePopover}
                  pomodoroSeconds={pomodoroSeconds}
                  pomodoroRunning={pomodoroRunning}
                  vibeActive={vibeActive}
                  vibeSeconds={vibeSeconds}
                  clientPitchMode={Boolean(settings.clientPitchMode)}
                  mmoEventSchedule={settings.mmoEventSchedule}
                  openNotesCount={openNotesCount}
                  latestNoteText={latestNoteText}
                  onOpenAgentCenter={() => toggleAgentCenter()}
                  onTogglePopover={setActivePopover}
                  media={telemetry.media}
                  onMediaControl={mediaControl}
                />
                </>
              );
            case "layouts":
              return null;
            case "clock":
              return (
                <DockClockButton
                  calendarOpen={activePopover === "calendar"}
                  noticeCount={noticeCount}
                  companionOffloaded={companionOffloaded}
                  onToggleCalendar={() =>
                    setActivePopover(
                      activePopover === "calendar" ? null : "calendar"
                    )
                  }
                />
              );
            case "settings":
              return (
                <DockSettingsButton
                  iconSize={settings.iconSize}
                  settingsOpen={settingsOpen}
                  onToggleSettings={() => setSettingsOpen(!settingsOpen)}
                />
              );
            default:
              return null;
          }
        };

        const renderedMap = new Map<DockModuleId, React.ReactNode>();
        for (const id of [...zones.left, ...zones.center, ...zones.right]) {
          if (renderedMap.has(id)) continue;
          const el = renderModule(id);
          if (el) renderedMap.set(id, el);
        }

        const renderZoneItems = (mods: DockModuleId[]) => {
          const rendered: Array<{ id: DockModuleId; el: React.ReactNode }> = [];
          for (const id of mods) {
            const el = renderedMap.get(id);
            if (el) rendered.push({ id, el });
          }
          return rendered.map((item, idx) => (
            <React.Fragment key={item.id}>
              {idx > 0 && <DockDivider />}
              <div className={`dock-cluster dock-cluster-${item.id}`}>
                {item.el}
              </div>
            </React.Fragment>
          ));
        };

        const isSplitIslands = !topBarActive && themeClass === "theme-split-islands";
        const splitIslands = isSplitIslands
          ? groupModulesIntoIslands(zones, new Set(renderedMap.keys()))
          : [];
        const liveIslandTone = activeApproval
          ? " is-live-alert"
          : isVibeMorph
            ? " is-live-vibe"
            : agentSnapshot.analytics.workingCount > 0
              ? " is-live-working"
              : "";

        const leftNodes = isSplitIslands ? [] : renderZoneItems(zones.left);
        const centerNodes = isSplitIslands ? [] : renderZoneItems(zones.center);
        const rightNodes = isSplitIslands ? [] : renderZoneItems(zones.right);

        const barStyle: React.CSSProperties = {
          ["--dock-icon-size" as string]: `${settings.iconSize}px`,
          ...(fitScale < 0.995
            ? {
                transform: `scale(${fitScale})`,
                transformOrigin:
                  settings.position === "left"
                    ? "left center"
                    : settings.position === "right"
                      ? "right center"
                      : settings.position === "top"
                        ? "center top"
                        : "center bottom",
              }
            : {}),
        };

        return (
          <nav
            ref={barRef}
            className={`dock-bar ${themeClass} ${glassModeClass} ${layoutClass}${
              topBarActive ? " is-pure-app-dock" : ""
            }${
              hasCenterZone ? " has-center-zone" : ""
            }${isSplitIslands ? ` island-count-${splitIslands.length}` : ""}${
              !topBarActive && activeApproval ? " has-approval-morph" : ""
            }${!topBarActive && isVibeMorph ? " is-vibe-morph" : ""}${
              companionOffloaded ? " is-companion-offloaded" : ""
            }`}
            aria-label="Application Dock"
            style={barStyle}
          >
            {isSplitIslands ? (
              splitIslands.map((island) => {
                const hasAgents = island.modules.includes("agents");
                return (
                  <div
                    key={island.role}
                    className={`dock-island dock-island-${island.role}${
                      hasAgents ? ` has-agents${liveIslandTone}` : ""
                    }`}
                  >
                    {island.modules.map((modId, idx) => (
                      <React.Fragment key={modId}>
                        {idx > 0 && <DockDivider />}
                        <div className={`dock-island-mod dock-island-mod-${modId}`}>
                          {renderedMap.get(modId)}
                        </div>
                      </React.Fragment>
                    ))}
                  </div>
                );
              })
            ) : hasCenterZone ? (
              <>
                <div className="dock-zone dock-zone-left">{leftNodes}</div>
                <div className="dock-zone dock-zone-center">{centerNodes}</div>
                <div className="dock-zone dock-zone-right">{rightNodes}</div>
              </>
            ) : (
              <>
                {leftNodes.length > 0 && (
                  <div className="dock-zone dock-zone-left">
                    {leftNodes}
                    {topBarActive && (
                      <>
                        <DockDivider />
                        <button
                          type="button"
                          className={`dock-downloads-btn ${activePopover === "downloads" ? "is-active" : ""}`}
                          style={{
                            width: `${settings.iconSize + 6}px`,
                            height: `${settings.iconSize + 6}px`,
                          }}
                          onClick={() => {
                            void dockBridge.closeHoverPanelIfOutside().catch(() => {});
                            void dockBridge.openVeliqFilesWindow().catch(() => {});
                          }}
                          onMouseEnter={(e) => {
                            if (!nativeChrome) return;
                            const r = e.currentTarget.getBoundingClientRect();
                            void dockBridge
                              .openPanel(
                                "app-tooltip",
                                "VELIQ Files",
                                "__downloads__",
                                Math.round(window.screenX + r.left + r.width / 2),
                                Math.round(window.screenY + r.top)
                              )
                              .catch(() => {});
                          }}
                          onMouseLeave={() => {
                            if (!nativeChrome) return;
                            void dockBridge.closeHoverPanelIfOutside().catch(() => {});
                          }}
                          aria-label="Downloads"
                        >
                          <FolderDown size={Math.round(settings.iconSize * 0.52)} />
                        </button>
                      </>
                    )}
                  </div>
                )}
                {leftNodes.length > 0 && rightNodes.length > 0 && (
                  <DockDivider />
                )}
                {rightNodes.length > 0 && (
                  <div className="dock-zone dock-zone-right">{rightNodes}</div>
                )}
              </>
            )}
          </nav>
        );
      })()}
    </div>
  );
}
