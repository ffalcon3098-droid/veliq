import type { MmoEventPreset } from "../types/dock";

export const DEFAULT_MMO_PRESETS: ReadonlyArray<MmoEventPreset> = [
  { id: "mmo-jr", name: "JR", times: ["07:40", "22:40"], notifyMinutesBefore: 10 },
  { id: "mmo-bdw", name: "BDW", times: ["02:00", "13:00", "19:00"], notifyMinutesBefore: 10 },
  { id: "mmo-ft", name: "FT", times: ["03:00", "22:00"], notifyMinutesBefore: 10 },
  { id: "mmo-chaos", name: "Chaos", times: ["00:00", "12:00", "19:00"], notifyMinutesBefore: 5 },
];

export interface MmoPresetPack {
  id: string;
  label: string;
  events: ReadonlyArray<MmoEventPreset>;
}

export const MMO_PRESET_PACKS: ReadonlyArray<MmoPresetPack> = [
  {
    id: "ko",
    label: "Knight Online (TR)",
    events: DEFAULT_MMO_PRESETS,
  },
  {
    id: "rise",
    label: "Rise Online",
    events: [
      { id: "rise-cfw", name: "Crystal Fortress", times: ["02:00", "14:00", "21:00"], notifyMinutesBefore: 10 },
      { id: "rise-it", name: "Inferno Temple", times: ["08:00", "22:30"], notifyMinutesBefore: 10 },
      { id: "rise-dv", name: "Death Valley Boss", times: ["16:00", "23:30"], notifyMinutesBefore: 5 },
    ],
  },
  {
    id: "bdo",
    label: "Black Desert (EU/TR)",
    events: [
      { id: "bdo-kzarka", name: "Kzarka / Karanda", times: ["09:00", "16:00", "22:15"], notifyMinutesBefore: 10 },
      { id: "bdo-garmoth", name: "Garmoth", times: ["14:00", "23:15"], notifyMinutesBefore: 10 },
      { id: "bdo-nw", name: "Node War", times: ["20:00"], notifyMinutesBefore: 15 },
    ],
  },
  {
    id: "metin2",
    label: "Metin2",
    events: [
      { id: "m2-ox", name: "OX Event", times: ["19:00", "21:00"], notifyMinutesBefore: 10 },
      { id: "m2-boss", name: "World Boss", times: ["12:00", "18:00", "23:00"], notifyMinutesBefore: 5 },
      { id: "m2-moon", name: "Ayışığı / Drop", times: ["20:00"], notifyMinutesBefore: 10 },
    ],
  },
  {
    id: "wow",
    label: "WoW / FFXIV Reset",
    events: [
      { id: "wow-daily", name: "Daily Reset", times: ["10:00"], notifyMinutesBefore: 15 },
      { id: "wow-raid", name: "Guild Raid", times: ["20:30"], notifyMinutesBefore: 15 },
      { id: "wow-wb", name: "World Boss", times: ["18:00", "22:00"], notifyMinutesBefore: 10 },
    ],
  },
];

export interface NextMmoOccurrence {
  event: MmoEventPreset;
  nextTime: string;
  remainingSec: number;
  isSoon: boolean;
}

function parseHm(raw: string): [number, number] | null {
  const parts = raw.trim().split(":");
  if (parts.length !== 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return [h, m];
}

export function computeUpcomingMmoEvents(
  events: ReadonlyArray<MmoEventPreset>,
  now = new Date()
): NextMmoOccurrence[] {
  const nowMs = now.getTime();
  const out: NextMmoOccurrence[] = [];

  for (const ev of events) {
    let bestSec = Number.POSITIVE_INFINITY;
    let bestTime = "";

    for (const rawTime of ev.times) {
      const parsed = parseHm(rawTime);
      if (!parsed) continue;
      const [h, m] = parsed;
      const candidate = new Date(now);
      candidate.setHours(h, m, 0, 0);
      if (candidate.getTime() <= nowMs) {
        candidate.setDate(candidate.getDate() + 1);
      }
      const diffSec = Math.max(0, Math.floor((candidate.getTime() - nowMs) / 1000));
      if (diffSec < bestSec) {
        bestSec = diffSec;
        bestTime = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
      }
    }

    if (Number.isFinite(bestSec) && bestTime) {
      const thresholdSec = Math.max(1, ev.notifyMinutesBefore) * 60;
      out.push({
        event: ev,
        nextTime: bestTime,
        remainingSec: bestSec,
        isSoon: bestSec <= thresholdSec,
      });
    }
  }

  return out.sort((a, b) => a.remainingSec - b.remainingSec);
}

export function formatMmoCountdown(totalSec: number, compact = false): string {
  const clamped = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = clamped % 60;

  if (compact) {
    if (h > 0) return `${h}h${String(m).padStart(2, "0")}m`;
    if (m >= 10) return `${m}m`;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function parseMmoScheduleJson(raw: string): MmoEventPreset[] {
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error("Expected JSON array of events");
  }
  const out: MmoEventPreset[] = [];
  for (let i = 0; i < parsed.length && out.length < 24; i++) {
    const item = parsed[i];
    if (!item || typeof item !== "object") continue;
    const name = typeof item.name === "string" ? item.name.trim().slice(0, 28) : "";
    const times = Array.isArray(item.times)
      ? item.times
          .filter((t: unknown): t is string => typeof t === "string" && parseHm(t) !== null)
          .map((t: string) => {
            const [h, m] = parseHm(t)!;
            return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
          })
          .slice(0, 12)
      : [];
    if (!name || times.length === 0) continue;
    const notifyMinutesBefore = Math.max(
      1,
      Math.min(60, Number(item.notifyMinutesBefore) || 10)
    );
    out.push({
      id: typeof item.id === "string" && item.id.trim() ? item.id.trim().slice(0, 40) : `mmo-imp-${i}`,
      name,
      times,
      notifyMinutesBefore,
    });
  }
  if (out.length === 0) {
    throw new Error("No valid events found in JSON");
  }
  return out;
}
