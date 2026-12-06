import React, { useEffect, useState } from 'react';
import { ArrowDownToLine, ArrowRight, Check, CheckCircle2, Copy, Monitor, RefreshCw, Shield, Terminal } from 'lucide-react';
import { DOWNLOAD_ARTIFACTS } from '../data/productData';
import { Shell } from '../components/LayoutShell';
import { bumpOptimisticDownload, LiveDownloadCounter } from '../components/LiveDownloadCounter';
import { Eyebrow, SiteLink } from '../components/SiteLink';

export function Download() {
  const [copiedKey, setCopiedKey] = useState<'exe' | 'msi' | 'cmd' | null>(null);
  const [siteOrigin, setSiteOrigin] = useState('https://veliq.online');

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location?.origin) {
      setSiteOrigin(window.location.origin);
    }
  }, []);

  const cmdInstallCommand = `powershell -NoProfile -ExecutionPolicy Bypass -Command "[Environment]::SetEnvironmentVariable('VELIQ_BASE','${siteOrigin}'); irm '${siteOrigin}/install.ps1' | iex"`;

  const copyValue = (key: 'exe' | 'msi' | 'cmd', value: string) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1600);
  };

  return (
    <Shell>
      <section className="download-page">
        <div className="download-icon">
          <Monitor aria-hidden="true" />
        </div>
        <Eyebrow>VELIQ FOR WINDOWS</Eyebrow>
        <h1>
          Download VELIQ
          <br />
          for <span>Windows.</span>
        </h1>
        <p>
          VELIQ · {DOWNLOAD_ARTIFACTS.edition} (v{DOWNLOAD_ARTIFACTS.version}) is ready for Windows 10 &amp; 11 (x64). Includes the Centered Floating Top Bar, Pure Bottom App Dock, Live Workspaces &amp; Virtual Desktops, Dynamic CPU/RAM/GPU Activity Monitor, Spotlight (Alt+Space), Full Calendar &amp; Notes, Downloads Stack, and inline AI Agent approvals.
        </p>

        <div className="release-card">
          <div className="release-top">
            <span className="beta-pill is-live">
              <i /> {DOWNLOAD_ARTIFACTS.edition.toUpperCase()} · v{DOWNLOAD_ARTIFACTS.version}
            </span>
            <div className="release-top-right">
              <LiveDownloadCounter variant="pill" />
              <span>Windows 10 / 11 · x64</span>
            </div>
          </div>

          <div className="release-line">
            <div className="release-platform">
              <span className="win-icon">
                <Monitor aria-hidden="true" />
              </span>
              <span>
                <b>{DOWNLOAD_ARTIFACTS.exe.label}</b>
                <small>
                  v{DOWNLOAD_ARTIFACTS.version} · {DOWNLOAD_ARTIFACTS.exe.filename} · {DOWNLOAD_ARTIFACTS.exe.size}
                </small>
              </span>
            </div>
            <a
              className="button"
              href={DOWNLOAD_ARTIFACTS.exe.url}
              download={DOWNLOAD_ARTIFACTS.exe.filename}
              onClick={() => bumpOptimisticDownload()}
            >
              Download .exe ({DOWNLOAD_ARTIFACTS.exe.size}) <ArrowDownToLine size={15} aria-hidden="true" />
            </a>
          </div>

          <div className="release-line is-secondary">
            <div className="release-platform">
              <span className="win-icon">
                <Shield aria-hidden="true" />
              </span>
              <span>
                <b>{DOWNLOAD_ARTIFACTS.msi.label}</b>
                <small>
                  v{DOWNLOAD_ARTIFACTS.version} · {DOWNLOAD_ARTIFACTS.msi.filename} · {DOWNLOAD_ARTIFACTS.msi.size}
                </small>
              </span>
            </div>
            <a
              className="sky-ghost-link"
              href={DOWNLOAD_ARTIFACTS.msi.url}
              download={DOWNLOAD_ARTIFACTS.msi.filename}
              onClick={() => bumpOptimisticDownload()}
            >
              Download .msi ({DOWNLOAD_ARTIFACTS.msi.size}) <ArrowDownToLine size={14} aria-hidden="true" />
            </a>
          </div>

          <div className="release-checksums">
            <div className="release-checksum-row">
              <span>
                <Shield size={13} aria-hidden="true" />
                <b>SHA-256 (.exe):</b>
                <code>{DOWNLOAD_ARTIFACTS.exe.sha256}</code>
              </span>
              <button
                type="button"
                className="docs-cli-chip"
                onClick={() => copyValue('exe', DOWNLOAD_ARTIFACTS.exe.sha256)}
              >
                {copiedKey === 'exe' ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                <span>{copiedKey === 'exe' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <div className="release-checksum-row">
              <span>
                <Shield size={13} aria-hidden="true" />
                <b>SHA-256 (.msi):</b>
                <code>{DOWNLOAD_ARTIFACTS.msi.sha256}</code>
              </span>
              <button
                type="button"
                className="docs-cli-chip"
                onClick={() => copyValue('msi', DOWNLOAD_ARTIFACTS.msi.sha256)}
              >
                {copiedKey === 'msi' ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                <span>{copiedKey === 'msi' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <span className="sr-only" aria-live="polite">
              {copiedKey === 'cmd'
                ? 'Copied CMD install command'
                : copiedKey
                  ? `Copied ${copiedKey} SHA-256 checksum`
                  : ''}
            </span>
          </div>
        </div>

        <div className="cmd-install-card">
          <div className="cmd-install-head">
            <span className="updater-icon">
              <Terminal size={17} aria-hidden="true" />
            </span>
            <div>
              <strong>Install via Windows CMD (No Node.js Required)</strong>
              <p>
                Fetches the latest signed setup, verifies SHA-256, runs a silent per-user install (<code>/S</code>), and launches VELIQ.
              </p>
            </div>
          </div>
          <div className="cmd-install-box">
            <code>{cmdInstallCommand}</code>
            <button
              type="button"
              className="docs-cli-chip"
              onClick={() => copyValue('cmd', cmdInstallCommand)}
            >
              {copiedKey === 'cmd' ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
              <span>{copiedKey === 'cmd' ? 'Copied' : 'Copy command'}</span>
            </button>
          </div>
        </div>

        <div className="updater-card">
          <span className="updater-icon">
            <RefreshCw size={17} aria-hidden="true" />
          </span>
          <div>
            <strong>Signed Tauri v2 Auto-Updater (veliq-releases)</strong>
            <p>
              Once installed, VELIQ checks signed release manifests from <code>veliq-releases</code> and verifies every update against its embedded Minisign public key before applying passively on Windows.
            </p>
          </div>
        </div>

        <SiteLink href="/docs" className="arrow-link">
          Read the getting started guide <ArrowRight size={15} aria-hidden="true" />
        </SiteLink>

        <div className="download-assurance">
          <span>
            <CheckCircle2 aria-hidden="true" /> Free &amp; local-first
          </span>
          <span>
            <CheckCircle2 aria-hidden="true" /> No subscription or login
          </span>
          <span>
            <CheckCircle2 aria-hidden="true" /> Uses Windows WebView2 · dockctl included
          </span>
        </div>
      </section>
    </Shell>
  );
}
