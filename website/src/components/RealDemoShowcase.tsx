import React, { useState } from 'react';
import { MonitorPlay, Sliders } from 'lucide-react';
import { LiveDesktopStage } from './LiveDesktopStage';

export function RealDemoShowcase() {
  const [mode, setMode] = useState<'video' | 'sandbox'>('video');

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
          <video
            className="v-real-video-el"
            autoPlay
            loop
            muted
            playsInline
            controls
            preload="metadata"
            poster="/veliq-demo-poster.jpg"
          >
            <source src="/veliq-demo.webm" type="video/webm" />
            <source src="/veliq-demo.mp4" type="video/mp4" />
          </video>
          <div className="v-real-video-caption">
            <span>
              <strong>100% Real Windows 11 Capture</strong> · Zero mockups · Live 2.5K Themes · AI &amp; Tools · 2-Tab Task Manager · Displays · Audio Mixer · System Tray · Files + Inspector
            </span>
          </div>
        </div>
      ) : (
        <LiveDesktopStage />
      )}
    </div>
  );
}
