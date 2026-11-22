import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../hooks/useDockState";
import {
  THEME_PRESETS,
  applyThemePresetToSettings,
  detectActiveThemePreset,
  getNextThemePresetId,
} from "../themePresets";

describe("themePresets", () => {
  it("applies Aurora Nebula preset cohesively and detects it back", () => {
    const next = applyThemePresetToSettings(DEFAULT_SETTINGS, "aurora-nebula");
    expect(next.studioSurface).toBe("aurora");
    expect(next.theme).toBe("aurora-glass");
    expect(next.accentColor).toBe("#9368FF");
    expect(next.matchWallpaperAccent).toBe(false);
    expect(detectActiveThemePreset(next)).toBe("aurora-nebula");
  });

  it("returns null (Custom) when user tweaks accent or architecture away from preset", () => {
    const applied = applyThemePresetToSettings(DEFAULT_SETTINGS, "monolith-forge");
    expect(detectActiveThemePreset(applied)).toBe("monolith-forge");
    expect(detectActiveThemePreset({ ...applied, accentColor: "#FF00AA" })).toBeNull();
    expect(detectActiveThemePreset({ ...applied, theme: "kinetic-shelf" })).toBeNull();
  });

  it("cycles cleanly through all 6 presets", () => {
    let cur = getNextThemePresetId(null);
    expect(cur).toBe(THEME_PRESETS[0].id);
    for (let i = 1; i < THEME_PRESETS.length; i += 1) {
      cur = getNextThemePresetId(cur);
      expect(cur).toBe(THEME_PRESETS[i].id);
    }
    expect(getNextThemePresetId(cur)).toBe(THEME_PRESETS[0].id);
  });
});
