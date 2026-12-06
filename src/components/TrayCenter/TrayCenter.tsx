import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BatteryCharging,
  Bell,
  Bot,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cloud,
  FileText,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import { useI18n } from "../../i18n/useI18n";
import type {
  AgentSession,
  QuickNote,
  SystemMetrics,
  WeatherSnapshot,
} from "../../types/dock";
import "./tray-center.css";

interface TrayCenterProps {
  notes: QuickNote[];
  sessions: AgentSession[];
  system: SystemMetrics;
  weather: WeatherSnapshot;
  vibeActive: boolean;
  vibeSeconds: number;
  onAddNoteForDay?: (text: string, dueDate: string) => void;
  onOpenNotes: () => void;
  onOpenAgents: () => void;
  onClose: () => void;
}

interface CalendarCell {
  date: Date;
  inMonth: boolean;
  isToday: boolean;
  isWeekend: boolean;
  key: string;
}

function buildMonthGrid(year: number, month: number, today: Date): CalendarCell[] {
  const firstOfMonth = new Date(year, month, 1);
  const startOffset = (firstOfMonth.getDay() + 6) % 7; // Monday = 0
  const gridStart = new Date(year, month, 1 - startOffset);
  const todayStr = today.toDateString();

  return Array.from({ length: 42 }, (_, idx) => {
    const d = new Date(gridStart);
    d.setDate(gridStart.getDate() + idx);
    const dayOfWeek = d.getDay();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const dayNum = String(d.getDate()).padStart(2, "0");
    return {
      date: d,
      inMonth: d.getMonth() === month,
      isToday: d.toDateString() === todayStr,
      isWeekend: dayOfWeek === 0 || dayOfWeek === 6,
      key: `${y}-${m}-${dayNum}`,
    };
  });
}

export const TrayCenter: React.FC<TrayCenterProps> = ({
  notes,
  sessions,
  system,
  weather,
  vibeActive,
  vibeSeconds,
  onAddNoteForDay,
  onOpenNotes,
  onOpenAgents,
  onClose,
}) => {
  const { locale, t } = useI18n();
  const [now, setNow] = useState(() => new Date());
  const [viewYear, setViewYear] = useState(() => new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(() => new Date().getMonth());
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [dayDraft, setDayDraft] = useState("");

  const datesWithTasks = useMemo(() => {
    const set = new Set<string>();
    for (const n of notes) {
      if (!n.done && n.dueDate) set.add(n.dueDate);
    }
    return set;
  }, [notes]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 10_000);
    return () => window.clearInterval(id);
  }, []);

  const timeLabel = now.toLocaleTimeString(locale, {
    hour: "2-digit",
    minute: "2-digit",
  });
  const dateLabel = now.toLocaleDateString(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const viewMonthLabel = new Date(viewYear, viewMonth, 1).toLocaleDateString(
    locale,
    { month: "long", year: "numeric" }
  );

  const isViewingCurrentMonth =
    viewYear === now.getFullYear() && viewMonth === now.getMonth();

  const weekNames = [
    t("tray.weekMon"),
    t("tray.weekTue"),
    t("tray.weekWed"),
    t("tray.weekThu"),
    t("tray.weekFri"),
    t("tray.weekSat"),
    t("tray.weekSun"),
  ];

  const cells = useMemo(
    () => buildMonthGrid(viewYear, viewMonth, now),
    [viewYear, viewMonth, now]
  );

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const jumpToday = () => {
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    setSelectedKey(null);
  };

  const alerts = sessions
    .filter(
      (session) =>
        session.status === "needs_approval" || session.status === "error"
    )
    .slice(0, 3);
  const openNotes = notes.filter((note) => !note.done).slice(0, 4);
  const totalOpenNotes = notes.filter((note) => !note.done).length;
  const pendingCount = alerts.length + totalOpenNotes + (vibeActive ? 1 : 0);

  const openShell = (target: "notifications" | "quick-settings") => {
    onClose();
    void dockBridge.openShellView(target);
  };

  return (
    <div className="tc-shell">
      {/* Hero Header */}
      <div className="tc-hero">
        <div className="tc-hero-left">
          <div className="tc-clock-row">
            <span className="tc-time">{timeLabel}</span>
            {weather.status === "ok" && (
              <span className="tc-weather-badge">
                {weather.weatherCode === 0 ? (
                  <Sun size={12} className="tc-amber" />
                ) : (
                  <Cloud size={12} className="tc-cyan" />
                )}
                <span>{Math.round(weather.temperatureC)}°</span>
              </span>
            )}
          </div>
          <div className="tc-date">{dateLabel}</div>
        </div>
        <button
          type="button"
          className="tc-close"
          onClick={onClose}
          aria-label={t("common.close")}
        >
          <X size={14} />
        </button>
      </div>

      {/* Live Status Pills */}
      <div className="tc-status-strip">
        <span className={`tc-pill ${system.wifiConnected ? "is-live" : ""}`}>
          {system.wifiConnected ? (
            <Wifi size={11} className="tc-cyan" />
          ) : (
            <WifiOff size={11} />
          )}
          <span>
            {system.wifiConnected
              ? system.wifiSsid || t("tray.connected")
              : t("tray.offline")}
          </span>
        </span>
        {system.batteryPercent != null && (
          <span className="tc-pill is-live">
            <BatteryCharging size={11} className="tc-emerald" />
            <span>{Math.round(system.batteryPercent)}%</span>
          </span>
        )}
        <span className="tc-pill">
          <span>CPU {Math.round(system.cpuPercent)}%</span>
        </span>
      </div>

      {/* Full Monthly Calendar */}
      <div className="tc-calendar-card">
        <div className="tc-cal-head">
          <span className="tc-cal-month">{viewMonthLabel}</span>
          <div className="tc-cal-nav">
            {!isViewingCurrentMonth && (
              <button
                type="button"
                className="tc-today-btn"
                onClick={jumpToday}
              >
                {locale.startsWith("tr") ? "Bugün" : "Today"}
              </button>
            )}
            <button
              type="button"
              className="tc-cal-arrow"
              onClick={() => shiftMonth(-1)}
              aria-label="Previous month"
            >
              <ChevronLeft size={13} />
            </button>
            <button
              type="button"
              className="tc-cal-arrow"
              onClick={() => shiftMonth(1)}
              aria-label="Next month"
            >
              <ChevronRight size={13} />
            </button>
          </div>
        </div>

        <div className="tc-cal-weekdays">
          {weekNames.map((name, idx) => (
            <span
              key={name}
              className={idx >= 5 ? "is-weekend" : undefined}
            >
              {name}
            </span>
          ))}
        </div>

        <div className="tc-cal-grid">
          {cells.map((cell) => {
            const isSelected = selectedKey === cell.key;
            const hasTask = datesWithTasks.has(cell.key);
            return (
              <button
                key={cell.key}
                type="button"
                className={`tc-cal-day${cell.inMonth ? "" : " is-muted"}${
                  cell.isWeekend ? " is-weekend" : ""
                }${cell.isToday ? " is-today" : ""}${
                  isSelected && !cell.isToday ? " is-selected" : ""
                }`}
                onClick={() =>
                  setSelectedKey(isSelected ? null : cell.key)
                }
              >
                <span>{cell.date.getDate()}</span>
                {hasTask && <i className="tc-day-dot" aria-hidden="true" />}
              </button>
            );
          })}
        </div>

        {selectedKey && onAddNoteForDay && (
          <form
            className="tc-day-composer"
            onSubmit={(e) => {
              e.preventDefault();
              if (!dayDraft.trim()) return;
              onAddNoteForDay(dayDraft.trim(), selectedKey);
              setDayDraft("");
            }}
          >
            <input
              type="text"
              className="tc-day-input"
              value={dayDraft}
              onChange={(e) => setDayDraft(e.target.value)}
              placeholder={
                locale.startsWith("tr")
                  ? `${selectedKey} için görev ekle...`
                  : `Add task for ${selectedKey}...`
              }
            />
            <button
              type="submit"
              className="tc-day-add-btn"
              disabled={!dayDraft.trim()}
              aria-label="Add task"
            >
              <Plus size={12} />
            </button>
          </form>
        )}
      </div>

      {/* Agenda / Focus & Notes Preview */}
      <div className="tc-agenda">
        <div className="tc-agenda-head">
          <span className="tc-agenda-title">
            {t("tray.focusItems")}
            {pendingCount > 0 && (
              <span className="tc-agenda-badge">{pendingCount}</span>
            )}
          </span>
          <button
            type="button"
            className="tc-add-note-btn"
            onClick={onOpenNotes}
          >
            <Plus size={11} />
            <span>{locale.startsWith("tr") ? "Notlar" : "Notes"}</span>
          </button>
        </div>

        <div className="tc-agenda-list">
          {vibeActive && (
            <button
              type="button"
              className="tc-item is-amber"
              onClick={onOpenAgents}
            >
              <span className="tc-item-ico">
                <Sparkles size={13} />
              </span>
              <span className="tc-item-copy">
                <strong>
                  {locale.startsWith("tr") ? "Deep Vibe aktif" : "Deep Vibe active"}
                </strong>
                <em>{Math.floor(vibeSeconds / 60)} dk</em>
              </span>
            </button>
          )}

          {alerts.map((session) => (
            <button
              key={session.id}
              type="button"
              className={`tc-item ${
                session.status === "error" ? "is-rose" : "is-amber"
              }`}
              onClick={onOpenAgents}
            >
              <span className="tc-item-ico">
                {session.status === "error" ? (
                  <AlertTriangle size={13} />
                ) : (
                  <Bot size={13} />
                )}
              </span>
              <span className="tc-item-copy">
                <strong>
                  {session.currentTask ||
                    session.projectName ||
                    session.provider}
                </strong>
                <em>
                  {session.status === "needs_approval"
                    ? "Onay bekliyor"
                    : "Hata"}{" "}
                  · {session.provider}
                </em>
              </span>
            </button>
          ))}

          {openNotes.map((note) => {
            const isNote = note.kind === "note";
            return (
              <button
                key={note.id}
                type="button"
                className={`tc-item ${isNote ? "is-indigo" : "is-emerald"}`}
                onClick={onOpenNotes}
              >
                <span className="tc-item-ico">
                  {isNote ? <FileText size={13} /> : <CheckCircle2 size={13} />}
                </span>
                <span className="tc-item-copy">
                  <strong>{note.text || "Not"}</strong>
                  <em>{isNote ? "Not" : "Yapılacak"}</em>
                </span>
              </button>
            );
          })}

          {pendingCount === 0 && (
            <div className="tc-empty">{t("tray.empty")}</div>
          )}
        </div>
      </div>

      {/* Footer Quick Actions */}
      <div className="tc-footer">
        <button
          type="button"
          className="tc-foot-btn"
          onClick={() => openShell("notifications")}
        >
          <Bell size={13} />
          <span>{t("tray.notifications")}</span>
        </button>
        <button
          type="button"
          className="tc-foot-btn"
          onClick={() => openShell("quick-settings")}
        >
          <SlidersHorizontal size={13} />
          <span>{t("tray.quickSettings")}</span>
        </button>
      </div>
    </div>
  );
};
