import React, { useEffect, useState } from "react";
import {
  Check,
  Image as ImageIcon,
  LayoutDashboard,
  Palette,
  RotateCcw,
  ShieldCheck,
  X,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import {
  THEME_PRESETS,
  applyThemePresetToSettings,
  detectActiveThemePreset,
} from "../../themes/themePresets";
import type { CommunityThemeManifest, DockSettings } from "../../types/dock";
import { getThemeWallpaperPreviewCss } from "./ThemeStudioPanel";
import "./veliq-os.css";

interface OsThemeSwitcherPopoverProps {
  settings: DockSettings;
  onUpdateSettings: (next: DockSettings) => void;
  onClose: () => void;
}

export const OsThemeSwitcherPopover: React.FC<OsThemeSwitcherPopoverProps> = ({
  settings,
  onUpdateSettings,
  onClose,
}) => {
  const isTr = settings.language === "tr";
  const [communityThemes, setCommunityThemes] = useState<CommunityThemeManifest[]>([]);
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    dockBridge.listCommunityThemes().then(setCommunityThemes).catch(() => {});
  }, []);

  const autoWallpaperOn = settings.syncWallpaperTheme !== false;

  const syncThemeAndWallpaper = async (presetId: string, next: DockSettings) => {
    const wantWallpaper = next.syncWallpaperTheme !== false;
    const fullSync = Boolean(next.veliqOsMode || next.autoSyncGlobalTheme);
    if (!wantWallpaper && !fullSync) return;
    setBusy(true);
    try {
      await dockBridge.syncGlobalThemes(presetId, {
        windowsAccent: fullSync && next.syncWindowsAccent !== false,
        wallpaper: wantWallpaper,
        terminal: fullSync && next.syncTerminalTheme !== false,
        editors: fullSync && next.syncEditorTheme !== false,
        windhawkBridge: fullSync && Boolean(next.syncWindhawkBridge),
        browser: fullSync && Boolean(next.syncBrowserTheme),
        starship: fullSync && Boolean(next.syncStarshipPrompt),
      });
    } catch {
      // ignore
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="vos-shell" style={{ padding: 12, gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <div className="vos-brand">
          <Palette size={14} style={{ color: "var(--q-accent)" }} />
          <span className="vos-brand-title">
            {isTr ? "TEMALAR" : "THEMES"}
          </span>
        </div>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
          {busy && <span className="vos-brand-pill">SYNC...</span>}
          <button
            type="button"
            className={`vos-icon-btn ${autoWallpaperOn ? "is-active" : ""}`}
            style={{ padding: "3px 7px", fontSize: 10 }}
            onClick={() =>
              onUpdateSettings({
                ...settings,
                syncWallpaperTheme: !autoWallpaperOn,
              })
            }
            title={
              isTr
                ? "Tema seçildiğinde 2.5K duvar kağıdını otomatik değiştir"
                : "Automatically switch 2.5K wallpaper when picking a theme"
            }
          >
            <ImageIcon size={11} />
            <span>{isTr ? "Oto BG" : "Auto BG"}</span>
          </button>
          <button
            type="button"
            className="vos-icon-btn"
            style={{ padding: "3px 5px" }}
            onClick={onClose}
            aria-label="Close"
          >
            <X size={11} />
          </button>
        </div>
      </div>

      {errMsg && <div className="vstudio-status-note">{errMsg}</div>}

      <div style={{ display: "flex", gap: 6 }}>
        {!settings.veliqOsMode ? (
          <button
            type="button"
            className="vos-icon-btn is-primary"
            style={{ flex: 1 }}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setErrMsg(null);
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
              } catch (err) {
                setErrMsg(err instanceof Error ? err.message : String(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            <ShieldCheck size={12} />
            <span>{isTr ? "Tam Masaüstü Modu" : "Desktop Mode"}</span>
          </button>
        ) : (
          <button
            type="button"
            className="vos-icon-btn"
            style={{ flex: 1 }}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setErrMsg(null);
              try {
                const updated = await dockBridge.restoreWindowsMode();
                onUpdateSettings(updated);
              } catch (err) {
                setErrMsg(err instanceof Error ? err.message : String(err));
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
          {isTr ? `TEMALAR (${communityThemes.length})` : `CURATED & COMMUNITY (${communityThemes.length})`}
        </span>
        {communityThemes.map((ct) => {
          const active = settings.activeCommunityTheme === ct.id;
          return (
            <button
              key={ct.id}
              type="button"
              disabled={busy}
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
                void syncThemeAndWallpaper(ct.id, next);
              }}
            >
              <span
                className="vos-theme-mini-bg"
                style={{
                  background: getThemeWallpaperPreviewCss(
                    ct.bgHex,
                    ct.accentHex,
                    ct.swatches[2] || ct.accentHex,
                    ct.wallpaperStyle
                  ),
                  borderColor: ct.accentHex,
                }}
              />
              <span className="vos-app-copy" style={{ flex: 1 }}>
                <strong>{ct.name}</strong>
                <small>
                  {ct.badge}
                  {!ct.builtIn ? ` · ${ct.author}` : ""}
                </small>
              </span>
              {active && <Check size={13} style={{ color: "var(--q-accent)" }} />}
            </button>
          );
        })}

        <span className="vfiles-side-label" style={{ padding: "6px 2px 2px" }}>
          {isTr ? "DONANIM" : "HARDWARE"}
        </span>
        {THEME_PRESETS.map((p) => {
          const active = detectActiveThemePreset(settings) === p.id;
          return (
            <button
              key={p.id}
              type="button"
              disabled={busy}
              className={`vos-app-row ${active ? "is-focused" : ""}`}
              onClick={() => {
                const next = applyThemePresetToSettings(settings, p.id);
                onUpdateSettings(next);
                void syncThemeAndWallpaper(p.id, next);
              }}
            >
              <span
                className="vos-theme-mini-bg"
                style={{
                  background: getThemeWallpaperPreviewCss(
                    p.swatches[0],
                    p.swatches[1],
                    p.swatches[2],
                    "minimal"
                  ),
                  borderColor: p.swatches[1],
                }}
              />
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
