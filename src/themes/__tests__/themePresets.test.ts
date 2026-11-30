import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../hooks/useDockState";
import {
  THEME_PRESETS,
  applyThemePresetToSettings,
  detectActiveThemePreset,
  getNextThemePresetId,
} from "../themePresets";

describe("themePresets", () => {
  it("applies Pastel Chalk and 8-Bit Digital presets cohesively and detects them back", () => {
    const pastel = applyThemePresetToSettings(DEFAULT_SETTINGS, "pastel-chalk");
    expect(pastel.studioSurface).toBe("parchment");
    expect(pastel.theme).toBe("pastel-chalk");
    expect(pastel.accentColor).toBe("#D47A92");
    expect(pastel.matchWallpaperAccent).toBe(false);
    expect(detectActiveThemePreset(pastel)).toBe("pastel-chalk");

    const pixel = applyThemePresetToSettings(DEFAULT_SETTINGS, "pixel-bit");
    expect(pixel.studioSurface).toBe("nocturne");
    expect(pixel.theme).toBe("pixel-bit");
    expect(pixel.accentColor).toBe("#5AF7B0");
    expect(pixel.elementAppearance?.bar.radius).toBe(2);
    expect(detectActiveThemePreset(pixel)).toBe("pixel-bit");
  });

  it("returns null (Custom) when user tweaks accent or architecture away from preset", () => {
    const applied = applyThemePresetToSettings(DEFAULT_SETTINGS, "gruvbox-matte");
    expect(detectActiveThemePreset(applied)).toBe("gruvbox-matte");
    expect(detectActiveThemePreset({ ...applied, accentColor: "#FF00AA" })).toBeNull();
    expect(detectActiveThemePreset({ ...applied, theme: "aurora-glass" })).toBeNull();
  });

  it("cycles cleanly through all 6 curated presets", () => {
    let cur = getNextThemePresetId(null);
    expect(cur).toBe(THEME_PRESETS[0].id);
    for (let i = 1; i < THEME_PRESETS.length; i += 1) {
      cur = getNextThemePresetId(cur);
      expect(cur).toBe(THEME_PRESETS[i].id);
    }
    expect(getNextThemePresetId(cur)).toBe(THEME_PRESETS[0].id);
  });
});
