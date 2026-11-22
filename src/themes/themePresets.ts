import type {
  DockSettings,
  DockTheme,
  ElementAppearanceConfig,
  StudioSurface,
} from "../types/dock";

export type ThemePresetId =
  | "aurora-nebula"
  | "nocturne-islands"
  | "monolith-forge"
  | "kinetic-studio"
  | "atelier-daylight"
  | "emerald-carbon";

export interface ThemePreset {
  id: ThemePresetId;
  name: string;
  trName: string;
  tagline: string;
  trTagline: string;
  studioSurface: StudioSurface;
  theme: DockTheme;
  accentColor: string;
  swatches: [string, string, string];
  elementAppearance: ElementAppearanceConfig;
}

export const THEME_PRESETS: ReadonlyArray<ThemePreset> = [
  {
    id: "aurora-nebula",
    name: "Aurora Nebula",
    trName: "Aurora Nebula",
    tagline: "Indigo-violet glass · iridescent rim",
    trTagline: "İndigo-mor cam · çok renkli kenar",
    studioSurface: "aurora",
    theme: "aurora-glass",
    accentColor: "#9368FF",
    swatches: ["#141738", "#9368FF", "#38BDF8"],
    elementAppearance: {
      bar: { radius: 24, opacity: 88, shadow: 75 },
      menus: { radius: 18, opacity: 94, shadow: 80 },
      widgets: { radius: 12, opacity: 86, shadow: 55 },
    },
  },
  {
    id: "nocturne-islands",
    name: "Nocturne Islands",
    trName: "Nocturne Adalar",
    tagline: "3 floating capsules · charcoal-plum",
    trTagline: "3 yüzen cam ada · mat kömür-erik",
    studioSurface: "nocturne",
    theme: "split-islands",
    accentColor: "#38BDF8",
    swatches: ["#1B1E2B", "#38BDF8", "#818CF8"],
    elementAppearance: {
      bar: { radius: 22, opacity: 88, shadow: 68 },
      menus: { radius: 16, opacity: 95, shadow: 75 },
      widgets: { radius: 11, opacity: 88, shadow: 50 },
    },
  },
  {
    id: "monolith-forge",
    name: "Monolith Forge",
    trName: "Monolith Forge",
    tagline: "Sharp machined blade · amber laser",
    trTagline: "Keskin endüstriyel şerit · amber lazer",
    studioSurface: "nocturne",
    theme: "monolith-hud",
    accentColor: "#F59E0B",
    swatches: ["#101218", "#F59E0B", "#94A3B8"],
    elementAppearance: {
      bar: { radius: 4, opacity: 96, shadow: 72 },
      menus: { radius: 8, opacity: 96, shadow: 78 },
      widgets: { radius: 4, opacity: 92, shadow: 45 },
    },
  },
  {
    id: "kinetic-studio",
    name: "Kinetic Studio",
    trName: "Kinetic Stüdyo",
    tagline: "2.5D sculpted deck · elevated cards",
    trTagline: "2.5D fiziksel raf · yükselen kartlar",
    studioSurface: "nocturne",
    theme: "kinetic-shelf",
    accentColor: "#38BDF8",
    swatches: ["#171C2A", "#38BDF8", "#A78BFA"],
    elementAppearance: {
      bar: { radius: 16, opacity: 92, shadow: 70 },
      menus: { radius: 16, opacity: 95, shadow: 75 },
      widgets: { radius: 12, opacity: 90, shadow: 55 },
    },
  },
  {
    id: "atelier-daylight",
    name: "Atelier Daylight",
    trName: "Atelier Gündüz",
    tagline: "Archival paper studio · quiet ink dock",
    trTagline: "Sıcak kâğıt stüdyo · sakin mürekkep dock",
    studioSurface: "parchment",
    theme: "editorial-mono",
    accentColor: "#6C6396",
    swatches: ["#F7F4EE", "#6C6396", "#2E2B3B"],
    elementAppearance: {
      bar: { radius: 14, opacity: 92, shadow: 55 },
      menus: { radius: 14, opacity: 96, shadow: 65 },
      widgets: { radius: 10, opacity: 88, shadow: 42 },
    },
  },
  {
    id: "emerald-carbon",
    name: "Emerald Carbon",
    trName: "Zümrüt Karbon",
    tagline: "Deep emerald glass · floating islands",
    trTagline: "Derin zümrüt cam · yüzen adalar",
    studioSurface: "aurora",
    theme: "split-islands",
    accentColor: "#34D399",
    swatches: ["#0F1E22", "#34D399", "#38BDF8"],
    elementAppearance: {
      bar: { radius: 20, opacity: 90, shadow: 68 },
      menus: { radius: 16, opacity: 95, shadow: 76 },
      widgets: { radius: 11, opacity: 88, shadow: 50 },
    },
  },
];

export function getThemePreset(id: ThemePresetId): ThemePreset {
  return THEME_PRESETS.find((p) => p.id === id) ?? THEME_PRESETS[0];
}

export function applyThemePresetToSettings(
  settings: DockSettings,
  presetId: ThemePresetId
): DockSettings {
  const preset = getThemePreset(presetId);
  return {
    ...settings,
    studioSurface: preset.studioSurface,
    theme: preset.theme,
    accentColor: preset.accentColor,
    matchWallpaperAccent: false,
    elementAppearance: {
      bar: { ...preset.elementAppearance.bar },
      menus: { ...preset.elementAppearance.menus },
      widgets: { ...preset.elementAppearance.widgets },
    },
  };
}

export function detectActiveThemePreset(
  settings: Pick<DockSettings, "studioSurface" | "theme" | "accentColor">
): ThemePresetId | null {
  const normAccent = (settings.accentColor ?? "").trim().toUpperCase();
  const match = THEME_PRESETS.find(
    (p) =>
      p.studioSurface === (settings.studioSurface ?? "parchment") &&
      p.theme === settings.theme &&
      (!normAccent || normAccent === p.accentColor.toUpperCase())
  );
  return match ? match.id : null;
}

export function getNextThemePresetId(current: ThemePresetId | null): ThemePresetId {
  if (!current) return THEME_PRESETS[0].id;
  const idx = THEME_PRESETS.findIndex((p) => p.id === current);
  if (idx < 0) return THEME_PRESETS[0].id;
  return THEME_PRESETS[(idx + 1) % THEME_PRESETS.length].id;
}
