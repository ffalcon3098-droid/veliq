import React from 'react';
import { ArrowRight } from 'lucide-react';
import { Shell } from '../components/LayoutShell';
import { Eyebrow, SiteLink } from '../components/SiteLink';

export function NotFound() {
  return (
    <Shell>
      <section className="not-found-page">
        <Eyebrow>404 · PAGE NOT FOUND</Eyebrow>
        <h1>
          This route isn&apos;t in the <span>workspace.</span>
        </h1>
        <p>
          The page you requested may have moved or doesn&apos;t exist. Head back to VELIQ home or download v0.2.0 for Windows.
        </p>
        <div className="sky-masthead-actions">
          <SiteLink href="/" className="button">
            Back to VELIQ Home <ArrowRight size={15} aria-hidden="true" />
          </SiteLink>
          <SiteLink href="/download" className="sky-ghost-link">
            Download v0.2.0
          </SiteLink>
        </div>
      </section>
    </Shell>
  );
}
