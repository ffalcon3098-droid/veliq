import React from "react";

interface DockTooltipProps {
  text: string;
}

export const DockTooltip: React.FC<DockTooltipProps> = ({ text }) => {
  return <span className="dock-tooltip">{text}</span>;
};
