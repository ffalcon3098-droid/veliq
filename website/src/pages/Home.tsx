import React, { useState } from 'react';
import {
  ArrowDownToLine,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Sparkles,
  Terminal,
} from 'lucide-react';
import {
  CORE_CAPABILITIES,
  DOWNLOAD_ARTIFACTS,
  EXTRA_MODULES,
  TRUST_PILLARS,
} from '../data/productData';
import { Shell } from '../components/LayoutShell';
import { RealDemoShowcase } from '../components/RealDemoShowcase';
import { LiveDownloadCounter } from '../components/LiveDownloadCounter';
import { SiteLink } from '../components/SiteLink';
import { ThemePlayground } from '../components/ThemePlayground';

const ONE_LINE_INSTALL = `irm 'https://veliq.online/install.ps1' | iex`;

export function Home() {
  const [copiedCmd, setCopiedCmd] = useState(false);

  const handleCopyInstall = () => {
    navigator.clipboard?.writeText(ONE_LINE_INSTALL).catch(() => {});
    setCopiedCmd(true);
    window.setTimeout(() => setCopiedCmd(false), 1800);
  };

  return (
    <Shell isHome>
      {/* Hero */}
      <section className="v-hero">
        <div className="v-container">
          <div className="v-hero-pill">
            <Sparkles size={13} style={{ color: 'var(--v-accent)' }} aria-hidden="true" />
            <span>
              <strong>VELIQ v{DOWNLOAD_ARTIFACTS.version}</strong> · Free &amp; Local-First for Windows 10/11
            </span>
            <span className="v-hero-sep" aria-hidden="true" />
            <LiveDownloadCounter variant="inline" suffix=" users" />
          </div>

          <h1>
            Reimagine Windows.
            <br />
            <span>Calm. Fast. Yours.</span>
          </h1>

          <p className="v-hero-sub">
            A native Rust desktop shell for Windows 10 &amp; 11 with a full-width Top Bar, pure App Dock, 10 curated themes with automatic 2.5K wallpapers, Visual Theme Studio, Live Files Inspector, and Activity Monitor.
          </p>

          <div className="v-hero-actions">
            <SiteLink href="/download" className="v-btn v-btn-primary v-btn-lg">
              <ArrowDownToLine size={16} aria-hidden="true" />
              <span>Download Free for Windows</span>
            </SiteLink>
            <a href="#themes" className="v-btn v-btn-ghost v-btn-lg">
              <span>Try 10 Themes + Studio</span>
              <ArrowRight size={15} aria-hidden="true" />
            </a>
          </div>

          <div>
            <div className="v-quick-cli" role="region" aria-label="PowerShell quick install">
              <Terminal size={13} style={{ color: 'var(--v-accent)', flexShrink: 0 }} aria-hidden="true" />
              <code>{ONE_LINE_INSTALL}</code>
              <button type="button" className="v-copy-mini" onClick={handleCopyInstall}>
                {copiedCmd ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedCmd ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          <div className="v-trust-row">
            <span>
              <CheckCircle2 size={13} aria-hidden="true" /> Native Rust + Tauri v2 (~11 MB)
            </span>
            <span>
              <CheckCircle2 size={13} aria-hidden="true" /> 1-click reversible Windows restore
            </span>
            <span>
              <CheckCircle2 size={13} aria-hidden="true" /> Zero login, zero telemetry
            </span>
          </div>

          {/* Real Windows 11 Capture + Interactive Sandbox */}
          <RealDemoShowcase />
        </div>
      </section>

      {/* Core Capabilities Bento Grid */}
      <section className="v-section">
        <div className="v-container">
          <div className="v-section-head">
            <div className="v-eyebrow">
              <span className="v-eyebrow-dot" /> BUILT FOR DAILY FLOW
            </div>
            <h2>
              Every surface unified into <span>one calm system.</span>
            </h2>
            <p>
              No patchwork of disconnected skinning tools. VELIQ pairs native Win32 engineering with crisp, distraction-free daily utilities.
            </p>
          </div>

          <div className="v-bento-grid">
            {CORE_CAPABILITIES.map(({ Icon, title, desc, tags, span2 }) => (
              <article key={title} className={`v-card ${span2 ? 'is-span-2' : ''}`}>
                <span className="v-card-icon">
                  <Icon size={18} aria-hidden="true" />
                </span>
                <h3>{title}</h3>
                <p>{desc}</p>
                <div className="v-tag-row">
                  {tags.map((t) => (
                    <span key={t} className="v-tag">
                      {t}
                    </span>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Interactive 10-Theme Gallery + Community Theme Studio */}
      <ThemePlayground />

      {/* Extra Ecosystem Modules */}
      <section className="v-section">
        <div className="v-container">
          <div className="v-section-head">
            <div className="v-eyebrow">
              <span className="v-eyebrow-dot" /> DEVELOPER ECOSYSTEM
            </div>
            <h2>
              Ready for <span>AI agents, terminals &amp; mobile control.</span>
            </h2>
            <p>
              Everything stays lightweight and optional—turn on only the modules your workflow needs.
            </p>
          </div>

          <div className="v-bento-grid">
            {EXTRA_MODULES.map(({ Icon, name, desc }) => (
              <article key={name} className="v-card">
                <span className="v-card-icon">
                  <Icon size={18} aria-hidden="true" />
                </span>
                <h3>{name}</h3>
                <p>{desc}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Local-First Security & Architecture Trust Strip */}
      <section className="v-section">
        <div className="v-container">
          <div className="v-section-head is-center">
            <div className="v-eyebrow">
              <span className="v-eyebrow-dot" /> SECURITY &amp; TRUST
            </div>
            <h2>
              Local-first, audited &amp; <span>100% reversible.</span>
            </h2>
            <p>
              No system file patching, no background cloud sync, and automatic backups before every single Windows accent or wallpaper change.
            </p>
          </div>

          <div className="v-bento-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
            {TRUST_PILLARS.map(({ Icon, title, detail, meta }) => (
              <article key={title} className="v-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="v-card-icon">
                    <Icon size={18} aria-hidden="true" />
                  </span>
                  <span className="v-tag">{meta}</span>
                </div>
                <h3>{title}</h3>
                <p>{detail}</p>
              </article>
            ))}
          </div>

          {/* Final CTA Band */}
          <div className="v-cta-band" style={{ marginTop: 56 }}>
            <div>
              <h2>Upgrade your Windows desktop in 10 seconds.</h2>
              <p>
                Signed NSIS &amp; MSI installers for Windows 10 &amp; 11 (x64) with automatic Minisign updates and zero subscription.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <SiteLink href="/download" className="v-btn v-btn-primary v-btn-lg">
                <ArrowDownToLine size={16} />
                <span>Download v{DOWNLOAD_ARTIFACTS.version}</span>
              </SiteLink>
              <SiteLink href="/docs" className="v-btn v-btn-ghost v-btn-lg">
                <span>Read Docs</span>
                <ArrowRight size={15} />
              </SiteLink>
            </div>
          </div>
        </div>
      </section>
    </Shell>
  );
}
