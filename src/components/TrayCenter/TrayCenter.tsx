import React, { useEffect, useState } from "react";
import { Bell, SlidersHorizontal, X } from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import { useI18n } from "../../i18n/useI18n";
import type { AgentSession, QuickNote, SystemMetrics, WeatherSnapshot } from "../../types/dock";

interface TrayCenterProps {
  notes: QuickNote[];
  sessions: AgentSession[];
  system: SystemMetrics;
  weather: WeatherSnapshot;
  vibeActive: boolean;
  vibeSeconds: number;
  onOpenNotes: () => void;
  onOpenAgents: () => void;
  onClose: () => void;
}

export const TrayCenter: React.FC<TrayCenterProps> = ({
  notes,
  sessions,
  system,
  weather,
  vibeActive,
  vibeSeconds,
  onOpenNotes,
  onOpenAgents,
  onClose,
}) => {
  const { locale, t } = useI18n();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const timeLabel = now.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  const dateLabel = now.toLocaleDateString(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const monthLabel = now.toLocaleDateString(locale, { month: "long" });
  const mondayIndex = (now.getDay() + 6) % 7;
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - mondayIndex);
  const week = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(weekStart);
    day.setDate(weekStart.getDate() + index);
    return day;
  });
  const weekNames = [
    t("tray.weekMon"),
    t("tray.weekTue"),
    t("tray.weekWed"),
    t("tray.weekThu"),
    t("tray.weekFri"),
    t("tray.weekSat"),
    t("tray.weekSun"),
  ];

  const alerts = sessions
    .filter((session) => session.status === "needs_approval" || session.status === "error")
    .slice(0, 4);
  const openNotes = notes.filter((note) => !note.done).slice(0, 3);
  const pendingCount = alerts.length + openNotes.length + (vibeActive ? 1 : 0);
  const chips = [
    system.batteryPercent != null
      ? `${system.isCharging ? t("tray.charging") : t("tray.battery")} ${Math.round(system.batteryPercent)}%`
      : "",
    system.wifiConnected ? system.wifiSsid || t("tray.connected") : t("tray.offline"),
    weather.status === "ready" ? `${weather.city} ${Math.round(weather.temperatureC)}°` : "",
  ].filter(Boolean);

  const openShell = (target: "notifications" | "quick-settings") => {
    onClose();
    void dockBridge.openShellView(target);
  };

  return (
    <div className="tray-center">
      <div className="tray-head">
        <div className="tray-head-copy">
          <div className="tray-time">{timeLabel}</div>
          <div className="tray-date">{dateLabel}</div>
        </div>
        <button type="button" className="tray-close" onClick={onClose} aria-label={t("common.close")}>
          <X size={14} />
        </button>
      </div>

      {chips.length > 0 && (
        <div className="tray-chips">
          {chips.map((chip) => (
            <span key={chip}>{chip}</span>
          ))}
        </div>
      )}

      <div className="tray-actions">
        <button type="button" onClick={() => openShell("notifications")}>
          <Bell size={14} />
          {t("tray.notifications")}
        </button>
        <button type="button" onClick={() => openShell("quick-settings")}>
          <SlidersHorizontal size={14} />
          {t("tray.quickSettings")}
        </button>
      </div>

      <div className="tray-list">
        <div className="tray-section">
          {t("tray.focusItems")}
          {pendingCount > 0 && <span>{pendingCount}</span>}
        </div>
        {vibeActive && (
          <button type="button" className="tray-row" onClick={onOpenAgents}>
            <i className="tray-glyph">Odak</i>
            <span>
              <strong>Odak sürüyor</strong>
              <em>{Math.floor(vibeSeconds / 60)} dk</em>
            </span>
          </button>
        )}
        {alerts.map((session) => (
          <button key={session.id} type="button" className="tray-row" onClick={onOpenAgents}>
            <i className="tray-glyph">{session.status === "needs_approval" ? "Onay" : "Hata"}</i>
            <span>
              <strong>{session.currentTask || session.projectName || session.provider}</strong>
              <em>{session.status === "needs_approval" ? "Onay bekliyor" : "Hata"} · {session.provider}</em>
            </span>
          </button>
        ))}
        {openNotes.map((note) => (
          <button key={note.id} type="button" className="tray-row" onClick={onOpenNotes}>
            <i className="tray-glyph">{note.kind === "note" ? "Not" : "İş"}</i>
            <span>
              <strong>{note.text || "Not"}</strong>
              <em>{note.kind === "note" ? "Not" : "Yapılacak"}</em>
            </span>
          </button>
        ))}
        {pendingCount === 0 && <p className="tray-empty">{t("tray.empty")}</p>}
      </div>

      <div className="tray-calendar">
        <div className="tray-month">{monthLabel}</div>
        <div className="tray-week">
          {week.map((day, index) => {
            const isToday = day.toDateString() === now.toDateString();
            return (
              <span key={day.toISOString()} className={`tray-day ${isToday ? "is-today" : ""}`}>
                <b>{weekNames[index]}</b>
                <i>{day.getDate()}</i>
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
};
