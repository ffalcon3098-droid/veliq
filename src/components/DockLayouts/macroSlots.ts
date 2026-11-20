import type { WorkLayout } from "../../types/dock";

export const MAX_MACRO_SLOTS = 8;

/** Maps saved user layouts onto stable numbered slots 1..8 without shifting explicit slots. */
export function buildMacroSlotMap(
  userLayouts: readonly WorkLayout[]
): Map<number, WorkLayout> {
  const map = new Map<number, WorkLayout>();
  const unassigned: WorkLayout[] = [];

  for (const layout of userLayouts) {
    const slot = layout.slot;
    if (
      typeof slot === "number" &&
      Number.isInteger(slot) &&
      slot >= 1 &&
      slot <= MAX_MACRO_SLOTS &&
      !map.has(slot)
    ) {
      map.set(slot, layout);
    } else {
      unassigned.push(layout);
    }
  }

  for (const layout of unassigned) {
    for (let s = 1; s <= MAX_MACRO_SLOTS; s += 1) {
      if (!map.has(s)) {
        map.set(s, layout);
        break;
      }
    }
  }

  return map;
}

/** Computes how many perimeter slots (minimum 4, maximum 8) the Macro Ring should render. */
export function computeRingSlotCount(slotMap: Map<number, WorkLayout>): number {
  let maxSlot = 4;
  for (const slot of slotMap.keys()) {
    if (slot > maxSlot && slot <= MAX_MACRO_SLOTS) {
      maxSlot = slot;
    }
  }
  return maxSlot;
}
