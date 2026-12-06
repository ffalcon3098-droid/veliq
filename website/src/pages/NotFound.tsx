import React from 'react';
import { ArrowRight } from 'lucide-react';
import { Shell } from '../components/LayoutShell';
import { Eyebrow, SiteLink } from '../components/SiteLink';

export function NotFound() {
  return (
    <Shell>
      <div className="v-container" style={{ padding: '90px 24px 110px', textAlign: 'center' }}>
        <Eyebrow>404 · PAGE NOT FOUND</Eyebrow>
        <h1 style={{ fontSize: 'clamp(34px, 5vw, 56px)', margin: '18px 0 12px', letterSpacing: '-0.03em' }}>
          This route isn&apos;t in the <span style={{ color: 'var(--v-accent)' }}>workspace.</span>
        </h1>
        <p style={{ color: 'var(--v-text-muted)', maxWidth: 480, margin: '0 auto 28px' }}>
          The page you requested may have moved. Head back home or grab the latest VELIQ v0.5.0 installer for Windows.
        </p>
        <div className="v-hero-actions">
          <SiteLink href="/" className="v-btn v-btn-primary v-btn-lg">
            <span>Back to Home</span>
            <ArrowRight size={15} />
          </SiteLink>
          <SiteLink href="/download" className="v-btn v-btn-ghost v-btn-lg">
            Download v0.5.0
          </SiteLink>
        </div>
      </div>
    </Shell>
  );
}
