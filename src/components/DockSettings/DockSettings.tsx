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
import { WIDGET_REGISTRY } from "../../widgets/registry";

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
  const [gitRepoDraft, setGitRepoDraft] = useState(settings.trackedGitRepo);
  const [logFileDraft, setLogFileDraft] = useState(settings.trackedLogFile);
  const sliderTimerRef = useRef<number | null>(null);
  const pendingPatchRef = useRef<Partial<DockSettingsType>>({});

  useEffect(() => {
    setIconDraft(settings.iconSize);
  }, [settings.iconSize]);

  useEffect(() => {
    setMarginDraft(settings.bottomMargin);
  }, [settings.bottomMargin]);

  useEffect(() => {
    setGitRepoDraft(settings.trackedGitRepo);
  }, [settings.trackedGitRepo]);

  useEffect(() => {
    setLogFileDraft(settings.trackedLogFile);
  }, [settings.trackedLogFile]);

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
    onUpdate({ ...settings, ...pendingPatchRef.current, [key]: value });
    pendingPatchRef.current = {};
  };

  const scheduleSliderUpdate = (patch: Partial<DockSettingsType>) => {
    pendingPatchRef.current = { ...pendingPatchRef.current, ...patch };
    if (sliderTimerRef.current !== null) {
      window.clearTimeout(sliderTimerRef.current);
    }
    sliderTimerRef.current = window.setTimeout(() => {
      sliderTimerRef.current = null;
      const merged = pendingPatchRef.current;
      pendingPatchRef.current = {};
      onUpdate({ ...settings, ...merged });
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
        <span className="settings-title">veliq. Settings</span>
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
              Bottom
            </button>
            <button
              type="button"
              className={`mode-pill ${
                settings.position === "top" ? "is-selected" : ""
              }`}
              onClick={() => updateField("position", "top" as DockPosition)}
            >
              Top
            </button>
            <button
              type="button"
              className={`mode-pill ${
                settings.position === "left" ? "is-selected" : ""
              }`}
              onClick={() => updateField("position", "left" as DockPosition)}
            >
              Left
            </button>
            <button
              type="button"
              className={`mode-pill ${
                settings.position === "right" ? "is-selected" : ""
              }`}
              onClick={() => updateField("position", "right" as DockPosition)}
            >
              Right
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

        <div className="settings-mode-box">
          <span className="settings-section-label">
            <Palette size={12} /> Dock Architecture & Theme
          </span>
          <div className="theme-arch-grid">
            {(
              [
                {
                  id: "split-islands",
                  title: "Split Islands",
                  sub: "3 yüzen modül + temiz HUD",
                },
                {
                  id: "monolith-hud",
                  title: "Monolith Blade",
                  sub: "Keskin hatlı endüstriyel HUD",
                },
                {
                  id: "kinetic-shelf",
                  title: "Kinetic Shelf",
                  sub: "2.5D üste taşan raf & kartlar",
                },
                {
                  id: "editorial-mono",
                  title: "Editorial Quiet",
                  sub: "Sessiz monokrom & ince çizgi",
                },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                className={`theme-arch-card ${
                  settings.theme === item.id ? "is-selected" : ""
                }`}
                data-arch={item.id}
                onClick={() => updateField("theme", item.id as DockTheme)}
              >
                <span className="theme-arch-preview" aria-hidden="true">
                  <span className="arch-p1" />
                  <span className="arch-p2" />
                  <span className="arch-p3" />
                </span>
                <span className="theme-arch-title">{item.title}</span>
                <span className="theme-arch-sub">{item.sub}</span>
              </button>
            ))}
          </div>

          <label className="settings-row">
            <span className="settings-label-inline">Classic Material Presets</span>
            <select
              value={
                [
                  "dark-glass",
                  "midnight-glass",
                  "ios-glass",
                  "light-glass",
                  "emerald-tint",
                  "solid-dark",
                ].includes(settings.theme)
                  ? settings.theme
                  : ""
              }
              onChange={(e) => {
                if (e.target.value) {
                  updateField("theme", e.target.value as DockTheme);
                }
              }}
            >
              <option value="" disabled>
                — Signature Architecture Active —
              </option>
              <option value="dark-glass">Graphite Glass (Dark)</option>
              <option value="midnight-glass">Midnight Navy Glass</option>
              <option value="ios-glass">iOS Frosted Glass</option>
              <option value="light-glass">Light Frosted Glass</option>
              <option value="emerald-tint">Emerald Tint Glass</option>
              <option value="solid-dark">Solid Graphite (Opaque)</option>
            </select>
          </label>
        </div>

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
          {WIDGET_REGISTRY.map((w) => (
            <label key={w.id} className="settings-toggle" title={w.description}>
              <span>{w.label}</span>
              <input
                type="checkbox"
                checked={settings.enabledWidgets.includes(w.id)}
                onChange={() => toggleWidget(w.id)}
              />
            </label>
          ))}
        </div>

        <div className="settings-mode-box">
          <span className="settings-section-label">Agent Center & Edge Panel</span>
          <label className="settings-field">
            <span>Edge Panel Side</span>
            <select
              className="settings-select"
              value={settings.edgePanelSide}
              onChange={(e) =>
                updateField(
                  "edgePanelSide",
                  e.target.value as "right" | "left"
                )
              }
            >
              <option value="right">Right Edge</option>
              <option value="left">Left Edge</option>
            </select>
          </label>
          <label className="settings-toggle">
            <span>Keep Edge Panel Always on Top</span>
            <input
              type="checkbox"
              checked={settings.edgePanelPinned}
              onChange={(e) => updateField("edgePanelPinned", e.target.checked)}
            />
          </label>
          <label className="settings-field">
            <span>Tracked Git Workspace</span>
            <input
              type="text"
              className="settings-input"
              placeholder="Auto (latest agent project)"
              value={gitRepoDraft}
              onChange={(e) => setGitRepoDraft(e.target.value)}
              onBlur={() => {
                if (gitRepoDraft !== settings.trackedGitRepo) {
                  updateField("trackedGitRepo", gitRepoDraft);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  updateField("trackedGitRepo", gitRepoDraft);
                }
              }}
            />
          </label>
          <label className="settings-field">
            <span>Tracked Log File</span>
            <input
              type="text"
              className="settings-input"
              placeholder="Auto (veliq dock.log)"
              value={logFileDraft}
              onChange={(e) => setLogFileDraft(e.target.value)}
              onBlur={() => {
                if (logFileDraft !== settings.trackedLogFile) {
                  updateField("trackedLogFile", logFileDraft);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  updateField("trackedLogFile", logFileDraft);
                }
              }}
            />
          </label>
        </div>

        <div className="settings-mode-box">
          <span className="settings-section-label">Mobile & Tablet Companion Host</span>
          <label className="settings-toggle">
            <span>Enable HTTPS/WSS Companion Host</span>
            <input
              type="checkbox"
              checked={settings.companionEnabled}
              onChange={(e) => updateField("companionEnabled", e.target.checked)}
            />
          </label>
          <label className="settings-toggle">
            <span>Allow Local Wi-Fi / LAN Connections</span>
            <input
              type="checkbox"
              checked={settings.companionLanAccess}
              onChange={(e) =>
                updateField("companionLanAccess", e.target.checked)
              }
            />
          </label>
          <label className="settings-toggle">
            <span>Advertise mDNS (_veliq._tcp.local)</span>
            <input
              type="checkbox"
              checked={settings.companionMdnsEnabled}
              onChange={(e) =>
                updateField("companionMdnsEnabled", e.target.checked)
              }
            />
          </label>
          <label
            className="settings-toggle"
            title="Telefon/tablet bağlıyken masaüstü widget'larını Companion'a devredip dock'u ultra-sade tutar"
          >
            <span>Offload Dock Widgets when Online</span>
            <input
              type="checkbox"
              checked={Boolean(settings.companionOffload)}
              onChange={(e) =>
                updateField("companionOffload", e.target.checked)
              }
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
          <Power size={13} /> Quit veliq.
        </button>
      </div>
    </div>
  );
};
