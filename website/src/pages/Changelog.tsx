import React from 'react';
import { ArrowRight, Clock3, Sparkles } from 'lucide-react';
import { Shell } from '../components/LayoutShell';
import { PageHero, SiteLink } from '../components/SiteLink';

export function Changelog() {
  return (
    <Shell>
      <PageHero
        eyebrow="PRODUCT UPDATES"
        title={
          <>
            A workspace in
            <br />
            <span>the making.</span>
          </>
        }
        copy="A record of core capabilities shipped in VELIQ for Windows."
      />
      <section className="section changelog-content">
        <div className="timeline-item">
          <span className="timeline-mark">
            <Sparkles aria-hidden="true" />
          </span>
          <div>
            <span className="beta-pill is-live">
              <i /> LATEST RELEASE · v0.2.0 ATELIER EDITION
            </span>
            <h2>4 Dock Architectures, Macro Ring, Approval Ribbon, 15 Widgets &amp; Signed Updates</h2>
            <p>
              Shipped the orbital S Macro Ring (slots 0–8 with mouse-wheel navigation), 3-zone Edit Dock builder (Left / Center / Right modules, split open &amp; pinned apps, custom widget order), automatic time-of-day Timeline surface switching, Windows wallpaper accent extraction, inline dock Allow / Deny Approval Ribbon, 15 developer widgets (Port Radar, Git Pulse, Docker, Live Log Tailer, Screen Eyedropper + Tailwind token matching, Prompt Vault, Ambient Audio), Taskbar Replacement crash recovery, QA Canvas in Mobile Companion, native EN / TR / ES / DE localization, and signed Tauri v2 auto-updates via veliq-releases.
            </p>
            <SiteLink className="arrow-link" href="/download">
              Download v0.2.0 for Windows <ArrowRight size={15} aria-hidden="true" />
            </SiteLink>
          </div>
        </div>
        <div className="timeline-item">
          <span className="timeline-mark">
            <Clock3 aria-hidden="true" />
          </span>
          <div>
            <span className="beta-pill">
              <i /> FOUNDATION
            </span>
            <h2>Spatial Work Layouts Studio &amp; Management Studio</h2>
            <p>
              Built the multi-monitor Work Layouts studio, drag-to-group Dock app folders, 4 modular dock architectures (Split Islands, Monolith HUD, Kinetic Shelf, Editorial Mono), live state agent badges, Deep Vibe Mode, and the HTTPS/WSS local-network Companion.
            </p>
            <SiteLink className="arrow-link" href="/features">
              Explore all capabilities <ArrowRight size={15} aria-hidden="true" />
            </SiteLink>
          </div>
        </div>
      </section>
    </Shell>
  );
}
