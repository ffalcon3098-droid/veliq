import React from 'react';
import { ArrowRight, LockKeyhole, QrCode, Smartphone, Sparkles, Wifi } from 'lucide-react';
import { Shell } from '../components/LayoutShell';
import { PageHero, SiteLink } from '../components/SiteLink';

export function Companion() {
  return (
    <Shell>
      <PageHero
        eyebrow="LAN COMPANION"
        title={
          <>
            Control your desktop from <span>any phone or tablet.</span>
          </>
        }
        copy="Pair over local Wi-Fi using a self-signed HTTPS/WSS server and QR code. No app store install, no external relay servers, and explicit desktop pairing confirmation."
      />

      <div className="v-container" style={{ paddingBottom: 64, display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div className="v-bento-grid">
          <article className="v-card">
            <span className="v-card-icon">
              <QrCode size={18} />
            </span>
            <h3>Instant QR Pairing</h3>
            <p>
              Scan the QR code from VELIQ Settings to open the responsive web Companion on iOS, Android, or iPadOS over your local network.
            </p>
          </article>
          <article className="v-card">
            <span className="v-card-icon">
              <Smartphone size={18} />
            </span>
            <h3>Triage &amp; Safe Macros</h3>
            <p>
              Approve or deny AI agent actions while away from your keyboard, control media playback, and trigger safe workspace macros.
            </p>
          </article>
          <article className="v-card">
            <span className="v-card-icon">
              <Sparkles size={18} />
            </span>
            <h3>QA Canvas Annotations</h3>
            <p>
              Capture screenshots from your desktop, sketch visual annotations on your tablet or phone, and send them straight back to your workspace notes.
            </p>
          </article>
        </div>

        <div className="v-docs-grid">
          <div className="v-card">
            <span className="v-card-icon">
              <LockKeyhole size={18} />
            </span>
            <h3>Single-Use WebSocket Tickets</h3>
            <p>
              Every Companion session requires explicit desktop approval and authenticates with short-lived single-use tickets over local TLS.
            </p>
          </div>
          <div className="v-card">
            <span className="v-card-icon">
              <Wifi size={18} />
            </span>
            <h3>Zero External Cloud</h3>
            <p>
              Traffic stays strictly inside your LAN subnet (`192.168.x.x` / `10.x.x.x`). Disable the Companion server anytime with one toggle.
            </p>
          </div>
        </div>

        <div className="v-cta-band" style={{ margin: 0 }}>
          <div>
            <h2>Included free inside VELIQ.</h2>
            <p>Enable LAN Companion anytime from Settings → Companion.</p>
          </div>
          <SiteLink href="/download" className="v-btn v-btn-primary v-btn-lg">
            <span>Download VELIQ v0.5.0</span>
            <ArrowRight size={15} />
          </SiteLink>
        </div>
      </div>
    </Shell>
  );
}
