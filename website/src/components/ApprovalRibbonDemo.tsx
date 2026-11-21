import React, { useState } from 'react';
import { Check, RotateCcw, ShieldAlert, Sparkles, Terminal, X } from 'lucide-react';
import { Eyebrow } from './SiteLink';

interface PromptScenario {
  id: string;
  provider: string;
  toolName: string;
  summary: string;
  workspace: string;
  tone: string;
}

const SCENARIOS: PromptScenario[] = [
  {
    id: 'claude',
    provider: 'Claude Code',
    toolName: 'Bash',
    summary: 'cargo test --manifest-path src-tauri/Cargo.toml',
    workspace: 'veliq',
    tone: '#7c6b9c',
  },
  {
    id: 'cursor',
    provider: 'Cursor',
    toolName: 'EditFile',
    summary: 'Update src/components/DockShell/DockShell.tsx',
    workspace: 'veliq',
    tone: '#5b7db1',
  },
  {
    id: 'codex',
    provider: 'Codex CLI',
    toolName: 'Exec',
    summary: 'npm run build && node scripts/generate-routes.mjs',
    workspace: 'veliq-website',
    tone: '#2d94a2',
  },
];

export function ApprovalRibbonDemo() {
  const [scenarioIdx, setScenarioIdx] = useState(0);
  const [decision, setDecision] = useState<'pending' | 'allowed' | 'denied'>('pending');
  const current = SCENARIOS[scenarioIdx];

  const handleSelectScenario = (idx: number) => {
    setScenarioIdx(idx);
    setDecision('pending');
  };

  return (
    <section className="approval-demo-section" aria-label="Live AI Approval Ribbon demo">
      <div className="approval-demo-grid">
        <div className="approval-demo-copy">
          <Eyebrow>KILLER FEATURE · LIVE APPROVAL RIBBON</Eyebrow>
          <h2>
            Approve or deny AI tools <span>without leaving your flow.</span>
          </h2>
          <p>
            When Claude Code, Cursor, or Codex CLI pauses for permission, the VELIQ dock smoothly expands an inline <strong>Allow / Deny</strong> ribbon right above your taskbar zone—and returns to calm telemetry the moment you decide.
          </p>

          <div className="approval-provider-pills" role="group" aria-label="Simulate provider approval request">
            {SCENARIOS.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={scenarioIdx === idx}
                className={scenarioIdx === idx ? 'is-active' : ''}
                onClick={() => handleSelectScenario(idx)}
              >
                {item.provider}
              </button>
            ))}
          </div>
        </div>

        <div className="approval-stage">
          <div className="approval-stage-top">
            <span className="approval-stage-label">
              <Terminal size={13} aria-hidden="true" />
              {current.workspace} · \\.\pipe\veliq-agent-events
            </span>
            <button
              type="button"
              className="approval-reset-btn"
              onClick={() => setDecision('pending')}
              disabled={decision === 'pending'}
            >
              <RotateCcw size={12} aria-hidden="true" />
              Trigger Prompt
            </button>
          </div>

          <div className="approval-log-box" aria-live="polite">
            <div className="approval-log-line">
              <span className="approval-log-tag">HOOK</span>
              <span>
                <strong>{current.provider}</strong> emitted <code>PermissionRequest</code> ({current.toolName})
              </span>
            </div>
            <div className="approval-log-line is-cmd">
              <code>$ {current.summary}</code>
            </div>
            {decision === 'allowed' && (
              <div className="approval-log-line is-allowed">
                <Check size={13} aria-hidden="true" />
                <span>
                  Allowed via dock ribbon → agent resumed in <strong>{current.workspace}</strong>
                </span>
              </div>
            )}
            {decision === 'denied' && (
              <div className="approval-log-line is-denied">
                <X size={13} aria-hidden="true" />
                <span>
                  Denied via dock ribbon → tool call blocked safely before execution
                </span>
              </div>
            )}
          </div>

          <div className={`approval-dock-bar ${decision === 'pending' ? 'is-expanded' : 'is-calm'}`}>
            <div className="approval-dock-icons" aria-hidden="true">
              <img src="/dock-app-editor.png" alt="" width="24" height="24" />
              <img src="/dock-app-terminal.png" alt="" width="24" height="24" />
            </div>

            {decision === 'pending' ? (
              <div className="approval-ribbon-inline" role="alert">
                <span className="approval-pill-meta">
                  <span className="approval-alert-dot" style={{ background: current.tone }} />
                  <strong>{current.provider}</strong>
                  <span className="approval-tool-badge">{current.toolName}</span>
                </span>
                <span className="approval-summary-text" title={current.summary}>
                  {current.summary}
                </span>
                <div className="approval-btn-pair">
                  <button
                    type="button"
                    className="ribbon-btn is-allow"
                    onClick={() => setDecision('allowed')}
                  >
                    <Check size={13} aria-hidden="true" />
                    Allow
                  </button>
                  <button
                    type="button"
                    className="ribbon-btn is-deny"
                    onClick={() => setDecision('denied')}
                  >
                    <X size={13} aria-hidden="true" />
                    Deny
                  </button>
                </div>
              </div>
            ) : (
              <div className="approval-calm-state">
                {decision === 'allowed' ? (
                  <>
                    <Sparkles size={13} aria-hidden="true" />
                    <span>{current.provider} working · Deep telemetry active</span>
                  </>
                ) : (
                  <>
                    <ShieldAlert size={13} aria-hidden="true" />
                    <span>{current.provider} idle · Prompt safely declined</span>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
