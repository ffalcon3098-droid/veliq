import React, { useEffect, useMemo, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { relaunch } from "@tauri-apps/plugin-process";
import { check } from "@tauri-apps/plugin-updater";
import {
  Check,
  Cpu,
  ExternalLink,
  FolderOpen,
  Info,
  Palette,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import { DEFAULT_SETTINGS } from "../../hooks/useDockState";
import {
  THEME_PRESETS,
  applyThemePresetToSettings,
  detectActiveThemePreset,
} from "../../themes/themePresets";
import type {
  AppGroup,
  CommunityThemeManifest,
  DebloatSnapshot,
  DevStackTool,
  DockPosition,
  DockSettings as DockSettingsType,
  GlobalThemeStatus,
  MonitorInfo,
  TaskbarStateInfo,
  WindhawkEngineStatus,
} from "../../types/dock";
import {
  ThemeStudioPanel,
  getThemeWallpaperPreviewCss,
} from "../VeliqOS/ThemeStudioPanel";

type SettingsTab = "general" | "appearance" | "os" | "ai" | "system";

const SAMPLE_COMMUNITY_THEME_JSON = JSON.stringify(
  {
    id: "rose-pine-moon",
    name: "Rose Pine Moon",
    author: "You",
    version: "1.0.0",
    badge: "CUSTOM",
    tagline: "Velvet twilight slate · rose gold & muted iris",
    swatches: ["#232136", "#EA9A97", "#C4A7E7"],
    dwmRgb: [196, 134, 152],
    tokens: {
      barBg: "linear-gradient(180deg, rgba(35, 33, 54, 0.96) 0%, rgba(25, 23, 36, 0.99) 100%)",
      surfaceBg: "linear-gradient(180deg, rgba(31, 29, 46, 0.98) 0%, rgba(22, 20, 34, 0.99) 100%)",
      surfaceElevated: "rgba(234, 154, 151, 0.06)",
      border: "1px solid rgba(234, 154, 151, 0.22)",
      text: "#E0DEF4",
      textMuted: "rgba(224, 222, 244, 0.64)",
      accent: "#EA9A97",
      clockColor: "#EA9A97",
      barRadius: 16,
      surfaceRadius: 16,
      topbarRadius: 999,
    },
    bgHex: "#191724",
    bgElevatedHex: "#232136",
    borderHex: "#393552",
    fgHex: "#E0DEF4",
    accentHex: "#EA9A97",
    accentFgHex: "#191724",
  },
  null,
  2
);

interface DockSettingsProps {
  settings: DockSettingsType;
  requestedCategory?: string | null;
  monitors: MonitorInfo[];
  taskbarState: TaskbarStateInfo;
  compositionEnabled: boolean;
  apps: AppGroup[];
  onTogglePin: (group: AppGroup) => void;
  onUpdate: (next: DockSettingsType) => void;
  onOpenTaskbarSettings: () => void;
  onRefresh: () => void;
  onClose: () => void;
  onQuit: () => void;
}

const SwitchRow: React.FC<{
  title: string;
  subtitle?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}> = ({ title, subtitle, checked, onChange }) => (
  <div className="q-set-row">
    <div className="q-set-row-copy">
      <strong>{title}</strong>
      {subtitle && <small>{subtitle}</small>}
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={`q-set-switch ${checked ? "is-on" : ""}`}
      onClick={() => onChange(!checked)}
    />
  </div>
);

export const DockSettings: React.FC<DockSettingsProps> = ({
  settings,
  requestedCategory,
  monitors,
  taskbarState,
  apps,
  onTogglePin,
  onUpdate,
  onOpenTaskbarSettings,
  onRefresh,
  onClose,
  onQuit,
}) => {
  const isTr = settings.language === "tr";
  const [tab, setTab] = useState<SettingsTab>(() => {
    if (requestedCategory === "appearance") return "appearance";
    if (requestedCategory === "os") return "os";
    if (requestedCategory === "ai") return "ai";
    if (requestedCategory === "system") return "system";
    return "general";
  });

  useEffect(() => {
    if (
      requestedCategory === "general" ||
      requestedCategory === "appearance" ||
      requestedCategory === "os" ||
      requestedCategory === "ai" ||
      requestedCategory === "system"
    ) {
      setTab(requestedCategory);
    }
  }, [requestedCategory]);
  const [appVersion, setAppVersion] = useState("0.4.x");
  const [cityDraft, setCityDraft] = useState(settings.weatherCity || "Istanbul");
  const [updateMsg, setUpdateMsg] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [themeSyncMsg, setThemeSyncMsg] = useState<string | null>(null);
  const [themeSyncBusy, setThemeSyncBusy] = useState(false);
  const [globalThemeStatus, setGlobalThemeStatus] = useState<GlobalThemeStatus | null>(null);
  const [communityThemes, setCommunityThemes] = useState<CommunityThemeManifest[]>([]);
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioSeed, setStudioSeed] = useState<CommunityThemeManifest | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importJsonDraft, setImportJsonDraft] = useState("");
  const [communityMsg, setCommunityMsg] = useState<string | null>(null);
  const [debloat, setDebloat] = useState<DebloatSnapshot | null>(null);
  const [debloatBusy, setDebloatBusy] = useState(false);
  const [debloatMsg, setDebloatMsg] = useState<string | null>(null);
  const [desktopModeMsg, setDesktopModeMsg] = useState<string | null>(null);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [windhawk, setWindhawk] = useState<WindhawkEngineStatus | null>(null);
  const [windhawkBusy, setWindhawkBusy] = useState(false);
  const [windhawkMsg, setWindhawkMsg] = useState<string | null>(null);
  const [devStack, setDevStack] = useState<DevStackTool[]>([]);
  const [devStackBusy, setDevStackBusy] = useState(false);
  const [devStackMsg, setDevStackMsg] = useState<string | null>(null);
  const [dotfilesDraft, setDotfilesDraft] = useState("");
  const [dotfilesImportOpen, setDotfilesImportOpen] = useState(false);
  const [dotfilesMsg, setDotfilesMsg] = useState<string | null>(null);

  const refreshDevStack = () => {
    dockBridge
      .listDevStackTools()
      .then(setDevStack)
      .catch(() => {});
  };

  const refreshGlobalThemeStatus = () => {
    dockBridge
      .getGlobalThemeStatus()
      .then((st) => setGlobalThemeStatus(st))
      .catch(() => {});
  };

  const refreshCommunityThemes = () => {
    dockBridge
      .listCommunityThemes()
      .then((list) => setCommunityThemes(list))
      .catch(() => {});
  };

  const refreshDebloatStatus = () => {
    dockBridge
      .getDebloatStatus()
      .then((snap) => setDebloat(snap))
      .catch(() => {});
  };

  const refreshWindhawkStatus = () => {
    dockBridge
      .getWindhawkStatus()
      .then((st) => setWindhawk(st))
      .catch(() => {});
  };

  useEffect(() => {
    if (tab === "appearance") {
      refreshGlobalThemeStatus();
      refreshCommunityThemes();
    } else if (tab === "os") {
      refreshDebloatStatus();
      refreshWindhawkStatus();
      refreshDevStack();
    }
  }, [tab]);

  const runGlobalThemeSync = async (
    presetId: string,
    targetSettings: DockSettingsType = settings
  ) => {
    const opts = {
      windowsAccent: Boolean(targetSettings.syncWindowsAccent),
      wallpaper: Boolean(targetSettings.syncWallpaperTheme),
      terminal: Boolean(targetSettings.syncTerminalTheme),
      editors: Boolean(targetSettings.syncEditorTheme),
      windhawkBridge: Boolean(targetSettings.syncWindhawkBridge),
      browser: Boolean(targetSettings.syncBrowserTheme),
      starship: Boolean(targetSettings.syncStarshipPrompt),
    };
    if (
      !opts.windowsAccent &&
      !opts.wallpaper &&
      !opts.terminal &&
      !opts.editors &&
      !opts.windhawkBridge &&
      !opts.browser &&
      !opts.starship
    ) {
      return;
    }
    setThemeSyncBusy(true);
    try {
      const rep = await dockBridge.syncGlobalThemes(presetId, opts);
      setThemeSyncMsg(rep.message);
      refreshGlobalThemeStatus();
    } catch (err) {
      setThemeSyncMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setThemeSyncBusy(false);
    }
  };

  const autoSyncThemeOnPick = (
    presetId: string,
    targetSettings: DockSettingsType
  ) => {
    const wantWallpaper = targetSettings.syncWallpaperTheme !== false;
    const fullSync = Boolean(
      targetSettings.autoSyncGlobalTheme || targetSettings.veliqOsMode
    );
    if (!wantWallpaper && !fullSync) return;
    setThemeSyncBusy(true);
    void dockBridge
      .syncGlobalThemes(presetId, {
        windowsAccent: fullSync && targetSettings.syncWindowsAccent !== false,
        wallpaper: wantWallpaper,
        terminal: fullSync && targetSettings.syncTerminalTheme !== false,
        editors: fullSync && targetSettings.syncEditorTheme !== false,
        windhawkBridge: fullSync && Boolean(targetSettings.syncWindhawkBridge),
        browser: fullSync && Boolean(targetSettings.syncBrowserTheme),
        starship: fullSync && Boolean(targetSettings.syncStarshipPrompt),
      })
      .then((rep) => {
        setThemeSyncMsg(rep.message);
        refreshGlobalThemeStatus();
      })
      .catch((err) => {
        setThemeSyncMsg(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        setThemeSyncBusy(false);
      });
  };

  const handleImportCommunityTheme = async () => {
    if (!importJsonDraft.trim()) return;
    try {
      const imported = await dockBridge.importCommunityTheme(importJsonDraft);
      setCommunityMsg(
        isTr
          ? `"${imported.name}" topluluk teması yüklendi ve aktif edildi.`
          : `Installed & activated community theme "${imported.name}".`
      );
      setImportJsonDraft("");
      setImportOpen(false);
      refreshCommunityThemes();
      const next: DockSettingsType = {
        ...settings,
        studioSurface: "nocturne",
        theme: "dark-glass",
        accentColor: imported.accentHex,
        activeCommunityTheme: imported.id,
        matchWallpaperAccent: false,
      };
      onUpdate(next);
      autoSyncThemeOnPick(imported.id, next);
    } catch (err) {
      setCommunityMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteCommunityTheme = async (id: string) => {
    try {
      await dockBridge.deleteCommunityTheme(id);
      if (settings.activeCommunityTheme === id) {
        onUpdate({ ...settings, activeCommunityTheme: null });
      }
      refreshCommunityThemes();
      setCommunityMsg(isTr ? "Özel tema silindi." : "Custom theme removed.");
    } catch (err) {
      setCommunityMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggleDebloat = async (id: string, enabled: boolean) => {
    setDebloatBusy(true);
    try {
      const snap = await dockBridge.setDebloatTweak(id, enabled);
      setDebloat(snap);
      if (snap.message) setDebloatMsg(snap.message);
    } catch (err) {
      setDebloatMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setDebloatBusy(false);
    }
  };

  const handleApplyDevDebloatProfile = async () => {
    setDebloatBusy(true);
    try {
      const snap = await dockBridge.applyDevDebloatProfile();
      setDebloat(snap);
      setDebloatMsg(
        snap.message ??
          (isTr
            ? "VELIQ Dev-Debloat profili uygulandı (orijinal ayarlar yedeklendi)."
            : "Applied VELIQ Dev-Debloat profile (original defaults backed up).")
      );
    } catch (err) {
      setDebloatMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setDebloatBusy(false);
    }
  };

  const handleRestoreDebloatDefaults = async () => {
    setDebloatBusy(true);
    try {
      const snap = await dockBridge.restoreAllDebloatDefaults();
      setDebloat(snap);
      setDebloatMsg(
        snap.message ??
          (isTr
            ? "Tüm Windows 11 varsayılanları geri yüklendi."
            : "Restored all original Windows 11 defaults.")
      );
    } catch (err) {
      setDebloatMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setDebloatBusy(false);
    }
  };

  const handleRestoreGlobalThemes = async () => {
    setThemeSyncBusy(true);
    try {
      const rep = await dockBridge.restoreGlobalThemes();
      setThemeSyncMsg(rep.message);
      refreshGlobalThemeStatus();
    } catch (err) {
      setThemeSyncMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setThemeSyncBusy(false);
    }
  };

  useEffect(() => {
    setCityDraft(settings.weatherCity || "Istanbul");
  }, [settings.weatherCity]);

  useEffect(() => {
    getVersion()
      .then((v) => setAppVersion(v))
      .catch(() => {});
  }, []);

  const updateField = <K extends keyof DockSettingsType>(
    key: K,
    value: DockSettingsType[K]
  ) => {
    onUpdate({ ...settings, [key]: value });
  };

  const pinnedApps = useMemo(
    () => apps.filter((a) => a.isPinned),
    [apps]
  );

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    setUpdateMsg(isTr ? "Güncelleme kontrol ediliyor..." : "Checking for updates...");
    try {
      const update = await check();
      if (!update) {
        setUpdateMsg(isTr ? "En güncel sürümü kullanıyorsun." : "You are on the latest version.");
      } else {
        setUpdateMsg(
          isTr
            ? `v${update.version} indiriliyor ve kuruluyor...`
            : `Downloading & installing v${update.version}...`
        );
        await update.downloadAndInstall();
        await relaunch();
      }
    } catch (err) {
      setUpdateMsg(
        err instanceof Error
          ? err.message
          : isTr
          ? "Güncelleme kontrolü başarısız."
          : "Update check failed."
      );
    } finally {
      setCheckingUpdate(false);
    }
  };

  return (
    <div className="q-settings-shell" role="dialog" aria-label="VELIQ Settings">
      <header className="q-set-head">
        <div className="q-set-brand">
          <strong>veliq · Quarz</strong>
          <span>v{appVersion}</span>
        </div>
        <button
          type="button"
          className="q-ac-icon-btn"
          onClick={onClose}
          title={isTr ? "Kapat (Esc)" : "Close (Esc)"}
        >
          <X size={14} />
        </button>
      </header>

      <div className="q-set-body">
        <nav className="q-set-nav" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "general"}
            className={`q-set-nav-btn ${tab === "general" ? "is-active" : ""}`}
            onClick={() => setTab("general")}
          >
            <SlidersHorizontal size={14} />
            <span>{isTr ? "Genel & Dock" : "General & Dock"}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "appearance"}
            className={`q-set-nav-btn ${tab === "appearance" ? "is-active" : ""}`}
            onClick={() => setTab("appearance")}
          >
            <Palette size={14} />
            <span>{isTr ? "Görünüm" : "Appearance"}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "os"}
            className={`q-set-nav-btn ${tab === "os" ? "is-active" : ""}`}
            onClick={() => setTab("os")}
          >
            <Cpu size={14} />
            <span>{isTr ? "Masaüstü" : "Desktop"}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "ai"}
            className={`q-set-nav-btn ${tab === "ai" ? "is-active" : ""}`}
            onClick={() => setTab("ai")}
          >
            <Sparkles size={14} />
            <span>{isTr ? "AI & Kısayollar" : "AI & Shortcuts"}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "system"}
            className={`q-set-nav-btn ${tab === "system" ? "is-active" : ""}`}
            onClick={() => setTab("system")}
          >
            <Info size={14} />
            <span>{isTr ? "Sistem" : "System"}</span>
          </button>
        </nav>

        <div className="q-set-pane">
          {tab === "general" && (
            <>
              <section className="q-set-group">
                <span className="q-set-group-title">
                  {isTr ? "Yüzeyler & Davranış" : "Surfaces & Behavior"}
                </span>
                <div className="q-set-card">
                  <SwitchRow
                    title={isTr ? "Üst Bar (Floating Top Bar)" : "Floating Top Bar"}
                    subtitle={
                      isTr
                        ? "Workspaces, CPU/RAM/GPU, Takvim, Notlar ve AI durum kapsülü"
                        : "Workspaces, CPU/RAM/GPU, Calendar, Notes & live AI status"
                    }
                    checked={settings.showTopBar !== false}
                    onChange={(v) => updateField("showTopBar", v)}
                  />
                  <SwitchRow
                    title={isTr ? "Başlat Butonu" : "Start Button"}
                    subtitle={isTr ? "Dock'un solunda Windows Başlat simgesi" : "Show Windows Start button on Dock"}
                    checked={settings.showStartButton}
                    onChange={(v) => updateField("showStartButton", v)}
                  />
                  <SwitchRow
                    title={isTr ? "Otomatik Gizle" : "Auto-Hide Dock"}
                    subtitle={isTr ? "Fare kenara gelince açılır" : "Reveal dock when cursor reaches edge"}
                    checked={settings.autoHide}
                    onChange={(v) => updateField("autoHide", v)}
                  />
                  <SwitchRow
                    title={isTr ? "Tam Ekranda Gizle" : "Hide in Fullscreen"}
                    subtitle={
                      isTr
                        ? "Oyun ve tam ekran videolarda anında gizlenir"
                        : "Instantly hide during fullscreen games & videos"
                    }
                    checked={settings.hideOnFullscreen}
                    onChange={(v) => updateField("hideOnFullscreen", v)}
                  />
                  <SwitchRow
                    title={isTr ? "Tüm Monitörlerde Göster" : "Show on All Monitors"}
                    checked={settings.showOnAllMonitors}
                    onChange={(v) => updateField("showOnAllMonitors", v)}
                  />
                  <SwitchRow
                    title={isTr ? "Windows ile Başlat" : "Launch at Startup"}
                    checked={settings.startWithWindows}
                    onChange={(v) => updateField("startWithWindows", v)}
                  />
                </div>
              </section>

              <section className="q-set-group">
                <span className="q-set-group-title">
                  {isTr ? "Konum & Boyut" : "Position & Sizing"}
                </span>
                <div className="q-set-card">
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Dock Konumu" : "Dock Position"}</strong>
                    </div>
                    <div className="q-set-seg">
                      {(["bottom", "top", "left", "right"] as DockPosition[]).map(
                        (pos) => (
                          <button
                            key={pos}
                            type="button"
                            className={settings.position === pos ? "is-active" : ""}
                            onClick={() => updateField("position", pos)}
                          >
                            {pos[0].toUpperCase() + pos.slice(1)}
                          </button>
                        )
                      )}
                    </div>
                  </div>
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "İkon Boyutu" : "Icon Size"}</strong>
                    </div>
                    <div className="q-set-range">
                      <input
                        type="range"
                        min={32}
                        max={64}
                        step={2}
                        value={settings.iconSize}
                        onChange={(e) =>
                          updateField("iconSize", Number(e.target.value))
                        }
                      />
                      <span>{settings.iconSize}px</span>
                    </div>
                  </div>
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Kenar Boşluğu" : "Edge Margin"}</strong>
                    </div>
                    <div className="q-set-range">
                      <input
                        type="range"
                        min={0}
                        max={28}
                        step={2}
                        value={settings.bottomMargin}
                        onChange={(e) =>
                          updateField("bottomMargin", Number(e.target.value))
                        }
                      />
                      <span>{settings.bottomMargin}px</span>
                    </div>
                  </div>
                </div>
              </section>

              <section className="q-set-group">
                <span className="q-set-group-title">
                  {isTr ? "Windows Görev Çubuğu" : "Windows Taskbar"}
                </span>
                <div className="q-set-card">
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Çalışma Modu" : "Integration Mode"}</strong>
                      <small>
                        {taskbarState.windowsTaskbarAutoHide
                          ? isTr
                            ? "Windows görev çubuğu gizli"
                            : "Windows taskbar auto-hidden"
                          : isTr
                          ? "Windows görev çubuğu görünür"
                          : "Windows taskbar visible"}
                      </small>
                    </div>
                    <div className="q-set-seg">
                      <button
                        type="button"
                        className={settings.mode === "standard" ? "is-active" : ""}
                        onClick={() => updateField("mode", "standard")}
                      >
                        Standard
                      </button>
                      <button
                        type="button"
                        className={settings.mode === "replacement" ? "is-active" : ""}
                        onClick={() => updateField("mode", "replacement")}
                      >
                        {isTr ? "Görev Çubuğunu Gizle" : "Replace"}
                      </button>
                    </div>
                  </div>
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Sistem Görev Çubuğu Ayarları" : "System Taskbar Settings"}</strong>
                    </div>
                    <button
                      type="button"
                      className="q-set-btn"
                      onClick={onOpenTaskbarSettings}
                    >
                      <ExternalLink size={12} />
                      <span>{isTr ? "Windows Ayarlarını Aç" : "Open Windows Settings"}</span>
                    </button>
                  </div>
                </div>
              </section>
            </>
          )}

          {tab === "appearance" && (
            <>
              <section className="q-set-group">
                <span className="q-set-group-title">
                  {isTr ? "Donanım Temaları (Üst Bar + Dock + Popover)" : "Hardware Themes (Top Bar + Dock + Popovers)"}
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
                        onClick={() => {
                          const next = applyThemePresetToSettings(settings, preset.id);
                          onUpdate(next);
                          autoSyncThemeOnPick(preset.id, next);
                        }}
                      >
                        <div className="q-theme-stage" aria-hidden="true">
                          <span className="q-mini-top">
                            <span>18:42</span>
                            <span>CPU 14%</span>
                          </span>
                          <span className="q-mini-dock">
                            <i />
                            <i />
                            <i />
                            <i />
                            <i />
                          </span>
                        </div>
                        <div className="q-theme-meta">
                          <div className="q-theme-head">
                            <strong>{isTr ? preset.trName : preset.name}</strong>
                            <span className="q-theme-badge">{preset.badge}</span>
                          </div>
                          <small>{isTr ? preset.trTagline : preset.tagline}</small>
                        </div>
                        {isSelected && (
                          <span className="vstudio-preset-check" aria-hidden="true">
                            <Check size={10} />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="q-set-group">
                <div className="q-set-group-head">
                  <span className="q-set-group-title">
                    {isTr
                      ? `Topluluk Temaları & Stüdyo (${communityThemes.length})`
                      : `Community Themes & Studio (${communityThemes.length})`}
                  </span>
                  <div className="q-community-actions">
                    <button
                      type="button"
                      className={`q-set-btn ${studioOpen ? "" : "is-primary"}`}
                      onClick={() => {
                        setStudioSeed(null);
                        setImportOpen(false);
                        setStudioOpen((v) => !v);
                      }}
                    >
                      <Palette size={11} />
                      <span>{isTr ? "Tema Stüdyosu" : "Theme Studio"}</span>
                    </button>
                    <button
                      type="button"
                      className="q-set-btn"
                      onClick={() => {
                        setStudioOpen(false);
                        setImportOpen((v) => !v);
                      }}
                    >
                      <Plus size={11} />
                      <span>JSON</span>
                    </button>
                    <button
                      type="button"
                      className="q-set-btn"
                      onClick={() => refreshCommunityThemes()}
                      title={isTr ? "Temalar klasörünü yeniden tara" : "Reload themes folder"}
                    >
                      <RefreshCw size={11} />
                    </button>
                    <button
                      type="button"
                      className="q-set-btn"
                      onClick={() => void dockBridge.openThemesFolder().catch(() => {})}
                      title={isTr ? "Temalar klasörünü aç" : "Open themes folder"}
                    >
                      <FolderOpen size={11} />
                      <span>{isTr ? "Klasör" : "Folder"}</span>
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
                      refreshCommunityThemes();
                      const next: DockSettingsType = {
                        ...settings,
                        studioSurface: "nocturne",
                        theme: "dark-glass",
                        accentColor: saved.accentHex,
                        activeCommunityTheme: saved.id,
                        matchWallpaperAccent: false,
                      };
                      onUpdate(next);
                      autoSyncThemeOnPick(saved.id, next);
                      setCommunityMsg(
                        isTr
                          ? `"${saved.name}" kaydedildi ve duvar kağıdı uygulandı.`
                          : `Saved & applied "${saved.name}" with 2.5K wallpaper.`
                      );
                    }}
                  />
                )}

                {importOpen && (
                  <div className="q-community-import-box">
                    <textarea
                      className="q-community-textarea"
                      placeholder={
                        isTr
                          ? "Geçerli bir .veliq-theme.json manifesti yapıştırın..."
                          : "Paste a valid .veliq-theme.json manifest..."
                      }
                      value={importJsonDraft}
                      onChange={(e) => setImportJsonDraft(e.target.value)}
                    />
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                      <button
                        type="button"
                        className="q-set-btn"
                        onClick={() => setImportJsonDraft(SAMPLE_COMMUNITY_THEME_JSON)}
                      >
                        {isTr ? "Örnek JSON Yükle" : "Load Sample JSON"}
                      </button>
                      <div style={{ display: "inline-flex", gap: 6 }}>
                        <button
                          type="button"
                          className="q-set-btn"
                          onClick={() => setImportOpen(false)}
                        >
                          {isTr ? "İptal" : "Cancel"}
                        </button>
                        <button
                          type="button"
                          className="q-set-btn is-primary"
                          disabled={!importJsonDraft.trim()}
                          onClick={() => void handleImportCommunityTheme()}
                        >
                          {isTr ? "Temayı Kur" : "Install Theme"}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {communityMsg && <div className="q-set-notice">{communityMsg}</div>}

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
                        onClick={() => {
                          const next: DockSettingsType = {
                            ...settings,
                            studioSurface: "nocturne",
                            theme: "dark-glass",
                            accentColor: ct.accentHex,
                            activeCommunityTheme: ct.id,
                            matchWallpaperAccent: false,
                          };
                          onUpdate(next);
                          autoSyncThemeOnPick(ct.id, next);
                        }}
                        onKeyDown={(e) => {
                          if (e.target !== e.currentTarget) return;
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            const next: DockSettingsType = {
                              ...settings,
                              studioSurface: "nocturne",
                              theme: "dark-glass",
                              accentColor: ct.accentHex,
                              activeCommunityTheme: ct.id,
                              matchWallpaperAccent: false,
                            };
                            onUpdate(next);
                            autoSyncThemeOnPick(ct.id, next);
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
                            setImportOpen(false);
                            setStudioOpen(true);
                          }}
                        >
                          <SlidersHorizontal size={10} />
                        </button>
                        {!ct.builtIn && (
                          <button
                            type="button"
                            className="q-community-del-btn"
                            title={isTr ? "Özel temayı sil" : "Delete custom theme"}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDeleteCommunityTheme(ct.id);
                            }}
                          >
                            <Trash2 size={10} />
                          </button>
                        )}
                        <div
                          className="q-theme-stage"
                          aria-hidden="true"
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
                            <span>18:42</span>
                            <span style={{ color: ct.tokens.textMuted }}>CPU 12%</span>
                          </span>
                          <span
                            className="q-mini-dock"
                            style={{
                              background: ct.tokens.barBg,
                              border: ct.tokens.border,
                            }}
                          >
                            <i />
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
                          <small>{ct.tagline || ct.author}</small>
                        </div>
                        {isSelected && (
                          <span className="vstudio-preset-check" aria-hidden="true">
                            <Check size={10} />
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="q-set-group">
                <span className="q-set-group-title">
                  {isTr ? "Global Tema Senkronu v2 (Opsiyonel)" : "Global Theme Sync v2 (Optional)"}
                </span>
                <div className="q-set-card">
                  <div className="q-gt-detect-row">
                    <span className="q-gt-pill is-ok">Windows 11 DWM</span>
                    <span className="q-gt-pill is-ok">
                      {isTr ? "Duvar Kağıdı" : "Wallpaper"}
                    </span>
                    {(globalThemeStatus?.detectedTerminals ?? []).length > 0 ? (
                      globalThemeStatus!.detectedTerminals.map((t) => (
                        <span key={t} className="q-gt-pill is-ok">
                          {t}
                        </span>
                      ))
                    ) : (
                      <span className="q-gt-pill is-muted">
                        {isTr ? "Terminal yok" : "No Terminal"}
                      </span>
                    )}
                    {(globalThemeStatus?.detectedEditors ?? []).length > 0 ? (
                      globalThemeStatus!.detectedEditors.map((ed) => (
                        <span key={ed} className="q-gt-pill is-ok">
                          {ed}
                        </span>
                      ))
                    ) : (
                      <span className="q-gt-pill is-muted">
                        {isTr ? "Editör yok" : "No Editor"}
                      </span>
                    )}
                    {globalThemeStatus?.windhawkDetected ? (
                      <span className="q-gt-pill is-ok">Windhawk</span>
                    ) : (
                      <span className="q-gt-pill is-muted">Windhawk (Opt.)</span>
                    )}
                    {globalThemeStatus?.hasBackup && (
                      <span className="q-gt-pill is-backup">
                        {isTr ? "Orijinal Yedek Aktif" : "Original Backup Ready"}
                      </span>
                    )}
                  </div>

                  <SwitchRow
                    title={
                      isTr
                        ? "Windows 11 Sistem & Vurgu (DWM + AccentPalette)"
                        : "Windows 11 System & Accent (DWM + AccentPalette)"
                    }
                    subtitle={
                      isTr
                        ? "Explorer, Görev Yöneticisi ve pencere kenarlıklarına 8 tonlu resmî palet uygular"
                        : "Applies 8-shade official AccentPalette to File Explorer, Task Manager & window borders"
                    }
                    checked={Boolean(settings.syncWindowsAccent)}
                    onChange={(v) => updateField("syncWindowsAccent", v)}
                  />
                  <SwitchRow
                    title={
                      isTr
                        ? "Tema Uyumlu Minimal Duvar Kağıdı (QHD)"
                        : "Theme-Matched Minimal Wallpaper (QHD)"
                    }
                    subtitle={
                      isTr
                        ? "Her Quarz teması için mat koyu duvar kağıdı üretir (orijinal duvar kağıdın yedeklenir)"
                        : "Generates a matte architectural dark wallpaper per theme (original wallpaper backed up)"
                    }
                    checked={Boolean(settings.syncWallpaperTheme)}
                    onChange={(v) => updateField("syncWallpaperTheme", v)}
                  />
                  <SwitchRow
                    title={isTr ? "Terminaller (Windows Terminal · Alacritty)" : "Terminals (Windows Terminal · Alacritty)"}
                    subtitle={
                      (globalThemeStatus?.detectedTerminals ?? []).length > 0
                        ? `${isTr ? "Algılandı:" : "Detected:"} ${globalThemeStatus!.detectedTerminals.join(", ")}`
                        : isTr
                          ? "Kurulu desteklenen terminal algılanmadı"
                          : "No supported terminal config detected yet"
                    }
                    checked={Boolean(settings.syncTerminalTheme)}
                    onChange={(v) => updateField("syncTerminalTheme", v)}
                  />
                  <SwitchRow
                    title={isTr ? "Kod Editörleri (VS Code · Cursor · Windsurf · Zed)" : "Code Editors (VS Code · Cursor · Windsurf · Zed)"}
                    subtitle={
                      (globalThemeStatus?.detectedEditors ?? []).length > 0
                        ? `${isTr ? "Algılandı:" : "Detected:"} ${globalThemeStatus!.detectedEditors.join(", ")}`
                        : isTr
                          ? "Kurulu desteklenen editör algılanmadı"
                          : "No supported editor config detected yet"
                    }
                    checked={Boolean(settings.syncEditorTheme)}
                    onChange={(v) => updateField("syncEditorTheme", v)}
                  />
                  <SwitchRow
                    title={isTr ? "Windhawk Bridge (Explorer / Başlat JSON Dışa Aktarım)" : "Windhawk Bridge (Explorer / Start JSON Export)"}
                    subtitle={
                      isTr
                        ? "DLL enjeksiyonu olmadan aktif temanın Windhawk Styler JSON profilini dışa aktarır"
                        : "Exports active palette as Windhawk File Explorer & Start Styler JSON (zero DLL injection)"
                    }
                    checked={Boolean(settings.syncWindhawkBridge)}
                    onChange={(v) => updateField("syncWindhawkBridge", v)}
                  />
                  <SwitchRow
                    title={isTr ? "Tarayıcı Teması (Chrome · Brave · Edge)" : "Browser Theme (Chrome · Brave · Edge)"}
                    subtitle={
                      isTr
                        ? "Chromium tarayıcı çerçeve rengini aktif temayla senkronlar (.veliq.bak yedekli)"
                        : "Syncs Chromium browser frame accent with active theme (backed up to .veliq.bak)"
                    }
                    checked={Boolean(settings.syncBrowserTheme)}
                    onChange={(v) => updateField("syncBrowserTheme", v)}
                  />
                  <SwitchRow
                    title={isTr ? "Starship Terminal Prompt (~/.config/starship.toml)" : "Starship Prompt (~/.config/starship.toml)"}
                    subtitle={
                      isTr
                        ? "Aktif temanın renkleriyle temiz tek satır Starship prompt profili üretir"
                        : "Generates a clean single-line Starship prompt matched to the active palette"
                    }
                    checked={Boolean(settings.syncStarshipPrompt)}
                    onChange={(v) => updateField("syncStarshipPrompt", v)}
                  />
                  <SwitchRow
                    title={
                      isTr
                        ? "Tema değiştirince otomatik senkronla"
                        : "Auto-sync when switching Quarz themes"
                    }
                    subtitle={
                      isTr
                        ? "Kapalıyken sadece aşağıdaki 'Şimdi Senkronla' butonuyla uygulanır"
                        : "When off, external targets only update when you click 'Sync Now'"
                    }
                    checked={Boolean(settings.autoSyncGlobalTheme)}
                    onChange={(v) => updateField("autoSyncGlobalTheme", v)}
                  />

                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>
                        {isTr ? "Manuel Uygula / Orijinale Döndür" : "Apply or Restore Original"}
                      </strong>
                      {themeSyncMsg ? (
                        <small>{themeSyncMsg}</small>
                      ) : globalThemeStatus?.lastSyncedPreset ? (
                        <small>
                          {isTr
                            ? `Son senkron: ${globalThemeStatus.lastSyncedPreset} (${globalThemeStatus.lastSyncedTargets.join(", ")})`
                            : `Last synced: ${globalThemeStatus.lastSyncedPreset} (${globalThemeStatus.lastSyncedTargets.join(", ")})`}
                        </small>
                      ) : null}
                    </div>
                    <div style={{ display: "inline-flex", gap: 6 }}>
                      <button
                        type="button"
                        className="q-set-btn"
                        disabled={
                          themeSyncBusy ||
                          (!settings.syncWindowsAccent &&
                            !settings.syncWallpaperTheme &&
                            !settings.syncTerminalTheme &&
                            !settings.syncEditorTheme &&
                            !settings.syncWindhawkBridge &&
                            !settings.syncBrowserTheme &&
                            !settings.syncStarshipPrompt)
                        }
                        onClick={() => {
                          const activePreset =
                            settings.activeCommunityTheme ||
                            detectActiveThemePreset(settings) ||
                            "quarz-obsidian";
                          void runGlobalThemeSync(activePreset, settings);
                        }}
                      >
                        <RefreshCw size={12} />
                        <span>{isTr ? "Şimdi Senkronla" : "Sync Now"}</span>
                      </button>
                      <button
                        type="button"
                        className="q-set-btn"
                        disabled={themeSyncBusy}
                        onClick={() => void handleRestoreGlobalThemes()}
                      >
                        <RotateCcw size={12} />
                        <span>{isTr ? "Orijinale Dön" : "Restore"}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </section>

              <section className="q-set-group">
                <span className="q-set-group-title">
                  {isTr ? "Dil" : "Language"}
                </span>
                <div className="q-set-card">
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Arayüz Dili" : "Interface Language"}</strong>
                    </div>
                    <div className="q-set-seg">
                      {(
                        [
                          ["en", "EN"],
                          ["tr", "TR"],
                          ["es", "ES"],
                          ["de", "DE"],
                        ] as Array<[DockSettingsType["language"], string]>
                      ).map(([code, label]) => (
                        <button
                          key={code}
                          type="button"
                          className={settings.language === code ? "is-active" : ""}
                          onClick={() => updateField("language", code)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </section>

              <section className="q-set-group">
                <span className="q-set-group-title">
                  {isTr
                    ? `Sabit Uygulamalar (${pinnedApps.length})`
                    : `Pinned Apps (${pinnedApps.length})`}
                </span>
                <div className="q-set-card">
                  {pinnedApps.length === 0 ? (
                    <div className="q-set-row">
                      <small style={{ color: "var(--q-text-dim)" }}>
                        {isTr
                          ? "Dock'tan sağ tıkla sabitle veya ikonu dışarı sürükleyip kaldır."
                          : "Right-click any dock app to pin, or drag an icon off the dock to unpin."}
                      </small>
                    </div>
                  ) : (
                    <div className="q-set-pinned-list">
                      {pinnedApps.map((app) => (
                        <div key={app.appKey} className="q-set-pinned-row">
                          <span>{app.appName}</span>
                          <button
                            type="button"
                            className="q-set-btn"
                            onClick={() => onTogglePin(app)}
                          >
                            <Trash2 size={11} />
                            <span>{isTr ? "Kaldır" : "Unpin"}</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            </>
          )}

          {tab === "os" && (
            <>
              <section className="q-set-group">
                <span className="q-set-group-title">
                  {isTr
                    ? "Masaüstü Modu (Tam Ekran Üst Bar + Tema Senkronu)"
                    : "Desktop Mode (Full-Width Top Bar + Theme Sync)"}
                </span>
                <div className="q-set-card">
                  <div className="q-os-meta-bar">
                    <div className="q-set-row-copy">
                      <strong>
                        {settings.veliqOsMode
                          ? isTr
                            ? "Masaüstü Modu Aktif"
                            : "Desktop Mode Active"
                          : isTr
                            ? "Tek Tıkla Masaüstünü Senkronla"
                            : "Sync Entire Desktop in 1 Click"}
                      </strong>
                      <small>
                        {isTr
                          ? "Duvar kağıdı + Windows vurgu + klasör ikonları + HUD + Debloat + Terminal & Editörler"
                          : "Wallpaper + Windows accents + folder icons + HUD + Debloat + Terminals & Editors"}
                      </small>
                    </div>
                    <div style={{ display: "inline-flex", gap: 6 }}>
                      <button
                        type="button"
                        className="q-set-btn is-primary"
                        disabled={debloatBusy}
                        onClick={async () => {
                          setConfirmRestore(false);
                          setDebloatBusy(true);
                          try {
                            await dockBridge.activatePureOmarchyPreset(
                              settings.activeCommunityTheme ||
                                detectActiveThemePreset(settings) ||
                                "tokyo-night"
                            );
                            refreshDebloatStatus();
                            setDesktopModeMsg(
                              isTr
                                ? "Pure Omarchy modu uygulandı (BSP + 30px Bar + Keskin Köşeler + Alt Dock Gizli)."
                                : "Pure Omarchy mode activated (BSP + 30px Bar + Sharp Corners + Dock Hidden)."
                            );
                          } catch (err) {
                            setDesktopModeMsg(err instanceof Error ? err.message : String(err));
                          } finally {
                            setDebloatBusy(false);
                          }
                        }}
                      >
                        <Sparkles size={12} />
                        <span>
                          {settings.minimalBarMode && settings.hideBottomDock && settings.autoTiling
                            ? isTr ? "Pure Omarchy ✓" : "Pure Omarchy ✓"
                            : "Pure Omarchy"}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="q-set-btn"
                        disabled={debloatBusy}
                        onClick={async () => {
                          setConfirmRestore(false);
                          setDebloatBusy(true);
                          try {
                            await dockBridge.activateVeliqOsMode({
                              themeId:
                                settings.activeCommunityTheme ||
                                detectActiveThemePreset(settings) ||
                                "tokyo-night",
                              hideDesktopIcons: true,
                              applyDebloat: true,
                            });
                            refreshDebloatStatus();
                            setDesktopModeMsg(
                              isTr
                                ? "Masaüstü modu uygulandı."
                                : "Desktop mode activated."
                            );
                          } catch (err) {
                            setDesktopModeMsg(err instanceof Error ? err.message : String(err));
                          } finally {
                            setDebloatBusy(false);
                          }
                        }}
                      >
                        <ShieldCheck size={12} />
                        <span>Dock + Bar</span>
                      </button>
                      <button
                        type="button"
                        className={`q-set-btn ${confirmRestore ? "is-primary" : ""}`}
                        disabled={debloatBusy}
                        onClick={async () => {
                          if (!confirmRestore) {
                            setConfirmRestore(true);
                            setDesktopModeMsg(
                              isTr
                                ? "Windows 11 varsayılanlarına dönmek için tekrar tıkla."
                                : "Click Restore again to revert Windows 11 defaults."
                            );
                            return;
                          }
                          setConfirmRestore(false);
                          setDebloatBusy(true);
                          try {
                            await dockBridge.restoreWindowsMode();
                            refreshDebloatStatus();
                            setDesktopModeMsg(
                              isTr
                                ? "Windows 11 varsayılanlarına dönüldü."
                                : "Restored Windows 11 defaults."
                            );
                          } catch (err) {
                            setDesktopModeMsg(err instanceof Error ? err.message : String(err));
                          } finally {
                            setDebloatBusy(false);
                          }
                        }}
                      >
                        <RotateCcw size={12} />
                        <span>
                          {confirmRestore
                            ? isTr ? "Emin misin?" : "Confirm?"
                            : isTr ? "Geri Al" : "Restore"}
                        </span>
                      </button>
                    </div>
                  </div>
                  {desktopModeMsg && (
                    <div className="q-set-row" style={{ paddingTop: 4, paddingBottom: 6 }}>
                      <small style={{ color: "var(--q-accent)" }}>{desktopModeMsg}</small>
                    </div>
                  )}
                  <SwitchRow
                    title={isTr ? "Masaüstü HUD (Saat + CPU/RAM/GPU)" : "Desktop HUD (Clock + CPU/RAM/GPU)"}
                    subtitle={
                      isTr
                        ? "Duvar kağıdı üzerinde pencerelerin arkasında duran minimal saat & sistem özeti"
                        : "Minimal clock & system overlay pinned calmly behind windows"
                    }
                    checked={Boolean(settings.showDesktopHud)}
                    onChange={(v) => updateField("showDesktopHud", v)}
                  />
                  <SwitchRow
                    title={isTr ? "Win Tuşunu Başlat Menüsüne Bağla" : "Replace Win Key with Launcher"}
                    subtitle={
                      isTr
                        ? "Tek Win basışında yeni Başlat Menüsü açılır (Win+L/R/V korunur)"
                        : "Solo Win tap opens Launcher (Win+L/R/V/Tab preserved)"
                    }
                    checked={Boolean(settings.interceptWinKey)}
                    onChange={(v) => updateField("interceptWinKey", v)}
                  />
                  <SwitchRow
                    title={isTr ? "Win + E Kısayolunu Files'a Bağla (Opsiyonel)" : "Bind Win + E to Files (Optional)"}
                    subtitle={
                      isTr
                        ? "Varsayılan olarak kapalıdır; açarsan Win+E sekmeli önizlemeli Files'ı açar"
                        : "Off by default; when enabled, Win+E opens the tabbed Files browser"
                    }
                    checked={Boolean(settings.interceptWinE)}
                    onChange={(v) => updateField("interceptWinE", v)}
                  />
                </div>
              </section>

              <section className="q-set-group">
                <span className="q-set-group-title">
                  {isTr
                    ? "Pencere Yönetimi, Waybar & Saf Tiling"
                    : "Window Tiling, Waybar & Pure Desktop"}
                </span>
                <div className="q-set-card">
                  <SwitchRow
                    title={isTr ? "Otomatik BSP Pencere Döşeme" : "Auto-BSP Window Tiling"}
                    subtitle={
                      isTr
                        ? "Yeni açılan/kapanan pencereleri otomatik olarak eşit aralıklı bölünmüş ızgaraya yerleştirir (Ctrl+Alt+T)"
                        : "Automatically arranges open/closed windows into a dwindle BSP grid (Ctrl+Alt+T)"
                    }
                    checked={Boolean(settings.autoTiling)}
                    onChange={(v) => updateField("autoTiling", v)}
                  />
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>
                        {isTr ? "Pencere Boşluğu (Gap)" : "Tiling Gap"} ({settings.tilingGapPx ?? 10}px)
                      </strong>
                      <small>
                        {isTr
                          ? "Döşenmiş pencereler ve ekran kenarları arasındaki piksel boşluğu"
                          : "Pixel gap between tiled panes and screen edges"}
                      </small>
                    </div>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                      <input
                        type="range"
                        min={0}
                        max={24}
                        step={2}
                        value={settings.tilingGapPx ?? 10}
                        onChange={(e) => updateField("tilingGapPx", Number(e.target.value))}
                        style={{ width: 96 }}
                      />
                      <button
                        type="button"
                        className="q-set-btn"
                        onClick={() => void dockBridge.retileNow().catch(() => {})}
                      >
                        <RefreshCw size={12} />
                        <span>{isTr ? "Şimdi Döşe" : "Retile"}</span>
                      </button>
                    </div>
                  </div>
                  <SwitchRow
                    title={isTr ? "Aktif Pencere Çerçevesi & Başlık Çubuğu (Win11 DWM)" : "Active Window Border & Caption Theme (Win11 DWM)"}
                    subtitle={
                      isTr
                        ? "Odaklı pencereye sıfır gecikmeli tema renginde kenarlık ve mat koyu başlık çubuğu çizer"
                        : "Draws zero-lag themed border, dark caption & text on all Win11 windows"
                    }
                    checked={settings.activeWindowBorder !== false}
                    onChange={(v) => updateField("activeWindowBorder", v)}
                  />
                  <SwitchRow
                    title={isTr ? "Keskin 0px Pencere Köşeleri (Hyprland Stili)" : "Sharp 0px Window Corners (Hyprland Style)"}
                    subtitle={
                      isTr
                        ? "Windows 11 yuvarlak pencere köşelerini kaldırıp jilet gibi düz köşelere çevirir (DWMWCP_DONOTROUND)"
                        : "Disables Windows 11 rounded corners across windows (cleanly restored on exit)"
                    }
                    checked={Boolean(settings.sharpWindowCorners)}
                    onChange={(v) => updateField("sharpWindowCorners", v)}
                  />
                  <SwitchRow
                    title={isTr ? "Minimal 30px Kenardan Kenara Üst Bar" : "Minimal 30px Edge-to-Edge Bar"}
                    subtitle={
                      isTr
                        ? "Sıfır kenar boşluklu, monospace odaklı ince Waybar stili"
                        : "Razor-thin edge-to-edge monochrome Waybar layout with zero outer gap"
                    }
                    checked={Boolean(settings.minimalBarMode)}
                    onChange={(v) =>
                      onUpdate({
                        ...settings,
                        minimalBarMode: v,
                        veliqOsMode: v ? true : settings.veliqOsMode,
                      })
                    }
                  />
                  <SwitchRow
                    title={isTr ? "Alt Dock'u Gizle (Saf Tiling Ekranı)" : "Hide Bottom Dock (Pure Tiling Canvas)"}
                    subtitle={
                      isTr
                        ? "Alt dock'u tamamen gizler ve ekranın %100'ünü döşenen pencerelere verir"
                        : "Hides bottom dock & frees 100% vertical space for tiled windows"
                    }
                    checked={Boolean(settings.hideBottomDock)}
                    onChange={(v) => updateField("hideBottomDock", v)}
                  />
                </div>
              </section>

              <section className="q-set-group">
                <span className="q-set-group-title">
                  {isTr
                    ? "Gerçek Windows 11 İçi (Explorer + Başlat + Bildirim XAML — Windhawk)"
                    : "Native Windows 11 Interiors (Explorer + Start + Notif XAML — Windhawk)"}
                </span>
                <div className="q-set-card">
                  <div className="q-gt-detect-row">
                    <span className={`q-gt-pill ${windhawk?.installed ? "is-ok" : "is-muted"}`}>
                      {windhawk?.installed ? "Windhawk OK" : isTr ? "Windhawk Kurulu Değil" : "Windhawk Not Installed"}
                    </span>
                    <span className={`q-gt-pill ${windhawk?.explorerStylerInstalled ? "is-ok" : "is-muted"}`}>
                      Explorer Styler
                    </span>
                    <span className={`q-gt-pill ${windhawk?.startStylerInstalled ? "is-ok" : "is-muted"}`}>
                      Start Styler
                    </span>
                    <span className={`q-gt-pill ${windhawk?.notifStylerInstalled ? "is-ok" : "is-muted"}`}>
                      Notif Styler
                    </span>
                  </div>

                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>
                        {isTr
                          ? "Gerçek Klasör İçi & Başlat Menüsü Stillerini Canlı Uygula"
                          : "Apply Active Theme Live to Real Explorer & Start Menu"}
                      </strong>
                      <small>
                        {windhawkMsg ??
                          (isTr
                            ? "Windhawk kuruluysa aktif VELIQ temasını gerçek Windows 11 File Explorer, Başlat Menüsü ve Bildirim Merkezi XAML'ine basar."
                            : "Injects active VELIQ theme tokens directly into Windhawk File Explorer, Start Menu & Notification Center mods.")}
                      </small>
                    </div>
                    <div style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
                      {!windhawk?.installed && (
                        <button
                          type="button"
                          className="q-set-btn is-primary"
                          disabled={windhawkBusy}
                          onClick={async () => {
                            setWindhawkBusy(true);
                            try {
                              await dockBridge.installWindhawk();
                              setWindhawkMsg(
                                isTr
                                  ? "Windhawk kurulum terminali açıldı. Kurulum sonrası 3 Styler modunu ekleyip 'Canlı Uygula'ya bas."
                                  : "Launched winget Windhawk installer. Install the 3 styler mods, then click Apply Live."
                              );
                            } catch (err) {
                              setWindhawkMsg(err instanceof Error ? err.message : String(err));
                            } finally {
                              setWindhawkBusy(false);
                            }
                          }}
                        >
                          <span>{isTr ? "Windhawk Kur (winget)" : "Install Windhawk"}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="q-set-btn"
                        onClick={() => void dockBridge.openWindhawkMods().catch(() => {})}
                      >
                        <ExternalLink size={11} />
                        <span>{isTr ? "3 Modu Aç" : "Open 3 Mods"}</span>
                      </button>
                      <button
                        type="button"
                        className={`q-set-btn ${windhawk?.installed ? "is-primary" : ""}`}
                        disabled={windhawkBusy}
                        onClick={async () => {
                          setWindhawkBusy(true);
                          try {
                            const activePreset =
                              settings.activeCommunityTheme ||
                              detectActiveThemePreset(settings) ||
                              "tokyo-night";
                            const msg = await dockBridge.applyWindhawkLiveTheme(activePreset);
                            setWindhawkMsg(msg);
                            refreshWindhawkStatus();
                          } catch (err) {
                            setWindhawkMsg(err instanceof Error ? err.message : String(err));
                          } finally {
                            setWindhawkBusy(false);
                          }
                        }}
                      >
                        <RefreshCw size={11} />
                        <span>{isTr ? "Canlı Uygula (UAC)" : "Apply Live (UAC)"}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </section>

              <section className="q-set-group">
                <span className="q-set-group-title">
                  {isTr
                    ? "Windows 11 Dev-Debloat (Güvenli & Geri Alınabilir)"
                    : "Windows 11 Dev-Debloat (Safe & Reversible)"}
                </span>
                <div className="q-set-card">
                  <div className="q-os-meta-bar">
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <span className="q-gt-pill is-ok">
                        {debloat
                          ? `${debloat.appliedCount} / ${debloat.totalCount} ${isTr ? "Aktif" : "Active"}`
                          : "0 / 6"}
                      </span>
                      {debloat?.hasBackup && (
                        <span className="q-gt-pill is-backup">
                          {isTr ? "Orijinal Yedek Hazır" : "Original Snapshot Ready"}
                        </span>
                      )}
                    </div>
                    <div style={{ display: "inline-flex", gap: 6 }}>
                      <button
                        type="button"
                        className="q-set-btn is-primary"
                        disabled={debloatBusy}
                        onClick={() => void handleApplyDevDebloatProfile()}
                      >
                        <ShieldCheck size={12} />
                        <span>{isTr ? "Dev Profilini Uygula" : "Apply Dev Profile"}</span>
                      </button>
                      <button
                        type="button"
                        className="q-set-btn"
                        disabled={debloatBusy}
                        onClick={() => void handleRestoreDebloatDefaults()}
                      >
                        <RotateCcw size={12} />
                        <span>{isTr ? "Windows Varsayılanına Dön" : "Restore Defaults"}</span>
                      </button>
                    </div>
                  </div>

                  {debloatMsg && (
                    <div className="q-set-row">
                      <div className="q-set-notice" style={{ width: "100%" }}>
                        {debloatMsg}
                      </div>
                    </div>
                  )}

                  {(debloat?.tweaks ?? []).map((tw) => (
                    <SwitchRow
                      key={tw.id}
                      title={isTr ? tw.trTitle : tw.title}
                      subtitle={isTr ? tw.trDescription : tw.description}
                      checked={tw.enabled}
                      onChange={(next) => void handleToggleDebloat(tw.id, next)}
                    />
                  ))}

                  <div className="q-os-footnote">
                    <ShieldCheck size={12} />
                    <span>
                      {isTr
                        ? "Sadece kullanıcı seviyesi (HKCU) ayarlar — yönetici izni gerekmez, Windows Update veya Defender'a dokunmaz."
                        : "100% user-level HKCU registry tweaks — zero UAC prompts, never touches Windows Defender or Windows Update."}
                    </span>
                  </div>
                </div>
              </section>

              <section className="q-set-group">
                <span className="q-set-group-title">
                  {isTr
                    ? "Global Klavye Pencere Döşeme (Hyprland Stili)"
                    : "Global Keyboard Window Tiling (Hyprland-Style)"}
                </span>
                <div className="q-set-card">
                  <SwitchRow
                    title={
                      isTr
                        ? "Global Pencere Döşeme Kısayolları"
                        : "Global Window Tiling Hotkeys"
                    }
                    subtitle={
                      isTr
                        ? "Herhangi bir uygulamadayken 6px boşluklu klavye pencere yerleştirme (Win32 RegisterHotKey)"
                        : "System-wide 6px-gap window tiling from any focused app (Win32 RegisterHotKey)"
                    }
                    checked={settings.globalTilingHotkeys !== false}
                    onChange={(v) => updateField("globalTilingHotkeys", v)}
                  />
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Sol Yarıya Yasla" : "Tile Left Half (6px gap)"}</strong>
                    </div>
                    <span className="q-set-kbd">Ctrl + Alt + ←</span>
                  </div>
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Sağ Yarıya Yasla" : "Tile Right Half (6px gap)"}</strong>
                    </div>
                    <span className="q-set-kbd">Ctrl + Alt + →</span>
                  </div>
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Tam Ekran Büyüt" : "Maximize Active Window"}</strong>
                    </div>
                    <span className="q-set-kbd">Ctrl + Alt + ↑</span>
                  </div>
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Merkezde Yüzdür (72%)" : "Center Floating (72%)"}</strong>
                    </div>
                    <span className="q-set-kbd">Ctrl + Alt + ↓</span>
                  </div>
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Çalışma Alanı Değiştir (1–5)" : "Switch Workspace (1–5)"}</strong>
                    </div>
                    <span className="q-set-kbd">Win + Alt + 1..5</span>
                  </div>
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Pencereyi Çalışma Alanına Taşı" : "Move Window to Workspace"}</strong>
                    </div>
                    <span className="q-set-kbd">Win + Alt + Shift + 1..5</span>
                  </div>
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Otomatik BSP Döşemeyi Aç/Kapat" : "Toggle Auto-BSP Tiling"}</strong>
                    </div>
                    <span className="q-set-kbd">Win + Alt + T</span>
                  </div>
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Aktif Pencereyi Yüzdür / Döşe" : "Toggle Window Floating"}</strong>
                    </div>
                    <span className="q-set-kbd">Win + Alt + F</span>
                  </div>
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Ana Pencereyle Yer Değiştir (Master)" : "Swap with Master Pane"}</strong>
                    </div>
                    <span className="q-set-kbd">Win + Alt + S</span>
                  </div>
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Yönlü Odak Geçişi" : "Directional Window Focus"}</strong>
                    </div>
                    <span className="q-set-kbd">Win + Alt + ←↑↓→</span>
                  </div>
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Hızlı Terminal / Aktif Pencereyi Kapat" : "Launch Terminal / Close Window"}</strong>
                    </div>
                    <span className="q-set-kbd">Win + Alt + Enter / Q</span>
                  </div>
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Monocle Tam-Panel Odak Aç/Kapat" : "Toggle Monocle Full-Canvas Focus"}</strong>
                    </div>
                    <span className="q-set-kbd">Win + Alt + Z</span>
                  </div>
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Ana Panel Bölme Oranını Ayarla" : "Resize Master Split Ratio (±5%)"}</strong>
                    </div>
                    <span className="q-set-kbd">Win + Alt + [ / ]</span>
                  </div>
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Yönlü Pencere Takası (BSP)" : "Directional Pane Swap"}</strong>
                    </div>
                    <span className="q-set-kbd">Win + Alt + Shift + ←↑↓→</span>
                  </div>
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Sonraki Monitöre Taşı" : "Move to Next Monitor"}</strong>
                    </div>
                    <span className="q-set-kbd">Ctrl + Alt + M</span>
                  </div>
                </div>
              </section>

              <section className="q-set-group">
                <span className="q-set-group-title">
                  {isTr
                    ? "Geliştirici Araç Seti (Dev Stack · winget)"
                    : "Curated Dev Stack (winget)"}
                </span>
                <div className="q-set-card">
                  <div className="q-os-meta-bar">
                    <div className="q-set-row-copy">
                      <strong>
                        {isTr
                          ? `${devStack.filter((t) => t.installed).length} / ${devStack.length} araç kurulu`
                          : `${devStack.filter((t) => t.installed).length} / ${devStack.length} tools installed`}
                      </strong>
                      <small>
                        {devStackMsg ||
                          (isTr
                            ? "Starship, btop4win, Lazygit, Fastfetch, Ripgrep, fzf, Zoxide ve Neovim — tek tıkla winget kurulumu"
                            : "Starship, btop4win, Lazygit, Fastfetch, Ripgrep, fzf, Zoxide & Neovim via official winget")}
                      </small>
                    </div>
                    <div style={{ display: "inline-flex", gap: 6 }}>
                      <button
                        type="button"
                        className="q-set-btn is-primary"
                        disabled={
                          devStackBusy ||
                          devStack.length === 0 ||
                          devStack.every((t) => t.installed)
                        }
                        onClick={async () => {
                          setDevStackBusy(true);
                          try {
                            const msg = await dockBridge.installDevStackTool("all");
                            setDevStackMsg(msg);
                          } catch (err) {
                            setDevStackMsg(err instanceof Error ? err.message : String(err));
                          } finally {
                            setDevStackBusy(false);
                          }
                        }}
                      >
                        <span>{isTr ? "Eksikleri Kur" : "Install Missing"}</span>
                      </button>
                      <button
                        type="button"
                        className="q-set-btn"
                        onClick={() => refreshDevStack()}
                      >
                        <RefreshCw size={12} />
                      </button>
                    </div>
                  </div>
                  {devStack.map((tool) => (
                    <div key={tool.id} className="q-set-row">
                      <div className="q-set-row-copy">
                        <strong>
                          {tool.name}{" "}
                          <span style={{ opacity: 0.52, fontWeight: 500, fontSize: 11 }}>
                            · {tool.category}
                          </span>
                        </strong>
                        <small>{tool.description}</small>
                      </div>
                      {tool.installed ? (
                        <span
                          className="q-set-kbd"
                          style={{ color: "#34d399", borderColor: "rgba(52,211,153,0.35)" }}
                        >
                          ✓ {isTr ? "Kurulu" : "Installed"}
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="q-set-btn"
                          disabled={devStackBusy}
                          onClick={async () => {
                            setDevStackBusy(true);
                            try {
                              const msg = await dockBridge.installDevStackTool(tool.id);
                              setDevStackMsg(msg);
                            } catch (err) {
                              setDevStackMsg(err instanceof Error ? err.message : String(err));
                            } finally {
                              setDevStackBusy(false);
                            }
                          }}
                        >
                          <span>{isTr ? "Kur" : "Install"}</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </section>

              <section className="q-set-group">
                <span className="q-set-group-title">
                  {isTr
                    ? "Paylaşılabilir Dotfiles (veliq-dotfiles.json)"
                    : "Shareable Dotfiles (veliq-dotfiles.json)"}
                </span>
                <div className="q-set-card">
                  <div className="q-os-meta-bar">
                    <div className="q-set-row-copy">
                      <strong>
                        {isTr
                          ? "Tüm Masaüstü Kurulumunu Dışa / İçe Aktar"
                          : "Export / Import Complete Setup"}
                      </strong>
                      <small>
                        {dotfilesMsg ||
                          (isTr
                            ? "Tema, tiling, bar, dock, senkron ayarları ve özel temalarını tek JSON dosyasında paylaş"
                            : "Bundles active theme, tiling, Waybar, sync options & custom themes into 1 JSON")}
                      </small>
                    </div>
                    <div style={{ display: "inline-flex", gap: 6 }}>
                      <button
                        type="button"
                        className="q-set-btn is-primary"
                        onClick={async () => {
                          try {
                            const json = await dockBridge.exportDotfilesJson();
                            await navigator.clipboard.writeText(json);
                            setDotfilesMsg(
                              isTr
                                ? "veliq-dotfiles.json panoya kopyalandı!"
                                : "Copied veliq-dotfiles.json to clipboard!"
                            );
                          } catch (err) {
                            setDotfilesMsg(err instanceof Error ? err.message : String(err));
                          }
                        }}
                      >
                        <span>{isTr ? "JSON Kopyala" : "Copy Export"}</span>
                      </button>
                      <button
                        type="button"
                        className="q-set-btn"
                        onClick={() => setDotfilesImportOpen((v) => !v)}
                      >
                        <span>{isTr ? "İçe Aktar" : "Import JSON"}</span>
                      </button>
                    </div>
                  </div>
                  {dotfilesImportOpen && (
                    <div style={{ padding: "8px 12px 12px", display: "grid", gap: 8 }}>
                      <textarea
                        rows={5}
                        className="q-community-textarea"
                        style={{
                          width: "100%",
                          minHeight: 96,
                          fontFamily: "ui-monospace, monospace",
                          fontSize: 11,
                          resize: "vertical",
                        }}
                        placeholder='{"schema": "veliq-dotfiles/v1", ...}'
                        value={dotfilesDraft}
                        onChange={(e) => setDotfilesDraft(e.target.value)}
                      />
                      <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
                        <button
                          type="button"
                          className="q-set-btn"
                          onClick={() => {
                            setDotfilesImportOpen(false);
                            setDotfilesDraft("");
                          }}
                        >
                          <span>{isTr ? "İptal" : "Cancel"}</span>
                        </button>
                        <button
                          type="button"
                          className="q-set-btn is-primary"
                          disabled={!dotfilesDraft.trim()}
                          onClick={async () => {
                            try {
                              const [, themesCount] =
                                await dockBridge.importDotfilesJson(dotfilesDraft);
                              refreshCommunityThemes();
                              setDotfilesImportOpen(false);
                              setDotfilesDraft("");
                              setDotfilesMsg(
                                isTr
                                  ? `Dotfiles uygulandı (${themesCount} özel tema yüklendi).`
                                  : `Dotfiles applied (${themesCount} custom theme(s) installed).`
                              );
                            } catch (err) {
                              setDotfilesMsg(err instanceof Error ? err.message : String(err));
                            }
                          }}
                        >
                          <span>{isTr ? "Kurulumu Uygula" : "Apply Setup"}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </section>
            </>
          )}

          {tab === "ai" && (
            <>
              <section className="q-set-group">
                <span className="q-set-group-title">
                  {isTr ? "Agent Center & Odak" : "Agent Center & Focus"}
                </span>
                <div className="q-set-card">
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>Quarz Agent Center</strong>
                      <small>
                        {isTr
                          ? "Pico AI, canlı AI CLI onayları (Claude, Cursor, Codex) ve Notlar"
                          : "Pico AI, live AI CLI hooks (Claude, Cursor, Codex) & Notes"}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="q-set-btn is-primary"
                      onClick={() => {
                        void dockBridge.toggleAgentCenter(true).catch(() => {});
                        onClose();
                      }}
                    >
                      <Sparkles size={12} />
                      <span>{isTr ? "Aç" : "Open"}</span>
                    </button>
                  </div>

                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Deep Vibe Odak Süresi" : "Deep Vibe Duration"}</strong>
                    </div>
                    <div className="q-set-seg">
                      {[25, 50, 90].map((mins) => (
                        <button
                          key={mins}
                          type="button"
                          className={
                            settings.vibePresetMinutes === mins ? "is-active" : ""
                          }
                          onClick={() => updateField("vibePresetMinutes", mins)}
                        >
                          {mins}m
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Hava Durumu Şehri" : "Weather City"}</strong>
                      <small>{isTr ? "Üst bar ve Sabah Brifingi için" : "Used by Top Bar & Morning Brief"}</small>
                    </div>
                    <div style={{ display: "inline-flex", gap: 6 }}>
                      <input
                        type="text"
                        className="q-set-input"
                        value={cityDraft}
                        onChange={(e) => setCityDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && cityDraft.trim()) {
                            updateField("weatherCity", cityDraft.trim());
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="q-set-btn"
                        onClick={() => {
                          if (cityDraft.trim()) {
                            updateField("weatherCity", cityDraft.trim());
                          }
                        }}
                      >
                        {isTr ? "Kaydet" : "Save"}
                      </button>
                    </div>
                  </div>
                </div>
              </section>

              <section className="q-set-group">
                <span className="q-set-group-title">
                  {isTr ? "Kısayollar & Hareketler" : "Shortcuts & Gestures"}
                </span>
                <div className="q-set-card">
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Spotlight Komut Paleti" : "Spotlight Command Palette"}</strong>
                    </div>
                    <span className="q-set-kbd">Alt + Space</span>
                  </div>
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Yeni Uygulama Penceresi" : "Open New App Window"}</strong>
                    </div>
                    <span className="q-set-kbd">Middle-Click / Shift+Click</span>
                  </div>
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Sanal Masaüstü Değiştir" : "Switch Virtual Desktop"}</strong>
                    </div>
                    <span className="q-set-kbd">Scroll on Workspaces</span>
                  </div>
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Dosyayı Uygulamaya Sürükle" : "Drag File into App"}</strong>
                    </div>
                    <span className="q-set-kbd">Hold 0.4s / Drop on Icon</span>
                  </div>
                </div>
              </section>
            </>
          )}

          {tab === "system" && (
            <>
              <section className="q-set-group">
                <span className="q-set-group-title">
                  {isTr ? "Sürüm & Güncellemeler" : "Version & Updates"}
                </span>
                <div className="q-set-card">
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>VELIQ · Quarz v{appVersion}</strong>
                      <small>
                        {monitors.length}{" "}
                        {isTr ? "monitör algılandı" : "monitor(s) detected"}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="q-set-btn is-primary"
                      disabled={checkingUpdate}
                      onClick={() => void handleCheckUpdate()}
                    >
                      <RefreshCw size={12} />
                      <span>
                        {checkingUpdate
                          ? "..."
                          : isTr
                          ? "Güncelleme Denetle"
                          : "Check Updates"}
                      </span>
                    </button>
                  </div>
                  {updateMsg && (
                    <div className="q-set-row">
                      <div className="q-set-notice" style={{ width: "100%" }}>
                        {updateMsg}
                      </div>
                    </div>
                  )}
                </div>
              </section>

              <section className="q-set-group">
                <span className="q-set-group-title">
                  {isTr ? "Bakım" : "Maintenance"}
                </span>
                <div className="q-set-card">
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Pencereleri Yenile" : "Refresh Windows"}</strong>
                    </div>
                    <button type="button" className="q-set-btn" onClick={onRefresh}>
                      <RefreshCw size={12} />
                      <span>{isTr ? "Yenile" : "Refresh"}</span>
                    </button>
                  </div>
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "Varsayılanlara Sıfırla" : "Reset to Defaults"}</strong>
                      <small>{isTr ? "Sabit uygulamalar korunur" : "Keeps your pinned apps"}</small>
                    </div>
                    <button
                      type="button"
                      className="q-set-btn"
                      onClick={() =>
                        onUpdate({
                          ...DEFAULT_SETTINGS,
                          pinnedApps: settings.pinnedApps,
                        })
                      }
                    >
                      <RotateCcw size={12} />
                      <span>{isTr ? "Sıfırla" : "Reset"}</span>
                    </button>
                  </div>
                  <div className="q-set-row">
                    <div className="q-set-row-copy">
                      <strong>{isTr ? "VELIQ'ten Çık" : "Quit VELIQ"}</strong>
                    </div>
                    <button
                      type="button"
                      className="q-set-btn is-danger"
                      onClick={onQuit}
                    >
                      <Power size={12} />
                      <span>{isTr ? "Çıkış" : "Quit"}</span>
                    </button>
                  </div>
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
