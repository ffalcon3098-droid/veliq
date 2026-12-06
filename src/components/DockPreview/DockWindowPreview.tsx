import React, { useEffect, useRef, useState } from "react";
import { AppWindow, X } from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import type { AppGroup } from "../../types/dock";

interface DockWindowPreviewProps {
  group: AppGroup;
  onCapturePreview: (hwnd: number) => Promise<string | null>;
  onFocusWindow: (hwnd: number) => void;
  onCloseWindow: (hwnd: number) => void;
  onClose: () => void;
}

export const DockWindowPreview: React.FC<DockWindowPreviewProps> = ({
  group,
  onCapturePreview,
  onFocusWindow,
  onCloseWindow,
  onClose,
}) => {
  const [thumbs, setThumbs] = useState<Record<number, string | null>>({});
  const leaveTimerRef = useRef<number | null>(null);

  const visibleWindows = group.windows.slice(0, 4);
  const hwndKey = visibleWindows.map((w) => w.hwnd).join(",");

  useEffect(() => {
    let alive = true;
    const validHwnds = new Set(visibleWindows.map((w) => w.hwnd));
    setThumbs((prev) => {
      const next: Record<number, string | null> = {};
      for (const [k, v] of Object.entries(prev)) {
        const num = Number(k);
        if (validHwnds.has(num)) next[num] = v;
      }
      return next;
    });
    for (const win of visibleWindows) {
      onCapturePreview(win.hwnd)
        .then((url) => {
          if (alive) {
            setThumbs((prev) => ({ ...prev, [win.hwnd]: url }));
          }
        })
        .catch(() => {
          if (alive) {
            setThumbs((prev) => ({ ...prev, [win.hwnd]: prev[win.hwnd] ?? null }));
          }
        });
    }
    return () => {
      alive = false;
    };
  }, [group.appKey, hwndKey, onCapturePreview]);

  useEffect(() => {
    return () => {
      if (leaveTimerRef.current !== null) {
        window.clearTimeout(leaveTimerRef.current);
      }
    };
  }, []);

  const handleMouseEnter = () => {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  };

  const handleMouseLeave = () => {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
    }
    leaveTimerRef.current = window.setTimeout(() => {
      dockBridge.closeHoverPanelIfOutside().catch(() => {});
    }, 180);
  };

  return (
    <div
      className="app-preview-panel"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <div className="app-preview-strip">
        {visibleWindows.map((win) => {
          const loaded = Object.prototype.hasOwnProperty.call(thumbs, win.hwnd);
          const url = thumbs[win.hwnd];
          return (
            <div
              key={win.hwnd}
              role="button"
              tabIndex={0}
              className={`app-preview-card ${win.isActive ? "is-active" : ""}`}
              onClick={() => {
                onFocusWindow(win.hwnd);
                onClose();
              }}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  e.stopPropagation();
                  onCloseWindow(win.hwnd);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onFocusWindow(win.hwnd);
                  onClose();
                }
              }}
              title={win.title || group.appName}
            >
              <div className="app-preview-thumb-box">
                {url ? (
                  <img
                    src={url}
                    alt={win.title}
                    className="app-preview-thumb-img"
                    draggable={false}
                  />
                ) : !loaded ? (
                  <div className="app-preview-thumb-skeleton" />
                ) : (
                  <div className="app-preview-thumb-fallback">
                    {group.iconDataUrl ? (
                      <img src={group.iconDataUrl} alt="" />
                    ) : (
                      <AppWindow size={24} />
                    )}
                    <span>{win.isMinimized ? "Minimized" : group.appName}</span>
                  </div>
                )}

                <button
                  type="button"
                  className="app-preview-close-btn"
                  aria-label="Close window"
                  title="Close window"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseWindow(win.hwnd);
                  }}
                >
                  <X size={11} />
                </button>

                <div className="app-preview-overlay-bar">
                  {group.iconDataUrl ? (
                    <img
                      src={group.iconDataUrl}
                      alt=""
                      className="app-preview-app-ico"
                      draggable={false}
                    />
                  ) : (
                    <AppWindow size={12} />
                  )}
                  <span className="app-preview-card-title">
                    {win.title || group.appName}
                  </span>
                  {win.isActive && <span className="app-preview-active-dot" />}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
