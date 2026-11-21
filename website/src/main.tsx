import React, { useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { BrowserRouter, MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { hydrateRoot } from 'react-dom/client';
import {
  Activity,
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  Bot,
  Boxes,
  Check,
  CheckCircle2,
  Clock3,
  Code2,
  Command,
  Cpu,
  FileText,
  Focus,
  FolderKanban,
  GitBranch,
  Github,
  Globe2,
  Layers3,
  LayoutGrid,
  LockKeyhole,
  Menu,
  Monitor,
  Network,
  PanelTop,
  Radio,
  Shield,
  Smartphone,
  Sparkles,
  Terminal,
  Wifi,
  X,
} from 'lucide-react';
import './style.css';
import './editorial.css';

const navLinks = [
  { label: 'Features', href: '/features', sub: 'Dock, Spatial Desks & widgets' },
  { label: 'Agent Center', href: '/agent-center', sub: 'Multi-provider local AI monitor' },
  { label: 'Companion', href: '/companion', sub: 'Phone & tablet browser host' },
  { label: 'Documentation', href: '/docs', sub: 'Setup, hooks & troubleshooting' },
  { label: 'Changelog', href: '/changelog', sub: 'Development milestones' },
  { label: 'Privacy', href: '/privacy', sub: 'Local-first data model' },
];

const agents = [
  ['CC', 'Claude Code', 'violet'],
  ['CX', 'Codex CLI', 'cyan'],
  ['CU', 'Cursor', 'blue'],
  ['AG', 'Antigravity', 'orange'],
  ['GM', 'Gemini CLI', 'green'],
];

const integrationLogos = [
  { name: 'Claude Code', Icon: Sparkles },
  { name: 'GitHub', Icon: Github },
  { name: 'Cursor', Icon: Code2 },
  { name: 'Codex CLI', Icon: Terminal },
  { name: 'Gemini CLI', Icon: Bot },
  { name: 'Antigravity', Icon: Layers3 },
  { name: 'Docker', Icon: Boxes },
];

const SHOWCASE_TABS = [
  {
    id: 'dock',
    label: 'Windows Dock',
    title: 'Modular zones & Atelier craft on Windows',
    copy: 'Arrange launchers, open/pinned apps, AI agents, and widgets across Left, Center, and Right zones—dressed in Parchment, Nocturne, or automatic Timeline surfaces.',
    points: [
      { Icon: LayoutGrid, name: '3-Zone Edit Dock', desc: 'Place apps center, agents left & macros right—or split pinned & open apps.' },
      { Icon: Sparkles, name: 'Atelier & Wallpaper', desc: 'Parchment, Nocturne, or auto Timeline + Windows wallpaper accent sampling.' },
      { Icon: Activity, name: 'Per-Element Studio', desc: 'Tune corner radius, surface opacity & shadow depth with a live preview.' },
      { Icon: Monitor, name: 'Multi-Monitor & 4 Langs', desc: 'Per-DPI Windows AppBar support in English, Turkish, Spanish & German.' },
    ],
  },
  {
    id: 'layouts',
    label: 'Macro Ring',
    title: 'Save & recall full workspaces from an orbital ring',
    copy: 'Click the S button or press Ctrl+Alt+L to open the translucent Macro Ring with numbered slots 1–8 plus slot 0 for your last-state resume snapshot.',
    points: [
      { Icon: Command, name: 'Orbital Macro Ring (0–8)', desc: 'Click or scroll with the mouse wheel to switch recorded desk macros fast.' },
      { Icon: FolderKanban, name: 'Slot 0 Last-State Resume', desc: 'Snap back to your previous multi-monitor arrangement after stepping away.' },
      { Icon: Focus, name: 'Clean Desk & Deep Vibe', desc: 'Minimize distractions, start Ambient Lo-Fi/Rain & swap widget sets per slot.' },
      { Icon: AudioLines, name: 'Reduced Motion Mode', desc: 'Calm instant transitions when preferred—zero background idle animations.' },
    ],
  },
  {
    id: 'agents',
    label: 'Agent Center',
    title: 'Built for calm vibe coding across every CLI',
    copy: 'Streamlined into Vibe, Workspace, and Connect views: monitor Claude Code, Codex CLI, Cursor, Gemini CLI & Antigravity, approve prompts, and inspect live localhost ports.',
    points: [
      { Icon: Sparkles, name: 'Vibe Strip & Prompts', desc: 'Start 25/50/90m Deep Vibe + Lo-Fi sound & copy reusable prompts in 1 click.' },
      { Icon: Shield, name: 'Approve Without Tabs', desc: 'Allow or deny agent tool calls inline and jump straight back into your IDE.' },
      { Icon: Network, name: 'Port Radar & Checkpoints', desc: 'Open, copy LAN URLs, or stop dev servers and trigger WIP Git commits cleanly.' },
      { Icon: LockKeyhole, name: 'dockctl fetch & Pipe', desc: 'Local named-pipe CLI + MCP server for agent status & Atelier terminal cards.' },
    ],
  },
  {
    id: 'companion',
    label: 'Companion',
    title: 'Bring your workspace to a second screen',
    copy: 'Pair any phone or tablet over your local Wi-Fi using a QR code. Monitor running agents, offload dock widgets, and run workspace-scoped macros.',
    points: [
      { Icon: Smartphone, name: 'Zero Store Install', desc: 'Runs directly inside mobile Safari or Chrome on LAN.' },
      { Icon: Wifi, name: 'Widget Offload', desc: 'Auto-simplify your desktop dock when a tablet connects.' },
      { Icon: Radio, name: 'QR Pair Approval', desc: 'Explicit desktop confirmation with short-lived TLS tokens.' },
      { Icon: Globe2, name: 'Pocket & Desk Views', desc: 'Adaptive layout built for stands or handheld triage.' },
    ],
  },
] as const;

const DESK_DEMO_PRESETS = [
  {
    id: 'resume',
    slot: '0',
    name: 'Son nokta',
    theme: 'Atelier Timeline',
    widgets: 'Last-State Snapshot',
    windows: [
      { label: 'Previous Session Restored', left: '6%', top: '12%', width: '54%', height: '76%', focus: true },
      { label: 'Terminal · Last Active', left: '63%', top: '12%', width: '31%', height: '76%', focus: false },
    ],
  },
  {
    id: 'dev',
    slot: '1',
    name: 'Kodlama',
    theme: 'Editorial Quiet · Split',
    widgets: 'Agents · Git · Ports',
    windows: [
      { label: 'VS Code — veliq', left: '4%', top: '14%', width: '56%', height: '76%', focus: true },
      { label: 'Terminal — cargo test', left: '63%', top: '14%', width: '33%', height: '38%', focus: false },
      { label: 'Browser — localhost:1420', left: '63%', top: '56%', width: '33%', height: '34%', focus: false },
    ],
  },
  {
    id: 'focus',
    slot: '2',
    name: 'Derin Odak',
    theme: 'Kinetic Shelf · Vibe',
    widgets: 'Vibe 50m · Lo-Fi',
    windows: [
      { label: 'Editor — Clean Desk Focus', left: '8%', top: '10%', width: '84%', height: '80%', focus: true },
    ],
  },
  {
    id: 'research',
    slot: '3',
    name: 'Araştırma',
    theme: 'Parchment · Center Apps',
    widgets: 'Notes · Snippets',
    windows: [
      { label: 'Docs & RFCs', left: '4%', top: '12%', width: '48%', height: '78%', focus: true },
      { label: 'Notes & Diagrams', left: '55%', top: '12%', width: '41%', height: '78%', focus: false },
    ],
  },
] as const;

function SiteLink({
  href,
  onClick,
  children,
  ...props
}: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const navigate = useNavigate();
  const isRoute = href.startsWith('/') && !href.startsWith('//');
  return (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        onClick?.(event);
        if (
          isRoute &&
          !event.defaultPrevented &&
          event.button === 0 &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.shiftKey &&
          !event.altKey &&
          props.target !== '_blank'
        ) {
          event.preventDefault();
          navigate(href);
        }
      }}
    >
      {children}
    </a>
  );
}

function Brand() {
  return (
    <SiteLink href="/" className="sky-brand-link" aria-label="VELIQ home">
      <img
        className="sky-brand-img"
        src="/veliq-wordmark.png"
        alt="VELIQ"
        width="108"
        height="24"
      />
    </SiteLink>
  );
}

function SkyTopbar() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();

  return (
    <div
      className="sky-topbar"
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false);
      }}
    >
      <div className="sky-brand-group">
        <div className="sky-brand-box">
          <Brand />
        </div>
        <button
          type="button"
          className="sky-menu-trigger"
          aria-label={open ? 'Close menu' : 'Open navigation menu'}
          aria-expanded={open}
          aria-controls="main-nav-drawer"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <X size={16} aria-hidden="true" /> : <Menu size={16} aria-hidden="true" />}
        </button>

        {open && (
          <nav id="main-nav-drawer" className="sky-nav-drawer" aria-label="Main navigation">
            {navLinks.map((item) => (
              <SiteLink
                key={item.href}
                href={item.href}
                aria-current={pathname === item.href ? 'page' : undefined}
                onClick={() => setOpen(false)}
              >
                <strong>{item.label}</strong>
                <small>{item.sub}</small>
              </SiteLink>
            ))}
          </nav>
        )}
      </div>

      <div className="sky-top-actions">
        <SiteLink href="/features" className="sky-top-link">
          Features
        </SiteLink>
        <SiteLink href="/docs" className="sky-top-link">
          Docs
        </SiteLink>
        <SiteLink href="/download" className="sky-cta-btn">
          Get VELIQ
        </SiteLink>
      </div>
    </div>
  );
}

function InnerSkyHeader() {
  return (
    <header className="inner-sky-banner">
      <SkyTopbar />
    </header>
  );
}

function Footer() {
  return (
    <footer className="footer">
      <div className="footer-main">
        <div>
          <Brand />
          <p>
            Your tools. Your workflow.
            <br />
            Your Windows workspace.
          </p>
        </div>
        <div className="footer-links">
          <div>
            <b>Explore</b>
            <SiteLink href="/features">Features</SiteLink>
            <SiteLink href="/agent-center">Agent Center</SiteLink>
            <SiteLink href="/companion">Companion</SiteLink>
            <SiteLink href="/download">Download</SiteLink>
          </div>
          <div>
            <b>Resources</b>
            <SiteLink href="/docs">Documentation</SiteLink>
            <SiteLink href="/changelog">Changelog</SiteLink>
            <SiteLink href="/privacy">Privacy</SiteLink>
          </div>
          <div>
            <b>VELIQ</b>
            <SiteLink href="https://veliq.online">veliq.online</SiteLink>
            <span className="muted">Free &amp; local-first for Windows</span>
          </div>
        </div>
      </div>
      <div className="footer-bottom">
        <span>© 2026 VELIQ</span>
        <span>Built for the way you work on Windows.</span>
      </div>
    </footer>
  );
}

function Shell({
  children,
  isHome = false,
}: {
  children: React.ReactNode;
  isHome?: boolean;
}) {
  return (
    <div className="site-canvas">
      {!isHome && <InnerSkyHeader />}
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      <main id="main-content">{children}</main>
      <Footer />
    </div>
  );
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <div className="eyebrow">
      <span className="eyebrow-dot" />
      {children}
    </div>
  );
}

function SectionTitle({
  eyebrow,
  title,
  copy,
}: {
  eyebrow: string;
  title: React.ReactNode;
  copy?: string;
}) {
  return (
    <div className="section-title">
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2>{title}</h2>
      {copy && <p>{copy}</p>}
    </div>
  );
}

function Button({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <SiteLink className="button" href={href}>
      {children}
      <ArrowRight size={15} />
    </SiteLink>
  );
}

function DockPreview() {
  return (
    <div className="hero-dock-wallpaper">
      <iframe
        src="/dock-preview.html?scene=editorial"
        title="Interactive VELIQ Dock demo"
        className="live-dock-frame"
      />
    </div>
  );
}

function AgentPreview() {
  return (
    <figure className="agent-preview">
      <iframe
        src="/dock-preview.html?view=agent-center"
        title="Interactive VELIQ Agent Center demo"
        loading="lazy"
      />
      <figcaption>Interactive demo · Simulated local agent sessions</figcaption>
    </figure>
  );
}

function CompanionPreview() {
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

function WorkLayoutsCard() {
  const [deskIdx, setDeskIdx] = useState(1);
  const desk = DESK_DEMO_PRESETS[deskIdx];
  const angles = [-90, 0, 90, 180];

  return (
    <div className="desk-mini-studio">
      <div className="desk-mini-head">
        <span>Macro Ring (0–8) &amp; Spatial Desk</span>
        <div className="desk-mini-pills" role="group" aria-label="Macro Ring desk presets">
          {DESK_DEMO_PRESETS.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={deskIdx === idx}
              className={deskIdx === idx ? 'is-active' : ''}
              onClick={() => setDeskIdx(idx)}
            >
              {item.slot} · {item.name}
            </button>
          ))}
        </div>
      </div>

      <div className="desk-macro-row">
        <div className="desk-mini-ring" role="group" aria-label="Interactive Macro Ring slots">
          <span className="desk-mini-ring-hub" aria-hidden="true">S</span>
          {DESK_DEMO_PRESETS.map((item, idx) => {
            const rad = (angles[idx] * Math.PI) / 180;
            const left = 59 + 42 * Math.cos(rad);
            const top = 59 + 42 * Math.sin(rad);
            return (
              <button
                key={item.id}
                type="button"
                title={`${item.slot} · ${item.name}`}
                aria-label={`Macro slot ${item.slot}: ${item.name}`}
                aria-pressed={deskIdx === idx}
                style={{ left: `${left}px`, top: `${top}px` }}
                className={`desk-mini-ring-node ${deskIdx === idx ? 'is-active' : ''}`}
                onClick={() => setDeskIdx(idx)}
              >
                {item.slot}
              </button>
            );
          })}
        </div>

        <div className="desk-mini-monitor">
          {desk.windows.map((win) => (
            <div
              key={win.label}
              className={`desk-mini-win ${win.focus ? 'is-focus' : ''}`}
              style={{
                left: win.left,
                top: win.top,
                width: win.width,
                height: win.height,
              }}
            >
              <span>{win.label}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="desk-mini-foot">
        <span>Theme: {desk.theme}</span>
        <span>Ctrl+Alt+L · {desk.widgets}</span>
      </div>
    </div>
  );
}

function Home() {
  const [tabIdx, setTabIdx] = useState(0);
  const activeTab = SHOWCASE_TABS[tabIdx];

  return (
    <Shell isHome>
      <section className="sky-hero-section">
        <div className="sky-hero-frame">
          <img
            src="/hero-sky-collage.webp"
            alt="Surrealist sky cloud collage with Renaissance detail peering through torn cloud paper"
            className="sky-hero-img"
          />
          <SkyTopbar />
        </div>
      </section>

      <section className="sky-masthead">
        <div className="sky-proof-row">
          <span className="sky-proof-rule" aria-hidden="true" />
          <div className="sky-proof-pill">
            <span className="sky-proof-dots" aria-hidden="true">
              <i style={{ background: '#65799b' }} />
              <i style={{ background: '#7c6b9c' }} />
              <i style={{ background: '#5f8d79' }} />
              <i style={{ background: '#b38961' }} />
            </span>
            <span className="sky-proof-sep" aria-hidden="true" />
            <span>Free · Local-first for Windows 10 &amp; 11</span>
          </div>
          <span className="sky-proof-rule" aria-hidden="true" />
        </div>

        <h1>
          All-in-One Workspace
          <br />
          for Windows Builders
        </h1>

        <div className="sky-masthead-actions">
          <SiteLink href="/download" className="sky-cta-btn is-lg">
            Get VELIQ Free <ArrowRight size={15} />
          </SiteLink>
          <a href="#workspace-showcase" className="sky-ghost-link">
            Try interactive studio <ArrowUpRight size={14} />
          </a>
        </div>
      </section>

      <section className="swiss-logo-bar" aria-label="Supported tools and workflows">
        <div className="swiss-logo-track">
          {integrationLogos.map(({ name, Icon }) => (
            <div key={name} className="swiss-logo-cell">
              <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
              <span>{name}</span>
            </div>
          ))}
        </div>
      </section>

      <section id="workspace-showcase" className="sky-showcase">
        <div className="sky-showcase-left">
          <div className="sky-tab-bar" role="tablist" aria-label="VELIQ capabilities">
            {SHOWCASE_TABS.map((tab, idx) => (
              <button
                key={tab.id}
                id={`tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={tabIdx === idx}
                aria-controls={`panel-${tab.id}`}
                className={`sky-tab-btn ${tabIdx === idx ? 'is-active' : ''}`}
                onClick={() => setTabIdx(idx)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <h2 className="sky-showcase-title">{activeTab.title}</h2>
          <p className="sky-showcase-copy">{activeTab.copy}</p>

          <div className="sky-micro-grid">
            {activeTab.points.map(({ Icon, name, desc }) => (
              <div key={name} className="sky-micro-item">
                <div className="sky-micro-head">
                  <Icon size={15} className="sky-micro-icon" aria-hidden="true" />
                  <strong>{name}</strong>
                </div>
                <p>{desc}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="sky-art-stage">
          <img
            src="/feature-marble-clouds.webp"
            alt="Classical stone statues resting among sunlit clouds and pale moon collage"
            className="sky-art-bg"
          />
          <div
            className="sky-floating-card"
            role="tabpanel"
            id={`panel-${activeTab.id}`}
            aria-labelledby={`tab-${activeTab.id}`}
          >
            {tabIdx === 0 && (
              <div className="sky-float-inner is-iframe">
                <div className="sky-float-bar">
                  <b>Live VELIQ Dock · Interactive</b>
                  <span>Click icons or run tests</span>
                </div>
                <div className="sky-float-frame-wrap">
                  <iframe
                    src="/dock-preview.html?scene=editorial"
                    title="Interactive VELIQ Dock preview"
                  />
                </div>
              </div>
            )}
            {tabIdx === 1 && <WorkLayoutsCard />}
            {tabIdx === 2 && (
              <div className="sky-float-inner is-iframe">
                <div className="sky-float-bar">
                  <b>Agent Center · Local Hooks</b>
                  <span>Simulated multi-agent feed</span>
                </div>
                <div className="sky-float-frame-wrap">
                  <iframe
                    src="/dock-preview.html?view=agent-center"
                    title="Interactive VELIQ Agent Center preview"
                  />
                </div>
              </div>
            )}
            {tabIdx === 3 && (
              <div className="sky-float-inner is-iframe">
                <div className="sky-float-bar">
                  <b>Companion · Local Network UI</b>
                  <span>Mobile &amp; tablet control</span>
                </div>
                <div className="sky-float-frame-wrap">
                  <iframe
                    src="/companion-preview.html?demo=1"
                    title="Interactive VELIQ Companion preview"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="night-collage-section">
        <div className="night-collage-band">
          <div className="night-collage-scrim" aria-hidden="true" />
          <div className="night-collage-inner">
            <div className="night-collage-copy">
              <span className="night-kicker">BUILTIN TELEMETRY &amp; FOCUS TOOLS</span>
              <h2>
                Turn Desktop Clutter
                <br />
                Into Pure Flow.
              </h2>
              <p>
                Keep CPU, Git branches, listening ports, timers, notes, and error logs anchored right inside your Windows dock—without crowding your monitor.
              </p>
              <SiteLink href="/features" className="night-cta-btn">
                Explore all modules <ArrowRight size={15} />
              </SiteLink>
            </div>

            <div className="night-widget-grid">
              {[
                [Layers3, 'Macro Ring (0–8)', 'Orbital S switcher with Last-State slot 0'],
                [LayoutGrid, '3-Zone Edit Dock', 'Place apps center, agents left & split pins'],
                [Sparkles, 'Atelier & Wallpaper', 'Parchment, Nocturne, Timeline + accent sampling'],
                [Network, 'Dev Port Radar', 'Open localhost ports, copy LAN URL or stop'],
                [Focus, 'Deep Vibe Mode', '25/50/90m sprint & ambient Lo-Fi soundscape'],
                [Terminal, 'dockctl fetch & MCP', 'Local named-pipe CLI status card & agent bridge'],
              ].map(([Icon, name, desc]: any) => (
                <div key={name} className="night-widget-card">
                  <Icon size={16} aria-hidden="true" />
                  <div>
                    <strong>{name}</strong>
                    <small>{desc}</small>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="swiss-steps-wrap">
        <div className="swiss-section-head">
          <Eyebrow>UP AND RUNNING IN MINUTES</Eyebrow>
          <h2>
            Set up <span>VELIQ</span> your way.
          </h2>
        </div>
        <div className="swiss-steps-grid">
          <div>
            <span className="swiss-step-num">01</span>
            <Monitor size={20} className="swiss-step-icon" />
            <h3>Install on Windows</h3>
            <p>Launch the native dock on Windows 10 or 11 alongside or in place of the default taskbar.</p>
          </div>
          <div>
            <span className="swiss-step-num">02</span>
            <Command size={20} className="swiss-step-icon" />
            <h3>Configure Desks &amp; Hooks</h3>
            <p>Arrange Work Layouts per project and enable one-click local hooks for supported AI CLIs.</p>
          </div>
          <div>
            <span className="swiss-step-num">03</span>
            <Smartphone size={20} className="swiss-step-icon" />
            <h3>Pair a Companion</h3>
            <p>Scan a local QR code from your phone or tablet browser—no account or store app required.</p>
          </div>
        </div>
      </section>

      <section className="swiss-free-band">
        <div className="swiss-free-inner">
          <div className="swiss-free-copy">
            <Eyebrow>NO SUBSCRIPTION · LOCAL-FIRST</Eyebrow>
            <h2>
              Essential desktop tools shouldn&apos;t lock behind a monthly tier.
            </h2>
            <p>
              The Windows dock, Spatial Desk Studio, Agent Center, developer widgets, and local-network Companion are completely free—with no account required for local use.
            </p>
          </div>
          <div className="swiss-free-points">
            <span>
              <CheckCircle2 size={16} /> All desktop &amp; layout features included
            </span>
            <span>
              <CheckCircle2 size={16} /> Local Windows named pipe &amp; settings storage
            </span>
            <span>
              <CheckCircle2 size={16} /> Browser-based Companion included on LAN
            </span>
          </div>
        </div>
      </section>

      <section className="swiss-faq-section">
        <SectionTitle
          eyebrow="FREQUENT QUESTIONS"
          title={
            <>
              Questions about <span>VELIQ.</span>
            </>
          }
        />
        <div className="faq-grid">
          <details>
            <summary>Is VELIQ free?</summary>
            <p>
              Yes. The Windows desktop dock, Spatial Desk Studio, Agent Center, widgets, and browser-based Companion are free with no paid feature tiers.
            </p>
          </details>
          <details>
            <summary>Which AI coding tools can I connect?</summary>
            <p>
              VELIQ includes local hook setup for Claude Code, Codex CLI, Cursor, Antigravity, and Gemini CLI (plus generic CLI hooks via <code>dockctl emit</code>). Each tool must be installed separately on your machine.
            </p>
          </details>
          <details>
            <summary>Does the Companion need an app store download?</summary>
            <p>
              No. Pair any phone or tablet on the same local Wi-Fi and open the Companion web interface directly in your browser.
            </p>
          </details>
          <details>
            <summary>Can VELIQ replace the Windows Taskbar &amp; reorder zones?</summary>
            <p>
              Yes. Switch between Standard floating mode and Taskbar Replacement in Behavior &amp; Mode, and use Edit Dock to assign apps, agents, the Macro Ring, clock, and widgets across Left, Center, and Right zones—with Parchment, Nocturne, or automatic Timeline surfaces in EN, TR, ES, and DE.
            </p>
          </details>
        </div>
      </section>

      <section className="swiss-closing">
        <h2>
          Make space for your best work on <span>Windows.</span>
        </h2>
        <p>Free · Local-first · Windows 10 and 11</p>
        <div className="sky-masthead-actions">
          <Button href="/download">Download VELIQ free</Button>
          <SiteLink className="sky-ghost-link" href="/docs">
            Read the documentation <ArrowUpRight size={14} />
          </SiteLink>
        </div>
      </section>
    </Shell>
  );
}

function PageHero({
  eyebrow,
  title,
  copy,
}: {
  eyebrow: string;
  title: React.ReactNode;
  copy: string;
}) {
  return (
    <section className="page-hero">
      <Eyebrow>{eyebrow}</Eyebrow>
      <h1>{title}</h1>
      <p>{copy}</p>
    </section>
  );
}

const ATELIER_SWATCHES = ['#6C6396', '#2D94A2', '#B06E54', '#3F7D58', '#8A5A7B'] as const;

const LANG_DEMO_SAMPLES = {
  en: { code: 'EN', editDock: 'Edit Dock', resume: 'Last State', agents: 'Agent Center' },
  tr: { code: 'TR', editDock: "Dock'u Düzenle", resume: 'Son nokta', agents: 'Ajan Merkezi' },
  es: { code: 'ES', editDock: 'Editar Dock', resume: 'Último estado', agents: 'Centro de Agentes' },
  de: { code: 'DE', editDock: 'Dock bearbeiten', resume: 'Letzter Stand', agents: 'Agenten-Zentrale' },
} as const;

function AtelierCraftShowcase() {
  const [surface, setSurface] = useState<'parchment' | 'nocturne' | 'timeline'>('timeline');
  const [accent, setAccent] = useState<string>('#6C6396');
  const [radius, setRadius] = useState<number>(16);
  const [lang, setLang] = useState<'en' | 'tr' | 'es' | 'de'>('en');
  const resolvedDark = surface === 'nocturne';
  const langSample = LANG_DEMO_SAMPLES[lang];

  return (
    <section className="section atelier-craft-section">
      <SectionTitle
        eyebrow="ATELIER STUDIO CUSTOMIZATION"
        title={
          <>
            Shaped by your wallpaper
            <br />
            and time of <span>day.</span>
          </>
        }
        copy="Try Parchment, Nocturne, or automatic Timeline surfaces, pick an accent sampled from your desktop wallpaper, tune element radius, and preview native EN / TR / ES / DE strings."
      />
      <div className="atelier-craft-grid">
        <div className="atelier-craft-controls">
          <div className="atelier-ctrl-block">
            <span className="atelier-ctrl-label" id="atelier-surface-lbl">Surface Mode</span>
            <div className="atelier-pill-row" role="group" aria-labelledby="atelier-surface-lbl">
              {([
                ['parchment', 'Parchment'],
                ['nocturne', 'Nocturne'],
                ['timeline', 'Timeline (06:30 / 19:00)'],
              ] as const).map(([id, lbl]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={surface === id}
                  className={surface === id ? 'is-selected' : ''}
                  onClick={() => setSurface(id)}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="atelier-ctrl-block">
            <span className="atelier-ctrl-label" id="atelier-lang-lbl">Desktop Language (EN · TR · ES · DE)</span>
            <div className="atelier-pill-row" role="group" aria-labelledby="atelier-lang-lbl">
              {(['en', 'tr', 'es', 'de'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  aria-pressed={lang === code}
                  className={lang === code ? 'is-selected' : ''}
                  onClick={() => setLang(code)}
                >
                  {LANG_DEMO_SAMPLES[code].code}
                </button>
              ))}
            </div>
          </div>

          <div className="atelier-ctrl-block">
            <span className="atelier-ctrl-label" id="atelier-swatch-lbl">Wallpaper Accent Palette</span>
            <div className="atelier-swatch-row" role="group" aria-labelledby="atelier-swatch-lbl">
              {ATELIER_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  title={hex}
                  aria-label={`Select accent ${hex}`}
                  aria-pressed={accent === hex}
                  className={`atelier-swatch ${accent === hex ? 'is-selected' : ''}`}
                  style={{ background: hex }}
                  onClick={() => setAccent(hex)}
                />
              ))}
            </div>
          </div>

          <div className="atelier-ctrl-block">
            <div className="atelier-slider-head">
              <label className="atelier-ctrl-label" htmlFor="atelier-radius-range">
                Element Corner Radius
              </label>
              <code>{radius}px</code>
            </div>
            <input
              id="atelier-radius-range"
              type="range"
              min={6}
              max={24}
              value={radius}
              aria-valuetext={`${radius} pixels`}
              onChange={(e) => setRadius(Number(e.target.value))}
            />
          </div>
        </div>

        <div
          className={`atelier-craft-stage ${resolvedDark ? 'is-nocturne' : ''}`}
          style={{ '--craft-accent': accent } as React.CSSProperties}
        >
          <div className="atelier-stage-menu" style={{ borderRadius: `${radius}px` }}>
            <strong>{langSample.editDock} · {surface === 'timeline' ? 'Timeline' : surface}</strong>
            <span>{langSample.agents} · {accent} · {langSample.code}</span>
          </div>
          <div className="atelier-stage-dock" style={{ borderRadius: `${radius}px` }}>
            <i />
            <i />
            <i />
            <span className="atelier-stage-pill" style={{ borderRadius: `${Math.max(6, radius - 4)}px` }}>
              S · {langSample.resume}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

function Features() {
  return (
    <Shell>
      <PageHero
        eyebrow="THE VELIQ WORKSPACE"
        title={
          <>
            A more considered
            <br />
            way to <span>work.</span>
          </>
        }
        copy="A Windows dock, Spatial Work Layouts Studio, local AI Agent Center, developer widgets, and a browser-based companion—together in one free workspace."
      />
      <section className="section feature-detail">
        <div className="detail-copy">
          <Eyebrow>THE WINDOWS DOCK</Eyebrow>
          <h2>
            Your desktop,
            <br />
            refined.
          </h2>
          <p>
            Bring the apps and controls you reach for most into one adaptable Windows dock. Keep the interface compact, drag icons to build folders, and switch between 4 distinct dock architectures.
          </p>
          <ul>
            <li>
              <Check /> 3-Zone Edit Dock (Left / Center / Right) &amp; pinned/open split
            </li>
            <li>
              <Check /> Circular Macro Ring (0–8 slots + slot 0 Last-State Resume)
            </li>
            <li>
              <Check /> Atelier Parchment, Nocturne &amp; time-of-day Timeline + Wallpaper Accent
            </li>
            <li>
              <Check /> Per-element radius, opacity &amp; shadow studio + EN / TR / ES / DE
            </li>
          </ul>
        </div>
        <div className="feature-art">
          <DockPreview />
        </div>
      </section>
      <section className="section feature-detail reverse">
        <div className="detail-copy">
          <Eyebrow>THE AGENT CENTER</Eyebrow>
          <h2>
            One clear view
            <br />
            of agent activity.
          </h2>
          <p>
            See local lifecycle events from configured providers grouped into sessions and projects. Approvals surface cleanly so you can unblock tools and return to flow.
          </p>
          <Button href="/agent-center">Meet Agent Center</Button>
        </div>
        <AgentPreview />
      </section>
      <section className="section feature-detail">
        <div className="detail-copy">
          <Eyebrow>THE COMPANION</Eyebrow>
          <h2>
            Bring your
            <br />
            workspace with you.
          </h2>
          <p>
            Pair a phone or tablet browser with the desktop host over your local network. Review agent activity, project tasks, focus time, and offload dock widgets automatically.
          </p>
          <Button href="/companion">Explore Companion</Button>
        </div>
        <CompanionPreview />
      </section>
      <section className="section widget-feature">
        <SectionTitle
          eyebrow="MAKE IT YOURS"
          title={
            <>
              Choose the signals
              <br />
              that help you <span>focus.</span>
            </>
          }
        />
        <div className="feature-pills">
          {[
            '3-Zone Edit Dock',
            'Macro Ring (0–8)',
            'Atelier Timeline Mode',
            'Wallpaper Accent Palette',
            'Per-Element Live Preview',
            'Reduced Motion',
            'CPU & RAM Telemetry',
            'Git WIP Checkpoint',
            'Dev Port Radar',
            'Deep Vibe + Ambient',
            'Notes & 1-Click Prompts',
            'EN · TR · ES · DE UI',
          ].map((x) => (
            <span key={x}>
              <Check size={14} />
              {x}
            </span>
          ))}
        </div>
      </section>
      <AtelierCraftShowcase />
      <section className="swiss-closing">
        <h2>
          A cleaner room to <span>build.</span>
        </h2>
        <Button href="/download">Download VELIQ free</Button>
      </section>
    </Shell>
  );
}

function AgentCenter() {
  return (
    <Shell>
      <PageHero
        eyebrow="LOCAL MULTI-PROVIDER MONITORING"
        title={
          <>
            Every agent.
            <br />
            One command <span>center.</span>
          </>
        }
        copy="A single, project-aware Edge Panel for lifecycle events from AI coding tools configured on your Windows machine."
      />
      <section className="section agent-page-show">
        <div className="show-copy">
          <Eyebrow>SEE WHAT NEEDS YOU</Eyebrow>
          <h2>
            Keep the signal.
            <br />
            Lose the tab juggling.
          </h2>
          <p>
            Designed for calm vibe coding with three streamlined views—<strong>Vibe</strong> (Deep Vibe focus strip, inline tool approvals &amp; 1-click prompts), <strong>Workspace</strong> (checklist, live Dev Port Radar &amp; Git WIP checkpoints), and <strong>Connect</strong> (1-click CLI hooks &amp; Mobile Companion).
          </p>
          <p>
            Provider activity is normalized into shared status badges (&quot;Working&quot;, &quot;Needs approval&quot;, &quot;Completed&quot;, &quot;Error&quot;), keeping confirmed vs. inferred status clear.
          </p>
          <Button href="/docs#agents">Read the setup guide</Button>
        </div>
        <AgentPreview />
      </section>
      <section className="section status-section">
        <SectionTitle
          eyebrow="A SHARED LANGUAGE"
          title={
            <>
              Know what each
              <br />
              status <span>means.</span>
            </>
          }
        />
        <div className="status-grid">
          {[
            ['working', 'Working', 'A provider reported active work.'],
            ['approval', 'Needs approval', 'A session is waiting for your decision.'],
            ['done', 'Completed', 'The latest lifecycle event marks work complete.'],
            ['error', 'Error', 'A provider reported an error state.'],
            ['idle', 'Idle', 'A session has no current active work.'],
            ['disconnected', 'Disconnected', 'The local session is no longer connected.'],
          ].map(([s, label, desc]) => (
            <div className="status-explain" key={s}>
              <span className={`status status-${s}`}>
                <i />
                {label}
              </span>
              <p>{desc}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="section provider-section">
        <SectionTitle
          eyebrow="LOCAL HOOK INTEGRATIONS"
          title={
            <>
              Built around your
              <br />
              <span>existing tools.</span>
            </>
          }
          copy="The desktop app includes a Hook Manager for the integrations below. Each provider must be installed separately on Windows."
        />
        <div className="provider-cards">
          {agents.map((a) => (
            <div key={a[1]}>
              <i className={`tool-glyph ${a[2]}`}>{a[0][0]}</i>
              <b>{a[1]}</b>
              <span>Local hook</span>
              <CheckCircle2 />
            </div>
          ))}
        </div>
        <p className="fine-print">
          Events flow to VELIQ through its local dockctl CLI and protected Windows named pipe. Run <code>dockctl fetch</code> anytime for a live terminal status card:
        </p>
        <pre className="dockctl-terminal-card" aria-label="dockctl fetch output example">{`╭──────────────────────────────────────────────╮
│  veliq. Atelier Status Card                  │
├──────────────────────────────────────────────┤
│  Daemon   : online (named pipe)              │
│  Surface  : timeline (parchment)             │
│  Dock     : editorial-mono · 3 zones         │
│  Accent   : #2D94A2 (wallpaper)              │
│  Language : en / tr / es / de                │
╰──────────────────────────────────────────────╯`}</pre>
      </section>
      <section className="swiss-closing">
        <h2>
          Make agent activity feel <span>manageable.</span>
        </h2>
        <Button href="/download">Get VELIQ</Button>
      </section>
    </Shell>
  );
}

function Companion() {
  return (
    <Shell>
      <PageHero
        eyebrow="VELIQ COMPANION"
        title={
          <>
            Your phone or tablet.
            <br />
            An AI control <span>surface.</span>
          </>
        }
        copy="Check in on agent sessions, tasks, and focus from a browser paired directly with your Windows desktop host."
      />
      <section className="section companion-detail">
        <div>
          <Eyebrow>A SECOND SCREEN THAT FITS YOUR FLOW</Eyebrow>
          <h2>
            Stay in the loop.
            <br />
            Wherever you&apos;re working.
          </h2>
          <p>
            The Companion is a responsive web interface served over HTTPS/WSS by the VELIQ desktop host. Pair a device on the same local network and choose a Desk or Pocket view.
          </p>
          <div className="companion-facts">
            <div>
              <Wifi />
              <span>
                <b>Local pairing</b>
                <small>Connects directly to your host over local Wi-Fi / LAN.</small>
              </span>
            </div>
            <div>
              <Shield />
              <span>
                <b>Approve each device</b>
                <small>Explicit desktop confirmation and per-device tokens.</small>
              </span>
            </div>
            <div>
              <Sparkles />
              <span>
                <b>Companion Offload</b>
                <small>Optionally offload dock widgets to your paired tablet automatically.</small>
              </span>
            </div>
          </div>
        </div>
        <CompanionPreview />
      </section>
      <section className="section pair-section">
        <SectionTitle
          eyebrow="A SIMPLE LOCAL PAIRING"
          title={
            <>
              At your desk in
              <br />
              <span>three steps.</span>
            </>
          }
        />
        <div className="swiss-steps-grid">
          <div>
            <span className="swiss-step-num">01</span>
            <Monitor size={20} className="swiss-step-icon" />
            <h3>Open VELIQ on Windows</h3>
            <p>Start the desktop host and open Companion settings or Edge Panel.</p>
          </div>
          <div>
            <span className="swiss-step-num">02</span>
            <Radio size={20} className="swiss-step-icon" />
            <h3>Scan QR Code</h3>
            <p>Open the displayed LAN address or QR link on your phone or tablet.</p>
          </div>
          <div>
            <span className="swiss-step-num">03</span>
            <CheckCircle2 size={20} className="swiss-step-icon" />
            <h3>Approve and connect</h3>
            <p>Confirm the pairing request from your desktop and start triaging.</p>
          </div>
        </div>
      </section>
      <section className="swiss-closing">
        <h2>
          Keep your focus in <span>view.</span>
        </h2>
        <Button href="/download">Explore VELIQ</Button>
      </section>
    </Shell>
  );
}

const docs = [
  ['install', 'Install VELIQ', 'VELIQ is a native Windows desktop application. Download the approved installer from the VELIQ download page and follow the Windows setup prompts for Windows 10 and 11.'],
  ['first-launch', 'Atelier Studio & Languages', 'Click the gear icon on the dock or right-click the bar → Edit Dock to open Management Studio. Switch between English, Turkish, Spanish, and German, choose Parchment, Nocturne, or automatic time-of-day Timeline aesthetic, sample a matching accent color from your Windows wallpaper, and fine-tune per-element radius, opacity, shadow depth, and Reduced Motion.'],
  ['dock', 'Edit Dock Zones & Macro Ring', 'Reorder dock modules freely across Left, Center, and Right zones, split pinned apps from open running windows, and customize widget order. Click the circular S button or press Ctrl+Alt+L to open the translucent Macro Ring (slots 1–8 plus slot 0 Last-State Resume) and scroll with your mouse wheel to switch full multi-monitor setups in one click.'],
  ['agents', 'Vibe-Coder Agent Center & CLI', 'Open Agent Center for three focused views: Vibe (Deep Vibe sprint timer, Ambient Lo-Fi/Rain soundscape, pending approvals & 1-click prompts), Workspace (To-Do checklist, live Dev Port Radar & Git WIP checkpoints), and Connect (1-click AI CLI hooks & Mobile Companion). Run dockctl fetch in any terminal to print a palette-matched Atelier status card.'],
  ['companion', 'Pair a companion', 'Enable HTTPS/WSS Companion Host in Settings → Companion & Mobile or Agent Center → Connect, then scan the QR code from a phone or tablet on the same Wi-Fi and approve the pairing request on your desktop.'],
  ['troubleshooting', 'Troubleshooting', 'If agent activity is missing, open Connect in Agent Center to verify the provider CLI hook is enabled and click dockctl status. If wallpaper accent extraction reports no image, select an image file as your Windows desktop background or pick a curated swatch in Appearance.'],
  ['remove', 'Uninstall and remove local data', 'Uninstall VELIQ from Windows Settings → Apps → Installed apps. Provider hook setup backs up existing files as .veliq.bak; dock settings and saved layouts live locally on your Windows machine.'],
];

function Docs() {
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const copyCmd = (cmd: string) => {
    navigator.clipboard?.writeText(cmd).catch(() => {});
    setCopiedCmd(cmd);
    window.setTimeout(() => setCopiedCmd((c) => (c === cmd ? null : c)), 1400);
  };

  return (
    <Shell>
      <PageHero
        eyebrow="DOCUMENTATION"
        title={
          <>
            A good place
            <br />
            to <span>start.</span>
          </>
        }
        copy="Get oriented with the 3-zone Windows dock, Macro Ring, Atelier customization, Vibe-Coder Agent Center, and Companion pairing."
      />
      <div className="docs-layout">
        <aside className="docs-toc">
          <b>ON THIS PAGE</b>
          {docs.map(([id, title]) => (
            <SiteLink href={`#${id}`} key={id}>
              {title}
            </SiteLink>
          ))}
        </aside>
        <div className="docs-content">
          {docs.map(([id, title, body], i) => (
            <article id={id} key={id}>
              <Eyebrow>GUIDE {String(i + 1).padStart(2, '0')}</Eyebrow>
              <h2>{title}</h2>
              <p>{body}</p>
              {id === 'install' && (
                <SiteLink href="/download" className="arrow-link">
                  View download status <ArrowRight size={15} />
                </SiteLink>
              )}
              {id === 'dock' && (
                <div className="docs-shortcut-strip">
                  <span><kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>L</kbd> Macro Ring</span>
                  <span><kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>V</kbd> Deep Vibe</span>
                  <span><kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>A</kbd> Agent Center</span>
                </div>
              )}
              {id === 'agents' && (
                <>
                  <div className="provider-inline">
                    {agents.map((a) => (
                      <span key={a[1]}>
                        <i className={`tool-glyph ${a[2]}`}>{a[0][0]}</i>
                        {a[1]}
                      </span>
                    ))}
                  </div>
                  <div className="docs-cli-row" role="group" aria-label="Copy dockctl CLI commands">
                    {['dockctl fetch', 'dockctl status', 'dockctl mcp'].map((cmd) => (
                      <button
                        key={cmd}
                        type="button"
                        className="docs-cli-chip"
                        aria-label={`Copy ${cmd} command`}
                        onClick={() => copyCmd(cmd)}
                      >
                        <code>{cmd}</code>
                        <span>{copiedCmd === cmd ? 'Copied' : 'Copy'}</span>
                      </button>
                    ))}
                    <span className="sr-only" aria-live="polite">
                      {copiedCmd ? `${copiedCmd} copied to clipboard` : ''}
                    </span>
                  </div>
                </>
              )}
            </article>
          ))}
        </div>
      </div>
    </Shell>
  );
}

function Download() {
  return (
    <Shell>
      <section className="download-page">
        <div className="download-icon">
          <Monitor />
        </div>
        <Eyebrow>VELIQ FOR WINDOWS</Eyebrow>
        <h1>
          Download VELIQ
          <br />
          for <span>Windows.</span>
        </h1>
        <p>
          Version 0.2.0 Atelier Edition is ready for Windows 10 &amp; 11 (x64). Includes the 3-zone Edit Dock, orbital Macro Ring, Atelier surfaces, Vibe Agent Center, and local LAN Companion.
        </p>
        <div className="release-card">
          <div className="release-top">
            <span className="beta-pill is-live">
              <i /> v0.2.0 · READY FOR WINDOWS
            </span>
            <span>Windows 10 / 11 · x64</span>
          </div>
          <div className="release-line">
            <div className="release-platform">
              <span className="win-icon">
                <Monitor />
              </span>
              <span>
                <b>VELIQ for Windows (NSIS Setup)</b>
                <small>v0.2.0 · veliq_0.2.0_x64-setup.exe · 5.88 MB</small>
              </span>
            </div>
            <a
              className="button"
              href="/downloads/veliq_0.2.0_x64-setup.exe"
              download="veliq_0.2.0_x64-setup.exe"
            >
              Download .exe (5.88 MB) <ArrowDownToLine size={15} aria-hidden="true" />
            </a>
          </div>
          <div className="release-bottom">
            <span>
              <Shield size={13} aria-hidden="true" /> SHA-256 (.exe):{' '}
              <code>24246856f62e9dc2bea260b7a0849f3d46082cb9d3b23e4573de718da9a2122e</code>
              <br />
              SHA-256 (.msi):{' '}
              <code>cf49071be39ebd8407b4d82e93acc94fdbba2fcdd2bcdec4d456db6568baaef1</code>
            </span>
            <a
              className="text-link"
              href="/downloads/veliq_0.2.0_x64_en-US.msi"
              download="veliq_0.2.0_x64_en-US.msi"
            >
              Windows Installer (.msi · 8.40 MB)
            </a>
          </div>
        </div>
        <SiteLink href="/docs" className="arrow-link">
          Read the getting started guide <ArrowRight size={15} />
        </SiteLink>
        <div className="download-assurance">
          <span>
            <CheckCircle2 /> Free &amp; local-first
          </span>
          <span>
            <CheckCircle2 /> No subscription or login
          </span>
          <span>
            <CheckCircle2 /> Uses Windows WebView2 · Dock CLI included
          </span>
        </div>
      </section>
    </Shell>
  );
}

function Changelog() {
  return (
    <Shell>
      <PageHero
        eyebrow="PRODUCT UPDATES"
        title={
          <>
            A workspace in
            <br />
            <span>the making.</span>
          </>
        }
        copy="A record of core capabilities ready for the upcoming public Windows release."
      />
      <section className="section changelog-content">
        <div className="timeline-item">
          <span className="timeline-mark">
            <Sparkles />
          </span>
          <div>
            <span className="beta-pill">
              <i /> LATEST MILESTONE · v0.2 ATELIER EDITION
            </span>
            <h2>Macro Ring, 3-Zone Edit Dock, Timeline Atelier &amp; Vibe Agent Center</h2>
            <p>
              Introduced the orbital S Macro Ring (slots 0–8 with mouse-wheel navigation and native Win32 click-through), a 3-zone Edit Dock builder (Left / Center / Right modules, split open &amp; pinned apps, and custom widget order), automatic time-of-day Timeline surface switching, Windows wallpaper accent extraction, a per-element visual editor with live preview, Reduced Motion, native EN / TR / ES / DE localization, dockctl fetch terminal cards, and a streamlined Vibe-Coder Agent Center (Vibe / Workspace / Connect).
            </p>
            <SiteLink className="arrow-link" href="/features">
              Explore all new capabilities <ArrowRight size={15} />
            </SiteLink>
          </div>
        </div>
        <div className="timeline-item">
          <span className="timeline-mark">
            <Clock3 />
          </span>
          <div>
            <span className="beta-pill">
              <i /> FOUNDATION
            </span>
            <h2>Spatial Work Layouts Studio &amp; Management Studio added</h2>
            <p>
              Built the architectural multi-monitor Work Layouts studio, drag-to-group Dock app folders, 4 modular dock skins (Split Islands, Monolith Blade, Kinetic Shelf, Editorial Quiet), live state agent badges, Deep Vibe Mode, and the local-network Companion.
            </p>
            <SiteLink className="arrow-link" href="/download">
              Check release availability <ArrowRight size={15} />
            </SiteLink>
          </div>
        </div>
      </section>
    </Shell>
  );
}

function Privacy() {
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
          <LockKeyhole />
          <span>
            <b>Designed for local use</b>
            <small>The VELIQ desktop app stores settings, layouts, and agent state on your Windows device.</small>
          </span>
        </div>
        <article>
          <h2>Website</h2>
          <p>
            This static website does not require an account to browse and contains no sign-up forms, ad trackers, or remote telemetry beacons. Cloudflare Pages may process standard web request headers to serve static assets.
          </p>
          <h2>Desktop application</h2>
          <p>
            VELIQ keeps dock settings, layout snapshots, project notes, and agent session events locally inside your Windows app data directory. Agent hook events are transmitted over a local protected Windows named pipe.
          </p>
          <h2>Optional connected features</h2>
          <p>
            Optional telemetry widgets (such as Weather via Open-Meteo or GitHub Activity) only fetch external APIs when explicitly configured and enabled by you. Local Companion pairing stays on your local network and requires explicit desktop approval per device.
          </p>
          <small className="privacy-updated">Last updated: November 20, 2026</small>
        </article>
      </section>
    </Shell>
  );
}

const pageInfo: Record<string, { title: string; description: string }> = {
  '/': {
    title: 'VELIQ — Windows Dock, Agent Center & Companion',
    description: 'A free Windows dock for switching apps, orchestrating Work Layouts, monitoring local AI agents, and pairing your phone or tablet.',
  },
  '/features': {
    title: 'Features — VELIQ Windows Developer Workspace',
    description: 'Explore the VELIQ Windows dock, Spatial Work Layouts Studio, local AI Agent Center, developer widgets, and Companion.',
  },
  '/agent-center': {
    title: 'Agent Center — Monitor AI Coding Agents | VELIQ',
    description: 'Follow local lifecycle events from Claude Code, Codex CLI, Cursor, Antigravity, and Gemini CLI in one Windows workspace.',
  },
  '/companion': {
    title: 'VELIQ Companion — Your Phone, In the Loop',
    description: 'Pair a phone or tablet browser with your VELIQ Windows host over your local Wi-Fi.',
  },
  '/download': {
    title: 'Download VELIQ v0.2.0 for Windows',
    description: 'Download VELIQ v0.2.0 for Windows 10 and Windows 11 (.exe and .msi installers) with SHA-256 verification.',
  },
  '/docs': {
    title: 'Documentation — Get Started with VELIQ',
    description: 'Windows installation, dock basics, Work Layouts, AI tool hooks, companion pairing, and troubleshooting.',
  },
  '/changelog': {
    title: 'Changelog — VELIQ',
    description: 'Official VELIQ product updates and capabilities.',
  },
  '/privacy': {
    title: 'Privacy — VELIQ',
    description: 'Learn how VELIQ’s local-first desktop app and companion handle workspace data.',
  },
};

function RouteScreen() {
  const location = useLocation();
  const path = location.pathname.replace(/\/$/, '') || '/';

  useEffect(() => {
    const info = pageInfo[path] ?? pageInfo['/'];
    document.title = info.title;
    document.querySelector('meta[name="description"]')?.setAttribute('content', info.description);
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', `https://veliq.online${path === '/' ? '/' : path}`);
    document.querySelector('meta[property="og:title"]')?.setAttribute('content', info.title);
    document.querySelector('meta[property="og:description"]')?.setAttribute('content', info.description);
    document.querySelector('meta[property="og:url"]')?.setAttribute('content', `https://veliq.online${path === '/' ? '/' : path}`);
    document.querySelector('meta[name="twitter:title"]')?.setAttribute('content', info.title);
    document.querySelector('meta[name="twitter:description"]')?.setAttribute('content', info.description);
    if (location.hash) {
      requestAnimationFrame(() => document.getElementById(location.hash.slice(1))?.scrollIntoView());
    } else {
      window.scrollTo(0, 0);
    }
  }, [path, location.hash]);

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        className="route-transition"
        key={path}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -4 }}
        transition={{ duration: 0.22, ease: [0.2, 0.7, 0.2, 1] }}
      >
        <Routes location={location}>
          <Route path="/" element={<Home />} />
          <Route path="/features" element={<Features />} />
          <Route path="/agent-center" element={<AgentCenter />} />
          <Route path="/companion" element={<Companion />} />
          <Route path="/download" element={<Download />} />
          <Route path="/docs" element={<Docs />} />
          <Route path="/changelog" element={<Changelog />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </motion.div>
    </AnimatePresence>
  );
}

export function Prerender({ url }: { url: string }) {
  return (
    <MotionConfig reducedMotion="user">
      <div className="font-sans">
        <MemoryRouter initialEntries={[url]}>
          <RouteScreen />
        </MemoryRouter>
      </div>
    </MotionConfig>
  );
}

function App() {
  return (
    <MotionConfig reducedMotion="user">
      <div className="font-sans">
        <BrowserRouter>
          <RouteScreen />
        </BrowserRouter>
      </div>
    </MotionConfig>
  );
}

if (typeof document !== 'undefined') {
  hydrateRoot(
    document.getElementById('root')!,
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}
