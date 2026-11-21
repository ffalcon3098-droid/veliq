import React from 'react';
import { LockKeyhole } from 'lucide-react';
import { Shell } from '../components/LayoutShell';
import { PageHero } from '../components/SiteLink';

export function Privacy() {
  return (
    <Shell>
      <PageHero
        eyebrow="PRIVACY"
        title={
          <>
            Your workspace.
            <br />
            Your <span>data.</span>
          </>
        }
        copy="An overview of how VELIQ’s local-first design handles workspace information."
      />
      <section className="section privacy-content">
        <div className="privacy-note">
          <LockKeyhole aria-hidden="true" />
          <span>
            <b>Designed for local use</b>
            <small>The VELIQ desktop app stores settings, SQLite agent state, and layouts on your Windows device.</small>
          </span>
        </div>
        <article>
          <h2>Website</h2>
          <p>
            This static website does not require an account to browse and contains no sign-up forms, ad trackers, or remote telemetry beacons. Cloudflare Pages may process standard web request headers to serve static assets.
          </p>
          <h2>Desktop application</h2>
          <p>
            VELIQ keeps dock settings, layout snapshots, project notes, QA annotations, and agent session events locally inside your Windows AppData directory (SQLite + JSON). Agent hook events travel over a local Windows named pipe (<code>\\.\pipe\veliq-agent-events</code>). Optional tokens (such as GitHub PATs) are stored via Windows Credential Manager (<code>CredWriteW</code>).
          </p>
          <h2>Optional connected features &amp; updates</h2>
          <p>
            Optional telemetry widgets (such as Weather via Open-Meteo or GitHub Activity) only fetch external APIs when explicitly configured and enabled by you. Local Companion pairing stays on your LAN over self-signed HTTPS/WSS with explicit desktop confirmation and single-use WebSocket tickets. App updates are fetched from <code>veliq-releases</code> and verified with VELIQ’s Minisign public key.
          </p>
          <small className="privacy-updated">Last updated: November 21, 2026</small>
        </article>
      </section>
    </Shell>
  );
}
