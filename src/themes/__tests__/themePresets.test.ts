import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../hooks/useDockState";
import {
  THEME_PRESETS,
  applyThemePresetToSettings,
  detectActiveThemePreset,
  getNextThemePresetId,
} from "../themePresets";

describe("themePresets", () => {
  it("applies signature dark hardware themes cohesively and detects them back", () => {
    const pixel = applyThemePresetToSettings(DEFAULT_SETTINGS, "pixel-arcade");
    expect(pixel.studioSurface).toBe("nocturne");
    expect(pixel.theme).toBe("pixel-arcade");
    expect(pixel.accentColor).toBe("#9AE6B4");
    expect(pixel.elementAppearance?.bar.radius).toBe(0);
    expect(detectActiveThemePreset(pixel)).toBe("pixel-arcade");

    const matrix = applyThemePresetToSettings(DEFAULT_SETTINGS, "dot-matrix");
    expect(matrix.studioSurface).toBe("nocturne");
    expect(matrix.theme).toBe("dot-matrix");
    expect(matrix.accentColor).toBe("#E11D24");
    expect(detectActiveThemePreset(matrix)).toBe("dot-matrix");

    const nixie = applyThemePresetToSettings(DEFAULT_SETTINGS, "nixie-tube");
    expect(nixie.studioSurface).toBe("nocturne");
    expect(nixie.theme).toBe("nixie-tube");
    expect(detectActiveThemePreset(nixie)).toBe("nixie-tube");
  });

  it("returns null (Custom) for legacy non-preset theme ids", () => {
    expect(
      detectActiveThemePreset({ ...DEFAULT_SETTINGS, theme: "aurora-glass" })
    ).toBeNull();
  });

  it("cycles cleanly through all 6 signature presets", () => {
    expect(THEME_PRESETS.length).toBe(6);
    let cur = getNextThemePresetId(null);
    expect(cur).toBe(THEME_PRESETS[0].id);
    for (let i = 1; i < THEME_PRESETS.length; i += 1) {
      cur = getNextThemePresetId(cur);
      expect(cur).toBe(THEME_PRESETS[i].id);
    }
    expect(getNextThemePresetId(cur)).toBe(THEME_PRESETS[0].id);
  });

  it("defers preset detection when a community theme is active and clears it on preset apply", () => {
    const withCommunity = {
      ...DEFAULT_SETTINGS,
      theme: "dark-glass" as const,
      activeCommunityTheme: "catppuccin-mocha",
    };
    expect(detectActiveThemePreset(withCommunity)).toBeNull();
    const backToHardware = applyThemePresetToSettings(withCommunity, "nixie-tube");
    expect(backToHardware.activeCommunityTheme).toBeNull();
    expect(detectActiveThemePreset(backToHardware)).toBe("nixie-tube");
  });
});
