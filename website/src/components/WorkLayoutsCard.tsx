import React, { useState } from 'react';
import { DESK_DEMO_PRESETS } from '../data/productData';

const RING_SLOTS = [
  { slot: '0', angle: -90, presetIndex: 0 },
  { slot: '1', angle: -50, presetIndex: 1 },
  { slot: '2', angle: -10, presetIndex: 2 },
  { slot: '3', angle: 30, presetIndex: 3 },
  { slot: '4', angle: 70, presetIndex: null },
  { slot: '5', angle: 110, presetIndex: null },
  { slot: '6', angle: 150, presetIndex: null },
  { slot: '7', angle: 190, presetIndex: null },
  { slot: '8', angle: 230, presetIndex: null },
] as const;

export function WorkLayoutsCard() {
  const [deskIdx, setDeskIdx] = useState(1);
  const desk = DESK_DEMO_PRESETS[deskIdx];
  const activeAngle = RING_SLOTS.find((s) => s.presetIndex === deskIdx)?.angle ?? -50;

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
          <svg
            className="desk-ring-arc-svg"
            viewBox="0 0 124 124"
            aria-hidden="true"
          >
            <circle cx="62" cy="62" r="46" className="desk-ring-track" />
            <circle
              cx="62"
              cy="62"
              r="46"
              className="desk-ring-active-arc"
              style={{
                transform: `rotate(${activeAngle}deg)`,
                transformOrigin: '62px 62px',
              }}
            />
          </svg>
          <span className="desk-mini-ring-hub" aria-hidden="true">
            S
          </span>
          {RING_SLOTS.map((node) => {
            const rad = (node.angle * Math.PI) / 180;
            const left = 62 + 46 * Math.cos(rad);
            const top = 62 + 46 * Math.sin(rad);
            const isInteractive = node.presetIndex !== null;
            const isActive = node.presetIndex === deskIdx;
            const preset = isInteractive ? DESK_DEMO_PRESETS[node.presetIndex!] : null;

            return isInteractive ? (
              <button
                key={node.slot}
                type="button"
                title={`${node.slot} · ${preset!.name}`}
                aria-label={`Macro slot ${node.slot}: ${preset!.name}`}
                aria-pressed={isActive}
                style={{ left: `${left}px`, top: `${top}px` }}
                className={`desk-mini-ring-node ${isActive ? 'is-active' : ''}`}
                onClick={() => setDeskIdx(node.presetIndex!)}
              >
                {node.slot}
              </button>
            ) : (
              <span
                key={node.slot}
                style={{ left: `${left}px`, top: `${top}px` }}
                className="desk-mini-ring-node is-slot-empty"
                title={`Macro slot ${node.slot} (customizable)`}
                aria-hidden="true"
              >
                {node.slot}
              </span>
            );
          })}
        </div>

        <div className="desk-mini-monitor" aria-live="polite">
          {desk.windows.map((win, winIndex) => {
            const hidden = 'hidden' in win && win.hidden;
            return (
              <div
                key={winIndex}
                className={`desk-mini-win ${win.focus ? 'is-focus' : ''} ${hidden ? 'is-hidden-slot' : ''}`}
                style={{
                  left: win.left,
                  top: win.top,
                  width: win.width,
                  height: win.height,
                }}
              >
                <span>{win.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="desk-mini-foot">
        <span>Theme: {desk.theme}</span>
        <span>Ctrl+Alt+L · {desk.widgets}</span>
      </div>
    </div>
  );
}
