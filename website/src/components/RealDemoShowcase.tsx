import React, { useMemo, useRef, useState } from 'react';
import { MonitorPlay, Pause, Play, Sliders } from 'lucide-react';
import { LiveDesktopStage } from './LiveDesktopStage';

interface VideoChapter {
  id: string;
  label: string;
  start: number;
  end: number;
}

const CHAPTERS: VideoChapter[] = [
  { id: 'desktop', label: 'Desktop', start: 0, end: 2.0 },
  { id: 'themes', label: 'Live 2.5K Themes', start: 2.0, end: 8.2 },
  { id: 'ai', label: 'AI & Tools', start: 8.2, end: 11.4 },
  { id: 'tm', label: 'Task Manager', start: 11.4, end: 14.3 },
  { id: 'displays', label: 'Displays Hz', start: 14.3, end: 15.6 },
  { id: 'tray', label: 'Audio & Tray ^', start: 15.6, end: 18.0 },
  { id: 'files', label: 'Files + Inspector', start: 18.0, end: 23.4 },
];

export function RealDemoShowcase() {
  const [mode, setMode] = useState<'video' | 'sandbox'>('video');
  const [currentTime, setCurrentTime] = useState(0);
  const [paused, setPaused] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const activeChapter = useMemo(() => {
    for (let i = CHAPTERS.length - 1; i >= 0; i--) {
      if (currentTime >= CHAPTERS[i].start - 0.15) return CHAPTERS[i];
    }
    return CHAPTERS[0];
  }, [currentTime]);

  const jumpTo = (sec: number) => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.currentTime = sec;
    if (vid.paused) {
      void vid.play().catch(() => {});
      setPaused(false);
    }
    setCurrentTime(sec);
  };

  const togglePlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      void vid.play().catch(() => {});
      setPaused(false);
    } else {
      vid.pause();
      setPaused(true);
    }
  };

  return (
    <div className="v-showcase-wrap">
      <div className="v-showcase-switcher" role="tablist" aria-label="VELIQ Preview Mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'video'}
          className={`v-showcase-tab ${mode === 'video' ? 'is-active' : ''}`}
          onClick={() => setMode('video')}
        >
          <span className="v-live-dot" aria-hidden="true" />
          <MonitorPlay size={14} aria-hidden="true" />
          <span>Real Windows 11 Capture (60 FPS)</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'sandbox'}
          className={`v-showcase-tab ${mode === 'sandbox' ? 'is-active' : ''}`}
          onClick={() => setMode('sandbox')}
        >
          <Sliders size={14} aria-hidden="true" />
          <span>Interactive Theme Sandbox</span>
        </button>
      </div>

      {mode === 'video' ? (
        <div className="v-real-video-frame">
          <div className="v-video-hud-top">
            <span className="v-video-badge">
              <span className="v-live-dot" aria-hidden="true" />
              REAL WINDOWS 11 · 1080P 60 FPS · ZERO MOCKUPS
            </span>
            <button
              type="button"
              className="v-video-play-pill"
              onClick={togglePlay}
              aria-label={paused ? 'Play demo video' : 'Pause demo video'}
            >
              {paused ? <Play size={11} /> : <Pause size={11} />}
              <span>{paused ? 'Play' : 'Playing'}</span>
            </button>
          </div>

          <video
            ref={videoRef}
            className="v-real-video-el"
            autoPlay
            loop
            muted
            playsInline
            controls
            preload="metadata"
            poster="/veliq-demo-poster.jpg"
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onPause={() => setPaused(true)}
            onPlay={() => setPaused(false)}
          >
            <source src="/veliq-demo.webm" type="video/webm" />
            <source src="/veliq-demo.mp4" type="video/mp4" />
          </video>

          <div className="v-chapter-rail" role="group" aria-label="Jump to feature in video">
            {CHAPTERS.map((ch) => {
              const isActive = activeChapter.id === ch.id;
              const pct = isActive
                ? Math.max(0, Math.min(100, ((currentTime - ch.start) / Math.max(0.5, ch.end - ch.start)) * 100))
                : 0;
              return (
                <button
                  key={ch.id}
                  type="button"
                  className={`v-chapter-btn ${isActive ? 'is-active' : ''}`}
                  onClick={() => jumpTo(ch.start)}
                >
                  <span className="v-chapter-progress" style={{ width: `${pct}%` }} aria-hidden="true" />
                  <span className="v-chapter-label">{ch.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <LiveDesktopStage />
      )}
    </div>
  );
}
