import { describe, expect, it } from "vitest";
import { groupModulesIntoIslands } from "../dockIslands";
import type { DockModuleId, DockZoneLayout } from "../../types/dock";

describe("groupModulesIntoIslands", () => {
  const defaultZones: DockZoneLayout = {
    left: ["start", "apps"],
    center: [],
    right: ["agents", "widgets", "layouts", "clock", "settings"],
  };

  it("groups default layout into 3 cohesive islands (primary, live, system)", () => {
    const rendered = new Set<DockModuleId>([
      "start",
      "apps",
      "agents",
      "widgets",
      "layouts",
      "clock",
      "settings",
    ]);
    const islands = groupModulesIntoIslands(defaultZones, rendered);
    expect(islands).toEqual([
      { role: "primary", modules: ["start", "apps"] },
      { role: "live", modules: ["agents"] },
      { role: "system", modules: ["widgets", "layouts", "clock", "settings"] },
    ]);
  });

  it("omits live island cleanly when agents are disabled or offloaded", () => {
    const rendered = new Set<DockModuleId>([
      "start",
      "apps",
      "widgets",
      "clock",
      "settings",
    ]);
    const islands = groupModulesIntoIslands(defaultZones, rendered);
    expect(islands).toEqual([
      { role: "primary", modules: ["start", "apps"] },
      { role: "system", modules: ["widgets", "clock", "settings"] },
    ]);
  });

  it("preserves explicit user center zone as the live island", () => {
    const customZones: DockZoneLayout = {
      left: ["start", "apps"],
      center: ["widgets", "agents"],
      right: ["layouts", "clock", "settings"],
    };
    const rendered = new Set<DockModuleId>([
      "start",
      "apps",
      "widgets",
      "agents",
      "layouts",
      "clock",
      "settings",
    ]);
    const islands = groupModulesIntoIslands(customZones, rendered);
    expect(islands).toEqual([
      { role: "primary", modules: ["start", "apps"] },
      { role: "live", modules: ["widgets", "agents"] },
      { role: "system", modules: ["layouts", "clock", "settings"] },
    ]);
  });
});
