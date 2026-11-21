import type { DockModuleId, DockZoneLayout } from "../types/dock";

export type DockIslandRole = "primary" | "live" | "system";

export interface DockIslandGroup {
  role: DockIslandRole;
  modules: DockModuleId[];
}

/**
 * Groups rendered dock modules into cohesive floating islands for `split-islands`.
 * - When the user has an explicit center zone, preserves the 3-zone split.
 * - Otherwise separates Start/Apps (`primary`), live AI/Vibe/Approval (`live`),
 *   and Widgets/Layouts/Clock/Settings (`system`) so there are never 6-7 tiny
 *   fragmented pills or floating orphan dividers between islands.
 */
export function groupModulesIntoIslands(
  zones: DockZoneLayout,
  renderedIds: ReadonlySet<DockModuleId>
): DockIslandGroup[] {
  const keep = (mods: DockModuleId[]) => mods.filter((id) => renderedIds.has(id));
  const left = keep(zones.left);
  const center = keep(zones.center);
  const right = keep(zones.right);

  if (center.length > 0) {
    const groups: DockIslandGroup[] = [];
    if (left.length > 0) groups.push({ role: "primary", modules: left });
    groups.push({ role: "live", modules: center });
    if (right.length > 0) groups.push({ role: "system", modules: right });
    return groups;
  }

  const groups: DockIslandGroup[] = [];
  if (left.length > 0) {
    groups.push({ role: "primary", modules: left });
  }

  const liveFromRight = right.filter((id) => id === "agents");
  const systemFromRight = right.filter((id) => id !== "agents");

  if (liveFromRight.length > 0) {
    groups.push({ role: "live", modules: liveFromRight });
  }
  if (systemFromRight.length > 0) {
    groups.push({ role: "system", modules: systemFromRight });
  }

  return groups;
}
