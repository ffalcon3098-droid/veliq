import type {
  CommunityThemeManifest,
  DockSettings,
  ElementAppearanceConfig,
  StudioSurface,
} from "../types/dock";

export type ResolvedStudioSurface = "parchment" | "nocturne" | "aurora";

export const DEFAULT_ELEMENT_APPEARANCE: ElementAppearanceConfig = {
  bar: { radius: 18, opacity: 92, shadow: 65 },
  menus: { radius: 16, opacity: 96, shadow: 75 },
  widgets: { radius: 12, opacity: 88, shadow: 50 },
};

export function resolveEffectiveSurface(
  surface: StudioSurface | undefined,
  now: Date = new Date()
): ResolvedStudioSurface {
  if (surface === "aurora") return "aurora";
  if (surface === "nocturne") return "nocturne";
  if (surface === "timeline") {
    const minutes = now.getHours() * 60 + now.getMinutes();
    // Daylight Atelier Parchment between 06:30 and 18:59; Nocturne overnight.
    return minutes >= 6 * 60 + 30 && minutes < 19 * 60
      ? "parchment"
      : "nocturne";
  }
  return "parchment";
}

export function normalizeHexColor(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(trimmed)) return null;
  return `#${trimmed.toUpperCase()}`;
}

export function hexToRgb(
  hex: string
): { r: number; g: number; b: number } | null {
  const norm = normalizeHexColor(hex);
  if (!norm) return null;
  return {
    r: parseInt(norm.slice(1, 3), 16),
    g: parseInt(norm.slice(3, 5), 16),
    b: parseInt(norm.slice(5, 7), 16),
  };
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbToHex(r: number, g: number, b: number): string {
  const hex = (v: number) => clampByte(v).toString(16).padStart(2, "0").toUpperCase();
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function mixRgb(
  a: { r: number; g: number; b: number },
  b: { r: number; g: number; b: number },
  ratioB: number
): { r: number; g: number; b: number } {
  const ratioA = 1 - ratioB;
  return {
    r: clampByte(a.r * ratioA + b.r * ratioB),
    g: clampByte(a.g * ratioA + b.g * ratioB),
    b: clampByte(a.b * ratioA + b.b * ratioB),
  };
}

function relativeLuminance({ r, g, b }: { r: number; g: number; b: number }): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

export function computeAccentTokens(
  hex: string,
  resolved: ResolvedStudioSurface
): {
  accent: string;
  accentHover: string;
  accentSoft: string;
  selectBorder: string;
  accentInk: string;
} | null {
  const base = hexToRgb(hex);
  if (!base) return null;

  const lum = relativeLuminance(base);
  const isDark = resolved !== "parchment";
  // Keep readable contrast against light Parchment or dark Nocturne/Aurora backgrounds.
  let tuned = base;
  if (!isDark && lum > 0.62) {
    tuned = mixRgb(base, { r: 28, g: 24, b: 36 }, Math.min(0.75, (lum - 0.42) * 1.15));
  } else if (isDark && lum < 0.42) {
    tuned = mixRgb(base, { r: 238, g: 234, b: 245 }, Math.min(0.75, (0.72 - lum) * 0.95));
  }

  const hoverTarget = !isDark
    ? { r: 20, g: 18, b: 28 }
    : { r: 245, g: 242, b: 252 };
  const hover = mixRgb(tuned, hoverTarget, 0.16);
  const accentInk = relativeLuminance(tuned) > 0.56 ? "#1C1A26" : "#FDFCFF";

  return {
    accent: rgbToHex(tuned.r, tuned.g, tuned.b),
    accentHover: rgbToHex(hover.r, hover.g, hover.b),
    accentSoft: `rgba(${tuned.r}, ${tuned.g}, ${tuned.b}, ${isDark ? 0.16 : 0.13})`,
    selectBorder: `rgba(${tuned.r}, ${tuned.g}, ${tuned.b}, 0.42)`,
    accentInk,
  };
}

export function applyAtelierRuntimeTokens(
  root: HTMLElement,
  settings: Pick<
    DockSettings,
    | "studioSurface"
    | "accentColor"
    | "reducedMotion"
    | "elementAppearance"
    | "language"
  >,
  now: Date = new Date()
): ResolvedStudioSurface {
  const resolved = resolveEffectiveSurface(settings.studioSurface, now);
  root.dataset.studioSurface = resolved;
  root.dataset.reducedMotion = settings.reducedMotion ? "true" : "false";
  root.lang = settings.language ?? "en";

  const accentHex = normalizeHexColor(settings.accentColor);
  const accentRgb = accentHex ? hexToRgb(accentHex) : null;
  const tokens = accentHex ? computeAccentTokens(accentHex, resolved) : null;
  if (tokens) {
    root.style.setProperty("--at-accent", tokens.accent);
    root.style.setProperty("--at-accent-hover", tokens.accentHover);
    root.style.setProperty("--at-accent-soft", tokens.accentSoft);
    root.style.setProperty("--at-select-border", tokens.selectBorder);
    root.style.setProperty("--at-accent-ink", tokens.accentInk);
    root.style.setProperty("--at-accent-custom", tokens.accent);
    root.style.setProperty("--at-accent-hover-custom", tokens.accentHover);
    root.style.setProperty("--at-accent-soft-custom", tokens.accentSoft);
    root.style.setProperty("--at-select-border-custom", tokens.selectBorder);
    root.style.setProperty("--at-accent-ink-custom", tokens.accentInk);
    if (accentRgb) {
      root.style.setProperty(
        "--veliq-accent-rgb",
        `${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}`
      );
    }
  } else {
    root.style.removeProperty("--at-accent");
    root.style.removeProperty("--at-accent-hover");
    root.style.removeProperty("--at-accent-soft");
    root.style.removeProperty("--at-select-border");
    root.style.removeProperty("--at-accent-ink");
    root.style.removeProperty("--at-accent-custom");
    root.style.removeProperty("--at-accent-hover-custom");
    root.style.removeProperty("--at-accent-soft-custom");
    root.style.removeProperty("--at-select-border-custom");
    root.style.removeProperty("--at-accent-ink-custom");
    root.style.removeProperty("--veliq-accent-rgb");
  }

  const ea = settings.elementAppearance ?? DEFAULT_ELEMENT_APPEARANCE;
  const bar = ea.bar ?? DEFAULT_ELEMENT_APPEARANCE.bar;
  const menus = ea.menus ?? DEFAULT_ELEMENT_APPEARANCE.menus;
  const widgets = ea.widgets ?? DEFAULT_ELEMENT_APPEARANCE.widgets;

  root.style.setProperty("--veliq-bar-radius", `${bar.radius}px`);
  root.style.setProperty("--veliq-bar-alpha", (bar.opacity / 100).toFixed(2));
  root.style.setProperty("--veliq-bar-shadow", (bar.shadow / 100).toFixed(2));
  root.style.setProperty("--veliq-menu-radius", `${menus.radius}px`);
  root.style.setProperty("--veliq-menu-alpha", (menus.opacity / 100).toFixed(2));
  root.style.setProperty("--veliq-menu-shadow", (menus.shadow / 100).toFixed(2));
  root.style.setProperty("--veliq-widget-radius", `${widgets.radius}px`);
  root.style.setProperty("--veliq-widget-alpha", (widgets.opacity / 100).toFixed(2));
  root.style.setProperty("--veliq-widget-shadow", (widgets.shadow / 100).toFixed(2));

  return resolved;
}

const COMMUNITY_TOKEN_VARS = [
  "--q-bar-bg",
  "--q-bar-bg-size",
  "--q-bar-border",
  "--q-bar-radius",
  "--q-topbar-radius",
  "--q-surface-bg",
  "--q-surface-bg-size",
  "--q-surface-elevated",
  "--q-surface-border",
  "--q-surface-radius",
  "--q-text",
  "--q-text-muted",
  "--q-text-dim",
  "--q-hover-bg",
  "--q-active-bg",
  "--q-sep",
  "--q-accent",
  "--q-accent-ink",
  "--q-clock-color",
  "--q-indicator-active",
  "--q-indicator-glow",
] as const;

export function applyCommunityThemeTokens(
  root: HTMLElement,
  manifest: CommunityThemeManifest | null
): void {
  if (!manifest) {
    delete root.dataset.communityTheme;
    for (const key of COMMUNITY_TOKEN_VARS) {
      root.style.removeProperty(key);
    }
    return;
  }

  const t = manifest.tokens;
  root.dataset.communityTheme = manifest.id;
  root.style.setProperty("--q-bar-bg", t.barBg);
  root.style.setProperty("--q-bar-bg-size", "100% 100%");
  root.style.setProperty("--q-bar-border", t.border);
  root.style.setProperty("--q-bar-radius", `${t.barRadius}px`);
  root.style.setProperty("--q-topbar-radius", `${t.topbarRadius}px`);
  root.style.setProperty("--q-surface-bg", t.surfaceBg);
  root.style.setProperty("--q-surface-bg-size", "100% 100%");
  root.style.setProperty("--q-surface-elevated", t.surfaceElevated);
  root.style.setProperty("--q-surface-border", t.border);
  root.style.setProperty("--q-surface-radius", `${t.surfaceRadius}px`);
  root.style.setProperty("--q-text", t.text);
  root.style.setProperty("--q-text-muted", t.textMuted);
  const fgRgb = hexToRgb(manifest.fgHex);
  if (fgRgb) {
    root.style.setProperty("--q-text-dim", `rgba(${fgRgb.r}, ${fgRgb.g}, ${fgRgb.b}, 0.48)`);
    root.style.setProperty("--q-hover-bg", `rgba(${fgRgb.r}, ${fgRgb.g}, ${fgRgb.b}, 0.08)`);
    root.style.setProperty("--q-active-bg", `rgba(${fgRgb.r}, ${fgRgb.g}, ${fgRgb.b}, 0.14)`);
    root.style.setProperty("--q-sep", `rgba(${fgRgb.r}, ${fgRgb.g}, ${fgRgb.b}, 0.11)`);
  }
  root.style.setProperty("--q-accent", t.accent);
  root.style.setProperty("--q-clock-color", t.clockColor);
  root.style.setProperty("--q-indicator-active", t.accent);
  if (manifest.accentFgHex) {
    root.style.setProperty("--q-accent-ink", manifest.accentFgHex);
  }
  const rgb = hexToRgb(manifest.accentHex);
  root.style.setProperty(
    "--q-indicator-glow",
    rgb ? `0 0 8px rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.55)` : "0 0 8px rgba(255, 255, 255, 0.42)"
  );
}
