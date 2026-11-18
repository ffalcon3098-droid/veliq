import React, { useRef } from "react";
import { AppWindow } from "lucide-react";
import type { AppGroup } from "../../types/dock";
import { DockTooltip } from "../DockTooltip/DockTooltip";

interface DockAppIconProps {
  group: AppGroup;
  iconSize: number;
  hoverScale: number;
  onHover: (appKey: string | null) => void;
  onActivate: (group: AppGroup) => void;
  onContextMenu: (group: AppGroup) => void;
  onDragStart: (appKey: string) => void;
  onDropOn: (targetKey: string) => void;
}

export const DockAppIcon: React.FC<DockAppIconProps> = ({
  group,
  iconSize,
  hoverScale,
  onHover,
  onActivate,
  onContextMenu,
  onDragStart,
  onDropOn,
}) => {
  const downPtRef = useRef<{ x: number; y: number } | null>(null);
  const isRunning = group.windows.length > 0;
  const windowCount = group.windows.length;
  const activeTitle =
    group.windows.find((w) => w.isActive)?.title ??
    group.windows[0]?.title ??
    group.appName;

  const tooltipText = !isRunning
    ? `${group.appName}`
    : windowCount > 1
    ? `${group.appName} (${windowCount})`
    : activeTitle;

  const slotSize = iconSize + 10;
  const liftY = hoverScale > 1.01 ? -Math.round((hoverScale - 1) * 26) : 0;

  return (
    <button
      type="button"
      className={`dock-item ${group.isActive ? "is-active" : ""} ${
        isRunning ? "is-running" : "is-pinned-idle"
      }`}
      style={{
        width: `${slotSize}px`,
        height: `${slotSize}px`,
        transform: `translateY(${liftY}px) scale(${hoverScale})`,
      }}
      draggable={group.isPinned}
      onMouseDown={(e) => {
        if (e.button === 0) {
          downPtRef.current = { x: e.clientX, y: e.clientY };
        }
      }}
      onMouseEnter={() => onHover(group.appKey)}
      onMouseLeave={() => onHover(null)}
      onClick={() => onActivate(group)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onContextMenu(group);
      }}
      onDragStart={(e) => {
        if (!group.isPinned) {
          e.preventDefault();
          return;
        }
        const pt = downPtRef.current;
        if (pt && Math.hypot(e.clientX - pt.x, e.clientY - pt.y) < 6) {
          e.preventDefault();
          return;
        }
        e.dataTransfer.effectAllowed = "move";
        onDragStart(group.appKey);
      }}
      onDragOver={(e) => {
        if (group.isPinned) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
        }
      }}
      onDrop={(e) => {
        if (!group.isPinned) return;
        e.preventDefault();
        onDropOn(group.appKey);
      }}
      aria-label={tooltipText}
    >
      <DockTooltip text={tooltipText} />

      <span
        className="dock-icon-frame"
        style={{
          width: `${iconSize}px`,
          height: `${iconSize}px`,
        }}
      >
        {group.iconDataUrl ? (
          <img
            src={group.iconDataUrl}
            alt={group.appName}
            className="dock-icon-img"
            draggable={false}
          />
        ) : (
          <AppWindow
            size={Math.round(iconSize * 0.56)}
            className="dock-icon-fallback"
          />
        )}

        {windowCount > 1 && (
          <span className="dock-window-badge">{windowCount}</span>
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
  );
};
