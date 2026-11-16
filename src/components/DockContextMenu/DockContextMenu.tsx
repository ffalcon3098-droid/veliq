import React from "react";
import { ExternalLink, Pin, PinOff, X, XCircle } from "lucide-react";
import type { AppGroup } from "../../types/dock";

interface DockContextMenuProps {
  group: AppGroup;
  onFocusWindow: (hwnd: number) => void;
  onCloseWindow: (hwnd: number) => void;
  onLaunch: (exePath: string) => void;
  onTogglePin: (group: AppGroup) => void;
  onClose: () => void;
}

export const DockContextMenu: React.FC<DockContextMenuProps> = ({
  group,
  onFocusWindow,
  onCloseWindow,
  onLaunch,
  onTogglePin,
  onClose,
}) => {
  return (
    <div className="dock-context-menu" role="menu" aria-label={group.appName}>
      <div className="context-header">
        <span className="context-title">{group.appName}</span>
        <button
          type="button"
          className="settings-icon-btn"
          onClick={onClose}
          title="Close menu"
        >
          <X size={13} />
        </button>
      </div>

      {group.windows.length > 0 && (
        <div className="context-section">
          {group.windows.map((win) => (
            <div key={win.hwnd} className="context-window-row">
              <button
                type="button"
                className={`context-action context-window-btn ${
                  win.isActive ? "is-active" : ""
                }`}
                onClick={() => {
                  onFocusWindow(win.hwnd);
                  onClose();
                }}
              >
                <span className="context-window-title">{win.title}</span>
              </button>
              <button
                type="button"
                className="context-close-win-btn"
                title="Close window"
                onClick={() => {
                  onCloseWindow(win.hwnd);
                  onClose();
                }}
              >
                <XCircle size={13} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="context-section">
        {group.exePath && (
          <button
            type="button"
            className="context-action"
            onClick={() => {
              onLaunch(group.exePath);
              onClose();
            }}
          >
            <ExternalLink size={13} />
            <span>
              {group.windows.length === 0 ? "Open" : "Launch New Window"}
            </span>
          </button>
        )}

        <button
          type="button"
          className="context-action"
          onClick={() => {
            onTogglePin(group);
            onClose();
          }}
        >
          {group.isPinned ? <PinOff size={13} /> : <Pin size={13} />}
          <span>{group.isPinned ? "Unpin from Dock" : "Pin to Dock"}</span>
        </button>
      </div>
    </div>
  );
};
