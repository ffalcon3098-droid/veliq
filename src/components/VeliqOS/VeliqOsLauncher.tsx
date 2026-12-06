import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AppWindow,
  Check,
  Cpu,
  FolderOpen,
  LayoutDashboard,
  Lock,
  Moon,
  Palette,
  Power,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Terminal,
  X,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import {
  THEME_PRESETS,
  applyThemePresetToSettings,
  detectActiveThemePreset,
} from "../../themes/themePresets";
import type {
  CommunityThemeManifest,
  DockSettings,
  InstalledAppEntry,
  WindhawkEngineStatus,
} from "../../types/dock";
import "./veliq-os.css";

interface VeliqOsLauncherProps {
  settings: DockSettings;
  onUpdateSettings: (next: DockSettings) => void;
  onOpenFiles: () => void;
  onOpenSettings: (category?: string) => void;
  onOpenLegacyWindowsStart: () => void;
  onClose: () => void;
}

type LauncherTab = "apps" | "themes" | "os" | "power";

export const VeliqOsLauncher: React.FC<VeliqOsLauncherProps> = ({
  settings,
  onUpdateSettings,
  onOpenFiles,
  onOpenSettings,
  onOpenLegacyWindowsStart,
  onClose,
}) => {
  const isTr = settings.language === "tr";
  const [tab, setTab] = useState<LauncherTab>("apps");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("all");
  const [apps, setApps] = useState<InstalledAppEntry[]>([]);
  const [communityThemes, setCommunityThemes] = useState<CommunityThemeManifest[]>([]);
  const [windhawk, setWindhawk] = useState<WindhawkEngineStatus | null>(null);
  const [focusedIdx, setFocusedIdx] = useState(0);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    searchRef.current?.focus();
    dockBridge.listInstalledApps().then(setApps).catch(() => {});
    dockBridge.listCommunityThemes().then(setCommunityThemes).catch(() => {});
    dockBridge.getWindhawkStatus().then(setWindhawk).catch(() => {});
  }, []);

  const filteredApps = useMemo(() => {
    const q = query.trim().toLowerCase();
    return apps.filter((a) => {
      if (category !== "all" && a.category !== category) return false;
      if (!q) return true;
      return a.name.toLowerCase().includes(q) || a.category.toLowerCase().includes(q);
    });
  }, [apps, query, category]);

  useEffect(() => {
    setFocusedIdx(0);
  }, [query, category, tab]);

  const activeThemeLabel = useMemo(() => {
    if (settings.activeCommunityTheme) {
      const m = communityThemes.find((t) => t.id === settings.activeCommunityTheme);
      return m?.name ?? settings.activeCommunityTheme;
    }
    const presetId = detectActiveThemePreset(settings);
    const p = THEME_PRESETS.find((x) => x.id === presetId);
    return p ? p.name : "Quarz Obsidian";
  }, [settings, communityThemes]);

  const applyCommunityThemeNow = async (ct: CommunityThemeManifest) => {
    const next: DockSettings = {
      ...settings,
      studioSurface: "nocturne",
      theme: "dark-glass",
      accentColor: ct.accentHex,
      activeCommunityTheme: ct.id,
      matchWallpaperAccent: false,
    };
    onUpdateSettings(next);
    if (next.veliqOsMode || next.autoSyncGlobalTheme) {
      setBusy(true);
      setBusyMsg(
        isTr
          ? `${ct.name} tüm masaüstüne uygulanıyor...`
          : `Applying ${ct.name} across desktop & apps...`
      );
      try {
        await dockBridge.syncGlobalThemes(ct.id, {
          windowsAccent: next.syncWindowsAccent !== false,
          wallpaper: next.syncWallpaperTheme !== false,
          terminal: next.syncTerminalTheme !== false,
          editors: next.syncEditorTheme !== false,
          windhawkBridge: Boolean(next.syncWindhawkBridge),
        });
        setBusyMsg(isTr ? `${ct.name} tüm sisteme uygulandı.` : `${ct.name} synced globally.`);
      } catch {
        setBusyMsg(null);
      } finally {
        setBusy(false);
      }
    }
  };

  const applyHardwareThemeNow = async (presetId: (typeof THEME_PRESETS)[number]["id"]) => {
    const next = applyThemePresetToSettings(settings, presetId);
    onUpdateSettings(next);
    if (next.veliqOsMode || next.autoSyncGlobalTheme) {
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
    }
  };

  const handleActivateVeliqOs = async (themeId?: string) => {
    setBusy(true);
    setBusyMsg(
      isTr
        ? "VELIQ OS Omarchy modu uygulanıyor (Duvar Kağıdı + DWM + Debloat + Masaüstü HUD)..."
        : "Activating VELIQ OS Omarchy Mode (Wallpaper + DWM + Debloat + Desktop HUD)..."
    );
    try {
      const targetTheme =
        themeId || settings.activeCommunityTheme || detectActiveThemePreset(settings) || "tokyo-night";
      const updated = await dockBridge.activateVeliqOsMode({
        themeId: targetTheme,
        hideDesktopIcons: true,
        applyDebloat: true,
      });
      onUpdateSettings(updated);
      setBusyMsg(
        isTr
          ? "VELIQ OS aktif! Tüm masaüstü tek temada birleşti."
          : "VELIQ OS is live! Entire desktop unified."
      );
    } catch (err) {
      setBusyMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreWindows = async () => {
    setBusy(true);
    setBusyMsg(isTr ? "Windows 11 varsayılanları geri yükleniyor..." : "Restoring Windows 11 defaults...");
    try {
      const updated = await dockBridge.restoreWindowsMode();
      onUpdateSettings(updated);
      setBusyMsg(isTr ? "Orijinal Windows 11 görünümüne dönüldü." : "Restored original Windows 11 defaults.");
    } catch (err) {
      setBusyMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLaunchApp = (entry: InstalledAppEntry) => {
    void dockBridge.launchInstalledApp(entry.path).catch(() => {});
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (tab !== "apps" || filteredApps.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setFocusedIdx((i) => Math.min(filteredApps.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setFocusedIdx((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = filteredApps[focusedIdx];
      if (target) handleLaunchApp(target);
    }
  };

  return (
    <div className="vos-shell" role="dialog" aria-label="VELIQ OS Launcher" onKeyDown={handleKeyDown}>
      <header className="vos-header">
        <div className="vos-brand">
          <span className="vos-diamond">◆</span>
          <span className="vos-brand-title">VELIQ OS</span>
          <span className="vos-brand-pill">{activeThemeLabel}</span>
        </div>

        <div className="vos-search-wrap">
          <Search size={13} />
          <input
            ref={searchRef}
            className="vos-search-input"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (tab !== "apps") setTab("apps");
            }}
            placeholder={
              isTr
                ? "Uygulama ara, Enter ile başlat..."
                : "Search installed apps, press Enter to launch..."
            }
          />
        </div>

        <button type="button" className="vos-icon-btn" onClick={onClose} title="Esc">
          <X size={13} />
        </button>
      </header>

      <div className="vos-launcher-body">
        <aside className="vos-rail">
          <button
            type="button"
            className={`vos-rail-btn ${tab === "apps" ? "is-active" : ""}`}
            onClick={() => setTab("apps")}
          >
            <AppWindow size={14} />
            <span>{isTr ? "Uygulamalar" : "Apps"}</span>
          </button>
          <button
            type="button"
            className={`vos-rail-btn ${tab === "themes" ? "is-active" : ""}`}
            onClick={() => setTab("themes")}
          >
            <Palette size={14} />
            <span>{isTr ? "OS Temaları" : "OS Themes"}</span>
          </button>
          <button
            type="button"
            className={`vos-rail-btn ${tab === "os" ? "is-active" : ""}`}
            onClick={() => setTab("os")}
          >
            <Cpu size={14} />
            <span>VELIQ OS</span>
          </button>
          <button
            type="button"
            className={`vos-rail-btn ${tab === "power" ? "is-active" : ""}`}
            onClick={() => setTab("power")}
          >
            <Power size={14} />
            <span>{isTr ? "Güç" : "Power"}</span>
          </button>

          <div className="vos-rail-sep" />

          <button type="button" className="vos-rail-btn" onClick={onOpenFiles}>
            <FolderOpen size={14} />
            <span>VELIQ Files</span>
          </button>
          <button
            type="button"
            className="vos-rail-btn"
            onClick={() => {
              void dockBridge.toggleAgentCenter(true).catch(() => {});
              onClose();
            }}
          >
            <Sparkles size={14} />
            <span>Agent Center</span>
          </button>

          <div className="vos-rail-footer">
            <button
              type="button"
              className="vos-rail-btn"
              onClick={() => onOpenSettings("os")}
            >
              <Settings size={14} />
              <span>{isTr ? "Ayarlar" : "Settings"}</span>
            </button>
          </div>
        </aside>

        <main className="vos-main">
          {busyMsg && <div className="q-set-notice">{busyMsg}</div>}

          {tab === "apps" && (
            <>
              {!settings.veliqOsMode && (
                <div className="vos-takeover-card">
                  <div className="vos-takeover-head">
                    <div>
                      <h3>
                        {isTr
                          ? "Tek Tıkla VELIQ OS (Omarchy Modu)"
                          : "1-Click VELIQ OS (Omarchy Mode)"}
                      </h3>
                      <p>
                        {isTr
                          ? "Duvar kağıdı, Windows 11 renkleri, masaüstü ikon temizliği, Desktop HUD, Terminal & Editörleri tek hamlede dönüştürür."
                          : "Unifies wallpaper, Windows 11 DWM accents, clean desktop, Desktop HUD, terminals & code editors in one click."}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="vos-icon-btn is-primary"
                      disabled={busy}
                      onClick={() => void handleActivateVeliqOs("tokyo-night")}
                    >
                      <ShieldCheck size={13} />
                      <span>{isTr ? "VELIQ OS Başlat" : "Activate OS"}</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="vos-quick-strip">
                <button type="button" className="vos-quick-tile" onClick={onOpenFiles}>
                  <FolderOpen size={15} />
                  <span>VELIQ Files</span>
                </button>
                <button
                  type="button"
                  className="vos-quick-tile"
                  onClick={() => {
                    void dockBridge.launchInstalledApp("wt.exe").catch(() => {});
                    onClose();
                  }}
                >
                  <Terminal size={15} />
                  <span>Terminal</span>
                </button>
                <button
                  type="button"
                  className="vos-quick-tile"
                  onClick={() => setTab("themes")}
                >
                  <Palette size={15} />
                  <span>{isTr ? "Temalar" : "Themes"}</span>
                </button>
                <button
                  type="button"
                  className="vos-quick-tile"
                  onClick={() => {
                    void dockBridge.openPanel("popover", "system").catch(() => {});
                  }}
                >
                  <Activity size={15} />
                  <span>{isTr ? "Sistem" : "Monitor"}</span>
                </button>
              </div>

              <div className="vos-filter-row">
                {(["all", "dev", "browser", "media", "system", "app"] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={`vos-chip ${category === cat ? "is-active" : ""}`}
                    onClick={() => setCategory(cat)}
                  >
                    {cat === "all"
                      ? isTr
                        ? `Tümü (${apps.length})`
                        : `All (${apps.length})`
                      : cat.toUpperCase()}
                  </button>
                ))}
              </div>

              <div className="vos-app-grid">
                {filteredApps.slice(0, 60).map((entry, idx) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={`vos-app-row ${idx === focusedIdx ? "is-focused" : ""}`}
                    onClick={() => handleLaunchApp(entry)}
                  >
                    <span className="vos-app-badge">
                      {entry.name.slice(0, 2).toUpperCase()}
                    </span>
                    <span className="vos-app-copy">
                      <strong>{entry.name}</strong>
                      <small>{entry.category}</small>
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}

          {tab === "themes" && (
            <>
              <div className="vos-filter-row" style={{ justifyContent: "space-between" }}>
                <span className="vfiles-side-label" style={{ padding: 0 }}>
                  {isTr
                    ? "Omarchy & Topluluk Temaları (Tıkla → Tüm Sistem Değişsin)"
                    : "Omarchy & Community Packs (Click → Sync Entire OS)"}
                </span>
                <button
                  type="button"
                  className="vos-icon-btn"
                  onClick={() => onOpenSettings("appearance")}
                >
                  <span>{isTr ? "JSON İçe Aktar" : "Import JSON"}</span>
                </button>
              </div>

              <div className="q-theme-gallery">
                {communityThemes.map((ct) => {
                  const isSelected = settings.activeCommunityTheme === ct.id;
                  return (
                    <button
                      key={ct.id}
                      type="button"
                      className={`q-theme-card ${isSelected ? "is-selected" : ""}`}
                      style={
                        {
                          "--preset-bg": ct.swatches[0],
                          "--preset-accent": ct.swatches[1],
                          "--preset-accent2": ct.swatches[2],
                        } as React.CSSProperties
                      }
                      onClick={() => void applyCommunityThemeNow(ct)}
                    >
                      <div className="q-theme-stage" style={{ background: ct.bgHex }}>
                        <span
                          className="q-mini-top"
                          style={{
                            background: ct.tokens.barBg,
                            border: ct.tokens.border,
                            color: ct.tokens.clockColor,
                          }}
                        >
                          <span>◆ VELIQ OS</span>
                          <span style={{ color: ct.tokens.textMuted }}>18:42</span>
                        </span>
                        <span
                          className="q-mini-dock"
                          style={{ background: ct.tokens.barBg, border: ct.tokens.border }}
                        >
                          <i />
                          <i />
                          <i />
                          <i />
                        </span>
                      </div>
                      <div className="q-theme-meta">
                        <div className="q-theme-head">
                          <strong>{ct.name}</strong>
                          <span className="q-theme-badge">{ct.badge}</span>
                        </div>
                        <small>{ct.tagline}</small>
                      </div>
                      {isSelected && (
                        <span className="vstudio-preset-check">
                          <Check size={10} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <span className="vfiles-side-label" style={{ padding: 0 }}>
                {isTr ? "Quarz Donanım Temaları" : "Quarz Hardware Themes"}
              </span>
              <div className="q-theme-gallery">
                {THEME_PRESETS.map((preset) => {
                  const isSelected = detectActiveThemePreset(settings) === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      data-preview-theme={preset.theme}
                      className={`q-theme-card ${isSelected ? "is-selected" : ""}`}
                      style={
                        {
                          "--preset-bg": preset.swatches[0],
                          "--preset-accent": preset.swatches[1],
                          "--preset-accent2": preset.swatches[2],
                        } as React.CSSProperties
                      }
                      onClick={() => void applyHardwareThemeNow(preset.id)}
                    >
                      <div className="q-theme-meta">
                        <div className="q-theme-head">
                          <strong>{isTr ? preset.trName : preset.name}</strong>
                          <span className="q-theme-badge">{preset.badge}</span>
                        </div>
                        <small>{isTr ? preset.trTagline : preset.tagline}</small>
                      </div>
                      {isSelected && (
                        <span className="vstudio-preset-check">
                          <Check size={10} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {tab === "os" && (
            <>
              <div className="vos-takeover-card">
                <div className="vos-takeover-head">
                  <div>
                    <h3>
                      {settings.veliqOsMode
                        ? isTr
                          ? "VELIQ OS Modu Aktif"
                          : "VELIQ OS Mode Active"
                        : isTr
                          ? "VELIQ OS Tam Masaüstü Dönüşümü"
                          : "VELIQ OS Full Desktop Takeover"}
                    </h3>
                    <p>
                      {isTr
                        ? "Linux Omarchy hissini Windows 11 üzerinde %100 geri alınabilir şekilde açar."
                        : "Transforms Windows 11 into a calm Omarchy-class developer OS — 100% reversible."}
                    </p>
                  </div>
                </div>

                <div className="vos-takeover-checklist">
                  <span className="vos-takeover-tag">✓ Win Key → VELIQ Start</span>
                  <span className="vos-takeover-tag">✓ Win+E → VELIQ Files</span>
                  <span className="vos-takeover-tag">✓ 2560×1440 Wallpaper</span>
                  <span className="vos-takeover-tag">✓ Win11 DWM + Colors</span>
                  <span className="vos-takeover-tag">✓ Hide Desktop Clutter</span>
                  <span className="vos-takeover-tag">✓ Desktop HUD + Debloat</span>
                </div>

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="vos-icon-btn is-primary"
                    disabled={busy}
                    onClick={() => void handleActivateVeliqOs()}
                  >
                    <ShieldCheck size={13} />
                    <span>
                      {settings.veliqOsMode
                        ? isTr
                          ? "Tüm Masaüstünü Yeniden Senkronla"
                          : "Re-Sync Full Desktop"
                        : isTr
                          ? "VELIQ OS Modunu Başlat"
                          : "Activate VELIQ OS Mode"}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="vos-icon-btn"
                    disabled={busy}
                    onClick={() => void handleRestoreWindows()}
                  >
                    <RotateCcw size={13} />
                    <span>{isTr ? "Windows 11'e Geri Dön" : "Restore Windows 11"}</span>
                  </button>
                </div>
              </div>

              <div className="vos-quick-strip" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                <button
                  type="button"
                  className="vos-quick-tile"
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      showDesktopHud: !settings.showDesktopHud,
                    })
                  }
                >
                  <LayoutDashboard size={15} />
                  <span>
                    {settings.showDesktopHud
                      ? isTr
                        ? "Masaüstü HUD: Açık"
                        : "Desktop HUD: On"
                      : isTr
                        ? "Masaüstü HUD: Kapalı"
                        : "Desktop HUD: Off"}
                  </span>
                </button>
                <button
                  type="button"
                  className="vos-quick-tile"
                  onClick={() => onOpenSettings("os")}
                >
                  <Cpu size={15} />
                  <span>{isTr ? "Debloat & Kısayol Ayarları" : "Debloat & Tiling Settings"}</span>
                </button>
              </div>

              <div className="vos-takeover-card" style={{ borderColor: "rgba(255,255,255,0.12)" }}>
                <div className="vos-takeover-head">
                  <div>
                    <h3>
                      {isTr
                        ? "Gerçek Windows Explorer & Başlat İçi (Windhawk XAML)"
                        : "Native Windows Explorer & Start Interiors (Windhawk XAML)"}
                    </h3>
                    <p>
                      {windhawk?.installed
                        ? isTr
                          ? "Windhawk kurulu! Aktif temayı gerçek Windows 11 klasör içlerine ve Başlat menüsüne anında bas."
                          : "Windhawk detected! Apply active theme live into Windows 11 File Explorer, Start Menu & Notifications."
                        : isTr
                          ? "Gerçek Windows 11 klasör içlerini (explorer.exe) ve Başlat menüsünü boyamak için resmi Windhawk motorunu tek tıkla kur."
                          : "Install the official open-source Windhawk engine via winget to style native explorer.exe & Start Menu XAML interiors."}
                    </p>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {!windhawk?.installed && (
                    <button
                      type="button"
                      className="vos-icon-btn is-primary"
                      onClick={async () => {
                        await dockBridge.installWindhawk();
                        setBusyMsg(
                          isTr
                            ? "Windhawk kurulum penceresi açıldı."
                            : "Launched Windhawk winget installer."
                        );
                      }}
                    >
                      <span>{isTr ? "Windhawk Kur (winget)" : "Install Windhawk"}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="vos-icon-btn"
                    onClick={() => void dockBridge.openWindhawkMods().catch(() => {})}
                  >
                    <span>{isTr ? "3 XAML Modunu Aç" : "Open 3 XAML Mods"}</span>
                  </button>
                  <button
                    type="button"
                    className={`vos-icon-btn ${windhawk?.installed ? "is-primary" : ""}`}
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        const preset =
                          settings.activeCommunityTheme ||
                          detectActiveThemePreset(settings) ||
                          "tokyo-night";
                        const msg = await dockBridge.applyWindhawkLiveTheme(preset);
                        setBusyMsg(msg);
                        dockBridge.getWindhawkStatus().then(setWindhawk).catch(() => {});
                      } catch (err) {
                        setBusyMsg(err instanceof Error ? err.message : String(err));
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    <span>{isTr ? "Explorer & Başlat'a Canlı Uygula (UAC)" : "Apply Live to Explorer & Start (UAC)"}</span>
                  </button>
                </div>
              </div>
            </>
          )}

          {tab === "power" && (
            <div className="vos-power-grid">
              <button
                type="button"
                className="vos-power-card"
                onClick={() => {
                  void dockBridge.runPowerAction("lock").catch(() => {});
                  onClose();
                }}
              >
                <Lock size={18} />
                <div>
                  <strong>{isTr ? "Ekranı Kilitle" : "Lock Screen"}</strong>
                  <div style={{ fontSize: 11, color: "var(--q-text-dim)" }}>Win + L</div>
                </div>
              </button>
              <button
                type="button"
                className="vos-power-card"
                onClick={() => {
                  void dockBridge.runPowerAction("sleep").catch(() => {});
                  onClose();
                }}
              >
                <Moon size={18} />
                <div>
                  <strong>{isTr ? "Uyku Modu" : "Suspend / Sleep"}</strong>
                  <div style={{ fontSize: 11, color: "var(--q-text-dim)" }}>S3 / Modern Standby</div>
                </div>
              </button>
              <button
                type="button"
                className="vos-power-card"
                onClick={() => {
                  void dockBridge.runPowerAction("restart").catch(() => {});
                  onClose();
                }}
              >
                <RotateCcw size={18} />
                <div>
                  <strong>{isTr ? "Yeniden Başlat" : "Restart"}</strong>
                  <div style={{ fontSize: 11, color: "var(--q-text-dim)" }}>shutdown /r</div>
                </div>
              </button>
              <button
                type="button"
                className="vos-power-card is-danger"
                onClick={() => {
                  void dockBridge.runPowerAction("shutdown").catch(() => {});
                  onClose();
                }}
              >
                <Power size={18} />
                <div>
                  <strong>{isTr ? "Bilgisayarı Kapat" : "Shut Down"}</strong>
                  <div style={{ fontSize: 11, color: "var(--q-text-dim)" }}>shutdown /s</div>
                </div>
              </button>
              <button
                type="button"
                className="vos-power-card"
                style={{ gridColumn: "1 / -1" }}
                onClick={() => {
                  onOpenLegacyWindowsStart();
                  onClose();
                }}
              >
                <AppWindow size={16} />
                <div>
                  <strong>{isTr ? "Klasik Windows Başlat Menüsünü Aç" : "Open Legacy Windows Start Menu"}</strong>
                  <div style={{ fontSize: 11, color: "var(--q-text-dim)" }}>
                    {isTr ? "İhtiyaç halinde standart Windows Başlat'a erişim" : "Fallback access to stock Windows Start"}
                  </div>
                </div>
              </button>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
