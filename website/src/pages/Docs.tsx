import React from 'react';
import { FolderOpen, Keyboard, Palette, Shield, Terminal } from 'lucide-react';
import { DOCKCTL_EXAMPLES, SHORTCUT_GROUPS } from '../data/productData';
import { Shell } from '../components/LayoutShell';
import { PageHero } from '../components/SiteLink';

const SAMPLE_THEME_JSON = `{
  "id": "cyber-mint",
  "name": "Cyber Mint",
  "author": "@yourhandle",
  "badge": "CYBER",
  "tagline": "Deep slate & electric mint aurora",
  "bgHex": "#0E1418",
  "accentHex": "#34D399",
  "secondaryHex": "#38BDF8",
  "wallpaperStyle": "aurora"
}`;

export function Docs() {
  return (
    <Shell>
      <PageHero
        eyebrow="DOCUMENTATION"
        title={
          <>
            Customize everything in <span>minutes.</span>
          </>
        }
        copy="Learn how to author 6-line community themes, switch 2.5K wallpapers, master keyboard tiling & Files QuickLook, and connect AI CLI hooks via dockctl."
      />

      <div className="v-container" style={{ paddingBottom: 64, display: 'flex', flexDirection: 'column', gap: 20 }}>
        {/* Community Themes Guide */}
        <div className="v-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="v-card-icon">
              <Palette size={18} />
            </span>
            <div>
              <h3 style={{ margin: 0 }}>Creating &amp; Sharing Community Themes</h3>
              <p style={{ margin: 0, fontSize: 13 }}>
                Use the visual Theme Studio inside VELIQ or drop any <code>.json</code> file into <code>%APPDATA%\veliq\themes\</code>.
              </p>
            </div>
          </div>

          <div className="v-docs-grid" style={{ marginTop: 10 }}>
            <pre className="v-code-block">{SAMPLE_THEME_JSON}</pre>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13.5, color: 'var(--v-text-muted)' }}>
              <p style={{ margin: 0 }}>
                <strong style={{ color: 'var(--v-text)' }}>Automatic Token Derivation:</strong> You only need <code>id</code>, <code>name</code>, <code>bgHex</code>, and <code>accentHex</code>. VELIQ automatically computes accessible text contrast, glass gradients, borders, Windows DWM accents, and Windows Terminal schemes.
              </p>
              <p style={{ margin: 0 }}>
                <strong style={{ color: 'var(--v-text)' }}>7 Procedural 2.5K Wallpaper Styles:</strong> Set <code>wallpaperStyle</code> to <code>aurora</code>, <code>ridges</code>, <code>waves</code>, <code>orbital</code>, <code>dunes</code>, <code>sakura</code>, or <code>minimal</code>—or set <code>wallpaperImage</code> to a local <code>.png</code>/<code>.jpg</code> file path.
              </p>
              <p style={{ margin: 0 }}>
                <strong style={{ color: 'var(--v-text)' }}>1-Click Remix:</strong> Hover any theme card in VELIQ and click the sliders icon to fork it into your own theme and copy shareable JSON.
              </p>
            </div>
          </div>
        </div>

        {/* Keyboard Shortcuts */}
        <div className="v-docs-grid">
          {SHORTCUT_GROUPS.map((grp) => (
            <div key={grp.title} className="v-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span className="v-card-icon">
                  {grp.title.includes('Files') ? <FolderOpen size={17} /> : <Keyboard size={17} />}
                </span>
                <h3 style={{ margin: 0 }}>{grp.title}</h3>
              </div>
              <table className="v-kbd-table">
                <tbody>
                  {grp.items.map(([k, v]) => (
                    <tr key={k}>
                      <td>{k}</td>
                      <td>{v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>

        {/* dockctl CLI */}
        <div className="v-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="v-card-icon">
              <Terminal size={18} />
            </span>
            <h3 style={{ margin: 0 }}>dockctl CLI &amp; Local Named Pipe Bridge</h3>
          </div>
          <div className="v-bento-grid" style={{ marginTop: 8 }}>
            {DOCKCTL_EXAMPLES.map((ex) => (
              <div key={ex.cmd} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 12, fontWeight: 600 }}>
                  <code>{ex.cmd}</code> · <span style={{ color: 'var(--v-text-dim)' }}>{ex.label}</span>
                </div>
                <pre className="v-code-block" style={{ fontSize: 11 }}>{ex.output}</pre>
              </div>
            ))}
          </div>
        </div>

        {/* Restore Guarantee */}
        <div className="v-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="v-card-icon">
              <Shield size={18} />
            </span>
            <h3 style={{ margin: 0 }}>Reverting Back to Stock Windows 11</h3>
          </div>
          <p>
            Open the Top Bar Theme menu or Settings → Desktop and click <strong>Restore Windows</strong>. VELIQ restores your backed-up wallpaper, original Windows DWM accent palette, folder <code>desktop.ini</code> icons, taskbar state, and HKCU tweaks cleanly.
          </p>
        </div>
      </div>
    </Shell>
  );
}
