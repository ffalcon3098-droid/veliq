import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { createServer } from 'vite';

const dist = path.resolve('dist');
const template = await readFile(path.join(dist, 'index.html'), 'utf8');
const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
const { Prerender } = await server.ssrLoadModule('/src/main.tsx');
const { ROUTES_META } = await server.ssrLoadModule('/src/data/routesMeta.ts');

const render = (route) => renderToString(React.createElement(Prerender, { url: route }));

await writeFile(
  path.join(dist, 'index.html'),
  template.replace('<div id="root"></div>', () => `<div id="root" data-route="/">${render('/')}</div>`)
);

for (const [routePath, meta] of Object.entries(ROUTES_META)) {
  if (routePath === '/') continue;
  const slug = routePath.slice(1);
  const url = `https://veliq.online${routePath}`;
  const breadcrumbSchema = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://veliq.online/' },
      { '@type': 'ListItem', position: 2, name: meta.breadcrumb, item: url },
    ],
  });

  const html = template
    .replace(/<title>.*?<\/title>/, () => `<title>${meta.title}</title>`)
    .replace(/(<meta name="description" content=")[^"]*("\s*\/>)/, (_, a, b) => `${a}${meta.description}${b}`)
    .replace(/(<meta property="og:title" content=")[^"]*("\s*\/>)/, (_, a, b) => `${a}${meta.title}${b}`)
    .replace(/(<meta property="og:description" content=")[^"]*("\s*\/>)/, (_, a, b) => `${a}${meta.description}${b}`)
    .replace(/(<meta property="og:url" content=")[^"]*("\s*\/>)/, (_, a, b) => `${a}${url}${b}`)
    .replace(/(<meta name="twitter:title" content=")[^"]*("\s*\/>)/, (_, a, b) => `${a}${meta.title}${b}`)
    .replace(/(<meta name="twitter:description" content=")[^"]*("\s*\/>)/, (_, a, b) => `${a}${meta.description}${b}`)
    .replace(/(<link rel="canonical" href=")[^"]*("\s*\/>)/, (_, a, b) => `${a}${url}${b}`)
    .replace(
      /<script id="route-ld" type="application\/ld\+json">[\s\S]*?<\/script>/,
      () => `<script id="route-ld" type="application/ld+json">${breadcrumbSchema}</script>`
    );

  const dir = path.join(dist, slug);
  await mkdir(dir, { recursive: true });
  await writeFile(
    path.join(dir, 'index.html'),
    html.replace('<div id="root"></div>', () => `<div id="root" data-route="${routePath}">${render(routePath)}</div>`)
  );
}

await server.close();
