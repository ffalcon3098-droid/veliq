import React from 'react';
import { ArrowRight, Bot, CheckCircle2, LockKeyhole, Shield, Terminal } from 'lucide-react';
import { AI_PROVIDERS } from '../data/productData';
import { Shell } from '../components/LayoutShell';
import { PageHero, SiteLink } from '../components/SiteLink';

export function AgentCenter() {
  return (
    <Shell>
      <PageHero
        eyebrow="AGENT CENTER"
        title={
          <>
            Local AI &amp; <span>7 coding CLI agents</span> in one calm bar.
          </>
        }
        copy="Approve or deny Claude Code, Codex CLI, Cursor, Antigravity, Gemini CLI, PicoCode, and PicoStudio tool calls right in the Top Bar—backed by a local Windows named pipe."
      />

      <div className="v-container" style={{ paddingBottom: 64, display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div className="v-bento-grid">
          <article className="v-card">
            <span className="v-card-icon">
              <Bot size={18} />
            </span>
            <h3>Pico AI Local Chat</h3>
            <p>
              Chat with local LLMs (Ollama / OpenAI-compatible endpoints) with disk-backed SQLite history, inline slash commands, desktop context mentions, and 1-click Deep Vibe focus sprints.
            </p>
          </article>
          <article className="v-card">
            <span className="v-card-icon">
              <Shield size={18} />
            </span>
            <h3>Inline Top Bar Approvals</h3>
            <p>
              When a coding agent requests permission to edit files or run shell commands, review and Allow or Deny directly from the Top Bar without switching windows.
            </p>
          </article>
          <article className="v-card">
            <span className="v-card-icon">
              <LockKeyhole size={18} />
            </span>
            <h3>Zero Cloud Relay</h3>
            <p>
              Events travel over <code>\\.\pipe\veliq-agent-events</code> into a local SQLite database. Nothing leaves your machine unless you explicitly talk to a remote model.
            </p>
          </article>
        </div>

        <div className="v-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="v-card-icon">
              <Terminal size={18} />
            </span>
            <h3 style={{ margin: 0 }}>Supported Coding Agent Providers</h3>
          </div>
          <div className="v-bento-grid" style={{ marginTop: 10 }}>
            {AI_PROVIDERS.map((p) => (
              <div
                key={p.name}
                style={{
                  padding: 14,
                  borderRadius: 12,
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid var(--v-border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>{p.name}</strong>
                  <span className="v-tag">{p.code}</span>
                </div>
                <code style={{ fontSize: 11, color: 'var(--v-text-muted)' }}>{p.config}</code>
                <span style={{ fontSize: 11.5, color: 'var(--v-accent)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <CheckCircle2 size={12} />
                  {p.approval ? 'Live Allow/Deny approvals' : 'Live activity telemetry'}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="v-cta-band" style={{ margin: 0 }}>
          <div>
            <h2>Connect your agents in one click.</h2>
            <p>Open Agent Center → Agents inside VELIQ to install hooks automatically.</p>
          </div>
          <SiteLink href="/download" className="v-btn v-btn-primary v-btn-lg">
            <span>Download VELIQ v0.5.0</span>
            <ArrowRight size={15} />
          </SiteLink>
        </div>
      </div>
    </Shell>
  );
}
