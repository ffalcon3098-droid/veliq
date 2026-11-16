import React from "react";
import { DockTooltip } from "../DockTooltip/DockTooltip";

interface DockStartButtonProps {
  iconSize: number;
  onClick: () => void;
}

export const DockStartButton: React.FC<DockStartButtonProps> = ({
  iconSize,
  onClick,
}) => {
  const btnSize = Math.max(38, Math.round(iconSize * 0.88));
  const glyphSize = Math.max(18, Math.round(iconSize * 0.44));

  return (
    <button
      type="button"
      className="dock-start-btn"
      style={{ width: `${btnSize}px`, height: `${btnSize}px` }}
      onClick={onClick}
      aria-label="Start Menu"
    >
      <DockTooltip text="Start" />
      <svg
        width={glyphSize}
        height={glyphSize}
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
      >
        <rect x="2" y="2" width="9" height="9" rx="1.5" />
        <rect x="13" y="2" width="9" height="9" rx="1.5" />
        <rect x="2" y="13" width="9" height="9" rx="1.5" />
        <rect x="13" y="13" width="9" height="9" rx="1.5" />
      </svg>
    </button>
  );
};
