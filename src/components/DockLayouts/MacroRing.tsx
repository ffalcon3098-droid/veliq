import React, { useMemo, useState } from "react";
import {
  BarChart3,
  Briefcase,
  Factory,
  Gamepad2,
  Layers,
  LayoutGrid,
  Moon,
  Palette,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Sun,
  Tag,
  X,
} from "lucide-react";
import type { TranslateFn } from "../../i18n/useI18n";
import type { SpaceLiveMeta, StudioSurface, WorkLayout } from "../../types/dock";

interface MacroRingProps {
  closing: boolean;
  entered: boolean;
  busy: boolean;
  drift: boolean;
  status: string;
  error: string;
  accent: string;
  studioSurface: StudioSurface;
  activeId?: string;
  selectedId?: string;
  activeLayout: WorkLayout | null;
  resumeLayout: WorkLayout | null;
  slotMap: Map<number, WorkLayout>;
  slotCount: number;
  spacesMetaMap?: Map<string, SpaceLiveMeta>;
  t: TranslateFn;
  onApply: (id: string) => void;
  onOverwrite: (id: string) => void;
  onRecordSlot: (slotNum: number) => void;
  onStampResume: () => void;
  onOpenStudio: (focusId?: string) => void;
  onToggleSurface: () => void;
  onClose: () => void;
}

const ORB_PALETTE = [
  "#9368ff", // Violet (Builder)
  "#38bdf8", // Cyan (Industrial)
  "#34d399", // Emerald (Branding / Creative)
  "#fb7185", // Coral-Pink (Marketing / Gaming)
  "#fbbf24", // Amber (Focus / Resume)
  "#60a5fa", // Sky
];

function renderOrbGlyph(layout: WorkLayout | null, kind: "resume" | "filled" | "empty"): React.ReactNode {
  if (kind === "resume") return <RotateCcw size={13} strokeWidth={2.2} />;
  if (!layout) return <Plus size={15} strokeWidth={2.2} />;
  const hay = `${layout.name} ${layout.kitOverride ?? ""}`.toLowerCase();
  if (hay.includes("indust") || hay.includes("plc") || hay.includes("fab")) {
    return <Factory size={13} strokeWidth={2.1} />;
  }
  if (hay.includes("gam") || hay.includes("mmo") || hay.includes("oyun")) {
    return <Gamepad2 size={13} strokeWidth={2.1} />;
  }
  if (hay.includes("market") || hay.includes("analyt") || hay.includes("data")) {
    return <BarChart3 size={13} strokeWidth={2.1} />;
  }
  if (hay.includes("brand") || hay.includes("design") || hay.includes("tasar")) {
    return <Tag size={13} strokeWidth={2.1} />;
  }
  if (hay.includes("focus") || hay.includes("odak") || hay.includes("vibe")) {
    return <Sparkles size={13} strokeWidth={2.1} />;
  }
  if (hay.includes("meet") || hay.includes("work") || hay.includes("sunum")) {
    return <Briefcase size={13} strokeWidth={2.1} />;
  }
  return <Layers size={13} strokeWidth={2.1} />;
}

function renderMiniWireframe(layout: WorkLayout | null, nodeColor: string): React.ReactNode {
  const winCount = layout?.windows?.length ?? 0;
  return (
    <svg viewBox="0 0 54 24" className="macro-orb-wireframe" aria-hidden="true">
      <rect
        x="1"
        y="1"
        width="52"
        height="22"
        rx="4"
        fill="rgba(10, 12, 26, 0.72)"
        stroke="rgba(255, 255, 255, 0.16)"
        strokeWidth="1"
      />
      {/* Left rail */}
      <rect x="4" y="4" width="8" height="16" rx="2" fill="rgba(255, 255, 255, 0.1)" />
      <circle cx="8" cy="7.5" r="1.1" fill={nodeColor} />
      <circle cx="8" cy="11.5" r="1.1" fill="rgba(255,255,255,0.45)" />
      <circle cx="8" cy="15.5" r="1.1" fill="rgba(255,255,255,0.35)" />
      {/* Main tiles reflecting window density */}
      {winCount <= 1 ? (
        <>
          <rect x="15" y="4" width="35" height="7" rx="2" fill={nodeColor} fillOpacity="0.34" />
          <rect x="15" y="13" width="22" height="7" rx="2" fill="rgba(255,255,255,0.14)" />
          <rect x="39" y="13" width="11" height="7" rx="2" fill={nodeColor} fillOpacity="0.24" />
        </>
      ) : winCount === 2 ? (
        <>
          <rect x="15" y="4" width="19" height="16" rx="2" fill={nodeColor} fillOpacity="0.34" />
          <rect x="36" y="4" width="14" height="16" rx="2" fill="rgba(255,255,255,0.16)" />
        </>
      ) : (
        <>
          <rect x="15" y="4" width="21" height="16" rx="2" fill={nodeColor} fillOpacity="0.34" />
          <rect x="38" y="4" width="12" height="7" rx="2" fill="rgba(255,255,255,0.2)" />
          <rect x="38" y="13" width="12" height="7" rx="2" fill={nodeColor} fillOpacity="0.25" />
        </>
      )}
    </svg>
  );
}

export const MacroRing: React.FC<MacroRingProps> = ({
  closing,
  entered,
  busy,
  drift,
  status,
  error,
  accent,
  studioSurface,
  activeId,
  selectedId,
  activeLayout,
  resumeLayout,
  slotMap,
  slotCount,
  spacesMetaMap,
  t,
  onApply,
  onOverwrite,
  onRecordSlot,
  onStampResume,
  onOpenStudio,
  onToggleSurface,
  onClose,
}) => {
  const [hoveredSlot, setHoveredSlot] = useState<string | null>(null);

  const ringNodes = useMemo(() => {
    const CX = 150;
    const CY = 150;
    const R = 102;
    const items: Array<{
      key: string;
      kind: "resume" | "filled" | "empty";
      numLabel: string;
      slotNum: number;
      layout: WorkLayout | null;
      color: string;
      x: number;
      y: number;
      deg: number;
    }> = [];
    const total = (resumeLayout ? 1 : 0) + slotCount;
    let ringIdx = 0;

    if (resumeLayout) {
      const deg = -90;
      const rad = (deg * Math.PI) / 180;
      items.push({
        key: "resume",
        kind: "resume",
        numLabel: "0",
        slotNum: 0,
        layout: resumeLayout,
        color: resumeLayout.color || ORB_PALETTE[0],
        x: CX + R * Math.cos(rad),
        y: CY + R * Math.sin(rad),
        deg,
      });
      ringIdx += 1;
    }

    for (let i = 0; i < slotCount; i += 1) {
      const slotNum = i + 1;
      const layout = slotMap.get(slotNum) ?? null;
      const deg = -90 + (ringIdx * 360) / total;
      const rad = (deg * Math.PI) / 180;
      const paletteColor = ORB_PALETTE[ringIdx % ORB_PALETTE.length];
      items.push({
        key: layout ? layout.id : `empty-${slotNum}`,
        kind: layout ? "filled" : "empty",
        numLabel: String(slotNum),
        slotNum,
        layout,
        color: layout?.color || paletteColor,
        x: CX + R * Math.cos(rad),
        y: CY + R * Math.sin(rad),
        deg,
      });
      ringIdx += 1;
    }
    return items;
  }, [resumeLayout, slotCount, slotMap]);

  const isDenseRing = ringNodes.length >= 6;

  const activeNodeDeg = useMemo(() => {
    const active = ringNodes.find(
      (n) => Boolean(n.layout) && n.layout?.id === activeId
    );
    return active?.deg ?? -90;
  }, [activeId, ringNodes]);

  const activeArcPath = useMemo(() => {
    const R = 102;
    const startRad = ((activeNodeDeg - 28) * Math.PI) / 180;
    const endRad = ((activeNodeDeg + 28) * Math.PI) / 180;
    const x1 = 150 + R * Math.cos(startRad);
    const y1 = 150 + R * Math.sin(startRad);
    const x2 = 150 + R * Math.cos(endRad);
    const y2 = 150 + R * Math.sin(endRad);
    return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${R} ${R} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
  }, [activeNodeDeg]);

  const hoveredNode = useMemo(
    () => ringNodes.find((n) => n.key === hoveredSlot) ?? null,
    [hoveredSlot, ringNodes]
  );

  const handleOrbitWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (ringNodes.length === 0) return;
    if (Math.abs(event.deltaY) < 4 && Math.abs(event.deltaX) < 4) return;
    event.preventDefault();
    const delta = event.deltaY >= 0 ? 1 : -1;
    const currentIdx = hoveredSlot
      ? ringNodes.findIndex((n) => n.key === hoveredSlot)
      : ringNodes.findIndex((n) => Boolean(n.layout) && n.layout?.id === activeId);
    const startIdx = currentIdx >= 0 ? currentIdx : 0;
    const nextIdx = (startIdx + delta + ringNodes.length) % ringNodes.length;
    setHoveredSlot(ringNodes[nextIdx].key);
  };

  const surfaceBadgeLabel =
    studioSurface === "aurora"
      ? "Aurora"
      : studioSurface === "nocturne"
        ? "Nocturne"
        : "Daylight";

  return (
    <section
      className={`macro-ring-shell ${isDenseRing ? "is-dense" : ""} ${
        closing ? "is-close" : entered ? "is-open" : ""
      }`}
      style={{ "--desk-accent": accent } as React.CSSProperties}
      aria-label={t("ring.aria")}
    >
      <div className="macro-ring-frame">
        <header className="macro-ring-header">
          <div className="macro-ring-brand">
            <span className="macro-ring-logo" aria-hidden="true">
              V
            </span>
            <strong>VELIQ</strong>
            <span className="macro-ring-sep" aria-hidden="true" />
            <span className="macro-ring-subtitle">{t("ring.selectorTitle")}</span>
          </div>
          <div className="macro-ring-head-actions">
            <button
              type="button"
              className="macro-head-pill"
              title={t("ring.theme")}
              onClick={onToggleSurface}
            >
              {studioSurface === "aurora" ? (
                <Sparkles size={11} />
              ) : studioSurface === "nocturne" ? (
                <Moon size={11} />
              ) : (
                <Sun size={11} />
              )}
              <span>{surfaceBadgeLabel}</span>
            </button>
            <button
              type="button"
              className="macro-head-icon"
              title={`${t("common.close")} (Esc)`}
              aria-label={t("common.close")}
              onClick={onClose}
            >
              <X size={13} />
            </button>
          </div>
        </header>

        <div className="macro-ring-wheel" onWheel={handleOrbitWheel}>
          <svg className="macro-ring-svg" viewBox="0 0 300 300" aria-hidden="true">
            <defs>
              <linearGradient id="macroTrackLight" x1="12%" y1="8%" x2="88%" y2="92%">
                <stop offset="0%" stopColor="#dcd5f2" stopOpacity="0.92" />
                <stop offset="50%" stopColor="#ece9f6" stopOpacity="0.88" />
                <stop offset="100%" stopColor="#d2ddf4" stopOpacity="0.92" />
              </linearGradient>
              <linearGradient id="macroTrackDark" x1="12%" y1="8%" x2="88%" y2="92%">
                <stop offset="0%" stopColor="#353154" stopOpacity="0.9" />
                <stop offset="50%" stopColor="#232238" stopOpacity="0.86" />
                <stop offset="100%" stopColor="#2c3554" stopOpacity="0.9" />
              </linearGradient>
              <linearGradient id="macroTrackAurora" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#a78bfa" stopOpacity="0.58" />
                <stop offset="45%" stopColor="#60a5fa" stopOpacity="0.46" />
                <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.54" />
              </linearGradient>
              <linearGradient id="macroRimHighlight" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.65" />
                <stop offset="50%" stopColor="#a78bfa" stopOpacity="0.3" />
                <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.45" />
              </linearGradient>
              <linearGradient id="macroAuroraWave" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#6366f1" stopOpacity="0.1" />
                <stop offset="30%" stopColor="#38bdf8" stopOpacity="0.9" />
                <stop offset="65%" stopColor="#a855f7" stopOpacity="0.92" />
                <stop offset="100%" stopColor="#fb923c" stopOpacity="0.85" />
              </linearGradient>
            </defs>

            <circle
              className="macro-ring-outer-halo"
              cx="150"
              cy="150"
              r="126"
              fill="none"
              strokeWidth="1"
              strokeDasharray="3 5"
            />
            <circle
              className="macro-ring-track"
              cx="150"
              cy="150"
              r="102"
              fill="none"
              strokeWidth="20"
            />
            <circle
              className="macro-ring-bevel"
              cx="150"
              cy="150"
              r="112"
              fill="none"
              stroke="url(#macroRimHighlight)"
              strokeWidth="1.2"
            />
            <circle
              className="macro-ring-hairline"
              cx="150"
              cy="150"
              r="92"
              fill="none"
              strokeWidth="1"
            />
            <path
              className="macro-ring-active-arc"
              d={activeArcPath}
              fill="none"
              strokeWidth="4"
              strokeLinecap="round"
            />
            {Array.from({ length: 12 }, (_, idx) => idx * 30).map((deg) => {
              const rad = (deg * Math.PI) / 180;
              const major = deg % 90 === 0;
              return (
                <line
                  key={deg}
                  className={`macro-ring-tick ${major ? "is-major" : ""}`}
                  x1={150 + (major ? 84 : 87) * Math.cos(rad)}
                  y1={150 + (major ? 84 : 87) * Math.sin(rad)}
                  x2={150 + 91 * Math.cos(rad)}
                  y2={150 + 91 * Math.sin(rad)}
                  strokeWidth={major ? "1.4" : "0.95"}
                />
              );
            })}
          </svg>

          {/* Center Editorial / Aurora Hub */}
          <div className="macro-ring-center" aria-live="polite">
            <span className="macro-center-eyebrow">VELIQ</span>
            {hoveredNode ? (
              hoveredNode.kind === "resume" ? (
                <>
                  <strong className="macro-center-title">{t("ring.lastStateTitle")}</strong>
                  <span className="macro-center-sub">{t("ring.lastHint")}</span>
                </>
              ) : hoveredNode.kind === "filled" && hoveredNode.layout ? (
                <>
                  <strong className="macro-center-title">{hoveredNode.layout.name}</strong>
                  <span className="macro-center-sub">
                    {t("ring.windowsCount", { count: hoveredNode.layout.windows.length })} · Slot {hoveredNode.slotNum}
                  </span>
                </>
              ) : (
                <>
                  <strong className="macro-center-title">{t("ring.emptySlotShort")}</strong>
                  <span className="macro-center-sub">{t("ring.emptyHint")}</span>
                </>
              )
            ) : (
              <>
                <strong className="macro-center-title">{t("ring.workLayouts")}</strong>
                <span className="macro-center-sub">{t("ring.subtitle")}</span>
              </>
            )}
            <svg viewBox="0 0 120 22" className="macro-center-wave" aria-hidden="true">
              <path
                d="M4 13 C 24 2, 42 20, 64 11 C 84 3, 100 18, 116 9"
                fill="none"
                stroke="url(#macroAuroraWave)"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <path
                d="M8 16 C 30 7, 50 22, 72 13 C 92 6, 106 16, 115 11"
                fill="none"
                stroke="url(#macroAuroraWave)"
                strokeWidth="1.4"
                strokeLinecap="round"
                opacity="0.55"
              />
            </svg>
          </div>

          {ringNodes.map((node) => {
            const isActive = Boolean(node.layout) && activeId === node.layout?.id;
            const nodeColor = node.color || accent;
            const displayName =
              node.kind === "resume"
                ? t("ring.lastState")
                : node.layout?.name || `Slot ${node.slotNum}`;
            const nodeMeta = node.layout ? spacesMetaMap?.get(node.layout.id) : undefined;
            const rollup = nodeMeta?.rollupStatus ?? "idle";

            return (
              <div
                key={node.key}
                className={`macro-node-wrap ${
                  hoveredSlot === node.key ? "is-hovered" : ""
                }`}
                style={
                  {
                    left: `${node.x}px`,
                    top: `${node.y}px`,
                    "--node-accent": nodeColor,
                  } as React.CSSProperties
                }
                onMouseEnter={() => setHoveredSlot(node.key)}
                onMouseLeave={() =>
                  setHoveredSlot((prev) => (prev === node.key ? null : prev))
                }
              >
                <button
                  type="button"
                  disabled={busy}
                  className={`macro-node is-${node.kind} ${
                    isActive ? "is-active" : ""
                  }`}
                  title={
                    node.kind === "resume"
                      ? t("ring.lastStateTooltip")
                      : node.kind === "filled" && node.layout
                        ? t("ring.filledTooltip", {
                            slot: node.slotNum,
                            name: node.layout.name,
                          })
                        : t("ring.emptyTooltip", { slot: node.slotNum })
                  }
                  onClick={() => {
                    if (node.kind === "empty") {
                      onRecordSlot(node.slotNum);
                    } else if (node.layout) {
                      onApply(node.layout.id);
                    }
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    if (node.kind === "resume") {
                      onStampResume();
                    } else if (node.kind === "filled" && node.layout) {
                      onOverwrite(node.layout.id);
                    } else {
                      onRecordSlot(node.slotNum);
                    }
                  }}
                >
                  {node.kind === "empty" ? (
                    <>
                      <span className="macro-orb-glyph is-empty">
                        <Plus size={15} />
                      </span>
                      <span className="macro-orb-title">Slot {node.slotNum}</span>
                    </>
                  ) : (
                    <>
                      <span className="macro-orb-glyph">
                        {renderOrbGlyph(node.layout, node.kind)}
                      </span>
                      {rollup !== "idle" && (
                        <span
                          className={`space-status-dot is-${rollup} is-orb`}
                          title={`${rollup}${nodeMeta?.gitBranch ? ` · ${nodeMeta.gitBranch}` : ""}`}
                          aria-hidden="true"
                        />
                      )}
                      <span className="macro-orb-title">{displayName}</span>
                      {!isDenseRing && renderMiniWireframe(node.layout, nodeColor)}
                      {isActive && (
                        <span className="macro-orb-active-badge">
                          {t("common.active")}
                        </span>
                      )}
                    </>
                  )}
                </button>

                {node.kind !== "empty" && node.layout && (
                  <div className="macro-node-satellites">
                    <button
                      type="button"
                      className="macro-sat-btn"
                      disabled={busy}
                      title={
                        node.kind === "resume"
                          ? t("ring.snapshotResume")
                          : t("ring.overwriteSlot", { slot: node.slotNum })
                      }
                      aria-label={t("ring.overwriteSlot", { slot: node.slotNum })}
                      onClick={(event) => {
                        event.stopPropagation();
                        if (node.kind === "resume") {
                          onStampResume();
                        } else if (node.layout) {
                          onOverwrite(node.layout.id);
                        }
                      }}
                    >
                      <Save size={9} />
                    </button>
                    {node.kind === "filled" && (
                      <button
                        type="button"
                        className="macro-sat-btn"
                        title={t("ring.editSlot", { slot: node.slotNum })}
                        aria-label={t("ring.editSlot", { slot: node.slotNum })}
                        onClick={(event) => {
                          event.stopPropagation();
                          onOpenStudio(node.layout?.id);
                        }}
                      >
                        <Pencil size={9} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="macro-ring-pill">
          <div className="macro-pill-info">
            {error ? (
              <span className="macro-pill-err">{error}</span>
            ) : status ? (
              <span className="macro-pill-ok">{status}</span>
            ) : (
              <span>
                {activeLayout ? (
                  <>
                    {t("ring.activePrefix")} <strong>{activeLayout.name}</strong>
                    {drift ? (
                      <span className="macro-pill-drift"> · {t("ring.changed")}</span>
                    ) : null}
                  </>
                ) : (
                  t("ring.fallbackKeys")
                )}
              </span>
            )}
          </div>

          <div className="macro-pill-actions">
            {activeLayout && (
              <button
                type="button"
                className="macro-pill-btn is-primary"
                disabled={busy}
                title={t("ring.saveTooltip")}
                onClick={() => onOverwrite(activeLayout.id)}
              >
                <Save size={12} />
                <span>{t("ring.save")}</span>
              </button>
            )}
            <button
              type="button"
              className="macro-pill-btn"
              title={t("ring.studioTooltip")}
              onClick={() => onOpenStudio(selectedId)}
            >
              <LayoutGrid size={12} />
              <span>{t("ring.openStudio")}</span>
            </button>
            <button
              type="button"
              className="macro-pill-btn"
              title={t("ring.theme")}
              onClick={onToggleSurface}
            >
              <Palette size={12} />
              <span>{t("ring.theme")}</span>
            </button>
            <button
              type="button"
              className="macro-pill-icon"
              title={`${t("common.close")} (Esc)`}
              aria-label={t("common.close")}
              onClick={onClose}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
