import { describe, expect, it } from "vitest";
import {
  applyCommunityThemeTokens,
  computeAccentTokens,
  normalizeHexColor,
  resolveEffectiveSurface,
} from "./atelierTheme";

describe("atelierTheme helpers", () => {
  it("resolves timeline surface by time of day", () => {
    const morning = new Date(2026, 10, 20, 8, 15);
    const evening = new Date(2026, 10, 20, 21, 45);
    const earlyMorning = new Date(2026, 10, 20, 5, 30);

    expect(resolveEffectiveSurface("timeline", morning)).toBe("parchment");
    expect(resolveEffectiveSurface("timeline", evening)).toBe("nocturne");
    expect(resolveEffectiveSurface("timeline", earlyMorning)).toBe("nocturne");
    expect(resolveEffectiveSurface("parchment", evening)).toBe("parchment");
    expect(resolveEffectiveSurface("nocturne", morning)).toBe("nocturne");
  });

  it("normalizes valid hex accents and tunes contrast for parchment & nocturne", () => {
    expect(normalizeHexColor(" #3a7ca5 ")).toBe("#3A7CA5");
    expect(normalizeHexColor("xyz")).toBeNull();

    const parchmentTokens = computeAccentTokens("#F0ECE2", "parchment");
    const nocturneTokens = computeAccentTokens("#1A1822", "nocturne");

    expect(parchmentTokens?.accent).not.toBe("#F0ECE2");
    expect(parchmentTokens?.accentInk).toBe("#FDFCFF");
    expect(nocturneTokens?.accent).not.toBe("#1A1822");
    expect(nocturneTokens?.accentInk).toBe("#1C1A26");
  });

  it("applies and cleanly removes community theme CSS variables", () => {
    const props = new Map<string, string>();
    const fakeRoot = {
      dataset: {} as Record<string, string | undefined>,
      style: {
        setProperty: (k: string, v: string) => props.set(k, v),
        removeProperty: (k: string) => {
          props.delete(k);
          return "";
        },
      },
    } as unknown as HTMLElement;

    applyCommunityThemeTokens(fakeRoot, {
      id: "tokyo-night",
      name: "Tokyo Night",
      author: "VELIQ Community",
      version: "1.0.0",
      badge: "OMARCHY",
      tagline: "Deep midnight navy",
      builtIn: true,
      swatches: ["#1A1B26", "#7AA2F7", "#7DCFFF"],
      dwmRgb: [98, 138, 224],
      tokens: {
        barBg: "#1A1B26",
        surfaceBg: "#16161E",
        surfaceElevated: "rgba(122, 162, 247, 0.06)",
        border: "1px solid rgba(122, 162, 247, 0.22)",
        text: "#C0CAF5",
        textMuted: "rgba(192, 202, 245, 0.62)",
        accent: "#7AA2F7",
        clockColor: "#7DCFFF",
        barRadius: 14,
        surfaceRadius: 14,
        topbarRadius: 999,
      },
      bgHex: "#16161E",
      bgElevatedHex: "#1A1B26",
      borderHex: "#292E42",
      fgHex: "#C0CAF5",
      accentHex: "#7AA2F7",
      accentFgHex: "#15161E",
    });

    expect(fakeRoot.dataset.communityTheme).toBe("tokyo-night");
    expect(props.get("--q-accent")).toBe("#7AA2F7");
    expect(props.get("--q-bar-radius")).toBe("14px");

    applyCommunityThemeTokens(fakeRoot, null);
    expect(fakeRoot.dataset.communityTheme).toBeUndefined();
    expect(props.size).toBe(0);
  });
});
