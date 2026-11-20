import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { createServer } from 'vite';

const routes = {
  features: ['Features — VELIQ Windows Developer Workspace', 'Explore the VELIQ Windows dock, local AI Agent Center, developer widgets, and phone and tablet Companion.'],
  'agent-center': ['Agent Center — Monitor AI Coding Agents | VELIQ', 'Follow local lifecycle events from Claude Code, Codex CLI, Cursor, Antigravity, Gemini CLI, and FreeForge in one Windows workspace.'],
  companion: ['VELIQ Companion — Your Phone, In the Loop', 'Pair a phone or tablet browser with your VELIQ Windows host over the local network.'],
  download: ['Download VELIQ for Windows', 'Check the official VELIQ Windows release status. Public installer availability will be announced here.'],
  docs: ['Documentation — Get Started with VELIQ', 'Windows installation, dock basics, AI tool hooks, companion pairing, troubleshooting, and uninstall instructions.'],
  changelog: ['Changelog — VELIQ', 'Official VELIQ product release notes and updates.'],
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
  const html = template
    .replace(/<title>.*?<\/title>/, `<title>${title}</title>`)
    .replace(/(<meta name="description" content=")[^"]*("\s*\/>)/, `$1${description}$2`)
    .replace(/(<meta property="og:title" content=")[^"]*("\s*\/>)/, `$1${title}$2`)
    .replace(/(<meta property="og:description" content=")[^"]*("\s*\/>)/, `$1${description}$2`)
    .replace(/(<meta property="og:url" content=")[^"]*("\s*\/>)/, `$1${url}$2`)
    .replace(/(<meta name="twitter:title" content=")[^"]*("\s*\/>)/, `$1${title}$2`)
    .replace(/(<meta name="twitter:description" content=")[^"]*("\s*\/>)/, `$1${description}$2`)
    .replace(/(<link rel="canonical" href=")[^"]*("\s*\/>)/, `$1${url}$2`);
  const dir = path.join(dist, route);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'index.html'), html.replace('<div id="root"></div>', `<div id="root">${render('/' + route)}</div>`));
}
await server.close();
