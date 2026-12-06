export interface WidgetDefinition {
  id: string;
  label: string;
  description: string;
  defaultEnabled: boolean;
  hasPopover: boolean;
  priority: number;
}

export const WIDGET_REGISTRY: WidgetDefinition[] = [
  {
    id: "agents",
    label: "AI Agent Center",
    description: "Live AI sessions, inline approvals, tasks & Edge Panel",
    defaultEnabled: true,
    hasPopover: true,
    priority: 10,
  },
  {
    id: "controls",
    label: "Control Center",
    description: "Wi-Fi, Bluetooth, Volume, Brightness & power status",
    defaultEnabled: true,
    hasPopover: true,
    priority: 20,
  },
  {
    id: "media",
    label: "Media Controls",
    description: "Now playing indicator with play, pause, next & previous",
    defaultEnabled: true,
    hasPopover: true,
    priority: 30,
  },
  {
    id: "system",
    label: "System Telemetry",
    description: "Live CPU, memory, and battery readouts",
    defaultEnabled: true,
    hasPopover: true,
    priority: 40,
  },
  {
    id: "weather",
    label: "Weather",
    description: "Local temperature and conditions (Open-Meteo)",
    defaultEnabled: true,
    hasPopover: true,
    priority: 50,
  },
  {
    id: "vibe",
    label: "Deep Vibe Focus",
    description: "Focus timer (25/50/90m), ambient audio & distraction guard",
    defaultEnabled: true,
    hasPopover: true,
    priority: 60,
  },
  {
    id: "pomodoro",
    label: "Pomodoro Timer",
    description: "Compact focus countdown timer",
    defaultEnabled: false,
    hasPopover: true,
    priority: 65,
  },
  {
    id: "notes",
    label: "Quick Notes",
    description: "Persistent scratchpad and checklist",
    defaultEnabled: true,
    hasPopover: true,
    priority: 70,
  },
];

export interface PartitionedWidgets {
  inlineIds: string[];
  overflowDefs: WidgetDefinition[];
}

/**
 * Splits enabled widgets in user-configured order so custom widget ordering in Edit Dock
 * is preserved while keeping compact docks within `maxInline`.
 */
export function partitionEnabledWidgets(
  enabledIds: string[],
  maxInline = 7
): PartitionedWidgets {
  const byId = new Map(WIDGET_REGISTRY.map((w) => [w.id, w]));
  const seen = new Set<string>();
  const ordered: WidgetDefinition[] = [];
  for (const id of enabledIds) {
    const def = byId.get(id);
    if (def && !seen.has(id)) {
      seen.add(id);
      ordered.push(def);
    }
  }
  const inline = ordered.slice(0, maxInline).map((w) => w.id);
  const overflow = ordered.slice(maxInline).filter((w) => w.hasPopover);
  return { inlineIds: inline, overflowDefs: overflow };
}
