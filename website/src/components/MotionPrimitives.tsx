import React, { useEffect, useRef, useState } from 'react';

export function Reveal({
  children,
  delay = 0,
  variant = 'up',
  className = '',
}: {
  children: React.ReactNode;
  delay?: number;
  variant?: 'up' | 'scale' | 'left';
  className?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) {
      setVisible(true);
      return;
    }
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setVisible(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            obs.disconnect();
            break;
          }
        }
      },
      { threshold: 0.1, rootMargin: '0px 0px -36px 0px' },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`v-reveal v-reveal-${variant} ${visible ? 'is-visible' : ''} ${className}`}
      style={{ transitionDelay: `${delay}ms` }}
    >
      {children}
    </div>
  );
}

export function SpotlightCard({
  children,
  className = '',
  style,
}: {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  const ref = useRef<HTMLElement | null>(null);

  const handleMove = (e: React.MouseEvent<HTMLElement>) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    el.style.setProperty('--mx', `${x}px`);
    el.style.setProperty('--my', `${y}px`);
  };

  return (
    <article
      ref={ref}
      className={`v-card v-spotlight-card ${className}`}
      style={style}
      onMouseMove={handleMove}
    >
      {children}
    </article>
  );
}

const TICKER_ITEMS = [
  'AUTO-BSP TILING',
  '1–5 WORKSPACES',
  'NATIVE SYSTEM TRAY ^',
  'DISPLAYS 60–240Hz & ROTATE',
  '2-TAB TASK MANAGER',
  'PER-APP COREAUDIO MIXER',
  '10 THEMES + 2.5K WALLPAPERS',
  'AI CODING CLIS + SWARM ×4',
  'OFFLINE WINRT OCR',
  'FILES + LIVE INSPECTOR',
  'MINIMAL ASCII SCREENSAVER',
  '1-CLICK WINDOWS RESTORE',
];

export function CapabilityMarquee() {
  return (
    <div className="v-marquee-band" aria-label="VELIQ v0.6.4 core capabilities">
      <div className="v-marquee-track">
        {[...TICKER_ITEMS, ...TICKER_ITEMS].map((item, idx) => (
          <span key={`${item}-${idx}`} className="v-marquee-pill">
            <i className="v-marquee-dot" aria-hidden="true" />
            {item}
          </span>
        ))}
      </div>
    </div>
  );
}
