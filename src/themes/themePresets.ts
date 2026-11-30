import type {
  DockSettings,
  DockTheme,
  ElementAppearanceConfig,
  StudioSurface,
} from "../types/dock";

export type ThemePresetId =
  | "pastel-chalk"
  | "pixel-bit"
  | "tokyo-night"
  | "osaka-jade"
  | "gruvbox-matte"
  | "aurora-nebula";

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
    id: "pastel-chalk",
    name: "Pastel Chalk",
    trName: "Pastel Boya",
    tagline: "Soft cream paper · blush, lavender & mint",
    trTagline: "Yumuşak krem kâğıt · gül, lavanta ve nane pastel",
    studioSurface: "parchment",
    theme: "pastel-chalk",
    accentColor: "#D47A92",
    swatches: ["#FBF6F0", "#D47A92", "#8FA8D6"],
    elementAppearance: {
      bar: { radius: 18, opacity: 95, shadow: 42 },
      menus: { radius: 16, opacity: 97, shadow: 48 },
      widgets: { radius: 11, opacity: 92, shadow: 28 },
    },
  },
  {
    id: "pixel-bit",
    name: "8-Bit Digital",
    trName: "8-Bit Dijital",
    tagline: "Crisp 2px pixel frame · phosphor mint & amber",
    trTagline: "Keskin piksel çerçeve · fosfor nane ve amber CRT",
    studioSurface: "nocturne",
    theme: "pixel-bit",
    accentColor: "#5AF7B0",
    swatches: ["#0B0E14", "#5AF7B0", "#F7C95A"],
    elementAppearance: {
      bar: { radius: 2, opacity: 98, shadow: 55 },
      menus: { radius: 2, opacity: 98, shadow: 60 },
      widgets: { radius: 2, opacity: 96, shadow: 35 },
    },
  },
  {
    id: "tokyo-night",
    name: "Tokyo Night",
    trName: "Tokyo Night",
    tagline: "Quiet midnight ink · pastel sky & violet",
    trTagline: "Sakin gece mürekkebi · pastel mavi ve lavanta",
    studioSurface: "nocturne",
    theme: "editorial-mono",
    accentColor: "#7AA2F7",
    swatches: ["#1A1B26", "#7AA2F7", "#BB9AF7"],
    elementAppearance: {
      bar: { radius: 12, opacity: 94, shadow: 56 },
      menus: { radius: 12, opacity: 96, shadow: 64 },
      widgets: { radius: 8, opacity: 90, shadow: 36 },
    },
  },
  {
    id: "osaka-jade",
    name: "Osaka Jade",
    trName: "Osaka Yeşimi",
    tagline: "Calm botanical capsules · sage jade & sand",
    trTagline: "Sakin botanik kapsüller · yeşim ve kum tonu",
    studioSurface: "nocturne",
    theme: "split-islands",
    accentColor: "#58C49F",
    swatches: ["#111C18", "#58C49F", "#D6C39A"],
    elementAppearance: {
      bar: { radius: 20, opacity: 91, shadow: 58 },
      menus: { radius: 14, opacity: 95, shadow: 66 },
      widgets: { radius: 10, opacity: 88, shadow: 40 },
    },
  },
  {
    id: "gruvbox-matte",
    name: "Gruvbox Matte",
    trName: "Gruvbox Mat",
    tagline: "Warm analog blade · terracotta & ochre",
    trTagline: "Sıcak analog şerit · terakota ve hardal",
    studioSurface: "nocturne",
    theme: "monolith-hud",
    accentColor: "#E78A4E",
    swatches: ["#1D2021", "#E78A4E", "#D8A657"],
    elementAppearance: {
      bar: { radius: 4, opacity: 96, shadow: 62 },
      menus: { radius: 6, opacity: 97, shadow: 68 },
      widgets: { radius: 4, opacity: 92, shadow: 42 },
    },
  },
  {
    id: "aurora-nebula",
    name: "Aurora Glass",
    trName: "Aurora Cam",
    tagline: "Indigo-violet frosted glass · iridescent rim",
    trTagline: "İndigo-mor buzlu cam · çok renkli kenar",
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
