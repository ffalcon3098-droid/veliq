import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { Menu, X } from 'lucide-react';
import { NAV_LINKS } from '../data/productData';
import { Brand, SiteLink } from './SiteLink';

export function SkyTopbar() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  return (
    <div
      className="sky-topbar"
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false);
      }}
    >
      <div className="sky-brand-group">
        <div className="sky-brand-box">
          <Brand />
        </div>
        <button
          type="button"
          className="sky-menu-trigger"
          aria-label={open ? 'Close menu' : 'Open navigation menu'}
          aria-expanded={open}
          aria-controls="main-nav-drawer"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <X size={16} aria-hidden="true" /> : <Menu size={16} aria-hidden="true" />}
        </button>

        {open && (
          <nav id="main-nav-drawer" className="sky-nav-drawer" aria-label="Main navigation">
            {NAV_LINKS.map((item) => (
              <SiteLink
                key={item.href}
                href={item.href}
                aria-current={pathname === item.href ? 'page' : undefined}
                onClick={() => setOpen(false)}
              >
                <strong>{item.label}</strong>
                <small>{item.sub}</small>
              </SiteLink>
            ))}
          </nav>
        )}
      </div>

      <div className="sky-top-actions">
        <SiteLink href="/features" className="sky-top-link">
          Features
        </SiteLink>
        <SiteLink href="/agent-center" className="sky-top-link">
          Agents
        </SiteLink>
        <SiteLink href="/docs" className="sky-top-link">
          Docs
        </SiteLink>
        <SiteLink href="/download" className="sky-cta-btn">
          Get VELIQ
        </SiteLink>
      </div>
    </div>
  );
}

export function InnerSkyHeader() {
  return (
    <header className="inner-sky-banner">
      <SkyTopbar />
    </header>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      <div className="footer-main">
        <div>
          <Brand />
          <p>
            Your tools. Your workflow.
            <br />
            Your Windows workspace.
          </p>
        </div>
        <div className="footer-links">
          <div>
            <b>Explore</b>
            <SiteLink href="/features">Features</SiteLink>
            <SiteLink href="/agent-center">Agent Center</SiteLink>
            <SiteLink href="/companion">Companion</SiteLink>
            <SiteLink href="/download">Download</SiteLink>
          </div>
          <div>
            <b>Resources</b>
            <SiteLink href="/docs">Documentation</SiteLink>
            <SiteLink href="/changelog">Changelog</SiteLink>
            <SiteLink href="/privacy">Privacy</SiteLink>
          </div>
          <div>
            <b>VELIQ</b>
            <SiteLink href="https://veliq.online">veliq.online</SiteLink>
            <span className="muted">Free &amp; local-first for Windows</span>
          </div>
        </div>
      </div>
      <div className="footer-bottom">
        <span>© 2026 VELIQ</span>
        <span>Built for the way you work on Windows.</span>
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
      className="reading-progress-bar"
      aria-hidden="true"
      style={{ transform: `scaleX(${progress})` }}
    />
  );
}

export function Shell({
  children,
  isHome = false,
}: {
  children: React.ReactNode;
  isHome?: boolean;
}) {
  return (
    <div className="site-canvas">
      <ReadingProgressBar />
      {!isHome && <InnerSkyHeader />}
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      <main id="main-content">{children}</main>
      <Footer />
    </div>
  );
}
