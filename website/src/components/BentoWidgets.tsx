import React, { useMemo, useState } from 'react';
import { Globe2, Monitor } from 'lucide-react';
import { BENTO_WIDGETS, type WidgetCategory } from '../data/productData';
import { Eyebrow } from './SiteLink';

const CATEGORIES: { id: WidgetCategory; label: string }[] = [
  { id: 'all', label: 'All 15 Modules' },
  { id: 'devops', label: 'Dev Ops (5)' },
  { id: 'craft', label: 'Craft & Focus (6)' },
  { id: 'system', label: 'System & Native (4)' },
];

export function BentoWidgets() {
  const [category, setCategory] = useState<WidgetCategory>('all');
  const [selectedId, setSelectedId] = useState<string>('ports');

  const filtered = useMemo(
    () => (category === 'all' ? BENTO_WIDGETS : BENTO_WIDGETS.filter((w) => w.category === category)),
    [category]
  );

  const activeWidget =
    filtered.find((w) => w.id === selectedId) ?? filtered[0] ?? BENTO_WIDGETS[0];

  const activeCatIndex = CATEGORIES.findIndex((c) => c.id === category);

  return (
    <section className="bento-widgets-section" aria-label="15 Built-in Developer Widgets">
      <div className="bento-head">
        <div>
          <Eyebrow>15 BUILT-IN DEVELOPER WIDGETS</Eyebrow>
          <h2>
            Every signal your workflow needs, <span>anchored cleanly.</span>
          </h2>
          <p className="bento-sub">
            Click any module below to inspect its live dock popover—plus native Multi-Monitor AppBar support at 100%–150% DPI and EN / TR / ES / DE localization.
          </p>
        </div>

        <div className="bento-filter-bar" role="tablist" aria-label="Filter developer widgets">
          <span
            className="bento-filter-pill"
            aria-hidden="true"
            style={{ transform: `translateX(${activeCatIndex * 100}%)` }}
          />
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={category === cat.id}
              className={category === cat.id ? 'is-active' : ''}
              onClick={() => setCategory(cat.id)}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      <div className="bento-inspector" aria-live="polite">
        <div className="bento-inspector-left">
          <span className="bento-inspector-kicker">
            <activeWidget.Icon size={15} aria-hidden="true" />
            {activeWidget.category.toUpperCase()} WIDGET · #{activeWidget.id}
          </span>
          <h3>{activeWidget.name}</h3>
          <p>{activeWidget.summary}</p>
        </div>
        <div className="bento-inspector-card">
          <div className="bento-card-top">
            <code>{activeWidget.previewBadge}</code>
            <span className="bento-live-dot">LIVE IN DOCK</span>
          </div>
          <p className="bento-card-detail">{activeWidget.previewDetail}</p>
          <div className="bento-card-actions">
            {activeWidget.actions.map((act) => (
              <span key={act}>{act}</span>
            ))}
          </div>
        </div>
      </div>

      <div className="bento-grid">
        {filtered.map((widget) => {
          const isSelected = activeWidget.id === widget.id;
          return (
            <button
              key={widget.id}
              type="button"
              aria-pressed={isSelected}
              className={`bento-card ${isSelected ? 'is-selected' : ''}`}
              onClick={() => setSelectedId(widget.id)}
            >
              <div className="bento-card-head">
                <span className="bento-card-icon">
                  <widget.Icon size={16} aria-hidden="true" />
                </span>
                <span className="bento-card-cat">{widget.category}</span>
              </div>
              <strong>{widget.name}</strong>
              <small>{widget.summary}</small>
              <span className="bento-card-badge">{widget.previewBadge}</span>
            </button>
          );
        })}
      </div>

      <div className="bento-native-strip">
        <span>
          <Monitor size={15} aria-hidden="true" />
          <strong>Multi-Monitor &amp; 125%–150% DPI</strong> — Per-monitor Windows AppBar space reservation &amp; scaling
        </span>
        <span>
          <Globe2 size={15} aria-hidden="true" />
          <strong>EN · TR · ES · DE Native UI</strong> — Instant localization across Dock, Atelier Studio &amp; Agent Center
        </span>
      </div>
    </section>
  );
}
