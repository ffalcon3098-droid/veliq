import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Maximize2, X } from 'lucide-react';
import { Reveal } from './MotionPrimitives';

const REAL_SHOTS = [
  {
    src: '/screens/real-themes.jpg',
    tag: 'THEMES + 2.5K ART',
    title: 'Live System-Wide Theme Cascade',
    desc: 'Gruvbox Matte, Catppuccin Mocha, Tokyo Night & 7 more themes auto-generating bespoke 2560×1440 wallpapers and syncing DWM, Terminal & VS Code.',
  },
  {
    src: '/screens/real-ai-tools.jpg',
    tag: 'AI & TOOLS HUB',
    title: 'AI Coding CLIs, Swarms & Capture',
    desc: '1-click install/launch for Claude Code, Codex, Gemini CLI, OpenCode, Aider & Ollama, plus TDL/TSL Dev Layouts, Offline WinRT OCR & MP4 Recorder.',
  },
  {
    src: '/screens/real-task-manager.jpg',
    tag: 'TASK MANAGER',
    title: '2-Tab Processes & Live Performance',
    desc: 'Real-time CPU, Memory, and GPU VRAM area charts alongside a searchable 60-process table with Pause/Live freeze and safe 2-step End Task.',
  },
  {
    src: '/screens/real-displays.jpg',
    tag: 'WIN32 DISPLAYS',
    title: 'Native Resolution, Hz & Rotation',
    desc: 'Control multi-monitor resolution, 60–240Hz refresh rates, 0°–270° rotation with CDS_TEST validation, and PC/Extend/Duplicate topology.',
  },
  {
    src: '/screens/real-system-tray.jpg',
    tag: 'SYSTEM TRAY ^',
    title: 'Active Tray Apps + Hidden Icons',
    desc: 'Left-click ^ to inspect & focus running background tray apps with real icons; right-click to summon native Windows 11 Hidden Icons Overflow.',
  },
  {
    src: '/screens/real-files-inspector.jpg',
    tag: 'FILES + INSPECTOR',
    title: 'Multi-Tab Explorer & Space QuickLook',
    desc: 'Unified titlebar tabs, Ctrl+L editable path bar, right-click context menu, and collapsible Live Inspector for code, folders, and images.',
  },
];

export function RealGalleryStrip() {
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  useEffect(() => {
    if (lightboxIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxIdx(null);
      else if (e.key === 'ArrowRight') setLightboxIdx((i) => (i === null ? 0 : (i + 1) % REAL_SHOTS.length));
      else if (e.key === 'ArrowLeft')
        setLightboxIdx((i) => (i === null ? 0 : (i - 1 + REAL_SHOTS.length) % REAL_SHOTS.length));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxIdx]);

  const active = lightboxIdx !== null ? REAL_SHOTS[lightboxIdx] : null;

  return (
    <section className="v-section">
      <div className="v-container">
        <Reveal>
          <div className="v-section-head">
            <div className="v-eyebrow">
              <span className="v-eyebrow-dot" /> REAL WINDOWS 11 CAPTURES
            </div>
            <h2>
              Zero mockups. <span>Every pixel is live Win32.</span>
            </h2>
            <p>
              Captured directly from VELIQ v0.6.4 running on Windows 11. Click any screen to inspect full-resolution 1080p detail.
            </p>
          </div>
        </Reveal>

        <div className="v-shot-grid">
          {REAL_SHOTS.map((shot, idx) => (
            <Reveal key={shot.src} delay={idx * 65} variant="scale">
              <button
                type="button"
                className="v-shot-card"
                onClick={() => setLightboxIdx(idx)}
                aria-label={`Inspect ${shot.title}`}
              >
                <div className="v-shot-media">
                  <img src={shot.src} alt={shot.title} loading="lazy" decoding="async" />
                  <span className="v-shot-zoom" aria-hidden="true">
                    <Maximize2 size={13} />
                  </span>
                </div>
                <div className="v-shot-body">
                  <span className="v-tag">{shot.tag}</span>
                  <h3>{shot.title}</h3>
                  <p>{shot.desc}</p>
                </div>
              </button>
            </Reveal>
          ))}
        </div>
      </div>

      {active && lightboxIdx !== null && (
        <div
          className="v-lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={active.title}
          onClick={() => setLightboxIdx(null)}
        >
          <div className="v-lightbox-modal" onClick={(e) => e.stopPropagation()}>
            <div className="v-lightbox-head">
              <div>
                <span className="v-tag">{active.tag}</span>
                <strong>{active.title}</strong>
              </div>
              <div className="v-lightbox-controls">
                <button
                  type="button"
                  className="v-lightbox-btn"
                  aria-label="Previous screenshot"
                  onClick={() => setLightboxIdx((lightboxIdx - 1 + REAL_SHOTS.length) % REAL_SHOTS.length)}
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  className="v-lightbox-btn"
                  aria-label="Next screenshot"
                  onClick={() => setLightboxIdx((lightboxIdx + 1) % REAL_SHOTS.length)}
                >
                  <ChevronRight size={16} />
                </button>
                <button
                  type="button"
                  className="v-lightbox-btn"
                  aria-label="Close preview"
                  onClick={() => setLightboxIdx(null)}
                >
                  <X size={16} />
                </button>
              </div>
            </div>
            <img src={active.src} alt={active.title} className="v-lightbox-img" />
            <p className="v-lightbox-desc">{active.desc}</p>
          </div>
        </div>
      )}
    </section>
  );
}
