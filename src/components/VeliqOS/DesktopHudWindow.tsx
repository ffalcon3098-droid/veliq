import React, { useEffect, useState } from "react";
import { FolderOpen, LayoutGrid, Terminal } from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import { useDockState } from "../../hooks/useDockState";
import { THEME_PRESETS, detectActiveThemePreset } from "../../themes/themePresets";
import "./veliq-os.css";

export const DesktopHudWindow: React.FC = () => {
  const { settings, telemetry, notes } = useDockState("topbar");
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const isTr = settings.language === "tr";
  const hhmm = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const dateStr = now.toLocaleDateString([], {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  const cpu = Math.round(telemetry.system.cpuPercent ?? 0);
  const ram = Math.round(telemetry.system.ramPercent ?? 0);
  const hasGpu = telemetry.system.gpuPercent !== null && telemetry.system.gpuPercent !== undefined;
  const gpu = hasGpu ? Math.round(telemetry.system.gpuPercent ?? 0) : 0;
  const openNotes = notes.filter((n) => !n.done).length;

  const themeBadge = (() => {
    if (settings.activeCommunityTheme) {
      return settings.activeCommunityTheme.replace(/-/g, " ").toUpperCase();
    }
    const preset = detectActiveThemePreset(settings);
    const found = THEME_PRESETS.find((p) => p.id === preset);
    return (found?.name ?? "QUARZ OBSIDIAN").toUpperCase();
  })();

  return (
    <div
      className="vhud-viewport"
      data-studio-surface="nocturne"
      data-dock-theme={settings.theme}
    >
      <div className="vhud-card">
        <div className="vhud-top-row">
          <span style={{ display: "inline-flex", alignItems: "center" }}>
            <i className="vhud-live-dot" aria-hidden="true" />
            {themeBadge}
          </span>
          <span>{openNotes} NOTES</span>
        </div>

        <div>
          <div className="vhud-clock">{hhmm}</div>
          <div className="vhud-date">{dateStr}</div>
        </div>

        <div className="vhud-meters">
          <div className="vhud-meter-row">
            <span style={{ color: "var(--q-text-muted)" }}>CPU</span>
            <div className="vhud-meter-track">
              <div className="vhud-meter-fill" style={{ width: `${Math.min(100, Math.max(2, cpu))}%` }} />
            </div>
            <span style={{ textAlign: "right" }}>{cpu}%</span>
          </div>
          <div className="vhud-meter-row">
            <span style={{ color: "var(--q-text-muted)" }}>RAM</span>
            <div className="vhud-meter-track">
              <div className="vhud-meter-fill" style={{ width: `${Math.min(100, Math.max(2, ram))}%` }} />
            </div>
            <span style={{ textAlign: "right" }}>{ram}%</span>
          </div>
          <div className="vhud-meter-row">
            <span style={{ color: "var(--q-text-muted)" }}>GPU</span>
            <div className="vhud-meter-track">
              <div className="vhud-meter-fill" style={{ width: `${hasGpu ? Math.min(100, Math.max(2, gpu)) : 0}%` }} />
            </div>
            <span style={{ textAlign: "right" }}>{hasGpu ? `${gpu}%` : "—"}</span>
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: "var(--q-text-dim)" }}>
          <span>{isTr ? "KISAYOL" : "TILING"}</span>
          <span>
            {settings.globalTilingHotkeys !== false
              ? "CTRL+ALT+ARROWS"
              : isTr
                ? "KAPALI"
                : "OFF"}
          </span>
        </div>

        <div className="vhud-actions">
          <button
            type="button"
            className="vhud-act-btn"
            onClick={() => void dockBridge.openPanel("os-launcher", null).catch(() => {})}
          >
            <LayoutGrid size={12} />
            <span>Menu</span>
          </button>
          <button
            type="button"
            className="vhud-act-btn"
            onClick={() => void dockBridge.openVeliqFilesWindow().catch(() => {})}
          >
            <FolderOpen size={12} />
            <span>Files</span>
          </button>
          <button
            type="button"
            className="vhud-act-btn"
            onClick={() => void dockBridge.launchInstalledApp("wt.exe").catch(() => {})}
          >
            <Terminal size={12} />
            <span>Term</span>
          </button>
        </div>
      </div>
    </div>
  );
};
