import React, { useEffect, useState } from "react";
import { Check, LayoutDashboard, Palette, RotateCcw, ShieldCheck } from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import {
  THEME_PRESETS,
  applyThemePresetToSettings,
  detectActiveThemePreset,
} from "../../themes/themePresets";
import type { CommunityThemeManifest, DockSettings } from "../../types/dock";
import "./veliq-os.css";

interface OsThemeSwitcherPopoverProps {
  settings: DockSettings;
  onUpdateSettings: (next: DockSettings) => void;
  onClose: () => void;
}

export const OsThemeSwitcherPopover: React.FC<OsThemeSwitcherPopoverProps> = ({
  settings,
  onUpdateSettings,
}) => {
  const isTr = settings.language === "tr";
  const [communityThemes, setCommunityThemes] = useState<CommunityThemeManifest[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    dockBridge.listCommunityThemes().then(setCommunityThemes).catch(() => {});
  }, []);

  const syncIfEnabled = async (presetId: string, next: DockSettings) => {
    if (!next.veliqOsMode && !next.autoSyncGlobalTheme) return;
    setBusy(true);
    try {
      await dockBridge.syncGlobalThemes(presetId, {
        windowsAccent: next.syncWindowsAccent !== false,
        wallpaper: next.syncWallpaperTheme !== false,
        terminal: next.syncTerminalTheme !== false,
        editors: next.syncEditorTheme !== false,
        windhawkBridge: Boolean(next.syncWindhawkBridge),
      });
    } catch {
      // ignore
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="vos-shell" style={{ padding: 12, gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div className="vos-brand">
          <Palette size={14} style={{ color: "var(--q-accent)" }} />
          <span className="vos-brand-title">
            {isTr ? "CANLI OS TEMA DEĞİŞTİRİCİ" : "LIVE OS THEME SWITCHER"}
          </span>
        </div>
        {busy && <span className="vos-brand-pill">SYNC...</span>}
      </div>

      <div style={{ display: "flex", gap: 6 }}>
        {!settings.veliqOsMode ? (
          <button
            type="button"
            className="vos-icon-btn is-primary"
            style={{ flex: 1 }}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const updated = await dockBridge.activateVeliqOsMode({
                  themeId:
                    settings.activeCommunityTheme ||
                    detectActiveThemePreset(settings) ||
                    "tokyo-night",
                  hideDesktopIcons: true,
                  applyDebloat: true,
                });
                onUpdateSettings(updated);
              } finally {
                setBusy(false);
              }
            }}
          >
            <ShieldCheck size={12} />
            <span>{isTr ? "VELIQ OS Modunu Aç" : "Activate VELIQ OS"}</span>
          </button>
        ) : (
          <button
            type="button"
            className="vos-icon-btn"
            style={{ flex: 1 }}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const updated = await dockBridge.restoreWindowsMode();
                onUpdateSettings(updated);
              } finally {
                setBusy(false);
              }
            }}
          >
            <RotateCcw size={12} />
            <span>{isTr ? "Windows'a Dön" : "Restore Windows"}</span>
          </button>
        )}
        <button
          type="button"
          className={`vos-icon-btn ${settings.showDesktopHud ? "is-active" : ""}`}
          onClick={() =>
            onUpdateSettings({ ...settings, showDesktopHud: !settings.showDesktopHud })
          }
          title={isTr ? "Masaüstü HUD Widget" : "Desktop HUD Widget"}
        >
          <LayoutDashboard size={12} />
          <span>HUD</span>
        </button>
      </div>

      <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 6, flex: 1 }}>
        <span className="vfiles-side-label" style={{ padding: "2px 2px" }}>
          OMARCHY / COMMUNITY
        </span>
        {communityThemes.map((ct) => {
          const active = settings.activeCommunityTheme === ct.id;
          return (
            <button
              key={ct.id}
              type="button"
              className={`vos-app-row ${active ? "is-focused" : ""}`}
              onClick={() => {
                const next: DockSettings = {
                  ...settings,
                  studioSurface: "nocturne",
                  theme: "dark-glass",
                  accentColor: ct.accentHex,
                  activeCommunityTheme: ct.id,
                  matchWallpaperAccent: false,
                };
                onUpdateSettings(next);
                void syncIfEnabled(ct.id, next);
              }}
            >
              <span
                className="vos-app-badge"
                style={{
                  background: ct.bgHex,
                  border: `1.5px solid ${ct.accentHex}`,
                  color: ct.accentHex,
                }}
              >
                ◆
              </span>
              <span className="vos-app-copy" style={{ flex: 1 }}>
                <strong>{ct.name}</strong>
                <small>{ct.badge}</small>
              </span>
              {active && <Check size={13} style={{ color: "var(--q-accent)" }} />}
            </button>
          );
        })}

        <span className="vfiles-side-label" style={{ padding: "6px 2px 2px" }}>
          QUARZ HARDWARE
        </span>
        {THEME_PRESETS.map((p) => {
          const active = detectActiveThemePreset(settings) === p.id;
          return (
            <button
              key={p.id}
              type="button"
              className={`vos-app-row ${active ? "is-focused" : ""}`}
              onClick={() => {
                const next = applyThemePresetToSettings(settings, p.id);
                onUpdateSettings(next);
                void syncIfEnabled(p.id, next);
              }}
            >
              <span
                className="vos-app-badge"
                style={{
                  background: p.swatches[0],
                  border: `1.5px solid ${p.swatches[1]}`,
                  color: p.swatches[1],
                }}
              >
                ●
              </span>
              <span className="vos-app-copy" style={{ flex: 1 }}>
                <strong>{isTr ? p.trName : p.name}</strong>
                <small>{p.badge}</small>
              </span>
              {active && <Check size={13} style={{ color: "var(--q-accent)" }} />}
            </button>
          );
        })}
      </div>
    </div>
  );
};
