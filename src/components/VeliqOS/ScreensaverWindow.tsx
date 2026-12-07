import React, { useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { useDockState } from "../../hooks/useDockState";
import "./veliq-os.css";

const WAVE_ROWS = 9;
const WAVE_COLS = 36;
const GLYPHS = [" ", "·", ":", "▪", "▫", "◆"];

export const ScreensaverWindow: React.FC = () => {
  const { settings } = useDockState("topbar");
  const isTr = settings.language === "tr";
  const [now, setNow] = useState(() => new Date());
  const [phase, setPhase] = useState(0);
  const startMouseRef = useRef<{ x: number; y: number } | null>(null);
  const armedRef = useRef(false);

  const dismiss = () => {
    void getCurrentWebviewWindow().close().catch(() => {});
  };

  useEffect(() => {
    // Brief arming delay so the launching key/click doesn't immediately dismiss
    const armTimer = window.setTimeout(() => {
      armedRef.current = true;
    }, 450);

    const clockId = window.setInterval(() => setNow(new Date()), 1000);
    const animId = window.setInterval(() => setPhase((p) => (p + 1) % 3600), 120);

    const onKey = () => {
      if (armedRef.current) dismiss();
    };
    const onMouseDown = () => {
      if (armedRef.current) dismiss();
    };
    const onMouseMove = (e: MouseEvent) => {
      if (!armedRef.current) return;
      if (!startMouseRef.current) {
        startMouseRef.current = { x: e.clientX, y: e.clientY };
        return;
      }
      const dx = Math.abs(e.clientX - startMouseRef.current.x);
      const dy = Math.abs(e.clientY - startMouseRef.current.y);
      if (dx + dy > 22) dismiss();
    };

    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("mousemove", onMouseMove);
    return () => {
      window.clearTimeout(armTimer);
      window.clearInterval(clockId);
      window.clearInterval(animId);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("mousemove", onMouseMove);
    };
  }, []);

  const asciiArt = useMemo(() => {
    const t = phase * 0.14;
    const lines: string[] = [];
    for (let r = 0; r < WAVE_ROWS; r++) {
      let line = "";
      for (let c = 0; c < WAVE_COLS; c++) {
        const v =
          (Math.sin(c * 0.28 + t) +
            Math.cos(r * 0.65 - t * 0.7) +
            Math.sin((c + r) * 0.18 + t * 0.5)) /
          3;
        const idx = Math.max(0, Math.min(GLYPHS.length - 1, Math.floor(((v + 1) / 2) * GLYPHS.length)));
        line += GLYPHS[idx] + " ";
      }
      lines.push(line);
    }
    return lines.join("\n");
  }, [phase]);

  const timeStr = now.toLocaleTimeString(isTr ? "tr-TR" : "en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const secStr = String(now.getSeconds()).padStart(2, "0");
  const dateStr = now.toLocaleDateString(isTr ? "tr-TR" : "en-US", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <div
      className="vss-root"
      data-studio-surface="nocturne"
      data-dock-theme={settings.theme}
      onClick={() => armedRef.current && dismiss()}
    >
      <div className="vss-center">
        <pre className="vss-ascii" aria-hidden="true">
          {asciiArt}
        </pre>
        <div className="vss-clock-row">
          <span className="vss-clock-main">{timeStr}</span>
          <span className="vss-clock-sec">:{secStr}</span>
        </div>
        <div className="vss-date">{dateStr}</div>
      </div>
      <div className="vss-hint">
        {isTr ? "Uyanmak için herhangi bir tuşa bas veya fareyi oynat" : "Press any key or move mouse to wake"}
      </div>
    </div>
  );
};
