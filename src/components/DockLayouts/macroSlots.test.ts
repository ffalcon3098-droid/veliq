import { describe, expect, it } from "vitest";
import { buildMacroSlotMap, computeRingSlotCount } from "./macroSlots";
import type { WorkLayout } from "../../types/dock";

function makeLayout(id: string, name: string, slot?: number | null): WorkLayout {
  return {
    id,
    slot: slot ?? null,
    name,
    color: "#6c6396",
    icon: "",
    updatedAt: 0,
    position: "bottom",
    layoutStyle: "split-islands",
    edgePanelSide: "right",
    theme: "solid-dark",
    enabledWidgets: [],
    switchMode: "keep",
    trackedGitRepo: null,
    autoVibe: false,
    appFolders: [],
    pinnedApps: [],
    noteIds: [],
    focusLabel: "",
    focusExe: "",
    focusTitle: "",
    windows: [],
    pins: [],
  };
}

describe("macroSlots", () => {
  it("preserves explicit sparse slot 4 without shifting it to slot 2", () => {
    const daily = makeLayout("daily", "Günlük", 1);
    const macro4 = makeLayout("m4", "Makro 4", 4);
    const map = buildMacroSlotMap([daily, macro4]);

    expect(map.get(1)?.id).toBe("daily");
    expect(map.get(2)).toBeUndefined();
    expect(map.get(3)).toBeUndefined();
    expect(map.get(4)?.id).toBe("m4");
    expect(computeRingSlotCount(map)).toBe(4);
  });

  it("assigns legacy unslotted or colliding layouts into first free slots and expands ring count up to 8", () => {
    const a = makeLayout("a", "A", 1);
    const b = makeLayout("b", "B", null);
    const c = makeLayout("c", "C", 6);
    const dup = makeLayout("dup", "Dup", 1);
    const map = buildMacroSlotMap([a, b, c, dup]);

    expect(map.get(1)?.id).toBe("a");
    expect(map.get(2)?.id).toBe("b");
    expect(map.get(3)?.id).toBe("dup");
    expect(map.get(6)?.id).toBe("c");
    expect(computeRingSlotCount(map)).toBe(6);
  });
});
