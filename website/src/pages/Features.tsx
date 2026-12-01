import React from 'react';
import { Check, Layers3, Monitor, Shield } from 'lucide-react';
import { DOCK_ARCHITECTURES } from '../data/productData';
import { ArchitectureShowcase } from '../components/ArchitectureShowcase';
import { AtelierCraftShowcase } from '../components/AtelierCraftShowcase';
import { BentoWidgets } from '../components/BentoWidgets';
import { Shell } from '../components/LayoutShell';
import { AgentPreview, CompanionPreview, DockPreview } from '../components/Previews';
import { ScrollReveal } from '../components/ScrollReveal';
import { Button, Eyebrow, PageHero, SectionTitle } from '../components/SiteLink';

export function Features() {
  return (
    <Shell>
      <PageHero
        eyebrow="THE VELIQ WORKSPACE"
        title={
          <>
            A more considered
            <br />
            way to <span>work.</span>
          </>
        }
        copy="4 dock architectures, 3-Zone Edit Dock, orbital Macro Ring (0–8), 15 developer widgets, Atelier Studio customization, and local LAN Companion."
      />

      <ScrollReveal>
        <ArchitectureShowcase />
      </ScrollReveal>

      <ScrollReveal>
        <section className="section arch-matrix-section" aria-label="Architecture comparison matrix">
          <SectionTitle
            eyebrow="ARCHITECTURE MATRIX"
            title={
              <>
                Compare all four <span>dock personalities.</span>
              </>
            }
          />
          <div className="arch-matrix-wrap">
            <table className="arch-matrix-table">
              <thead>
                <tr>
                  <th>Architecture</th>
                  <th>Surface &amp; Chrome</th>
                  <th>Zone Layout</th>
                  <th>Ideal Workflow</th>
                </tr>
              </thead>
              <tbody>
                {DOCK_ARCHITECTURES.map((arch) => (
                  <tr key={arch.id}>
                    <td>
                      <strong>{arch.name}</strong>
                      <small>{arch.tagline}</small>
                    </td>
                    <td>{arch.chrome}</td>
                    <td>{arch.zones}</td>
                    <td>{arch.bestFor}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </ScrollReveal>

      <ScrollReveal>
        <section className="section feature-detail">
          <div className="detail-copy">
            <Eyebrow>NATIVE WINDOWS INTEGRATION</Eyebrow>
            <h2>
              Taskbar replacement,
              <br />
              crash-safe by design.
            </h2>
            <p>
              Run VELIQ as a floating overlay or enable full Taskbar Replacement using Windows SHAppBar reservation—with automatic recovery if a process is ever terminated.
            </p>
            <ul>
              <li>
                <Check size={14} aria-hidden="true" /> 3-Zone Edit Dock (Left / Center / Right) &amp; Split Apps mode
              </li>
              <li>
                <Check size={14} aria-hidden="true" /> Multi-monitor per-DPI geometry &amp; scaling (100%–150%+)
              </li>
              <li>
                <Check size={14} aria-hidden="true" /> Crash-safe <code>taskbar_recovery.json</code> taskbar restoration
              </li>
              <li>
                <Check size={14} aria-hidden="true" /> Drag-to-group Dock app folders &amp; orbital Macro Ring (0–8)
              </li>
            </ul>
            <div className="feature-tech-strip">
              <span>
                <Monitor size={14} aria-hidden="true" /> SHAppBar + Per-Monitor DPI
              </span>
              <span>
                <Shield size={14} aria-hidden="true" /> Crash-Safe Recovery
              </span>
              <span>
                <Layers3 size={14} aria-hidden="true" /> EN · TR · ES · DE
              </span>
            </div>
          </div>
          <div className="feature-art">
            <DockPreview />
          </div>
        </section>
      </ScrollReveal>

      <ScrollReveal>
        <AtelierCraftShowcase />
      </ScrollReveal>

      <ScrollReveal>
        <BentoWidgets />
      </ScrollReveal>

      <ScrollReveal>
        <section className="section feature-detail reverse">
          <div className="detail-copy">
            <Eyebrow>THE AGENT CENTER</Eyebrow>
            <h2>
              Pico AI, Agents, Work,
              <br />
              Flows, and Link in one panel.
            </h2>
            <p>
              Chat with local models in Pico AI, track Claude Code, Codex CLI, Cursor, Antigravity, Gemini CLI, PicoCode, and PicoStudio in one calm surface, approve permissions inline on the dock, and inspect live Dev Port Radar.
            </p>
            <Button href="/agent-center">Explore Agent Center</Button>
          </div>
          <AgentPreview />
        </section>
      </ScrollReveal>

      <ScrollReveal>
        <section className="section feature-detail">
          <div className="detail-copy">
            <Eyebrow>THE COMPANION</Eyebrow>
            <h2>
              Mobile triage, macros,
              <br />
              and QA Canvas.
            </h2>
            <p>
              Pair a phone or tablet browser over local HTTPS/WSS. Approve agent prompts remotely, trigger safe workspace macros, draw screenshot annotations with QA Canvas, and auto-offload dock widgets.
            </p>
            <Button href="/companion">Explore Companion</Button>
          </div>
          <CompanionPreview />
        </section>
      </ScrollReveal>

      <section className="swiss-closing">
        <h2>
          A cleaner room to <span>build.</span>
        </h2>
        <Button href="/download">Download VELIQ free</Button>
      </section>
    </Shell>
  );
}
