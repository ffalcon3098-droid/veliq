import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Monitor,
  Palette,
  Power,
  RefreshCw,
  X,
} from "lucide-react";
import type {
  DockLayoutStyle,
  DockMode,
  DockPosition,
  DockSettings as DockSettingsType,
  DockTheme,
  MonitorInfo,
  TaskbarStateInfo,
} from "../../types/dock";

interface DockSettingsProps {
  settings: DockSettingsType;
  monitors: MonitorInfo[];
  taskbarState: TaskbarStateInfo;
  compositionEnabled: boolean;
  onUpdate: (next: DockSettingsType) => void;
  onOpenTaskbarSettings: () => void;
  onRefresh: () => void;
  onClose: () => void;
  onQuit: () => void;
}

export const DockSettings: React.FC<DockSettingsProps> = ({
  settings,
  monitors,
  taskbarState,
  compositionEnabled,
  onUpdate,
  onOpenTaskbarSettings,
  onRefresh,
  onClose,
  onQuit,
}) => {
  const [iconDraft, setIconDraft] = useState(settings.iconSize);
  const [marginDraft, setMarginDraft] = useState(settings.bottomMargin);
  const sliderTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setIconDraft(settings.iconSize);
  }, [settings.iconSize]);

  useEffect(() => {
    setMarginDraft(settings.bottomMargin);
  }, [settings.bottomMargin]);

  useEffect(() => {
    return () => {
      if (sliderTimerRef.current !== null) {
        window.clearTimeout(sliderTimerRef.current);
      }
    };
  }, []);

  const updateField = <K extends keyof DockSettingsType>(
    key: K,
    value: DockSettingsType[K]
  ) => {
    onUpdate({ ...settings, [key]: value });
  };

  const scheduleSliderUpdate = (patch: Partial<DockSettingsType>) => {
    if (sliderTimerRef.current !== null) {
      window.clearTimeout(sliderTimerRef.current);
    }
    sliderTimerRef.current = window.setTimeout(() => {
      sliderTimerRef.current = null;
      onUpdate({ ...settings, ...patch });
    }, 90);
  };

  const toggleWidget = (widgetId: string) => {
    const exists = settings.enabledWidgets.includes(widgetId);
    const next = exists
      ? settings.enabledWidgets.filter((w) => w !== widgetId)
      : [...settings.enabledWidgets, widgetId];
    updateField("enabledWidgets", next);
  };

  return (
    <div className="settings-panel" role="dialog" aria-label="Dock Settings">
      <div className="settings-header">
        <span className="settings-title">Dock Settings</span>
        <div className="settings-header-actions">
          <button
            type="button"
            className="settings-icon-btn"
            onClick={onRefresh}
            title="Refresh windows & taskbar state"
          >
            <RefreshCw size={13} />
          </button>
          <button
            type="button"
            className="settings-icon-btn"
            onClick={onClose}
            title="Close settings"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      <div className="settings-grid">
        <div className="settings-mode-box">
          <span className="settings-section-label">Dock Mode</span>
          <div className="settings-mode-pills">
            <button
              type="button"
              className={`mode-pill ${
                settings.mode === "standard" ? "is-selected" : ""
              }`}
              onClick={() => updateField("mode", "standard" as DockMode)}
            >
              Standard Mode
            </button>
            <button
              type="button"
              className={`mode-pill ${
                settings.mode === "replacement" ? "is-selected" : ""
              }`}
              onClick={() => updateField("mode", "replacement" as DockMode)}
            >
              Taskbar Replacement
            </button>
          </div>

          {settings.mode === "replacement" && (
            <div className="replacement-guide">
              <div className="replacement-status-row">
                <span className="replacement-status-label">
                  Windows Taskbar:{" "}
                  <strong>
                    {taskbarState.windowsTaskbarAutoHide
                      ? "Auto-Hidden"
                      : "Visible"}
                  </strong>
                </span>
                {taskbarState.windowsTaskbarAutoHide && (
                  <CheckCircle2 size={14} className="status-ok-icon" />
                )}
              </div>

              {!taskbarState.windowsTaskbarAutoHide && (
                <button
                  type="button"
                  className="replacement-action-btn"
                  onClick={onOpenTaskbarSettings}
                >
                  <ExternalLink size={12} />
                  <span>Open Windows Taskbar Settings (Auto-hide)</span>
                </button>
              )}

              <label className="settings-toggle">
                <span>Reserve Workspace (AppBar)</span>
                <input
                  type="checkbox"
                  checked={settings.reserveWorkspace}
                  onChange={(e) =>
                    updateField("reserveWorkspace", e.target.checked)
                  }
                />
              </label>
            </div>
          )}
        </div>

        <div className="settings-mode-box">
          <span className="settings-section-label">Position & Layout</span>
          <div className="settings-mode-pills">
            <button
              type="button"
              className={`mode-pill ${
                settings.position === "bottom" ? "is-selected" : ""
              }`}
              onClick={() => updateField("position", "bottom" as DockPosition)}
            >
              Bottom Edge
            </button>
            <button
              type="button"
              className={`mode-pill ${
                settings.position === "top" ? "is-selected" : ""
              }`}
              onClick={() => updateField("position", "top" as DockPosition)}
            >
              Top Edge
            </button>
          </div>
          <div className="settings-mode-pills">
            <button
              type="button"
              className={`mode-pill ${
                settings.layoutStyle === "pill" ? "is-selected" : ""
              }`}
              onClick={() =>
                updateField("layoutStyle", "pill" as DockLayoutStyle)
              }
            >
              Floating Pill
            </button>
            <button
              type="button"
              className={`mode-pill ${
                settings.layoutStyle === "full-width" ? "is-selected" : ""
              }`}
              onClick={() =>
                updateField("layoutStyle", "full-width" as DockLayoutStyle)
              }
            >
              Full Width
            </button>
          </div>
        </div>

        <label className="settings-row">
          <span>Icon Size ({iconDraft}px)</span>
          <input
            type="range"
            min={32}
            max={64}
            value={iconDraft}
            onChange={(e) => {
              const v = Number(e.target.value);
              setIconDraft(v);
              scheduleSliderUpdate({ iconSize: v });
            }}
          />
        </label>

        <label className="settings-row">
          <span>Bottom Margin ({marginDraft}px)</span>
          <input
            type="range"
            min={0}
            max={48}
            value={marginDraft}
            onChange={(e) => {
              const v = Number(e.target.value);
              setMarginDraft(v);
              scheduleSliderUpdate({ bottomMargin: v });
            }}
          />
        </label>

        <label className="settings-row">
          <span className="settings-label-inline">
            <Palette size={13} /> Material & Theme
          </span>
          <select
            value={settings.theme}
            onChange={(e) => updateField("theme", e.target.value as DockTheme)}
          >
            <option value="dark-glass">Graphite Glass (Dark)</option>
            <option value="midnight-glass">Midnight Navy Glass</option>
            <option value="ios-glass">iOS Frosted Glass</option>
            <option value="light-glass">Light Frosted Glass</option>
            <option value="emerald-tint">Emerald Tint Glass</option>
            <option value="solid-dark">Solid Graphite (Opaque)</option>
          </select>
        </label>

        <label className="settings-row">
          <span className="settings-label-inline">
            <Monitor size={13} /> Display Monitor
          </span>
          <select
            value={settings.monitorIndex}
            disabled={settings.showOnAllMonitors && monitors.length > 1}
            onChange={(e) =>
              updateField("monitorIndex", Number(e.target.value))
            }
          >
            {monitors.map((m) => (
              <option key={m.index} value={m.index}>
                {m.isPrimary ? "Primary" : `Display ${m.index + 1}`} ({m.width}x
                {m.height} · {Math.round(m.scaleFactor * 100)}%)
              </option>
            ))}
          </select>
        </label>

        <label className="settings-toggle">
          <span>
            Translucent Glass{" "}
            {!compositionEnabled && settings.transparentMode
              ? "(Fallback Active)"
              : ""}
          </span>
          <input
            type="checkbox"
            checked={settings.transparentMode}
            onChange={(e) => updateField("transparentMode", e.target.checked)}
          />
        </label>

        <label className="settings-toggle">
          <span>Show on All Monitors</span>
          <input
            type="checkbox"
            checked={settings.showOnAllMonitors}
            onChange={(e) =>
              updateField("showOnAllMonitors", e.target.checked)
            }
          />
        </label>

        <label className="settings-toggle">
          <span>Show Start Button</span>
          <input
            type="checkbox"
            checked={settings.showStartButton}
            onChange={(e) => updateField("showStartButton", e.target.checked)}
          />
        </label>

        <label className="settings-toggle">
          <span>Smart Auto-Hide</span>
          <input
            type="checkbox"
            checked={settings.autoHide}
            onChange={(e) => updateField("autoHide", e.target.checked)}
          />
        </label>

        <label className="settings-toggle">
          <span>Hide on Fullscreen Apps</span>
          <input
            type="checkbox"
            checked={settings.hideOnFullscreen}
            onChange={(e) => updateField("hideOnFullscreen", e.target.checked)}
          />
        </label>

        <div className="settings-mode-box">
          <span className="settings-section-label">Dock Widgets</span>
          <label className="settings-toggle">
            <span>System Telemetry (CPU / RAM)</span>
            <input
              type="checkbox"
              checked={settings.enabledWidgets.includes("system")}
              onChange={() => toggleWidget("system")}
            />
          </label>
          <label className="settings-toggle">
            <span>Weather (Open-Meteo)</span>
            <input
              type="checkbox"
              checked={settings.enabledWidgets.includes("weather")}
              onChange={() => toggleWidget("weather")}
            />
          </label>
          <label className="settings-toggle">
            <span>GitHub Activity</span>
            <input
              type="checkbox"
              checked={settings.enabledWidgets.includes("github")}
              onChange={() => toggleWidget("github")}
            />
          </label>
          <label className="settings-toggle">
            <span>Media Controls</span>
            <input
              type="checkbox"
              checked={settings.enabledWidgets.includes("media")}
              onChange={() => toggleWidget("media")}
            />
          </label>
          <label className="settings-toggle">
            <span>Pomodoro Focus Timer</span>
            <input
              type="checkbox"
              checked={settings.enabledWidgets.includes("pomodoro")}
              onChange={() => toggleWidget("pomodoro")}
            />
          </label>
          <label className="settings-toggle">
            <span>Quick Notes</span>
            <input
              type="checkbox"
              checked={settings.enabledWidgets.includes("notes")}
              onChange={() => toggleWidget("notes")}
            />
          </label>
        </div>

        <label className="settings-toggle">
          <span>Start with Windows</span>
          <input
            type="checkbox"
            checked={settings.startWithWindows}
            onChange={(e) => updateField("startWithWindows", e.target.checked)}
          />
        </label>
      </div>

      <div className="settings-footer">
        <button type="button" className="settings-quit-btn" onClick={onQuit}>
          <Power size={13} /> Quit Dock
        </button>
      </div>
    </div>
  );
};
