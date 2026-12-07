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
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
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
  AppGroup,
  CommunityThemeManifest,
  DockSettings,
  InstalledAppEntry,
  WindhawkEngineStatus,
} from "../../types/dock";
import { ThemeStudioPanel, getThemeWallpaperPreviewCss } from "./ThemeStudioPanel";
import "./veliq-os.css";

function evalQuickMath(expr: string): string | null {
  const cleaned = expr.trim().replace(/,/g, ".");
  if (!cleaned || !/^[0-9+\-*/().%\s]+$/.test(cleaned) || !/[+\-*/%]/.test(cleaned)) {
    return null;
  }
  try {
    let pos = 0;
    const ws = () => {
      while (pos < cleaned.length && cleaned[pos] === " ") pos++;
    };
    const parseExpr = (): number => {
      let v = parseTerm();
      while (true) {
        ws();
        if (cleaned[pos] === "+") { pos++; v += parseTerm(); }
        else if (cleaned[pos] === "-") { pos++; v -= parseTerm(); }
        else break;
      }
      return v;
    };
    const parseTerm = (): number => {
      let v = parseFactor();
      while (true) {
        ws();
        if (cleaned[pos] === "*") { pos++; v *= parseFactor(); }
        else if (cleaned[pos] === "/") { pos++; v /= parseFactor(); }
        else if (cleaned[pos] === "%") { pos++; v %= parseFactor(); }
        else break;
      }
      return v;
    };
    const parseFactor = (): number => {
      ws();
      if (cleaned[pos] === "(") {
        pos++;
        const v = parseExpr();
        ws();
        if (cleaned[pos] !== ")") throw new Error(")");
        pos++;
        return v;
      }
      if (cleaned[pos] === "-") { pos++; return -parseFactor(); }
      const start = pos;
      while (pos < cleaned.length && /[0-9.]/.test(cleaned[pos])) pos++;
      if (start === pos) throw new Error("nan");
      const n = Number(cleaned.slice(start, pos));
      if (!Number.isFinite(n)) throw new Error("nan");
      return n;
    };
    const res = parseExpr();
    ws();
    if (pos !== cleaned.length || !Number.isFinite(res)) return null;
    return Number.isInteger(res) ? String(res) : String(Number(res.toFixed(6)));
  } catch {
    return null;
  }
}

interface VeliqOsLauncherProps {
  settings: DockSettings;
  runningApps?: AppGroup[];
  onActivateRunningApp?: (group: AppGroup) => void;
  onUpdateSettings: (next: DockSettings) => void;
  onOpenFiles: () => void;
  onOpenSettings: (category?: string) => void;
  onOpenLegacyWindowsStart: () => void;
  onClose: () => void;
}

type LauncherTab = "apps" | "themes" | "os";

export const VeliqOsLauncher: React.FC<VeliqOsLauncherProps> = ({
  settings,
  runningApps = [],
  onActivateRunningApp,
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
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioSeed, setStudioSeed] = useState<CommunityThemeManifest | null>(null);
  const [confirmPower, setConfirmPower] = useState<"restart" | "shutdown" | null>(null);
  const powerTimerRef = useRef<number | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (powerTimerRef.current !== null) window.clearTimeout(powerTimerRef.current);
    };
  }, []);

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

  const featuredApps = useMemo(() => {
    return apps
      .filter((a) => a.iconDataUrl && (a.category === "dev" || a.category === "browser" || a.category === "media"))
      .slice(0, 5);
  }, [apps]);

  const activeRunning = useMemo(
    () => runningApps.filter((g) => g.windows.length > 0).slice(0, 6),
    [runningApps]
  );

  const mathResult = useMemo(() => evalQuickMath(query), [query]);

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
    const wantWallpaper = next.syncWallpaperTheme !== false;
    const fullSync = Boolean(next.veliqOsMode || next.autoSyncGlobalTheme);
    if (wantWallpaper || fullSync) {
      setBusy(true);
      setBusyMsg(
        isTr
          ? `${ct.name} + 2.5K duvar kağıdı uygulanıyor...`
          : `Applying ${ct.name} + 2.5K wallpaper...`
      );
      try {
        await dockBridge.syncGlobalThemes(ct.id, {
          windowsAccent: fullSync && next.syncWindowsAccent !== false,
          wallpaper: wantWallpaper,
          terminal: fullSync && next.syncTerminalTheme !== false,
          editors: fullSync && next.syncEditorTheme !== false,
          windhawkBridge: fullSync && Boolean(next.syncWindhawkBridge),
          browser: fullSync && Boolean(next.syncBrowserTheme),
          starship: fullSync && Boolean(next.syncStarshipPrompt),
        });
        setBusyMsg(
          isTr ? `${ct.name} ve duvar kağıdı güncellendi.` : `${ct.name} & wallpaper applied.`
        );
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
    const wantWallpaper = next.syncWallpaperTheme !== false;
    const fullSync = Boolean(next.veliqOsMode || next.autoSyncGlobalTheme);
    if (wantWallpaper || fullSync) {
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
    }
  };

  const handleActivateVeliqOs = async (themeId?: string) => {
    setBusy(true);
    setBusyMsg(
      isTr
        ? "Tam masaüstü modu uygulanıyor (Üst Bar + Duvar Kağıdı + Klasör İkonları + Debloat)..."
        : "Activating Full Desktop Mode (Top Bar + Wallpaper + Folder Icons + Debloat)..."
    );
    try {
      const targetTheme =
        themeId || settings.activeCommunityTheme || detectActiveThemePreset(settings) || "gruvbox-matte";
      const updated = await dockBridge.activateVeliqOsMode({
        themeId: targetTheme,
        hideDesktopIcons: true,
        applyDebloat: true,
      });
      onUpdateSettings(updated);
      setBusyMsg(
        isTr
          ? "Masaüstü modu aktif! Tema, duvar kağıdı ve klasör ikonları güncellendi."
          : "Desktop mode is live! Theme, wallpaper & folder icons unified."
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
    if (tab !== "apps") return;
    if (e.key === "Enter" && mathResult) {
      e.preventDefault();
      void navigator.clipboard.writeText(mathResult).catch(() => {});
      setBusyMsg(isTr ? `Sonuç kopyalandı: ${mathResult}` : `Copied result: ${mathResult}`);
      return;
    }
    const visibleCount = Math.min(filteredApps.length, 72);
    if (visibleCount === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setFocusedIdx((i) => Math.min(visibleCount - 1, i + 1));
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
    <div
      className="vos-shell"
      role="dialog"
      aria-label="VELIQ OS Start Menu"
      onKeyDown={handleKeyDown}
    >
      {/* Spotlight Omarchy Command Header */}
      <header className="vos-start-header">
        <div className="vos-brand">
          <span className="vos-diamond">◆</span>
        </div>

        <div className="vos-start-search">
          <Search size={15} />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (tab !== "apps") setTab("apps");
            }}
            placeholder={
              isTr
                ? "Uygulama ara veya Enter ile anında başlat..."
                : "Search applications, press Enter to launch..."
            }
          />
          <span className="vos-kbd-hint">ESC</span>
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
            <span>{isTr ? "Başlat" : "Applications"}</span>
          </button>
          <button
            type="button"
            className={`vos-rail-btn ${tab === "themes" ? "is-active" : ""}`}
            onClick={() => setTab("themes")}
          >
            <Palette size={14} />
            <span>{isTr ? "Temalar" : "Themes"}</span>
          </button>
          <button
            type="button"
            className={`vos-rail-btn ${tab === "os" ? "is-active" : ""}`}
            onClick={() => setTab("os")}
          >
            <Cpu size={14} />
            <span>{isTr ? "Masaüstü" : "Desktop"}</span>
          </button>

          <div className="vos-rail-sep" />

          <button type="button" className="vos-rail-btn" onClick={onOpenFiles}>
            <FolderOpen size={14} />
            <span>{isTr ? "Dosyalar" : "Files"}</span>
          </button>
          <button
            type="button"
            className="vos-rail-btn"
            onClick={() => {
              void dockBridge.launchInstalledApp("wt.exe").catch(() => {});
              onClose();
            }}
          >
            <Terminal size={14} />
            <span>Terminal</span>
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
          <button
            type="button"
            className="vos-rail-btn"
            onClick={() => {
              void dockBridge.openPanel("popover", "system").catch(() => {});
            }}
          >
            <Activity size={14} />
            <span>{isTr ? "Görevler" : "Monitor"}</span>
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
              {mathResult && (
                <button
                  type="button"
                  className="vos-calc-banner"
                  onClick={() => {
                    void navigator.clipboard.writeText(mathResult).catch(() => {});
                    setBusyMsg(isTr ? `Kopyalandı: ${mathResult}` : `Copied: ${mathResult}`);
                  }}
                >
                  <span style={{ color: "var(--q-text-muted)", fontFamily: "var(--q-font-mono)", fontSize: 12 }}>
                    {query.trim()} =
                  </span>
                  <strong style={{ color: "var(--q-accent)", fontFamily: "var(--q-font-mono)", fontSize: 20 }}>
                    {mathResult}
                  </strong>
                  <span className="vos-kbd-hint">{isTr ? "Enter → Kopyala" : "Enter → Copy"}</span>
                </button>
              )}

              {!query.trim() && activeRunning.length > 0 && (
                <>
                  <div className="vos-section-label">
                    <span>{isTr ? "Açık Pencereler" : "Running Now"}</span>
                    <span>{activeRunning.length}</span>
                  </div>
                  <div className="vos-running-strip">
                    {activeRunning.map((g) => (
                      <button
                        key={g.appKey}
                        type="button"
                        className="vos-running-pill"
                        onClick={() => onActivateRunningApp?.(g)}
                      >
                        <i className="vos-live-pip" aria-hidden="true" />
                        {g.iconDataUrl && (
                          <img src={g.iconDataUrl} alt="" width={16} height={16} draggable={false} />
                        )}
                        <span>{g.appName}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}

              {!query.trim() && (
                <>
                  <div className="vos-section-label">
                    <span>{isTr ? "Hızlı Başlat" : "Pinned & Quick Launch"}</span>
                    <span>{activeThemeLabel.toUpperCase()}</span>
                  </div>
                  <div className="vos-pinned-grid">
                    <button type="button" className="vos-pinned-tile" onClick={onOpenFiles}>
                      <FolderOpen size={26} style={{ color: "var(--q-accent)" }} />
                      <span>{isTr ? "Dosyalar" : "Files"}</span>
                    </button>
                    <button
                      type="button"
                      className="vos-pinned-tile"
                      onClick={() => {
                        void dockBridge.launchInstalledApp("wt.exe").catch(() => {});
                        onClose();
                      }}
                    >
                      <Terminal size={26} style={{ color: "var(--q-accent)" }} />
                      <span>Terminal</span>
                    </button>
                    <button
                      type="button"
                      className="vos-pinned-tile"
                      onClick={() => setTab("themes")}
                    >
                      <Palette size={26} style={{ color: "var(--q-accent)" }} />
                      <span>{isTr ? "Temalar" : "Themes"}</span>
                    </button>
                    <button
                      type="button"
                      className="vos-pinned-tile"
                      onClick={() => setTab("os")}
                    >
                      <Cpu size={26} style={{ color: "var(--q-accent)" }} />
                      <span>{isTr ? "Masaüstü" : "Desktop"}</span>
                    </button>
                    <button
                      type="button"
                      className="vos-pinned-tile"
                      onClick={() => onOpenSettings("general")}
                    >
                      <Settings size={26} style={{ color: "var(--q-accent)" }} />
                      <span>{isTr ? "Ayarlar" : "Settings"}</span>
                    </button>

                    {featuredApps.map((entry) => (
                      <button
                        key={`feat-${entry.id}`}
                        type="button"
                        className="vos-pinned-tile"
                        onClick={() => handleLaunchApp(entry)}
                      >
                        {entry.iconDataUrl ? (
                          <img src={entry.iconDataUrl} alt="" draggable={false} />
                        ) : (
                          <span className="vos-app-badge">
                            {entry.name.slice(0, 2).toUpperCase()}
                          </span>
                        )}
                        <span>{entry.name}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}

              <div className="vos-filter-row" style={{ justifyContent: "space-between" }}>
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
              </div>

              <div className="vos-app-grid-3">
                {filteredApps.slice(0, 72).map((entry, idx) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={`vos-app-row ${idx === focusedIdx ? "is-focused" : ""}`}
                    onClick={() => handleLaunchApp(entry)}
                  >
                    {entry.iconDataUrl ? (
                      <img
                        src={entry.iconDataUrl}
                        alt=""
                        className="vos-app-icon-img"
                        draggable={false}
                      />
                    ) : (
                      <span className="vos-app-badge">
                        {entry.name.slice(0, 2).toUpperCase()}
                      </span>
                    )}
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
                    ? `Temalar & Otomatik 2.5K Arka Plan (${communityThemes.length})`
                    : `Themes & Auto 2.5K Wallpapers (${communityThemes.length})`}
                </span>
                <div style={{ display: "inline-flex", gap: 6 }}>
                  <button
                    type="button"
                    className="vos-icon-btn"
                    onClick={() =>
                      dockBridge.listCommunityThemes().then(setCommunityThemes).catch(() => {})
                    }
                    title={isTr ? "Temalar klasörünü yenile" : "Reload themes folder"}
                  >
                    <RefreshCw size={11} />
                  </button>
                  <button
                    type="button"
                    className={`vos-icon-btn ${studioOpen ? "is-active" : "is-primary"}`}
                    onClick={() => {
                      setStudioSeed(null);
                      setStudioOpen((v) => !v);
                    }}
                  >
                    <Plus size={12} />
                    <span>{isTr ? "Tema Oluştur" : "Theme Studio"}</span>
                  </button>
                </div>
              </div>

              {studioOpen && (
                <ThemeStudioPanel
                  key={studioSeed?.id ?? "new"}
                  isTr={isTr}
                  seedTheme={studioSeed}
                  onClose={() => {
                    setStudioOpen(false);
                    setStudioSeed(null);
                  }}
                  onSaved={(saved) => {
                    setStudioOpen(false);
                    setStudioSeed(null);
                    dockBridge.listCommunityThemes().then(setCommunityThemes).catch(() => {});
                    void applyCommunityThemeNow(saved);
                  }}
                />
              )}

              <div className="q-theme-gallery">
                {communityThemes.map((ct) => {
                  const isSelected = settings.activeCommunityTheme === ct.id;
                  return (
                    <div
                      key={ct.id}
                      role="button"
                      tabIndex={0}
                      className={`q-theme-card ${isSelected ? "is-selected" : ""}`}
                      style={
                        {
                          "--preset-bg": ct.swatches[0],
                          "--preset-accent": ct.swatches[1],
                          "--preset-accent2": ct.swatches[2],
                        } as React.CSSProperties
                      }
                      onClick={() => void applyCommunityThemeNow(ct)}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          void applyCommunityThemeNow(ct);
                        }
                      }}
                    >
                      <button
                        type="button"
                        className="q-theme-remix-btn"
                        style={isSelected ? { right: 28 } : undefined}
                        title={isTr ? "Özelleştir / Remixle" : "Customize / Remix"}
                        onClick={(e) => {
                          e.stopPropagation();
                          setStudioSeed(ct);
                          setStudioOpen(true);
                        }}
                      >
                        <SlidersHorizontal size={10} />
                      </button>
                      <div
                        className="q-theme-stage"
                        style={{
                          background: getThemeWallpaperPreviewCss(
                            ct.bgHex,
                            ct.accentHex,
                            ct.swatches[2] || ct.accentHex,
                            ct.wallpaperStyle
                          ),
                        }}
                      >
                        <span
                          className="q-mini-top"
                          style={{
                            background: ct.tokens.barBg,
                            border: ct.tokens.border,
                            color: ct.tokens.clockColor,
                          }}
                        >
                          <span>◆</span>
                          <span style={{ color: ct.tokens.textMuted }}>22:44</span>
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
                    </div>
                  );
                })}
              </div>

              <span className="vfiles-side-label" style={{ padding: 0 }}>
                {isTr ? "Donanım Temaları" : "Hardware Themes"}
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
                      <div
                        className="q-theme-stage"
                        style={{
                          background: getThemeWallpaperPreviewCss(
                            preset.swatches[0],
                            preset.swatches[1],
                            preset.swatches[2],
                            "minimal"
                          ),
                        }}
                      />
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
                          ? "Masaüstü Modu Aktif"
                          : "Desktop Mode Active"
                        : isTr
                          ? "Tam Masaüstü Modu"
                          : "Full Desktop Mode"}
                    </h3>
                    <p>
                      {isTr
                        ? "Üst bar, duvar kağıdı, klasör ikonları, DWM renkleri ve Debloat — tek tıkla geri alınabilir."
                        : "Top bar, wallpaper, folder icons, Windows accents & Debloat — 1-click reversible."}
                    </p>
                  </div>
                </div>

                <div className="vos-takeover-checklist">
                  <span className="vos-takeover-tag">✓ Top Bar Reserve</span>
                  <span className="vos-takeover-tag">✓ Win Key Launcher</span>
                  <span className="vos-takeover-tag">✓ Themed Folder Icons</span>
                  <span className="vos-takeover-tag">✓ 2.5K Wallpaper + DWM</span>
                  <span className="vos-takeover-tag">✓ Desktop HUD + Debloat</span>
                </div>

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="vos-icon-btn is-primary"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        const updated = await dockBridge.activatePureOmarchyPreset(
                          settings.activeCommunityTheme || "tokyo-night"
                        );
                        onUpdateSettings(updated);
                        onClose();
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    <Sparkles size={13} />
                    <span>{isTr ? "Pure Omarchy (Windows'tan Kurtul)" : "Pure Omarchy Mode"}</span>
                  </button>
                  <button
                    type="button"
                    className="vos-icon-btn"
                    disabled={busy}
                    onClick={() => void handleActivateVeliqOs()}
                  >
                    <ShieldCheck size={13} />
                    <span>
                      {settings.veliqOsMode
                        ? isTr
                          ? "Yeniden Senkronla"
                          : "Re-Sync Desktop"
                        : isTr
                          ? "Aktif Et"
                          : "Activate"}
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
                      autoTiling: !settings.autoTiling,
                    })
                  }
                >
                  <SlidersHorizontal size={15} />
                  <span>
                    {settings.autoTiling
                      ? isTr
                        ? "BSP Oto-Döşeme: Açık"
                        : "BSP Auto-Tiling: On"
                      : isTr
                        ? "BSP Oto-Döşeme: Kapalı"
                        : "BSP Auto-Tiling: Off"}
                  </span>
                </button>
                <button
                  type="button"
                  className="vos-quick-tile"
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      minimalBarMode: !settings.minimalBarMode,
                    })
                  }
                >
                  <Sparkles size={15} />
                  <span>
                    {settings.minimalBarMode
                      ? isTr
                        ? "Minimal 30px Bar: Açık"
                        : "Minimal 30px Bar: On"
                      : isTr
                        ? "Minimal 30px Bar: Kapalı"
                        : "Minimal 30px Bar: Off"}
                  </span>
                </button>
                <button
                  type="button"
                  className="vos-quick-tile"
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      hideBottomDock: !settings.hideBottomDock,
                    })
                  }
                >
                  <AppWindow size={15} />
                  <span>
                    {settings.hideBottomDock
                      ? isTr
                        ? "Alt Dock: Gizli (Saf Tiling)"
                        : "Bottom Dock: Hidden"
                      : isTr
                        ? "Alt Dock: Görünür"
                        : "Bottom Dock: Visible"}
                  </span>
                </button>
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
              </div>

              <div className="vos-quick-strip" style={{ gridTemplateColumns: "1fr" }}>
                <button
                  type="button"
                  className="vos-quick-tile"
                  onClick={() => onOpenSettings("os")}
                >
                  <Cpu size={15} />
                  <span>
                    {isTr
                      ? "Dev Stack, Dotfiles, Debloat & Kısayol Ayarları"
                      : "Dev Stack, Dotfiles, Debloat & Tiling Settings"}
                  </span>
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
                          : "Install the official Windhawk engine via winget to style native explorer.exe & Start Menu XAML interiors."}
                    </p>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {!windhawk?.installed && (
                    <button
                      type="button"
                      className="vos-icon-btn is-primary"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await dockBridge.installWindhawk();
                          setBusyMsg(
                            isTr
                              ? "Windhawk kurulum penceresi açıldı."
                              : "Launched Windhawk winget installer."
                          );
                        } catch (err) {
                          setBusyMsg(err instanceof Error ? err.message : String(err));
                        } finally {
                          setBusy(false);
                        }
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
                          "gruvbox-matte";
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
                    <span>
                      {isTr
                        ? "Explorer & Başlat'a Canlı Uygula (UAC)"
                        : "Apply Live to Explorer & Start (UAC)"}
                    </span>
                  </button>
                </div>
              </div>
            </>
          )}
        </main>
      </div>

      {/* Persistent Omarchy Status & Power Footer */}
      <footer className="vos-start-footer">
        <div className="vos-user-chip">
          <span className="vos-user-avatar">◆</span>
          <span className="vos-brand-pill">{activeThemeLabel}</span>
        </div>

        <div className="vos-footer-power">
          <button
            type="button"
            className="vos-icon-btn"
            title={isTr ? "Klasik Windows Başlat" : "Legacy Windows Start"}
            onClick={() => {
              onOpenLegacyWindowsStart();
              onClose();
            }}
          >
            <AppWindow size={12} />
            <span>Win</span>
          </button>
          <button
            type="button"
            className="vos-icon-btn"
            title={isTr ? "Ekranı Kilitle" : "Lock"}
            onClick={() => {
              void dockBridge.runPowerAction("lock").catch(() => {});
              onClose();
            }}
          >
            <Lock size={12} />
          </button>
          <button
            type="button"
            className="vos-icon-btn"
            title={isTr ? "Uyku Modu" : "Sleep"}
            onClick={() => {
              void dockBridge.runPowerAction("sleep").catch(() => {});
              onClose();
            }}
          >
            <Moon size={12} />
          </button>
          <button
            type="button"
            className={`vos-icon-btn ${confirmPower === "restart" ? "is-primary" : ""}`}
            title={
              confirmPower === "restart"
                ? isTr
                  ? "Yeniden başlatmak için tekrar tıkla"
                  : "Click again to confirm restart"
                : isTr
                  ? "Yeniden Başlat"
                  : "Restart"
            }
            onClick={() => {
              if (confirmPower !== "restart") {
                setConfirmPower("restart");
                if (powerTimerRef.current !== null) window.clearTimeout(powerTimerRef.current);
                powerTimerRef.current = window.setTimeout(() => setConfirmPower(null), 3500);
                return;
              }
              setConfirmPower(null);
              void dockBridge.runPowerAction("restart").catch(() => {});
              onClose();
            }}
          >
            <RotateCcw size={12} />
            {confirmPower === "restart" && <span>{isTr ? "Emin?" : "Sure?"}</span>}
          </button>
          <button
            type="button"
            className={`vos-icon-btn ${confirmPower === "shutdown" ? "is-primary" : ""}`}
            title={
              confirmPower === "shutdown"
                ? isTr
                  ? "Kapatmak için tekrar tıkla"
                  : "Click again to confirm shut down"
                : isTr
                  ? "Bilgisayarı Kapat"
                  : "Shut Down"
            }
            onClick={() => {
              if (confirmPower !== "shutdown") {
                setConfirmPower("shutdown");
                if (powerTimerRef.current !== null) window.clearTimeout(powerTimerRef.current);
                powerTimerRef.current = window.setTimeout(() => setConfirmPower(null), 3500);
                return;
              }
              setConfirmPower(null);
              void dockBridge.runPowerAction("shutdown").catch(() => {});
              onClose();
            }}
          >
            <Power size={12} />
            {confirmPower === "shutdown" && <span>{isTr ? "Kapat?" : "Off?"}</span>}
          </button>
        </div>
      </footer>
    </div>
  );
};
