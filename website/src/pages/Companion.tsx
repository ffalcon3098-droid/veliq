import React, { useState } from 'react';
import { CheckCircle2, LockKeyhole, Monitor, PenTool, Radio, Shield, Smartphone, Sparkles, Wifi } from 'lucide-react';
import { Shell } from '../components/LayoutShell';
import { CompanionPreview } from '../components/Previews';
import { ScrollReveal } from '../components/ScrollReveal';
import { Button, Eyebrow, PageHero, SectionTitle } from '../components/SiteLink';

const PHONE_SCENARIOS = [
  {
    id: 'now',
    tab: 'Now · Triage',
    title: 'Live agent status & inline approvals',
    summary:
      'See every running CLI session, pending permission request, and Deep Vibe timer on your phone stand. Approve or deny tool calls only when explicitly permitted.',
    bullets: [
      'Real-time WebSocket stream with exponential backoff recovery',
      'Optional Web Notifications when an agent blocks for approval',
      'OLED burn-in pixel shift guard for always-on desk stands',
    ],
  },
  {
    id: 'do',
    tab: 'Do · Macros & Ports',
    title: 'Safe workspace macros & LAN dev servers',
    summary:
      'Trigger host-scoped actions—like opening local dev ports on mobile Safari/Chrome, running tests, or launching Deep Vibe—without arbitrary shell exposure.',
    bullets: [
      'Explicit confirmation prompts before destructive or host-changing macros',
      'One-tap LAN URL links from Dev Port Radar (:1420, :3000)',
      'Auto-offload desktop dock widgets when a tablet connects',
    ],
  },
  {
    id: 'note',
    tab: 'Note · QA Canvas',
    title: 'Draw on screenshots & send bug tasks straight to your repo',
    summary:
      'Spot a UI glitch on mobile or desktop? Upload a screenshot inside Companion, sketch red callout strokes directly on the HTML5 QA Canvas, and dispatch it as an annotated project task.',
    bullets: [
      'Touch- and mouse-friendly HTML5 Canvas annotator (stroke export + PNG attachment)',
      'Automatically attaches annotated screenshot to your workspace project',
      'Optionally links directly to the active AI coding session for fast fixes',
    ],
  },
] as const;

export function Companion() {
  const [scenarioIdx, setScenarioIdx] = useState(2);
  const scenario = PHONE_SCENARIOS[scenarioIdx];

  return (
    <Shell>
      <PageHero
        eyebrow="VELIQ COMPANION · HTTPS/WSS"
        title={
          <>
            Your phone or tablet.
            <br />
            An AI control <span>surface.</span>
          </>
        }
        copy="Check in on agent sessions, run safe macros, and annotate UI bugs with QA Canvas from a browser paired directly with your Windows host over local Wi-Fi."
      />

      <ScrollReveal>
        <section className="section companion-detail">
          <div>
            <Eyebrow>A SECOND SCREEN THAT FITS YOUR FLOW</Eyebrow>
            <h2>
              Stay in the loop.
              <br />
              Wherever you&apos;re working.
            </h2>
            <p>
              The Companion is a responsive web app served directly by the VELIQ desktop host over local HTTPS/WSS. Pair any phone or tablet on the same Wi-Fi and switch seamlessly between <strong>Now</strong>, <strong>Do</strong>, and <strong>Note (QA Canvas)</strong>.
            </p>
            <div className="companion-facts">
              <div>
                <Wifi aria-hidden="true" />
                <span>
                  <b>Local-only TLS pairing</b>
                  <small>Self-signed HTTPS/WSS certificate with fingerprint check—no external relay.</small>
                </span>
              </div>
              <div>
                <Shield aria-hidden="true" />
                <span>
                  <b>Mutual desktop confirmation</b>
                  <small>Single-use QR pair codes never grant access until approved on Windows.</small>
                </span>
              </div>
              <div>
                <LockKeyhole aria-hidden="true" />
                <span>
                  <b>Short-lived WebSocket tickets</b>
                  <small>Device tokens hash via SHA-256 and live streams authenticate via one-time WS tickets.</small>
                </span>
              </div>
              <div>
                <Sparkles aria-hidden="true" />
                <span>
                  <b>Companion Dock Offload</b>
                  <small>Optionally hide redundant desktop widgets while your paired tablet is active.</small>
                </span>
              </div>
            </div>
          </div>
          <CompanionPreview />
        </section>
      </ScrollReveal>

      <ScrollReveal>
        <section className="section companion-scenarios-section" aria-label="Phone scenarios and QA Canvas">
          <SectionTitle
            eyebrow="NOW · DO · NOTE & QA CANVAS"
            title={
              <>
                Three modes built for <span>desk &amp; pocket.</span>
              </>
            }
          />
          <div className="companion-scenario-bar" role="tablist" aria-label="Companion workflows">
            {PHONE_SCENARIOS.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={scenarioIdx === idx}
                className={scenarioIdx === idx ? 'is-active' : ''}
                onClick={() => setScenarioIdx(idx)}
              >
                {item.tab}
              </button>
            ))}
          </div>

          <div className="companion-scenario-card" key={scenario.id} role="tabpanel">
            <div className="companion-scenario-copy">
              <span className="companion-mode-tag">
                {scenario.id === 'note' ? (
                  <PenTool size={13} aria-hidden="true" />
                ) : (
                  <Smartphone size={13} aria-hidden="true" />
                )}
                {scenario.tab}
              </span>
              <h3>{scenario.title}</h3>
              <p>{scenario.summary}</p>
              <ul>
                {scenario.bullets.map((b) => (
                  <li key={b}>
                    <CheckCircle2 size={14} aria-hidden="true" /> {b}
                  </li>
                ))}
              </ul>
            </div>

            <div className="companion-qa-visual" aria-label="QA Canvas annotation preview">
              <div className="qa-mock-header">
                <span>QA Canvas · Annotate &amp; Dispatch</span>
                <code>attachment_qa.png</code>
              </div>
              <div className="qa-mock-screen">
                <div className="qa-mock-ui-card">
                  <div className="qa-mock-btn-row">
                    <span className="qa-mock-pill" />
                    <span className="qa-mock-pill is-accent" />
                  </div>
                  <div className="qa-mock-lines">
                    <i />
                    <i />
                  </div>
                </div>
                <svg className="qa-mock-stroke" viewBox="0 0 240 120" aria-hidden="true">
                  <ellipse
                    cx="166"
                    cy="34"
                    rx="36"
                    ry="18"
                    fill="none"
                    stroke="#f43f5e"
                    strokeWidth="3.5"
                    strokeDasharray="240"
                  />
                  <path
                    d="M 118 76 Q 145 55 154 49"
                    fill="none"
                    stroke="#f43f5e"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                  />
                </svg>
                <span className="qa-mock-caption">“Fix button alignment at 390px” → Linked to Cursor</span>
              </div>
            </div>
          </div>
        </section>
      </ScrollReveal>

      <ScrollReveal>
        <section className="section pair-section">
          <SectionTitle
            eyebrow="A SIMPLE LOCAL PAIRING"
            title={
              <>
                At your desk in
                <br />
                <span>three steps.</span>
              </>
            }
          />
          <div className="swiss-steps-grid">
            <div>
              <span className="swiss-step-num">01</span>
              <Monitor size={20} className="swiss-step-icon" aria-hidden="true" />
              <h3>Open VELIQ on Windows</h3>
              <p>Enable Companion Host in Settings or Agent Center → Connect.</p>
            </div>
            <div>
              <span className="swiss-step-num">02</span>
              <Radio size={20} className="swiss-step-icon" aria-hidden="true" />
              <h3>Scan QR Code</h3>
              <p>Open the displayed local HTTPS address on mobile Safari or Chrome.</p>
            </div>
            <div>
              <span className="swiss-step-num">03</span>
              <CheckCircle2 size={20} className="swiss-step-icon" aria-hidden="true" />
              <h3>Approve and connect</h3>
              <p>Confirm the pairing request on Windows with your chosen role (Read-Only or Macro Runner).</p>
            </div>
          </div>
        </section>
      </ScrollReveal>

      <section className="swiss-closing">
        <h2>
          Keep your focus in <span>view.</span>
        </h2>
        <Button href="/download">Download VELIQ</Button>
      </section>
    </Shell>
  );
}
