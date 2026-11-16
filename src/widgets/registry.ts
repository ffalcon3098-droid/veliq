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
    description: "Multi-provider live sessions, approvals, tasks & hooks",
    defaultEnabled: true,
    hasPopover: true,
    priority: 10,
  },
  {
    id: "system",
    label: "System Telemetry (CPU / RAM)",
    description: "Live CPU, memory, and battery readouts",
    defaultEnabled: true,
    hasPopover: true,
    priority: 20,
  },
  {
    id: "weather",
    label: "Weather (Open-Meteo)",
    description: "Local temperature and conditions",
    defaultEnabled: true,
    hasPopover: true,
    priority: 30,
  },
  {
    id: "github",
    label: "GitHub Activity",
    description: "Recent commits, PRs, and repository events",
    defaultEnabled: false,
    hasPopover: true,
    priority: 40,
  },
  {
    id: "media",
    label: "Media Controls",
    description: "Play, pause, next, and previous track",
    defaultEnabled: true,
    hasPopover: false,
    priority: 50,
  },
  {
    id: "pomodoro",
    label: "Focus Timer (Pomodoro)",
    description: "25/50/90 min flow timer recorded separately from agent work",
    defaultEnabled: true,
    hasPopover: true,
    priority: 60,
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
