import React, { useMemo, useState } from "react";
import {
  Moon,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sun,
  X,
} from "lucide-react";
import type { TranslateFn } from "../../i18n/useI18n";
import type { StudioSurface, WorkLayout } from "../../types/dock";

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
  t: TranslateFn;
  onApply: (id: string) => void;
  onOverwrite: (id: string) => void;
  onRecordSlot: (slotNum: number) => void;
  onStampResume: () => void;
  onOpenStudio: (focusId?: string) => void;
  onToggleSurface: () => void;
  onClose: () => void;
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
    const CX = 140;
    const CY = 140;
    const R = 104;
    const items: Array<{
      key: string;
      kind: "resume" | "filled" | "empty";
      numLabel: string;
      slotNum: number;
      layout: WorkLayout | null;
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
      items.push({
        key: layout ? layout.id : `empty-${slotNum}`,
        kind: layout ? "filled" : "empty",
        numLabel: String(slotNum),
        slotNum,
        layout,
        x: CX + R * Math.cos(rad),
        y: CY + R * Math.sin(rad),
        deg,
      });
      ringIdx += 1;
    }
    return items;
  }, [resumeLayout, slotCount, slotMap]);

  const activeNodeDeg = useMemo(() => {
    const active = ringNodes.find(
      (n) => Boolean(n.layout) && n.layout?.id === activeId
    );
    return active?.deg ?? -90;
  }, [activeId, ringNodes]);

  const activeArcPath = useMemo(() => {
    const R = 104;
    const startRad = ((activeNodeDeg - 26) * Math.PI) / 180;
    const endRad = ((activeNodeDeg + 26) * Math.PI) / 180;
    const x1 = 140 + R * Math.cos(startRad);
    const y1 = 140 + R * Math.sin(startRad);
    const x2 = 140 + R * Math.cos(endRad);
    const y2 = 140 + R * Math.sin(endRad);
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

  return (
    <section
      className={`macro-ring-shell ${
        closing ? "is-close" : entered ? "is-open" : ""
      }`}
      style={{ "--desk-accent": accent } as React.CSSProperties}
      aria-label={t("ring.aria")}
    >
      <div className="macro-ring-wheel" onWheel={handleOrbitWheel}>
        <svg className="macro-ring-svg" viewBox="0 0 280 280" aria-hidden="true">
          <defs>
            <linearGradient id="macroTrackLight" x1="15%" y1="10%" x2="85%" y2="90%">
              <stop offset="0%" stopColor="#ded7f0" stopOpacity="0.92" />
              <stop offset="52%" stopColor="#e7e4f2" stopOpacity="0.88" />
              <stop offset="100%" stopColor="#d3dcf0" stopOpacity="0.92" />
            </linearGradient>
            <linearGradient id="macroTrackDark" x1="15%" y1="10%" x2="85%" y2="90%">
              <stop offset="0%" stopColor="#2f2a44" stopOpacity="0.94" />
              <stop offset="52%" stopColor="#222030" stopOpacity="0.92" />
              <stop offset="100%" stopColor="#2c3148" stopOpacity="0.94" />
            </linearGradient>
            <linearGradient id="macroRimHighlight" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.65" />
              <stop offset="50%" stopColor="#9f96c8" stopOpacity="0.25" />
              <stop offset="100%" stopColor="#6c6396" stopOpacity="0.4" />
            </linearGradient>
          </defs>
          <circle
            className="macro-ring-outer-halo"
            cx="140"
            cy="140"
            r="121"
            fill="none"
            strokeWidth="1"
            strokeDasharray="3 5"
          />
          <circle
            className="macro-ring-track"
            cx="140"
            cy="140"
            r="104"
            fill="none"
            strokeWidth="18"
          />
          <circle
            className="macro-ring-bevel"
            cx="140"
            cy="140"
            r="113"
            fill="none"
            stroke="url(#macroRimHighlight)"
            strokeWidth="1.2"
          />
          <circle
            className="macro-ring-hairline"
            cx="140"
            cy="140"
            r="95"
            fill="none"
            strokeWidth="1"
          />
          <circle
            className="macro-ring-accent-arc"
            cx="140"
            cy="140"
            r="104"
            fill="none"
            strokeWidth="1"
          />
          <path
            className="macro-ring-active-arc"
            d={activeArcPath}
            fill="none"
            strokeWidth="3"
            strokeLinecap="round"
          />
          {Array.from({ length: 24 }, (_, idx) => idx * 15).map((deg) => {
            const rad = (deg * Math.PI) / 180;
            const major = deg % 45 === 0;
            return (
              <line
                key={deg}
                className={`macro-ring-tick ${major ? "is-major" : ""}`}
                x1={140 + (major ? 89 : 91) * Math.cos(rad)}
                y1={140 + (major ? 89 : 91) * Math.sin(rad)}
                x2={140 + 94 * Math.cos(rad)}
                y2={140 + 94 * Math.sin(rad)}
                strokeWidth={major ? "1.25" : "0.9"}
              />
            );
          })}
        </svg>

        <button
          type="button"
          className="macro-ring-hole"
          aria-label={t("ring.close")}
          onClick={onClose}
        />

        {ringNodes.map((node) => {
          const isActive = Boolean(node.layout) && activeId === node.layout?.id;
          const nodeColor = node.layout?.color || accent;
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
                {node.kind === "resume" ? (
                  <>
                    <RotateCcw size={13} />
                    <span className="macro-node-sub">{t("ring.lastState")}</span>
                  </>
                ) : node.kind === "filled" && node.layout ? (
                  <>
                    <span className="macro-node-num">{node.numLabel}</span>
                    <span className="macro-node-sub">
                      {node.layout.windows.length}w
                    </span>
                  </>
                ) : (
                  <>
                    <span className="macro-node-num">{node.numLabel}</span>
                    <span className="macro-node-plus">
                      <Plus size={9} />
                    </span>
                  </>
                )}
                {isActive && <span className="macro-node-dot" />}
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
          ) : hoveredNode ? (
            hoveredNode.kind === "resume" ? (
              <span>
                <strong>0 · {t("ring.lastStateTitle")}</strong> — {t("ring.lastHint")}
              </span>
            ) : hoveredNode.kind === "filled" && hoveredNode.layout ? (
              <span>
                <strong>
                  {hoveredNode.slotNum} · {hoveredNode.layout.name}
                </strong>{" "}
                · {t("ring.windowsCount", { count: hoveredNode.layout.windows.length })}
              </span>
            ) : (
              <span>
                <strong>
                  {hoveredNode.slotNum} · {t("ring.emptySlotShort")}
                </strong>{" "}
                — {t("ring.emptyHint")}
              </span>
            )
          ) : (
            <span>
              {activeLayout ? (
                <>
                  {t("ring.activePrefix")} <strong>{activeLayout.name}</strong>
                  {drift ? ` · ${t("ring.changed")}` : ""}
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
              <Save size={11} />
              <span>{t("ring.save")}</span>
            </button>
          )}
          <button
            type="button"
            className="macro-pill-btn"
            title={t("ring.studioTooltip")}
            onClick={() => onOpenStudio(selectedId)}
          >
            <SlidersHorizontal size={11} />
            <span>{t("ring.studio")}</span>
          </button>
          <button
            type="button"
            className="macro-pill-icon"
            title={
              studioSurface === "parchment"
                ? "Atelier Nocturne"
                : "Atelier Parchment"
            }
            aria-label="Toggle surface theme"
            onClick={onToggleSurface}
          >
            {studioSurface === "parchment" ? <Moon size={11} /> : <Sun size={11} />}
          </button>
          <button
            type="button"
            className="macro-pill-icon"
            title={`${t("common.close")} (Esc)`}
            aria-label={t("common.close")}
            onClick={onClose}
          >
            <X size={12} />
          </button>
        </div>
      </div>
    </section>
  );
};
