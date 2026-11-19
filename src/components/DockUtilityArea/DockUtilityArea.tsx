import React, { useEffect, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { DockLayoutFan } from "../DockLayouts/DockLayoutFan";

interface DockUtilityAreaProps {
  iconSize: number;
  settingsOpen: boolean;
  calendarOpen: boolean;
  onToggleCalendar: () => void;
  onToggleSettings: () => void;
}

export const DockUtilityArea: React.FC<DockUtilityAreaProps> = ({
  iconSize,
  settingsOpen,
  calendarOpen,
  onToggleCalendar,
  onToggleSettings,
}) => {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const timeStr = now.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  const dateStr = now.toLocaleDateString([], {
    day: "numeric",
    month: "short",
  });

  return (
    <div className="dock-utility-area">
      <DockLayoutFan />
      <button
        type="button"
        className={`dock-clock-btn ${calendarOpen ? "is-active" : ""}`}
        onClick={onToggleCalendar}
        title="Open Calendar"
      >
        <span className="dock-clock-time">{timeStr}</span>
        <span className="dock-clock-date">{dateStr}</span>
      </button>

      <button
        type="button"
        className={`dock-utility-btn ${settingsOpen ? "is-active" : ""}`}
        style={{
          width: `${Math.max(34, Math.round(iconSize * 0.82))}px`,
          height: `${Math.max(34, Math.round(iconSize * 0.82))}px`,
        }}
        onClick={onToggleSettings}
        title="Dock Settings"
        aria-label="Dock Settings"
      >
        <SlidersHorizontal size={16} />
      </button>
    </div>
  );
};
