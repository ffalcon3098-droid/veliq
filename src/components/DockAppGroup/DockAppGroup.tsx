import React, { useState } from "react";
import type { AppGroup } from "../../types/dock";
import { DockAppIcon } from "../DockAppIcon/DockAppIcon";

interface DockAppGroupProps {
  apps: AppGroup[];
  iconSize: number;
  onActivate: (group: AppGroup) => void;
  onContextMenu: (group: AppGroup) => void;
  onReorderPinned: (sourceKey: string, targetKey: string) => void;
}

export const DockAppGroup: React.FC<DockAppGroupProps> = ({
  apps,
  iconSize,
  onActivate,
  onContextMenu,
  onReorderPinned,
}) => {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [dragKey, setDragKey] = useState<string | null>(null);

  const hoveredIndex = hoveredKey
    ? apps.findIndex((a) => a.appKey === hoveredKey)
    : -1;

  const getHoverScale = (index: number): number => {
    if (hoveredIndex < 0) return 1;
    const dist = Math.abs(index - hoveredIndex);
    if (dist === 0) return 1.15;
    if (dist === 1) return 1.06;
    return 1;
  };

  if (apps.length === 0) {
    return <span className="dock-empty">No open apps</span>;
  }

  return (
    <div className="dock-items">
      {apps.map((group, idx) => (
        <DockAppIcon
          key={group.appKey}
          group={group}
          iconSize={iconSize}
          hoverScale={getHoverScale(idx)}
          onHover={setHoveredKey}
          onActivate={onActivate}
          onContextMenu={onContextMenu}
          onDragStart={(key) => setDragKey(key)}
          onDropOn={(targetKey) => {
            if (dragKey) {
              onReorderPinned(dragKey, targetKey);
              setDragKey(null);
            }
          }}
        />
      ))}
    </div>
  );
};
