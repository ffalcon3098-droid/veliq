import React from "react";
import { LayoutGrid, Power, Settings, SlidersHorizontal } from "lucide-react";

interface DockBarMenuProps {
  onSettings: () => void;
  onTaskbar: () => void;
  onStart: () => void;
  onQuit: () => void;
}

export const DockBarMenu: React.FC<DockBarMenuProps> = ({
  onSettings,
  onTaskbar,
  onStart,
  onQuit,
}) => (
  <div className="dock-context-menu dock-bar-menu" role="menu" aria-label="Dock">
    <button type="button" className="context-action" onClick={onSettings}>
      <Settings size={14} />
      <span>Dock settings</span>
    </button>
    <button type="button" className="context-action" onClick={onTaskbar}>
      <SlidersHorizontal size={14} />
      <span>Taskbar settings</span>
    </button>
    <button type="button" className="context-action" onClick={onStart}>
      <LayoutGrid size={14} />
      <span>Start</span>
    </button>
    <button type="button" className="context-action is-danger" onClick={onQuit}>
      <Power size={14} />
      <span>Quit veliq</span>
    </button>
  </div>
);
