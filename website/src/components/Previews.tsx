import React from 'react';

export function DockPreview() {
  return (
    <div className="hero-dock-wallpaper">
      <iframe
        src="/dock-preview.html?scene=editorial&theme=split-islands"
        title="Interactive VELIQ Dock demo"
        className="live-dock-frame"
      />
    </div>
  );
}

export function AgentPreview() {
  return (
    <figure className="agent-preview">
      <iframe
        src="/dock-preview.html?view=agent-center"
        title="Interactive VELIQ Agent Center demo"
        loading="lazy"
      />
      <figcaption>Interactive demo · Vibe, Workspace &amp; Connect views with simulated sessions</figcaption>
    </figure>
  );
}

export function CompanionPreview() {
  return (
    <div className="companion-real">
      <div className="companion-real-frame">
        <div className="companion-frame-bar" aria-hidden="true">
          <span />
          <span />
          <span />
          <b>VELIQ COMPANION</b>
        </div>
        <iframe
          src="/companion-preview.html?demo=1"
          title="Interactive VELIQ Companion dashboard demo"
          loading="lazy"
        />
      </div>
    </div>
  );
}
