import React, { useEffect, useState } from "react";
import { AppWindow } from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import type { AgentSession, AppGroup } from "../../types/dock";
import { DockTooltip } from "../DockTooltip/DockTooltip";

export type AppDropIntent = "before" | "after" | "merge";

interface DockAppIconProps {
  group: AppGroup;
  iconSize: number;
  hoverScale: number;
  isDragging?: boolean;
  isFileDropTarget?: boolean;
  draggedApp?: AppGroup | null;
  dropIntent?: AppDropIntent | null;
  livePort?: number | null;
  liveAgent?: AgentSession | null;
  vibeDimmed?: boolean;
  registerRef?: (el: HTMLElement | null) => void;
  onHover: (appKey: string | null) => void;
  onActivate: (group: AppGroup) => void;
  onContextMenu: (group: AppGroup) => void;
  onPointerStart?: (e: React.PointerEvent<HTMLElement>, group: AppGroup) => void;
}

function agentBadgeLabel(agent?: AgentSession | null): string | null {
  if (!agent) return null;
  const task = agent.currentTask?.trim();
  switch (agent.status) {
    case "needs_approval":
      return task ? `Onay: ${task}` : "Onay bekliyor";
    case "working":
      return task ? `Çalışıyor: ${task}` : "Ajan çalışıyor";
    case "error":
      return task ? `Hata: ${task}` : "Ajan hatası";
    case "done":
      return "Tamamlandı";
    case "idle":
      return "Durdu / Hazır";
    default:
      return null;
  }
}

export const DockAppIcon: React.FC<DockAppIconProps> = React.memo(({
  group,
  iconSize,
  hoverScale,
  isDragging = false,
  isFileDropTarget = false,
  draggedApp = null,
  dropIntent = null,
  livePort = null,
  liveAgent = null,
  vibeDimmed = false,
  registerRef,
  onHover,
  onActivate,
  onContextMenu,
  onPointerStart,
}) => {
  const [imgError, setImgError] = useState(false);
  const [bouncing, setBouncing] = useState(false);
  useEffect(() => {
    setImgError(false);
  }, [group.iconDataUrl]);

  const triggerBounce = () => {
    setBouncing(false);
    window.requestAnimationFrame(() => {
      setBouncing(true);
      window.setTimeout(() => setBouncing(false), 480);
    });
  };

  const isRunning = group.windows.length > 0;
  const windowCount = group.windows.length;
  const tooltipText =
    windowCount > 1 ? `${group.appName} (${windowCount})` : group.appName;

  const slotSize = iconSize + 10;
  const liftY = hoverScale > 1.01 ? -Math.round((hoverScale - 1) * 26) : 0;
  const agentStatus =
    liveAgent &&
    (liveAgent.status === "needs_approval" ||
      liveAgent.status === "working" ||
      liveAgent.status === "error" ||
      liveAgent.status === "done" ||
      liveAgent.status === "idle")
      ? liveAgent.status
      : null;

  const isMergePreview = dropIntent === "merge" && !isDragging;

  return (
    <div
      ref={registerRef}
      className={`dock-item-wrap ${isDragging ? "is-dragging" : ""} ${
        isFileDropTarget ? "is-file-drop-target" : ""
      } ${
        dropIntent === "before" ? "is-drop-before" : ""
      } ${dropIntent === "after" ? "is-drop-after" : ""} ${
        isMergePreview ? "is-drop-merge" : ""
      }`}
    >
      <button
        type="button"
        className={`dock-item ${group.isActive ? "is-active" : ""} ${
          isRunning ? "is-running" : "is-pinned-idle"
        } ${bouncing ? "is-launching" : ""} ${agentStatus ? "has-agent-dot" : ""} ${vibeDimmed ? "is-vibe-dimmed" : ""}`}
        style={{
          width: `${slotSize}px`,
          height: `${slotSize}px`,
        }}
        onPointerDown={(e) => onPointerStart?.(e, group)}
        onMouseEnter={() => onHover(group.appKey)}
        onMouseLeave={() => onHover(null)}
        onClick={(e) => {
          if (e.shiftKey && group.exePath) {
            e.preventDefault();
            triggerBounce();
            void dockBridge.launchApp(group.exePath);
            return;
          }
          if (!isRunning) {
            triggerBounce();
          }
          onActivate(group);
        }}
        onAuxClick={(e) => {
          if (e.button === 1 && group.exePath) {
            e.preventDefault();
            e.stopPropagation();
            triggerBounce();
            void dockBridge.launchApp(group.exePath);
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onContextMenu(group);
        }}
        aria-label={tooltipText}
      >
        {!isDragging && !dropIntent && (
          <DockTooltip
            text={tooltipText}
            port={livePort}
            agentLabel={agentBadgeLabel(liveAgent)}
            agentStatus={agentStatus}
          />
        )}

        <span
          className={`dock-icon-frame ${
            isMergePreview ? "is-merge-folder-preview" : ""
          }`}
          style={{
            width: `${iconSize}px`,
            height: `${iconSize}px`,
            transform: isMergePreview
              ? "scale(1.12)"
              : liftY !== 0 || hoverScale !== 1
              ? `translateY(${liftY}px) scale(${hoverScale})`
              : undefined,
          }}
        >
          {isMergePreview ? (
            <span className="dock-folder-mini-grid">
              <span className="dock-folder-mini-cell">
                {group.iconDataUrl ? (
                  <img
                    src={group.iconDataUrl}
                    alt=""
                    className="dock-folder-mini-img"
                    draggable={false}
                  />
                ) : (
                  <AppWindow size={10} />
                )}
              </span>
              <span className="dock-folder-mini-cell is-ghost-member">
                {draggedApp?.iconDataUrl ? (
                  <img
                    src={draggedApp.iconDataUrl}
                    alt=""
                    className="dock-folder-mini-img"
                    draggable={false}
                  />
                ) : (
                  <AppWindow size={10} />
                )}
              </span>
            </span>
          ) : (
            <>
              {group.iconDataUrl && !imgError ? (
                <img
                  src={group.iconDataUrl}
                  alt={group.appName}
                  className="dock-icon-img"
                  draggable={false}
                  onError={() => setImgError(true)}
                />
              ) : (
                <AppWindow
                  size={Math.round(iconSize * 0.56)}
                  className="dock-icon-fallback"
                />
              )}

              {agentStatus && (
                <span
                  className={`dock-agent-dot is-${agentStatus}`}
                  aria-hidden="true"
                />
              )}

              {windowCount > 1 && (
                <span className="dock-window-badge">{windowCount}</span>
              )}
            </>
          )}
        </span>

        <span className="dock-indicator-row">
          {isRunning && (
            <span
              className={`dock-indicator ${group.isActive ? "active" : "running"}`}
            />
          )}
        </span>
      </button>

      {livePort && !isMergePreview && (
        <button
          type="button"
          className="dock-port-badge"
          title={`http://localhost:${livePort} adresini aç`}
          onClick={(e) => {
            e.stopPropagation();
            window.open(`http://localhost:${livePort}`, "_blank", "noopener,noreferrer");
          }}
        >
          :{livePort}
        </button>
      )}
    </div>
  );
});
