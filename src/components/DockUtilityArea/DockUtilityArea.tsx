import React, { useEffect, useState } from "react";
import { SlidersHorizontal, Smartphone } from "lucide-react";
import { DockLayoutFan } from "../DockLayouts/DockLayoutFan";

interface DockUtilityAreaProps {
  iconSize: number;
  settingsOpen: boolean;
  calendarOpen: boolean;
  noticeCount: number;
  companionOffloaded?: boolean;
  onToggleCalendar: () => void;
  onToggleSettings: () => void;
}

export const DockClockButton: React.FC<{
  calendarOpen: boolean;
  noticeCount: number;
  companionOffloaded?: boolean;
  onToggleCalendar: () => void;
}> = React.memo(({
  calendarOpen,
  noticeCount,
  companionOffloaded = false,
  onToggleCalendar,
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
      {companionOffloaded && (
        <span
          className="dock-offload-badge"
          title="Companion active — widgets offloaded"
        >
          <Smartphone size={12} />
        </span>
      )}
      <button
        type="button"
        className={`dock-clock-btn ${calendarOpen ? "is-active" : ""}`}
        onClick={onToggleCalendar}
        title="Clock & Notifications"
        aria-label="Clock & Notifications"
      >
        <span className="dock-clock-time">{timeStr}</span>
        <span className="dock-clock-date">{dateStr}</span>
        {noticeCount > 0 && <span className="dock-notice-dot" aria-hidden="true" />}
      </button>
    </div>
  );
});

export const DockSettingsButton: React.FC<{
  iconSize: number;
  settingsOpen: boolean;
  onToggleSettings: () => void;
}> = React.memo(({ iconSize, settingsOpen, onToggleSettings }) => (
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
));

export const DockUtilityArea: React.FC<DockUtilityAreaProps> = ({
  iconSize,
  settingsOpen,
  calendarOpen,
  noticeCount,
  companionOffloaded = false,
  onToggleCalendar,
  onToggleSettings,
}) => (
  <div className="dock-utility-area">
    <DockLayoutFan />
    <DockClockButton
      calendarOpen={calendarOpen}
      noticeCount={noticeCount}
      companionOffloaded={companionOffloaded}
      onToggleCalendar={onToggleCalendar}
    />
    <DockSettingsButton
      iconSize={iconSize}
      settingsOpen={settingsOpen}
      onToggleSettings={onToggleSettings}
    />
  </div>
);
