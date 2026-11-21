import React, { useState } from 'react';
import { Layers3, Shield, SplitSquareHorizontal } from 'lucide-react';
import { DOCK_ARCHITECTURES } from '../data/productData';
import { Eyebrow } from './SiteLink';

export function ArchitectureShowcase() {
  const [archIdx, setArchIdx] = useState(0);
  const [splitApps, setSplitApps] = useState(true);
  const [taskbarMode, setTaskbarMode] = useState<'replacement' | 'standard'>('replacement');
  const active = DOCK_ARCHITECTURES[archIdx];

  return (
    <section className="arch-showcase-section" aria-label="4 Native Dock Architectures">
      <div className="arch-showcase-header">
        <div>
          <Eyebrow>4 NATIVE DOCK ARCHITECTURES</Eyebrow>
          <h2>
            One engine. Four distinct <span>surfaces.</span>
          </h2>
        </div>
        <div className="arch-mode-toggles" role="group" aria-label="Dock behavior options">
          <button
            type="button"
            className={`arch-toggle-chip ${splitApps ? 'is-active' : ''}`}
            aria-pressed={splitApps}
            onClick={() => setSplitApps((v) => !v)}
          >
            <SplitSquareHorizontal size={13} aria-hidden="true" />
            Split Pinned &amp; Open
          </button>
          <button
            type="button"
            className={`arch-toggle-chip ${taskbarMode === 'replacement' ? 'is-active' : ''}`}
            aria-pressed={taskbarMode === 'replacement'}
            onClick={() =>
              setTaskbarMode((m) => (m === 'replacement' ? 'standard' : 'replacement'))
            }
          >
            <Shield size={13} aria-hidden="true" />
            {taskbarMode === 'replacement' ? 'Taskbar Replacement (Crash-Safe)' : 'Floating Standard'}
          </button>
        </div>
      </div>

      <div className="arch-switcher-wrap">
        <div className="arch-tab-bar" role="tablist" aria-label="Choose a VELIQ dock architecture">
          <span
            className="arch-sliding-pill"
            aria-hidden="true"
            style={{ transform: `translateX(${archIdx * 100}%)` }}
          />
          {DOCK_ARCHITECTURES.map((arch, idx) => (
            <button
              key={arch.id}
              type="button"
              role="tab"
              aria-selected={archIdx === idx}
              className={`arch-tab-btn ${archIdx === idx ? 'is-active' : ''}`}
              onClick={() => setArchIdx(idx)}
            >
              <span>{arch.name}</span>
              <small>{arch.tagline}</small>
            </button>
          ))}
        </div>
      </div>

      <div
        className={`arch-stage is-${active.id}`}
        style={{ background: active.previewBg }}
        key={active.id}
      >
        <div className="arch-stage-meta">
          <div className="arch-stage-copy">
            <span className="arch-badge">
              <Layers3 size={12} aria-hidden="true" /> {active.chrome}
            </span>
            <h3>{active.name}</h3>
            <p>{active.description}</p>
          </div>
          <div className="arch-spec-pills">
            <span>
              <b>Zones</b>
              <small>{active.zones}</small>
            </span>
            <span>
              <b>Best for</b>
              <small>{active.bestFor}</small>
            </span>
            <span>
              <b>Mode</b>
              <small>
                {taskbarMode === 'replacement'
                  ? 'AppBar + taskbar_recovery.json'
                  : 'Floating overlay'}
              </small>
            </span>
          </div>
        </div>

        <div className={`arch-dock-mockup is-${active.id}`} aria-label={`${active.name} dock preview`}>
          <div className="arch-dock-cluster is-left">
            <span className="arch-dock-start" title="Windows Start">⊞</span>
            <div className="arch-dock-apps">
              <span className="arch-app-tile is-editor is-running">
                <img src="/dock-app-editor.png" alt="Editor" width="22" height="22" />
                <i className="arch-dot is-active" aria-hidden="true" />
              </span>
              <span className="arch-app-tile is-term is-running">
                <img src="/dock-app-terminal.png" alt="Terminal" width="22" height="22" />
                <i className="arch-dot" aria-hidden="true" />
              </span>
              {splitApps && <span className="arch-split-sep" aria-hidden="true" />}
              <span className="arch-app-tile">
                <img src="/dock-app-browser.png" alt="Browser" width="22" height="22" />
              </span>
              <span className="arch-app-tile">
                <img src="/dock-app-files.png" alt="Files" width="22" height="22" />
              </span>
            </div>
          </div>

          <div className="arch-dock-cluster is-center">
            <span className="arch-agent-pill">
              <i className="arch-pulse-dot" aria-hidden="true" />
              <b>3 Agents</b>
              <small>CC · CX · CU</small>
            </span>
            <span className="arch-widget-chip">14% CPU</span>
            <span className="arch-widget-chip">:1420</span>
          </div>

          <div className="arch-dock-cluster is-right">
            <span className="arch-macro-chip" title="Macro Ring (Ctrl+Alt+L)">S · 1</span>
            <span className="arch-clock-chip">13:42</span>
          </div>
        </div>
      </div>
    </section>
  );
}
