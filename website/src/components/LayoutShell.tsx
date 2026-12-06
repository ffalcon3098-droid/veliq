import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { ArrowDownToLine, Menu, X } from 'lucide-react';
import { CURATED_THEMES } from '../data/themesData';
import { NAV_LINKS } from '../data/productData';
import { Brand, SiteLink } from './SiteLink';
import { useSiteTheme } from './SiteThemeContext';

export function TopNav() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const { theme, setThemeById } = useSiteTheme();

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  return (
    <header className="v-nav-wrap">
      <div
        className="v-nav"
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
        }}
      >
        <Brand />

        <nav className="v-nav-links" aria-label="Primary navigation">
          {NAV_LINKS.map((item) => (
            <SiteLink
              key={item.href}
              href={item.href}
              className={`v-nav-link ${pathname === item.href ? 'is-active' : ''}`}
            >
              {item.label}
            </SiteLink>
          ))}
        </nav>

        <div className="v-nav-right">
          <div className="v-theme-dots" role="group" aria-label="Switch site preview theme">
            {CURATED_THEMES.slice(0, 6).map((t) => (
              <button
                key={t.id}
                type="button"
                className={`v-theme-dot ${theme.id === t.id ? 'is-active' : ''}`}
                style={{ background: t.accentHex }}
                title={t.name}
                aria-label={`Switch theme to ${t.name}`}
                onClick={() => setThemeById(t.id)}
              />
            ))}
          </div>

          <SiteLink href="/download" className="v-btn v-btn-primary">
            <ArrowDownToLine size={14} aria-hidden="true" />
            <span>Download</span>
          </SiteLink>

          <button
            type="button"
            className="v-menu-btn"
            aria-label={open ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X size={16} /> : <Menu size={16} />}
          </button>
        </div>
      </div>

      {open && (
        <nav className="v-mobile-drawer" aria-label="Mobile navigation">
          {NAV_LINKS.map((item) => (
            <SiteLink key={item.href} href={item.href} onClick={() => setOpen(false)}>
              {item.label}
            </SiteLink>
          ))}
        </nav>
      )}
    </header>
  );
}

export function Footer() {
  return (
    <footer className="v-footer">
      <div className="v-container">
        <div className="v-footer-grid">
          <div className="v-footer-col">
            <Brand />
            <p style={{ margin: '8px 0 0', maxWidth: 280 }}>
              A calm, local-first desktop shell for Windows 10 &amp; 11—built with Rust &amp; Tauri v2.
            </p>
          </div>

          <div className="v-footer-col">
            <b>Product</b>
            <SiteLink href="/features">Features</SiteLink>
            <SiteLink href="/agent-center">Agent Center</SiteLink>
            <SiteLink href="/companion">LAN Companion</SiteLink>
            <SiteLink href="/download">Download v0.5.0</SiteLink>
          </div>

          <div className="v-footer-col">
            <b>Resources</b>
            <SiteLink href="/docs">Documentation</SiteLink>
            <SiteLink href="/changelog">Changelog</SiteLink>
            <SiteLink href="/privacy">Privacy &amp; Security</SiteLink>
          </div>

          <div className="v-footer-col">
            <b>Community</b>
            <a
              href="https://github.com/ffalcon3098-droid/veliq"
              target="_blank"
              rel="noreferrer"
            >
              GitHub Repository
            </a>
            <a
              href="https://github.com/ffalcon3098-droid/veliq-releases/releases"
              target="_blank"
              rel="noreferrer"
            >
              Signed Releases
            </a>
            <span>Free · No login · Local-first</span>
          </div>
        </div>

        <div className="v-footer-bottom">
          <span>© 2026 VELIQ</span>
          <span>Native Rust · Tauri v2 · Windows 10 &amp; 11 (x64)</span>
        </div>
      </div>
    </footer>
  );
}

function ReadingProgressBar() {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    let rafId = 0;
    const update = () => {
      rafId = 0;
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      setProgress(max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0);
    };
    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  return (
    <div
      className="v-progress"
      aria-hidden="true"
      style={{ transform: `scaleX(${progress})` }}
    />
  );
}

export function Shell({
  children,
}: {
  children: React.ReactNode;
  isHome?: boolean;
}) {
  return (
    <div>
      <ReadingProgressBar />
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      <TopNav />
      <main id="main-content">{children}</main>
      <Footer />
    </div>
  );
}
