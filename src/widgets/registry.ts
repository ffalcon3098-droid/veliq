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
    description: "Multi-provider live sessions, approvals, tasks & Edge Panel",
    defaultEnabled: true,
    hasPopover: true,
    priority: 10,
  },
  {
    id: "pico_ai",
    label: "Pico AI Hub",
    description: "Embedded local PicoCode LLM, PicoDocs PDF/Word & PicoVoice Turkish STT/TTS",
    defaultEnabled: true,
    hasPopover: true,
    priority: 12,
  },
  {
    id: "pico_voice",
    label: "PicoVoice Mic & TTS",
    description: "1-click Turkish Whisper dictation (Voice Tasks/Notes) & Piper TTS",
    defaultEnabled: false,
    hasPopover: true,
    priority: 13,
  },
  {
    id: "pico_docs",
    label: "PicoDocs Vault",
    description: "Offline PDF/DOCX search, AI brief, entities table & Word export",
    defaultEnabled: false,
    hasPopover: true,
    priority: 14,
  },
  {
    id: "vibe",
    label: "Deep Vibe Mode",
    description: "Flow timer (25/50/90m), ambient mixer & distraction guard",
    defaultEnabled: false,
    hasPopover: true,
    priority: 15,
  },
  {
    id: "ports",
    label: "Dev Server & Port Radar",
    description: "Live localhost ports, LAN share & guarded kill switch",
    defaultEnabled: false,
    hasPopover: true,
    priority: 18,
  },
  {
    id: "git",
    label: "Git Pulse & WIP Checkpoint",
    description: "Current branch, dirty count & 1-click WIP stash/commit",
    defaultEnabled: false,
    hasPopover: true,
    priority: 19,
  },
  {
    id: "snippets",
    label: "Prompt Vault & Snippets",
    description: "1-click reusable AI prompts & developer commands",
    defaultEnabled: false,
    hasPopover: true,
    priority: 22,
  },
  {
    id: "eyedropper",
    label: "Screen Eyedropper (#HEX)",
    description: "Pick screen pixel colors as #HEX, rgb & Tailwind token",
    defaultEnabled: false,
    hasPopover: true,
    priority: 24,
  },
  {
    id: "logs",
    label: "Live Log Tailer",
    description: "Watch log files for ERROR/WARN & copy trace to clipboard",
    defaultEnabled: false,
    hasPopover: true,
    priority: 26,
  },
  {
    id: "docker",
    label: "Docker Containers",
    description: "Monitor & start/stop/restart local containers",
    defaultEnabled: false,
    hasPopover: true,
    priority: 28,
  },
  {
    id: "controls",
    label: "Connectivity & Power",
    description: "Wi-Fi, Bluetooth & smart Laptop battery / Desktop status",
    defaultEnabled: true,
    hasPopover: true,
    priority: 29,
  },
  {
    id: "system",
    label: "System Telemetry (CPU / RAM)",
    description: "Live CPU, memory, and battery readouts",
    defaultEnabled: true,
    hasPopover: true,
    priority: 30,
  },
  {
    id: "weather",
    label: "Weather (Open-Meteo)",
    description: "Local temperature and conditions",
    defaultEnabled: true,
    hasPopover: true,
    priority: 35,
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
    description: "Compact countdown timer recorded separately from agent work",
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
  {
    id: "ind_net",
    label: "NIC & PLC Radar",
    description: "Active Ethernet/NIC IPv4 & opt-in ICMP/PLC endpoint reachability",
    defaultEnabled: false,
    hasPopover: true,
    priority: 72,
  },
  {
    id: "ind_calc",
    label: "Eng Calc & Pitch Shield",
    description: "Takt/UPH, units, tap drills, pneumatic force & allowlist Pitch Mode",
    defaultEnabled: false,
    hasPopover: true,
    priority: 74,
  },
  {
    id: "mmo_events",
    label: "MMO Events & Watchdog",
    description: "Event/boss countdowns, Zero-Overhead Auto-Sleep & AFK Watchdog",
    defaultEnabled: false,
    hasPopover: true,
    priority: 76,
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
