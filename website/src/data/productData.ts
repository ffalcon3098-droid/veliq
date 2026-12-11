import {
  Activity,
  Bot,
  Cpu,
  FolderOpen,
  Layers3,
  LayoutGrid,
  LockKeyhole,
  Monitor,
  Palette,
  Radio,
  Search,
  Shield,
  Smartphone,
  Sparkles,
  Terminal,
  Wifi,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export const NAV_LINKS = [
  { label: 'Features', href: '/features', sub: 'Desktop shell, Files, Task Manager & Themes' },
  { label: 'Agent Center', href: '/agent-center', sub: 'Local AI & 7 coding CLI providers' },
  { label: 'Companion', href: '/companion', sub: 'HTTPS/WSS phone control & QA Canvas' },
  { label: 'Docs', href: '/docs', sub: 'Shortcuts, Theme JSON & dockctl CLI' },
  { label: 'Changelog', href: '/changelog', sub: 'VELIQ v0.6.4 release notes' },
  { label: 'Privacy', href: '/privacy', sub: '100% local-first architecture' },
] as const;

export const AI_PROVIDERS = [
  { code: 'CC', name: 'Claude Code', config: '~/.claude/settings.json', approval: true },
  { code: 'CX', name: 'Codex CLI', config: '~/.codex/config.toml', approval: false },
  { code: 'CU', name: 'Cursor', config: '~/.cursor/hooks.json', approval: false },
  { code: 'AG', name: 'Antigravity', config: '~/.gemini/config/hooks.json', approval: false },
  { code: 'GM', name: 'Gemini CLI', config: '~/.gemini/settings.json', approval: false },
  { code: 'PC', name: 'PicoCode', config: 'auto (named-pipe bridge)', approval: true },
  { code: 'PS', name: 'PicoStudio', config: 'auto (named-pipe bridge)', approval: true },
] as const;

export interface CapabilityCard {
  Icon: LucideIcon;
  title: string;
  desc: string;
  tags: string[];
  span2?: boolean;
}

export const CORE_CAPABILITIES: CapabilityCard[] = [
  {
    Icon: Palette,
    title: '10 Curated Themes + Automatic 2.5K Wallpapers',
    desc: 'Switch between Tokyo Night, Gruvbox Matte, Catppuccin Mocha, Everforest Deep, Kanagawa Wave, Rosé Pine Moon, Nord Polar, Dracula Nocturne, Solarized Dune, and Sakura Ink. Every click auto-generates a bespoke 2560×1440 wallpaper and syncs Windows 11 DWM accents, terminals, and editors.',
    tags: ['2560×1440 Art', 'Windows DWM Sync', 'Terminal & VS Code', '1-Click Restore'],
    span2: true,
  },
  {
    Icon: Sparkles,
    title: 'Visual Community Theme Studio',
    desc: 'Build or remix any theme with live color pickers, radius & opacity sliders, and 7 procedural wallpaper art styles—or drop a simple 6-line .json into %APPDATA%\\veliq\\themes\\.',
    tags: ['Zero JSON Needed', '1-Click Remix', 'Shareable JSON'],
  },
  {
    Icon: FolderOpen,
    title: 'Multi-Tab Files + Live Inspector',
    desc: 'A fast, keyboard-first file browser with sortable Name/Type/Size/Date columns, real image thumbnails in Grid View, syntax-highlighted code preview, HD lightbox zoom (Space), and safe Recycle Bin delete.',
    tags: ['Live Inspector', 'Grid Thumbnails', 'QuickLook'],
  },
  {
    Icon: Activity,
    title: 'Activity Monitor Task Manager',
    desc: 'Live CPU, RAM, and GPU sparklines right from the Top Bar—with threads & uptime strip, Pause/Live mode, inline process heat bars, dual CPU% + RAM MB columns, and safe 2-step End Task.',
    tags: ['Pause/Live', 'Heat Bars', 'Safe 2-Step Kill'],
  },
  {
    Icon: Search,
    title: 'Start Menu + Instant Calculator',
    desc: 'Native 64×64 crisp app icons, Running Now clickable window pills, category filters, 2-step safe Restart/Shut Down, and a built-in zero-latency math calculator (Enter copies the answer).',
    tags: ['Running Now', 'Instant Math', 'Win Key Hook'],
  },
  {
    Icon: Monitor,
    title: 'Full-Width Waybar + Pure App Dock',
    desc: 'Native Windows AppBar reservation ensures maximized browsers and IDEs never hide beneath your Top Bar. Paired with a floating macOS-grade bottom dock and optional Desktop HUD.',
    tags: ['0px Overlap', 'Fullscreen Auto-Hide', 'Multi-Monitor DPI'],
    span2: true,
  },
  {
    Icon: Layers3,
    title: 'BSP Auto-Tiling, 1–5 Workspaces & Win11 DWM Borders',
    desc: 'Automatic dwindle BSP window tiling with adjustable 0–32px gaps, zero-lag native Win11 DWM themed active borders & titlebars, instant 1–5 workspaces, minimal 30px Waybar + Hide Dock mode, curated winget Dev Stack, and 1-click veliq-dotfiles.json sharing.',
    tags: ['Auto-BSP', '1–5 Workspaces', 'DWM Borders', 'veliq-dotfiles.json'],
  },
];

export const TRUST_PILLARS: { Icon: LucideIcon; title: string; detail: string; meta: string }[] = [
  {
    Icon: LockKeyhole,
    title: '100% Local-First Architecture',
    detail: 'All settings, themes, SQLite notes, and agent hooks stay on your machine. No account, no cloud database, no subscription.',
    meta: 'Zero telemetry',
  },
  {
    Icon: Shield,
    title: 'Audited & Reversible by Design',
    detail: 'Every Windows accent, wallpaper, folder icon, and HKCU tweak writes a clean backup first so Restore Windows returns everything in one click.',
    meta: '1-click restore',
  },
  {
    Icon: Cpu,
    title: 'Native Rust & Tauri v2',
    detail: 'Built directly on Win32 APIs and WebView2—tiny ~11 MB installer, minimal idle footprint, and instant fullscreen game detection.',
    meta: '~11 MB native',
  },
  {
    Icon: Radio,
    title: 'Signed Minisign Auto-Updater',
    detail: 'Every release from veliq-releases is cryptographically verified against VELIQ’s embedded Minisign public key before installing.',
    meta: 'Verified updates',
  },
];

export const SHORTCUT_GROUPS = [
  {
    title: 'Tiling, Workspaces & Launcher',
    items: [
      ['Win + Alt + 1..5', 'Switch instant Workspace 1–5 (Shift to move window)'],
      ['Win + Alt + T / F / Z', 'Toggle Auto-BSP Tiling / Float window / Monocle'],
      ['Win + Alt + [ / ] · S', 'Resize Master split (±5%) · Swap with Master'],
      ['Win + Alt + ←↑↓→', 'Directional focus (Shift to swap panes)'],
      ['Win + Alt + Enter / Q', 'Launch Terminal / Close active window'],
    ],
  },
  {
    title: 'Files + Live Inspector',
    items: [
      ['↑ / ↓', 'Select file and live-preview code or images'],
      ['Space', 'Open / close HD Image Lightbox'],
      ['Enter / Backspace', 'Open folder or file / Go up'],
      ['Ctrl + T', 'Open a new file browser tab'],
      ['F2 / Del / Ctrl+C/X/V', 'Rename, Recycle Bin, Copy/Cut/Paste'],
    ],
  },
] as const;

export const DOCKCTL_EXAMPLES = [
  {
    cmd: 'dockctl status',
    label: 'Named-pipe health check',
    output: `$ dockctl status\n{"ok":true,"pipe":"\\\\.\\pipe\\veliq-agent-events","sessions":3,"pendingApprovals":0}`,
  },
  {
    cmd: 'dockctl emit',
    label: 'AI CLI approval hook',
    output: `$ dockctl emit --provider claude-code --event PermissionRequest \\\n    --workspace C:\\Projects\\veliq --task "Run cargo test"\n{"hookSpecificOutput":{"decision":{"behavior":"allow"}}}`,
  },
  {
    cmd: 'dockctl mcp',
    label: 'Local stdio MCP server',
    output: `$ dockctl mcp\n{"jsonrpc":"2.0","id":1,"result":{"serverInfo":{"name":"veliq-agent-mcp","version":"0.5.0"}}}`,
  },
] as const;

export const DOWNLOAD_ARTIFACTS = {
  version: '0.6.4',
  edition: 'v0.6.4 Stability Hotfix + Real Demo',
  exe: {
    label: 'VELIQ v0.6.4 for Windows (NSIS Setup)',
    filename: 'veliq_0.6.4_x64-setup.exe',
    size: '11.36 MB',
    url: '/downloads/veliq_0.6.4_x64-setup.exe',
    sha256: 'c087a2495117abfaefec2e3b2883c318c8801e7ce88835af542b392971b73a5c',
  },
  msi: {
    label: 'VELIQ v0.6.4 for Windows (MSI Installer)',
    filename: 'veliq_0.6.4_x64_en-US.msi',
    size: '11.50 MB',
    url: '/downloads/veliq_0.6.4_x64_en-US.msi',
    sha256: 'df2ff4e4a9e318d440b63265aeb0df2d43323154a1134684c98a806af2bb94e6',
  },
  updaterRepo:
    'https://github.com/ffalcon3098-droid/veliq-releases/releases/latest/download/latest.json',
} as const;

export const EXTRA_MODULES: { Icon: LucideIcon; name: string; desc: string }[] = [
  { Icon: Bot, name: 'Pico AI & Agent Center', desc: 'Local LLM chat, 7 coding CLI hooks, and inline Allow/Deny approvals in the Top Bar.' },
  { Icon: Smartphone, name: 'LAN Companion (HTTPS/WSS)', desc: 'Pair any phone or tablet over local Wi-Fi for remote approvals, macros, and QA Canvas.' },
  { Icon: Wifi, name: 'Control Center & Power Suite', desc: 'Battery health, 80% Charge Guard, Caffeine keep-awake, Night Light, and per-app audio mixer.' },
  { Icon: Terminal, name: 'Dev Widgets & dockctl CLI', desc: 'Port Radar, Git Pulse, RAM-only Clipboard History with #HEX swatches, Calendar, and Deep Vibe.' },
  { Icon: LayoutGrid, name: 'Spatial Workspaces', desc: 'Capture multi-window layouts and scroll the Top Bar to switch Windows Virtual Desktops.' },
];
