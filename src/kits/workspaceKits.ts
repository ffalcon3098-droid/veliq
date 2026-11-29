import type { DockSettings, WorkspaceKitId } from "../types/dock";
import { DEFAULT_MMO_PRESETS } from "./mmoSchedule";

export interface WorkspaceKitMeta {
  id: WorkspaceKitId;
  label: string;
  trLabel: string;
  tagline: string;
  trTagline: string;
  /** Core signature widgets guaranteed visible immediately when selecting this kit. */
  signatureWidgets: string[];
  recommendedWidgets: string[];
  /** Empty means all widgets are allowed (Hybrid / Builder superset). */
  allowedWidgets: ReadonlySet<string> | null;
}

const SHARED_CORE_WIDGETS = [
  "pico_ai",
  "pico_voice",
  "pico_docs",
  "controls",
  "system",
  "weather",
  "media",
  "pomodoro",
  "notes",
  "eyedropper",
  "snippets",
];

export const WORKSPACE_KITS: ReadonlyArray<WorkspaceKitMeta> = [
  {
    id: "builder",
    label: "Builder",
    trLabel: "Geliştirici",
    tagline: "AI Agents, Pico Local AI, Ports, Git & Docker",
    trTagline: "AI Ajanlar, Pico Yerel AI, Portlar, Git & Docker",
    signatureWidgets: ["agents", "pico_ai", "ports"],
    recommendedWidgets: ["agents", "pico_ai", "system", "controls", "notes"],
    allowedWidgets: new Set([
      ...SHARED_CORE_WIDGETS,
      "agents",
      "vibe",
      "ports",
      "git",
      "docker",
      "logs",
      "github",
    ]),
  },
  {
    id: "industrial",
    label: "Industrial",
    trLabel: "Endüstriyel",
    tagline: "NIC/PLC Radar, RAL Eyedropper, Eng Calc & Pitch Shield",
    trTagline: "NIC/PLC Radarı, RAL Renk, Müh. Hesap & Sunum Kalkanı",
    signatureWidgets: ["ind_net", "ind_calc", "eyedropper"],
    recommendedWidgets: ["ind_net", "ind_calc", "eyedropper", "controls", "notes"],
    allowedWidgets: new Set([...SHARED_CORE_WIDGETS, "ind_net", "ind_calc"]),
  },
  {
    id: "gaming",
    label: "Gaming",
    trLabel: "Oyun",
    tagline: "MMO Events, Auto-Sleep, AFK Watchdog & Media",
    trTagline: "MMO Sayaç, Auto-Sleep, AFK Watchdog & Medya",
    signatureWidgets: ["mmo_events", "media"],
    recommendedWidgets: ["mmo_events", "media", "controls", "system", "snippets"],
    allowedWidgets: new Set([...SHARED_CORE_WIDGETS, "mmo_events"]),
  },
  {
    id: "hybrid",
    label: "Hybrid",
    trLabel: "Hibrit",
    tagline: "All modules available; switches per Macro Ring scene",
    trTagline: "Tüm modüller açık; Macro Ring sahnesine göre değişir",
    signatureWidgets: [],
    recommendedWidgets: ["agents", "ind_net", "mmo_events", "controls", "system"],
    allowedWidgets: null,
  },
];

const KIT_BY_ID = new Map<WorkspaceKitId, WorkspaceKitMeta>(
  WORKSPACE_KITS.map((k) => [k.id, k])
);

export function normalizeWorkspaceKit(raw?: string | null): WorkspaceKitId {
  if (raw === "builder" || raw === "industrial" || raw === "gaming" || raw === "hybrid") {
    return raw;
  }
  return "builder";
}

export function getWorkspaceKitMeta(raw?: string | null): WorkspaceKitMeta {
  return KIT_BY_ID.get(normalizeWorkspaceKit(raw)) ?? WORKSPACE_KITS[0];
}

export function isWidgetAllowedInKit(
  widgetId: string,
  kit?: string | null
): boolean {
  const meta = getWorkspaceKitMeta(kit);
  if (!meta.allowedWidgets) return true;
  return meta.allowedWidgets.has(widgetId);
}

export function filterWidgetsForKit(
  enabledIds: string[],
  kit?: string | null
): string[] {
  const meta = getWorkspaceKitMeta(kit);
  if (!meta.allowedWidgets) return enabledIds;
  return enabledIds.filter((id) => meta.allowedWidgets!.has(id));
}

export function applyWorkspaceKitToSettings(
  settings: DockSettings,
  kit: WorkspaceKitId,
  applyRecommendedWidgets = false
): DockSettings {
  const meta = getWorkspaceKitMeta(kit);
  let nextWidgets: string[];

  if (applyRecommendedWidgets) {
    nextWidgets = [...meta.recommendedWidgets];
  } else if (meta.signatureWidgets.length > 0) {
    // Non-destructively ensure this kit's signature widgets are active & prioritized,
    // while preserving the user's other widgets so switching back loses nothing.
    const sigSet = new Set(meta.signatureWidgets);
    const rest = settings.enabledWidgets.filter((id) => !sigSet.has(id));
    nextWidgets = [...meta.signatureWidgets, ...rest];
  } else {
    nextWidgets = settings.enabledWidgets;
  }

  const nextSchedule =
    kit === "gaming" && (settings.mmoEventSchedule ?? []).length === 0
      ? [...DEFAULT_MMO_PRESETS]
      : settings.mmoEventSchedule;

  const nextAutoSleep =
    kit === "gaming" ? true : settings.gameAutoSleep;

  return {
    ...settings,
    activeKit: kit,
    enabledWidgets: nextWidgets,
    mmoEventSchedule: nextSchedule,
    gameAutoSleep: nextAutoSleep,
  };
}
