import React from "react";
import { Monitor, Palette, Power, RefreshCw, X } from "lucide-react";
import type { DockSettings, DockTheme, MonitorInfo } from "../../types/dock";

interface SettingsPanelProps {
  settings: DockSettings;
  monitors: MonitorInfo[];
  compositionEnabled: boolean;
  onUpdate: (next: DockSettings) => void;
  onRefresh: () => void;
  onClose: () => void;
  onQuit: () => void;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  settings,
  monitors,
  compositionEnabled,
  onUpdate,
  onRefresh,
  onClose,
  onQuit,
}) => {
  const updateField = <K extends keyof DockSettings>(
    key: K,
    value: DockSettings[K]
  ) => {
    onUpdate({ ...settings, [key]: value });
  };

  return (
    <div className="settings-panel" role="dialog" aria-label="Dock Settings">
      <div className="settings-header">
        <span className="settings-title">Dock Settings (P1)</span>
        <div className="settings-header-actions">
          <button
            type="button"
            className="settings-icon-btn"
            onClick={onRefresh}
            title="Refresh windows"
          >
            <RefreshCw size={14} />
          </button>
          <button
            type="button"
            className="settings-icon-btn"
            onClick={onClose}
            title="Close settings"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="settings-grid">
        <label className="settings-row">
          <span>Icon Size ({settings.iconSize}px)</span>
          <input
            type="range"
            min={28}
            max={72}
            value={settings.iconSize}
            onChange={(e) => updateField("iconSize", Number(e.target.value))}
          />
        </label>

        <label className="settings-row">
          <span>Dock Max Width ({settings.maxWidth}px)</span>
          <input
            type="range"
            min={420}
            max={1600}
            step={20}
            value={settings.maxWidth}
            onChange={(e) => updateField("maxWidth", Number(e.target.value))}
          />
        </label>

        <label className="settings-row">
          <span>Bottom Margin ({settings.bottomMargin}px)</span>
          <input
            type="range"
            min={0}
            max={64}
            value={settings.bottomMargin}
            onChange={(e) =>
              updateField("bottomMargin", Number(e.target.value))
            }
          />
        </label>

        <label className="settings-row">
          <span className="settings-label-inline">
            <Palette size={13} /> Theme
          </span>
          <select
            value={settings.theme}
            onChange={(e) => updateField("theme", e.target.value as DockTheme)}
          >
            <option value="dark-glass">Dark Glass</option>
            <option value="light-glass">Light Glass</option>
            <option value="solid-dark">Solid Dark (Opaque)</option>
          </select>
        </label>

        <label className="settings-row">
          <span className="settings-label-inline">
            <Monitor size={13} /> Display Monitor
          </span>
          <select
            value={settings.monitorIndex}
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
            Transparent Glass{" "}
            {!compositionEnabled && settings.transparentMode
              ? "(DWM Fallback Active)"
              : ""}
          </span>
          <input
            type="checkbox"
            checked={settings.transparentMode}
            onChange={(e) => updateField("transparentMode", e.target.checked)}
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
