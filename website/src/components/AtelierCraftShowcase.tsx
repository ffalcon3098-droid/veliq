import React, { useState } from 'react';
import { ATELIER_SWATCHES, LANG_DEMO_SAMPLES } from '../data/productData';
import { SectionTitle } from './SiteLink';

export function AtelierCraftShowcase() {
  const [surface, setSurface] = useState<'parchment' | 'nocturne' | 'timeline'>('timeline');
  const [accent, setAccent] = useState<string>('#6C6396');
  const [radius, setRadius] = useState<number>(16);
  const [lang, setLang] = useState<'en' | 'tr' | 'es' | 'de'>('en');
  const resolvedDark = surface === 'nocturne';
  const langSample = LANG_DEMO_SAMPLES[lang];

  return (
    <section className="section atelier-craft-section">
      <SectionTitle
        eyebrow="ATELIER STUDIO CUSTOMIZATION"
        title={
          <>
            Shaped by your wallpaper
            <br />
            and time of <span>day.</span>
          </>
        }
        copy="Morph smoothly between Parchment, Nocturne, or automatic Timeline surfaces, pick an accent sampled from your Windows wallpaper, tune corner radius live, and preview EN / TR / ES / DE strings."
      />
      <div className="atelier-craft-grid">
        <div className="atelier-craft-controls">
          <div className="atelier-ctrl-block">
            <span className="atelier-ctrl-label" id="atelier-surface-lbl">
              Surface Mode
            </span>
            <div className="atelier-pill-row" role="group" aria-labelledby="atelier-surface-lbl">
              {([
                ['parchment', 'Parchment'],
                ['nocturne', 'Nocturne'],
                ['timeline', 'Timeline (06:30 / 19:00)'],
              ] as const).map(([id, lbl]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={surface === id}
                  className={surface === id ? 'is-selected' : ''}
                  onClick={() => setSurface(id)}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="atelier-ctrl-block">
            <span className="atelier-ctrl-label" id="atelier-lang-lbl">
              Desktop Language (EN · TR · ES · DE)
            </span>
            <div className="atelier-pill-row" role="group" aria-labelledby="atelier-lang-lbl">
              {(['en', 'tr', 'es', 'de'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  aria-pressed={lang === code}
                  className={lang === code ? 'is-selected' : ''}
                  onClick={() => setLang(code)}
                >
                  {LANG_DEMO_SAMPLES[code].code}
                </button>
              ))}
            </div>
          </div>

          <div className="atelier-ctrl-block">
            <span className="atelier-ctrl-label" id="atelier-swatch-lbl">
              Wallpaper Accent Palette
            </span>
            <div className="atelier-swatch-row" role="group" aria-labelledby="atelier-swatch-lbl">
              {ATELIER_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  title={hex}
                  aria-label={`Select accent ${hex}`}
                  aria-pressed={accent === hex}
                  className={`atelier-swatch ${accent === hex ? 'is-selected' : ''}`}
                  style={{ background: hex }}
                  onClick={() => setAccent(hex)}
                />
              ))}
            </div>
          </div>

          <div className="atelier-ctrl-block">
            <div className="atelier-slider-head">
              <label className="atelier-ctrl-label" htmlFor="atelier-radius-range">
                Element Corner Radius
              </label>
              <code>{radius}px</code>
            </div>
            <input
              id="atelier-radius-range"
              type="range"
              min={6}
              max={24}
              value={radius}
              aria-valuetext={`${radius} pixels`}
              onChange={(e) => setRadius(Number(e.target.value))}
            />
          </div>
        </div>

        <div
          className={`atelier-craft-stage ${resolvedDark ? 'is-nocturne' : ''}`}
          style={{ '--craft-accent': accent } as React.CSSProperties}
        >
          <div className="atelier-stage-glow" aria-hidden="true" />
          <div className="atelier-stage-menu" style={{ borderRadius: `${radius}px` }}>
            <strong>
              {langSample.editDock} · {surface === 'timeline' ? 'Timeline' : surface}
            </strong>
            <span>
              {langSample.agents} · {accent} · {langSample.code}
            </span>
          </div>
          <div className="atelier-stage-dock" style={{ borderRadius: `${radius}px` }}>
            <i />
            <i />
            <i />
            <span
              className="atelier-stage-pill"
              style={{ borderRadius: `${Math.max(6, radius - 4)}px` }}
            >
              S · {langSample.resume}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
