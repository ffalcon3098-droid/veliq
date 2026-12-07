import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AppWindow,
  Camera,
  ChevronRight,
  Cpu,
  Download,
  Globe,
  Layers,
  LayoutGrid,
  Lock,
  Moon,
  Palette,
  Plus,
  Power,
  RotateCcw,
  Settings,
  Sliders,
  Sparkles,
  Terminal,
  Trash2,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import type {
  CommunityThemeManifest,
  DevStackTool,
  DockSettings,
  InstalledAppEntry,
  WebAppEntry,
} from "../../types/dock";
import "./veliq-os.css";

interface OmarchyMenuProps {
  settings: DockSettings;
  onUpdateSettings: (next: DockSettings) => void;
  onOpenFiles: () => void;
  onOpenSettings: (category?: string) => void;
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
  action: () => void | Promise<void>;
}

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

export const OmarchyMenu: React.FC<OmarchyMenuProps> = ({
  settings,
  onUpdateSettings,
  onOpenFiles,
  onOpenSettings,
  onClose,
}) => {
  const [stack, setStack] = useState<MenuPage[]>(["root"]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [status, setStatus] = useState<string | null>(null);
  const [apps, setApps] = useState<InstalledAppEntry[]>([]);
  const [webApps, setWebApps] = useState<WebAppEntry[]>([]);
  const [themes, setThemes] = useState<CommunityThemeManifest[]>([]);
  const [devStack, setDevStack] = useState<DevStackTool[]>([]);
  const [newWebName, setNewWebName] = useState("");
  const [newWebUrl, setNewWebUrl] = useState("https://");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const page = stack[stack.length - 1];

  useEffect(() => {
    inputRef.current?.focus();
    dockBridge.listInstalledApps().then(setApps).catch(() => {});
    dockBridge.listWebApps().then(setWebApps).catch(() => {});
    dockBridge.listCommunityThemes().then(setThemes).catch(() => {});
    dockBridge.listDevStackTools().then(setDevStack).catch(() => {});
  }, []);

  const pushPage = (next: MenuPage) => {
    setStack((s) => [...s, next]);
    setQuery("");
    setSelected(0);
    setStatus(null);
  };

  const popPage = () => {
    if (stack.length > 1) {
      setStack((s) => s.slice(0, -1));
      setQuery("");
      setSelected(0);
      setStatus(null);
    } else {
      onClose();
    }
  };

  const applyTheme = async (ct: CommunityThemeManifest) => {
    const next: DockSettings = {
      ...settings,
      theme: "dark-glass",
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

  const mathResult = useMemo(() => evalQuickMath(query), [query]);

  const rows: MenuRow[] = useMemo(() => {
    const q = query.trim().toLowerCase();

    // Global fuzzy search across apps, web apps, themes & core commands when on root with query
    if (page === "root" && q) {
      const results: MenuRow[] = [];
      if (mathResult !== null) {
        results.push({
          id: "math",
          label: `= ${mathResult}`,
          meta: "Enter to copy result",
          tag: "CALC",
          icon: <Sparkles size={13} />,
          action: async () => {
            try {
              await navigator.clipboard.writeText(mathResult);
            } catch {
              // ignore
            }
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
            action: () => {
              void dockBridge.launchWebApp(wa.url).catch(() => {});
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
            action: () => {
              void dockBridge.launchInstalledApp(app.path).catch(() => {});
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
      const quickCmds: Array<{ label: string; keys: string; tag: string; run: () => void | Promise<void> }> = [
        {
          label: "Pure Omarchy Mode (BSP + 30px Bar + Sharp Corners)",
          keys: "pure omarchy hyprland escape",
          tag: "MODE",
          run: async () => {
            const updated = await dockBridge.activatePureOmarchyPreset(settings.activeCommunityTheme);
            onUpdateSettings(updated);
            onClose();
          },
        },
        {
          label: "Toggle Auto-BSP Tiling",
          keys: "bsp tiling tile float",
          tag: "WM",
          run: () => {
            onUpdateSettings({ ...settings, autoTiling: !settings.autoTiling });
            onClose();
          },
        },
        {
          label: "Toggle Sharp 0px Window Corners",
          keys: "sharp corners square border dwm",
          tag: "STYLE",
          run: () => {
            onUpdateSettings({ ...settings, sharpWindowCorners: !settings.sharpWindowCorners });
            onClose();
          },
        },
        {
          label: "Open Files Browser",
          keys: "files explorer folder",
          tag: "APP",
          run: () => {
            onOpenFiles();
            onClose();
          },
        },
        {
          label: "Open Settings",
          keys: "settings preferences config",
          tag: "SYS",
          run: () => {
            onOpenSettings("os");
          },
        },
        {
          label: "Restore Windows 11 Defaults",
          keys: "restore reset windows default",
          tag: "SYS",
          run: async () => {
            const updated = await dockBridge.restoreWindowsMode();
            onUpdateSettings(updated);
            onClose();
          },
        },
      ];
      for (const c of quickCmds) {
        if (c.label.toLowerCase().includes(q) || c.keys.includes(q)) {
          results.push({
            id: `cmd:${c.label}`,
            label: c.label,
            tag: c.tag,
            icon: <Terminal size={13} />,
            action: c.run,
          });
        }
      }
      return results;
    }

    if (page === "root") {
      return [
        {
          id: "apps",
          label: "Apps",
          meta: `${apps.length} installed · or start typing`,
          hasSubmenu: true,
          icon: <LayoutGrid size={13} />,
          action: () => pushPage("apps"),
        },
        {
          id: "webapps",
          label: "Web Apps",
          meta: "Chromeless --app windows (ChatGPT, GitHub, YouTube…)",
          hasSubmenu: true,
          icon: <Globe size={13} />,
          action: () => pushPage("webapps"),
        },
        {
          id: "style",
          label: "Style",
          meta: "Themes · Pure Omarchy Mode · Sharp Corners · Gap",
          hasSubmenu: true,
          icon: <Palette size={13} />,
          action: () => pushPage("style"),
        },
        {
          id: "window",
          label: "Window",
          meta: "BSP · Monocle · Float · Swap Master · Workspaces",
          hasSubmenu: true,
          icon: <Layers size={13} />,
          action: () => pushPage("window"),
        },
        {
          id: "setup",
          label: "Setup",
          meta: "Audio · Wi-Fi · Bluetooth · Night Light · Caffeine",
          hasSubmenu: true,
          icon: <Sliders size={13} />,
          action: () => pushPage("setup"),
        },
        {
          id: "install",
          label: "Install",
          meta: "Arch Dev Stack (winget) · Windhawk XAML",
          hasSubmenu: true,
          icon: <Download size={13} />,
          action: () => pushPage("install"),
        },
        {
          id: "capture",
          label: "Capture & Files",
          meta: "Region Screenshot · Files · Full Settings",
          hasSubmenu: true,
          icon: <Camera size={13} />,
          action: () => pushPage("capture"),
        },
        {
          id: "system",
          label: "System",
          meta: "Dotfiles · Lock · Sleep · Restart · Shutdown · Restore",
          hasSubmenu: true,
          icon: <Power size={13} />,
          action: () => pushPage("system"),
        },
      ];
    }

    if (page === "apps") {
      return apps
        .filter((a) => !q || a.name.toLowerCase().includes(q))
        .slice(0, 60)
        .map((a) => ({
          id: a.path,
          label: a.name,
          meta: a.category,
          icon: <AppWindow size={13} />,
          action: () => {
            void dockBridge.launchInstalledApp(a.path).catch(() => {});
            onClose();
          },
        }));
    }

    if (page === "webapps") {
      const list: MenuRow[] = [
        {
          id: "add-webapp",
          label: "+ Create Borderless Web App",
          meta: "Add any https:// site as a chromeless tiled app",
          tag: "NEW",
          icon: <Plus size={13} />,
          action: () => pushPage("webapps-add"),
        },
      ];
      for (const wa of webApps) {
        if (q && !wa.name.toLowerCase().includes(q) && !wa.url.toLowerCase().includes(q)) continue;
        list.push({
          id: wa.id,
          label: wa.name,
          meta: wa.url.replace(/^https?:\/\//, ""),
          tag: wa.category.toUpperCase(),
          icon: <Globe size={13} />,
          action: () => {
            void dockBridge.launchWebApp(wa.url).catch(() => {});
            onClose();
          },
        });
      }
      return list;
    }

    if (page === "style") {
      return [
        {
          id: "themes",
          label: "Themes",
          meta: `Active: ${settings.activeCommunityTheme || settings.theme}`,
          hasSubmenu: true,
          icon: <Palette size={13} />,
          action: () => pushPage("themes"),
        },
        {
          id: "mode",
          label: "Desktop Layout Mode",
          meta: settings.hideBottomDock ? "Pure Omarchy" : "Waybar + Dock",
          hasSubmenu: true,
          icon: <Sparkles size={13} />,
          action: () => pushPage("mode"),
        },
        {
          id: "corners",
          label: "Window Corners (Win11 DWM)",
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
          label: "Active Window Border + Titlebar Theme",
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
          label: "Tiling Gap",
          meta: `${settings.tilingGapPx ?? 10}px`,
          hasSubmenu: true,
          icon: <LayoutGrid size={13} />,
          action: () => pushPage("gap"),
        },
      ];
    }

    if (page === "themes") {
      return themes
        .filter((t) => !q || t.name.toLowerCase().includes(q))
        .map((ct) => ({
          id: ct.id,
          label: ct.name,
          meta: ct.tagline,
          swatches: ct.swatches,
          tag: settings.activeCommunityTheme === ct.id ? "ACTIVE" : undefined,
          action: () => applyTheme(ct),
        }));
    }

    if (page === "mode") {
      return [
        {
          id: "pure-omarchy",
          label: "Pure Omarchy (Escape Windows)",
          meta: "Auto-BSP + 30px Waybar + Hide Dock + Sharp Corners + Win Menu",
          tag: settings.minimalBarMode && settings.hideBottomDock && settings.autoTiling ? "ACTIVE" : "1-CLICK",
          icon: <Sparkles size={13} />,
          action: async () => {
            const updated = await dockBridge.activatePureOmarchyPreset(settings.activeCommunityTheme);
            onUpdateSettings(updated);
            onClose();
          },
        },
        {
          id: "balanced",
          label: "Balanced (Waybar + Bottom Dock)",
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
          label: settings.hideBottomDock ? "Show Bottom Dock" : "Hide Bottom Dock",
          meta: "Toggle bottom dock visibility",
          icon: <AppWindow size={13} />,
          action: () => {
            onUpdateSettings({ ...settings, hideBottomDock: !settings.hideBottomDock });
            onClose();
          },
        },
      ];
    }

    if (page === "gap") {
      return [0, 4, 6, 8, 12, 16, 20].map((px) => ({
        id: `gap-${px}`,
        label: `${px}px gap`,
        tag: (settings.tilingGapPx ?? 10) === px ? "ACTIVE" : undefined,
        action: () => {
          onUpdateSettings({ ...settings, tilingGapPx: px });
          void dockBridge.emitSwayOsd("GAP", `${px}px`, null).catch(() => {});
          popPage();
        },
      }));
    }

    if (page === "window") {
      return [
        {
          id: "bsp",
          label: settings.autoTiling ? "Disable Auto-BSP Tiling" : "Enable Auto-BSP Tiling",
          meta: "Ctrl+Alt+T",
          tag: settings.autoTiling ? "ON" : "OFF",
          action: () => {
            onUpdateSettings({ ...settings, autoTiling: !settings.autoTiling });
            onClose();
          },
        },
        {
          id: "monocle",
          label: "Toggle Monocle Focus",
          meta: "Ctrl+Alt+Z",
          action: () => {
            void dockBridge.toggleActiveMonocle().catch(() => {});
            onClose();
          },
        },
        {
          id: "float",
          label: "Toggle Active Window Float",
          meta: "Ctrl+Alt+F",
          action: () => {
            void dockBridge.toggleActiveFloat().catch(() => {});
            onClose();
          },
        },
        {
          id: "master",
          label: "Swap Active with Master Pane",
          meta: "Ctrl+Alt+S",
          action: () => {
            void dockBridge.swapActiveMaster().catch(() => {});
            onClose();
          },
        },
        {
          id: "grow",
          label: "Master Split +5%",
          meta: "Ctrl+Alt+]",
          action: () => {
            void dockBridge.adjustTilerRatio(0.05).catch(() => {});
          },
        },
        {
          id: "shrink",
          label: "Master Split -5%",
          meta: "Ctrl+Alt+[",
          action: () => {
            void dockBridge.adjustTilerRatio(-0.05).catch(() => {});
          },
        },
        {
          id: "retile",
          label: "Retile Workspace Now",
          meta: "Recompute BSP grid",
          action: () => {
            void dockBridge.retileNow().catch(() => {});
            onClose();
          },
        },
      ];
    }

    if (page === "setup") {
      return [
        {
          id: "vol-up",
          label: "Volume +10%",
          action: async () => {
            const st = await dockBridge.getQuickControlsState();
            await dockBridge.setSystemVolume(Math.min(100, st.volumePercent + 10));
          },
        },
        {
          id: "vol-down",
          label: "Volume -10%",
          action: async () => {
            const st = await dockBridge.getQuickControlsState();
            await dockBridge.setSystemVolume(Math.max(0, st.volumePercent - 10));
          },
        },
        {
          id: "mute",
          label: "Toggle Mute",
          action: async () => {
            const st = await dockBridge.getQuickControlsState();
            await dockBridge.setSystemMuted(!st.isMuted);
          },
        },
        {
          id: "wifi",
          label: "Toggle Wi-Fi",
          action: async () => {
            const st = await dockBridge.getQuickControlsState();
            await dockBridge.toggleSystemRadio("wifi", !st.wifiConnected);
            setStatus(`Wi-Fi ${!st.wifiConnected ? "enabled" : "disabled"}`);
          },
        },
        {
          id: "bt",
          label: "Toggle Bluetooth",
          action: async () => {
            const st = await dockBridge.getQuickControlsState();
            await dockBridge.toggleSystemRadio("bluetooth", !st.bluetoothEnabled);
            setStatus(`Bluetooth ${!st.bluetoothEnabled ? "enabled" : "disabled"}`);
          },
        },
        {
          id: "caffeine",
          label: "Toggle Caffeine (Keep Awake)",
          action: async () => {
            const p = await dockBridge.getPowerStatus();
            await dockBridge.setCaffeine(!p.caffeineActive, 0);
            void dockBridge.emitSwayOsd("CAFFEINE", !p.caffeineActive ? "ON" : "OFF", null).catch(() => {});
          },
        },
        {
          id: "night",
          label: "Toggle Night Light (3600K)",
          action: async () => {
            const p = await dockBridge.getPowerStatus();
            await dockBridge.setNightLight(!p.nightLightEnabled, 3600);
            void dockBridge.emitSwayOsd("NIGHT", !p.nightLightEnabled ? "3600K" : "OFF", null).catch(() => {});
          },
        },
        {
          id: "full-settings",
          label: "Open Full Settings Window",
          icon: <Settings size={13} />,
          action: () => onOpenSettings("os"),
        },
      ];
    }

    if (page === "install") {
      const list: MenuRow[] = [
        {
          id: "install-all",
          label: "Install All Missing Dev Stack Tools (winget)",
          tag: "BATCH",
          icon: <Download size={13} />,
          action: async () => {
            const msg = await dockBridge.installDevStackTool("all");
            setStatus(msg);
          },
        },
      ];
      for (const t of devStack) {
        list.push({
          id: t.id,
          label: t.name,
          meta: t.description,
          tag: t.installed ? "OK" : "INSTALL",
          icon: <Terminal size={13} />,
          action: async () => {
            if (t.installed) {
              setStatus(`${t.name} is already installed.`);
              return;
            }
            const msg = await dockBridge.installDevStackTool(t.id);
            setStatus(msg);
          },
        });
      }
      list.push({
        id: "windhawk",
        label: "Install Windhawk (Native Explorer & Start XAML)",
        meta: "winget install RamenSoftware.Windhawk",
        tag: "XAML",
        icon: <Cpu size={13} />,
        action: async () => {
          await dockBridge.installWindhawk();
          setStatus("Launched Windhawk winget installer.");
        },
      });
      return list;
    }

    if (page === "capture") {
      return [
        {
          id: "snip",
          label: "Region Screenshot",
          meta: "ms-screenclip:",
          icon: <Camera size={13} />,
          action: () => {
            void dockBridge.triggerScreenSnip().catch(() => {});
            onClose();
          },
        },
        {
          id: "files",
          label: "Open Files Browser",
          meta: "Multi-tab + Live Code/Image Inspector",
          icon: <LayoutGrid size={13} />,
          action: () => {
            onOpenFiles();
            onClose();
          },
        },
        {
          id: "settings-os",
          label: "Open Settings (Desktop & Themes)",
          icon: <Settings size={13} />,
          action: () => onOpenSettings("os"),
        },
      ];
    }

    if (page === "system") {
      return [
        {
          id: "dotfiles-copy",
          label: "Copy Dotfiles JSON (veliq-dotfiles.json)",
          meta: "Export theme + tiling + Waybar + custom themes",
          tag: "COPY",
          icon: <Sparkles size={13} />,
          action: async () => {
            const json = await dockBridge.exportDotfilesJson();
            await navigator.clipboard.writeText(json);
            void dockBridge.emitSwayOsd("DOTFILES", "Copied JSON", null).catch(() => {});
            setStatus("veliq-dotfiles.json copied to clipboard.");
          },
        },
        {
          id: "lock",
          label: "Lock Screen",
          icon: <Lock size={13} />,
          action: () => {
            void dockBridge.runPowerAction("lock").catch(() => {});
            onClose();
          },
        },
        {
          id: "sleep",
          label: "Suspend / Sleep",
          icon: <Moon size={13} />,
          action: () => {
            void dockBridge.runPowerAction("sleep").catch(() => {});
            onClose();
          },
        },
        {
          id: "restart",
          label: "Restart PC",
          danger: true,
          icon: <RotateCcw size={13} />,
          action: () => {
            void dockBridge.runPowerAction("restart").catch(() => {});
            onClose();
          },
        },
        {
          id: "shutdown",
          label: "Shut Down PC",
          danger: true,
          icon: <Power size={13} />,
          action: () => {
            void dockBridge.runPowerAction("shutdown").catch(() => {});
            onClose();
          },
        },
        {
          id: "restore-win",
          label: "Restore Windows 11 Defaults",
          meta: "Reverts taskbar, wallpaper, corners, borders & debloat",
          danger: true,
          icon: <Trash2 size={13} />,
          action: async () => {
            const updated = await dockBridge.restoreWindowsMode();
            onUpdateSettings(updated);
            onClose();
          },
        },
      ];
    }

    return [];
  }, [page, query, mathResult, apps, webApps, themes, devStack, settings]);

  useEffect(() => {
    setSelected((prev) => Math.max(0, Math.min(prev, Math.max(0, rows.length - 1))));
  }, [rows.length]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>(".om-row.is-selected");
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [selected, page]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (page === "webapps-add") {
      if (e.key === "Escape") {
        e.preventDefault();
        popPage();
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelected((i) => (rows.length ? (i + 1) % rows.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelected((i) => (rows.length ? (i - 1 + rows.length) % rows.length : 0));
    } else if (e.key === "Enter" || (e.key === "ArrowRight" && !query)) {
      const target = rows[selected];
      if (target && (e.key === "Enter" || target.hasSubmenu)) {
        e.preventDefault();
        void target.action();
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      if (query) setQuery("");
      else popPage();
    } else if ((e.key === "Backspace" || e.key === "ArrowLeft") && !query && stack.length > 1) {
      e.preventDefault();
      popPage();
    }
  };

  return (
    <div className="om-walker" onKeyDown={onKeyDown}>
      <div className="om-walker-head">
        <span className="om-walker-crumb">
          {stack.map((p, idx) => (
            <React.Fragment key={`${p}-${idx}`}>
              {idx > 0 && <span className="om-walker-sep">/</span>}
              <span>{p === "root" ? "◆" : p.toUpperCase()}</span>
            </React.Fragment>
          ))}
        </span>
        {page !== "webapps-add" && (
          <input
            ref={inputRef}
            className="om-walker-input"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelected(0);
            }}
            placeholder={
              page === "root"
                ? "Search apps, web apps, themes, or 12*48…"
                : `Filter ${page}…`
            }
            spellCheck={false}
          />
        )}
        <span className="om-walker-kbd">{stack.length > 1 ? "← BACK" : "ESC"}</span>
      </div>

      {status && <div className="om-walker-status">{status}</div>}

      {page === "webapps-add" ? (
        <div className="om-webapp-form">
          <label>
            <span>APP NAME</span>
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
              Cancel
            </button>
            <button
              type="button"
              className="om-btn is-primary"
              onClick={async () => {
                try {
                  const next = await dockBridge.saveWebApp(newWebName, newWebUrl, "Web");
                  setWebApps(next);
                  setNewWebName("");
                  setNewWebUrl("https://");
                  popPage();
                } catch (err) {
                  setStatus(err instanceof Error ? err.message : String(err));
                }
              }}
            >
              Save & Add
            </button>
          </div>
        </div>
      ) : (
        <div className="om-walker-list" ref={listRef}>
          {rows.length === 0 ? (
            <div className="om-walker-empty">No matches.</div>
          ) : (
            rows.map((row, idx) => (
              <button
                key={row.id}
                type="button"
                className={`om-row ${idx === selected ? "is-selected" : ""}${
                  row.danger ? " is-danger" : ""
                }`}
                onMouseEnter={() => setSelected(idx)}
                onClick={() => void row.action()}
              >
                <span className="om-row-icon">{row.icon ?? <Sparkles size={12} />}</span>
                <span className="om-row-body">
                  <strong>{row.label}</strong>
                  {row.meta && <small>{row.meta}</small>}
                </span>
                {row.swatches && (
                  <span className="om-swatches">
                    {row.swatches.slice(0, 3).map((hex) => (
                      <i key={hex} style={{ background: hex }} />
                    ))}
                  </span>
                )}
                {row.tag && <span className="om-row-tag">{row.tag}</span>}
                {row.hasSubmenu && <ChevronRight size={13} className="om-row-arrow" />}
              </button>
            ))
          )}
        </div>
      )}

      <div className="om-walker-foot">
        <span>↑↓ Navigate</span>
        <span>↵ / → Open</span>
        <span>← / Esc Back</span>
        <span>Ctrl+Alt+T BSP</span>
        <span>Ctrl+Alt+1..5 WS</span>
      </div>
    </div>
  );
};
