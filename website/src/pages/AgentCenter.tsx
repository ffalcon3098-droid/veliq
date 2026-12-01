import React, { useState } from 'react';
import { Check, CheckCircle2, Copy, Plug, Sparkles, Terminal } from 'lucide-react';
import { AI_PROVIDERS, DOCKCTL_EXAMPLES } from '../data/productData';
import { ApprovalRibbonDemo } from '../components/ApprovalRibbonDemo';
import { Shell } from '../components/LayoutShell';
import { AgentPreview } from '../components/Previews';
import { ScrollReveal } from '../components/ScrollReveal';
import { Button, Eyebrow, PageHero, SectionTitle } from '../components/SiteLink';

export function AgentCenter() {
  const [cliIdx, setCliIdx] = useState(0);
  const [copied, setCopied] = useState(false);
  const activeCli = DOCKCTL_EXAMPLES[cliIdx];

  const handleCopy = () => {
    navigator.clipboard?.writeText(activeCli.cmd).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  return (
    <Shell>
      <PageHero
        eyebrow="LOCAL MULTI-PROVIDER MONITORING"
        title={
          <>
            Every agent.
            <br />
            One calm <span>command center.</span>
          </>
        }
        copy="Six focused tabs—Pico AI, Notes, Agents, Work, Flows, and Link—with live dock Approval Ribbons, persistent local LLM chat, Dev Port Radar, and local dockctl CLI + MCP integration."
      />

      <ScrollReveal>
        <ApprovalRibbonDemo />
      </ScrollReveal>

      <ScrollReveal>
        <section className="section agent-page-show">
          <div className="show-copy">
            <Eyebrow>PICO AI · AGENTS · WORK · FLOWS · LINK</Eyebrow>
            <h2>
              Keep the signal.
              <br />
              Lose the tab juggling.
            </h2>
            <div className="agent-flow-cards">
              <div>
                <b>1. Pico AI &amp; Notes</b>
                <p>Local LLM chat with persistent disk history, document Vault search, and workspace-scoped Notes that survive panel closes mid-stream.</p>
              </div>
              <div>
                <b>2. Agents, Work &amp; Flows</b>
                <p>Live Allow/Deny approval cards, Deep Vibe sprint timer, Dev Port Radar, Git WIP checkpoints, and local automation Flows.</p>
              </div>
              <div>
                <b>3. Link (AI Connect)</b>
                <p>1-click hooks for 5 AI CLIs, automatic named-pipe bridging for PicoCode &amp; PicoStudio, plus QR Mobile Companion pairing.</p>
              </div>
            </div>
            <Button href="/docs#agents">Read the setup guide</Button>
          </div>
          <AgentPreview />
        </section>
      </ScrollReveal>

      <ScrollReveal>
        <section className="section status-section">
          <SectionTitle
            eyebrow="A SHARED LANGUAGE"
            title={
              <>
                Know what each
                <br />
                status <span>means.</span>
              </>
            }
          />
          <div className="status-grid">
            {[
              ['working', 'Working', 'A provider reported active work via local hook or pipe event.'],
              ['approval', 'Needs approval', 'Session paused for an inline Allow / Deny tool decision on the dock or Companion.'],
              ['done', 'Completed', 'The latest lifecycle event marks the task complete.'],
              ['error', 'Error', 'A provider reported an error state that needs attention.'],
              ['idle', 'Idle', 'A session has no active work running right now.'],
              ['disconnected', 'Disconnected', 'The local session is no longer connected.'],
            ].map(([s, label, desc]) => (
              <div className="status-explain" key={s}>
                <span className={`status status-${s}`}>
                  <i />
                  {label}
                </span>
                <p>{desc}</p>
              </div>
            ))}
          </div>
        </section>
      </ScrollReveal>

      <ScrollReveal>
        <section className="section provider-section">
          <SectionTitle
            eyebrow="1-CLICK LOCAL HOOK INTEGRATIONS"
            title={
              <>
                Built around your
                <br />
                <span>7 coding tools.</span>
              </>
            }
            copy="VELIQ’s Hook Manager writes safe, reversible local hooks (with .veliq.bak backups), while PicoCode and PicoStudio auto-connect over the VELIQ named pipe."
          />
          <div className="provider-cards">
            {AI_PROVIDERS.map((a) => (
              <div key={a.name}>
                <i className={`tool-glyph ${a.tone}`}>{a.code[0]}</i>
                <b>{a.name}</b>
                <span>
                  {a.config} · {a.approval ? 'Inline Allow/Deny' : 'Live lifecycle'}
                </span>
                <CheckCircle2 aria-hidden="true" />
              </div>
            ))}
          </div>

          <div className="dockctl-showcase">
            <div className="dockctl-tabs-head">
              <div className="dockctl-tab-row" role="tablist" aria-label="dockctl CLI subcommands">
                {DOCKCTL_EXAMPLES.map((item, idx) => (
                  <button
                    key={item.cmd}
                    type="button"
                    role="tab"
                    aria-selected={cliIdx === idx}
                    className={cliIdx === idx ? 'is-active' : ''}
                    onClick={() => setCliIdx(idx)}
                  >
                    <Terminal size={12} aria-hidden="true" />
                    <code>{item.cmd}</code>
                  </button>
                ))}
              </div>
              <button type="button" className="dockctl-copy-btn" onClick={handleCopy}>
                {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                {copied ? 'Copied' : `Copy ${activeCli.cmd}`}
              </button>
            </div>
            <div className="dockctl-terminal-wrap" role="tabpanel">
              <div className="dockctl-terminal-meta">
                <span>
                  <Plug size={12} aria-hidden="true" /> {activeCli.label}
                </span>
                <span>\\.\pipe\veliq-agent-events</span>
              </div>
              <pre className="dockctl-terminal-card" aria-label={`${activeCli.cmd} output`}>
                {activeCli.output}
              </pre>
            </div>
          </div>
        </section>
      </ScrollReveal>

      <section className="swiss-closing">
        <h2>
          Make agent activity feel <span>manageable.</span>
        </h2>
        <Button href="/download">Get VELIQ</Button>
      </section>
    </Shell>
  );
}
