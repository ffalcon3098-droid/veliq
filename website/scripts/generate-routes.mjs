import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { createServer } from 'vite';

const routes = {
  features: ['Features — Edit Dock, Macro Ring & Atelier Studio | VELIQ', 'Explore 3-Zone Edit Dock, orbital Macro Ring (0-8), Timeline Atelier surfaces, Wallpaper Accent extraction, and EN/TR/ES/DE localization.'],
  'agent-center': ['Vibe Agent Center — Monitor AI CLIs & Dev Ports | VELIQ', 'Streamlined Vibe, Workspace, and Connect tabs with Deep Vibe Focus, live Dev Port Radar, dockctl fetch cards, and 1-click CLI hooks.'],
  companion: ['VELIQ Companion — Your Phone, In the Loop', 'Pair a phone or tablet browser with your VELIQ Windows host over HTTPS/WSS on your local network.'],
  download: ['Download VELIQ v0.2.0 for Windows', 'Download the official VELIQ v0.2.0 Windows 10 & 11 installer (.exe and .msi) with SHA-256 verification.'],
  docs: ['Documentation — Shortcuts, Edit Dock & Hooks | VELIQ', 'Windows installation, 3-zone Edit Dock, Macro Ring shortcuts, Atelier Timeline, AI CLI hooks, dockctl fetch, and companion pairing.'],
  changelog: ['Changelog — VELIQ', 'Official VELIQ product release notes and Atelier milestones.'],
  privacy: ['Privacy — VELIQ', 'Learn how VELIQ’s local-first desktop app and companion handle workspace data.'],
};

const dist = path.resolve('dist');
const template = await readFile(path.join(dist, 'index.html'), 'utf8');
const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
const { Prerender } = await server.ssrLoadModule('/src/main.tsx');
const render = (route) => renderToString(React.createElement(Prerender, { url: route }));
await writeFile(path.join(dist, 'index.html'), template.replace('<div id="root"></div>', `<div id="root">${render('/')}</div>`));
for (const [route, [title, description]] of Object.entries(routes)) {
  const url = `https://veliq.online/${route}`;
  const breadcrumbLabel = title.split('—')[0].trim();
  const breadcrumbSchema = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://veliq.online/' },
      { '@type': 'ListItem', position: 2, name: breadcrumbLabel, item: url },
    ],
  });
  const html = template
    .replace(/<title>.*?<\/title>/, `<title>${title}</title>`)
    .replace(/(<meta name="description" content=")[^"]*("\s*\/>)/, `$1${description}$2`)
    .replace(/(<meta property="og:title" content=")[^"]*("\s*\/>)/, `$1${title}$2`)
    .replace(/(<meta property="og:description" content=")[^"]*("\s*\/>)/, `$1${description}$2`)
    .replace(/(<meta property="og:url" content=")[^"]*("\s*\/>)/, `$1${url}$2`)
    .replace(/(<meta name="twitter:title" content=")[^"]*("\s*\/>)/, `$1${title}$2`)
    .replace(/(<meta name="twitter:description" content=")[^"]*("\s*\/>)/, `$1${description}$2`)
    .replace(/(<link rel="canonical" href=")[^"]*("\s*\/>)/, `$1${url}$2`)
    .replace(/<script id="route-ld" type="application\/ld\+json">[\s\S]*?<\/script>/, `<script id="route-ld" type="application/ld+json">${breadcrumbSchema}</script>`);
  const dir = path.join(dist, route);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'index.html'), html.replace('<div id="root"></div>', `<div id="root">${render('/' + route)}</div>`));
}
await server.close();
