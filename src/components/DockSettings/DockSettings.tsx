import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCopy,
  Download,
  ExternalLink,
  FileCode2,
  FolderOpen,
  Info,
  Keyboard,
  LayoutGrid,
  Monitor,
  Moon,
  Palette,
  Pin,
  Power,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Terminal,
  Upload,
  X,
} from "lucide-react";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { dockBridge } from "../../bridge/dockBridge";
import { LANGUAGE_OPTIONS, normalizeLanguage } from "../../i18n/types";
import { useI18n } from "../../i18n/useI18n";
import type {
  AppGroup,
  AppGroupingMode,
  AppLanguage,
  DockLayoutStyle,
  DockMode,
  DockPosition,
  DockSettings as DockSettingsType,
  DockTheme,
  DockZoneLayout,
  ElementAppearanceConfig,
  IndustrialTargetDevice,
  MmoEventPreset,
  MonitorInfo,
  StudioSurface,
  TaskbarStateInfo,
  WorkspaceKitId,
} from "../../types/dock";
import {
  getWorkspaceKitMeta,
  isWidgetAllowedInKit,
} from "../../kits/workspaceKits";
import {
  DEFAULT_ELEMENT_APPEARANCE,
  resolveEffectiveSurface,
} from "../../utils/atelierTheme";
import {
  THEME_PRESETS,
  applyThemePresetToSettings,
  detectActiveThemePreset,
} from "../../themes/themePresets";
import { WIDGET_REGISTRY } from "../../widgets/registry";
import { AppearanceElementEditor } from "./AppearanceElementEditor";
import { DockEditorTab } from "./DockEditorTab";
import { DockPluginsManager } from "./DockPluginsManager";
import { KitSelectorBar } from "./KitSelectorBar";
import { LocalAiSettingsTab } from "./LocalAiSettingsTab";

interface DockSettingsProps {
  settings: DockSettingsType;
  monitors: MonitorInfo[];
  taskbarState: TaskbarStateInfo;
  compositionEnabled: boolean;
  apps?: AppGroup[];
  requestedCategory?: string | null;
  onTogglePin?: (app: AppGroup) => void;
  onUpdate: (next: DockSettingsType) => void;
  onOpenTaskbarSettings: () => void;
  onRefresh: () => void;
  onClose: () => void;
  onQuit: () => void;
}

type StudioCategoryId =
  | "general"
  | "appearance"
  | "widgets"
  | "ai"
  | "system";

type GeneralSubTab = "basics" | "edit" | "pins";
type AiSubTab = "models" | "workspace" | "companion";
type SystemSubTab = "about" | "backup";

interface NavCategory {
  id: StudioCategoryId;
  enLabel: string;
  trLabel: string;
  enSub: string;
  trSub: string;
  icon: React.ReactNode;
}

interface SearchEntry {
  id: string;
  category: StudioCategoryId;
  subTab?: string;
  categoryLabel: string;
  title: string;
  description: string;
  keywords: string;
  openSection?: "advancedStyle" | "geometry" | "feeds" | "companionAdv";
}

const CLASSIC_PRESETS: ReadonlyArray<{
  id: DockTheme;
  label: string;
  desc: string;
  bg: string;
  border: string;
}> = [
  {
    id: "dark-glass",
    label: "Graphite Glass",
    desc: "Balanced dark frosted surface",
    bg: "linear-gradient(135deg, rgba(32,36,48,0.95), rgba(16,18,26,0.98))",
    border: "rgba(255,255,255,0.22)",
  },
  {
    id: "midnight-glass",
    label: "Midnight Navy",
    desc: "Deep sapphire smoked tint",
    bg: "linear-gradient(135deg, rgba(16,28,58,0.95), rgba(9,14,30,0.98))",
    border: "rgba(147,197,253,0.34)",
  },
  {
    id: "ios-glass",
    label: "iOS Frosted",
    desc: "Crisp neutral translucent shell",
    bg: "linear-gradient(135deg, rgba(56,60,72,0.88), rgba(28,30,38,0.94))",
    border: "rgba(255,255,255,0.28)",
  },
  {
    id: "light-glass",
    label: "Light Frost",
    desc: "Bright day surface with ink icons",
    bg: "linear-gradient(135deg, rgba(241,245,249,0.94), rgba(203,213,225,0.92))",
    border: "rgba(15,23,42,0.24)",
  },
  {
    id: "emerald-tint",
    label: "Emerald Tint",
    desc: "Low-glare forest glass surface",
    bg: "linear-gradient(135deg, rgba(16,46,38,0.95), rgba(10,24,20,0.98))",
    border: "rgba(74,222,128,0.34)",
  },
  {
    id: "solid-dark",
    label: "Solid Graphite",
    desc: "Opaque high-contrast matte obsidian",
    bg: "#16181f",
    border: "rgba(255,255,255,0.16)",
  },
];

const ARCHITECTURE_CARDS: ReadonlyArray<{
  id: DockTheme;
  title: string;
  sub: string;
}> = [
  {
    id: "pastel-chalk",
    title: "Pastel Chalk",
    sub: "Soft matte paper + crayon rose, lavender & mint",
  },
  {
    id: "pixel-bit",
    title: "8-Bit Digital",
    sub: "Sharp 2px pixel frame + phosphor mint & amber",
  },
  {
    id: "editorial-mono",
    title: "Editorial Quiet",
    sub: "Minimal hairline frame & calm luminance",
  },
  {
    id: "split-islands",
    title: "Split Islands",
    sub: "3 floating capsules (Apps · Live · System)",
  },
  {
    id: "monolith-hud",
    title: "Monolith Blade",
    sub: "Sharp precision console + top laser rail",
  },
  {
    id: "aurora-glass",
    title: "Aurora Glass",
    sub: "Luminous indigo pill + iridescent rim glow",
  },
];

const DEV_WIDGET_IDS = new Set([
  "agents",
  "vibe",
  "ports",
  "git",
  "snippets",
  "eyedropper",
  "logs",
  "docker",
  "github",
]);

const NAV_CATEGORIES: ReadonlyArray<NavCategory> = [
  {
    id: "general",
    enLabel: "General & Dock",
    trLabel: "Genel & Dock",
    enSub: "Position, sizing, behavior, zones & pinned apps",
    trSub: "Konum, boyut, davranış, düzen ve sabit uygulamalar",
    icon: <SlidersHorizontal size={15} />,
  },
  {
    id: "appearance",
    enLabel: "Appearance",
    trLabel: "Görünüm",
    enSub: "Themes, architecture & fine material controls",
    trSub: "Hazır temalar, mimari ve gelişmiş görünüm",
    icon: <Palette size={15} />,
  },
  {
    id: "widgets",
    enLabel: "Widgets & Kits",
    trLabel: "Widget & Kitler",
    enSub: "Workspace kits, dock modules, plugins & feeds",
    trSub: "Çalışma kitleri, modüller, eklentiler ve kaynaklar",
    icon: <LayoutGrid size={15} />,
  },
  {
    id: "ai",
    enLabel: "AI & Connect",
    trLabel: "AI & Bağlantı",
    enSub: "Local AI models, Agent Center, Vibe & mobile companion",
    trSub: "Yerel modeller, Agent Center, Vibe ve telefon bağlantısı",
    icon: <Sparkles size={15} />,
  },
  {
    id: "system",
    enLabel: "System",
    trLabel: "Sistem",
    enSub: "Updates, backup, monitors, shortcuts & exit",
    trSub: "Güncelleme, yedekleme, ekranlar, kısayollar ve çıkış",
    icon: <Info size={15} />,
  },
];

function resolveRequestedRoute(raw: string | null | undefined): {
  category: StudioCategoryId;
  generalSub?: GeneralSubTab;
  aiSub?: AiSubTab;
  systemSub?: SystemSubTab;
} {
  switch (raw) {
    case "general":
    case "behavior":
      return { category: "general", generalSub: "basics" };
    case "edit":
      return { category: "general", generalSub: "edit" };
    case "pins":
      return { category: "general", generalSub: "pins" };
    case "appearance":
      return { category: "appearance" };
    case "widgets":
      return { category: "widgets" };
    case "ai":
    case "local_ai":
      return { category: "ai", aiSub: "models" };
    case "dev":
      return { category: "ai", aiSub: "workspace" };
    case "companion":
      return { category: "ai", aiSub: "companion" };
    case "backup":
      return { category: "system", systemSub: "backup" };
    case "system":
    case "about":
      return { category: "system", systemSub: "about" };
    default:
      return { category: "general", generalSub: "basics" };
  }
}

const SEARCH_INDEX: ReadonlyArray<SearchEntry> = [
  {
    id: "interface-language",
    category: "general",
    subTab: "basics",
    categoryLabel: "General & Dock",
    title: "Interface Language (EN / TR / ES / DE)",
    description: "Switch veliq. menus, settings & edge panel language",
    keywords: "language dil idioma sprache english turkce espanol deutsch en tr es de",
  },
  {
    id: "pos",
    category: "general",
    subTab: "basics",
    categoryLabel: "General & Dock",
    title: "Dock Position, Bar Style, Icon Size & Margin",
    description: "Bottom/Top/Left/Right edge, Floating Pill vs Full Width & scaling",
    keywords: "position edge bottom top left right pill full width layout icon size margin gap",
  },
  {
    id: "mode",
    category: "general",
    subTab: "basics",
    categoryLabel: "General & Dock",
    title: "Taskbar Replacement, Auto-Hide, Fullscreen & Startup",
    description: "AppBar workspace reserve, auto-hide, fullscreen yield & Windows startup",
    keywords: "mode replacement standard appbar reserve taskbar auto hide fullscreen startup boot",
  },
  {
    id: "display",
    category: "general",
    subTab: "basics",
    categoryLabel: "General & Dock",
    title: "Monitor Selection, Multi-Monitor, Max Width & Start Button",
    description: "Target display, mirror on all monitors, width cap & Start button",
    keywords: "monitor display multi screen width start button geometry",
    openSection: "geometry",
  },
  {
    id: "edit-dock",
    category: "general",
    subTab: "edit",
    categoryLabel: "General & Dock",
    title: "Edit Dock (Zones, App Split & Widget Order)",
    description: "Assign apps, agents, macro ring, clock & widgets to left/center/right zones",
    keywords: "edit dock customize zones left center right order open pinned split arrange",
  },
  {
    id: "pins",
    category: "general",
    subTab: "pins",
    categoryLabel: "General & Dock",
    title: "Pinned Apps Order & App Folders",
    description: "Reorder pinned applications, unpin items or pin running windows",
    keywords: "pin pinned apps folder group reorder launch",
  },
  {
    id: "themes",
    category: "appearance",
    categoryLabel: "Appearance",
    title: "Curated Themes & Dock Architecture",
    description: "1-click palettes, Split Islands, Monolith Blade, Pastel Chalk, 8-Bit & Terminal sync",
    keywords: "theme architecture split monolith kinetic editorial pastel pixel aurora terminal sync",
  },
  {
    id: "advanced-style",
    category: "appearance",
    categoryLabel: "Appearance",
    title: "Element Editor, Classic Materials, Wallpaper Accent & Glass",
    description: "Fine-tune radius/opacity/shadow, classic dark/light glass & Reduced Motion",
    keywords: "atelier surface parchment nocturne wallpaper accent radius opacity shadow classic glass blur",
    openSection: "advancedStyle",
  },
  {
    id: "widgets",
    category: "widgets",
    categoryLabel: "Widgets & Kits",
    title: "Workspace Kits, Dock Modules, Plugins & Data Feeds",
    description: "Switch Builder/Industrial/Gaming kits, toggle widgets, weather city & GitHub",
    keywords: "kit builder gaming industrial widget agents vibe port git snippet logs docker media weather github plugin",
    openSection: "feeds",
  },
  {
    id: "local-ai",
    category: "ai",
    subTab: "models",
    categoryLabel: "AI & Connect",
    title: "Local AI Models, Ollama & Pico Ecosystem",
    description: "Auto-detect PicoCode/Ollama/LM Studio, download GGUF models & manage local engines",
    keywords: "local ai ollama lm studio picocode picostudio localvid gguf model download install vram",
  },
  {
    id: "edge-panel",
    category: "ai",
    subTab: "workspace",
    categoryLabel: "AI & Connect",
    title: "Agent Center Edge Panel, Deep Vibe & Tracked Paths",
    description: "Left/right edge side, pin on top, Deep Vibe timer & Git/log workspace paths",
    keywords: "edge panel agent center side right left pin deep vibe timer distractions git repo log file",
  },
  {
    id: "companion",
    category: "ai",
    subTab: "companion",
    categoryLabel: "AI & Connect",
    title: "Mobile & Tablet Companion (HTTPS/WSS, Approvals & Port)",
    description: "Phone/tablet pairing host, LAN access, remote approvals, mDNS & widget offload",
    keywords: "companion mobile phone tablet https wss lan mdns offload approvals port",
    openSection: "companionAdv",
  },
  {
    id: "about",
    category: "system",
    subTab: "about",
    categoryLabel: "System",
    title: "Updates, Detected Monitors, Hotkeys & Quit",
    description: "Check signed updates, display DPI metrics, global shortcuts & exit veliq.",
    keywords: "about version update shortcut hotkey quit exit monitor dpi",
  },
  {
    id: "backup",
    category: "system",
    subTab: "backup",
    categoryLabel: "System",
    title: "Settings Backup, Import & Factory Reset",
    description: "Download JSON configuration backup, paste import or reset defaults",
    keywords: "backup export import json reset default",
  },
];

function renderArchitectureSvg(id: DockTheme): React.ReactNode {
  if (id === "pastel-chalk") {
    return (
      <svg viewBox="0 0 132 42" className="vstudio-svg-preview" aria-hidden="true">
        <rect x="6" y="10" width="120" height="22" rx="11" fill="#fbf6f0" stroke="#e5d8cc" strokeWidth="1.2" />
        <rect x="13" y="15" width="9" height="12" rx="4" fill="#e8a2b2" />
        <rect x="25" y="15" width="9" height="12" rx="4" fill="#b4a7d6" />
        <rect x="37" y="15" width="9" height="12" rx="4" fill="#9ed2be" />
        <rect x="51" y="15" width="32" height="12" rx="6" fill="#f3e9df" stroke="#d9c6b4" strokeWidth="0.9" />
        <circle cx="58" cy="21" r="2.6" fill="#d47a92" />
        <rect x="64" y="19" width="14" height="4" rx="2" fill="#8f7f72" opacity="0.7" />
        <rect x="88" y="15" width="22" height="12" rx="6" fill="#eaf3ee" stroke="#c3dfd0" strokeWidth="0.9" />
        <circle cx="117" cy="21" r="3" fill="#8fa8d6" />
      </svg>
    );
  }
  if (id === "pixel-bit") {
    return (
      <svg viewBox="0 0 132 42" className="vstudio-svg-preview" aria-hidden="true">
        <rect x="8" y="12" width="118" height="20" rx="1" fill="#05070a" />
        <rect x="6" y="10" width="118" height="20" rx="1" fill="#0d1118" stroke="#5af7b0" strokeWidth="1.4" />
        <rect x="12" y="15" width="8" height="10" fill="#5af7b0" />
        <rect x="23" y="15" width="8" height="10" fill="#f7c95a" />
        <rect x="34" y="15" width="8" height="10" fill="#63b3ff" />
        <rect x="48" y="15" width="2" height="10" fill="#2c374b" />
        <rect x="55" y="15" width="32" height="10" fill="#151d29" stroke="#5af7b0" strokeWidth="0.9" />
        <rect x="60" y="18" width="12" height="4" fill="#5af7b0" />
        <rect x="75" y="18" width="8" height="4" fill="#f7c95a" />
        <rect x="93" y="15" width="24" height="10" fill="#151d29" stroke="#3c4b64" strokeWidth="0.9" />
        <rect x="98" y="18" width="14" height="4" fill="#9fb0ca" />
      </svg>
    );
  }
  if (id === "split-islands") {
    return (
      <svg viewBox="0 0 132 42" className="vstudio-svg-preview" aria-hidden="true">
        <rect x="5" y="11" width="52" height="20" rx="10" fill="var(--at-vellum)" stroke="var(--at-rule-strong)" strokeWidth="1" />
        <circle cx="15" cy="21" r="3.6" fill="var(--at-accent)" />
        <rect x="23" y="16" width="8" height="10" rx="2.5" fill="var(--at-ink)" opacity="0.78" />
        <rect x="34" y="16" width="8" height="10" rx="2.5" fill="var(--at-muted)" opacity="0.65" />
        <rect x="45" y="16" width="8" height="10" rx="2.5" fill="var(--at-muted)" opacity="0.55" />
        <rect x="61" y="11" width="26" height="20" rx="10" fill="var(--at-tint)" stroke="var(--at-accent)" strokeOpacity="0.6" strokeWidth="1" />
        <circle cx="70" cy="21" r="3" fill="var(--at-accent)" />
        <rect x="75" y="19" width="7" height="4" rx="2" fill="var(--at-accent)" opacity="0.7" />
        <rect x="91" y="11" width="36" height="20" rx="10" fill="var(--at-vellum)" stroke="var(--at-rule-strong)" strokeWidth="1" />
        <rect x="97" y="18" width="14" height="6" rx="3" fill="var(--at-muted)" opacity="0.55" />
        <circle cx="118" cy="21" r="3.2" fill="var(--at-ink)" opacity="0.7" />
      </svg>
    );
  }
  if (id === "monolith-hud") {
    return (
      <svg viewBox="0 0 132 42" className="vstudio-svg-preview" aria-hidden="true">
        <rect
          x="6"
          y="11"
          width="120"
          height="20"
          rx="2.5"
          fill="var(--at-vellum)"
          stroke="var(--at-rule-strong)"
          strokeWidth="1.1"
        />
        <line x1="12" y1="11" x2="120" y2="11" stroke="var(--at-accent)" strokeWidth="1.6" strokeOpacity="0.85" />
        <line x1="9" y1="15" x2="9" y2="27" stroke="var(--at-accent)" strokeWidth="1.6" strokeOpacity="0.7" />
        <line x1="123" y1="15" x2="123" y2="27" stroke="var(--at-accent)" strokeWidth="1.6" strokeOpacity="0.7" />
        <rect x="14" y="16" width="8" height="10" rx="1.2" fill="var(--at-accent)" />
        <rect x="26" y="16" width="9" height="10" rx="1.2" fill="var(--at-ink)" opacity="0.78" />
        <rect x="38" y="16" width="9" height="10" rx="1.2" fill="var(--at-muted)" opacity="0.58" />
        <rect x="50" y="16" width="9" height="10" rx="1.2" fill="var(--at-muted)" opacity="0.5" />
        <line x1="64" y1="15" x2="64" y2="27" stroke="var(--at-rule-strong)" strokeWidth="1" />
        <rect x="69" y="15" width="32" height="12" rx="1.5" fill="var(--at-tint)" stroke="var(--at-rule-strong)" strokeWidth="0.8" />
        <rect x="73" y="19" width="11" height="4" rx="0.8" fill="var(--at-accent)" fillOpacity="0.72" />
        <rect x="87" y="19" width="10" height="4" rx="0.8" fill="var(--at-muted)" fillOpacity="0.6" />
        <rect x="105" y="16" width="14" height="10" rx="1.5" fill="var(--at-card)" stroke="var(--at-rule-strong)" strokeWidth="0.8" />
      </svg>
    );
  }
  if (id === "kinetic-shelf") {
    return (
      <svg viewBox="0 0 132 42" className="vstudio-svg-preview" aria-hidden="true">
        <rect x="8" y="21" width="116" height="14" rx="5.5" fill="var(--at-vellum)" stroke="var(--at-rule-strong)" strokeWidth="1" />
        <line x1="18" y1="21.5" x2="114" y2="21.5" stroke="var(--at-accent)" strokeOpacity="0.55" strokeWidth="1" />
        <rect x="17" y="10" width="13" height="14" rx="3.5" fill="var(--at-accent)" />
        <rect x="34" y="8" width="14" height="16" rx="3.5" fill="var(--at-ink)" opacity="0.84" />
        <rect x="52" y="10" width="13" height="14" rx="3.5" fill="var(--at-muted)" opacity="0.75" />
        <rect x="70" y="12" width="28" height="14" rx="4" fill="var(--at-card)" stroke="var(--at-accent)" strokeOpacity="0.7" strokeWidth="1" />
        <rect x="103" y="24" width="15" height="7" rx="2.5" fill="var(--at-muted)" opacity="0.55" />
      </svg>
    );
  }
  if (id === "aurora-glass") {
    return (
      <svg viewBox="0 0 132 42" className="vstudio-svg-preview" aria-hidden="true">
        <defs>
          <linearGradient id="archAuroraRim" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#8b5cf6" />
            <stop offset="48%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#fb7185" />
          </linearGradient>
        </defs>
        <rect
          x="6"
          y="11"
          width="120"
          height="20"
          rx="10"
          fill="#12142b"
          stroke="url(#archAuroraRim)"
          strokeWidth="1.4"
        />
        <rect x="13" y="16" width="8" height="10" rx="3" fill="#a78bfa" />
        <rect x="24" y="16" width="8" height="10" rx="3" fill="#38bdf8" opacity="0.85" />
        <rect x="35" y="16" width="8" height="10" rx="3" fill="#fb7185" opacity="0.82" />
        <rect x="47" y="15" width="28" height="12" rx="6" fill="rgba(56,189,248,0.22)" stroke="#38bdf8" strokeWidth="0.9" />
        <rect x="79" y="15" width="26" height="12" rx="6" fill="rgba(139,92,246,0.22)" stroke="#a78bfa" strokeWidth="0.9" />
        <circle cx="115" cy="21" r="3.5" fill="#f4f3ff" opacity="0.8" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 132 42" className="vstudio-svg-preview" aria-hidden="true">
      <rect x="10" y="12" width="112" height="18" rx="4.5" fill="var(--at-vellum)" stroke="var(--at-ink)" strokeOpacity="0.34" strokeWidth="1" />
      <rect x="18" y="16" width="8" height="8" rx="2" fill="var(--at-ink)" opacity="0.82" />
      <rect x="30" y="16" width="8" height="8" rx="2" fill="var(--at-muted)" opacity="0.65" />
      <rect x="42" y="16" width="8" height="8" rx="2" fill="var(--at-muted)" opacity="0.55" />
      <rect x="19" y="26.5" width="6" height="1.5" rx="0.75" fill="var(--at-ink)" />
      <line x1="57" y1="16" x2="57" y2="26" stroke="var(--at-ink)" strokeOpacity="0.22" strokeWidth="1" />
      <line x1="65" y1="21" x2="96" y2="21" stroke="var(--at-ink)" strokeOpacity="0.55" strokeWidth="1.4" strokeLinecap="round" />
      <rect x="103" y="17" width="12" height="8" rx="2.5" fill="var(--at-ink)" opacity="0.16" />
    </svg>
  );
}

function renderPositionSvg(pos: DockPosition, active: boolean): React.ReactNode {
  const accent = active ? "var(--at-accent)" : "var(--at-muted)";
  const bar =
    pos === "bottom" ? (
      <rect x="18" y="33" width="44" height="5" rx="2.5" fill={accent} />
    ) : pos === "top" ? (
      <rect x="18" y="6" width="44" height="5" rx="2.5" fill={accent} />
    ) : pos === "left" ? (
      <rect x="7" y="9" width="5" height="26" rx="2.5" fill={accent} />
    ) : (
      <rect x="68" y="9" width="5" height="26" rx="2.5" fill={accent} />
    );

  return (
    <svg viewBox="0 0 80 44" className="vstudio-svg-pos" aria-hidden="true">
      <rect
        x="3"
        y="3"
        width="74"
        height="38"
        rx="4"
        fill="var(--at-vellum)"
        stroke="var(--at-rule-strong)"
        strokeWidth="1.2"
      />
      {bar}
    </svg>
  );
}

function renderBarStyleSvg(style: DockLayoutStyle, active: boolean): React.ReactNode {
  const accent = active ? "var(--at-accent)" : "var(--at-muted)";
  return (
    <svg viewBox="0 0 112 40" className="vstudio-svg-pos" aria-hidden="true">
      <rect
        x="4"
        y="3"
        width="104"
        height="34"
        rx="4"
        fill="var(--at-vellum)"
        stroke="var(--at-rule-strong)"
        strokeWidth="1.2"
      />
      {style === "pill" ? (
        <rect x="26" y="28" width="60" height="6" rx="3" fill={accent} />
      ) : (
        <rect x="4" y="29" width="104" height="8" rx="0" fill={accent} />
      )}
    </svg>
  );
}

function renderEdgeSideSvg(side: "left" | "right", active: boolean): React.ReactNode {
  const accent = active ? "var(--at-accent)" : "var(--at-muted)";
  return (
    <svg viewBox="0 0 104 42" className="vstudio-svg-pos" aria-hidden="true">
      <rect
        x="4"
        y="4"
        width="96"
        height="34"
        rx="4"
        fill="var(--at-vellum)"
        stroke="var(--at-rule-strong)"
        strokeWidth="1.2"
      />
      {side === "left" ? (
        <rect x="7" y="7" width="24" height="28" rx="2.5" fill={accent} fillOpacity="0.86" />
      ) : (
        <rect x="73" y="7" width="24" height="28" rx="2.5" fill={accent} fillOpacity="0.86" />
      )}
    </svg>
  );
}

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}> = ({ checked, onChange, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    className={`vstudio-switch ${checked ? "is-on" : ""}`}
    onClick={() => onChange(!checked)}
  >
    <span className="vstudio-switch-thumb" />
  </button>
);

const CLEAN_RESET_DEFAULTS: Omit<
  DockSettingsType,
  "pinnedApps" | "appFolders"
> = {
  iconSize: 44,
  maxWidth: 1450,
  bottomMargin: 10,
  monitorIndex: 0,
  transparentMode: true,
  hideOnFullscreen: true,
  autoHide: false,
  mode: "standard",
  position: "bottom",
  layoutStyle: "pill",
  showStartButton: true,
  showOnAllMonitors: true,
  reserveWorkspace: true,
  theme: "split-islands",
  studioSurface: "parchment",
  language: "en",
  startWithWindows: false,
  weatherCity: "Istanbul",
  githubUsername: "",
  edgePanelSide: "right",
  edgePanelPinned: true,
  trackedGitRepo: "",
  trackedLogFile: "",
  vibePresetMinutes: 50,
  vibeMinimizeDistractions: false,
  companionEnabled: false,
  companionLanAccess: false,
  companionPort: 47832,
  companionMdnsEnabled: true,
  companionAllowRemoteApprovals: false,
  companionOffload: false,
  enabledWidgets: [
    "agents",
    "controls",
    "system",
    "weather",
    "media",
    "pomodoro",
    "notes",
  ],
  dockLayout: {
    left: ["start", "apps"],
    center: [],
    right: ["agents", "widgets", "layouts", "clock", "settings"],
  },
  appGrouping: "combined",
  accentColor: null,
  matchWallpaperAccent: false,
  reducedMotion: false,
  elementAppearance: DEFAULT_ELEMENT_APPEARANCE,
};

export const DockSettings: React.FC<DockSettingsProps> = ({
  settings,
  monitors,
  taskbarState,
  compositionEnabled,
  apps = [],
  requestedCategory = null,
  onTogglePin,
  onUpdate,
  onOpenTaskbarSettings,
  onRefresh,
  onClose,
  onQuit,
}) => {
  const initialRoute = resolveRequestedRoute(requestedCategory);
  const [category, setCategory] = useState<StudioCategoryId>(initialRoute.category);
  const [generalSub, setGeneralSub] = useState<GeneralSubTab>(initialRoute.generalSub ?? "basics");
  const [aiSub, setAiSub] = useState<AiSubTab>(initialRoute.aiSub ?? "models");
  const [systemSub, setSystemSub] = useState<SystemSubTab>(initialRoute.systemSub ?? "about");

  const { lang: appLang, t } = useI18n(settings.language);
  const [searchQuery, setSearchQuery] = useState("");

  const [advancedStyleOpen, setAdvancedStyleOpen] = useState(false);
  const [moreGeoOpen, setMoreGeoOpen] = useState(false);
  const [feedsOpen, setFeedsOpen] = useState(false);
  const [companionAdvOpen, setCompanionAdvOpen] = useState(false);

  const [iconDraft, setIconDraft] = useState(settings.iconSize);
  const [marginDraft, setMarginDraft] = useState(settings.bottomMargin);
  const [maxWidthDraft, setMaxWidthDraft] = useState(settings.maxWidth);
  const [gitRepoDraft, setGitRepoDraft] = useState(settings.trackedGitRepo);
  const [logFileDraft, setLogFileDraft] = useState(settings.trackedLogFile);
  const [cityDraft, setCityDraft] = useState(settings.weatherCity);
  const [githubDraft, setGithubDraft] = useState(settings.githubUsername);
  const [portDraft, setPortDraft] = useState(String(settings.companionPort));

  const [pasteOpen, setPasteOpen] = useState(false);
  const [importJsonText, setImportJsonText] = useState("");
  const [keepPinsOnReset, setKeepPinsOnReset] = useState(true);
  const [confirmReset, setConfirmReset] = useState(false);
  const [backupNotice, setBackupNotice] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);
  const [termSyncNotice, setTermSyncNotice] = useState<string | null>(null);
  const [updateState, setUpdateState] = useState<{
    status: "idle" | "checking" | "available" | "latest" | "downloading" | "error";
    version?: string;
    notes?: string;
    progress?: number;
    message?: string;
    update?: Update;
  }>({ status: "idle" });

  const handleCheckUpdates = async () => {
    setUpdateState({ status: "checking" });
    try {
      const found = await check();
      if (found) {
        setUpdateState({
          status: "available",
          version: found.version,
          notes: found.body ?? undefined,
          update: found,
        });
      } else {
        setUpdateState({ status: "latest", message: "You are on the latest version." });
      }
    } catch (err) {
      setUpdateState({
        status: "error",
        message: err instanceof Error ? err.message : "Update check failed.",
      });
    }
  };

  const handleInstallUpdate = async () => {
    const upd = updateState.update;
    if (!upd) return;
    let downloaded = 0;
    let total = 0;
    setUpdateState((prev) => ({ ...prev, status: "downloading", progress: 0 }));
    try {
      await upd.downloadAndInstall((event) => {
        if (event.event === "Started") {
          total = event.data.contentLength ?? 0;
        } else if (event.event === "Progress") {
          downloaded += event.data.chunkLength;
          if (total > 0) {
            setUpdateState((prev) => ({
              ...prev,
              progress: Math.min(100, Math.round((downloaded / total) * 100)),
            }));
          }
        }
      });
      await relaunch();
    } catch (err) {
      setUpdateState({
        status: "error",
        message: err instanceof Error ? err.message : "Failed to install update.",
      });
    }
  };

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sliderTimerRef = useRef<number | null>(null);
  const pendingPatchRef = useRef<Partial<DockSettingsType>>({});

  useEffect(() => {
    setIconDraft(settings.iconSize);
  }, [settings.iconSize]);

  useEffect(() => {
    if (!requestedCategory) return;
    const next = resolveRequestedRoute(requestedCategory);
    setCategory(next.category);
    if (next.generalSub) setGeneralSub(next.generalSub);
    if (next.aiSub) setAiSub(next.aiSub);
    if (next.systemSub) setSystemSub(next.systemSub);
    setSearchQuery("");
  }, [requestedCategory]);

  useEffect(() => {
    setMarginDraft(settings.bottomMargin);
  }, [settings.bottomMargin]);

  useEffect(() => {
    setMaxWidthDraft(settings.maxWidth);
  }, [settings.maxWidth]);

  useEffect(() => {
    setGitRepoDraft(settings.trackedGitRepo);
  }, [settings.trackedGitRepo]);

  useEffect(() => {
    setLogFileDraft(settings.trackedLogFile);
  }, [settings.trackedLogFile]);

  useEffect(() => {
    setCityDraft(settings.weatherCity);
  }, [settings.weatherCity]);

  useEffect(() => {
    setGithubDraft(settings.githubUsername);
  }, [settings.githubUsername]);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;

  useEffect(() => {
    setPortDraft(String(settings.companionPort));
  }, [settings.companionPort]);

  useEffect(() => {
    return () => {
      if (sliderTimerRef.current !== null) {
        window.clearTimeout(sliderTimerRef.current);
        sliderTimerRef.current = null;
      }
      if (Object.keys(pendingPatchRef.current).length > 0) {
        const merged = pendingPatchRef.current;
        pendingPatchRef.current = {};
        onUpdateRef.current({ ...settingsRef.current, ...merged });
      }
    };
  }, []);

  const updateField = <K extends keyof DockSettingsType>(
    key: K,
    value: DockSettingsType[K]
  ) => {
    onUpdate({ ...settingsRef.current, ...pendingPatchRef.current, [key]: value });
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
      onUpdateRef.current({ ...settingsRef.current, ...merged });
    }, 90);
  };

  const selectCategory = (next: StudioCategoryId) => {
    setCategory(next);
    setSearchQuery("");
    setConfirmReset(false);
    setBackupNotice(null);
  };

  const toggleWidget = (widgetId: string) => {
    const exists = settings.enabledWidgets.includes(widgetId);
    const next = exists
      ? settings.enabledWidgets.filter((w) => w !== widgetId)
      : [...settings.enabledWidgets, widgetId];
    updateField("enabledWidgets", next);
  };

  const applyWidgetPreset = (preset: "minimal" | "developer" | "full") => {
    if (preset === "minimal") {
      updateField("enabledWidgets", ["controls", "media", "pomodoro"]);
    } else if (preset === "developer") {
      updateField("enabledWidgets", [
        "agents",
        "vibe",
        "ports",
        "git",
        "snippets",
        "logs",
        "system",
        "media",
      ]);
    } else {
      updateField(
        "enabledWidgets",
        WIDGET_REGISTRY.map((w) => w.id)
      );
    }
  };

  const movePinnedApp = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= settings.pinnedApps.length) return;
    const next = [...settings.pinnedApps];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    updateField("pinnedApps", next);
  };

  const removePinnedAt = (appKey: string) => {
    updateField(
      "pinnedApps",
      settings.pinnedApps.filter((item) => item.appKey !== appKey)
    );
  };

  const handleBrowsePath = async (kind: "folder" | "file") => {
    try {
      const picked = await dockBridge.pickLayoutPaths(kind);
      if (!picked || picked.length === 0) return;
      const first = picked[0];
      if (kind === "folder") {
        setGitRepoDraft(first);
        updateField("trackedGitRepo", first);
      } else {
        setLogFileDraft(first);
        updateField("trackedLogFile", first);
      }
    } catch {
      // ignore picker cancel or non-Tauri env
    }
  };

  const savePort = () => {
    const num = Number(portDraft);
    if (!Number.isFinite(num) || num < 1024 || num > 65535) {
      setPortDraft(String(settings.companionPort));
      return;
    }
    updateField("companionPort", Math.round(num));
  };

  const handleExportDownload = () => {
    try {
      const payload = JSON.stringify(settings, null, 2);
      const blob = new Blob([payload], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "veliq-settings-backup.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setBackupNotice({
        kind: "ok",
        text: "Backup file downloaded (veliq-settings-backup.json).",
      });
    } catch (err) {
      setBackupNotice({ kind: "err", text: `Export failed: ${String(err)}` });
    }
  };

  const handleCopyJson = async () => {
    try {
      const payload = JSON.stringify(settings, null, 2);
      await navigator.clipboard.writeText(payload);
      setBackupNotice({
        kind: "ok",
        text: "Settings JSON copied to clipboard.",
      });
    } catch {
      setBackupNotice({
        kind: "err",
        text: "Clipboard write unavailable; use Download JSON instead.",
      });
    }
  };

  const applyImportedJson = (rawText: string) => {
    try {
      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Invalid settings object");
      }
      const next: DockSettingsType = {
        ...settings,
        ...(typeof parsed.iconSize === "number" ? { iconSize: parsed.iconSize } : {}),
        ...(typeof parsed.maxWidth === "number" ? { maxWidth: parsed.maxWidth } : {}),
        ...(typeof parsed.bottomMargin === "number"
          ? { bottomMargin: parsed.bottomMargin }
          : {}),
        ...(typeof parsed.monitorIndex === "number"
          ? { monitorIndex: parsed.monitorIndex }
          : {}),
        ...(typeof parsed.transparentMode === "boolean"
          ? { transparentMode: parsed.transparentMode }
          : {}),
        ...(typeof parsed.hideOnFullscreen === "boolean"
          ? { hideOnFullscreen: parsed.hideOnFullscreen }
          : {}),
        ...(typeof parsed.autoHide === "boolean" ? { autoHide: parsed.autoHide } : {}),
        ...(parsed.mode === "standard" || parsed.mode === "replacement"
          ? { mode: parsed.mode }
          : {}),
        ...(parsed.position === "bottom" ||
        parsed.position === "top" ||
        parsed.position === "left" ||
        parsed.position === "right"
          ? { position: parsed.position }
          : {}),
        ...(parsed.layoutStyle === "pill" || parsed.layoutStyle === "full-width"
          ? { layoutStyle: parsed.layoutStyle }
          : {}),
        ...(typeof parsed.showStartButton === "boolean"
          ? { showStartButton: parsed.showStartButton }
          : {}),
        ...(typeof parsed.showOnAllMonitors === "boolean"
          ? { showOnAllMonitors: parsed.showOnAllMonitors }
          : {}),
        ...(typeof parsed.reserveWorkspace === "boolean"
          ? { reserveWorkspace: parsed.reserveWorkspace }
          : {}),
        ...(typeof parsed.theme === "string"
          ? { theme: parsed.theme as DockTheme }
          : {}),
        ...(parsed.studioSurface === "parchment" ||
        parsed.studioSurface === "nocturne" ||
        parsed.studioSurface === "aurora" ||
        parsed.studioSurface === "timeline"
          ? { studioSurface: parsed.studioSurface as StudioSurface }
          : {}),
        ...(parsed.language === "en" ||
        parsed.language === "tr" ||
        parsed.language === "es" ||
        parsed.language === "de"
          ? { language: parsed.language as AppLanguage }
          : {}),
        ...(typeof parsed.startWithWindows === "boolean"
          ? { startWithWindows: parsed.startWithWindows }
          : {}),
        ...(typeof parsed.weatherCity === "string"
          ? { weatherCity: parsed.weatherCity }
          : {}),
        ...(typeof parsed.githubUsername === "string"
          ? { githubUsername: parsed.githubUsername }
          : {}),
        ...(parsed.edgePanelSide === "left" || parsed.edgePanelSide === "right"
          ? { edgePanelSide: parsed.edgePanelSide }
          : {}),
        ...(typeof parsed.edgePanelPinned === "boolean"
          ? { edgePanelPinned: parsed.edgePanelPinned }
          : {}),
        ...(typeof parsed.trackedGitRepo === "string"
          ? { trackedGitRepo: parsed.trackedGitRepo }
          : {}),
        ...(typeof parsed.trackedLogFile === "string"
          ? { trackedLogFile: parsed.trackedLogFile }
          : {}),
        ...(typeof parsed.vibePresetMinutes === "number"
          ? { vibePresetMinutes: parsed.vibePresetMinutes }
          : {}),
        ...(typeof parsed.vibeMinimizeDistractions === "boolean"
          ? { vibeMinimizeDistractions: parsed.vibeMinimizeDistractions }
          : {}),
        ...(typeof parsed.companionEnabled === "boolean"
          ? { companionEnabled: parsed.companionEnabled }
          : {}),
        ...(typeof parsed.companionLanAccess === "boolean"
          ? { companionLanAccess: parsed.companionLanAccess }
          : {}),
        ...(typeof parsed.companionPort === "number"
          ? { companionPort: parsed.companionPort }
          : {}),
        ...(typeof parsed.companionMdnsEnabled === "boolean"
          ? { companionMdnsEnabled: parsed.companionMdnsEnabled }
          : {}),
        ...(typeof parsed.companionAllowRemoteApprovals === "boolean"
          ? { companionAllowRemoteApprovals: parsed.companionAllowRemoteApprovals }
          : {}),
        ...(typeof parsed.companionOffload === "boolean"
          ? { companionOffload: parsed.companionOffload }
          : {}),
        ...(Array.isArray(parsed.enabledWidgets)
          ? {
              enabledWidgets: parsed.enabledWidgets.filter(
                (id): id is string => typeof id === "string"
              ),
            }
          : {}),
        ...(parsed.dockLayout && typeof parsed.dockLayout === "object"
          ? { dockLayout: parsed.dockLayout as DockZoneLayout }
          : {}),
        ...(parsed.appGrouping === "combined" || parsed.appGrouping === "split"
          ? { appGrouping: parsed.appGrouping as AppGroupingMode }
          : {}),
        ...(typeof parsed.accentColor === "string" || parsed.accentColor === null
          ? { accentColor: parsed.accentColor }
          : {}),
        ...(typeof parsed.matchWallpaperAccent === "boolean"
          ? { matchWallpaperAccent: parsed.matchWallpaperAccent }
          : {}),
        ...(typeof parsed.reducedMotion === "boolean"
          ? { reducedMotion: parsed.reducedMotion }
          : {}),
        ...(parsed.elementAppearance && typeof parsed.elementAppearance === "object"
          ? {
              elementAppearance:
                parsed.elementAppearance as ElementAppearanceConfig,
            }
          : {}),
        ...(parsed.activeKit === "builder" ||
        parsed.activeKit === "industrial" ||
        parsed.activeKit === "gaming" ||
        parsed.activeKit === "hybrid"
          ? { activeKit: parsed.activeKit as WorkspaceKitId }
          : {}),
        ...(Array.isArray(parsed.industrialTargets)
          ? { industrialTargets: parsed.industrialTargets as IndustrialTargetDevice[] }
          : {}),
        ...(Array.isArray(parsed.mmoEventSchedule)
          ? { mmoEventSchedule: parsed.mmoEventSchedule as MmoEventPreset[] }
          : {}),
        ...(typeof parsed.gameAutoSleep === "boolean"
          ? { gameAutoSleep: parsed.gameAutoSleep }
          : {}),
        ...(typeof parsed.autoGameKitSwitch === "boolean"
          ? { autoGameKitSwitch: parsed.autoGameKitSwitch }
          : {}),
        ...(Array.isArray(parsed.watchedGameExes)
          ? {
              watchedGameExes: parsed.watchedGameExes.filter(
                (x): x is string => typeof x === "string"
              ),
            }
          : {}),
        ...(typeof parsed.clipsFolder === "string"
          ? { clipsFolder: parsed.clipsFolder }
          : {}),
        clientPitchMode: false,
        pinnedApps: settings.pinnedApps,
        appFolders: settings.appFolders,
      };
      onUpdate(next);
      setImportJsonText("");
      setPasteOpen(false);
      setBackupNotice({
        kind: "ok",
        text: "Settings backup imported and applied.",
      });
    } catch (err) {
      setBackupNotice({
        kind: "err",
        text: `Invalid JSON backup: ${String(err)}`,
      });
    }
  };

  const handleUploadFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        applyImportedJson(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleResetDefaults = () => {
    onUpdate({
      ...CLEAN_RESET_DEFAULTS,
      pinnedApps: keepPinsOnReset ? settings.pinnedApps : [],
      appFolders: keepPinsOnReset ? settings.appFolders : [],
    });
    setConfirmReset(false);
    setBackupNotice({
      kind: "ok",
      text: "veliq. configuration reset to defaults.",
    });
  };

  const activeCategoryMeta =
    NAV_CATEGORIES.find((c) => c.id === category) ?? NAV_CATEGORIES[0];

  const isClassicActive = CLASSIC_PRESETS.some((p) => p.id === settings.theme);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return SEARCH_INDEX.filter(
      (entry) =>
        entry.title.toLowerCase().includes(q) ||
        entry.description.toLowerCase().includes(q) ||
        entry.keywords.toLowerCase().includes(q) ||
        entry.categoryLabel.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const unpinnedRunningApps = useMemo(
    () => apps.filter((g) => !g.isPinned),
    [apps]
  );

  const KIT_SPECIAL_WIDGET_IDS = useMemo(
    () => new Set(["ind_net", "ind_calc", "mmo_events"]),
    []
  );
  const devWidgets = useMemo(
    () => WIDGET_REGISTRY.filter((w) => DEV_WIDGET_IDS.has(w.id)),
    []
  );
  const kitWidgets = useMemo(
    () => WIDGET_REGISTRY.filter((w) => KIT_SPECIAL_WIDGET_IDS.has(w.id)),
    [KIT_SPECIAL_WIDGET_IDS]
  );
  const sysWidgets = useMemo(
    () =>
      WIDGET_REGISTRY.filter(
        (w) => !DEV_WIDGET_IDS.has(w.id) && !KIT_SPECIAL_WIDGET_IDS.has(w.id)
      ),
    [KIT_SPECIAL_WIDGET_IDS]
  );

  const handleJumpSearch = (entry: SearchEntry) => {
    setCategory(entry.category);
    if (entry.category === "general" && entry.subTab) {
      setGeneralSub(entry.subTab as GeneralSubTab);
    } else if (entry.category === "ai" && entry.subTab) {
      setAiSub(entry.subTab as AiSubTab);
    } else if (entry.category === "system" && entry.subTab) {
      setSystemSub(entry.subTab as SystemSubTab);
    }
    setSearchQuery("");
    if (entry.openSection === "advancedStyle") setAdvancedStyleOpen(true);
    if (entry.openSection === "geometry") setMoreGeoOpen(true);
    if (entry.openSection === "feeds") setFeedsOpen(true);
    if (entry.openSection === "companionAdv") setCompanionAdvOpen(true);
  };

  const iconPct = `${((iconDraft - 32) / (64 - 32)) * 100}%`;
  const marginPct = `${(marginDraft / 64) * 100}%`;
  const maxWidthPct = `${((maxWidthDraft - 480) / (1800 - 480)) * 100}%`;

  const studioSurface = settings.studioSurface ?? "parchment";
  const resolvedSurface = resolveEffectiveSurface(studioSurface);
  const isTr = appLang === "tr";

  const getCategoryLabel = (id: StudioCategoryId): string => {
    const meta = NAV_CATEGORIES.find((c) => c.id === id) ?? NAV_CATEGORIES[0];
    return isTr ? meta.trLabel : meta.enLabel;
  };

  const getCategorySubtitle = (id: StudioCategoryId): string => {
    const meta = NAV_CATEGORIES.find((c) => c.id === id) ?? NAV_CATEGORIES[0];
    return isTr ? meta.trSub : meta.enSub;
  };

  return (
    <div
      className="vstudio-shell"
      data-studio-surface={resolvedSurface}
      role="dialog"
      aria-label="veliq. Management Studio"
    >
      <header className="vstudio-titlebar">
        <div className="vstudio-title-drag" data-tauri-drag-region>
          <span className="vstudio-emblem" aria-hidden="true" data-tauri-drag-region>
            <svg viewBox="0 0 20 20" width="15" height="15">
              <rect
                x="1.5"
                y="1.5"
                width="17"
                height="17"
                rx="4"
                fill="var(--at-accent)"
              />
              <path
                d="M6 7L10 13.5L14 7"
                stroke="var(--at-accent-ink)"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </svg>
          </span>
          <span className="vstudio-app-name" data-tauri-drag-region>
            Settings
          </span>
        </div>

        <div className="vstudio-title-actions">
          <button
            type="button"
            className="vstudio-surface-btn"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() =>
              updateField(
                "studioSurface",
                resolvedSurface === "parchment"
                  ? "nocturne"
                  : resolvedSurface === "nocturne"
                    ? "aurora"
                    : "parchment"
              )
            }
            title={
              resolvedSurface === "parchment"
                ? t("studio.surface.toNocturne")
                : resolvedSurface === "nocturne"
                  ? t("studio.surface.toAurora")
                  : t("studio.surface.toParchment")
            }
          >
            {resolvedSurface === "parchment" ? (
              <>
                <Moon size={12} />
                <span>Nocturne</span>
              </>
            ) : resolvedSurface === "nocturne" ? (
              <>
                <Sparkles size={12} />
                <span>Aurora</span>
              </>
            ) : (
              <>
                <Sun size={12} />
                <span>Daylight</span>
              </>
            )}
          </button>
          <button
            type="button"
            className="vstudio-win-btn"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={onRefresh}
            title={t("common.refresh")}
            aria-label={t("common.refresh")}
          >
            <RefreshCw size={13} />
          </button>
          <button
            type="button"
            className="vstudio-win-btn is-close"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={onClose}
            title={t("common.close")}
            aria-label={t("common.close")}
          >
            <X size={14} />
          </button>
        </div>
      </header>

      <div className="vstudio-body">
        <aside className="vstudio-sidebar">
          <div className="vstudio-rail-top">
            <div className="vstudio-search">
              <Search size={13} className="vstudio-search-icon" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`${t("studio.searchPlaceholder")}...`}
                aria-label={t("studio.searchPlaceholder")}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="vstudio-search-clear"
                  aria-label={t("studio.clearSearch")}
                  onClick={() => setSearchQuery("")}
                >
                  <X size={11} />
                </button>
              )}
            </div>
          </div>

          <nav className="vstudio-nav is-clean-5" aria-label="Settings categories">
            {NAV_CATEGORIES.map((item) => {
              const active = !searchQuery && category === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`vstudio-nav-item ${active ? "is-active" : ""}`}
                  onClick={() => selectCategory(item.id)}
                >
                  <span className="vstudio-nav-icon">{item.icon}</span>
                  <span className="vstudio-nav-label">
                    {getCategoryLabel(item.id)}
                  </span>
                </button>
              );
            })}
          </nav>

          <div className="vstudio-rail-foot">
            <span className="vstudio-status-chip">
              <span
                className={`vstudio-dot ${
                  compositionEnabled ? "is-ok" : "is-warn"
                }`}
              />
              <span>
                {compositionEnabled ? "DWM Glass" : "Solid Mode"}
              </span>
            </span>
          </div>
        </aside>

        <main className="vstudio-main">
          <div className="vstudio-page-head">
            <div className="vstudio-page-copy">
              <h2>
                {searchQuery.trim()
                  ? isTr
                    ? `Arama: "${searchQuery.trim()}"`
                    : `Search: "${searchQuery.trim()}"`
                  : getCategoryLabel(activeCategoryMeta.id)}
              </h2>
              {!searchQuery.trim() && (
                <p>{getCategorySubtitle(activeCategoryMeta.id)}</p>
              )}
            </div>

            {!searchQuery.trim() && category === "general" && (
              <div className="vstudio-subtabs" role="tablist">
                {(
                  [
                    { id: "basics", label: isTr ? "Temel" : "Basics" },
                    { id: "edit", label: isTr ? "Düzenle" : "Edit Dock" },
                    { id: "pins", label: isTr ? `Sabitler (${settings.pinnedApps.length})` : `Pins (${settings.pinnedApps.length})` },
                  ] as const
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    role="tab"
                    aria-selected={generalSub === st.id}
                    className={`vstudio-subtab ${generalSub === st.id ? "is-active" : ""}`}
                    onClick={() => setGeneralSub(st.id)}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            )}

            {!searchQuery.trim() && category === "ai" && (
              <div className="vstudio-subtabs" role="tablist">
                {(
                  [
                    { id: "models", label: isTr ? "Modeller" : "Models" },
                    { id: "workspace", label: isTr ? "Çalışma Alanı" : "Workspace" },
                    { id: "companion", label: isTr ? "Telefon" : "Companion" },
                  ] as const
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    role="tab"
                    aria-selected={aiSub === st.id}
                    className={`vstudio-subtab ${aiSub === st.id ? "is-active" : ""}`}
                    onClick={() => setAiSub(st.id)}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            )}

            {!searchQuery.trim() && category === "system" && (
              <div className="vstudio-subtabs" role="tablist">
                {(
                  [
                    { id: "about", label: isTr ? "Hakkında" : "About" },
                    { id: "backup", label: isTr ? "Yedekleme" : "Backup" },
                  ] as const
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    role="tab"
                    aria-selected={systemSub === st.id}
                    className={`vstudio-subtab ${systemSub === st.id ? "is-active" : ""}`}
                    onClick={() => setSystemSub(st.id)}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="vstudio-scroll">
            {searchQuery.trim() ? (
              <div className="vstudio-section">
                <span className="vstudio-group-label">
                  {searchResults.length} {isTr ? "eşleşen bölüm" : "matching sections"}
                </span>
                {searchResults.length === 0 ? (
                  <div className="vstudio-empty">
                    {isTr
                      ? `"${searchQuery.trim()}" ile eşleşen ayar bulunamadı.`
                      : `No settings matched "${searchQuery.trim()}".`}
                  </div>
                ) : (
                  <div className="vstudio-search-list">
                    {searchResults.map((entry) => (
                      <button
                        key={entry.id}
                        type="button"
                        className="vstudio-search-card"
                        onClick={() => handleJumpSearch(entry)}
                      >
                        <div className="vstudio-search-copy">
                          <span className="vstudio-search-badge">
                            {entry.categoryLabel}
                          </span>
                          <strong>{entry.title}</strong>
                          <small>{entry.description}</small>
                        </div>
                        <ChevronRight size={15} className="vstudio-jump-icon" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* ==================== 1. GENERAL & DOCK ==================== */}
                {category === "general" && generalSub === "basics" && (
                  <>
                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        {isTr ? "Dil & Davranış" : "Language & Behavior"}
                      </span>
                      <div className="vstudio-card-group">
                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>{t("studio.language.heading")}</strong>
                            <small>{t("studio.language.hint")}</small>
                          </div>
                          <div className="vstudio-inline-ctrls">
                            {LANGUAGE_OPTIONS.map((opt) => {
                              const selected = normalizeLanguage(appLang) === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  className={`vstudio-choice-pill ${selected ? "is-selected" : ""}`}
                                  onClick={() => updateField("language", opt.id)}
                                >
                                  {opt.code}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>{isTr ? "Görev Çubuğu Modu" : "Dock Mode"}</strong>
                            <small>
                              {isTr
                                ? "Görev çubuğunun yerine geç veya yanında yüz"
                                : "Replace Windows taskbar or float alongside it"}
                            </small>
                          </div>
                          <div className="vstudio-inline-ctrls">
                            {(
                              [
                                { id: "replacement", label: isTr ? "Görev Çubuğu Yerine" : "Replacement" },
                                { id: "standard", label: isTr ? "Standart" : "Standard" },
                              ] as const
                            ).map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                className={`vstudio-choice-pill ${settings.mode === item.id ? "is-selected" : ""}`}
                                onClick={() => updateField("mode", item.id as DockMode)}
                              >
                                {item.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>{isTr ? "Akıllı Otomatik Gizle" : "Smart Auto-Hide"}</strong>
                            <small>
                              {isTr
                                ? "İmleç kenara gelene kadar Dock'u gizle"
                                : "Collapse off-screen until pointer touches the active edge"}
                            </small>
                          </div>
                          <ToggleSwitch
                            checked={settings.autoHide}
                            onChange={(v) => updateField("autoHide", v)}
                            ariaLabel="Smart Auto-Hide"
                          />
                        </div>

                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>{isTr ? "Tam Ekranda Gizle" : "Hide on Fullscreen Apps"}</strong>
                            <small>
                              {isTr
                                ? "Oyun, video ve tam ekran uygulamalarda otomatik çekil"
                                : "Yield automatically during games, videos & fullscreen apps"}
                            </small>
                          </div>
                          <ToggleSwitch
                            checked={settings.hideOnFullscreen}
                            onChange={(v) => updateField("hideOnFullscreen", v)}
                            ariaLabel="Hide on Fullscreen Apps"
                          />
                        </div>

                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>{isTr ? "Windows ile Başlat" : "Start with Windows"}</strong>
                            <small>
                              {isTr
                                ? "Oturum açıldığında veliq.'i otomatik başlat"
                                : "Launch veliq. automatically on Windows sign-in"}
                            </small>
                          </div>
                          <ToggleSwitch
                            checked={settings.startWithWindows}
                            onChange={(v) => updateField("startWithWindows", v)}
                            ariaLabel="Start with Windows"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        {isTr ? "Konum & Boyut" : "Position & Sizing"}
                      </span>
                      <div className="vstudio-split-geo">
                        <div className="vstudio-card-grid-4 is-compact">
                          {(
                            [
                              { id: "bottom", label: isTr ? "Alt" : "Bottom" },
                              { id: "top", label: isTr ? "Üst" : "Top" },
                              { id: "left", label: isTr ? "Sol" : "Left" },
                              { id: "right", label: isTr ? "Sağ" : "Right" },
                            ] as const
                          ).map((pos) => {
                            const selected = settings.position === pos.id;
                            return (
                              <button
                                key={pos.id}
                                type="button"
                                className={`vstudio-visual-card is-mini ${selected ? "is-selected" : ""}`}
                                onClick={() => updateField("position", pos.id as DockPosition)}
                              >
                                {renderPositionSvg(pos.id, selected)}
                                <strong>{pos.label}</strong>
                              </button>
                            );
                          })}
                        </div>

                        <div className="vstudio-card-grid-2 is-compact">
                          {(
                            [
                              {
                                id: "pill",
                                label: isTr ? "Yüzen Hap" : "Floating Pill",
                                sub: isTr ? "Ortalanmış kompakt çubuk" : "Centered adaptive dock",
                              },
                              {
                                id: "full-width",
                                label: isTr ? "Tam Genişlik" : "Full Width",
                                sub: isTr ? "Uçtan uca masaüstü şeridi" : "Edge-to-edge strip",
                              },
                            ] as const
                          ).map((st) => {
                            const selected = settings.layoutStyle === st.id;
                            return (
                              <button
                                key={st.id}
                                type="button"
                                className={`vstudio-visual-card is-mini ${selected ? "is-selected" : ""}`}
                                onClick={() => updateField("layoutStyle", st.id as DockLayoutStyle)}
                              >
                                {renderBarStyleSvg(st.id, selected)}
                                <strong>{st.label}</strong>
                                <small>{st.sub}</small>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="vstudio-slider-card">
                        <div className="vstudio-slider-copy">
                          <strong>{isTr ? "İkon Boyutu" : "Icon Size"}</strong>
                          <small>{isTr ? "Uygulama ve başlatıcı ikon ölçeği" : "App & launcher icon scale"}</small>
                        </div>
                        <div className="vstudio-slider-ctrl">
                          <input
                            type="range"
                            min={32}
                            max={64}
                            value={iconDraft}
                            style={{ "--pct": iconPct } as React.CSSProperties}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              setIconDraft(v);
                              scheduleSliderUpdate({ iconSize: v });
                            }}
                          />
                          <span className="vstudio-readout">{iconDraft}px</span>
                        </div>
                      </div>

                      <div className="vstudio-slider-card">
                        <div className="vstudio-slider-copy">
                          <strong>{isTr ? "Kenar Boşluğu" : "Edge Margin"}</strong>
                          <small>{isTr ? "Ekran kenarından mesafe" : "Clearance offset from monitor border"}</small>
                        </div>
                        <div className="vstudio-slider-ctrl">
                          <input
                            type="range"
                            min={0}
                            max={64}
                            value={marginDraft}
                            style={{ "--pct": marginPct } as React.CSSProperties}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              setMarginDraft(v);
                              scheduleSliderUpdate({ bottomMargin: v });
                            }}
                          />
                          <span className="vstudio-readout">{marginDraft}px</span>
                        </div>
                      </div>
                    </div>

                    <div className="vstudio-accordion">
                      <button
                        type="button"
                        className="vstudio-accordion-head"
                        onClick={() => setMoreGeoOpen((v) => !v)}
                      >
                        <div className="vstudio-acc-copy">
                          <strong>{isTr ? "Gelişmiş Ekran, Monitör & AppBar Ayarları" : "Advanced Display, Monitor & AppBar"}</strong>
                          <small>
                            {isTr
                              ? "Maksimum genişlik, hedef monitör, çoklu ekran, Başlat tuşu ve Windows görev çubuğu"
                              : "Max width, target display, multi-monitor, Start button & Windows taskbar"}
                          </small>
                        </div>
                        <ChevronDown
                          size={15}
                          className={`vstudio-chevron ${moreGeoOpen ? "is-open" : ""}`}
                        />
                      </button>

                      {moreGeoOpen && (
                        <div className="vstudio-accordion-body">
                          <div className="vstudio-slider-card is-flat">
                            <div className="vstudio-slider-copy">
                              <strong>{isTr ? "Maksimum Dock Genişliği" : "Maximum Dock Width"}</strong>
                              <small>{isTr ? "Yüzen hap modu genişlik üst sınırı" : "Horizontal span cap for pill mode"}</small>
                            </div>
                            <div className="vstudio-slider-ctrl">
                              <input
                                type="range"
                                min={480}
                                max={1800}
                                step={10}
                                value={maxWidthDraft}
                                style={{ "--pct": maxWidthPct } as React.CSSProperties}
                                onChange={(e) => {
                                  const v = Number(e.target.value);
                                  setMaxWidthDraft(v);
                                  scheduleSliderUpdate({ maxWidth: v });
                                }}
                              />
                              <span className="vstudio-readout">{maxWidthDraft}px</span>
                            </div>
                          </div>

                          <div className="vstudio-monitor-box">
                            <div className="vstudio-row-copy">
                              <strong>
                                {isTr ? "Hedef Monitör" : "Display Monitor"}
                                {settings.showOnAllMonitors && monitors.length > 1 && (
                                  <span className="vstudio-muted-tag">
                                    {isTr ? "Tüm ekranlar aktif" : "All displays active"}
                                  </span>
                                )}
                              </strong>
                              <small>
                                {isTr
                                  ? "Çoklu ekran kapalıyken kullanılacak monitör"
                                  : "Target screen when Multi-Monitor Mirroring is off"}
                              </small>
                            </div>
                            <div className="vstudio-monitor-pills">
                              {monitors.map((m) => {
                                const selected = settings.monitorIndex === m.index;
                                const disabled = settings.showOnAllMonitors && monitors.length > 1;
                                return (
                                  <button
                                    key={m.index}
                                    type="button"
                                    disabled={disabled}
                                    className={`vstudio-choice-pill ${selected ? "is-selected" : ""}`}
                                    onClick={() => updateField("monitorIndex", m.index)}
                                  >
                                    <Monitor size={12} />
                                    <span>
                                      {m.isPrimary ? "Primary" : `Display ${m.index + 1}`} ({m.width}×{m.height} · {Math.round(m.scaleFactor * 100)}%)
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="vstudio-row-item is-inset">
                            <div className="vstudio-row-copy">
                              <strong>{isTr ? "Tüm Monitörlerde Göster" : "Show on All Monitors"}</strong>
                              <small>{isTr ? "Her bağlı ekranda etkileşimli Dock göster" : "Mirror interactive dock bars across every display"}</small>
                            </div>
                            <ToggleSwitch
                              checked={settings.showOnAllMonitors}
                              onChange={(v) => updateField("showOnAllMonitors", v)}
                              ariaLabel="Show on All Monitors"
                            />
                          </div>

                          <div className="vstudio-row-item is-inset">
                            <div className="vstudio-row-copy">
                              <strong>{isTr ? "Başlat Düğmesini Göster" : "Show Start Button"}</strong>
                              <small>{isTr ? "Sol kenarda hızlı Başlat düğmesi" : "Display Start Launcher tile on the leading edge"}</small>
                            </div>
                            <ToggleSwitch
                              checked={settings.showStartButton}
                              onChange={(v) => updateField("showStartButton", v)}
                              ariaLabel="Show Start Button"
                            />
                          </div>

                          {settings.mode === "replacement" && (
                            <>
                              <div className="vstudio-row-item is-inset">
                                <div className="vstudio-row-copy">
                                  <strong>
                                    {isTr ? "Windows Görev Çubuğu:" : "Windows Taskbar:"}{" "}
                                    {taskbarState.windowsTaskbarAutoHide ? (isTr ? "Gizli" : "Auto-Hidden") : (isTr ? "Görünür" : "Visible")}
                                  </strong>
                                  <small>
                                    {taskbarState.windowsTaskbarAutoHide
                                      ? (isTr ? "Yerel görev çubuğu temiz şekilde gizli." : "Windows Taskbar is cleanly tucked away.")
                                      : (isTr ? "Çakışmaması için Windows görev çubuğunu otomatik gizleyin." : "Auto-hide Windows taskbar so veliq. owns the edge cleanly.")}
                                  </small>
                                </div>
                                {taskbarState.windowsTaskbarAutoHide ? (
                                  <span className="vstudio-ok-chip">
                                    <CheckCircle2 size={13} /> {isTr ? "Hazır" : "Ready"}
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    className="vstudio-action-btn"
                                    onClick={onOpenTaskbarSettings}
                                  >
                                    <ExternalLink size={12} />
                                    <span>{isTr ? "Görev Çubuğu Ayarları" : "Taskbar Settings"}</span>
                                  </button>
                                )}
                              </div>

                              <div className="vstudio-row-item is-inset">
                                <div className="vstudio-row-copy">
                                  <strong>{isTr ? "Çalışma Alanı Ayır (AppBar)" : "Reserve Workspace (AppBar)"}</strong>
                                  <small>{isTr ? "Büyütülmüş pencerelerin Dock'un üstüne binmesini önle" : "Prevent maximized windows from overlapping the dock"}</small>
                                </div>
                                <ToggleSwitch
                                  checked={settings.reserveWorkspace}
                                  onChange={(v) => updateField("reserveWorkspace", v)}
                                  ariaLabel="Reserve Workspace"
                                />
                              </div>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                )}

                {category === "general" && generalSub === "edit" && (
                  <DockEditorTab
                    settings={settings}
                    apps={apps}
                    t={t}
                    onUpdate={onUpdate}
                    onTogglePin={onTogglePin}
                  />
                )}

                {category === "general" && generalSub === "pins" && (
                  <>
                    <div className="vstudio-section">
                      <div className="vstudio-section-head">
                        <span className="vstudio-group-label">
                          {isTr ? `Sabit Uygulamalar (${settings.pinnedApps.length})` : `Pinned Dock Items (${settings.pinnedApps.length})`}
                        </span>
                        <button
                          type="button"
                          className="vstudio-action-btn"
                          onClick={() => {
                            dockBridge.toggleLayoutOrbit().catch(() => {});
                          }}
                        >
                          <ExternalLink size={12} />
                          <span>{isTr ? "Çalışma Düzenleri" : "Work Layouts"}</span>
                        </button>
                      </div>

                      <div className="vstudio-card-group">
                        {settings.pinnedApps.length === 0 ? (
                          <div className="vstudio-empty">
                            {isTr
                              ? "Henüz sabitlenmiş uygulama yok. Aşağıdan sabitleyebilir veya Dock ikonuna sağ tıklayabilirsiniz."
                              : "No pinned apps yet. Pin any running window below or right-click a Dock icon."}
                          </div>
                        ) : (
                          settings.pinnedApps.map((item, idx) => (
                            <div key={item.appKey} className="vstudio-row-item">
                              <div className="vstudio-row-copy">
                                <strong>{item.appName}</strong>
                                <small>{item.exePath}</small>
                              </div>
                              <div className="vstudio-inline-ctrls">
                                <button
                                  type="button"
                                  className="vstudio-mini-btn"
                                  disabled={idx === 0}
                                  onClick={() => movePinnedApp(idx, -1)}
                                  title="Move up"
                                  aria-label={`Move ${item.appName} up`}
                                >
                                  <ArrowUp size={12} />
                                </button>
                                <button
                                  type="button"
                                  className="vstudio-mini-btn"
                                  disabled={idx === settings.pinnedApps.length - 1}
                                  onClick={() => movePinnedApp(idx, 1)}
                                  title="Move down"
                                  aria-label={`Move ${item.appName} down`}
                                >
                                  <ArrowDown size={12} />
                                </button>
                                <button
                                  type="button"
                                  className="vstudio-mini-btn is-danger"
                                  onClick={() => removePinnedAt(item.appKey)}
                                  title="Unpin"
                                  aria-label={`Unpin ${item.appName}`}
                                >
                                  <X size={12} />
                                </button>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    {(settings.appFolders ?? []).length > 0 && (
                      <div className="vstudio-section">
                        <span className="vstudio-group-label">
                          {isTr ? `Klasörler (${settings.appFolders?.length ?? 0})` : `App Folders (${settings.appFolders?.length ?? 0})`}
                        </span>
                        <div className="vstudio-chip-row">
                          {(settings.appFolders ?? []).map((f) => (
                            <span key={f.id} className="vstudio-folder-chip">
                              <FolderOpen size={12} />
                              <strong>{f.name}</strong>
                              <small>{f.appKeys.length}</small>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        {isTr ? `Açık Uygulamalar (${unpinnedRunningApps.length})` : `Running Desktop Apps (${unpinnedRunningApps.length})`}
                      </span>
                      <div className="vstudio-card-group">
                        {unpinnedRunningApps.length === 0 ? (
                          <div className="vstudio-empty">
                            {isTr ? "Açık tüm uygulamalar zaten sabitlenmiş." : "All currently open apps are already pinned."}
                          </div>
                        ) : (
                          unpinnedRunningApps.map((g) => (
                            <div key={g.appKey} className="vstudio-row-item">
                              <div className="vstudio-running-left">
                                {g.iconDataUrl && (
                                  <img
                                    src={g.iconDataUrl}
                                    alt={g.appName}
                                    className="vstudio-running-icon"
                                  />
                                )}
                                <div className="vstudio-row-copy">
                                  <strong>{g.appName}</strong>
                                  <small>{g.exePath}</small>
                                </div>
                              </div>
                              {onTogglePin && (
                                <button
                                  type="button"
                                  className="vstudio-action-btn"
                                  onClick={() => onTogglePin(g)}
                                >
                                  <Pin size={12} />
                                  <span>{isTr ? "Sabitle" : "Pin"}</span>
                                </button>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </>
                )}

                {/* ==================== 2. APPEARANCE ==================== */}
                {category === "appearance" && (
                  <>
                    <div className="vstudio-section">
                      <div className="vstudio-preset-head">
                        <span className="vstudio-group-label">
                          {isTr ? "Hazır Temalar (Tek Tık)" : "Curated Themes (1-Click)"}
                        </span>
                        <div className="vstudio-inline-ctrls">
                          <button
                            type="button"
                            className="vstudio-choice-pill"
                            onClick={async () => {
                              try {
                                const presetId = detectActiveThemePreset(settings) ?? "pastel-chalk";
                                const res = await dockBridge.syncExternalThemes(presetId);
                                setTermSyncNotice(res.message);
                              } catch (err) {
                                setTermSyncNotice(String(err));
                              }
                            }}
                            title={
                              isTr
                                ? "Aktif temayı Windows Terminal settings.json ile senkronize et"
                                : "Sync active palette to Windows Terminal settings.json"
                            }
                          >
                            <Terminal size={11} />
                            <span>{isTr ? "Terminale Aktar" : "Sync Terminal"}</span>
                          </button>
                        </div>
                      </div>
                      {termSyncNotice && (
                        <div className="vstudio-sync-note">{termSyncNotice}</div>
                      )}
                      <div className="vstudio-preset-grid">
                        {THEME_PRESETS.map((preset) => {
                          const isSelected = detectActiveThemePreset(settings) === preset.id;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              className={`vstudio-preset-card ${isSelected ? "is-selected" : ""}`}
                              style={
                                {
                                  "--preset-bg": preset.swatches[0],
                                  "--preset-accent": preset.swatches[1],
                                  "--preset-accent2": preset.swatches[2],
                                } as React.CSSProperties
                              }
                              onClick={() => onUpdate(applyThemePresetToSettings(settings, preset.id))}
                            >
                              <div className="vstudio-preset-preview" aria-hidden="true">
                                <span className="vstudio-preset-bar" />
                                <span className="vstudio-preset-dots">
                                  <i style={{ background: preset.swatches[0] }} />
                                  <i style={{ background: preset.swatches[1] }} />
                                  <i style={{ background: preset.swatches[2] }} />
                                </span>
                              </div>
                              <div className="vstudio-preset-copy">
                                <strong>{isTr ? preset.trName : preset.name}</strong>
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
                    </div>

                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        {isTr ? "Dock Mimarisi" : "Dock Architecture"}
                      </span>
                      <div className="vstudio-card-grid-4">
                        {ARCHITECTURE_CARDS.map((card) => {
                          const selected = settings.theme === card.id;
                          return (
                            <button
                              key={card.id}
                              type="button"
                              className={`vstudio-visual-card ${selected ? "is-selected" : ""}`}
                              onClick={() => updateField("theme", card.id)}
                            >
                              <div className="vstudio-svg-stage">
                                {renderArchitectureSvg(card.id)}
                              </div>
                              <strong>{card.title}</strong>
                              <small>{card.sub}</small>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="vstudio-accordion">
                      <button
                        type="button"
                        className="vstudio-accordion-head"
                        onClick={() => setAdvancedStyleOpen((v) => !v)}
                      >
                        <div className="vstudio-acc-copy">
                          <strong>
                            {isTr ? "Gelişmiş Görünüm, Yüzey & Klasik Materyaller" : "Advanced Appearance, Element Editor & Classic Materials"}
                            {isClassicActive && (
                              <span className="vstudio-pill-badge">{isTr ? "Klasik" : "Classic"}</span>
                            )}
                          </strong>
                          <small>
                            {isTr
                              ? "Duvar kağıdı vurgusu, öğe yarıçap/opaklık ayarları, cam efekti ve klasik cam temaları"
                              : "Wallpaper accent, radius/opacity sliders, glass blur & classic materials"}
                          </small>
                        </div>
                        <ChevronDown
                          size={15}
                          className={`vstudio-chevron ${advancedStyleOpen ? "is-open" : ""}`}
                        />
                      </button>

                      {advancedStyleOpen && (
                        <div className="vstudio-accordion-body">
                          <AppearanceElementEditor
                            settings={settings}
                            t={t}
                            onUpdate={onUpdate}
                          />

                          <div className="vstudio-swatch-grid">
                            {CLASSIC_PRESETS.map((preset) => {
                              const selected = settings.theme === preset.id;
                              return (
                                <button
                                  key={preset.id}
                                  type="button"
                                  className={`vstudio-swatch-card ${selected ? "is-selected" : ""}`}
                                  onClick={() => updateField("theme", preset.id)}
                                >
                                  <span
                                    className="vstudio-swatch-sample"
                                    style={{ background: preset.bg, borderColor: preset.border }}
                                  />
                                  <span className="vstudio-swatch-meta">
                                    <strong>{preset.label}</strong>
                                    <small>{preset.desc}</small>
                                  </span>
                                </button>
                              );
                            })}
                          </div>

                          <div className="vstudio-row-item is-inset">
                            <div className="vstudio-row-copy">
                              <strong>
                                {isTr ? "Yarı Saydam Cam (Acrylic)" : "Translucent Glass"}
                                {!compositionEnabled && settings.transparentMode && (
                                  <span className="vstudio-warn-badge">Fallback</span>
                                )}
                              </strong>
                              <small>
                                {isTr
                                  ? "Dock arkasında donanım hızlandırmalı buzlu cam"
                                  : "Hardware compositor acrylic translucency behind dock chrome"}
                              </small>
                            </div>
                            <ToggleSwitch
                              checked={settings.transparentMode}
                              onChange={(v) => updateField("transparentMode", v)}
                              ariaLabel="Translucent Glass"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}

                {/* ==================== 3. WIDGETS & KITS ==================== */}
                {category === "widgets" && (
                  <>
                    <KitSelectorBar
                      settings={settings}
                      isTurkish={isTr}
                      onUpdate={onUpdate}
                    />

                    <div className="vstudio-section">
                      <div className="vstudio-section-head">
                        <span className="vstudio-group-label">
                          {t("studio.presets.label", {
                            count: settings.enabledWidgets.length,
                            total: WIDGET_REGISTRY.length,
                          })}
                        </span>
                        <div className="vstudio-inline-ctrls">
                          <button
                            type="button"
                            className="vstudio-choice-pill"
                            onClick={() => applyWidgetPreset("minimal")}
                          >
                            {t("studio.presets.minimal")}
                          </button>
                          <button
                            type="button"
                            className="vstudio-choice-pill"
                            onClick={() => applyWidgetPreset("developer")}
                          >
                            {t("studio.presets.developer")}
                          </button>
                          <button
                            type="button"
                            className="vstudio-choice-pill"
                            onClick={() => applyWidgetPreset("full")}
                          >
                            {t("studio.presets.fullSuite")}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        {isTr ? "AI & Geliştirici Modülleri" : "AI & Developer Modules"}
                      </span>
                      <div className="vstudio-widget-grid">
                        {devWidgets.map((w) => {
                          const enabled = settings.enabledWidgets.includes(w.id);
                          const allowed = isWidgetAllowedInKit(w.id, settings.activeKit);
                          return (
                            <div
                              key={w.id}
                              className={`vstudio-widget-card ${enabled ? "is-selected" : ""} ${!allowed ? "is-kit-dim" : ""}`}
                            >
                              <div className="vstudio-row-copy">
                                <strong>{w.label}</strong>
                                <small>{w.description}</small>
                                {!allowed && (
                                  <span className="vstudio-kit-filtered-note">
                                    {isTr
                                      ? `${getWorkspaceKitMeta(settings.activeKit).label} kitinde gizli`
                                      : `Hidden in ${getWorkspaceKitMeta(settings.activeKit).label} kit`}
                                  </span>
                                )}
                              </div>
                              <ToggleSwitch
                                checked={enabled}
                                onChange={() => toggleWidget(w.id)}
                                ariaLabel={w.label}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        {isTr ? "Sistem & Üretkenlik" : "System & Productivity"}
                      </span>
                      <div className="vstudio-widget-grid">
                        {[...sysWidgets, ...kitWidgets].map((w) => {
                          const enabled = settings.enabledWidgets.includes(w.id);
                          const allowed = isWidgetAllowedInKit(w.id, settings.activeKit);
                          return (
                            <div
                              key={w.id}
                              className={`vstudio-widget-card ${enabled ? "is-selected" : ""} ${!allowed ? "is-kit-dim" : ""}`}
                            >
                              <div className="vstudio-row-copy">
                                <strong>{w.label}</strong>
                                <small>{w.description}</small>
                                {!allowed && (
                                  <span className="vstudio-kit-filtered-note">
                                    {isTr
                                      ? `${getWorkspaceKitMeta(settings.activeKit).label} kitinde gizli`
                                      : `Hidden in ${getWorkspaceKitMeta(settings.activeKit).label} kit`}
                                  </span>
                                )}
                              </div>
                              <ToggleSwitch
                                checked={enabled}
                                onChange={() => toggleWidget(w.id)}
                                ariaLabel={w.label}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="vstudio-accordion">
                      <button
                        type="button"
                        className="vstudio-accordion-head"
                        onClick={() => setFeedsOpen((v) => !v)}
                      >
                        <div className="vstudio-acc-copy">
                          <strong>{isTr ? "Özel Eklentiler & Veri Kaynakları" : "Custom Plugins & Data Feeds"}</strong>
                          <small>
                            {isTr
                              ? "Özel Dock eklentileri, Hava Durumu şehri ve GitHub kullanıcı adı"
                              : "Custom Dock plugins, Weather city & GitHub account handle"}
                          </small>
                        </div>
                        <ChevronDown
                          size={15}
                          className={`vstudio-chevron ${feedsOpen ? "is-open" : ""}`}
                        />
                      </button>

                      {feedsOpen && (
                        <div className="vstudio-accordion-body">
                          <DockPluginsManager isTurkish={isTr} />

                          <div className="vstudio-path-row">
                            <div className="vstudio-row-copy">
                              <strong>{isTr ? "Hava Durumu Şehri" : "Weather City"}</strong>
                              <small>{isTr ? "Open-Meteo konumu" : "Location used by Open-Meteo"}</small>
                            </div>
                            <div className="vstudio-path-ctrls">
                              <input
                                type="text"
                                className="vstudio-input"
                                value={cityDraft}
                                placeholder="Istanbul"
                                onChange={(e) => setCityDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") updateField("weatherCity", cityDraft);
                                }}
                              />
                              <button
                                type="button"
                                className="vstudio-action-btn"
                                onClick={() => updateField("weatherCity", cityDraft)}
                              >
                                <Check size={12} /> {isTr ? "Kaydet" : "Save"}
                              </button>
                            </div>
                          </div>

                          <div className="vstudio-path-row">
                            <div className="vstudio-row-copy">
                              <strong>{isTr ? "GitHub Kullanıcı Adı" : "GitHub Username"}</strong>
                              <small>{isTr ? "GitHub etkinliği için kullanıcı" : "Account handle polled by GitHub Activity"}</small>
                            </div>
                            <div className="vstudio-path-ctrls">
                              <input
                                type="text"
                                className="vstudio-input"
                                value={githubDraft}
                                placeholder="octocat"
                                onChange={(e) => setGithubDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") updateField("githubUsername", githubDraft);
                                }}
                              />
                              <button
                                type="button"
                                className="vstudio-action-btn"
                                onClick={() => updateField("githubUsername", githubDraft)}
                              >
                                <Check size={12} /> {isTr ? "Kaydet" : "Save"}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}

                {/* ==================== 4. AI & CONNECT ==================== */}
                {category === "ai" && aiSub === "models" && <LocalAiSettingsTab />}

                {category === "ai" && aiSub === "workspace" && (
                  <>
                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        {isTr ? "Agent Center Kenar Paneli" : "Agent Center Edge Panel"}
                      </span>
                      <div className="vstudio-card-grid-2">
                        {(
                          [
                            {
                              id: "left",
                              title: isTr ? "Sol Kenar" : "Left Screen Edge",
                              sub: isTr ? "Agent Center soldan açılsın" : "Slide Agent Center from left border",
                            },
                            {
                              id: "right",
                              title: isTr ? "Sağ Kenar" : "Right Screen Edge",
                              sub: isTr ? "Agent Center sağdan açılsın" : "Slide Agent Center from right border",
                            },
                          ] as const
                        ).map((side) => {
                          const selected = settings.edgePanelSide === side.id;
                          return (
                            <button
                              key={side.id}
                              type="button"
                              className={`vstudio-visual-card ${selected ? "is-selected" : ""}`}
                              onClick={() => updateField("edgePanelSide", side.id)}
                            >
                              {renderEdgeSideSvg(side.id, selected)}
                              <strong>{side.title}</strong>
                              <small>{side.sub}</small>
                            </button>
                          );
                        })}
                      </div>

                      <div className="vstudio-row-item is-standalone">
                        <div className="vstudio-row-copy">
                          <strong>{isTr ? "Kenar Panelini Her Zaman Üstte Tut" : "Keep Edge Panel Always on Top"}</strong>
                          <small>
                            {isTr
                              ? "Agent Center'ı IDE ve terminal pencerelerinin üzerinde sabitle"
                              : "Pin Agent Center above IDE and terminal windows"}
                          </small>
                        </div>
                        <ToggleSwitch
                          checked={settings.edgePanelPinned}
                          onChange={(v) => updateField("edgePanelPinned", v)}
                          ariaLabel="Keep Edge Panel Always on Top"
                        />
                      </div>
                    </div>

                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        {isTr ? "Deep Vibe & Takip Yolları" : "Deep Vibe & Tracked Paths"}
                      </span>
                      <div className="vstudio-card-group">
                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>{isTr ? "Odak Süresi" : "Focus Session Duration"}</strong>
                            <small>{isTr ? "Deep Vibe varsayılan sprint süresi" : "Default sprint timer preset"}</small>
                          </div>
                          <div className="vstudio-inline-ctrls">
                            {([25, 50, 90] as const).map((mins) => (
                              <button
                                key={mins}
                                type="button"
                                className={`vstudio-choice-pill ${settings.vibePresetMinutes === mins ? "is-selected" : ""}`}
                                onClick={() => updateField("vibePresetMinutes", mins)}
                              >
                                {mins}m
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>{isTr ? "Dikkat Dağıtıcıları Küçült" : "Minimize Distractions on Start"}</strong>
                            <small>{isTr ? "Deep Vibe başlayınca ilgisiz pencereleri küçült" : "Hide unrelated windows on Vibe entry"}</small>
                          </div>
                          <ToggleSwitch
                            checked={settings.vibeMinimizeDistractions}
                            onChange={(v) => updateField("vibeMinimizeDistractions", v)}
                            ariaLabel="Minimize Distractions on Start"
                          />
                        </div>

                        <div className="vstudio-path-row is-in-group">
                          <div className="vstudio-row-copy">
                            <strong>{isTr ? "Git Çalışma Alanı" : "Tracked Git Workspace"}</strong>
                            <small>{isTr ? "Boşsa aktif ajanlardan otomatik algılanır" : "Auto-detected from active agents when empty"}</small>
                          </div>
                          <div className="vstudio-path-ctrls">
                            <input
                              type="text"
                              className="vstudio-input"
                              placeholder="Auto"
                              value={gitRepoDraft}
                              onChange={(e) => setGitRepoDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") updateField("trackedGitRepo", gitRepoDraft);
                              }}
                            />
                            <button
                              type="button"
                              className="vstudio-mini-btn"
                              onClick={() => void handleBrowsePath("folder")}
                            >
                              <FolderOpen size={12} />
                            </button>
                            <button
                              type="button"
                              className="vstudio-action-btn"
                              onClick={() => updateField("trackedGitRepo", gitRepoDraft)}
                            >
                              <Check size={12} />
                            </button>
                          </div>
                        </div>

                        <div className="vstudio-path-row is-in-group">
                          <div className="vstudio-row-copy">
                            <strong>{isTr ? "Takip Edilen Log Dosyası" : "Tracked Log File"}</strong>
                            <small>{isTr ? "Varsayılan: veliq dock.log" : "Defaults to veliq dock.log"}</small>
                          </div>
                          <div className="vstudio-path-ctrls">
                            <input
                              type="text"
                              className="vstudio-input"
                              placeholder="Auto"
                              value={logFileDraft}
                              onChange={(e) => setLogFileDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") updateField("trackedLogFile", logFileDraft);
                              }}
                            />
                            <button
                              type="button"
                              className="vstudio-mini-btn"
                              onClick={() => void handleBrowsePath("file")}
                            >
                              <FileCode2 size={12} />
                            </button>
                            <button
                              type="button"
                              className="vstudio-action-btn"
                              onClick={() => updateField("trackedLogFile", logFileDraft)}
                            >
                              <Check size={12} />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {category === "ai" && aiSub === "companion" && (
                  <>
                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        {isTr ? "Mobil & Tablet Companion" : "Mobile & Tablet Companion"}
                      </span>
                      <div className="vstudio-card-group">
                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>{isTr ? "Companion Sunucusunu Aç" : "Enable HTTPS/WSS Companion Host"}</strong>
                            <small>{isTr ? "Telefon ve tablet eşleştirme için yerel TLS sunucu" : "Run embedded TLS server for phone & tablet pairing"}</small>
                          </div>
                          <ToggleSwitch
                            checked={settings.companionEnabled}
                            onChange={(v) => updateField("companionEnabled", v)}
                            ariaLabel="Enable HTTPS/WSS Companion Host"
                          />
                        </div>

                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>{isTr ? "Yerel Wi-Fi / LAN Erişimi" : "Allow Local Wi-Fi / LAN Connections"}</strong>
                            <small>{isTr ? "Aynı ağdaki telefonların bağlanmasına izin ver" : "Bind local network interface for nearby devices"}</small>
                          </div>
                          <ToggleSwitch
                            checked={settings.companionLanAccess}
                            onChange={(v) => updateField("companionLanAccess", v)}
                            ariaLabel="Allow Local Wi-Fi / LAN Connections"
                          />
                        </div>

                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>{isTr ? "Telefondan Ajan Onayı" : "Allow Remote Agent Approvals"}</strong>
                            <small>{isTr ? "CLI/IDE araç izinlerini telefondan onayla veya reddet" : "Approve or reject agent confirmations from phone"}</small>
                          </div>
                          <ToggleSwitch
                            checked={settings.companionAllowRemoteApprovals}
                            onChange={(v) => updateField("companionAllowRemoteApprovals", v)}
                            ariaLabel="Allow Remote Agent Approvals"
                          />
                        </div>

                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>{isTr ? "Bağlıyken Widget'ları Telefona Aktar" : "Offload Dock Widgets when Online"}</strong>
                            <small>{isTr ? "Companion açıkken Dock'u sade tut" : "Hand desktop widgets off to paired Companion screen"}</small>
                          </div>
                          <ToggleSwitch
                            checked={Boolean(settings.companionOffload)}
                            onChange={(v) => updateField("companionOffload", v)}
                            ariaLabel="Offload Dock Widgets when Online"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="vstudio-accordion">
                      <button
                        type="button"
                        className="vstudio-accordion-head"
                        onClick={() => setCompanionAdvOpen((v) => !v)}
                      >
                        <div className="vstudio-acc-copy">
                          <strong>{isTr ? "Gelişmiş Ağ (mDNS & Port)" : "Advanced Network (mDNS & Port)"}</strong>
                          <small>{isTr ? "Zero-config keşif ve özel port" : "mDNS advertisement & custom server port"}</small>
                        </div>
                        <ChevronDown
                          size={15}
                          className={`vstudio-chevron ${companionAdvOpen ? "is-open" : ""}`}
                        />
                      </button>

                      {companionAdvOpen && (
                        <div className="vstudio-accordion-body">
                          <div className="vstudio-row-item is-inset">
                            <div className="vstudio-row-copy">
                              <strong>Advertise mDNS (_veliq._tcp.local)</strong>
                              <small>{isTr ? "Yerel Wi-Fi'da otomatik keşif" : "Enable zero-config discovery on local network"}</small>
                            </div>
                            <ToggleSwitch
                              checked={settings.companionMdnsEnabled}
                              onChange={(v) => updateField("companionMdnsEnabled", v)}
                              ariaLabel="Advertise mDNS"
                            />
                          </div>

                          <div className="vstudio-row-item is-inset">
                            <div className="vstudio-row-copy">
                              <strong>{isTr ? "Companion Portu" : "Companion Server Port"}</strong>
                              <small>1024 – 65535</small>
                            </div>
                            <div className="vstudio-inline-ctrls">
                              <input
                                type="number"
                                min={1024}
                                max={65535}
                                className="vstudio-input is-narrow"
                                value={portDraft}
                                onChange={(e) => setPortDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") savePort();
                                }}
                              />
                              <button
                                type="button"
                                className="vstudio-action-btn"
                                onClick={savePort}
                              >
                                <Check size={12} /> {isTr ? "Uygula" : "Apply"}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}

                {/* ==================== 5. SYSTEM ==================== */}
                {category === "system" && systemSub === "about" && (
                  <>
                    <div className="vstudio-section">
                      <div className="vstudio-brand-card">
                        <div className="vstudio-brand-copy">
                          <strong>veliq v0.3.7</strong>
                          <small>Windows Dock &amp; Local AI Workspace</small>
                        </div>
                        <div className="vstudio-inline-ctrls">
                          <span
                            className={`vstudio-status-chip ${compositionEnabled ? "" : "is-warn"}`}
                          >
                            {compositionEnabled ? "DWM Glass" : "Fallback"}
                          </span>
                          <button
                            type="button"
                            className="vstudio-action-btn"
                            onClick={onRefresh}
                          >
                            <RefreshCw size={12} />
                            <span>{isTr ? "Yenile" : "Refresh"}</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="vstudio-section">
                      <span className="vstudio-group-label">{isTr ? "Güncellemeler" : "App Updates"}</span>
                      <div className="vstudio-row-item is-tile">
                        <div className="vstudio-row-copy">
                          <strong>
                            {updateState.status === "available"
                              ? `Update Ready: v${updateState.version}`
                              : updateState.status === "downloading"
                              ? `Downloading update${typeof updateState.progress === "number" ? ` (${updateState.progress}%)` : "..."}`
                              : updateState.status === "latest"
                              ? (isTr ? "Güncel (v0.3.7)" : "Up to date (v0.3.7)")
                              : updateState.status === "error"
                              ? (isTr ? "Güncelleme kontrolü başarısız" : "Update check failed")
                              : (isTr ? "İmzalı Otomatik Güncellemeler" : "Signed Auto-Updates")}
                          </strong>
                          <small>
                            {updateState.status === "available"
                              ? updateState.notes || "Click Download & Restart to install."
                              : updateState.message ||
                                (isTr
                                  ? "GitHub Releases üzerinden yeni sürümleri kontrol et."
                                  : "Verify and install signed updates directly from GitHub Releases.")}
                          </small>
                        </div>
                        <div className="vstudio-inline-ctrls">
                          {updateState.status === "available" ? (
                            <button
                              type="button"
                              className="vstudio-action-btn is-primary"
                              onClick={() => void handleInstallUpdate()}
                            >
                              <Download size={12} />
                              <span>{isTr ? "İndir & Yeniden Başlat" : "Download & Restart"}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="vstudio-action-btn"
                              disabled={updateState.status === "checking" || updateState.status === "downloading"}
                              onClick={() => void handleCheckUpdates()}
                            >
                              <RefreshCw size={12} />
                              <span>
                                {updateState.status === "checking"
                                  ? (isTr ? "Kontrol ediliyor..." : "Checking...")
                                  : (isTr ? "Güncellemeleri Kontrol Et" : "Check for Updates")}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        <Keyboard size={12} /> {t("studio.about.shortcuts")}
                      </span>
                      <div className="vstudio-card-group">
                        <div className="vstudio-row-item">
                          <span className="vstudio-shortcut-desc">Omni Command Palette</span>
                          <kbd className="vstudio-kbd">Ctrl + Alt + Space</kbd>
                        </div>
                        <div className="vstudio-row-item">
                          <span className="vstudio-shortcut-desc">AI Agent Center</span>
                          <kbd className="vstudio-kbd">Ctrl + Alt + A</kbd>
                        </div>
                        <div className="vstudio-row-item">
                          <span className="vstudio-shortcut-desc">Deep Vibe Flow</span>
                          <kbd className="vstudio-kbd">Ctrl + Alt + V</kbd>
                        </div>
                        <div className="vstudio-row-item">
                          <span className="vstudio-shortcut-desc">Work Layouts</span>
                          <kbd className="vstudio-kbd">Ctrl + Alt + L</kbd>
                        </div>
                        <div className="vstudio-row-item">
                          <span className="vstudio-shortcut-desc">{isTr ? "Pencereyi Kapat" : "Close Panel"}</span>
                          <kbd className="vstudio-kbd">Esc</kbd>
                        </div>
                      </div>
                    </div>

                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        {isTr ? `Algılanan Ekranlar (${monitors.length})` : `Detected Displays (${monitors.length})`}
                      </span>
                      <div className="vstudio-widget-grid">
                        {monitors.map((m) => (
                          <div key={m.index} className="vstudio-row-item is-tile">
                            <div className="vstudio-row-copy">
                              <strong>{m.isPrimary ? "Primary" : `Display ${m.index + 1}`}</strong>
                              <small>{m.width}×{m.height} · {Math.round(m.scaleFactor * 100)}% ({m.dpi} DPI)</small>
                            </div>
                            <Monitor size={15} className="vstudio-dim-icon" />
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="vstudio-section">
                      <div className="vstudio-danger-row">
                        <div className="vstudio-row-copy">
                          <strong>{isTr ? "veliq.'ten Çık" : "Exit veliq."}</strong>
                          <small>
                            {isTr
                              ? "AppBar alanını temiz şekilde bırakır ve arka plan izlemeyi durdurur"
                              : "Unregisters AppBar workspace cleanly and stops all background watchers"}
                          </small>
                        </div>
                        <button
                          type="button"
                          className="vstudio-quit-btn"
                          onClick={onQuit}
                        >
                          <Power size={13} />
                          <span>{t("studio.about.quitBtn")}</span>
                        </button>
                      </div>
                    </div>
                  </>
                )}

                {category === "system" && systemSub === "backup" && (
                  <>
                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        {isTr ? "Dışa & İçe Aktar" : "Export & Import"}
                      </span>
                      <div className="vstudio-card-group">
                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>{isTr ? "Ayarları Yedekle (JSON)" : "Backup All Preferences"}</strong>
                            <small>{isTr ? "Tema, widget, monitör ve AI ayarlarını JSON olarak indir" : "Save all settings to portable JSON"}</small>
                          </div>
                          <div className="vstudio-inline-ctrls">
                            <button
                              type="button"
                              className="vstudio-action-btn"
                              onClick={handleExportDownload}
                            >
                              <Download size={12} />
                              <span>{isTr ? "İndir" : "Download"}</span>
                            </button>
                            <button
                              type="button"
                              className="vstudio-mini-btn"
                              onClick={() => void handleCopyJson()}
                            >
                              <ClipboardCopy size={12} />
                              <span>{isTr ? "Kopyala" : "Copy"}</span>
                            </button>
                          </div>
                        </div>

                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>{isTr ? "JSON Yedeği Geri Yükle" : "Import Configuration JSON"}</strong>
                            <small>{isTr ? "Sabit uygulamalar korunarak kayıtlı ayarlar uygulanır" : "Applies saved settings while keeping pins safe"}</small>
                          </div>
                          <div className="vstudio-inline-ctrls">
                            <input
                              ref={fileInputRef}
                              type="file"
                              accept=".json,application/json"
                              hidden
                              onChange={handleUploadFileChange}
                            />
                            <button
                              type="button"
                              className="vstudio-action-btn"
                              onClick={() => fileInputRef.current?.click()}
                            >
                              <Upload size={12} />
                              <span>{isTr ? "Dosya Seç" : "Upload .json"}</span>
                            </button>
                            <button
                              type="button"
                              className="vstudio-mini-btn"
                              onClick={() => setPasteOpen((v) => !v)}
                            >
                              {pasteOpen ? (isTr ? "Gizle" : "Hide") : (isTr ? "Yapıştır" : "Paste")}
                            </button>
                          </div>
                        </div>

                        {pasteOpen && (
                          <div className="vstudio-import-box">
                            <textarea
                              className="vstudio-textarea"
                              rows={5}
                              placeholder='Paste veliq-settings-backup JSON here...'
                              value={importJsonText}
                              onChange={(e) => setImportJsonText(e.target.value)}
                            />
                            <div className="vstudio-import-actions">
                              <button
                                type="button"
                                className="vstudio-action-btn"
                                disabled={!importJsonText.trim()}
                                onClick={() => applyImportedJson(importJsonText)}
                              >
                                <Check size={12} /> {isTr ? "Uygula" : "Apply Imported Settings"}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        {isTr ? "Fabrika Ayarları" : "Reset to Defaults"}
                      </span>
                      <div className="vstudio-card-group">
                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>{isTr ? "Sabit Uygulamaları Koru" : "Preserve Pinned Apps & Folders"}</strong>
                            <small>{isTr ? "Sıfırlarken Dock'taki sabit uygulamalar silinmesin" : "Keep your Dock app pins on reset"}</small>
                          </div>
                          <ToggleSwitch
                            checked={keepPinsOnReset}
                            onChange={setKeepPinsOnReset}
                            ariaLabel="Preserve Pinned Apps & Folders"
                          />
                        </div>

                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>{isTr ? "Varsayılanlara Sıfırla" : "Restore Factory Defaults"}</strong>
                            <small>{isTr ? "Tema, boyut ve modülleri başlangıç durumuna döndür" : "Reset theme, sizing & widgets to defaults"}</small>
                          </div>
                          {!confirmReset ? (
                            <button
                              type="button"
                              className="vstudio-mini-btn is-danger"
                              onClick={() => setConfirmReset(true)}
                            >
                              <RotateCcw size={12} />
                              <span>{isTr ? "Sıfırla" : "Reset"}</span>
                            </button>
                          ) : (
                            <div className="vstudio-inline-ctrls">
                              <button
                                type="button"
                                className="vstudio-mini-btn is-danger"
                                onClick={handleResetDefaults}
                              >
                                {isTr ? "Onayla" : "Confirm"}
                              </button>
                              <button
                                type="button"
                                className="vstudio-mini-btn"
                                onClick={() => setConfirmReset(false)}
                              >
                                {isTr ? "Vazgeç" : "Cancel"}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {backupNotice && (
                      <div
                        className={`vstudio-notice ${backupNotice.kind === "err" ? "is-err" : "is-ok"}`}
                      >
                        {backupNotice.text}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  );
};
