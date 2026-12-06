import React, { useMemo, useState } from 'react';
import {
  Activity,
  Calculator,
  Code2,
  Cpu,
  FileCode2,
  FileImage,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  LayoutGrid,
  Monitor,
  Search,
  Terminal,
} from 'lucide-react';
import { CURATED_THEMES, buildWallpaperBackdrop } from '../data/themesData';
import { useSiteTheme } from './SiteThemeContext';

type StageView = 'desktop' | 'files' | 'launcher' | 'monitor';

const DEMO_FILES = [
  {
    name: 'theme_sync.rs',
    kind: 'code' as const,
    size: '14.2 KB',
    lang: 'Rust',
    content: `pub fn sync_global_themes(preset: &str) {\n  let pal = resolve_palette(preset);\n  ensure_quarz_wallpaper_png(&pal); // 2560x1440\n  apply_win11_accent_palette(pal.dwm_rgb);\n  apply_terminal_and_editors(&pal);\n}`,
  },
  {
    name: 'cyber-mint.veliq-theme.json',
    kind: 'code' as const,
    size: '0.4 KB',
    lang: 'JSON',
    content: `{\n  "id": "cyber-mint",\n  "name": "Cyber Mint",\n  "bgHex": "#0E1418",\n  "accentHex": "#34D399",\n  "secondaryHex": "#38BDF8",\n  "wallpaperStyle": "aurora"\n}`,
  },
  {
    name: 'quarz-v4-wallpaper.png',
    kind: 'image' as const,
    size: '2560×1440',
    lang: 'PNG · 2.5K',
    content: '',
  },
  {
    name: 'README.md',
    kind: 'code' as const,
    size: '2.1 KB',
    lang: 'Markdown',
    content: `# VELIQ v0.5 Desktop Shell\n- Full-width AppBar Waybar (zero overlap)\n- 10 curated themes + 2.5K auto-wallpapers\n- Visual Theme Studio & 6-line JSON import\n- 100% local-first, 1-click reversible`,
  },
];

const DEMO_PROCS = [
  { name: 'Rust Analyzer', cpu: 14.2, ram: 842, count: 2 },
  { name: 'Browser', cpu: 8.6, ram: 1240, count: 14 },
  { name: 'VS Code', cpu: 4.1, ram: 690, count: 6 },
  { name: 'Windows Terminal', cpu: 1.4, ram: 118, count: 2 },
  { name: 'veliq.exe', cpu: 0.3, ram: 38, count: 1 },
];

function evalSimpleMath(expr: string): string | null {
  const cleaned = expr.trim().replace(/,/g, '.');
  if (!cleaned || !/^[0-9+\-*/().\s]+$/.test(cleaned) || !/[+\-*/]/.test(cleaned)) {
    return null;
  }
  try {
    let pos = 0;
    const ws = () => { while (pos < cleaned.length && cleaned[pos] === ' ') pos++; };
    const parseExpr = (): number => {
      let v = parseTerm();
      while (true) {
        ws();
        if (cleaned[pos] === '+') { pos++; v += parseTerm(); }
        else if (cleaned[pos] === '-') { pos++; v -= parseTerm(); }
        else break;
      }
      return v;
    };
    const parseTerm = (): number => {
      let v = parseFactor();
      while (true) {
        ws();
        if (cleaned[pos] === '*') { pos++; v *= parseFactor(); }
        else if (cleaned[pos] === '/') { pos++; v /= parseFactor(); }
        else break;
      }
      return v;
    };
    const parseFactor = (): number => {
      ws();
      if (cleaned[pos] === '(') {
        pos++;
        const v = parseExpr();
        ws();
        if (cleaned[pos] !== ')') throw new Error(')');
        pos++;
        return v;
      }
      if (cleaned[pos] === '-') { pos++; return -parseFactor(); }
      const s = pos;
      while (pos < cleaned.length && /[0-9.]/.test(cleaned[pos])) pos++;
      if (s === pos) throw new Error('nan');
      return Number(cleaned.slice(s, pos));
    };
    const r = parseExpr();
    ws();
    if (pos !== cleaned.length || !Number.isFinite(r)) return null;
    return Number.isInteger(r) ? String(r) : String(Number(r.toFixed(4)));
  } catch {
    return null;
  }
}

export function LiveDesktopStage() {
  const { theme, setThemeById } = useSiteTheme();
  const [view, setView] = useState<StageView>('desktop');
  const [selectedFileIdx, setSelectedFileIdx] = useState(0);
  const [searchQuery, setSearchQuery] = useState('1920*1080');
  const [procSort, setProcSort] = useState<'cpu' | 'ram'>('cpu');

  const wallpaperBg = useMemo(
    () =>
      buildWallpaperBackdrop(
        theme.bgHex,
        theme.accentHex,
        theme.secondaryHex,
        theme.wallpaperStyle
      ),
    [theme]
  );

  const mathAnswer = useMemo(() => evalSimpleMath(searchQuery), [searchQuery]);
  const sortedProcs = useMemo(() => {
    return [...DEMO_PROCS].sort((a, b) =>
      procSort === 'cpu' ? b.cpu - a.cpu : b.ram - a.ram
    );
  }, [procSort]);

  const featuredThemes = CURATED_THEMES.slice(0, 6);
  const activeFile = DEMO_FILES[selectedFileIdx] ?? DEMO_FILES[0];

  const barStyle: React.CSSProperties = {
    background: `${theme.bgElevatedHex}E8`,
    border: `1px solid ${theme.borderHex}`,
    color: theme.fgHex,
  };

  return (
    <div className="v-stage-shell">
      <div className="v-stage-controls">
        <div className="v-stage-tabs" role="tablist" aria-label="Interactive desktop previews">
          {(
            [
              ['desktop', 'Desktop & HUD', Monitor],
              ['files', 'Files + Inspector', FolderOpen],
              ['launcher', 'Start + Calc', Search],
              ['monitor', 'Task Manager', Activity],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={view === id}
              className={`v-stage-tab ${view === id ? 'is-active' : ''}`}
              onClick={() => setView(id)}
            >
              <Icon size={13} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="v-stage-themes" aria-label="Live theme switcher">
          {featuredThemes.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`v-stage-theme-chip ${theme.id === t.id ? 'is-active' : ''}`}
              onClick={() => setThemeById(t.id)}
            >
              <i style={{ background: t.accentHex }} />
              <span>{t.name.split(' ')[0]}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="v-desktop-canvas" style={{ background: wallpaperBg }}>
        {/* Simulated Full-Width AppBar Waybar */}
        <div className="v-sim-waybar" style={barStyle}>
          <div className="v-sim-wb-left">
            <span style={{ color: theme.accentHex, fontWeight: 800 }}>◆</span>
            <span className="v-sim-pill">
              <Folder size={11} style={{ color: theme.accentHex }} />
              Files
            </span>
            <span className="v-sim-pill">
              <LayoutGrid size={11} />
              Workspaces · 2
            </span>
          </div>
          <div className="v-sim-wb-center" style={{ color: theme.accentHex }}>
            23:18 · Sun 6 Dec
          </div>
          <div className="v-sim-wb-right">
            <span className="v-sim-pill" style={{ color: theme.accentHex }}>
              {theme.name}
            </span>
            <span className="v-sim-pill">C 18% · R 42% · G 9%</span>
          </div>
        </div>

        {/* Interactive Center Window / Desktop Stage */}
        <div className="v-sim-main">
          {view === 'desktop' && (
            <div className="v-sim-desktop-grid">
              <div className="v-sim-hud" style={barStyle}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, opacity: 0.78 }}>
                  <span style={{ color: theme.accentHex }}>● {theme.name.toUpperCase()}</span>
                  <span>2.5K AUTO BG</span>
                </div>
                <div>
                  <div className="v-sim-hud-clock" style={{ color: theme.fgHex }}>
                    23:18
                  </div>
                  <div style={{ fontSize: 11, opacity: 0.65, marginTop: 4 }}>
                    Sunday, December 6
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                  {[
                    ['CPU', 18],
                    ['RAM', 42],
                    ['GPU', 9],
                  ].map(([lbl, pct]) => (
                    <div key={String(lbl)} className="v-sim-meter">
                      <span style={{ opacity: 0.65 }}>{lbl}</span>
                      <div className="v-sim-track">
                        <span style={{ width: `${pct}%`, background: theme.accentHex }} />
                      </div>
                      <span style={{ textAlign: 'right' }}>{pct}%</span>
                    </div>
                  ))}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9.5, opacity: 0.55 }}>
                  <span>TILING</span>
                  <span>CTRL+ALT+ARROWS</span>
                </div>
              </div>

              <div className="v-sim-window" style={barStyle}>
                <div className="v-sim-win-head">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                    <Terminal size={13} style={{ color: theme.accentHex }} />
                    <span>Windows Terminal — Synced Palette</span>
                  </span>
                  <span style={{ fontFamily: 'var(--v-font-mono)', fontSize: 10.5, color: theme.secondaryHex }}>
                    {theme.badge}
                  </span>
                </div>
                <pre className="v-sim-code" style={{ margin: 12, color: theme.fgHex }}>
                  <span style={{ color: theme.accentHex }}>$</span> veliq theme apply {theme.id}
                  {'\n'}
                  <span style={{ color: theme.secondaryHex }}>✓</span> Generated 2560×1440 {theme.wallpaperStyle} wallpaper
                  {'\n'}
                  <span style={{ color: theme.secondaryHex }}>✓</span> Synced Windows 11 DWM &amp; Explorer AccentPalette
                  {'\n'}
                  <span style={{ color: theme.secondaryHex }}>✓</span> Updated Windows Terminal, VS Code &amp; Cursor
                  {'\n'}
                  <span style={{ color: theme.secondaryHex }}>✓</span> Top Bar AppBar reserved (0px window overlap)
                </pre>
              </div>
            </div>
          )}

          {view === 'files' && (
            <div className="v-sim-window" style={barStyle}>
              <div className="v-sim-win-head">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <FolderOpen size={13} style={{ color: theme.accentHex }} />
                  <span>Files · C:\Projects\veliq</span>
                </span>
                <span style={{ fontFamily: 'var(--v-font-mono)', fontSize: 10.5, opacity: 0.7 }}>
                  Click any file to inspect live
                </span>
              </div>
              <div className="v-sim-files-grid">
                <div className="v-sim-files-side">
                  <span style={{ fontSize: 10, opacity: 0.5, fontFamily: 'var(--v-font-mono)' }}>PLACES</span>
                  {['Home', 'Desktop', 'Downloads', 'Documents', 'Projects'].map((p, i) => (
                    <div
                      key={p}
                      style={{
                        padding: '5px 8px',
                        borderRadius: 7,
                        background: i === 4 ? `${theme.accentHex}24` : 'transparent',
                        color: i === 4 ? theme.accentHex : 'inherit',
                      }}
                    >
                      {p}
                    </div>
                  ))}
                </div>
                <div className="v-sim-files-list">
                  {DEMO_FILES.map((f, idx) => (
                    <button
                      key={f.name}
                      type="button"
                      className={`v-sim-file-row ${selectedFileIdx === idx ? 'is-sel' : ''}`}
                      onClick={() => setSelectedFileIdx(idx)}
                    >
                      {f.kind === 'image' ? (
                        <FileImage size={14} style={{ color: theme.secondaryHex }} />
                      ) : f.name.endsWith('.md') ? (
                        <FileText size={14} style={{ opacity: 0.7 }} />
                      ) : (
                        <FileCode2 size={14} style={{ color: theme.accentHex }} />
                      )}
                      <span>{f.name}</span>
                      <span style={{ fontFamily: 'var(--v-font-mono)', fontSize: 10.5, opacity: 0.65, textAlign: 'right' }}>
                        {f.size}
                      </span>
                    </button>
                  ))}
                </div>
                <div className="v-sim-inspector">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: 12 }}>{activeFile.name}</strong>
                    <span
                      style={{
                        fontFamily: 'var(--v-font-mono)',
                        fontSize: 9.5,
                        padding: '2px 6px',
                        borderRadius: 5,
                        background: `${theme.accentHex}22`,
                        color: theme.accentHex,
                      }}
                    >
                      {activeFile.lang}
                    </span>
                  </div>
                  {activeFile.kind === 'image' ? (
                    <div
                      style={{
                        height: 155,
                        borderRadius: 10,
                        background: wallpaperBg,
                        border: `1px solid ${theme.borderHex}`,
                        display: 'flex',
                        alignItems: 'flex-end',
                        padding: 10,
                        fontFamily: 'var(--v-font-mono)',
                        fontSize: 10,
                      }}
                    >
                      2560 × 1440 · Space for Lightbox
                    </div>
                  ) : (
                    <pre className="v-sim-code" style={{ color: theme.fgHex }}>
                      {activeFile.content}
                    </pre>
                  )}
                </div>
              </div>
            </div>
          )}

          {view === 'launcher' && (
            <div className="v-sim-window" style={{ ...barStyle, maxWidth: 620 }}>
              <div className="v-sim-win-head" style={{ gap: 10 }}>
                <Search size={14} style={{ color: theme.accentHex, flexShrink: 0 }} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Try live calculator or search"
                  placeholder="Search apps or calculate (e.g. 1920*1080)..."
                  style={{
                    flex: 1,
                    background: 'transparent',
                    border: 'none',
                    color: theme.fgHex,
                    fontSize: 13,
                    outline: 'none',
                  }}
                />
                <span style={{ fontFamily: 'var(--v-font-mono)', fontSize: 10, opacity: 0.6 }}>
                  WIN KEY
                </span>
              </div>
              <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
                {mathAnswer && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 12px',
                      borderRadius: 10,
                      background: `${theme.accentHex}1F`,
                      border: `1px solid ${theme.accentHex}55`,
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                      <Calculator size={14} style={{ color: theme.accentHex }} />
                      <span style={{ opacity: 0.75 }}>{searchQuery} =</span>
                      <strong style={{ fontFamily: 'var(--v-font-mono)', fontSize: 16, color: theme.accentHex }}>
                        {mathAnswer}
                      </strong>
                    </span>
                    <span style={{ fontFamily: 'var(--v-font-mono)', fontSize: 10, opacity: 0.7 }}>
                      Enter → Copy
                    </span>
                  </div>
                )}

                <div>
                  <div style={{ fontSize: 10, fontFamily: 'var(--v-font-mono)', opacity: 0.55, marginBottom: 6 }}>
                    RUNNING NOW
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {['VS Code', 'Windows Terminal', 'Browser', 'Files'].map((app) => (
                      <span
                        key={app}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '5px 10px',
                          borderRadius: 999,
                          background: 'rgba(255,255,255,0.05)',
                          border: `1px solid ${theme.borderHex}`,
                          fontSize: 11.5,
                        }}
                      >
                        <i
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: 999,
                            background: theme.accentHex,
                            display: 'inline-block',
                          }}
                        />
                        {app}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {view === 'monitor' && (
            <div className="v-sim-window" style={{ ...barStyle, maxWidth: 660 }}>
              <div className="v-sim-win-head">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <Activity size={14} style={{ color: theme.accentHex }} />
                  <span>Task Manager · 16 Threads · Uptime 4h 22m</span>
                </span>
                <div style={{ display: 'inline-flex', gap: 6 }}>
                  <button
                    type="button"
                    className="v-copy-mini"
                    onClick={() => setProcSort('cpu')}
                    style={{ borderColor: procSort === 'cpu' ? theme.accentHex : undefined }}
                  >
                    Sort CPU
                  </button>
                  <button
                    type="button"
                    className="v-copy-mini"
                    onClick={() => setProcSort('ram')}
                    style={{ borderColor: procSort === 'ram' ? theme.accentHex : undefined }}
                  >
                    Sort RAM
                  </button>
                </div>
              </div>
              <div className="v-sim-tm-body">
                <div className="v-sim-tm-cards">
                  <div className="v-sim-tm-card">
                    <div style={{ fontSize: 10, opacity: 0.65, display: 'flex', gap: 5, alignItems: 'center' }}>
                      <Cpu size={11} /> CPU
                    </div>
                    <strong style={{ fontSize: 18, color: theme.accentHex }}>18%</strong>
                  </div>
                  <div className="v-sim-tm-card">
                    <div style={{ fontSize: 10, opacity: 0.65, display: 'flex', gap: 5, alignItems: 'center' }}>
                      <HardDrive size={11} /> RAM
                    </div>
                    <strong style={{ fontSize: 18, color: theme.secondaryHex }}>13.4 / 32 GB</strong>
                  </div>
                  <div className="v-sim-tm-card">
                    <div style={{ fontSize: 10, opacity: 0.65, display: 'flex', gap: 5, alignItems: 'center' }}>
                      <Monitor size={11} /> GPU
                    </div>
                    <strong style={{ fontSize: 18 }}>9%</strong>
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {sortedProcs.map((p) => {
                    const heat = procSort === 'cpu' ? Math.min(100, p.cpu * 5) : Math.min(100, (p.ram / 1400) * 100);
                    return (
                      <div key={p.name} className="v-sim-proc-row">
                        <span className="v-sim-proc-heat" style={{ width: `${heat}%`, background: `${theme.accentHex}20` }} />
                        <span style={{ position: 'relative' }}>
                          {p.name} <em style={{ fontStyle: 'normal', opacity: 0.55, fontSize: 10.5 }}>×{p.count}</em>
                        </span>
                        <span style={{ position: 'relative', textAlign: 'right', fontFamily: 'var(--v-font-mono)' }}>
                          {p.cpu.toFixed(1)}%
                        </span>
                        <span style={{ position: 'relative', textAlign: 'right', fontFamily: 'var(--v-font-mono)', opacity: 0.78 }}>
                          {p.ram} MB
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Simulated Pure Bottom App Dock */}
        <div className="v-sim-dock-wrap">
          <div className="v-sim-dock" style={barStyle}>
            <button
              type="button"
              className="v-sim-dock-icon"
              title="Start Menu"
              onClick={() => setView('launcher')}
              style={{ color: theme.accentHex }}
            >
              <LayoutGrid size={16} />
            </button>
            <button
              type="button"
              className="v-sim-dock-icon is-open"
              title="Files + Live Inspector"
              onClick={() => setView('files')}
            >
              <FolderOpen size={16} />
            </button>
            <button
              type="button"
              className="v-sim-dock-icon is-open"
              title="Code Editor"
              onClick={() => setView('desktop')}
            >
              <Code2 size={16} />
            </button>
            <button
              type="button"
              className="v-sim-dock-icon is-open"
              title="Terminal"
              onClick={() => setView('desktop')}
            >
              <Terminal size={16} />
            </button>
            <button
              type="button"
              className="v-sim-dock-icon"
              title="Task Manager"
              onClick={() => setView('monitor')}
            >
              <Activity size={16} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
