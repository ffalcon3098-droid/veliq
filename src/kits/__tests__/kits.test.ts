import { describe, expect, it } from "vitest";
import {
  applyWorkspaceKitToSettings,
  filterWidgetsForKit,
  isWidgetAllowedInKit,
  normalizeWorkspaceKit,
} from "../workspaceKits";
import {
  DEFAULT_MMO_PRESETS,
  MMO_PRESET_PACKS,
  computeUpcomingMmoEvents,
  formatMmoCountdown,
  parseMmoScheduleJson,
} from "../mmoSchedule";
import type { DockSettings } from "../../types/dock";

describe("workspaceKits", () => {
  it("normalizes unknown kit values safely to builder", () => {
    expect(normalizeWorkspaceKit("industrial")).toBe("industrial");
    expect(normalizeWorkspaceKit("gaming")).toBe("gaming");
    expect(normalizeWorkspaceKit("hybrid")).toBe("hybrid");
    expect(normalizeWorkspaceKit("invalid")).toBe("builder");
    expect(normalizeWorkspaceKit(undefined)).toBe("builder");
  });

  it("filters kit-specific widgets strictly while allowing all in hybrid", () => {
    const all = ["agents", "docker", "ind_net", "ind_calc", "mmo_events", "controls"];
    expect(filterWidgetsForKit(all, "builder")).toEqual(["agents", "docker", "controls"]);
    expect(filterWidgetsForKit(all, "industrial")).toEqual(["ind_net", "ind_calc", "controls"]);
    expect(filterWidgetsForKit(all, "gaming")).toEqual(["mmo_events", "controls"]);
    expect(filterWidgetsForKit(all, "hybrid")).toEqual(all);
    expect(isWidgetAllowedInKit("ind_net", "builder")).toBe(false);
    expect(isWidgetAllowedInKit("mmo_events", "gaming")).toBe(true);
  });

  it("activates signature widgets immediately on kit switch without erasing prior kit widgets", () => {
    const base = {
      activeKit: "builder",
      enabledWidgets: ["agents", "ports", "system"],
      mmoEventSchedule: [],
      gameAutoSleep: false,
    } as unknown as DockSettings;

    // Switching to Industrial immediately activates ind_net, ind_calc, eyedropper while keeping builder widgets stored
    const ind = applyWorkspaceKitToSettings(base, "industrial", false);
    expect(ind.activeKit).toBe("industrial");
    expect(ind.enabledWidgets.slice(0, 3)).toEqual(["ind_net", "ind_calc", "eyedropper"]);
    expect(ind.enabledWidgets).toContain("agents");
    expect(filterWidgetsForKit(ind.enabledWidgets, ind.activeKit)).toEqual([
      "ind_net",
      "ind_calc",
      "eyedropper",
      "system",
    ]);

    // Switching to Gaming activates mmo_events + media, seeds default MMO schedule & enables Auto-Sleep
    const game = applyWorkspaceKitToSettings(ind, "gaming", false);
    expect(game.activeKit).toBe("gaming");
    expect(game.enabledWidgets.slice(0, 2)).toEqual(["mmo_events", "media"]);
    expect((game.mmoEventSchedule ?? []).length).toBeGreaterThan(0);
    expect(game.gameAutoSleep).toBe(true);

    // Clean preset replaces with exact recommended list
    const preset = applyWorkspaceKitToSettings(base, "gaming", true);
    expect(preset.activeKit).toBe("gaming");
    expect(preset.enabledWidgets).toEqual(["mmo_events", "media", "controls", "system", "snippets"]);
  });
});

describe("mmoSchedule", () => {
  it("sorts upcoming events chronologically and flags soon threshold", () => {
    const now = new Date(2026, 10, 21, 22, 35, 0); // 22:35 local time
    const upcoming = computeUpcomingMmoEvents(DEFAULT_MMO_PRESETS, now);
    expect(upcoming.length).toBe(4);
    expect(upcoming[0].event.name).toBe("JR");
    expect(upcoming[0].nextTime).toBe("22:40");
    expect(upcoming[0].remainingSec).toBe(300);
    expect(upcoming[0].isSoon).toBe(true);
  });

  it("wraps passed daily times to the next day cleanly", () => {
    const now = new Date(2026, 10, 21, 23, 50, 0); // 23:50 local time
    const upcoming = computeUpcomingMmoEvents(
      [{ id: "t1", name: "Chaos", times: ["00:00"], notifyMinutesBefore: 15 }],
      now
    );
    expect(upcoming[0].remainingSec).toBe(600);
    expect(upcoming[0].isSoon).toBe(true);
  });

  it("formats compact and full countdowns accurately", () => {
    expect(formatMmoCountdown(3665, false)).toBe("01:01:05");
    expect(formatMmoCountdown(3665, true)).toBe("1h01m");
    expect(formatMmoCountdown(900, true)).toBe("15m");
    expect(formatMmoCountdown(125, true)).toBe("02:05");
  });

  it("exposes multi-game preset packs and parses valid schedule JSON safely", () => {
    expect(MMO_PRESET_PACKS.length).toBeGreaterThanOrEqual(5);
    const parsed = parseMmoScheduleJson(
      JSON.stringify([{ name: "Siege", times: ["9:05", "bad", "21:30"], notifyMinutesBefore: 15 }])
    );
    expect(parsed).toHaveLength(1);
    expect(parsed[0].times).toEqual(["09:05", "21:30"]);
    expect(parsed[0].notifyMinutesBefore).toBe(15);
    expect(() => parseMmoScheduleJson("not-json")).toThrow();
  });
});
