export interface RouteMeta {
  path: string;
  title: string;
  description: string;
  breadcrumb: string;
  noindex?: boolean;
}

export const ROUTES_META: Record<string, RouteMeta> = {
  '/': {
    path: '/',
    title: 'VELIQ — Calm, Customizable Desktop Shell for Windows 11',
    description:
      'Transform Windows 10 & 11 with a full-width Top Bar, pure App Dock, 10 curated themes with automatic 2.5K wallpapers, Visual Theme Studio, Live Files Inspector, and Activity Monitor.',
    breadcrumb: 'Home',
  },
  '/features': {
    path: '/features',
    title: 'Features — BSP Tiling, Workspaces, Themes & Desktop Shell | VELIQ',
    description:
      'Explore VELIQ v0.6: BSP auto-tiling, Win11 DWM active borders, 1–5 workspaces, minimal 30px Waybar, 10 curated themes with 2.5K auto-wallpapers, Dev Stack installer, and shareable dotfiles.',
    breadcrumb: 'Features',
  },
  '/agent-center': {
    path: '/agent-center',
    title: 'Agent Center — Local AI & 7 Coding CLI Providers | VELIQ',
    description:
      'Connect Claude Code, Codex CLI, Cursor, Antigravity, Gemini CLI, PicoCode, and PicoStudio with inline Allow/Deny Top Bar approvals and local named-pipe privacy.',
    breadcrumb: 'Agent Center',
  },
  '/companion': {
    path: '/companion',
    title: 'LAN Companion — Local HTTPS/WSS Phone Control | VELIQ',
    description:
      'Pair any phone or tablet on local Wi-Fi over self-signed HTTPS/WSS for AI agent approvals, macros, and QA Canvas annotations.',
    breadcrumb: 'Companion',
  },
  '/download': {
    path: '/download',
    title: 'Download VELIQ v0.6.2 for Windows',
    description:
      'Download VELIQ v0.6.2 for Windows 10 & 11 (.exe, .msi, or 1-line PowerShell install) with SHA-256 verification and signed Minisign auto-updates.',
    breadcrumb: 'Download',
  },
  '/docs': {
    path: '/docs',
    title: 'Documentation — Community Themes, Shortcuts & dockctl | VELIQ',
    description:
      'Create 6-line community themes, customize 2.5K wallpapers, master window tiling & Files QuickLook shortcuts, and integrate dockctl CLI hooks.',
    breadcrumb: 'Documentation',
  },
  '/changelog': {
    path: '/changelog',
    title: 'Changelog — VELIQ v0.6.2 Release Notes',
    description:
      'Official VELIQ release notes including v0.6.2 Displays Panel (Res/Hz/Rotate), 2-Tab Task Manager, Finder-grade Files with context menu, AI CLI & Swarm Dev Layouts, Offline WinRT OCR, MP4 Recorder, Audio Mixer, Hibernate & Minimal Screensaver.',
    breadcrumb: 'Changelog',
  },
  '/privacy': {
    path: '/privacy',
    title: 'Privacy & Security — 100% Local-First Windows Shell | VELIQ',
    description:
      'Learn how VELIQ keeps settings, SQLite state, credentials, and reversible Windows customizations 100% local on your machine.',
    breadcrumb: 'Privacy',
  },
};

export const NOT_FOUND_META: RouteMeta = {
  path: '/404',
  title: 'Page Not Found — VELIQ',
  description: 'The requested VELIQ page could not be found.',
  breadcrumb: 'Not Found',
  noindex: true,
};

export function getRouteMeta(pathname: string): { meta: RouteMeta; matched: boolean } {
  const normalized = pathname.replace(/\/$/, '') || '/';
  const exact = ROUTES_META[normalized];
  if (exact) return { meta: exact, matched: true };
  return { meta: NOT_FOUND_META, matched: false };
}
