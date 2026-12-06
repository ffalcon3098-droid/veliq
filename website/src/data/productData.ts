import {
  Activity,
  AudioLines,
  Bot,
  Boxes,
  CheckCircle2,
  Clock3,
  Code2,
  Command,
  FileWarning,
  Focus,
  FolderKanban,
  GitBranch,
  Github,
  Globe2,
  Layers3,
  LayoutGrid,
  LockKeyhole,
  Monitor,
  Network,
  Pipette,
  Radio,
  Shield,
  Smartphone,
  Sparkles,
  StickyNote,
  Sun,
  Terminal,
  Wifi,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export const NAV_LINKS = [
  { label: 'Features', href: '/features', sub: '4 architectures, Desks & 15 widgets' },
  { label: 'Agent Center', href: '/agent-center', sub: 'Pico AI, Agents, Work, Flows & Link' },
  { label: 'Companion', href: '/companion', sub: 'HTTPS/WSS phone UI & QA Canvas' },
  { label: 'Documentation', href: '/docs', sub: 'Shortcuts, dockctl & hook setup' },
  { label: 'Changelog', href: '/changelog', sub: 'Quarz v4 (0.4.0) Dual-Surface release' },
  { label: 'Privacy', href: '/privacy', sub: 'Local-first SQLite & named pipe' },
] as const;

export const AI_PROVIDERS = [
  { code: 'CC', name: 'Claude Code', tone: 'violet', config: '~/.claude/settings.json', approval: true },
  { code: 'CX', name: 'Codex CLI', tone: 'cyan', config: '~/.codex/config.toml', approval: false },
  { code: 'CU', name: 'Cursor', tone: 'blue', config: '~/.cursor/hooks.json', approval: false },
  { code: 'AG', name: 'Antigravity', tone: 'orange', config: '~/.gemini/config/hooks.json', approval: false },
  { code: 'GM', name: 'Gemini CLI', tone: 'green', config: '~/.gemini/settings.json', approval: false },
  { code: 'PC', name: 'PicoCode', tone: 'violet', config: 'auto (VELIQ pipe bridge)', approval: true },
  { code: 'PS', name: 'PicoStudio', tone: 'cyan', config: 'auto (VELIQ pipe bridge)', approval: true },
] as const;

export const INTEGRATION_LOGOS: { name: string; Icon: LucideIcon }[] = [
  { name: 'Claude Code', Icon: Sparkles },
  { name: 'GitHub', Icon: Github },
  { name: 'Cursor', Icon: Code2 },
  { name: 'Codex CLI', Icon: Terminal },
  { name: 'Gemini CLI', Icon: Bot },
  { name: 'Antigravity', Icon: Layers3 },
  { name: 'Docker', Icon: Boxes },
];

export interface DockArchitectureSpec {
  id: 'split-islands' | 'monolith-hud' | 'kinetic-shelf' | 'editorial-mono';
  name: string;
  tagline: string;
  description: string;
  zones: string;
  chrome: string;
  bestFor: string;
  previewBg: string;
}

export const DOCK_ARCHITECTURES: DockArchitectureSpec[] = [
  {
    id: 'split-islands',
    name: 'Split Islands',
    tagline: 'Separated floating glass clusters',
    description:
      'Breaks Start + Apps, AI Agents, and Widgets + Clock into distinct breathing pills so every zone stays scannable at a glance.',
    zones: 'Left · Center · Right islands',
    chrome: 'Multi-pill translucent glass',
    bestFor: 'Ultrawide & multi-zone separation',
    previewBg: 'linear-gradient(135deg, #ebe3d8 0%, #dcd2e8 100%)',
  },
  {
    id: 'monolith-hud',
    name: 'Monolith HUD',
    tagline: 'Precision dark telemetry blade',
    description:
      'Compact architectural HUD rail with crisp 1px borders, monospace telemetry readouts, and zero visual fluff.',
    zones: 'Unified precision rail',
    chrome: 'Smoked obsidian & hairline frame',
    bestFor: 'High-contrast coding & dark desktops',
    previewBg: 'linear-gradient(135deg, #1b192b 0%, #2a2442 100%)',
  },
  {
    id: 'kinetic-shelf',
    name: 'Kinetic Shelf',
    tagline: 'Tactile raised surface with active lift',
    description:
      'Soft chamfered dock shelf with responsive hover spring, luminous active indicators, and smooth approval ribbon expansion.',
    zones: 'Centered or balanced shelf',
    chrome: 'Satin depth & soft elevation',
    bestFor: 'Tactile app switching & Deep Vibe',
    previewBg: 'linear-gradient(135deg, #e5dce9 0%, #d2dce9 100%)',
  },
  {
    id: 'editorial-mono',
    name: 'Editorial Mono',
    tagline: 'Warm parchment hairline typography',
    description:
      'Low-glare Atelier bar tuned for daylight clarity—pairing subtle paper contrast, muted ink labels, and Wallpaper Accent highlights.',
    zones: 'Balanced 3-zone editorial bar',
    chrome: 'Warm vellum matte surface',
    bestFor: 'Daylight focus & Parchment/Timeline',
    previewBg: 'linear-gradient(135deg, #f6f1e7 0%, #e7dfd4 100%)',
  },
];

export interface ShowcaseTabSpec {
  id: 'dock' | 'layouts' | 'agents' | 'companion';
  label: string;
  title: string;
  copy: string;
  points: { Icon: LucideIcon; name: string; desc: string }[];
}

export const SHOWCASE_TABS: ShowcaseTabSpec[] = [
  {
    id: 'dock',
    label: 'Dual-Surface',
    title: 'Centered Floating Top Bar + Pure Bottom App Dock',
    copy: 'Information lives calmly at the top center; actions and apps stay uncluttered in a pure macOS-grade dock below—with zero-latency fullscreen hiding for games and video.',
    points: [
      { Icon: LayoutGrid, name: 'Pure App Dock + Downloads Stack', desc: 'Pinned | Running separation, 4px → 14px active indicator, Middle-Click new windows, and a 1-click Downloads Stack.' },
      { Icon: Layers3, name: 'Drag-Off Unpin & File Drop', desc: 'Pull pinned icons off the dock to unpin, or drop files from Explorer onto any app icon to open immediately.' },
      { Icon: Shield, name: 'Zero-Latency Fullscreen Hide', desc: 'Both Top Bar and Dock hide instantly on fullscreen games or videos and restore without stealing focus.' },
      { Icon: Monitor, name: 'Multi-Monitor & Cross-DPI Precision', desc: 'Exact per-monitor geometry at 100%–150% DPI with native AppBar workspace reservation.' },
    ],
  },
  {
    id: 'layouts',
    label: 'Workspaces & HUD',
    title: 'Modern Workspaces & Live CPU / RAM / GPU Monitor',
    copy: 'Scroll the Top Bar to switch Windows Virtual Desktops, save visual 2-column Workspaces, and track live CPU, RAM & GPU load with green/amber/red status grading and sparklines.',
    points: [
      { Icon: Command, name: 'Visual Workspace Cards', desc: 'Capture open windows into named spaces with wireframe layout previews and 1-click snapshot updates.' },
      { Icon: FolderKanban, name: 'Windows Virtual Desktops', desc: 'Scroll the Top Bar Workspaces pill or click Prev / Overview / Next to glide across desktops.' },
      { Icon: Focus, name: 'Universal CPU · RAM · GPU Monitor', desc: 'Non-blocking AMD, Intel & NVIDIA GPU + VRAM telemetry with live sparklines and Top Processes.' },
      { Icon: AudioLines, name: 'Spotlight Command Palette', desc: 'Press Alt+Space for instant math (145*12), quick tasks (t: ...), app switching & Lock/Sleep actions.' },
    ],
  },
  {
    id: 'agents',
    label: 'Calendar, Notes & AI',
    title: 'Full Monthly Calendar, Notes & Inline AI Approvals',
    copy: 'Schedule day-linked tasks on an editorial monthly calendar, launch Deep Vibe focus directly from any To-Do, and approve Claude Code, Cursor & Codex tool calls right in the Top Bar.',
    points: [
      { Icon: Sparkles, name: '1-Click Task → Deep Vibe', desc: 'Start a 25/50/90m focus sprint from any open task—progress and controls morph cleanly into the Top Bar.' },
      { Icon: Network, name: 'Day-Linked Monthly Calendar', desc: 'Browse months, spot scheduled days via subtle 3px dots, and add tasks directly to any date.' },
      { Icon: PlugIconFallback(), name: 'Inline AI Agent Approvals', desc: 'Allow or Deny coding agent actions from the Dynamic Island pill without breaking flow.' },
      { Icon: LockKeyhole, name: '100% Local-First Privacy', desc: 'SQLite storage and local named pipes—no cloud account, no telemetry, no subscription.' },
    ],
  },
  {
    id: 'companion',
    label: 'Control Center',
    title: 'Unified Obsidian Control Center & Live Media',
    copy: 'Every popover shares one calm, monochrome obsidian glass language—from Wi-Fi, Bluetooth, Volume & Brightness sliders to hover-expanded Now Playing controls.',
    points: [
      { Icon: Smartphone, name: 'Sleek Monochrome Control Center', desc: 'Frosted obsidian volume & brightness sliders, Wi-Fi/BT toggles, and per-app audio mixer.' },
      { Icon: Layers3, name: 'Live Media Island', desc: 'Album art, subtle 3-bar waveform, and hover-revealed Prev / Play-Pause / Next controls in the Top Bar.' },
      { Icon: Wifi, name: 'Silent Pill Notifications', desc: 'Subtle 3-second Top Bar status toasts when AI agents finish tasks or focus sprints complete.' },
      { Icon: Radio, name: 'Signed Tauri v2 Updates', desc: 'Lightweight 10.4 MB native Windows installer with Minisign-verified automatic updates.' },
    ],
  },
];

function PlugIconFallback(): LucideIcon {
  return Terminal;
}

export const DESK_DEMO_PRESETS = [
  {
    id: 'resume',
    slot: '0',
    name: 'Last State',
    theme: 'Atelier Timeline',
    widgets: 'Last-State Snapshot',
    windows: [
      { label: 'Previous Session Restored', left: '6%', top: '12%', width: '54%', height: '76%', focus: true },
      { label: 'Terminal · Last Active', left: '63%', top: '12%', width: '31%', height: '76%', focus: false },
      { label: 'Notes · Scratchpad', left: '63%', top: '58%', width: '0%', height: '0%', focus: false, hidden: true },
    ],
  },
  {
    id: 'dev',
    slot: '1',
    name: 'Coding',
    theme: 'Editorial Mono · Split',
    widgets: 'Agents · Git · Ports',
    windows: [
      { label: 'VS Code — veliq', left: '4%', top: '14%', width: '56%', height: '76%', focus: true },
      { label: 'Terminal — cargo test', left: '63%', top: '14%', width: '33%', height: '38%', focus: false },
      { label: 'Browser — localhost:1420', left: '63%', top: '56%', width: '33%', height: '34%', focus: false },
    ],
  },
  {
    id: 'focus',
    slot: '2',
    name: 'Deep Focus',
    theme: 'Kinetic Shelf · Vibe',
    widgets: 'Vibe 50m · Lo-Fi',
    windows: [
      { label: 'Editor — Clean Desk Focus', left: '8%', top: '10%', width: '84%', height: '80%', focus: true },
      { label: 'Hidden Terminal', left: '72%', top: '14%', width: '0%', height: '0%', focus: false, hidden: true },
      { label: 'Hidden Browser', left: '72%', top: '56%', width: '0%', height: '0%', focus: false, hidden: true },
    ],
  },
  {
    id: 'research',
    slot: '3',
    name: 'Research',
    theme: 'Parchment · Center Apps',
    widgets: 'Notes · Snippets',
    windows: [
      { label: 'Docs & RFCs', left: '4%', top: '12%', width: '48%', height: '78%', focus: true },
      { label: 'Notes & Diagrams', left: '55%', top: '12%', width: '41%', height: '78%', focus: false },
      { label: 'Hidden Preview', left: '55%', top: '56%', width: '0%', height: '0%', focus: false, hidden: true },
    ],
  },
] as const;

export type WidgetCategory = 'all' | 'devops' | 'craft' | 'system';

export interface BentoWidgetSpec {
  id: string;
  name: string;
  category: Exclude<WidgetCategory, 'all'>;
  Icon: LucideIcon;
  summary: string;
  previewBadge: string;
  previewDetail: string;
  actions: string[];
}

export const BENTO_WIDGETS: BentoWidgetSpec[] = [
  {
    id: 'ports',
    name: 'Dev Server & Port Radar',
    category: 'devops',
    Icon: Network,
    summary: 'Inspect listening localhost servers, copy LAN URLs, or stop stray processes safely.',
    previewBadge: ':1420 vite · :3000 node',
    previewDetail: 'LAN URL 192.168.1.42:1420 ready · PID 4120 listening',
    actions: ['Open', 'Copy LAN', 'Stop'],
  },
  {
    id: 'git',
    name: 'Git Pulse & WIP Checkpoint',
    category: 'devops',
    Icon: GitBranch,
    summary: 'Track active branch, ahead/behind status, dirty file count, and save 1-click WIP commits.',
    previewBadge: 'feature/workspace · 2 dirty',
    previewDetail: '+1 ahead · Last commit: Tidy workspace controls',
    actions: ['WIP Checkpoint', 'Open Repo'],
  },
  {
    id: 'docker',
    name: 'Docker Containers',
    category: 'devops',
    Icon: Boxes,
    summary: 'See running vs. stopped local containers and start, stop, or restart directly from the dock.',
    previewBadge: '2 / 3 running',
    previewDetail: 'postgres-dev (up 2h) · redis-cache (up 2h)',
    actions: ['Restart', 'Stop'],
  },
  {
    id: 'logs',
    name: 'Live Log Tailer',
    category: 'devops',
    Icon: FileWarning,
    summary: 'Watch project log files for ERROR and WARN counts and copy stack traces in one click.',
    previewBadge: '0 ERROR · 2 WARN',
    previewDetail: '[WARN] Port 3001 retry succeeded in 18ms',
    actions: ['Copy Trace', 'Tail File'],
  },
  {
    id: 'github',
    name: 'GitHub Activity',
    category: 'devops',
    Icon: Github,
    summary: 'Optional recent commits, pull requests, and GitHub Actions workflow status via local token.',
    previewBadge: 'CI Passing · 3 recent',
    previewDetail: 'veliq-website #42 · Build & prerender passed',
    actions: ['View Runs', 'Refresh'],
  },
  {
    id: 'agents',
    name: 'AI Agent Center',
    category: 'craft',
    Icon: Bot,
    summary: 'Multi-provider lifecycle badges across Claude Code, Codex CLI, Cursor, Antigravity & Gemini CLI.',
    previewBadge: '4 Working · 1 Approval',
    previewDetail: 'Claude Code awaiting tool decision on cargo test',
    actions: ['Allow / Deny', 'Focus IDE'],
  },
  {
    id: 'vibe',
    name: 'Deep Vibe + Ambient Audio',
    category: 'craft',
    Icon: Focus,
    summary: '25/50/90m focus sprint timer with zero-dependency Web Audio Lo-Fi, Rain, Cafe & Brown noise.',
    previewBadge: '50:00 · Lo-Fi + Rain',
    previewDetail: 'Distraction guard active · non-active windows minimized',
    actions: ['Lo-Fi', 'Rain', 'Cafe'],
  },
  {
    id: 'eyedropper',
    name: 'Screen Eyedropper (#HEX)',
    category: 'craft',
    Icon: Pipette,
    summary: 'Sample any pixel on your Windows screen as #HEX, rgb(), and nearest Tailwind color token.',
    previewBadge: '#2D94A2 · cyan-700',
    previewDetail: 'rgb(45, 148, 162) · copied to clipboard history',
    actions: ['Copy #HEX', 'Copy Tailwind'],
  },
  {
    id: 'snippets',
    name: 'Prompt Vault & Snippets',
    category: 'craft',
    Icon: Sparkles,
    summary: 'Store reusable AI review prompts and shell commands ready to copy in a single click.',
    previewBadge: '6 prompts saved',
    previewDetail: '“Audit diff for edge cases, race conditions & a11y”',
    actions: ['Copy Prompt', 'New Snippet'],
  },
  {
    id: 'pomodoro',
    name: 'Focus Timer (Pomodoro)',
    category: 'craft',
    Icon: Clock3,
    summary: 'Compact standalone sprint countdown tracked separately from active AI agent sessions.',
    previewBadge: '25:00 ready',
    previewDetail: 'Keyboard toggle · dock pill countdown badge',
    actions: ['Start 25m', 'Reset'],
  },
  {
    id: 'notes',
    name: 'Quick Notes',
    category: 'craft',
    Icon: StickyNote,
    summary: 'Persistent local scratchpad and quick checklist anchored inside your dock.',
    previewBadge: '3 open items',
    previewDetail: 'Verify 150% DPI dock padding on secondary monitor',
    actions: ['Add Note', 'Toggle Done'],
  },
  {
    id: 'system',
    name: 'System Telemetry (CPU / RAM)',
    category: 'system',
    Icon: Activity,
    summary: 'Live CPU load, memory pressure, and laptop battery readouts right inside the utility cluster.',
    previewBadge: 'CPU 14% · RAM 42%',
    previewDetail: 'Battery 88% (AC) · 125% DPI primary display',
    actions: ['Inspect', 'Pin Readout'],
  },
  {
    id: 'controls',
    name: 'Connectivity & Power',
    category: 'system',
    Icon: Wifi,
    summary: 'Quick Wi-Fi, Bluetooth, and smart Laptop battery / Desktop power status toggles.',
    previewBadge: 'Wi-Fi · BT On',
    previewDetail: 'Local LAN 192.168.1.42 · Companion ready',
    actions: ['Wi-Fi', 'Bluetooth'],
  },
  {
    id: 'media',
    name: 'Media Controls',
    category: 'system',
    Icon: AudioLines,
    summary: 'Inline play, pause, next, and previous track controls via native Windows Media Session.',
    previewBadge: 'Now Playing · Lo-Fi',
    previewDetail: 'Inline bar transport without opening player windows',
    actions: ['Prev', 'Play / Pause', 'Next'],
  },
  {
    id: 'weather',
    name: 'Weather (Open-Meteo)',
    category: 'system',
    Icon: Sun,
    summary: 'Optional city temperature, apparent feel, and wind speed fetched directly from Open-Meteo.',
    previewBadge: '18°C · Clear Sky',
    previewDetail: 'Feels like 17°C · Wind 9 km/h · opt-in only',
    actions: ['Set City', 'Refresh'],
  },
];

export const ATELIER_SWATCHES = ['#6C6396', '#2D94A2', '#B06E54', '#3F7D58', '#8A5A7B'] as const;

export const LANG_DEMO_SAMPLES = {
  en: { code: 'EN', editDock: 'Edit Dock', resume: 'Last State', agents: 'Agent Center' },
  tr: { code: 'TR', editDock: "Dock'u Düzenle", resume: 'Son Durum', agents: 'Ajan Merkezi' },
  es: { code: 'ES', editDock: 'Editar Dock', resume: 'Último Estado', agents: 'Centro de Agentes' },
  de: { code: 'DE', editDock: 'Dock bearbeiten', resume: 'Letzter Stand', agents: 'Agenten-Zentrale' },
} as const;

export const DOCKCTL_EXAMPLES = [
  {
    cmd: 'dockctl fetch',
    label: 'Atelier status card',
    output: `╭──────────────────────────────────────────────╮
│  veliq. Atelier Status Card                  │
├──────────────────────────────────────────────┤
│  Host     : ATLAS-WORKSTATION                │
│  Daemon   : online (named pipe)              │
│  Surface  : timeline (parchment)             │
│  Dock     : editorial-mono                   │
│  Accent   : #2D94A2 (wallpaper)              │
│  Language : en                               │
│  Tasks    : 3                                │
╰──────────────────────────────────────────────╯`,
  },
  {
    cmd: 'dockctl emit',
    label: 'Hook event bridge',
    output: `$ dockctl emit --provider claude-code --event PermissionRequest \\
    --workspace C:\\Projects\\veliq --task "Run cargo test"

{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}`,
  },
  {
    cmd: 'dockctl mcp',
    label: 'Stdio MCP server',
    output: `$ dockctl mcp
{"jsonrpc":"2.0","id":1,"result":{"serverInfo":{"name":"veliq-agent-mcp","version":"0.3.7"}}}
// Exposes local workspace tasks, agent snapshots & approval bridge over stdio`,
  },
  {
    cmd: 'dockctl status',
    label: 'Named-pipe health check',
    output: `$ dockctl status
{"ok":true,"pipe":"\\\\.\\pipe\\veliq-agent-events","sessions":4,"pendingApprovals":1}`,
  },
] as const;

export const DOWNLOAD_ARTIFACTS = {
  version: '0.4.5',
  edition: 'Quarz v4.5',
  exe: {
    label: 'VELIQ · Quarz v4.5 for Windows (NSIS Setup)',
    filename: 'veliq_0.4.5_x64-setup.exe',
    size: '10.59 MB',
    url: '/downloads/veliq_0.4.5_x64-setup.exe',
    sha256: '61d2f7424bb96c183ccb8c9c270c59ce471af8d541b9fca8adc9b95e90873d93',
  },
  msi: {
    label: 'VELIQ · Quarz v4.5 for Windows (MSI Installer)',
    filename: 'veliq_0.4.5_x64_en-US.msi',
    size: '10.73 MB',
    url: '/downloads/veliq_0.4.5_x64_en-US.msi',
    sha256: '7c9cae3e35c9e1311d77c06a09b65b35eb6f701eb138770757b52d2643c7c10a',
  },
  updaterRepo: 'https://github.com/ffalcon3098-droid/veliq-releases/releases/latest/download/latest.json',
} as const;

export const TRUST_PILLARS: { Icon: LucideIcon; title: string; detail: string; meta: string }[] = [
  {
    Icon: LockKeyhole,
    title: 'Local SQLite & Named Pipe',
    detail: 'Agent sessions, project tasks, approvals, and audit trails stay inside your Windows AppData SQLite store over \\\\.\\pipe\\veliq-agent-events.',
    meta: 'Zero cloud database',
  },
  {
    Icon: Shield,
    title: 'Windows Credential Guard',
    detail: 'Optional tokens (such as GitHub PAT) are stored via native Windows Credential Manager (CredWriteW) rather than plaintext config.',
    meta: 'OS-backed secrets',
  },
  {
    Icon: Wifi,
    title: 'Local TLS + Single-Use Tickets',
    detail: 'LAN Companion runs on your Wi-Fi over self-signed HTTPS/WSS with explicit desktop pairing confirmation and short-lived WebSocket tickets.',
    meta: 'No external relay',
  },
  {
    Icon: CheckCircle2,
    title: 'Signed Tauri v2 Auto-Updater',
    detail: 'Every update published to veliq-releases is cryptographically verified against VELIQ’s Minisign public key before installation.',
    meta: 'Verified releases',
  },
];
