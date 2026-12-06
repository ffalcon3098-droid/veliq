import React, { useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Monitor,
  RefreshCw,
  Shield,
  Terminal,
} from 'lucide-react';
import { DOWNLOAD_ARTIFACTS } from '../data/productData';
import { Shell } from '../components/LayoutShell';
import { bumpOptimisticDownload, LiveDownloadCounter } from '../components/LiveDownloadCounter';
import { PageHero, SiteLink } from '../components/SiteLink';

export function Download() {
  const [copiedKey, setCopiedKey] = useState<'exe' | 'msi' | 'cmd' | null>(null);
  const [siteOrigin, setSiteOrigin] = useState('https://veliq.online');

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location?.origin) {
      setSiteOrigin(window.location.origin);
    }
  }, []);

  const psCommand = `irm '${siteOrigin}/install.ps1' | iex`;

  const copyValue = (key: 'exe' | 'msi' | 'cmd', value: string) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
  };

  return (
    <Shell>
      <PageHero
        eyebrow={`VELIQ v${DOWNLOAD_ARTIFACTS.version} · WINDOWS 10 & 11 (x64)`}
        title={
          <>
            Download VELIQ
            <br />
            for <span>Windows.</span>
          </>
        }
        copy="Includes the Full-Width Top Bar, Pure Bottom App Dock, 10 Curated Themes with automatic 2.5K wallpapers, Visual Community Theme Studio, Multi-Tab Files + Live Inspector, Activity Monitor Task Manager, and AI Agent Center."
      />

      <div className="v-container" style={{ paddingBottom: 64 }}>
        <div className="v-release-box">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <span className="v-eyebrow">
              <span className="v-eyebrow-dot" /> v{DOWNLOAD_ARTIFACTS.version} · {DOWNLOAD_ARTIFACTS.edition.toUpperCase()}
            </span>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 14 }}>
              <LiveDownloadCounter variant="pill" suffix=" users" />
              <span style={{ fontFamily: 'var(--v-font-mono)', fontSize: 12, color: 'var(--v-text-dim)' }}>
                Windows 10 / 11 · x64
              </span>
            </div>
          </div>

          <div className="v-release-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <span className="v-card-icon">
                <Monitor size={18} />
              </span>
              <div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{DOWNLOAD_ARTIFACTS.exe.label}</div>
                <div style={{ fontFamily: 'var(--v-font-mono)', fontSize: 12, color: 'var(--v-text-muted)' }}>
                  {DOWNLOAD_ARTIFACTS.exe.filename} · {DOWNLOAD_ARTIFACTS.exe.size}
                </div>
              </div>
            </div>
            <a
              className="v-btn v-btn-primary v-btn-lg"
              href={DOWNLOAD_ARTIFACTS.exe.url}
              download={DOWNLOAD_ARTIFACTS.exe.filename}
              onClick={() => bumpOptimisticDownload()}
            >
              <ArrowDownToLine size={16} />
              <span>Download .exe ({DOWNLOAD_ARTIFACTS.exe.size})</span>
            </a>
          </div>

          <div className="v-release-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <span className="v-card-icon">
                <Shield size={18} />
              </span>
              <div>
                <div style={{ fontWeight: 600, fontSize: 14.5 }}>{DOWNLOAD_ARTIFACTS.msi.label}</div>
                <div style={{ fontFamily: 'var(--v-font-mono)', fontSize: 12, color: 'var(--v-text-muted)' }}>
                  {DOWNLOAD_ARTIFACTS.msi.filename} · {DOWNLOAD_ARTIFACTS.msi.size}
                </div>
              </div>
            </div>
            <a
              className="v-btn v-btn-ghost"
              href={DOWNLOAD_ARTIFACTS.msi.url}
              download={DOWNLOAD_ARTIFACTS.msi.filename}
              onClick={() => bumpOptimisticDownload()}
            >
              <ArrowDownToLine size={15} />
              <span>Download .msi ({DOWNLOAD_ARTIFACTS.msi.size})</span>
            </a>
          </div>

          <div className="v-sha-box">
            <div className="v-sha-row">
              <span>
                <strong>SHA-256 (.exe):</strong> <code>{DOWNLOAD_ARTIFACTS.exe.sha256}</code>
              </span>
              <button
                type="button"
                className="v-copy-mini"
                onClick={() => copyValue('exe', DOWNLOAD_ARTIFACTS.exe.sha256)}
              >
                {copiedKey === 'exe' ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedKey === 'exe' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="v-sha-row">
              <span>
                <strong>SHA-256 (.msi):</strong> <code>{DOWNLOAD_ARTIFACTS.msi.sha256}</code>
              </span>
              <button
                type="button"
                className="v-copy-mini"
                onClick={() => copyValue('msi', DOWNLOAD_ARTIFACTS.msi.sha256)}
              >
                {copiedKey === 'msi' ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedKey === 'msi' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>
        </div>

        <div className="v-docs-grid">
          <div className="v-card">
            <span className="v-card-icon">
              <Terminal size={18} />
            </span>
            <h3>1-Line PowerShell Install</h3>
            <p>
              Downloads the latest signed installer, verifies SHA-256, runs a clean per-user install, sets up optional Windhawk XAML styling, and launches VELIQ.
            </p>
            <div className="v-quick-cli" style={{ marginBottom: 0, width: '100%', justifyContent: 'space-between' }}>
              <code>{psCommand}</code>
              <button
                type="button"
                className="v-copy-mini"
                onClick={() => copyValue('cmd', psCommand)}
              >
                {copiedKey === 'cmd' ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedKey === 'cmd' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          <div className="v-card">
            <span className="v-card-icon">
              <RefreshCw size={18} />
            </span>
            <h3>Signed Tauri v2 Auto-Updater</h3>
            <p>
              Once installed, VELIQ checks signed release manifests from <code>veliq-releases</code> and verifies every binary against its embedded Minisign public key before updating passively.
            </p>
            <div style={{ marginTop: 'auto', paddingTop: 8 }}>
              <SiteLink href="/docs" className="v-btn v-btn-ghost">
                <span>Getting Started &amp; Theme Docs</span>
                <ArrowRight size={14} />
              </SiteLink>
            </div>
          </div>
        </div>

        <div className="v-trust-row" style={{ marginTop: 28, marginBottom: 0 }}>
          <span>
            <CheckCircle2 size={14} /> Free &amp; local-first
          </span>
          <span>
            <CheckCircle2 size={14} /> No login or subscription
          </span>
          <span>
            <CheckCircle2 size={14} /> Native Windows WebView2 + dockctl CLI included
          </span>
        </div>
      </div>
    </Shell>
  );
}
