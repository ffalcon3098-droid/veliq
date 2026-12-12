import React from 'react';
import { ArrowDownToLine, ArrowRight } from 'lucide-react';
import { CORE_CAPABILITIES, EXTRA_MODULES, SHORTCUT_GROUPS } from '../data/productData';
import { Shell } from '../components/LayoutShell';
import { Reveal, SpotlightCard } from '../components/MotionPrimitives';
import { PageHero, SiteLink } from '../components/SiteLink';
import { ThemePlayground } from '../components/ThemePlayground';

export function Features() {
  return (
    <Shell>
      <PageHero
        eyebrow="CAPABILITIES"
        title={
          <>
            Everything your Windows desktop <span>was missing.</span>
          </>
        }
        copy="A cohesive, native Rust shell that unifies theming, automatic 2.5K art wallpapers, file browsing, process management, window tiling, and AI workflows."
      />

      <section className="v-section" style={{ paddingTop: 12 }}>
        <div className="v-container">
          <div className="v-bento-grid">
            {CORE_CAPABILITIES.map(({ Icon, title, desc, tags, span2 }, idx) => (
              <Reveal key={title} delay={(idx % 3) * 65} className={span2 ? 'v-span-2-wrap' : ''}>
                <SpotlightCard className={span2 ? 'is-span-2' : ''}>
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
                </SpotlightCard>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <ThemePlayground />

      <section className="v-section">
        <div className="v-container">
          <div className="v-section-head">
            <div className="v-eyebrow">
              <span className="v-eyebrow-dot" /> KEYBOARD &amp; MODULES
            </div>
            <h2>
              Built for <span>keyboard speed.</span>
            </h2>
          </div>

          <div className="v-docs-grid" style={{ marginBottom: 28 }}>
            {SHORTCUT_GROUPS.map((grp) => (
              <div key={grp.title} className="v-card">
                <h3>{grp.title}</h3>
                <table className="v-kbd-table">
                  <tbody>
                    {grp.items.map(([key, label]) => (
                      <tr key={key}>
                        <td>{key}</td>
                        <td>{label}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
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

          <div className="v-cta-band" style={{ marginTop: 48 }}>
            <div>
              <h2>Ready to try VELIQ v0.6.4?</h2>
              <p>Free, signed, and 1-click reversible on Windows 10 &amp; 11.</p>
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <SiteLink href="/download" className="v-btn v-btn-primary v-btn-lg">
                <ArrowDownToLine size={16} /> Download Free
              </SiteLink>
              <SiteLink href="/docs" className="v-btn v-btn-ghost v-btn-lg">
                Docs <ArrowRight size={15} />
              </SiteLink>
            </div>
          </div>
        </div>
      </section>
    </Shell>
  );
}
