import React, { useState } from 'react';
import {
  Activity,
  Bot,
  Calendar,
  Check,
  Cpu,
  FolderDown,
  HardDrive,
  Layers,
  ListTodo,
  Monitor,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  Wifi,
} from 'lucide-react';

type HeroPanel = 'system' | 'workspaces' | 'calendar' | 'notes';

export function DualSurfaceHeroPreview() {
  const [panel, setPanel] = useState<HeroPanel>('system');

  return (
    <div className="ds-hero-desktop" role="region" aria-label="VELIQ Dual-Surface Interactive Preview">
      {/* Subtle ambient desktop wallpaper */}
      <div className="ds-wallpaper" aria-hidden="true" />

      {/* 1. CENTERED FLOATING TOP BAR */}
      <div className="ds-topbar-wrap">
        <div className="ds-topbar-pill">
          <button
            type="button"
            className={`ds-tb-btn ${panel === 'workspaces' ? 'is-active' : ''}`}
            onClick={() => setPanel('workspaces')}
          >
            <Layers size={12} />
            <span>Dev</span>
          </button>

          <button type="button" className="ds-tb-btn" onClick={() => setPanel('system')}>
            <i className="ds-dot is-ok" />
            <Bot size={12} />
          </button>

          <span className="ds-tb-sep" />

          <button
            type="button"
            className={`ds-tb-btn ds-tb-clock ${panel === 'calendar' ? 'is-active' : ''}`}
            onClick={() => setPanel('calendar')}
          >
            <strong>15:48</strong>
            <i className="ds-clock-dot" />
            <span>Fri 4 Dec</span>
          </button>

          <span className="ds-tb-sep" />

          <button
            type="button"
            className={`ds-tb-btn ${panel === 'notes' ? 'is-active' : ''}`}
            onClick={() => setPanel('notes')}
          >
            <ListTodo size={12} />
            <span className="ds-count">3</span>
          </button>

          <button
            type="button"
            className={`ds-tb-btn ds-tb-sys ${panel === 'system' ? 'is-active' : ''}`}
            onClick={() => setPanel('system')}
          >
            <span className="ds-m is-ok">
              <i />
              <em>C</em>
              <b>16%</b>
            </span>
            <span className="ds-m is-warn">
              <i />
              <em>R</em>
              <b>62%</b>
            </span>
            <span className="ds-m is-ok">
              <i />
              <em>G</em>
              <b>9%</b>
            </span>
          </button>

          <span className="ds-tb-ctrl">
            <Wifi size={11} />
            <Volume2 size={11} />
            <SlidersHorizontal size={11} />
          </span>

          <span className="ds-tb-ico">
            <Search size={11} />
          </span>
          <span className="ds-tb-ico">
            <Settings size={11} />
          </span>
        </div>
      </div>

      {/* 2. INTERACTIVE FLOATING POPOVER */}
      <div className="ds-popover-stage">
        {panel === 'system' && (
          <div className="ds-card">
            <div className="ds-card-head">
              <span>
                <Activity size={13} /> System Monitor
              </span>
              <small>Live · CPU / RAM / GPU</small>
            </div>
            <div className="ds-metric-row is-ok">
              <div className="ds-metric-meta">
                <span>
                  <Cpu size={11} /> CPU <em>Optimal</em>
                </span>
                <strong>16%</strong>
              </div>
              <div className="ds-bar">
                <i style={{ width: '16%' }} />
              </div>
            </div>
            <div className="ds-metric-row is-warn">
              <div className="ds-metric-meta">
                <span>
                  <HardDrive size={11} /> RAM <small>19.8 / 32 GB</small>
                </span>
                <strong>62%</strong>
              </div>
              <div className="ds-bar">
                <i style={{ width: '62%' }} />
              </div>
            </div>
            <div className="ds-metric-row is-ok">
              <div className="ds-metric-meta">
                <span>
                  <Monitor size={11} /> GPU <small>Radeon · 1.8 / 8 GB</small>
                </span>
                <strong>9%</strong>
              </div>
              <div className="ds-bar">
                <i style={{ width: '9%' }} />
              </div>
            </div>
          </div>
        )}

        {panel === 'workspaces' && (
          <div className="ds-card">
            <div className="ds-card-head">
              <span>
                <Layers size={13} /> Workspaces
              </span>
              <small>Virtual Desktops &amp; Spaces</small>
            </div>
            <div className="ds-ws-grid">
              <div className="ds-ws-tile is-active">
                <span className="ds-ws-num">01</span>
                <div className="ds-wire">
                  <i />
                  <i />
                </div>
                <strong>Development</strong>
                <small>4 windows · Active</small>
              </div>
              <div className="ds-ws-tile">
                <span className="ds-ws-num">02</span>
                <div className="ds-wire is-single">
                  <i />
                </div>
                <strong>Deep Focus</strong>
                <small>2 windows</small>
              </div>
            </div>
          </div>
        )}

        {panel === 'calendar' && (
          <div className="ds-card">
            <div className="ds-card-head">
              <span>
                <Calendar size={13} /> December 2026
              </span>
              <small>Click any day to schedule</small>
            </div>
            <div className="ds-cal-mini">
              {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
                <span key={`${d}-${i}`} className="ds-cal-wd">
                  {d}
                </span>
              ))}
              {Array.from({ length: 14 }, (_, i) => i + 1).map((day) => (
                <span
                  key={day}
                  className={`ds-cal-cell ${day === 4 ? 'is-today' : ''} ${day === 7 || day === 11 ? 'has-dot' : ''}`}
                >
                  {day}
                </span>
              ))}
            </div>
          </div>
        )}

        {panel === 'notes' && (
          <div className="ds-card">
            <div className="ds-card-head">
              <span>
                <ListTodo size={13} /> Notes &amp; To-Dos
              </span>
              <small>1-click Deep Vibe focus</small>
            </div>
            <div className="ds-note-list">
              <div className="ds-note-row">
                <span className="ds-chk is-done">
                  <Check size={9} />
                </span>
                <span className="is-done">Dual-surface Top Bar &amp; App Dock</span>
              </div>
              <div className="ds-note-row">
                <span className="ds-chk" />
                <span>Ship v0.4.0 website &amp; Cloudflare deploy</span>
                <Sparkles size={11} className="ds-focus-ico" />
              </div>
              <div className="ds-note-row">
                <span className="ds-chk" />
                <span>Review GPU telemetry sparklines</span>
                <Sparkles size={11} className="ds-focus-ico" />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Interactive Panel Switcher Hint */}
      <div className="ds-hint-pills">
        {(
          [
            ['system', 'CPU / RAM / GPU'],
            ['workspaces', 'Workspaces'],
            ['calendar', 'Calendar'],
            ['notes', 'Notes & Focus'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`ds-hint-btn ${panel === id ? 'is-active' : ''}`}
            onClick={() => setPanel(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 3. PURE BOTTOM APP DOCK */}
      <div className="ds-dock-wrap">
        <div className="ds-dock-pill">
          <span className="ds-dock-app is-start">⊞</span>
          <span className="ds-dock-sep" />
          <span className="ds-dock-app is-pinned">
            <i style={{ background: '#eab308' }} />
            <b className="ds-ind" />
          </span>
          <span className="ds-dock-app is-pinned">
            <i style={{ background: '#38bdf8' }} />
          </span>
          <span className="ds-dock-app is-pinned">
            <i style={{ background: '#f97316' }} />
            <b className="ds-ind" />
          </span>
          <span className="ds-dock-sep" />
          <span className="ds-dock-app is-active-app">
            <i style={{ background: '#e2e8f0' }} />
            <b className="ds-ind is-active" />
          </span>
          <span className="ds-dock-app">
            <i style={{ background: '#64748b' }} />
            <b className="ds-ind" />
          </span>
          <span className="ds-dock-sep" />
          <span className="ds-dock-app is-dl" title="Downloads Stack">
            <FolderDown size={15} />
          </span>
        </div>
      </div>
    </div>
  );
}
