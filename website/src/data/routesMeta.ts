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
    title: 'VELIQ — Windows Dock, Macro Ring & Vibe Agent Center',
    description:
      'A free, local-first Windows dock with 4 architectures, 3-zone Edit Dock, orbital Macro Ring (0–8), live AI Approval Ribbon, 15 developer widgets, and LAN Companion.',
    breadcrumb: 'Home',
  },
  '/features': {
    path: '/features',
    title: 'Features — 4 Dock Architectures, 15 Widgets & Atelier Studio | VELIQ',
    description:
      'Compare Split Islands, Monolith HUD, Kinetic Shelf, and Editorial Mono, explore 15 developer widgets, Taskbar Replacement with crash recovery, and Atelier Studio.',
    breadcrumb: 'Features',
  },
  '/agent-center': {
    path: '/agent-center',
    title: 'Vibe Agent Center — Monitor AI CLIs, Approvals & Dev Ports | VELIQ',
    description:
      'Streamlined Vibe, Workspace, and Connect tabs with inline Allow/Deny Approval Ribbon, Deep Vibe Focus, Dev Port Radar, and dockctl CLI/MCP integration.',
    breadcrumb: 'Agent Center',
  },
  '/companion': {
    path: '/companion',
    title: 'VELIQ Companion — Mobile Triage, Macros & QA Canvas | VELIQ',
    description:
      'Pair any phone or tablet over HTTPS/WSS on local Wi-Fi. Approve agent tools, run safe macros, annotate screenshots with QA Canvas, and offload dock widgets.',
    breadcrumb: 'Companion',
  },
  '/download': {
    path: '/download',
    title: 'Download VELIQ v0.2.0 for Windows',
    description:
      'Download the official VELIQ v0.2.0 Windows 10 & 11 installer (.exe and .msi) with SHA-256 verification and signed Tauri v2 auto-updates.',
    breadcrumb: 'Download',
  },
  '/docs': {
    path: '/docs',
    title: 'Documentation — Shortcuts, Edit Dock, dockctl & Hooks | VELIQ',
    description:
      'Windows installation, 3-zone Edit Dock, Macro Ring shortcuts, Atelier Timeline, AI CLI hooks, dockctl commands, and LAN Companion pairing.',
    breadcrumb: 'Documentation',
  },
  '/changelog': {
    path: '/changelog',
    title: 'Changelog — VELIQ',
    description: 'Official VELIQ product release notes and Atelier milestones.',
    breadcrumb: 'Changelog',
  },
  '/privacy': {
    path: '/privacy',
    title: 'Privacy — VELIQ',
    description: 'Learn how VELIQ’s local-first desktop app and companion handle workspace data.',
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
