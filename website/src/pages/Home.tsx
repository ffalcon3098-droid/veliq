import React, { useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Command,
  Focus,
  Layers3,
  LayoutGrid,
  Monitor,
  Network,
  Smartphone,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { INTEGRATION_LOGOS, SHOWCASE_TABS } from '../data/productData';
import { ApprovalRibbonDemo } from '../components/ApprovalRibbonDemo';
import { ArchitectureShowcase } from '../components/ArchitectureShowcase';
import { BentoWidgets } from '../components/BentoWidgets';
import { Shell, SkyTopbar } from '../components/LayoutShell';
import { LiveDownloadCounter } from '../components/LiveDownloadCounter';
import { ScrollReveal } from '../components/ScrollReveal';
import { Button, Eyebrow, SectionTitle, SiteLink } from '../components/SiteLink';
import { TrustArchitectureBand } from '../components/TrustArchitectureBand';
import { WorkLayoutsCard } from '../components/WorkLayoutsCard';

export function Home() {
  const [tabIdx, setTabIdx] = useState(0);
  const activeTab = SHOWCASE_TABS[tabIdx];

  return (
    <Shell isHome>
      <header className="hero-top-shell">
        <SkyTopbar />
      </header>

      <section className="sky-masthead is-product-hero">
        <div className="sky-proof-row">
          <span className="sky-proof-rule" aria-hidden="true" />
          <div className="sky-proof-pill">
            <span className="sky-proof-dots" aria-hidden="true">
              <i style={{ background: '#65799b' }} />
              <i style={{ background: '#7c6b9c' }} />
              <i style={{ background: '#5f8d79' }} />
              <i style={{ background: '#b38961' }} />
            </span>
            <span className="sky-proof-sep" aria-hidden="true" />
            <span>v0.3.7 · Free &amp; Local-First for Windows 10 &amp; 11</span>
            <span className="sky-proof-sep" aria-hidden="true" />
            <LiveDownloadCounter variant="inline" suffix=" users" />
          </div>
          <span className="sky-proof-rule" aria-hidden="true" />
        </div>

        <h1>
          Your Windows Dock &amp;
          <br />
          Local AI <span>Command Center</span>
        </h1>

        <p className="sky-masthead-sub">
          Replace the default taskbar with a fast native dock. Chat with local LLMs in Pico AI, approve tool calls from 7 coding agents inline, and run 15 developer widgets—100% free with zero cloud account.
        </p>

        <div className="sky-masthead-actions">
          <SiteLink href="/download" className="sky-cta-btn is-lg">
            Download Free for Windows <ArrowRight size={15} aria-hidden="true" />
          </SiteLink>
          <a href="#workspace-showcase" className="sky-ghost-link">
            Try interactive dock <ArrowUpRight size={14} aria-hidden="true" />
          </a>
        </div>

        <div className="hero-trust-strip">
          <LiveDownloadCounter variant="hero" suffix="users on Windows" />
          <span>
            <CheckCircle2 size={13} aria-hidden="true" /> 10.4 MB installer
          </span>
          <span>
            <CheckCircle2 size={13} aria-hidden="true" /> No login or subscription
          </span>
          <span>
            <CheckCircle2 size={13} aria-hidden="true" /> Crash-safe taskbar recovery
          </span>
        </div>

        <div className="hero-product-stage">
          <div className="hero-product-bar">
            <div className="hero-product-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </div>
            <span>VELIQ v0.3.7 · Native Windows AppBar Dock + Agent Center</span>
            <a href="#workspace-showcase" className="hero-stage-try">
              Interactive demo <ArrowUpRight size={12} aria-hidden="true" />
            </a>
          </div>
          <div className="hero-product-media">
            <img
              src="/veliq-dock-capture.png"
              alt="VELIQ native Windows dock with live developer widgets, AI approval ribbon, and Agent Center"
              width="1200"
              height="630"
              decoding="async"
              {...({ fetchpriority: 'high' } as React.ImgHTMLAttributes<HTMLImageElement>)}
            />
          </div>
        </div>
      </section>

      <section className="swiss-logo-bar" aria-label="Supported tools and workflows">
        <div className="swiss-logo-track">
          {INTEGRATION_LOGOS.map(({ name, Icon }) => (
            <div key={name} className="swiss-logo-cell">
              <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
              <span>{name}</span>
            </div>
          ))}
        </div>
      </section>

      <ScrollReveal>
        <ArchitectureShowcase />
      </ScrollReveal>

      <ScrollReveal>
        <ApprovalRibbonDemo />
      </ScrollReveal>

      <ScrollReveal>
        <section id="workspace-showcase" className="sky-showcase">
          <div className="sky-showcase-left">
            <div className="sky-tab-bar" role="tablist" aria-label="VELIQ capabilities">
              <span
                className="sky-tab-slider"
                aria-hidden="true"
                style={{ transform: `translateX(${tabIdx * 100}%)` }}
              />
              {SHOWCASE_TABS.map((tab, idx) => (
                <button
                  key={tab.id}
                  id={`tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={tabIdx === idx}
                  aria-controls={`panel-${tab.id}`}
                  className={`sky-tab-btn ${tabIdx === idx ? 'is-active' : ''}`}
                  onClick={() => setTabIdx(idx)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="sky-tab-copy-morph" key={activeTab.id}>
              <h2 className="sky-showcase-title">{activeTab.title}</h2>
              <p className="sky-showcase-copy">{activeTab.copy}</p>

              <div className="sky-micro-grid">
                {activeTab.points.map(({ Icon, name, desc }) => (
                  <div key={name} className="sky-micro-item">
                    <div className="sky-micro-head">
                      <Icon size={15} className="sky-micro-icon" aria-hidden="true" />
                      <strong>{name}</strong>
                    </div>
                    <p>{desc}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="sky-art-stage">
            <img
              src="/feature-marble-clouds.webp"
              alt="Classical stone statues resting among sunlit clouds and pale moon collage"
              className="sky-art-bg"
              loading="lazy"
              decoding="async"
            />
            <div
              className="sky-floating-card"
              role="tabpanel"
              id={`panel-${activeTab.id}`}
              aria-labelledby={`tab-${activeTab.id}`}
            >
              <div className="sky-panel-morph" key={activeTab.id}>
                {tabIdx === 0 && (
                  <div className="sky-float-inner is-iframe">
                    <div className="sky-float-bar">
                      <b>Live VELIQ Dock · 4 Architectures</b>
                      <span>Switch themes, zones &amp; Split Apps</span>
                    </div>
                    <div className="sky-float-frame-wrap">
                      <iframe
                        src="/dock-preview.html?scene=editorial&theme=split-islands"
                        title="Interactive VELIQ Dock preview"
                      />
                    </div>
                  </div>
                )}
                {tabIdx === 1 && <WorkLayoutsCard />}
                {tabIdx === 2 && (
                  <div className="sky-float-inner is-iframe">
                    <div className="sky-float-bar">
                      <b>Agent Center · Pico AI / Agents / Work / Flows / Link</b>
                      <span>Local LLM chat, 7 AI providers &amp; dockctl bridge</span>
                    </div>
                    <div className="sky-float-frame-wrap">
                      <iframe
                        src="/dock-preview.html?view=agent-center"
                        title="Interactive VELIQ Agent Center preview"
                      />
                    </div>
                  </div>
                )}
                {tabIdx === 3 && (
                  <div className="sky-float-inner is-iframe">
                    <div className="sky-float-bar">
                      <b>Companion · HTTPS/WSS + QA Canvas</b>
                      <span>Mobile &amp; tablet control</span>
                    </div>
                    <div className="sky-float-frame-wrap">
                      <iframe
                        src="/companion-preview.html?demo=1"
                        title="Interactive VELIQ Companion preview"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      </ScrollReveal>

      <ScrollReveal>
        <BentoWidgets />
      </ScrollReveal>

      <ScrollReveal>
        <section className="night-collage-section">
          <div className="night-collage-band">
            <div className="night-collage-scrim" aria-hidden="true" />
            <div className="night-collage-inner">
              <div className="night-collage-copy">
                <span className="night-kicker">ATELIER CRAFT &amp; BUILTIN TELEMETRY</span>
                <h2>
                  Turn Desktop Clutter
                  <br />
                  Into Pure Flow.
                </h2>
                <p>
                  Keep CPU, Git branches, listening ports, Docker containers, timers, and ambient audio anchored inside a Windows AppBar dock—without crowding your monitor.
                </p>
                <SiteLink href="/features" className="night-cta-btn">
                  Explore all modules <ArrowRight size={15} aria-hidden="true" />
                </SiteLink>
              </div>

              <div className="night-widget-grid">
                {[
                  [Layers3, 'Macro Ring (0–8)', 'Orbital S switcher with Last-State slot 0'],
                  [LayoutGrid, '3-Zone Edit Dock', 'Place apps center, agents left & split pins'],
                  [Sparkles, 'Atelier & Wallpaper', 'Parchment, Nocturne, Timeline + accent sampling'],
                  [Network, 'Dev Port Radar', 'Open localhost ports, copy LAN URL or stop'],
                  [Focus, 'Deep Vibe Mode', '25/50/90m sprint & Lo-Fi / Rain / Cafe audio'],
                  [Terminal, 'dockctl fetch & MCP', 'Local named-pipe CLI status card & agent bridge'],
                ].map(([Icon, name, desc]: any, idx: number) => (
                  <ScrollReveal key={name} staggerIndex={idx}>
                    <div className="night-widget-card">
                      <Icon size={16} aria-hidden="true" />
                      <div>
                        <strong>{name}</strong>
                        <small>{desc}</small>
                      </div>
                    </div>
                  </ScrollReveal>
                ))}
              </div>
            </div>
          </div>
        </section>
      </ScrollReveal>

      <ScrollReveal>
        <section className="swiss-steps-wrap">
          <div className="swiss-section-head">
            <Eyebrow>UP AND RUNNING IN MINUTES</Eyebrow>
            <h2>
              Set up <span>VELIQ</span> your way.
            </h2>
          </div>
          <div className="swiss-steps-grid">
            <div>
              <span className="swiss-step-num">01</span>
              <Monitor size={20} className="swiss-step-icon" aria-hidden="true" />
              <h3>Install on Windows</h3>
              <p>
                Run the signed NSIS (.exe) or MSI installer on Windows 10 or 11 alongside—or in place of—the default taskbar.
              </p>
            </div>
            <div>
              <span className="swiss-step-num">02</span>
              <Command size={20} className="swiss-step-icon" aria-hidden="true" />
              <h3>Configure Desks &amp; AI Connect</h3>
              <p>
                Record Spatial Desk slots 0–8, enable 1-click hooks for Claude Code, Codex CLI, Cursor, Antigravity &amp; Gemini CLI, and auto-connect PicoCode &amp; PicoStudio over the local pipe.
              </p>
            </div>
            <div>
              <span className="swiss-step-num">03</span>
              <Smartphone size={20} className="swiss-step-icon" aria-hidden="true" />
              <h3>Pair a Companion</h3>
              <p>
                Scan the QR code from your phone or tablet browser over local HTTPS/WSS—no app store download or cloud account required.
              </p>
            </div>
          </div>
        </section>
      </ScrollReveal>

      <ScrollReveal>
        <TrustArchitectureBand />
      </ScrollReveal>

      <ScrollReveal>
        <section className="swiss-faq-section">
          <SectionTitle
            eyebrow="FREQUENT QUESTIONS"
            title={
              <>
                Questions about <span>VELIQ.</span>
              </>
            }
          />
          <div className="faq-grid">
            <details>
              <summary>Is VELIQ free?</summary>
              <p>
                Yes. The Windows desktop dock, all 4 architectures, Spatial Desk Studio, 15 developer widgets, Agent Center, and browser-based Companion are completely free with no paid tiers.
              </p>
            </details>
            <details>
              <summary>Which AI coding tools can I connect?</summary>
              <p>
                VELIQ connects 7 providers: 1-click local hooks for Claude Code, Codex CLI, Cursor, Antigravity, and Gemini CLI, plus automatic named-pipe bridging for PicoCode and PicoStudio (alongside <code>dockctl emit</code> and <code>dockctl mcp</code>).
              </p>
            </details>
            <details>
              <summary>Is Taskbar Replacement safe if the app closes unexpectedly?</summary>
              <p>
                Yes. VELIQ persists a local <code>taskbar_recovery.json</code> marker whenever it hides or auto-hides the native Windows taskbar, automatically restoring it on next launch or clean exit.
              </p>
            </details>
            <details>
              <summary>How do updates and Companion security work?</summary>
              <p>
                Updates ship through Tauri v2’s signed Minisign updater from <code>veliq-releases</code>. Companion pairs strictly over local Wi-Fi HTTPS/WSS with explicit desktop confirmation and single-use WebSocket tickets.
              </p>
            </details>
          </div>
        </section>
      </ScrollReveal>

      <section className="swiss-closing">
        <h2>
          Make space for your best work on <span>Windows.</span>
        </h2>
        <p>Free · Local-first · Signed Windows 10 &amp; 11 Installer</p>
        <div className="sky-masthead-actions">
          <Button href="/download">Download VELIQ v0.3.7</Button>
          <SiteLink className="sky-ghost-link" href="/docs">
            Read the documentation <ArrowUpRight size={14} aria-hidden="true" />
          </SiteLink>
        </div>
      </section>
    </Shell>
  );
}
