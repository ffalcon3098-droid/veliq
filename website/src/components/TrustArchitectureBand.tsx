import React from 'react';
import { TRUST_PILLARS } from '../data/productData';
import { Eyebrow } from './SiteLink';

export function TrustArchitectureBand() {
  return (
    <section className="trust-arch-band" aria-label="Local-first security and updates">
      <div className="trust-arch-inner">
        <div className="trust-arch-head">
          <Eyebrow>LOCAL-FIRST, VERIFIED &amp; AUTO-UPDATED</Eyebrow>
          <h2>
            Built like a native Windows utility, <span>not a cloud subscription.</span>
          </h2>
          <p>
            No account, no telemetry beacon, and no SaaS lock-in. Your sessions, secrets, and updates stay on your terms.
          </p>
        </div>

        <div className="trust-arch-grid">
          {TRUST_PILLARS.map(({ Icon, title, detail, meta }) => (
            <div key={title} className="trust-arch-card">
              <div className="trust-arch-top">
                <span className="trust-arch-icon">
                  <Icon size={17} aria-hidden="true" />
                </span>
                <span className="trust-arch-meta">{meta}</span>
              </div>
              <h3>{title}</h3>
              <p>{detail}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
