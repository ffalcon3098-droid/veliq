import React, { useEffect, useState } from "react";
import { dockBridge } from "../../bridge/dockBridge";
import { useDockState } from "../../hooks/useDockState";
import type { OsdNotice } from "../../types/dock";

export const SwayOsdWindow: React.FC = () => {
  useDockState("topbar");
  const [notice, setNotice] = useState<OsdNotice | null>(null);

  useEffect(() => {
    let alive = true;
    let unlisten: (() => void) | null = null;
    dockBridge
      .onOsdNotice((payload) => {
        if (alive) setNotice(payload);
      })
      .then((fn) => {
        if (!alive) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      alive = false;
      unlisten?.();
    };
  }, []);

  if (!notice) return null;

  const hasPct = typeof notice.percent === "number" && Number.isFinite(notice.percent);
  const clampedPct = hasPct ? Math.max(0, Math.min(100, Math.round(notice.percent!))) : 0;

  return (
    <div
      style={{
        width: "100vw",
        height: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "transparent",
        userSelect: "none",
        pointerEvents: "none",
        padding: 3,
        boxSizing: "border-box",
      }}
    >
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: hasPct ? 5 : 0,
          padding: "0 14px",
          background: "var(--q-surface-bg, #14161f)",
          border: "2px solid var(--q-accent, #7aa2f7)",
          borderRadius: 2,
          color: "var(--q-text, #e6eaf5)",
          fontFamily: 'ui-monospace, "JetBrains Mono", "Cascadia Code", Consolas, monospace',
          boxSizing: "border-box",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            fontSize: 11.5,
            lineHeight: 1,
          }}
        >
          <strong
            style={{
              color: "var(--q-accent, #7aa2f7)",
              letterSpacing: "0.08em",
              fontWeight: 700,
            }}
          >
            {notice.label}
          </strong>
          {notice.detail && (
            <span
              style={{
                opacity: 0.85,
                fontSize: 11,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {notice.detail}
            </span>
          )}
        </div>
        {hasPct && (
          <div
            style={{
              width: "100%",
              height: 4,
              background: "rgba(255,255,255,0.12)",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                width: `${clampedPct}%`,
                height: "100%",
                background: "var(--q-accent, #7aa2f7)",
                transition: "width 80ms linear",
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
};
