import React, { useEffect } from 'react';
import { BrowserRouter, Route, Routes, StaticRouter, useLocation } from 'react-router';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { SiteThemeProvider } from './components/SiteThemeContext';
import { getRouteMeta } from './data/routesMeta';
import { AgentCenter } from './pages/AgentCenter';
import { Changelog } from './pages/Changelog';
import { Companion } from './pages/Companion';
import { Docs } from './pages/Docs';
import { Download } from './pages/Download';
import { Features } from './pages/Features';
import { Home } from './pages/Home';
import { NotFound } from './pages/NotFound';
import { Privacy } from './pages/Privacy';
import './styles/veliq-v5.css';

function RouteScreen() {
  const location = useLocation();
  const path = location.pathname.replace(/\/$/, '') || '/';

  useEffect(() => {
    const { meta, matched } = getRouteMeta(path);
    const canonical = `https://veliq.online${path === '/' ? '/' : path}`;
    document.title = meta.title;
    document.querySelector('meta[name="description"]')?.setAttribute('content', meta.description);
    document
      .querySelector('meta[name="robots"]')
      ?.setAttribute('content', matched ? 'index, follow' : 'noindex, nofollow');
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', canonical);
    document.querySelector('meta[property="og:title"]')?.setAttribute('content', meta.title);
    document
      .querySelector('meta[property="og:description"]')
      ?.setAttribute('content', meta.description);
    document.querySelector('meta[property="og:url"]')?.setAttribute('content', canonical);
    document.querySelector('meta[name="twitter:title"]')?.setAttribute('content', meta.title);
    document
      .querySelector('meta[name="twitter:description"]')
      ?.setAttribute('content', meta.description);

    if (location.hash) {
      requestAnimationFrame(() => document.getElementById(location.hash.slice(1))?.scrollIntoView());
    } else {
      window.scrollTo(0, 0);
    }
  }, [path, location.hash]);

  return (
    <SiteThemeProvider>
      <Routes location={location}>
        <Route path="/" element={<Home />} />
        <Route path="/features" element={<Features />} />
        <Route path="/agent-center" element={<AgentCenter />} />
        <Route path="/companion" element={<Companion />} />
        <Route path="/download" element={<Download />} />
        <Route path="/docs" element={<Docs />} />
        <Route path="/changelog" element={<Changelog />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </SiteThemeProvider>
  );
}

export function Prerender({ url }: { url: string }) {
  return (
    <StaticRouter location={url}>
      <RouteScreen />
    </StaticRouter>
  );
}

function App() {
  return (
    <BrowserRouter>
      <RouteScreen />
    </BrowserRouter>
  );
}

if (typeof document !== 'undefined') {
  const rootEl = document.getElementById('root')!;
  const currentPath = window.location.pathname.replace(/\/$/, '') || '/';
  const prerenderedPath = rootEl.getAttribute('data-route');
  const tree = (
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
  if (rootEl.hasChildNodes() && prerenderedPath === currentPath && !import.meta.env.DEV) {
    hydrateRoot(rootEl, tree);
  } else {
    createRoot(rootEl).render(tree);
  }
}
