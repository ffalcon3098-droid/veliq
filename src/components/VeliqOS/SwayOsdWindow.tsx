import React, { useEffect, useRef, useState } from "react";
import { dockBridge } from "../../bridge/dockBridge";
import type { DockTheme, OsdNotice } from "../../types/dock";
import { applyAtelierRuntimeTokens, applyCommunityThemeTokens } from "../../utils/atelierTheme";

export const SwayOsdWindow: React.FC = () => {
  const [notice, setNotice] = useState<OsdNotice | null>(null);
  const [theme, setTheme] = useState<DockTheme>("dark-glass");
  const clearTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;

    const applyThemeFromSettings = async () => {
      try {
        const s = await dockBridge.getSettings();
        if (!alive) return;
        setTheme(s.theme);
        applyAtelierRuntimeTokens(document.documentElement, s);
        if (s.activeCommunityTheme) {
          const list = await dockBridge.listCommunityThemes();
          if (!alive) return;
          const match = list.find((t) => t.id === s.activeCommunityTheme) ?? null;
          applyCommunityThemeTokens(document.documentElement, match);
        } else {
          applyCommunityThemeTokens(document.documentElement, null);
        }
      } catch {
        // ignore
      }
    };

    void applyThemeFromSettings();

    const showPayload = (payload: OsdNotice | null) => {
      if (!alive || !payload) return;
      setNotice(payload);
      if (clearTimerRef.current !== null) window.clearTimeout(clearTimerRef.current);
      clearTimerRef.current = window.setTimeout(() => {
        if (alive) setNotice(null);
      }, 1550);
    };

    // Hydrate initial OSD event in case it fired before React finished mounting
    dockBridge
      .getLastSwayOsd()
      .then((last) => {
        if (last) showPayload(last);
      })
      .catch(() => {});

    let unOsd: (() => void) | null = null;
    let unSet: (() => void) | null = null;

    dockBridge
      .onOsdNotice((payload) => showPayload(payload))
      .then((fn) => {
        if (!alive) fn();
        else unOsd = fn;
      })
      .catch(() => {});

    dockBridge
      .onSettingsUpdated(() => {
        void applyThemeFromSettings();
      })
      .then((fn) => {
        if (!alive) fn();
        else unSet = fn;
      })
      .catch(() => {});

    return () => {
      alive = false;
      unOsd?.();
      unSet?.();
      if (clearTimerRef.current !== null) window.clearTimeout(clearTimerRef.current);
    };
  }, []);

  if (!notice) return null;

  const hasPct = typeof notice.percent === "number" && Number.isFinite(notice.percent);
  const clampedPct = hasPct ? Math.max(0, Math.min(100, Math.round(notice.percent!))) : 0;

  return (
    <div
      data-dock-theme={theme}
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
              background: "color-mix(in srgb, var(--q-text, #e6eaf5) 16%, transparent)",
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
