import type {
  DockSettings,
  DockTheme,
  ElementAppearanceConfig,
  StudioSurface,
} from "../types/dock";

export type ThemePresetId =
  | "quarz-obsidian"
  | "dot-matrix"
  | "pixel-arcade"
  | "nixie-tube"
  | "liquid-prism"
  | "mecha-hud";

export interface ThemePreset {
  id: ThemePresetId;
  name: string;
  trName: string;
  badge: string;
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
    id: "quarz-obsidian",
    name: "Quarz Obsidian",
    trName: "Quarz Obsidyen",
    badge: "DEFAULT",
    tagline: "Smoked matte obsidian · crisp white pill",
    trTagline: "Sakin füme obsidyen · sade beyaz vurgu",
    studioSurface: "nocturne",
    theme: "dark-glass",
    accentColor: "#E4E7EE",
    swatches: ["#111216", "#F4F5F7", "#6B7280"],
    elementAppearance: {
      bar: { radius: 18, opacity: 96, shadow: 60 },
      menus: { radius: 14, opacity: 97, shadow: 64 },
      widgets: { radius: 10, opacity: 92, shadow: 40 },
    },
  },
  {
    id: "dot-matrix",
    name: "Nothing Matrix",
    trName: "Nothing Matrix",
    badge: "MATRIX",
    tagline: "Micro dot-grid carbon · single signal-red LED",
    trTagline: "Mikro nokta ızgaralı karbon · tek kırmızı LED",
    studioSurface: "nocturne",
    theme: "dot-matrix",
    accentColor: "#E11D24",
    swatches: ["#0A0B0D", "#E11D24", "#D4D7DE"],
    elementAppearance: {
      bar: { radius: 18, opacity: 98, shadow: 58 },
      menus: { radius: 14, opacity: 98, shadow: 62 },
      widgets: { radius: 10, opacity: 95, shadow: 36 },
    },
  },
  {
    id: "pixel-arcade",
    name: "Analogue 8-Bit",
    trName: "Analogue 8-Bit",
    badge: "8-BIT",
    tagline: "Matte hardware bezel · muted LCD digits & stepped hop",
    trTagline: "Mat piksel şasi · sakin LCD rakamlar ve 8-bit zıplama",
    studioSurface: "nocturne",
    theme: "pixel-arcade",
    accentColor: "#9AE6B4",
    swatches: ["#111318", "#9AE6B4", "#F3C97B"],
    elementAppearance: {
      bar: { radius: 0, opacity: 99, shadow: 55 },
      menus: { radius: 0, opacity: 99, shadow: 60 },
      widgets: { radius: 0, opacity: 97, shadow: 38 },
    },
  },
  {
    id: "nixie-tube",
    name: "Amber Nixie",
    trName: "Amber Nixie",
    badge: "NIXIE",
    tagline: "Dark charcoal bronze · warm tungsten digital clock",
    trTagline: "Koyu bronz-füme cam · sıcak tungsten dijital saat",
    studioSurface: "nocturne",
    theme: "nixie-tube",
    accentColor: "#F0A452",
    swatches: ["#110E0C", "#F0A452", "#B88454"],
    elementAppearance: {
      bar: { radius: 12, opacity: 98, shadow: 62 },
      menus: { radius: 12, opacity: 98, shadow: 66 },
      widgets: { radius: 8, opacity: 95, shadow: 42 },
    },
  },
  {
    id: "liquid-prism",
    name: "Moonlight Silk",
    trName: "Ay Işığı İpek",
    badge: "SILK",
    tagline: "Deep midnight slate · slow pearlescent edge sheen",
    trTagline: "Derin gece arduvazı · kenar boyunca yavaş sedef ışıltı",
    studioSurface: "nocturne",
    theme: "liquid-prism",
    accentColor: "#C4B5FD",
    swatches: ["#0D0F18", "#C4B5FD", "#93C5FD"],
    elementAppearance: {
      bar: { radius: 20, opacity: 96, shadow: 66 },
      menus: { radius: 16, opacity: 97, shadow: 68 },
      widgets: { radius: 12, opacity: 94, shadow: 46 },
    },
  },
  {
    id: "mecha-hud",
    name: "Stealth Graphite",
    trName: "Stealth Grafit",
    badge: "CHRONO",
    tagline: "Architectural 6px chassis · steel corner ticks & mono",
    trTagline: "Keskin 6px mimari şasi · çelik köşe çizgileri ve mono",
    studioSurface: "nocturne",
    theme: "mecha-hud",
    accentColor: "#94A3B8",
    swatches: ["#0C0F13", "#E2E8F0", "#64748B"],
    elementAppearance: {
      bar: { radius: 6, opacity: 98, shadow: 64 },
      menus: { radius: 6, opacity: 98, shadow: 66 },
      widgets: { radius: 5, opacity: 95, shadow: 44 },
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
    studioSurface: "nocturne",
    theme: preset.theme,
    accentColor: preset.accentColor,
    activeCommunityTheme: null,
    matchWallpaperAccent: false,
    elementAppearance: {
      bar: { ...preset.elementAppearance.bar },
      menus: { ...preset.elementAppearance.menus },
      widgets: { ...preset.elementAppearance.widgets },
    },
  };
}

export function detectActiveThemePreset(
  settings: Pick<
    DockSettings,
    "studioSurface" | "theme" | "accentColor" | "activeCommunityTheme"
  >
): ThemePresetId | null {
  if (settings.activeCommunityTheme) return null;
  const matchByTheme = THEME_PRESETS.find((p) => p.theme === settings.theme);
  return matchByTheme ? matchByTheme.id : null;
}

export function getNextThemePresetId(current: ThemePresetId | null): ThemePresetId {
  if (!current) return THEME_PRESETS[0].id;
  const idx = THEME_PRESETS.findIndex((p) => p.id === current);
  if (idx < 0) return THEME_PRESETS[0].id;
  return THEME_PRESETS[(idx + 1) % THEME_PRESETS.length].id;
}
