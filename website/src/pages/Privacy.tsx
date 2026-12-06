import React from 'react';
import { LockKeyhole, Shield } from 'lucide-react';
import { Shell } from '../components/LayoutShell';
import { PageHero } from '../components/SiteLink';

export function Privacy() {
  return (
    <Shell>
      <PageHero
        eyebrow="PRIVACY & SECURITY"
        title={
          <>
            Your desktop.
            <br />
            Your <span>data.</span>
          </>
        }
        copy="VELIQ is built local-first from the ground up—zero accounts, zero cloud analytics, and reversible Windows customizations."
      />

      <div className="v-container" style={{ paddingBottom: 64, display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div className="v-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="v-card-icon">
              <LockKeyhole size={18} />
            </span>
            <h3 style={{ margin: 0 }}>Desktop Application Storage</h3>
          </div>
          <p>
            Settings, custom themes, generated 2.5K wallpapers, workspace snapshots, notes, and AI agent session logs are stored exclusively inside your local Windows <code>%APPDATA%\veliq</code> directory (SQLite + JSON). Agent hooks communicate locally over Windows named pipe <code>\\.\pipe\veliq-agent-events</code>. Optional API tokens (such as GitHub PAT) are stored in Windows Credential Manager (<code>CredWriteW</code>), never plaintext.
          </p>
        </div>

        <div className="v-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="v-card-icon">
              <Shield size={18} />
            </span>
            <h3 style={{ margin: 0 }}>Security Hardening &amp; Reversible Tweaks</h3>
          </div>
          <p>
            All community theme manifests are strictly validated (blocking control characters, invalid hex colors, and UNC network paths). Every Windows accent palette, wallpaper, folder icon, and HKCU debloat tweak creates a local backup before applying so <strong>Restore Windows</strong> reverts cleanly in one click. Updates from <code>veliq-releases</code> are verified cryptographically via Minisign.
          </p>
        </div>

        <div className="v-card">
          <h3>Website</h3>
          <p>
            <code>veliq.online</code> has no accounts, no cookies, and no third-party ad trackers. Only aggregate, deduplicated installer download counts are stored in Cloudflare Workers KV to display the public user counter.
          </p>
          <small style={{ color: 'var(--v-text-dim)', fontFamily: 'var(--v-font-mono)' }}>
            Last updated: December 6, 2026
          </small>
        </div>
      </div>
    </Shell>
  );
}
