import { describe, expect, it } from "vitest";
import { partitionEnabledWidgets, WIDGET_REGISTRY } from "./registry";

describe("WIDGET_REGISTRY", () => {
  it("keeps unique widget ids", () => {
    const ids = WIDGET_REGISTRY.map((w) => w.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("agents");
    expect(ids).toContain("pico_ai");
    expect(ids).toContain("pico_voice");
    expect(ids).toContain("pico_docs");
    expect(ids).toContain("vibe");
    expect(ids).toContain("ports");
    expect(ids).toContain("git");
  });

  it("caps inline widgets and keeps priority ordering cleanly", () => {
    const allIds = WIDGET_REGISTRY.map((w) => w.id);
    const { inlineIds, overflowDefs } = partitionEnabledWidgets(allIds, 6);
    expect(inlineIds).toEqual([
      "agents",
      "pico_ai",
      "pico_voice",
      "pico_docs",
      "vibe",
      "ports",
    ]);
    expect(overflowDefs.length).toBeGreaterThan(0);
    // Media (no popover) is never sent to popover overflow menu
    expect(overflowDefs.some((d) => d.id === "media")).toBe(false);
  });

  it("preserves user custom widget ordering from Edit Dock", () => {
    const { inlineIds } = partitionEnabledWidgets(
      ["notes", "weather", "ports", "system"],
      4
    );
    expect(inlineIds).toEqual(["notes", "weather", "ports", "system"]);
  });
});
