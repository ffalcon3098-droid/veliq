import React, { useEffect, useRef, useState } from "react";
import { useDockState } from "../../hooks/useDockState";
import { DockAppGroup } from "../DockAppGroup/DockAppGroup";
import { DockDivider } from "../DockDivider/DockDivider";
import { DockStartButton } from "../DockStartButton/DockStartButton";
import { DockUtilityArea } from "../DockUtilityArea/DockUtilityArea";
import { DockWidgetStrip } from "../DockWidgets/DockWidgetStrip";

const VIEWPORT_HORIZ_PADDING = 56;

export const DockShell: React.FC = () => {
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
    reorderPinned,
    setSettingsOpen,
    setActivePopover,
    toggleAgentCenter,
    mediaControl,
    openStartMenu,
    syncContentWidth,
    initialized,
  } = useDockState();

  const barRef = useRef<HTMLElement | null>(null);
  const lastReportedRef = useRef<string>("");
  const [fitScale, setFitScale] = useState(1);

  useEffect(() => {
    const el = barRef.current;
    if (!el || !initialized) return;

    const measureAndSync = () => {
      const naturalHeight = Math.ceil(el.offsetHeight || 68);
      if (settings.layoutStyle === "full-width") {
        setFitScale(1);
        const key = `full:${Math.round(window.innerWidth)}:${naturalHeight}`;
        if (lastReportedRef.current !== key) {
          lastReportedRef.current = key;
          syncContentWidth(Math.ceil(window.innerWidth), naturalHeight);
        }
        return;
      }

      const naturalWidth = Math.ceil(el.scrollWidth);
      if (naturalWidth <= 0) return;

      const availBarWidth = Math.max(240, window.innerWidth - VIEWPORT_HORIZ_PADDING);
      const horizScale = naturalWidth > availBarWidth ? availBarWidth / naturalWidth : 1;
      const screenH = window.screen?.height || 1080;
      const maxBarH = Math.max(54, screenH * 0.22);
      const vertScale = naturalHeight > maxBarH ? maxBarH / naturalHeight : 1;
      const nextScale = Math.max(0.55, Number(Math.min(1, horizScale, vertScale).toFixed(4)));

      setFitScale((prev) => (Math.abs(prev - nextScale) > 0.005 ? nextScale : prev));

      const targetWindowWidth = naturalWidth + VIEWPORT_HORIZ_PADDING;
      const scaledBarHeight = Math.ceil(naturalHeight * nextScale);
      const key = `${targetWindowWidth}:${scaledBarHeight}:${Math.round(window.innerWidth)}:${window.devicePixelRatio}`;
      if (lastReportedRef.current !== key) {
        lastReportedRef.current = key;
        syncContentWidth(targetWindowWidth, scaledBarHeight);
      }
    };

    const raf = window.requestAnimationFrame(measureAndSync);
    const settleTimer = window.setTimeout(measureAndSync, 90);
    const resizeObs = new ResizeObserver(measureAndSync);
    resizeObs.observe(el);

    const mutObs = new MutationObserver(measureAndSync);
    mutObs.observe(el, { childList: true, subtree: true, characterData: true });
    window.addEventListener("resize", measureAndSync);

    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(settleTimer);
      resizeObs.disconnect();
      mutObs.disconnect();
      window.removeEventListener("resize", measureAndSync);
    };
  }, [
    initialized,
    snapshot.apps.length,
    settings.iconSize,
    settings.showStartButton,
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
    settings.position === "top" ? "dock-position-top" : "dock-position-bottom";
  const layoutClass =
    settings.layoutStyle === "full-width"
      ? "dock-layout-full"
      : "dock-layout-pill";

  const openNotesCount = notes.filter((n) => !n.done).length;

  const edgePad =
    settings.layoutStyle === "full-width"
      ? 0
      : Math.max(0, Math.min(12, settings.bottomMargin));

  return (
    <div
      className={`dock-viewport ${positionClass} ${layoutClass}`}
      style={{ "--dock-edge-pad": `${edgePad}px` } as React.CSSProperties}
    >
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
                  settings.position === "top" ? "center top" : "center bottom",
              }
            : undefined
        }
      >
        {settings.showStartButton && (
          <>
            <DockStartButton
              iconSize={settings.iconSize}
              onClick={openStartMenu}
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
              onOpenAgentCenter={() => toggleAgentCenter()}
              onTogglePopover={setActivePopover}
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
};
