import { describe, expect, it } from "vitest";
import {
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
});
