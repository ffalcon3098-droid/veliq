import React, { useEffect, useRef, useState } from 'react';

const BASELINE_DOWNLOADS = 24;

let cachedCount: number | null = null;
let fetchPromise: Promise<number> | null = null;
const listeners = new Set<(n: number) => void>();

function notifyAll(n: number) {
  cachedCount = n;
  listeners.forEach((fn) => fn(n));
}

async function fetchLiveDownloads(force = false): Promise<number> {
  if (!force && cachedCount !== null) return cachedCount;
  if (!force && fetchPromise) return fetchPromise;
  fetchPromise = fetch('/api/stats', { headers: { accept: 'application/json' } })
    .then((r) => (r.ok ? r.json() : null))
    .then((data: { downloads?: unknown } | null) => {
      const val =
        data && typeof data.downloads === 'number' && Number.isFinite(data.downloads)
          ? Math.max(BASELINE_DOWNLOADS, Math.floor(data.downloads))
          : cachedCount ?? BASELINE_DOWNLOADS;
      notifyAll(val);
      return val;
    })
    .catch(() => cachedCount ?? BASELINE_DOWNLOADS)
    .finally(() => {
      fetchPromise = null;
    });
  return fetchPromise;
}

export function bumpOptimisticDownload(): void {
  const next = (cachedCount ?? BASELINE_DOWNLOADS) + 1;
  notifyAll(next);
  window.setTimeout(() => {
    void fetchLiveDownloads(true);
  }, 2500);
}

interface LiveDownloadCounterProps {
  variant?: 'inline' | 'pill';
  suffix?: string;
}

export const LiveDownloadCounter: React.FC<LiveDownloadCounterProps> = ({
  variant = 'pill',
  suffix,
}) => {
  const [target, setTarget] = useState<number>(cachedCount ?? BASELINE_DOWNLOADS);
  const [display, setDisplay] = useState<number>(cachedCount ?? BASELINE_DOWNLOADS);
  const prevDisplayRef = useRef<number>(cachedCount ?? BASELINE_DOWNLOADS);

  useEffect(() => {
    listeners.add(setTarget);
    void fetchLiveDownloads();
    return () => {
      listeners.delete(setTarget);
    };
  }, []);

  useEffect(() => {
    const startVal = prevDisplayRef.current;
    const endVal = target;
    if (startVal === endVal) return;

    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      prevDisplayRef.current = endVal;
      setDisplay(endVal);
      return;
    }

    const duration = Math.min(900, Math.max(320, Math.abs(endVal - startVal) * 45));
    const started = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const p = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      const current = Math.round(startVal + (endVal - startVal) * eased);
      prevDisplayRef.current = current;
      setDisplay(current);
      if (p < 1) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [target]);

  const formatted = display.toLocaleString('en-US');

  if (variant === 'inline') {
    return (
      <span className="live-counter-inline" title="Live verified Windows downloads">
        <i className="live-counter-dot" aria-hidden="true" />
        <b className="live-counter-num">{formatted}</b>
        {suffix ?? ' downloads'}
      </span>
    );
  }

  return (
    <span className="live-counter-pill" title="Live verified Windows downloads">
      <i className="live-counter-dot" aria-hidden="true" />
      <b className="live-counter-num">{formatted}</b>
      <span>{suffix ?? 'downloads'}</span>
    </span>
  );
};
