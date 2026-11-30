import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArchiveRestore,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCopy,
  Cpu,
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
  Pencil,
  Pin,
  Power,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Smartphone,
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
import type { TranslationKey } from "../../i18n/translations";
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
  | "appearance"
  | "edit"
  | "pins"
  | "local_ai"
  | "widgets"
  | "behavior"
  | "dev"
  | "companion"
  | "backup"
  | "about";

interface NavCategory {
  id: StudioCategoryId;
  group: "design" | "workspace" | "system";
  label: string;
  subtitle: string;
  icon: React.ReactNode;
}

interface SearchEntry {
  id: string;
  category: StudioCategoryId;
  categoryLabel: string;
  title: string;
  description: string;
  keywords: string;
  openSection?: "classic" | "geometry" | "feeds";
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
    id: "appearance",
    group: "design",
    label: "Appearance & Style",
    subtitle: "Architecture, edge placement, sizing & presets",
    icon: <Palette size={15} />,
  },
  {
    id: "edit",
    group: "design",
    label: "Edit Dock",
    subtitle: "Zones, open/pinned split & widget order",
    icon: <Pencil size={15} />,
  },
  {
    id: "pins",
    group: "design",
    label: "Pinned Apps",
    subtitle: "Pinned order, app folders & quick pin",
    icon: <Pin size={15} />,
  },
  {
    id: "local_ai",
    group: "workspace",
    label: "Local AI & Models",
    subtitle: "1-click Ollama, GGUF models & optional Pico ecosystem",
    icon: <Sparkles size={15} />,
  },
  {
    id: "widgets",
    group: "workspace",
    label: "Widgets & Modules",
    subtitle: "Enable modules, presets & data feeds",
    icon: <LayoutGrid size={15} />,
  },
  {
    id: "behavior",
    group: "workspace",
    label: "Behavior & Mode",
    subtitle: "Taskbar replacement, auto-hide & startup",
    icon: <SlidersHorizontal size={15} />,
  },
  {
    id: "dev",
    group: "workspace",
    label: "AI & Dev Workspace",
    subtitle: "Edge Panel, Deep Vibe & tracked paths",
    icon: <Cpu size={15} />,
  },
  {
    id: "companion",
    group: "system",
    label: "Companion & Mobile",
    subtitle: "HTTPS/WSS server, mDNS & widget offload",
    icon: <Smartphone size={15} />,
  },
  {
    id: "backup",
    group: "system",
    label: "Settings Backup",
    subtitle: "Export JSON, restore & reset defaults",
    icon: <ArchiveRestore size={15} />,
  },
  {
    id: "about",
    group: "system",
    label: "About veliq.",
    subtitle: "System info, monitors, shortcuts & quit",
    icon: <Info size={15} />,
  },
];

const NAV_GROUPS: ReadonlyArray<{ id: "design" | "workspace" | "system"; title: string }> = [
  { id: "design", title: "DESIGN" },
  { id: "workspace", title: "AI & WORKSPACE" },
  { id: "system", title: "SYSTEM" },
];

const NAV_LABEL_KEYS: Record<
  StudioCategoryId,
  { label?: TranslationKey; subtitle?: TranslationKey; fallbackLabel: string; fallbackSub: string }
> = {
  appearance: {
    label: "studio.nav.appearance",
    subtitle: "studio.nav.appearanceSub",
    fallbackLabel: "Appearance & Style",
    fallbackSub: "Architecture, edge placement & presets",
  },
  edit: {
    label: "studio.nav.edit",
    subtitle: "studio.nav.editSub",
    fallbackLabel: "Edit Dock",
    fallbackSub: "Zones, open/pinned split & widget order",
  },
  pins: {
    label: "studio.nav.pins",
    subtitle: "studio.nav.pinsSub",
    fallbackLabel: "Pinned Apps",
    fallbackSub: "Pinned order & app folders",
  },
  local_ai: {
    fallbackLabel: "Local AI & Models",
    fallbackSub: "1-click Ollama, GGUF models & optional ecosystem",
  },
  behavior: {
    label: "studio.nav.behavior",
    subtitle: "studio.nav.behaviorSub",
    fallbackLabel: "Behavior & Mode",
    fallbackSub: "Taskbar replacement, auto-hide & startup",
  },
  widgets: {
    label: "studio.nav.widgets",
    subtitle: "studio.nav.widgetsSub",
    fallbackLabel: "Widgets & Modules",
    fallbackSub: "Enable modules & data feeds",
  },
  dev: {
    label: "studio.nav.dev",
    subtitle: "studio.nav.devSub",
    fallbackLabel: "AI & Dev Workspace",
    fallbackSub: "Edge Panel, Deep Vibe & tracked paths",
  },
  companion: {
    label: "studio.nav.companion",
    subtitle: "studio.nav.companionSub",
    fallbackLabel: "Companion & Mobile",
    fallbackSub: "HTTPS/WSS server & phone pairing",
  },
  backup: {
    label: "studio.nav.backup",
    subtitle: "studio.nav.backupSub",
    fallbackLabel: "Settings Backup",
    fallbackSub: "Export JSON, restore & reset defaults",
  },
  about: {
    label: "studio.nav.about",
    subtitle: "studio.nav.aboutSub",
    fallbackLabel: "About veliq.",
    fallbackSub: "System info, monitors & updates",
  },
};

const SEARCH_INDEX: ReadonlyArray<SearchEntry> = [
  {
    id: "interface-language",
    category: "appearance",
    categoryLabel: "Appearance & Style",
    title: "Interface Language (EN / TR / ES / DE)",
    description: "Switch desktop studio, Macro Ring, Edge Panel & menus between English, Turkish, Spanish and German",
    keywords: "language dil idioma sprache english turkce espanol deutsch en tr es de",
  },
  {
    id: "atelier-surface",
    category: "appearance",
    categoryLabel: "Appearance & Style",
    title: "Window Aesthetic (Parchment / Nocturne / Timeline), Wallpaper Accent & Element Editor",
    description: "Follow time of day, sample desktop wallpaper colors, tune bar/menu/widget radii & Reduced Motion",
    keywords: "atelier surface parchment nocturne timeline wallpaper accent palette element radius opacity shadow reduced motion",
  },
  {
    id: "arch",
    category: "appearance",
    categoryLabel: "Appearance & Style",
    title: "Dock Architecture",
    description: "Split Islands, Monolith Blade, Kinetic Shelf, Editorial Quiet",
    keywords: "theme architecture split monolith kinetic editorial style",
  },
  {
    id: "pos",
    category: "appearance",
    categoryLabel: "Appearance & Style",
    title: "Dock Position & Bar Style",
    description: "Screen edge (Bottom, Top, Left, Right) and Floating Pill vs Full Width",
    keywords: "position edge bottom top left right pill full width layout",
  },
  {
    id: "icon-size",
    category: "appearance",
    categoryLabel: "Appearance & Style",
    title: "Icon Size & Edge Margin",
    description: "Adjust icon pixel scale (32–64px) and outer clearance margin",
    keywords: "icon size scale margin gap spacing padding",
  },
  {
    id: "classic",
    category: "appearance",
    categoryLabel: "Appearance & Style",
    title: "Classic Material Presets & Translucent Glass",
    description: "Dark Glass, Midnight Navy, iOS Frost, Light, Emerald & blur toggle",
    keywords: "classic dark midnight ios light emerald solid blur glass transparent",
    openSection: "classic",
  },
  {
    id: "display",
    category: "appearance",
    categoryLabel: "Appearance & Style",
    title: "Monitor Selection, Multi-Monitor, Max Width & Start Button",
    description: "Target display, show on all monitors, width cap & Start button",
    keywords: "monitor display multi screen width start button geometry",
    openSection: "geometry",
  },
  {
    id: "edit-dock",
    category: "edit",
    categoryLabel: "Edit Dock",
    title: "Edit Dock (Zones, App Split & Widget Order)",
    description: "Assign apps, agents, macro ring, clock & widgets to left/center/right zones",
    keywords: "edit dock customize zones left center right order open pinned split arrange",
  },
  {
    id: "mode",
    category: "behavior",
    categoryLabel: "Behavior & Mode",
    title: "Standard Mode vs Taskbar Replacement",
    description: "Reserve AppBar workspace and inspect Windows Taskbar auto-hide",
    keywords: "mode replacement standard appbar reserve taskbar windows",
  },
  {
    id: "autohide",
    category: "behavior",
    categoryLabel: "Behavior & Mode",
    title: "Smart Auto-Hide, Fullscreen Hide & Autostart",
    description: "Edge trigger reveal, fullscreen game suppression & Windows startup",
    keywords: "auto hide fullscreen startup windows boot autostart",
  },
  {
    id: "pins",
    category: "pins",
    categoryLabel: "Pinned Apps",
    title: "Pinned Apps Order & App Folders",
    description: "Reorder pinned applications, unpin items or pin running windows",
    keywords: "pin pinned apps folder group reorder launch",
  },
  {
    id: "local-ai",
    category: "local_ai",
    categoryLabel: "Local AI & Models",
    title: "Local AI Runtime, Ollama 1-Click Installer & Ecosystem Apps",
    description: "Auto-detect PicoCode/Ollama/LM Studio, install Ollama & download models in 1 click, manage PicoCode/PicoStudio/localVid",
    keywords: "local ai ollama lm studio picocode picostudio localvid gguf model download install vram wake sleep",
  },
  {
    id: "widgets",
    category: "widgets",
    categoryLabel: "Widgets & Modules",
    title: "Dock Widgets, Presets, Weather City & GitHub User",
    description: "Toggle AI Agent Center, Deep Vibe, Port Radar, Git, Docker & feeds",
    keywords: "widget agents vibe port git snippet eyedropper logs docker media weather github pomodoro",
    openSection: "feeds",
  },
  {
    id: "edge-panel",
    category: "dev",
    categoryLabel: "AI & Dev Workspace",
    title: "Edge Panel Side & Deep Vibe Timer",
    description: "Left/right Agent Center dock side, pin on top & 25/50/90m flow defaults",
    keywords: "edge panel agent center side right left always top deep vibe timer distractions",
  },
  {
    id: "paths",
    category: "dev",
    categoryLabel: "AI & Dev Workspace",
    title: "Tracked Git Workspace & Log File",
    description: "Browse default Git repository and live error log tailer file",
    keywords: "git repo workspace log tailer file browse path",
  },
  {
    id: "companion",
    category: "companion",
    categoryLabel: "Companion & Mobile",
    title: "Companion Host, mDNS, Approvals & Widget Offload",
    description: "Phone/tablet pairing host, LAN access, port & automatic widget offload",
    keywords: "companion mobile phone tablet https wss lan mdns offload approvals port",
  },
  {
    id: "backup",
    category: "backup",
    categoryLabel: "Settings Backup",
    title: "Export, Import & Reset Settings",
    description: "Download JSON configuration backup, paste import or reset defaults",
    keywords: "backup export import json reset default",
  },
  {
    id: "about",
    category: "about",
    categoryLabel: "About veliq.",
    title: "Version, Detected Monitors, Hotkeys & Quit",
    description: "Hardware display DPI metrics, global shortcuts and exit veliq.",
    keywords: "about version shortcut hotkey quit exit monitor dpi",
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

function renderModeSvg(mode: DockMode, active: boolean): React.ReactNode {
  const accent = active ? "var(--at-accent)" : "var(--at-muted)";
  return (
    <svg viewBox="0 0 116 46" className="vstudio-svg-pos" aria-hidden="true">
      <rect
        x="4"
        y="4"
        width="108"
        height="38"
        rx="4"
        fill="var(--at-vellum)"
        stroke="var(--at-rule-strong)"
        strokeWidth="1.2"
      />
      <rect x="14" y="10" width="44" height="16" rx="2" fill="var(--at-card)" stroke="var(--at-rule)" strokeWidth="0.8" />
      <rect x="64" y="10" width="38" height="16" rx="2" fill="var(--at-tint)" />
      {mode === "standard" ? (
        <>
          <rect x="30" y="28" width="56" height="6" rx="3" fill={accent} />
          <rect x="4" y="37" width="108" height="5" fill="var(--at-rule-strong)" />
        </>
      ) : (
        <rect x="12" y="32" width="92" height="7" rx="3.5" fill={accent} />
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

const VALID_CATEGORIES = new Set<StudioCategoryId>([
  "appearance",
  "edit",
  "pins",
  "local_ai",
  "widgets",
  "behavior",
  "dev",
  "companion",
  "backup",
  "about",
]);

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
  const [category, setCategory] = useState<StudioCategoryId>(() =>
    requestedCategory && VALID_CATEGORIES.has(requestedCategory as StudioCategoryId)
      ? (requestedCategory as StudioCategoryId)
      : "appearance"
  );
  const { lang: appLang, t } = useI18n(settings.language);
  const [searchQuery, setSearchQuery] = useState("");
  const [subCrumb, setSubCrumb] = useState<string | null>(null);

  const [classicOpen, setClassicOpen] = useState(() =>
    CLASSIC_PRESETS.some((p) => p.id === settings.theme)
  );
  const [moreGeoOpen, setMoreGeoOpen] = useState(false);
  const [feedsOpen, setFeedsOpen] = useState(false);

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
    if (requestedCategory && VALID_CATEGORIES.has(requestedCategory as StudioCategoryId)) {
      setCategory(requestedCategory as StudioCategoryId);
      setSearchQuery("");
      setSubCrumb(null);
    }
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
    setSubCrumb(null);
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
    setSearchQuery("");
    if (entry.openSection === "classic") {
      setClassicOpen(true);
      setSubCrumb("Classic Material Presets");
    } else if (entry.openSection === "geometry") {
      setMoreGeoOpen(true);
      setSubCrumb("More display & geometry options");
    } else if (entry.openSection === "feeds") {
      setFeedsOpen(true);
      setSubCrumb("Widget Feeds");
    } else {
      setSubCrumb(null);
    }
  };

  const iconPct = `${((iconDraft - 32) / (64 - 32)) * 100}%`;
  const marginPct = `${(marginDraft / 64) * 100}%`;
  const maxWidthPct = `${((maxWidthDraft - 480) / (1800 - 480)) * 100}%`;

  const canStepBack = searchQuery.trim().length > 0 || subCrumb !== null;

  const studioSurface = settings.studioSurface ?? "parchment";
  const resolvedSurface = resolveEffectiveSurface(studioSurface);

  const getCategoryLabel = (id: StudioCategoryId): string => {
    const entry = NAV_LABEL_KEYS[id];
    if (entry.label) return t(entry.label);
    if (id === "local_ai" && appLang === "tr") return "Yerel AI & Modeller";
    return entry.fallbackLabel;
  };

  const getGroupTitle = (groupId: "design" | "workspace" | "system"): string => {
    if (appLang === "tr") {
      if (groupId === "design") return "TASARIM";
      if (groupId === "workspace") return "AI & ÇALIŞMA ALANI";
      return "SİSTEM";
    }
    return NAV_GROUPS.find((g) => g.id === groupId)?.title ?? groupId.toUpperCase();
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
            <button
              type="button"
              className="vstudio-back-btn"
              disabled={!canStepBack}
              title={t("studio.back")}
              aria-label={t("studio.back")}
              onClick={() => {
                if (searchQuery) {
                  setSearchQuery("");
                } else {
                  setSubCrumb(null);
                }
              }}
            >
              <ArrowLeft size={14} />
            </button>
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

          <nav className="vstudio-nav" aria-label="Settings categories">
            {NAV_GROUPS.map((group) => {
              const items = NAV_CATEGORIES.filter((c) => c.group === group.id);
              return (
                <div key={group.id} className="vstudio-nav-group">
                  <span className="vstudio-nav-group-title">
                    {getGroupTitle(group.id)}
                  </span>
                  {items.map((item) => {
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
                </div>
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
                {compositionEnabled ? "DWM Glass Active" : "Solid Fallback"}
              </span>
            </span>
          </div>
        </aside>

        <main className="vstudio-main">
          <div className="vstudio-breadcrumb">
            <button
              type="button"
              className="vstudio-crumb-root"
              onClick={() => {
                setSearchQuery("");
                setSubCrumb(null);
              }}
            >
              veliq.
            </button>
            <ChevronRight size={14} className="vstudio-crumb-sep" />
            {searchQuery.trim() ? (
              <span className="vstudio-crumb-leaf">
                Search › &quot;{searchQuery.trim()}&quot;
              </span>
            ) : subCrumb ? (
              <>
                <button
                  type="button"
                  className="vstudio-crumb-parent"
                  onClick={() => setSubCrumb(null)}
                >
                  {getCategoryLabel(activeCategoryMeta.id)}
                </button>
                <ChevronRight size={14} className="vstudio-crumb-sep" />
                <span className="vstudio-crumb-leaf">{subCrumb}</span>
              </>
            ) : (
              <span className="vstudio-crumb-leaf">
                {getCategoryLabel(activeCategoryMeta.id)}
              </span>
            )}
          </div>

          {!searchQuery.trim() &&
            (category === "appearance" || category === "widgets") && (
              <KitSelectorBar
                settings={settings}
                isTurkish={settings.language === "tr"}
                onUpdate={onUpdate}
              />
            )}

          <div className="vstudio-scroll">
            {searchQuery.trim() ? (
              <div className="vstudio-section">
                <span className="vstudio-group-label">
                  {searchResults.length} matching sections
                </span>
                {searchResults.length === 0 ? (
                  <div className="vstudio-empty">
                    No settings matched &quot;{searchQuery.trim()}&quot;.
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
                {category === "appearance" && (
                  <>
                    <div className="vstudio-section">
                      <div className="vstudio-preset-head">
                        <span className="vstudio-group-label">
                          {appLang === "tr" ? "Küratörlü Temalar (Tek Tık)" : "Curated Themes (1-Click)"}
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
                              appLang === "tr"
                                ? "Aktif temayı Windows Terminal settings.json ile senkronize et"
                                : "Sync active palette to Windows Terminal settings.json"
                            }
                          >
                            <Terminal size={11} />
                            <span>{appLang === "tr" ? "Terminale Senkronize Et" : "Sync Terminal"}</span>
                          </button>
                          <span className="vstudio-preset-status">
                            {detectActiveThemePreset(settings)
                              ? (appLang === "tr" ? "Hazır Tema" : "Preset Active")
                              : (appLang === "tr" ? "Özel Ayar" : "Custom")}
                          </span>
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
                              onClick={() => {
                                setSubCrumb("Preset Themes");
                                onUpdate(applyThemePresetToSettings(settings, preset.id));
                              }}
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
                                <strong>{appLang === "tr" ? preset.trName : preset.name}</strong>
                                <small>{appLang === "tr" ? preset.trTagline : preset.tagline}</small>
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
                        {t("studio.language.heading")}
                      </span>
                      <div className="vstudio-card-group">
                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>{t("studio.language.heading")}</strong>
                            <small>{t("studio.language.hint")}</small>
                          </div>
                          <div className="vstudio-inline-ctrls">
                            {LANGUAGE_OPTIONS.map((opt) => {
                              const selected =
                                normalizeLanguage(appLang) === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  className={`vstudio-choice-pill ${
                                    selected ? "is-selected" : ""
                                  }`}
                                  onClick={() => updateField("language", opt.id)}
                                >
                                  {opt.code} · {opt.nativeName}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>

                    <AppearanceElementEditor
                      settings={settings}
                      t={t}
                      onUpdate={onUpdate}
                    />

                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        Dock Architecture
                      </span>
                      <div className="vstudio-card-grid-4">
                        {ARCHITECTURE_CARDS.map((card) => {
                          const selected = settings.theme === card.id;
                          return (
                            <button
                              key={card.id}
                              type="button"
                              className={`vstudio-visual-card ${
                                selected ? "is-selected" : ""
                              }`}
                              onClick={() => {
                                setSubCrumb("Architecture");
                                updateField("theme", card.id);
                              }}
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

                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        Edge Position & Bar Style
                      </span>
                      <div className="vstudio-split-geo">
                        <div className="vstudio-card-grid-4 is-compact">
                          {(
                            [
                              { id: "bottom", label: "Bottom" },
                              { id: "top", label: "Top" },
                              { id: "left", label: "Left" },
                              { id: "right", label: "Right" },
                            ] as const
                          ).map((pos) => {
                            const selected = settings.position === pos.id;
                            return (
                              <button
                                key={pos.id}
                                type="button"
                                className={`vstudio-visual-card is-mini ${
                                  selected ? "is-selected" : ""
                                }`}
                                onClick={() =>
                                  updateField("position", pos.id as DockPosition)
                                }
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
                                label: "Floating Pill",
                                sub: "Centered adaptive dock",
                              },
                              {
                                id: "full-width",
                                label: "Full Width",
                                sub: "Edge-to-edge desktop strip",
                              },
                            ] as const
                          ).map((st) => {
                            const selected = settings.layoutStyle === st.id;
                            return (
                              <button
                                key={st.id}
                                type="button"
                                className={`vstudio-visual-card is-mini ${
                                  selected ? "is-selected" : ""
                                }`}
                                onClick={() =>
                                  updateField(
                                    "layoutStyle",
                                    st.id as DockLayoutStyle
                                  )
                                }
                              >
                                {renderBarStyleSvg(st.id, selected)}
                                <strong>{st.label}</strong>
                                <small>{st.sub}</small>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <div className="vstudio-section">
                      <div className="vstudio-slider-card">
                        <div className="vstudio-slider-copy">
                          <strong>Icon Size</strong>
                          <small>Base app & launcher icon dimension</small>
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
                          <strong>Edge Margin</strong>
                          <small>Clearance offset from monitor border</small>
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
                          <span className="vstudio-readout">
                            {marginDraft}px
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="vstudio-accordion">
                      <button
                        type="button"
                        className="vstudio-accordion-head"
                        onClick={() => {
                          const next = !classicOpen;
                          setClassicOpen(next);
                          if (next) setSubCrumb("Classic Material Presets");
                          else if (subCrumb === "Classic Material Presets")
                            setSubCrumb(null);
                        }}
                      >
                        <div className="vstudio-acc-copy">
                          <strong>
                            Classic Material Presets
                            {isClassicActive && (
                              <span className="vstudio-pill-badge">Active</span>
                            )}
                          </strong>
                          <small>
                            Frosted surface materials & translucent composition
                          </small>
                        </div>
                        <ChevronDown
                          size={15}
                          className={`vstudio-chevron ${
                            classicOpen ? "is-open" : ""
                          }`}
                        />
                      </button>

                      {classicOpen && (
                        <div className="vstudio-accordion-body">
                          <div className="vstudio-swatch-grid">
                            {CLASSIC_PRESETS.map((preset) => {
                              const selected = settings.theme === preset.id;
                              return (
                                <button
                                  key={preset.id}
                                  type="button"
                                  className={`vstudio-swatch-card ${
                                    selected ? "is-selected" : ""
                                  }`}
                                  onClick={() =>
                                    updateField("theme", preset.id)
                                  }
                                >
                                  <span
                                    className="vstudio-swatch-sample"
                                    style={{
                                      background: preset.bg,
                                      borderColor: preset.border,
                                    }}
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
                                Translucent Glass
                                {!compositionEnabled &&
                                  settings.transparentMode && (
                                    <span className="vstudio-warn-badge">
                                      Fallback Active
                                    </span>
                                  )}
                              </strong>
                              <small>
                                Hardware compositor acrylic translucency behind dock chrome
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

                    <div className="vstudio-accordion">
                      <button
                        type="button"
                        className="vstudio-accordion-head"
                        onClick={() => {
                          const next = !moreGeoOpen;
                          setMoreGeoOpen(next);
                          if (next) setSubCrumb("More display & geometry options");
                          else if (subCrumb === "More display & geometry options")
                            setSubCrumb(null);
                        }}
                      >
                        <div className="vstudio-acc-copy">
                          <strong>More display & geometry options</strong>
                          <small>
                            Width limit, target monitor, multi-monitor span & Start launcher
                          </small>
                        </div>
                        <ChevronDown
                          size={15}
                          className={`vstudio-chevron ${
                            moreGeoOpen ? "is-open" : ""
                          }`}
                        />
                      </button>

                      {moreGeoOpen && (
                        <div className="vstudio-accordion-body">
                          <div className="vstudio-slider-card is-flat">
                            <div className="vstudio-slider-copy">
                              <strong>Maximum Dock Width</strong>
                              <small>Horizontal span cap for centered pill mode</small>
                            </div>
                            <div className="vstudio-slider-ctrl">
                              <input
                                type="range"
                                min={480}
                                max={1800}
                                step={10}
                                value={maxWidthDraft}
                                style={
                                  { "--pct": maxWidthPct } as React.CSSProperties
                                }
                                onChange={(e) => {
                                  const v = Number(e.target.value);
                                  setMaxWidthDraft(v);
                                  scheduleSliderUpdate({ maxWidth: v });
                                }}
                              />
                              <span className="vstudio-readout">
                                {maxWidthDraft}px
                              </span>
                            </div>
                          </div>

                          <div className="vstudio-monitor-box">
                            <div className="vstudio-row-copy">
                              <strong>
                                Display Monitor
                                {settings.showOnAllMonitors &&
                                  monitors.length > 1 && (
                                    <span className="vstudio-muted-tag">
                                      All displays active
                                    </span>
                                  )}
                              </strong>
                              <small>
                                Target screen when Multi-Monitor Mirroring is off
                              </small>
                            </div>
                            <div className="vstudio-monitor-pills">
                              {monitors.map((m) => {
                                const selected = settings.monitorIndex === m.index;
                                const disabled =
                                  settings.showOnAllMonitors &&
                                  monitors.length > 1;
                                return (
                                  <button
                                    key={m.index}
                                    type="button"
                                    disabled={disabled}
                                    className={`vstudio-choice-pill ${
                                      selected ? "is-selected" : ""
                                    }`}
                                    onClick={() =>
                                      updateField("monitorIndex", m.index)
                                    }
                                  >
                                    <Monitor size={12} />
                                    <span>
                                      {m.isPrimary
                                        ? "Primary"
                                        : `Display ${m.index + 1}`}{" "}
                                      ({m.width}×{m.height} ·{" "}
                                      {Math.round(m.scaleFactor * 100)}%)
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="vstudio-row-item is-inset">
                            <div className="vstudio-row-copy">
                              <strong>Show on All Monitors</strong>
                              <small>
                                Mirror interactive dock bars across every connected display
                              </small>
                            </div>
                            <ToggleSwitch
                              checked={settings.showOnAllMonitors}
                              onChange={(v) =>
                                updateField("showOnAllMonitors", v)
                              }
                              ariaLabel="Show on All Monitors"
                            />
                          </div>

                          <div className="vstudio-row-item is-inset">
                            <div className="vstudio-row-copy">
                              <strong>Show Start Button</strong>
                              <small>
                                Display quick Start Launcher tile on the leading edge
                              </small>
                            </div>
                            <ToggleSwitch
                              checked={settings.showStartButton}
                              onChange={(v) =>
                                updateField("showStartButton", v)
                              }
                              ariaLabel="Show Start Button"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}

                {category === "behavior" && (
                  <>
                    <div className="vstudio-section">
                      <span className="vstudio-group-label">Dock Mode</span>
                      <div className="vstudio-card-grid-2">
                        {(
                          [
                            {
                              id: "standard",
                              title: "Standard Mode",
                              sub: "Floating AI dock alongside the native Windows Taskbar",
                            },
                            {
                              id: "replacement",
                              title: "Taskbar Replacement",
                              sub: "Primary desktop dock with AppBar workspace reservation",
                            },
                          ] as const
                        ).map((item) => {
                          const selected = settings.mode === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              className={`vstudio-visual-card ${
                                selected ? "is-selected" : ""
                              }`}
                              onClick={() =>
                                updateField("mode", item.id as DockMode)
                              }
                            >
                              {renderModeSvg(item.id, selected)}
                              <strong>{item.title}</strong>
                              <small>{item.sub}</small>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {settings.mode === "replacement" && (
                      <div className="vstudio-section">
                        <div className="vstudio-card-group">
                          <div className="vstudio-row-item">
                            <div className="vstudio-row-copy">
                              <strong>
                                Windows Taskbar State:{" "}
                                {taskbarState.windowsTaskbarAutoHide
                                  ? "Auto-Hidden"
                                  : "Visible"}
                              </strong>
                              <small>
                                {taskbarState.windowsTaskbarAutoHide
                                  ? "Windows Taskbar is cleanly tucked away."
                                  : "Auto-hide the native Windows taskbar so veliq. owns the edge cleanly."}
                              </small>
                            </div>
                            {taskbarState.windowsTaskbarAutoHide ? (
                              <span className="vstudio-ok-chip">
                                <CheckCircle2 size={13} /> Ready
                              </span>
                            ) : (
                              <button
                                type="button"
                                className="vstudio-action-btn"
                                onClick={onOpenTaskbarSettings}
                              >
                                <ExternalLink size={12} />
                                <span>Open Taskbar Settings</span>
                              </button>
                            )}
                          </div>

                          <div className="vstudio-row-item">
                            <div className="vstudio-row-copy">
                              <strong>Reserve Workspace (AppBar)</strong>
                              <small>
                                Prevent maximized windows from overlapping the dock strip
                              </small>
                            </div>
                            <ToggleSwitch
                              checked={settings.reserveWorkspace}
                              onChange={(v) =>
                                updateField("reserveWorkspace", v)
                              }
                              ariaLabel="Reserve Workspace"
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        Visibility & Startup
                      </span>
                      <div className="vstudio-card-group">
                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>Smart Auto-Hide</strong>
                            <small>
                              Collapse off-screen until pointer touches the active edge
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
                            <strong>Hide on Fullscreen Apps</strong>
                            <small>
                              Automatically yield during games, videos & fullscreen IDEs
                            </small>
                          </div>
                          <ToggleSwitch
                            checked={settings.hideOnFullscreen}
                            onChange={(v) =>
                              updateField("hideOnFullscreen", v)
                            }
                            ariaLabel="Hide on Fullscreen Apps"
                          />
                        </div>

                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>Start with Windows</strong>
                            <small>
                              Launch veliq. automatically on Windows user sign-in
                            </small>
                          </div>
                          <ToggleSwitch
                            checked={settings.startWithWindows}
                            onChange={(v) =>
                              updateField("startWithWindows", v)
                            }
                            ariaLabel="Start with Windows"
                          />
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {category === "edit" && (
                  <DockEditorTab
                    settings={settings}
                    apps={apps}
                    t={t}
                    onUpdate={onUpdate}
                    onTogglePin={onTogglePin}
                  />
                )}

                {category === "local_ai" && <LocalAiSettingsTab />}

                {category === "pins" && (
                  <>
                    <div className="vstudio-section">
                      <div className="vstudio-section-head">
                        <span className="vstudio-group-label">
                          Pinned Dock Items ({settings.pinnedApps.length})
                        </span>
                        <button
                          type="button"
                          className="vstudio-action-btn"
                          onClick={() => {
                            dockBridge.toggleLayoutOrbit().catch(() => {});
                          }}
                        >
                          <ExternalLink size={12} />
                          <span>Open Work Layouts Studio</span>
                        </button>
                      </div>

                      <div className="vstudio-card-group">
                        {settings.pinnedApps.length === 0 ? (
                          <div className="vstudio-empty">
                            No pinned apps yet. Pin any running window below or right-click a Dock icon.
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

                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        App Folders ({settings.appFolders?.length ?? 0})
                      </span>
                      <div className="vstudio-chip-row">
                        {(settings.appFolders ?? []).length === 0 ? (
                          <span className="vstudio-muted-note">
                            Drag one Dock icon onto another to create an app folder.
                          </span>
                        ) : (
                          (settings.appFolders ?? []).map((f) => (
                            <span key={f.id} className="vstudio-folder-chip">
                              <FolderOpen size={12} />
                              <strong>{f.name}</strong>
                              <small>{f.appKeys.length} apps</small>
                            </span>
                          ))
                        )}
                      </div>
                    </div>

                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        Running Desktop Apps ({unpinnedRunningApps.length})
                      </span>
                      <div className="vstudio-card-group">
                        {unpinnedRunningApps.length === 0 ? (
                          <div className="vstudio-empty">
                            All currently open apps are already pinned.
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
                                  <span>Pin</span>
                                </button>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </>
                )}

                {category === "widgets" && (
                  <>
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
                        AI & Developer Modules
                      </span>
                      <div className="vstudio-widget-grid">
                        {devWidgets.map((w) => {
                          const enabled = settings.enabledWidgets.includes(w.id);
                          const allowed = isWidgetAllowedInKit(w.id, settings.activeKit);
                          return (
                            <div
                              key={w.id}
                              className={`vstudio-widget-card ${
                                enabled ? "is-selected" : ""
                              } ${!allowed ? "is-kit-dim" : ""}`}
                            >
                              <div className="vstudio-row-copy">
                                <strong>{w.label}</strong>
                                <small>{w.description}</small>
                                {!allowed && (
                                  <span className="vstudio-kit-filtered-note">
                                    Hidden in {getWorkspaceKitMeta(settings.activeKit).label} kit (switch to Builder or Hybrid)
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
                        Industrial & Gaming Kit Modules
                      </span>
                      <div className="vstudio-widget-grid">
                        {kitWidgets.map((w) => {
                          const enabled = settings.enabledWidgets.includes(w.id);
                          const allowed = isWidgetAllowedInKit(w.id, settings.activeKit);
                          return (
                            <div
                              key={w.id}
                              className={`vstudio-widget-card ${
                                enabled ? "is-selected" : ""
                              } ${!allowed ? "is-kit-dim" : ""}`}
                            >
                              <div className="vstudio-row-copy">
                                <strong>{w.label}</strong>
                                <small>{w.description}</small>
                                {!allowed && (
                                  <span className="vstudio-kit-filtered-note">
                                    Hidden in {getWorkspaceKitMeta(settings.activeKit).label} kit (switch kit or use Hybrid)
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
                        System & Productivity
                      </span>
                      <div className="vstudio-widget-grid">
                        {sysWidgets.map((w) => {
                          const enabled = settings.enabledWidgets.includes(w.id);
                          const allowed = isWidgetAllowedInKit(w.id, settings.activeKit);
                          return (
                            <div
                              key={w.id}
                              className={`vstudio-widget-card ${
                                enabled ? "is-selected" : ""
                              } ${!allowed ? "is-kit-dim" : ""}`}
                            >
                              <div className="vstudio-row-copy">
                                <strong>{w.label}</strong>
                                <small>{w.description}</small>
                                {!allowed && (
                                  <span className="vstudio-kit-filtered-note">
                                    Hidden in {getWorkspaceKitMeta(settings.activeKit).label} kit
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

                    <DockPluginsManager isTurkish={appLang === "tr"} />

                    <div className="vstudio-accordion">
                      <button
                        type="button"
                        className="vstudio-accordion-head"
                        onClick={() => setFeedsOpen((v) => !v)}
                      >
                        <div className="vstudio-acc-copy">
                          <strong>Widget Feeds & Locations</strong>
                          <small>
                            Weather city & GitHub account handle for feed widgets
                          </small>
                        </div>
                        <ChevronDown
                          size={15}
                          className={`vstudio-chevron ${
                            feedsOpen ? "is-open" : ""
                          }`}
                        />
                      </button>

                      {feedsOpen && (
                        <div className="vstudio-accordion-body">
                          <div className="vstudio-path-row">
                            <div className="vstudio-row-copy">
                              <strong>Weather City</strong>
                              <small>Location used by Open-Meteo telemetry</small>
                            </div>
                            <div className="vstudio-path-ctrls">
                              <input
                                type="text"
                                className="vstudio-input"
                                value={cityDraft}
                                placeholder="Istanbul"
                                onChange={(e) => setCityDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter")
                                    updateField("weatherCity", cityDraft);
                                }}
                              />
                              <button
                                type="button"
                                className="vstudio-action-btn"
                                onClick={() =>
                                  updateField("weatherCity", cityDraft)
                                }
                              >
                                <Check size={12} /> Save
                              </button>
                            </div>
                          </div>

                          <div className="vstudio-path-row">
                            <div className="vstudio-row-copy">
                              <strong>GitHub Username</strong>
                              <small>Account handle polled by GitHub Activity</small>
                            </div>
                            <div className="vstudio-path-ctrls">
                              <input
                                type="text"
                                className="vstudio-input"
                                value={githubDraft}
                                placeholder="octocat"
                                onChange={(e) => setGithubDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter")
                                    updateField("githubUsername", githubDraft);
                                }}
                              />
                              <button
                                type="button"
                                className="vstudio-action-btn"
                                onClick={() =>
                                  updateField("githubUsername", githubDraft)
                                }
                              >
                                <Check size={12} /> Save
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}

                {category === "dev" && (
                  <>
                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        Agent Center Edge Panel
                      </span>
                      <div className="vstudio-card-grid-2">
                        {(
                          [
                            {
                              id: "left",
                              title: "Left Screen Edge",
                              sub: "Slide Agent Center from the left border",
                            },
                            {
                              id: "right",
                              title: "Right Screen Edge",
                              sub: "Slide Agent Center from the right border",
                            },
                          ] as const
                        ).map((side) => {
                          const selected = settings.edgePanelSide === side.id;
                          return (
                            <button
                              key={side.id}
                              type="button"
                              className={`vstudio-visual-card ${
                                selected ? "is-selected" : ""
                              }`}
                              onClick={() =>
                                updateField("edgePanelSide", side.id)
                              }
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
                          <strong>Keep Edge Panel Always on Top</strong>
                          <small>
                            Pin Agent Center above IDE and terminal windows while monitoring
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
                        Deep Vibe Flow Defaults
                      </span>
                      <div className="vstudio-card-group">
                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>Focus Session Duration</strong>
                            <small>
                              Default sprint timer preset when Deep Vibe starts
                            </small>
                          </div>
                          <div className="vstudio-inline-ctrls">
                            {([25, 50, 90] as const).map((mins) => (
                              <button
                                key={mins}
                                type="button"
                                className={`vstudio-choice-pill ${
                                  settings.vibePresetMinutes === mins
                                    ? "is-selected"
                                    : ""
                                }`}
                                onClick={() =>
                                  updateField("vibePresetMinutes", mins)
                                }
                              >
                                {mins}m
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>Minimize Distractions on Start</strong>
                            <small>
                              Hide unrelated chat/browser windows automatically on Vibe entry
                            </small>
                          </div>
                          <ToggleSwitch
                            checked={settings.vibeMinimizeDistractions}
                            onChange={(v) =>
                              updateField("vibeMinimizeDistractions", v)
                            }
                            ariaLabel="Minimize Distractions on Start"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        Tracked Workspace Paths
                      </span>
                      <div className="vstudio-card-group">
                        <div className="vstudio-path-row is-in-group">
                          <div className="vstudio-row-copy">
                            <strong>Tracked Git Workspace</strong>
                            <small>Auto-detected from active agents when empty</small>
                          </div>
                          <div className="vstudio-path-ctrls">
                            <input
                              type="text"
                              className="vstudio-input"
                              placeholder="Auto (latest agent project)"
                              value={gitRepoDraft}
                              onChange={(e) => setGitRepoDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter")
                                  updateField("trackedGitRepo", gitRepoDraft);
                              }}
                            />
                            <button
                              type="button"
                              className="vstudio-mini-btn"
                              onClick={() => void handleBrowsePath("folder")}
                            >
                              <FolderOpen size={12} /> Browse
                            </button>
                            <button
                              type="button"
                              className="vstudio-action-btn"
                              onClick={() =>
                                updateField("trackedGitRepo", gitRepoDraft)
                              }
                            >
                              <Check size={12} /> Save
                            </button>
                          </div>
                        </div>

                        <div className="vstudio-path-row is-in-group">
                          <div className="vstudio-row-copy">
                            <strong>Tracked Log File</strong>
                            <small>Live tailer target (defaults to veliq dock.log)</small>
                          </div>
                          <div className="vstudio-path-ctrls">
                            <input
                              type="text"
                              className="vstudio-input"
                              placeholder="Auto (veliq dock.log)"
                              value={logFileDraft}
                              onChange={(e) => setLogFileDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter")
                                  updateField("trackedLogFile", logFileDraft);
                              }}
                            />
                            <button
                              type="button"
                              className="vstudio-mini-btn"
                              onClick={() => void handleBrowsePath("file")}
                            >
                              <FileCode2 size={12} /> Browse
                            </button>
                            <button
                              type="button"
                              className="vstudio-action-btn"
                              onClick={() =>
                                updateField("trackedLogFile", logFileDraft)
                              }
                            >
                              <Check size={12} /> Save
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {category === "companion" && (
                  <>
                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        Mobile & Tablet Companion Host
                      </span>
                      <div className="vstudio-card-group">
                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>Enable HTTPS/WSS Companion Host</strong>
                            <small>
                              Run embedded TLS companion server for phone & tablet pairing
                            </small>
                          </div>
                          <ToggleSwitch
                            checked={settings.companionEnabled}
                            onChange={(v) => updateField("companionEnabled", v)}
                            ariaLabel="Enable HTTPS/WSS Companion Host"
                          />
                        </div>

                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>Allow Local Wi-Fi / LAN Connections</strong>
                            <small>
                              Bind local network interface so nearby devices can connect
                            </small>
                          </div>
                          <ToggleSwitch
                            checked={settings.companionLanAccess}
                            onChange={(v) =>
                              updateField("companionLanAccess", v)
                            }
                            ariaLabel="Allow Local Wi-Fi / LAN Connections"
                          />
                        </div>

                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>Advertise mDNS (_veliq._tcp.local)</strong>
                            <small>
                              Enable zero-config discovery on your local wireless network
                            </small>
                          </div>
                          <ToggleSwitch
                            checked={settings.companionMdnsEnabled}
                            onChange={(v) =>
                              updateField("companionMdnsEnabled", v)
                            }
                            ariaLabel="Advertise mDNS"
                          />
                        </div>

                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>Allow Remote Agent Approvals</strong>
                            <small>
                              Approve or reject CLI agent tool confirmations from Companion
                            </small>
                          </div>
                          <ToggleSwitch
                            checked={settings.companionAllowRemoteApprovals}
                            onChange={(v) =>
                              updateField("companionAllowRemoteApprovals", v)
                            }
                            ariaLabel="Allow Remote Agent Approvals"
                          />
                        </div>

                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>Offload Dock Widgets when Online</strong>
                            <small>
                              Hand desktop widgets off to a paired Companion screen for an ultra-clean dock
                            </small>
                          </div>
                          <ToggleSwitch
                            checked={Boolean(settings.companionOffload)}
                            onChange={(v) => updateField("companionOffload", v)}
                            ariaLabel="Offload Dock Widgets when Online"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="vstudio-section">
                      <span className="vstudio-group-label">Network Port</span>
                      <div className="vstudio-row-item is-standalone">
                        <div className="vstudio-row-copy">
                          <strong>Companion Server Port</strong>
                          <small>Valid range: 1024 – 65535 (default 47221)</small>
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
                            <Check size={12} /> Apply
                          </button>
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {category === "backup" && (
                  <>
                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        Export Configuration
                      </span>
                      <div className="vstudio-card-group">
                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>Backup All Dock Preferences</strong>
                            <small>
                              Save theme, widgets, monitor layout, Dev & Companion flags to portable JSON
                            </small>
                          </div>
                          <div className="vstudio-inline-ctrls">
                            <button
                              type="button"
                              className="vstudio-action-btn"
                              onClick={handleExportDownload}
                            >
                              <Download size={12} />
                              <span>Download JSON</span>
                            </button>
                            <button
                              type="button"
                              className="vstudio-mini-btn"
                              onClick={() => void handleCopyJson()}
                            >
                              <ClipboardCopy size={12} />
                              <span>Copy JSON</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        Restore & Import
                      </span>
                      <div className="vstudio-card-group">
                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>Import Configuration JSON</strong>
                            <small>
                              Applies saved appearance & module settings while keeping verified pinned apps safe
                            </small>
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
                              <span>Upload .json</span>
                            </button>
                            <button
                              type="button"
                              className="vstudio-mini-btn"
                              onClick={() => setPasteOpen((v) => !v)}
                            >
                              {pasteOpen ? "Hide Editor" : "Paste JSON"}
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
                              onChange={(e) =>
                                setImportJsonText(e.target.value)
                              }
                            />
                            <div className="vstudio-import-actions">
                              <button
                                type="button"
                                className="vstudio-action-btn"
                                disabled={!importJsonText.trim()}
                                onClick={() =>
                                  applyImportedJson(importJsonText)
                                }
                              >
                                <Check size={12} /> Apply Imported Settings
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        Reset to Defaults
                      </span>
                      <div className="vstudio-card-group">
                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>Preserve Pinned Apps & Folders</strong>
                            <small>
                              Keep your Dock app pins when restoring visual defaults
                            </small>
                          </div>
                          <ToggleSwitch
                            checked={keepPinsOnReset}
                            onChange={setKeepPinsOnReset}
                            ariaLabel="Preserve Pinned Apps & Folders"
                          />
                        </div>

                        <div className="vstudio-row-item">
                          <div className="vstudio-row-copy">
                            <strong>Restore Factory Defaults</strong>
                            <small>
                              Reset Split Islands architecture, sizing, widgets & companion toggles
                            </small>
                          </div>
                          {!confirmReset ? (
                            <button
                              type="button"
                              className="vstudio-mini-btn is-danger"
                              onClick={() => setConfirmReset(true)}
                            >
                              <RotateCcw size={12} />
                              <span>Reset Settings</span>
                            </button>
                          ) : (
                            <div className="vstudio-inline-ctrls">
                              <button
                                type="button"
                                className="vstudio-mini-btn is-danger"
                                onClick={handleResetDefaults}
                              >
                                Confirm Reset
                              </button>
                              <button
                                type="button"
                                className="vstudio-mini-btn"
                                onClick={() => setConfirmReset(false)}
                              >
                                Cancel
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {backupNotice && (
                      <div
                        className={`vstudio-notice ${
                          backupNotice.kind === "err" ? "is-err" : "is-ok"
                        }`}
                      >
                        {backupNotice.text}
                      </div>
                    )}
                  </>
                )}

                {category === "about" && (
                  <>
                    <div className="vstudio-section">
                      <div className="vstudio-brand-card">
                        <div className="vstudio-brand-copy">
                          <strong>veliq v0.2.0</strong>
                          <small>Windows Dock &amp; Workspace Host</small>
                        </div>
                        <div className="vstudio-inline-ctrls">
                          <span
                            className={`vstudio-status-chip ${
                              compositionEnabled ? "" : "is-warn"
                            }`}
                          >
                            {compositionEnabled
                              ? "DWM Acrylic Ready"
                              : "Composition Fallback"}
                          </span>
                          <button
                            type="button"
                            className="vstudio-action-btn"
                            onClick={onRefresh}
                          >
                            <RefreshCw size={12} />
                            <span>Refresh State</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="vstudio-section">
                      <span className="vstudio-group-label">App Updates</span>
                      <div className="vstudio-row-item is-tile">
                        <div className="vstudio-row-copy">
                          <strong>
                            {updateState.status === "available"
                              ? `Update Ready: v${updateState.version}`
                              : updateState.status === "downloading"
                              ? `Downloading update${
                                  typeof updateState.progress === "number"
                                    ? ` (${updateState.progress}%)`
                                    : "..."
                                }`
                              : updateState.status === "latest"
                              ? "Up to date (v0.2.0)"
                              : updateState.status === "error"
                              ? "Update check failed"
                              : "Signed Auto-Updates (veliq-releases)"}
                          </strong>
                          <small>
                            {updateState.status === "available"
                              ? updateState.notes || "Click Download & Restart to install."
                              : updateState.message ||
                                "Verify and install signed updates directly from GitHub Releases."}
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
                              <span>Download &amp; Restart</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="vstudio-action-btn"
                              disabled={
                                updateState.status === "checking" ||
                                updateState.status === "downloading"
                              }
                              onClick={() => void handleCheckUpdates()}
                            >
                              <RefreshCw size={12} />
                              <span>
                                {updateState.status === "checking"
                                  ? "Checking..."
                                  : "Check for Updates"}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        Detected Displays ({monitors.length})
                      </span>
                      <div className="vstudio-widget-grid">
                        {monitors.map((m) => (
                          <div key={m.index} className="vstudio-row-item is-tile">
                            <div className="vstudio-row-copy">
                              <strong>
                                {m.isPrimary
                                  ? "Primary Display"
                                  : `Display ${m.index + 1}`}
                              </strong>
                              <small>
                                {m.width}×{m.height} · Scale{" "}
                                {Math.round(m.scaleFactor * 100)}% ({m.dpi} DPI)
                              </small>
                            </div>
                            <Monitor size={15} className="vstudio-dim-icon" />
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="vstudio-section">
                      <span className="vstudio-group-label">
                        <Keyboard size={12} /> {t("studio.about.shortcuts")}
                      </span>
                      <div className="vstudio-card-group">
                        <div className="vstudio-row-item">
                          <span className="vstudio-shortcut-desc">
                            Open Omni Command Palette (Themes, Flows, AI)
                          </span>
                          <kbd className="vstudio-kbd">Ctrl + Alt + Space</kbd>
                        </div>
                        <div className="vstudio-row-item">
                          <span className="vstudio-shortcut-desc">
                            Show Master Hotkey Cheat Sheet
                          </span>
                          <kbd className="vstudio-kbd">Ctrl + Alt + K</kbd>
                        </div>
                        <div className="vstudio-row-item">
                          <span className="vstudio-shortcut-desc">
                            Toggle AI Agent Center Edge Panel
                          </span>
                          <kbd className="vstudio-kbd">Ctrl + Alt + A</kbd>
                        </div>
                        <div className="vstudio-row-item">
                          <span className="vstudio-shortcut-desc">
                            Toggle Deep Vibe Flow Mode
                          </span>
                          <kbd className="vstudio-kbd">Ctrl + Alt + V</kbd>
                        </div>
                        <div className="vstudio-row-item">
                          <span className="vstudio-shortcut-desc">
                            Open Spatial Work Layouts Studio
                          </span>
                          <kbd className="vstudio-kbd">Ctrl + Alt + L</kbd>
                        </div>
                        <div className="vstudio-row-item">
                          <span className="vstudio-shortcut-desc">
                            Close Management Studio or Active Popover
                          </span>
                          <kbd className="vstudio-kbd">Esc</kbd>
                        </div>
                      </div>
                    </div>

                    <div className="vstudio-section">
                      <div className="vstudio-danger-row">
                        <div className="vstudio-row-copy">
                          <strong>Exit veliq.</strong>
                          <small>
                            Unregisters AppBar workspace cleanly and stops all background watchers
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
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  );
};
