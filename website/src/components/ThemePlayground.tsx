import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Palette, Sparkles } from 'lucide-react';
import {
  CURATED_THEMES,
  buildWallpaperBackdrop,
  type WallpaperStyle,
} from '../data/themesData';
import { useSiteTheme } from './SiteThemeContext';

const WP_STYLES: WallpaperStyle[] = [
  'aurora',
  'ridges',
  'waves',
  'orbital',
  'dunes',
  'sakura',
  'minimal',
];

function slug(s: string): string {
  return (
    s
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'custom-theme'
  );
}

export function ThemePlayground() {
  const { theme, setThemeById } = useSiteTheme();
  const [name, setName] = useState(`${theme.name} Remix`);
  const [author, setAuthor] = useState('@you');
  const [bgHex, setBgHex] = useState(theme.bgHex);
  const [accentHex, setAccentHex] = useState(theme.accentHex);
  const [secondaryHex, setSecondaryHex] = useState(theme.secondaryHex);
  const [wpStyle, setWpStyle] = useState<WallpaperStyle>(theme.wallpaperStyle);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setName(`${theme.name} Remix`);
    setBgHex(theme.bgHex);
    setAccentHex(theme.accentHex);
    setSecondaryHex(theme.secondaryHex);
    setWpStyle(theme.wallpaperStyle);
  }, [theme.id]);

  const jsonOutput = useMemo(
    () =>
      JSON.stringify(
        {
          id: slug(name),
          name: name.trim() || 'Custom Theme',
          author: author.trim() || '@community',
          bgHex,
          accentHex,
          secondaryHex,
          wallpaperStyle: wpStyle,
        },
        null,
        2
      ),
    [name, author, bgHex, accentHex, secondaryHex, wpStyle]
  );

  const previewBackdrop = useMemo(
    () => buildWallpaperBackdrop(bgHex, accentHex, secondaryHex, wpStyle),
    [bgHex, accentHex, secondaryHex, wpStyle]
  );

  const handleCopy = () => {
    navigator.clipboard?.writeText(jsonOutput).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <section id="themes" className="v-section">
      <div className="v-container">
        <div className="v-section-head">
          <div className="v-eyebrow">
            <span className="v-eyebrow-dot" /> 10 CURATED THEMES + AUTO 2.5K WALLPAPERS
          </div>
          <h2>
            Pick a theme. Your desktop &amp; <span>2.5K wallpaper</span> morph together.
          </h2>
          <p>
            Click any palette below to preview it live across this site—or customize colors and art style in the Community Studio and copy a 7-line JSON directly into VELIQ.
          </p>
        </div>

        <div className="v-themes-grid">
          {CURATED_THEMES.map((t) => {
            const active = theme.id === t.id;
            return (
              <button
                key={t.id}
                type="button"
                className={`v-theme-card ${active ? 'is-active' : ''}`}
                onClick={() => setThemeById(t.id)}
              >
                <div
                  className="v-theme-art"
                  style={{
                    background: buildWallpaperBackdrop(
                      t.bgHex,
                      t.accentHex,
                      t.secondaryHex,
                      t.wallpaperStyle
                    ),
                  }}
                >
                  <span
                    style={{
                      alignSelf: 'flex-start',
                      padding: '2px 6px',
                      borderRadius: 999,
                      fontSize: 9,
                      fontFamily: 'var(--v-font-mono)',
                      background: `${t.bgElevatedHex}D8`,
                      color: t.accentHex,
                      border: `1px solid ${t.borderHex}`,
                    }}
                  >
                    {t.wallpaperStyle}
                  </span>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <span style={{ width: 10, height: 10, borderRadius: 999, background: t.accentHex }} />
                    <span style={{ width: 10, height: 10, borderRadius: 999, background: t.secondaryHex }} />
                  </div>
                </div>
                <div className="v-theme-card-body">
                  <div className="v-theme-card-head">
                    <strong>{t.name}</strong>
                    <span>{t.badge}</span>
                  </div>
                  <small>{t.tagline}</small>
                </div>
              </button>
            );
          })}
        </div>

        {/* Live Community Theme Studio Generator */}
        <div className="v-studio-split">
          <div className="v-studio-controls">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Palette size={16} style={{ color: 'var(--v-accent)' }} />
              <strong style={{ fontSize: 15 }}>Community Theme Studio · Live Generator</strong>
            </div>
            <p style={{ margin: 0, fontSize: 13.5, color: 'var(--v-text-muted)' }}>
              Drop any 7-line <code>.json</code> into <code>%APPDATA%\veliq\themes\</code> or import it inside VELIQ’s built-in visual Theme Studio. VELIQ auto-derives contrast, borders, terminal schemes, and a crisp 2560×1440 wallpaper.
            </p>

            <div className="v-studio-inputs">
              <label className="v-input-group">
                <span>Theme Name</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label className="v-input-group">
                <span>Author</span>
                <input
                  type="text"
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                />
              </label>
            </div>

            <div className="v-color-pickers">
              <label className="v-input-group">
                <span>Background</span>
                <div className="v-color-box">
                  <input type="color" value={bgHex} onChange={(e) => setBgHex(e.target.value.toUpperCase())} />
                  <span>{bgHex}</span>
                </div>
              </label>
              <label className="v-input-group">
                <span>Accent</span>
                <div className="v-color-box">
                  <input type="color" value={accentHex} onChange={(e) => setAccentHex(e.target.value.toUpperCase())} />
                  <span>{accentHex}</span>
                </div>
              </label>
              <label className="v-input-group">
                <span>Secondary</span>
                <div className="v-color-box">
                  <input type="color" value={secondaryHex} onChange={(e) => setSecondaryHex(e.target.value.toUpperCase())} />
                  <span>{secondaryHex}</span>
                </div>
              </label>
            </div>

            <div className="v-input-group">
              <span>Automatic 2.5K Wallpaper Style</span>
              <div className="v-wp-style-row">
                {WP_STYLES.map((st) => (
                  <button
                    key={st}
                    type="button"
                    className={`v-wp-pill ${wpStyle === st ? 'is-active' : ''}`}
                    onClick={() => setWpStyle(st)}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="v-json-panel">
            <div className="v-json-preview" style={{ background: previewBackdrop }}>
              <span
                style={{
                  fontFamily: 'var(--v-font-mono)',
                  fontSize: 11,
                  padding: '3px 8px',
                  borderRadius: 6,
                  background: 'rgba(0,0,0,0.52)',
                  color: accentHex,
                }}
              >
                <Sparkles size={10} style={{ display: 'inline', marginRight: 4 }} />
                2560×1440 · {wpStyle}
              </span>
              <button type="button" className="v-copy-mini" onClick={handleCopy}>
                {copied ? <Check size={12} /> : <Copy size={12} />}
                <span>{copied ? 'Copied JSON!' : 'Copy .veliq-theme.json'}</span>
              </button>
            </div>
            <pre className="v-code-block">{jsonOutput}</pre>
          </div>
        </div>
      </div>
    </section>
  );
}
