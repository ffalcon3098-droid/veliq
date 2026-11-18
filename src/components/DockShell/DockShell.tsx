import React, { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { useDockState } from "../../hooks/useDockState";
import { DockAppGroup } from "../DockAppGroup/DockAppGroup";
import { DockDivider } from "../DockDivider/DockDivider";
import { DockSearchButton, DockStartButton } from "../DockStartButton/DockStartButton";
import { DockUtilityArea } from "../DockUtilityArea/DockUtilityArea";
import { DockWidgetStrip } from "../DockWidgets/DockWidgetStrip";
import { DockBarMenu } from "../DockMenu/DockBarMenu";

const VIEWPORT_HORIZ_PADDING = 64;

export const DockShell: React.FC = () => {
  const state = useDockState();
  return <DockShellView state={state} nativeChrome />;
};

export type DockShellState = Pick<ReturnType<typeof useDockState>,
  | "snapshot" | "settings" | "settingsOpen" | "activePopover" | "telemetry"
  | "notes" | "pomodoroSeconds" | "pomodoroRunning" | "vibeActive" | "vibeSeconds"
  | "agentSnapshot" | "statusMessage" | "activateAppGroup" | "openContextMenu" | "openDockMenu" | "panelState" | "openTaskbarSettings" | "quit"
  | "reorderPinned" | "setSettingsOpen" | "setActivePopover" | "toggleAgentCenter"
  | "mediaControl" | "openStartMenu" | "startOpen" | "startFocusSearch"
  | "syncContentWidth" | "initialized"
>;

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
    vibeSeconds,
    agentSnapshot,
    statusMessage,
    activateAppGroup,
    openContextMenu,
    openDockMenu,
    panelState,
    openTaskbarSettings,
    quit,
    reorderPinned,
    setSettingsOpen,
    setActivePopover,
    toggleAgentCenter,
    mediaControl,
    openStartMenu,
    startOpen,
    startFocusSearch,
    syncContentWidth,
    initialized,
  } = state;

  const barRef = useRef<HTMLElement | null>(null);
  const lastReportedRef = useRef<string>("");
  const lastSizeRef = useRef<{ w: number; h: number } | null>(null);
  const [fitScale, setFitScale] = useState(1);
  const [chromePhase, setChromePhase] = useState<"in" | "out">("in");

  useEffect(() => {
    if (!nativeChrome) return;
    let unlisten: (() => void) | undefined;
    listen<{ phase?: string }>("dock-chrome", (event) => {
      setChromePhase(event.payload.phase === "out" ? "out" : "in");
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [nativeChrome]);

  useEffect(() => {
    const el = barRef.current;
    if (!el || !initialized) return;

    const report = (targetW: number, targetH: number, key: string) => {
      const prev = lastSizeRef.current;
      if (
        prev &&
        Math.abs(prev.w - targetW) < 40 &&
        Math.abs(prev.h - targetH) < 6
      ) {
        return;
      }
      if (lastReportedRef.current === key) return;
      lastReportedRef.current = key;
      lastSizeRef.current = { w: targetW, h: targetH };
      syncContentWidth(targetW, targetH);
    };

    const measureAndSync = () => {
      const isVertical =
        settings.position === "left" || settings.position === "right";
      const naturalHeight = Math.ceil(el.offsetHeight || 54);
      const naturalWidth = Math.ceil(el.offsetWidth || 320);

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
        report(targetW, targetH, `vert:${settings.position}:${settings.layoutStyle}:${targetW}:${targetH}`);
        return;
      }

      if (settings.layoutStyle === "full-width") {
        setFitScale(1);
        report(Math.ceil(window.innerWidth), naturalHeight, `full:${naturalHeight}`);
        return;
      }

      if (naturalWidth <= 0) return;

      if (!nativeChrome) {
        setFitScale(Math.min(1, Math.max(1, window.innerWidth - 16) / naturalWidth));
        return;
      }

      const availBarWidth = Math.max(240, window.innerWidth - VIEWPORT_HORIZ_PADDING);
      const horizScale = naturalWidth > availBarWidth ? availBarWidth / naturalWidth : 1;
      const screenH = window.screen?.height || 1080;
      const maxBarH = Math.max(54, screenH * 0.22);
      const vertScale = naturalHeight > maxBarH ? maxBarH / naturalHeight : 1;
      const nextScale = Math.max(0.55, Number(Math.min(1, horizScale, vertScale).toFixed(4)));

      setFitScale((prev) => (Math.abs(prev - nextScale) > 0.005 ? nextScale : prev));

      const targetWindowWidth = naturalWidth + VIEWPORT_HORIZ_PADDING;
      const scaledBarHeight = Math.ceil(naturalHeight * nextScale);
      report(
        targetWindowWidth,
        scaledBarHeight,
        `${targetWindowWidth}:${scaledBarHeight}:${window.devicePixelRatio}`,
      );
    };

    let debounce = 0;
    const schedule = () => {
      window.clearTimeout(debounce);
      debounce = window.setTimeout(measureAndSync, 160);
    };
    const raf = window.requestAnimationFrame(schedule);
    const resizeObs = new ResizeObserver(schedule);
    resizeObs.observe(el);

    const mutObs = new MutationObserver(schedule);
    mutObs.observe(el, { childList: true, subtree: true });
    window.addEventListener("resize", schedule);

    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(debounce);
      resizeObs.disconnect();
      mutObs.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, [
    nativeChrome,
    initialized,
    snapshot.apps.length,
    settings.iconSize,
    settings.showStartButton,
    settings.position,
    settings.layoutStyle,
    settings.enabledWidgets.length,
    telemetry.system.batteryPercent,
    telemetry.weather.status,
    telemetry.github.events.length,
    telemetry.ports.ports.length,
    telemetry.git?.branch,
    telemetry.git?.dirtyCount,
    telemetry.docker.runningCount,
    telemetry.docker.totalCount,
    telemetry.logs.errorCount,
    vibeActive,
    agentSnapshot.analytics.workingCount,
    agentSnapshot.analytics.needsApprovalCount,
    agentSnapshot.analytics.doneCount,
    agentSnapshot.sessions.length,
    syncContentWidth,
  ]);

  const useGlass =
    settings.transparentMode &&
    snapshot.compositionEnabled &&
    settings.theme !== "solid-dark";

  const themeClass = !useGlass ? "theme-solid-dark" : `theme-${settings.theme}`;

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

  const edgePad = 0;

  return (
    <div
      className={`dock-viewport ${positionClass} ${layoutClass} chrome-${chromePhase}`}
      style={{ "--dock-edge-pad": `${edgePad}px` } as React.CSSProperties}
      onContextMenu={(event) => {
        event.preventDefault();
        void openDockMenu();
      }}
    >
      {panelState.kind === "dock-menu" && (
        <DockBarMenu
          onSettings={() => {
            void setSettingsOpen(true);
          }}
          onTaskbar={() => {
            void openTaskbarSettings();
            void openDockMenu();
          }}
          onStart={() => {
            void openStartMenu(false);
          }}
          onQuit={() => {
            void quit();
          }}
        />
      )}
      {statusMessage && (
        <div className="dock-toast" role="status">
          {statusMessage}
        </div>
      )}

      <nav
        ref={barRef}
        className={`dock-bar ${themeClass} ${layoutClass}`}
        aria-label="Application Dock"
        style={
          fitScale < 0.995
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
            : undefined
        }
      >
        {settings.showStartButton && (
          <>
            <DockStartButton
              iconSize={settings.iconSize}
              active={startOpen && !startFocusSearch}
              onClick={() => openStartMenu(false)}
            />
            <DockSearchButton
              active={startOpen && startFocusSearch}
              onClick={() => openStartMenu(true)}
            />
            <DockDivider />
          </>
        )}

        <DockAppGroup
          apps={snapshot.apps}
          iconSize={settings.iconSize}
          onActivate={activateAppGroup}
          onContextMenu={(g) => openContextMenu(g)}
          onReorderPinned={reorderPinned}
        />

        {settings.enabledWidgets.length > 0 && (
          <>
            <DockDivider />
            <DockWidgetStrip
              enabledWidgets={settings.enabledWidgets}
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
          </>
        )}

        <DockDivider />

        <DockUtilityArea
          iconSize={settings.iconSize}
          settingsOpen={settingsOpen}
          calendarOpen={activePopover === "calendar"}
          onToggleCalendar={() =>
            setActivePopover(activePopover === "calendar" ? null : "calendar")
          }
          onToggleSettings={() => setSettingsOpen(!settingsOpen)}
        />
      </nav>
    </div>
  );
}
