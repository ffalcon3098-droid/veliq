import { describe, expect, it } from "vitest";
import { partitionEnabledWidgets, WIDGET_REGISTRY } from "./registry";

describe("WIDGET_REGISTRY", () => {
  it("keeps unique curated widget ids", () => {
    const ids = WIDGET_REGISTRY.map((w) => w.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("agents");
    expect(ids).toContain("controls");
    expect(ids).toContain("media");
    expect(ids).toContain("system");
    expect(ids).toContain("weather");
    expect(ids).toContain("vibe");
    expect(ids).toContain("notes");
  });

  it("caps inline widgets and keeps priority ordering cleanly", () => {
    const allIds = WIDGET_REGISTRY.map((w) => w.id);
    const { inlineIds, overflowDefs } = partitionEnabledWidgets(allIds, 5);
    expect(inlineIds).toEqual([
      "agents",
      "controls",
      "media",
      "system",
      "weather",
    ]);
    expect(overflowDefs.length).toBeGreaterThan(0);
  });

  it("preserves user custom widget ordering", () => {
    const { inlineIds } = partitionEnabledWidgets(
      ["notes", "weather", "media", "system"],
      4
    );
    expect(inlineIds).toEqual(["notes", "weather", "media", "system"]);
  });
});
