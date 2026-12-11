import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AppWindow,
  Bot,
  Camera,
  ChevronRight,
  ClipboardList,
  Cpu,
  Download,
  Globe,
  HardDrive,
  Layers,
  LayoutGrid,
  ListTodo,
  Lock,
  Monitor,
  Moon,
  Palette,
  Plus,
  Power,
  RotateCcw,
  ScanText,
  Settings,
  Sliders,
  Sparkles,
  Terminal,
  Trash2,
  Video,
  Volume2,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import type {
  ActivePopover,
  AiCliTool,
  CommunityThemeManifest,
  DevStackTool,
  DockSettings,
  InstalledAppEntry,
  PowerStatusSnapshot,
  QuickControlsState,
  RecordingStatus,
  WebAppEntry,
} from "../../types/dock";
import { evalQuickMath } from "../../utils/quickMath";
import "./veliq-os.css";

interface OmarchyMenuProps {
  settings: DockSettings;
  onUpdateSettings: (next: DockSettings) => void;
  onOpenFiles: () => void;
  onOpenSettings: (category?: string) => void;
  onOpenPopover?: (pop: ActivePopover) => void;
  onClose: () => void;
}

type MenuPage =
  | "root"
  | "apps"
  | "webapps"
  | "webapps-add"
  | "style"
  | "themes"
  | "mode"
  | "gap"
  | "window"
  | "setup"
  | "ai"
  | "install"
  | "capture"
  | "system";

interface MenuRow {
  id: string;
  label: string;
  meta?: string;
  tag?: string;
  swatches?: string[];
  hasSubmenu?: boolean;
  danger?: boolean;
  icon?: React.ReactNode;
  onDelete?: () => void | Promise<void>;
  action: () => void | Promise<void>;
}

export const OmarchyMenu: React.FC<OmarchyMenuProps> = ({
  settings,
  onUpdateSettings,
  onOpenFiles,
  onOpenSettings,
  onOpenPopover,
  onClose,
}) => {
  const isTr = settings.language === "tr";
  const [stack, setStack] = useState<MenuPage[]>(["root"]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [apps, setApps] = useState<InstalledAppEntry[]>([]);
  const [webApps, setWebApps] = useState<WebAppEntry[]>([]);
  const [themes, setThemes] = useState<CommunityThemeManifest[]>([]);
  const [devStack, setDevStack] = useState<DevStackTool[]>([]);
  const [aiTools, setAiTools] = useState<AiCliTool[]>([]);
  const [quickCtrl, setQuickCtrl] = useState<QuickControlsState | null>(null);
  const [powerState, setPowerState] = useState<PowerStatusSnapshot | null>(null);
  const [recState, setRecState] = useState<RecordingStatus | null>(null);
  const [newWebName, setNewWebName] = useState("");
  const [newWebUrl, setNewWebUrl] = useState("https://");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const page = stack[stack.length - 1];

  useEffect(() => {
    dockBridge.listInstalledApps().then(setApps).catch(() => {});
    dockBridge.listWebApps().then(setWebApps).catch(() => {});
    dockBridge.listCommunityThemes().then(setThemes).catch(() => {});
    dockBridge.listDevStackTools().then(setDevStack).catch(() => {});
    dockBridge.listAiCliTools().then(setAiTools).catch(() => {});
  }, []);

  useEffect(() => {
    if (page === "setup" || page === "system") {
      dockBridge.getQuickControlsState().then(setQuickCtrl).catch(() => {});
      dockBridge.getPowerStatus().then(setPowerState).catch(() => {});
    } else if (page === "install") {
      dockBridge.listDevStackTools().then(setDevStack).catch(() => {});
    } else if (page === "ai") {
      dockBridge.listAiCliTools().then(setAiTools).catch(() => {});
    } else if (page === "capture") {
      dockBridge.getScreenRecordingStatus().then(setRecState).catch(() => {});
    }
  }, [page]);

  // Keep search input reliably focused across page transitions & window focus events
  useEffect(() => {
    if (page !== "webapps-add") {
      inputRef.current?.focus();
    }
    const onWinFocus = () => {
      if (page !== "webapps-add") inputRef.current?.focus();
    };
    window.addEventListener("focus", onWinFocus);
    return () => window.removeEventListener("focus", onWinFocus);
  }, [page]);

  const pushPage = (next: MenuPage) => {
    setStack((s) => [...s, next]);
    setQuery("");
    setSelected(0);
    setConfirmId(null);
    setStatus(null);
  };

  const popPage = () => {
    setConfirmId(null);
    if (stack.length > 1) {
      setStack((s) => s.slice(0, -1));
      setQuery("");
      setSelected(0);
      setStatus(null);
    } else {
      onClose();
    }
  };

  const popToIndex = (idx: number) => {
    setConfirmId(null);
    setStack((s) => s.slice(0, idx + 1));
    setQuery("");
    setSelected(0);
    setStatus(null);
  };

  const runSafe = async (fn: () => void | Promise<void>) => {
    try {
      await fn();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  };

  const applyTheme = async (ct: CommunityThemeManifest) => {
    const next: DockSettings = {
      ...settings,
      theme: "dark-glass",
      studioSurface: "nocturne",
      matchWallpaperAccent: false,
      activeCommunityTheme: ct.id,
      accentColor: ct.accentHex,
    };
    onUpdateSettings(next);
    void dockBridge.emitSwayOsd("THEME", ct.name, null).catch(() => {});
    void dockBridge
      .syncGlobalThemes(ct.id, {
        windowsAccent: next.syncWindowsAccent !== false,
        wallpaper: next.syncWallpaperTheme !== false,
        terminal: next.syncTerminalTheme !== false,
        editors: next.syncEditorTheme !== false,
        windhawkBridge: Boolean(next.syncWindhawkBridge),
        browser: Boolean(next.syncBrowserTheme),
        starship: Boolean(next.syncStarshipPrompt),
      })
      .catch(() => {});
    onClose();
  };

  const handleSaveWebApp = async () => {
    try {
      const next = await dockBridge.saveWebApp(newWebName, newWebUrl, "Web");
      setWebApps(next);
      setNewWebName("");
      setNewWebUrl("https://");
      popPage();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  };

  const mathResult = useMemo(() => evalQuickMath(query), [query]);

  const rows: MenuRow[] = useMemo(() => {
    const q = query.trim().toLowerCase();

    if (page === "root" && q) {
      const results: MenuRow[] = [];
      if (mathResult !== null) {
        results.push({
          id: "math",
          label: `= ${mathResult}`,
          meta: isTr ? "Kopyalamak için Enter" : "Enter to copy result",
          tag: "CALC",
          icon: <Sparkles size={13} />,
          action: async () => {
            await navigator.clipboard.writeText(mathResult);
            void dockBridge.emitSwayOsd("COPIED", mathResult, null).catch(() => {});
            onClose();
          },
        });
      }
      for (const wa of webApps) {
        if (wa.name.toLowerCase().includes(q) || wa.category.toLowerCase().includes(q)) {
          results.push({
            id: `wa:${wa.id}`,
            label: wa.name,
            meta: wa.url.replace(/^https?:\/\//, ""),
            tag: "WEB",
            icon: <Globe size={13} />,
            action: async () => {
              await dockBridge.launchWebApp(wa.url);
              onClose();
            },
          });
        }
      }
      for (const app of apps) {
        if (app.name.toLowerCase().includes(q)) {
          results.push({
            id: `app:${app.path}`,
            label: app.name,
            meta: app.category || "App",
            tag: "APP",
            icon: <AppWindow size={13} />,
            action: async () => {
              await dockBridge.launchInstalledApp(app.path);
              onClose();
            },
          });
          if (results.length >= 24) break;
        }
      }
      for (const ct of themes) {
        if (ct.name.toLowerCase().includes(q) || ct.id.toLowerCase().includes(q)) {
          results.push({
            id: `theme:${ct.id}`,
            label: `Theme: ${ct.name}`,
            swatches: ct.swatches,
            tag: "STYLE",
            icon: <Palette size={13} />,
            action: () => applyTheme(ct),
          });
        }
      }
      const quickCmds: Array<{
        id: string;
        label: string;
        keys: string;
        tag: string;
        danger?: boolean;
        run: () => void | Promise<void>;
      }> = [
        {
          id: "cmd:pure",
          label: isTr ? "Pure Omarchy Modu (BSP + 30px Bar + Keskin Köşeler)" : "Pure Omarchy Mode (BSP + 30px Bar + Sharp Corners)",
          keys: "pure omarchy hyprland escape",
          tag: "MODE",
          run: async () => {
            await dockBridge.activatePureOmarchyPreset(settings.activeCommunityTheme);
            onClose();
          },
        },
        {
          id: "cmd:tray",
          label: isTr ? "Sistem Tepsisi & Gizli İkonlar (System Tray)" : "System Tray & Windows Hidden Icons",
          keys: "tray system tray hidden icons overflow tepsi",
          tag: "TRAY",
          run: () => {
            onOpenPopover?.("tray");
          },
        },
        {
          id: "cmd:audio",
          label: isTr ? "Ses Mikseri (Uygulama Bazlı · Wiremix)" : "Audio Mixer (Per-App Volume · Mic)",
          keys: "audio mixer volume mic wiremix ses",
          tag: "AUDIO",
          run: () => {
            onOpenPopover?.("audio");
          },
        },
        {
          id: "cmd:ocr",
          label: isTr ? "Panodaki Görselden Metin Oku (Offline WinRT OCR)" : "Extract Text from Clipboard Image (Offline OCR)",
          keys: "ocr text extract copy scan screenshot metin oku",
          tag: "OCR",
          run: async () => {
            const res = await dockBridge.ocrClipboardImage();
            setStatus(
              isTr
                ? `OCR kopyalandı (${res.lineCount} satır, ${res.charCount} karakter)`
                : `OCR copied (${res.lineCount} lines, ${res.charCount} chars)`
            );
          },
        },
        {
          id: "cmd:screenshot-full",
          label: isTr ? "Tam Ekran Görüntüsü (Kaydet + Panoya Kopyala)" : "Instant Fullscreen Screenshot (Save + Copy)",
          keys: "screenshot capture snap ekran goruntusu",
          tag: "SNAP",
          run: async () => {
            await dockBridge.captureFullscreenScreenshot();
            onClose();
          },
        },
        {
          id: "cmd:record",
          label: isTr ? "Ekran Kaydı Başlat / Durdur (MP4)" : "Toggle Screen Recording (MP4)",
          keys: "record screen video mp4 ffmpeg kayit",
          tag: "REC",
          run: async () => {
            const st = await dockBridge.toggleScreenRecording();
            setRecState(st);
            setStatus(
              st.recording
                ? isTr
                  ? "Ekran kaydı başladı (MP4)..."
                  : "Screen recording started (MP4)..."
                : isTr
                  ? `Kayıt kaydedildi: ${st.outputPath ?? ""}`
                  : `Saved recording: ${st.outputPath ?? ""}`
            );
          },
        },
        {
          id: "cmd:monitors",
          label: isTr ? "Ekranlar & Yenileme Hızı (Displays)" : "Displays & Monitors (Res · Hz · Rotate)",
          keys: "monitors display screen resolution hz refresh rotate mirror extend ekran",
          tag: "DISPLAY",
          run: () => {
            onOpenPopover?.("monitors");
          },
        },
        {
          id: "cmd:screensaver",
          label: isTr ? "Ekran Koruyucu Başlat (Screensaver)" : "Start Minimal Screensaver",
          keys: "screensaver idle lock clock ascii ekran koruyucu",
          tag: "SYS",
          run: async () => {
            await dockBridge.openScreensaverWindow();
            onClose();
          },
        },
        {
          id: "cmd:hibernate",
          label: isTr ? "Hazırda Beklet (Hibernate)" : "Hibernate PC",
          keys: "hibernate sleep power disk uyku",
          tag: "POWER",
          run: async () => {
            await dockBridge.hibernateNow();
            onClose();
          },
        },
        {
          id: "cmd:tdl-claude",
          label: "AI Dev Layout: VS Code + Claude Code (TDL)",
          keys: "tdl ai dev layout claude swarm code",
          tag: "AI",
          run: async () => {
            await dockBridge.launchAiDevLayout("", "code", "claude", 1);
            onClose();
          },
        },
        {
          id: "cmd:agents",
          label: "AI Agent Center",
          keys: "agent center pico claude cursor codex ai",
          tag: "AI",
          run: async () => {
            await dockBridge.toggleAgentCenter(true);
            onClose();
          },
        },
        {
          id: "cmd:notes",
          label: isTr ? "Hızlı Notlar" : "Quick Notes",
          keys: "notes todo quick",
          tag: "TOOL",
          run: () => {
            onOpenPopover?.("notes");
          },
        },
        {
          id: "cmd:clipboard",
          label: isTr ? "Pano Geçmişi" : "Clipboard History",
          keys: "clipboard copy paste history",
          tag: "TOOL",
          run: () => {
            onOpenPopover?.("clipboard");
          },
        },
        {
          id: "cmd:vibe",
          label: isTr ? "Deep Vibe Odak" : "Deep Vibe Focus",
          keys: "vibe focus pomodoro timer",
          tag: "FOCUS",
          run: () => {
            onOpenPopover?.("vibe");
          },
        },
        {
          id: "cmd:bsp",
          label: isTr ? "Otomatik BSP Döşemeyi Aç/Kapat" : "Toggle Auto-BSP Tiling",
          keys: "bsp tiling tile float",
          tag: "WM",
          run: () => {
            onUpdateSettings({ ...settings, autoTiling: !settings.autoTiling });
            onClose();
          },
        },
        {
          id: "cmd:corners",
          label: isTr ? "Keskin 0px Pencere Köşeleri Aç/Kapat" : "Toggle Sharp 0px Window Corners",
          keys: "sharp corners square border dwm",
          tag: "STYLE",
          run: () => {
            onUpdateSettings({ ...settings, sharpWindowCorners: !settings.sharpWindowCorners });
            onClose();
          },
        },
        {
          id: "cmd:files",
          label: isTr ? "Dosyalar (Files)" : "Open Files Browser",
          keys: "files explorer folder",
          tag: "APP",
          run: () => {
            onOpenFiles();
            onClose();
          },
        },
        {
          id: "cmd:settings",
          label: isTr ? "Ayarlar" : "Open Settings",
          keys: "settings preferences config ayarlar",
          tag: "SYS",
          run: () => onOpenSettings("os"),
        },
        {
          id: "cmd:restore",
          label: isTr ? "Windows 11 Varsayılanlarına Dön" : "Restore Windows 11 Defaults",
          keys: "restore reset windows default",
          tag: "SYS",
          danger: true,
          run: async () => {
            await dockBridge.restoreWindowsMode();
            onClose();
          },
        },
      ];
      for (const c of quickCmds) {
        if (c.label.toLowerCase().includes(q) || c.keys.includes(q)) {
          results.push({
            id: c.id,
            label: c.label,
            tag: c.tag,
            danger: c.danger,
            icon: <Terminal size={13} />,
            action: c.run,
          });
        }
      }
      return results;
    }

    let rawList: MenuRow[] = [];

    if (page === "root") {
      rawList = [
        {
          id: "apps",
          label: isTr ? "Uygulamalar" : "Apps",
          meta: isTr ? `${apps.length} kurulu · aramak için yaz` : `${apps.length} installed · or start typing`,
          hasSubmenu: true,
          icon: <LayoutGrid size={13} />,
          action: () => pushPage("apps"),
        },
        {
          id: "webapps",
          label: "Web Apps",
          meta: isTr ? "Çerçevesiz --app pencereleri (ChatGPT, GitHub…)" : "Chromeless --app windows (ChatGPT, GitHub…)",
          hasSubmenu: true,
          icon: <Globe size={13} />,
          action: () => pushPage("webapps"),
        },
        {
          id: "style",
          label: isTr ? "Stil & Tema" : "Style",
          meta: isTr ? "Temalar · Pure Omarchy · Keskin Köşeler · Boşluk" : "Themes · Pure Omarchy · Sharp Corners · Gap",
          hasSubmenu: true,
          icon: <Palette size={13} />,
          action: () => pushPage("style"),
        },
        {
          id: "window",
          label: isTr ? "Pencere (WM)" : "Window",
          meta: "BSP · Monocle · Float · Swap Master · Split",
          hasSubmenu: true,
          icon: <Layers size={13} />,
          action: () => pushPage("window"),
        },
        {
          id: "ai",
          label: isTr ? "AI Ajanları & Dev Layout" : "AI Agents & Dev Layouts",
          meta: "Claude · Codex · Gemini · OpenCode · TDL · Swarm",
          hasSubmenu: true,
          icon: <Bot size={13} />,
          action: () => pushPage("ai"),
        },
        {
          id: "setup",
          label: isTr ? "Sistem & Donanım" : "Setup",
          meta: isTr ? "Ekranlar · Güç Planı · Ses · Wi-Fi · Bluetooth · Gece Işığı" : "Displays · Power Plan · Audio · Wi-Fi · Bluetooth · Night Light",
          hasSubmenu: true,
          icon: <Sliders size={13} />,
          action: () => pushPage("setup"),
        },
        {
          id: "install",
          label: isTr ? "Kurulum (Dev Stack)" : "Install",
          meta: "Arch Dev Stack (winget) · Windhawk XAML",
          hasSubmenu: true,
          icon: <Download size={13} />,
          action: () => pushPage("install"),
        },
        {
          id: "capture",
          label: isTr ? "Araçlar & Yakala" : "Tools & Capture",
          meta: "Agent Center · Files · Notes · Clipboard · Vibe · Snip",
          hasSubmenu: true,
          icon: <Camera size={13} />,
          action: () => pushPage("capture"),
        },
        {
          id: "system",
          label: isTr ? "Güç & Sistem" : "System",
          meta: "Dotfiles · Lock · Sleep · Restart · Shutdown · Restore",
          hasSubmenu: true,
          icon: <Power size={13} />,
          action: () => pushPage("system"),
        },
      ];
    } else if (page === "apps") {
      rawList = apps.slice(0, 80).map((a) => ({
        id: a.path,
        label: a.name,
        meta: a.category,
        icon: <AppWindow size={13} />,
        action: async () => {
          await dockBridge.launchInstalledApp(a.path);
          onClose();
        },
      }));
    } else if (page === "webapps") {
      rawList = [
        {
          id: "add-webapp",
          label: isTr ? "+ Çerçevesiz Web App Ekle" : "+ Create Borderless Web App",
          meta: isTr ? "Herhangi bir https:// siteyi saf uygulama olarak ekle" : "Add any https:// site as a chromeless tiled app",
          tag: "NEW",
          icon: <Plus size={13} />,
          action: () => pushPage("webapps-add"),
        },
        ...webApps.map((wa) => ({
          id: wa.id,
          label: wa.name,
          meta: wa.url.replace(/^https?:\/\//, ""),
          tag: wa.category.toUpperCase(),
          icon: <Globe size={13} />,
          onDelete: !wa.builtIn
            ? async () => {
                const updated = await dockBridge.deleteWebApp(wa.id);
                setWebApps(updated);
                setStatus(isTr ? `${wa.name} silindi.` : `Deleted ${wa.name}.`);
              }
            : undefined,
          action: async () => {
            await dockBridge.launchWebApp(wa.url);
            onClose();
          },
        })),
      ];
    } else if (page === "style") {
      rawList = [
        {
          id: "themes",
          label: isTr ? "Temalar" : "Themes",
          meta: `${isTr ? "Aktif" : "Active"}: ${settings.activeCommunityTheme || settings.theme}`,
          hasSubmenu: true,
          icon: <Palette size={13} />,
          action: () => pushPage("themes"),
        },
        {
          id: "mode",
          label: isTr ? "Masaüstü Modu" : "Desktop Layout Mode",
          meta: settings.hideBottomDock ? "Pure Omarchy" : "Waybar + Dock",
          hasSubmenu: true,
          icon: <Sparkles size={13} />,
          action: () => pushPage("mode"),
        },
        {
          id: "corners",
          label: isTr ? "Pencere Köşeleri (Win11 DWM)" : "Window Corners (Win11 DWM)",
          meta: settings.sharpWindowCorners ? "Sharp 0px (Hyprland)" : "Rounded (Windows 11)",
          tag: settings.sharpWindowCorners ? "SHARP" : "ROUND",
          icon: <Layers size={13} />,
          action: () => {
            const next = !settings.sharpWindowCorners;
            onUpdateSettings({ ...settings, sharpWindowCorners: next });
            void dockBridge.emitSwayOsd("CORNERS", next ? "Sharp 0px" : "Rounded", null).catch(() => {});
          },
        },
        {
          id: "borders",
          label: isTr ? "Aktif Pencere Çerçevesi & Başlık" : "Active Window Border & Caption",
          meta: settings.activeWindowBorder !== false ? "Enabled" : "Disabled",
          tag: settings.activeWindowBorder !== false ? "ON" : "OFF",
          icon: <Sliders size={13} />,
          action: () => {
            onUpdateSettings({
              ...settings,
              activeWindowBorder: settings.activeWindowBorder === false,
            });
          },
        },
        {
          id: "gap",
          label: isTr ? "Pencere Boşluğu (Gap)" : "Tiling Gap",
          meta: `${settings.tilingGapPx ?? 10}px`,
          hasSubmenu: true,
          icon: <LayoutGrid size={13} />,
          action: () => pushPage("gap"),
        },
      ];
    } else if (page === "themes") {
      rawList = themes.map((ct) => ({
        id: ct.id,
        label: ct.name,
        meta: ct.tagline,
        swatches: ct.swatches,
        tag: settings.activeCommunityTheme === ct.id ? "ACTIVE" : undefined,
        action: () => applyTheme(ct),
      }));
    } else if (page === "mode") {
      rawList = [
        {
          id: "pure-omarchy",
          label: isTr ? "Pure Omarchy (Windows'tan Kurtul)" : "Pure Omarchy (Escape Windows)",
          meta: "Auto-BSP + 30px Waybar + Hide Dock + Sharp Corners + Win Menu",
          tag: settings.minimalBarMode && settings.hideBottomDock && settings.autoTiling ? "ACTIVE" : "1-CLICK",
          icon: <Sparkles size={13} />,
          action: async () => {
            await dockBridge.activatePureOmarchyPreset(settings.activeCommunityTheme);
            onClose();
          },
        },
        {
          id: "balanced",
          label: isTr ? "Dengeli (Waybar + Alt Dock)" : "Balanced (Waybar + Bottom Dock)",
          meta: "36px Top Bar + Floating Bottom Dock + Desktop HUD",
          icon: <LayoutGrid size={13} />,
          action: () => {
            onUpdateSettings({
              ...settings,
              veliqOsMode: true,
              minimalBarMode: false,
              hideBottomDock: false,
              showDesktopHud: true,
            });
            onClose();
          },
        },
        {
          id: "toggle-dock",
          label: settings.hideBottomDock
            ? isTr ? "Alt Dock'u Göster" : "Show Bottom Dock"
            : isTr ? "Alt Dock'u Gizle" : "Hide Bottom Dock",
          icon: <AppWindow size={13} />,
          action: () => {
            onUpdateSettings({ ...settings, hideBottomDock: !settings.hideBottomDock });
            onClose();
          },
        },
      ];
    } else if (page === "gap") {
      rawList = [0, 4, 6, 8, 12, 16, 20].map((px) => ({
        id: `gap-${px}`,
        label: `${px}px gap`,
        tag: (settings.tilingGapPx ?? 10) === px ? "ACTIVE" : undefined,
        action: () => {
          onUpdateSettings({ ...settings, tilingGapPx: px });
          void dockBridge.emitSwayOsd("GAP", `${px}px`, null).catch(() => {});
          popPage();
        },
      }));
    } else if (page === "window") {
      rawList = [
        {
          id: "bsp",
          label: settings.autoTiling
            ? isTr ? "BSP Oto-Döşemeyi Kapat" : "Disable Auto-BSP Tiling"
            : isTr ? "BSP Oto-Döşemeyi Aç" : "Enable Auto-BSP Tiling",
          meta: "Win+Alt+T",
          tag: settings.autoTiling ? "ON" : "OFF",
          action: () => {
            onUpdateSettings({ ...settings, autoTiling: !settings.autoTiling });
            onClose();
          },
        },
        {
          id: "monocle",
          label: isTr ? "Monocle Tam-Panel Odak" : "Toggle Monocle Focus",
          meta: "Win+Alt+Z",
          action: async () => {
            await dockBridge.toggleActiveMonocle();
            onClose();
          },
        },
        {
          id: "float",
          label: isTr ? "Aktif Pencereyi Yüzdür / Döşe" : "Toggle Active Window Float",
          meta: "Win+Alt+F",
          action: async () => {
            await dockBridge.toggleActiveFloat();
            onClose();
          },
        },
        {
          id: "master",
          label: isTr ? "Ana Pencereyle Yer Değiştir" : "Swap Active with Master Pane",
          meta: "Win+Alt+S",
          action: async () => {
            await dockBridge.swapActiveMaster();
            onClose();
          },
        },
        {
          id: "grow",
          label: "Master Split +5%",
          meta: "Win+Alt+]",
          action: async () => {
            await dockBridge.adjustTilerRatio(0.05);
          },
        },
        {
          id: "shrink",
          label: "Master Split -5%",
          meta: "Win+Alt+[",
          action: async () => {
            await dockBridge.adjustTilerRatio(-0.05);
          },
        },
        {
          id: "retile",
          label: isTr ? "Çalışma Alanını Şimdi Döşe" : "Retile Workspace Now",
          action: async () => {
            await dockBridge.retileNow();
            onClose();
          },
        },
      ];
    } else if (page === "ai") {
      rawList = [
        {
          id: "ai-center",
          label: "AI Agent Center",
          meta: isTr ? "Canlı ajan oturumları, onaylar ve sohbet" : "Live agent sessions, approvals & Pico AI",
          tag: "PANEL",
          icon: <Bot size={13} />,
          action: async () => {
            await dockBridge.toggleAgentCenter(true);
            onClose();
          },
        },
        {
          id: "tdl-code-claude",
          label: "Dev Layout: VS Code + Claude Code",
          meta: isTr ? "Editör + Terminal ajanını yan yana başlat (TDL)" : "Launch Editor + Claude terminal side-by-side (TDL)",
          tag: "TDL",
          icon: <Sparkles size={13} />,
          action: async () => {
            await dockBridge.launchAiDevLayout("", "code", "claude", 1);
            onClose();
          },
        },
        {
          id: "tdl-cursor-claude",
          label: "Dev Layout: Cursor + Claude Code",
          meta: isTr ? "Cursor + Claude terminalini yan yana başlat" : "Launch Cursor + Claude terminal side-by-side",
          tag: "TDL",
          icon: <Sparkles size={13} />,
          action: async () => {
            await dockBridge.launchAiDevLayout("", "cursor", "claude", 1);
            onClose();
          },
        },
        {
          id: "tdl-code-codex",
          label: "Dev Layout: VS Code + Codex CLI",
          meta: isTr ? "Editör + OpenAI Codex ajanını başlat" : "Launch Editor + OpenAI Codex CLI",
          tag: "TDL",
          icon: <Terminal size={13} />,
          action: async () => {
            await dockBridge.launchAiDevLayout("", "code", "codex", 1);
            onClose();
          },
        },
        {
          id: "tdl-code-gemini",
          label: "Dev Layout: VS Code + Gemini CLI",
          meta: isTr ? "Editör + Gemini CLI ajanını başlat" : "Launch Editor + Gemini CLI",
          tag: "TDL",
          icon: <Terminal size={13} />,
          action: async () => {
            await dockBridge.launchAiDevLayout("", "code", "gemini", 1);
            onClose();
          },
        },
        {
          id: "tsl-swarm-2",
          label: isTr ? "Agent Swarm ×2 (Bölünmüş Terminal)" : "Agent Swarm ×2 (Split Terminal)",
          meta: isTr ? "Windows Terminal içinde 2 yan yana ajan paneli (TSL)" : "2 side-by-side agent panes in Windows Terminal (TSL)",
          tag: "SWARM",
          icon: <LayoutGrid size={13} />,
          action: async () => {
            await dockBridge.launchAiDevLayout("", "none", "claude", 2);
            onClose();
          },
        },
        {
          id: "tsl-swarm-4",
          label: isTr ? "Agent Swarm ×4 (2×2 Terminal Izgarası)" : "Agent Swarm ×4 (2×2 Terminal Grid)",
          meta: isTr ? "2 ajan + 2 shell paneli 2×2 ızgarada aç (TSL)" : "2 agent panes + 2 shell panes in a 2×2 grid (TSL)",
          tag: "SWARM",
          icon: <LayoutGrid size={13} />,
          action: async () => {
            await dockBridge.launchAiDevLayout("", "none", "claude", 4);
            onClose();
          },
        },
        ...aiTools.map((tool) => ({
          id: `aicli:${tool.id}`,
          label: tool.installed
            ? `${tool.name} (${isTr ? "Terminalde Başlat" : "Launch"})`
            : `${isTr ? "Kur" : "Install"}: ${tool.name}`,
          meta: tool.installed ? tool.description : tool.installHint,
          tag: tool.installed ? "READY" : "INSTALL",
          icon: <Download size={13} />,
          action: async () => {
            if (tool.installed) {
              await dockBridge.launchAiDevLayout("", "none", tool.id, 1);
              onClose();
            } else {
              const msg = await dockBridge.installAiCliTool(tool.id);
              setStatus(msg);
            }
          },
        })),
      ];
    } else if (page === "setup") {
      rawList = [
        {
          id: "open-tray",
          label: isTr ? "Sistem Tepsisi (Arka Plan & Gizli İkonlar)" : "System Tray (Background & Hidden Icons)",
          tag: "TRAY",
          icon: <AppWindow size={13} />,
          action: () => onOpenPopover?.("tray"),
        },
        {
          id: "open-monitors",
          label: isTr ? "Ekranlar (Çözünürlük · Hz · Döndür · Yansıt)" : "Displays & Monitors (Res · Hz · Rotate · Extend)",
          tag: "PANEL",
          icon: <Monitor size={13} />,
          action: () => onOpenPopover?.("monitors"),
        },
        {
          id: "open-audio-mixer",
          label: isTr ? "Ses Mikseri (Uygulama Bazlı Ses & Mikrofon)" : "Audio Mixer (Per-App Streams & Mic)",
          tag: "MIXER",
          icon: <Volume2 size={13} />,
          action: () => onOpenPopover?.("audio"),
        },
        {
          id: "open-power",
          label: isTr ? "Güç Planı & Batarya" : "Power Plan & Battery",
          tag: powerState ? powerState.powerProfile.toUpperCase() : "POWER",
          icon: <Power size={13} />,
          action: () => onOpenPopover?.("power"),
        },
        {
          id: "vol-up",
          label: isTr ? "Ses +10%" : "Volume +10%",
          tag: quickCtrl ? `${quickCtrl.volumePercent}%` : undefined,
          action: async () => {
            const st = await dockBridge.getQuickControlsState();
            const nextVol = Math.min(100, st.volumePercent + 10);
            await dockBridge.setSystemVolume(nextVol);
            setQuickCtrl({ ...st, volumePercent: nextVol, isMuted: false });
          },
        },
        {
          id: "vol-down",
          label: isTr ? "Ses -10%" : "Volume -10%",
          tag: quickCtrl ? `${quickCtrl.volumePercent}%` : undefined,
          action: async () => {
            const st = await dockBridge.getQuickControlsState();
            const nextVol = Math.max(0, st.volumePercent - 10);
            await dockBridge.setSystemVolume(nextVol);
            setQuickCtrl({ ...st, volumePercent: nextVol, isMuted: nextVol === 0 });
          },
        },
        {
          id: "mute",
          label: isTr ? "Sesi Kapat / Aç" : "Toggle Mute",
          tag: quickCtrl ? (quickCtrl.isMuted ? "MUTED" : "ON") : undefined,
          action: async () => {
            const st = await dockBridge.getQuickControlsState();
            const nextMuted = !st.isMuted;
            await dockBridge.setSystemMuted(nextMuted);
            setQuickCtrl({ ...st, isMuted: nextMuted });
          },
        },
        {
          id: "wifi",
          label: "Wi-Fi",
          tag: quickCtrl ? (quickCtrl.wifiConnected ? "ON" : "OFF") : undefined,
          action: async () => {
            const st = await dockBridge.getQuickControlsState();
            const nextWifi = !st.wifiConnected;
            await dockBridge.toggleSystemRadio("wifi", nextWifi);
            setQuickCtrl({ ...st, wifiConnected: nextWifi });
            setStatus(`Wi-Fi ${nextWifi ? "ON" : "OFF"}`);
          },
        },
        {
          id: "bt",
          label: "Bluetooth",
          tag: quickCtrl ? (quickCtrl.bluetoothEnabled ? "ON" : "OFF") : undefined,
          action: async () => {
            const st = await dockBridge.getQuickControlsState();
            const nextBt = !st.bluetoothEnabled;
            await dockBridge.toggleSystemRadio("bluetooth", nextBt);
            setQuickCtrl({ ...st, bluetoothEnabled: nextBt });
            setStatus(`Bluetooth ${nextBt ? "ON" : "OFF"}`);
          },
        },
        {
          id: "caffeine",
          label: isTr ? "Caffeine (Uykuyu Engelle)" : "Caffeine (Keep Awake)",
          tag: powerState ? (powerState.caffeineActive ? "ON" : "OFF") : undefined,
          action: async () => {
            const p = await dockBridge.getPowerStatus();
            const next = !p.caffeineActive;
            await dockBridge.setCaffeine(next, 0);
            setPowerState({ ...p, caffeineActive: next });
            void dockBridge.emitSwayOsd("CAFFEINE", next ? "ON" : "OFF", null).catch(() => {});
          },
        },
        {
          id: "night",
          label: isTr ? "Gece Işığı (3600K)" : "Night Light (3600K)",
          tag: powerState ? (powerState.nightLightEnabled ? "ON" : "OFF") : undefined,
          action: async () => {
            const p = await dockBridge.getPowerStatus();
            const next = !p.nightLightEnabled;
            await dockBridge.setNightLight(next, 3600);
            setPowerState({ ...p, nightLightEnabled: next });
            void dockBridge.emitSwayOsd("NIGHT", next ? "3600K" : "OFF", null).catch(() => {});
          },
        },
        {
          id: "full-settings",
          label: isTr ? "Tüm Ayarları Aç" : "Open Full Settings",
          icon: <Settings size={13} />,
          action: () => onOpenSettings("os"),
        },
      ];
    } else if (page === "install") {
      rawList = [
        {
          id: "install-all",
          label: isTr ? "Eksik Dev Stack Araçlarını Kur (winget)" : "Install All Missing Dev Stack Tools (winget)",
          tag: "BATCH",
          icon: <Download size={13} />,
          action: async () => {
            const msg = await dockBridge.installDevStackTool("all");
            setStatus(msg);
          },
        },
        ...devStack.map((t) => ({
          id: t.id,
          label: t.name,
          meta: t.description,
          tag: t.installed ? "OK" : "INSTALL",
          icon: <Terminal size={13} />,
          action: async () => {
            if (t.installed) {
              setStatus(`${t.name} ${isTr ? "zaten kurulu." : "is already installed."}`);
              return;
            }
            const msg = await dockBridge.installDevStackTool(t.id);
            setStatus(msg);
          },
        })),
        {
          id: "windhawk",
          label: "Install Windhawk (Native Explorer & Start XAML)",
          meta: "winget install RamenSoftware.Windhawk",
          tag: "XAML",
          icon: <Cpu size={13} />,
          action: async () => {
            await dockBridge.installWindhawk();
            setStatus("Launched Windhawk winget installer.");
          },
        },
      ];
    } else if (page === "capture") {
      rawList = [
        {
          id: "agent-center",
          label: "AI Agent Center",
          meta: "Claude Code · Cursor · Codex · Pico AI",
          icon: <Bot size={13} />,
          action: async () => {
            await dockBridge.toggleAgentCenter(true);
            onClose();
          },
        },
        {
          id: "files",
          label: isTr ? "Dosyalar (Files)" : "Open Files Browser",
          meta: isTr ? "Sekmeli + Canlı Kod & Görsel Önizleme" : "Multi-tab + Live Code/Image Inspector",
          icon: <LayoutGrid size={13} />,
          action: () => {
            onOpenFiles();
            onClose();
          },
        },
        {
          id: "clipboard",
          label: isTr ? "Pano Geçmişi" : "Clipboard History",
          icon: <ClipboardList size={13} />,
          action: () => onOpenPopover?.("clipboard"),
        },
        {
          id: "notes",
          label: isTr ? "Hızlı Notlar" : "Quick Notes",
          icon: <ListTodo size={13} />,
          action: () => onOpenPopover?.("notes"),
        },
        {
          id: "vibe",
          label: isTr ? "Deep Vibe Odak" : "Deep Vibe Focus",
          icon: <Sparkles size={13} />,
          action: () => onOpenPopover?.("vibe"),
        },
        {
          id: "snip",
          label: isTr ? "Ekran Görüntüsü (Bölge Seç)" : "Region Screenshot (Snip)",
          meta: "ms-screenclip:",
          icon: <Camera size={13} />,
          action: async () => {
            await dockBridge.triggerScreenSnip();
            onClose();
          },
        },
        {
          id: "full-shot",
          label: isTr ? "Tam Ekran Görüntüsü (Anında Kaydet + Kopyala)" : "Fullscreen Screenshot (Instant Save + Copy)",
          meta: "Pictures\\VeliqCaptures",
          tag: "PNG",
          icon: <Camera size={13} />,
          action: async () => {
            await dockBridge.captureFullscreenScreenshot();
            onClose();
          },
        },
        {
          id: "ocr-clip",
          label: isTr ? "Panodaki Görselden Metin Çek (Lokal OCR)" : "Extract Text from Clipboard Image (Offline OCR)",
          meta: isTr ? "Windows WinRT OCR · İnternetsiz, sonucu panoya kopyalar" : "Windows WinRT OCR · 100% offline, copies text to clipboard",
          tag: "OCR",
          icon: <ScanText size={13} />,
          action: async () => {
            const res = await dockBridge.ocrClipboardImage();
            setStatus(
              isTr
                ? `OCR kopyalandı: "${res.text.slice(0, 64)}${res.text.length > 64 ? "…" : ""}"`
                : `OCR copied: "${res.text.slice(0, 64)}${res.text.length > 64 ? "…" : ""}"`
            );
          },
        },
        {
          id: "screen-rec",
          label: recState?.recording
            ? isTr
              ? `Ekran Kaydını Durdur (${recState.elapsedSecs}s)`
              : `Stop Screen Recording (${recState.elapsedSecs}s)`
            : isTr
              ? "Ekran Kaydı Başlat (MP4)"
              : "Start Screen Recording (MP4)",
          meta: recState?.recording
            ? recState.outputPath ?? "Videos\\VeliqCaptures"
            : recState && !recState.ffmpegAvailable
              ? "FFmpeg required (winget install Gyan.FFmpeg)"
              : "Videos\\VeliqCaptures · 30fps H.264",
          tag: recState?.recording ? "REC ●" : "MP4",
          danger: Boolean(recState?.recording),
          icon: <Video size={13} />,
          action: async () => {
            const st = await dockBridge.toggleScreenRecording();
            setRecState(st);
            setStatus(
              st.recording
                ? isTr
                  ? "Ekran kaydı başladı..."
                  : "Screen recording started..."
                : isTr
                  ? `Kaydedildi: ${st.outputPath ?? ""}`
                  : `Saved: ${st.outputPath ?? ""}`
            );
          },
        },
        {
          id: "settings-os",
          label: isTr ? "Ayarlar (Masaüstü & Temalar)" : "Open Settings",
          icon: <Settings size={13} />,
          action: () => onOpenSettings("os"),
        },
      ];
    } else if (page === "system") {
      rawList = [
        {
          id: "dotfiles-copy",
          label: isTr ? "Dotfiles JSON Kopyala (veliq-dotfiles.json)" : "Copy Dotfiles JSON (veliq-dotfiles.json)",
          meta: isTr ? "Tema + tiling + Waybar + özel temaları dışa aktar" : "Export theme + tiling + Waybar + custom themes",
          tag: "COPY",
          icon: <Sparkles size={13} />,
          action: async () => {
            const json = await dockBridge.exportDotfilesJson();
            await navigator.clipboard.writeText(json);
            void dockBridge.emitSwayOsd("DOTFILES", "Copied JSON", null).catch(() => {});
            setStatus(isTr ? "veliq-dotfiles.json panoya kopyalandı." : "veliq-dotfiles.json copied to clipboard.");
          },
        },
        {
          id: "screensaver",
          label: isTr ? "Ekran Koruyucu (Screensaver)" : "Start Minimal Screensaver",
          meta: isTr ? "Tema renginde tam ekran saat & ASCII dalga" : "Theme-colored fullscreen clock & ASCII wave",
          icon: <Sparkles size={13} />,
          action: async () => {
            await dockBridge.openScreensaverWindow();
            onClose();
          },
        },
        {
          id: "lock",
          label: isTr ? "Ekranı Kilitle" : "Lock Screen",
          icon: <Lock size={13} />,
          action: async () => {
            await dockBridge.runPowerAction("lock");
            onClose();
          },
        },
        {
          id: "sleep",
          label: isTr ? "Uyku Modu" : "Suspend / Sleep",
          icon: <Moon size={13} />,
          action: async () => {
            await dockBridge.runPowerAction("sleep");
            onClose();
          },
        },
        {
          id: "hibernate",
          label: isTr ? "Hazırda Beklet (Hibernate)" : "Hibernate PC",
          tag: powerState?.hibernateEnabled ? "READY" : "OFF",
          icon: <HardDrive size={13} />,
          action: async () => {
            await dockBridge.hibernateNow();
            onClose();
          },
        },
        {
          id: "hibernate-toggle",
          label: powerState?.hibernateEnabled
            ? isTr
              ? "Hazırda Bekletmeyi Devre Dışı Bırak (UAC)"
              : "Disable Hibernation File (UAC)"
            : isTr
              ? "Hazırda Bekletmeyi Etkinleştir (UAC)"
              : "Enable Hibernation (UAC)",
          meta: "powercfg /hibernate on|off",
          icon: <HardDrive size={13} />,
          action: async () => {
            const next = await dockBridge.setHibernateEnabled(!powerState?.hibernateEnabled);
            setPowerState(next);
            setStatus(
              next.hibernateEnabled
                ? isTr
                  ? "Hazırda bekletme etkinleştirildi."
                  : "Hibernation enabled."
                : isTr
                  ? "Hazırda bekletme devre dışı bırakıldı."
                  : "Hibernation disabled."
            );
          },
        },
        {
          id: "restart",
          label: isTr ? "Bilgisayarı Yeniden Başlat" : "Restart PC",
          danger: true,
          icon: <RotateCcw size={13} />,
          action: async () => {
            await dockBridge.runPowerAction("restart");
            onClose();
          },
        },
        {
          id: "shutdown",
          label: isTr ? "Bilgisayarı Kapat" : "Shut Down PC",
          danger: true,
          icon: <Power size={13} />,
          action: async () => {
            await dockBridge.runPowerAction("shutdown");
            onClose();
          },
        },
        {
          id: "restore-win",
          label: isTr ? "Windows 11 Varsayılanlarına Dön" : "Restore Windows 11 Defaults",
          meta: isTr ? "Görev çubuğu, duvar kağıdı, köşe & kenarlıkları geri alır" : "Reverts taskbar, wallpaper, corners, borders & debloat",
          danger: true,
          icon: <Trash2 size={13} />,
          action: async () => {
            await dockBridge.restoreWindowsMode();
            onClose();
          },
        },
      ];
    }

    // Unified filter across ALL non-root submenu pages
    if (q) {
      return rawList.filter(
        (r) =>
          r.label.toLowerCase().includes(q) ||
          (r.meta && r.meta.toLowerCase().includes(q)) ||
          (r.tag && r.tag.toLowerCase().includes(q))
      );
    }
    return rawList;
  }, [page, query, mathResult, apps, webApps, themes, devStack, aiTools, quickCtrl, powerState, recState, settings, isTr]);

  const executeRow = (row: MenuRow) => {
    if (row.danger && confirmId !== row.id) {
      setConfirmId(row.id);
      setStatus(
        isTr
          ? `Onaylamak için tekrar Enter'a bas: ${row.label}`
          : `Press Enter again to confirm: ${row.label}`
      );
      return;
    }
    setConfirmId(null);
    void runSafe(row.action);
  };

  useEffect(() => {
    setSelected((prev) => Math.max(0, Math.min(prev, Math.max(0, rows.length - 1))));
  }, [rows.length]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>(".om-row.is-selected");
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [selected, page]);

  // Capture-phase window keydown listener so focus drops never break navigation & Escape NEVER leaks to DockPanelHost
  const stateRef = useRef({ page, query, rows, selected, stackLen: stack.length, confirmId });
  stateRef.current = { page, query, rows, selected, stackLen: stack.length, confirmId };

  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      const cur = stateRef.current;
      if (cur.page === "webapps-add") {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopImmediatePropagation();
          popPage();
        }
        return;
      }

      if (e.key === "ArrowDown") {
        e.preventDefault();
        e.stopImmediatePropagation();
        setConfirmId(null);
        setSelected((i) => (cur.rows.length ? (i + 1) % cur.rows.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        e.stopImmediatePropagation();
        setConfirmId(null);
        setSelected((i) => (cur.rows.length ? (i - 1 + cur.rows.length) % cur.rows.length : 0));
      } else if (e.key === "Enter" || (e.key === "ArrowRight" && !cur.query)) {
        const target = cur.rows[cur.selected];
        if (target && (e.key === "Enter" || target.hasSubmenu)) {
          e.preventDefault();
          e.stopImmediatePropagation();
          executeRow(target);
        }
      } else if (e.key === "Delete" && !cur.query) {
        const target = cur.rows[cur.selected];
        if (target?.onDelete) {
          e.preventDefault();
          e.stopImmediatePropagation();
          void runSafe(target.onDelete);
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (cur.confirmId) {
          setConfirmId(null);
          setStatus(null);
        } else if (cur.query) {
          setQuery("");
        } else {
          popPage();
        }
      } else if ((e.key === "Backspace" || e.key === "ArrowLeft") && !cur.query && cur.stackLen > 1) {
        e.preventDefault();
        e.stopImmediatePropagation();
        popPage();
      }
    };

    window.addEventListener("keydown", onGlobalKeyDown, true);
    return () => window.removeEventListener("keydown", onGlobalKeyDown, true);
  }, []);

  return (
    <div className="om-walker">
      <div className="om-walker-head">
        <span className="om-walker-crumb">
          {stack.map((p, idx) => (
            <React.Fragment key={`${p}-${idx}`}>
              {idx > 0 && <span className="om-walker-sep">/</span>}
              <button
                type="button"
                className="om-crumb-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => popToIndex(idx)}
              >
                {p === "root" ? "◆" : p.toUpperCase()}
              </button>
            </React.Fragment>
          ))}
        </span>
        {page !== "webapps-add" && (
          <input
            ref={inputRef}
            autoFocus
            className="om-walker-input"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelected(0);
              setConfirmId(null);
            }}
            placeholder={
              page === "root"
                ? isTr
                  ? "Uygulama, Web App, tema ara veya 12*48 yaz…"
                  : "Search apps, web apps, themes, or 12*48…"
                : isTr
                  ? `${page} içinde filtrele…`
                  : `Filter ${page}…`
            }
            spellCheck={false}
          />
        )}
        <button
          type="button"
          className="om-walker-kbd"
          onMouseDown={(e) => e.preventDefault()}
          onClick={popPage}
        >
          {stack.length > 1 ? "← BACK" : "ESC"}
        </button>
      </div>

      {status && <div className="om-walker-status">{status}</div>}

      {page === "webapps-add" ? (
        <form
          className="om-webapp-form"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSaveWebApp();
          }}
        >
          <label>
            <span>{isTr ? "UYGULAMA ADI" : "APP NAME"}</span>
            <input
              autoFocus
              value={newWebName}
              onChange={(e) => setNewWebName(e.target.value)}
              placeholder="e.g. Linear, Notion, Twitch"
            />
          </label>
          <label>
            <span>URL (https://)</span>
            <input
              value={newWebUrl}
              onChange={(e) => setNewWebUrl(e.target.value)}
              placeholder="https://linear.app"
            />
          </label>
          <div className="om-webapp-actions">
            <button type="button" className="om-btn" onClick={popPage}>
              {isTr ? "İptal" : "Cancel"}
            </button>
            <button type="submit" className="om-btn is-primary">
              {isTr ? "Kaydet ve Ekle" : "Save & Add"}
            </button>
          </div>
        </form>
      ) : (
        <div className="om-walker-list" ref={listRef}>
          {rows.length === 0 ? (
            <div className="om-walker-empty">{isTr ? "Eşleşme yok." : "No matches."}</div>
          ) : (
            rows.map((row, idx) => {
              const confirming = confirmId === row.id;
              return (
                <button
                  key={row.id}
                  type="button"
                  className={`om-row ${idx === selected ? "is-selected" : ""}${
                    row.danger ? " is-danger" : ""
                  }${confirming ? " is-confirming" : ""}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setSelected(idx)}
                  onClick={() => executeRow(row)}
                >
                  <span className="om-row-icon">{row.icon ?? <Sparkles size={12} />}</span>
                  <span className="om-row-body">
                    <strong>{row.label}</strong>
                    {row.meta && <small>{row.meta}</small>}
                  </span>
                  {row.swatches && (
                    <span className="om-swatches">
                      {row.swatches.slice(0, 3).map((hex, si) => (
                        <i key={`${hex}-${si}`} style={{ background: hex }} />
                      ))}
                    </span>
                  )}
                  {confirming ? (
                    <span className="om-row-tag">{isTr ? "ENTER = ONAYLA" : "CONFIRM?"}</span>
                  ) : (
                    row.tag && <span className="om-row-tag">{row.tag}</span>
                  )}
                  {row.onDelete && (
                    <span
                      role="button"
                      tabIndex={-1}
                      className="om-row-del"
                      title={isTr ? "Sil (Del)" : "Delete (Del)"}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => {
                        e.stopPropagation();
                        void runSafe(row.onDelete!);
                      }}
                    >
                      <Trash2 size={11} />
                    </span>
                  )}
                  {row.hasSubmenu && <ChevronRight size={13} className="om-row-arrow" />}
                </button>
              );
            })
          )}
        </div>
      )}

      <div className="om-walker-foot">
        <span>↑↓ Nav</span>
        <span>↵ / → Open</span>
        <span>← / Esc Back</span>
        <span>Win+Alt+T BSP</span>
        <span>Win+Alt+1..5 WS</span>
      </div>
    </div>
  );
};
