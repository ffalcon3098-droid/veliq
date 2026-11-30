import React from "react";
import { Activity, Command, Keyboard, LayoutGrid, Pencil, Power, Settings, SlidersHorizontal } from "lucide-react";
import { useI18n } from "../../i18n/useI18n";

interface DockBarMenuProps {
  onSettings: () => void;
  onEditDock?: () => void;
  onCommandPalette?: () => void;
  onCheatSheet?: () => void;
  onTaskbar: () => void;
  onTaskManager?: () => void;
  onStart: () => void;
  onQuit: () => void;
}

export const DockBarMenu: React.FC<DockBarMenuProps> = ({
  onSettings,
  onEditDock,
  onCommandPalette,
  onCheatSheet,
  onTaskbar,
  onTaskManager,
  onStart,
  onQuit,
}) => {
  const { t } = useI18n();
  return (
    <div className="dock-context-menu dock-bar-menu" role="menu" aria-label="Dock">
      <div className="dock-bar-menu-head">
        <span>veliq.</span>
        <small>Dock</small>
      </div>
      {onCommandPalette && (
        <button type="button" role="menuitem" className="context-action" onClick={onCommandPalette}>
          <Command size={14} />
          <span>Command Palette</span>
        </button>
      )}
      {onCheatSheet && (
        <button type="button" role="menuitem" className="context-action" onClick={onCheatSheet}>
          <Keyboard size={14} />
          <span>Shortcuts (Ctrl+Alt+K)</span>
        </button>
      )}
      <button type="button" role="menuitem" className="context-action" onClick={onSettings}>
        <Settings size={14} />
        <span>{t("dockMenu.dockSettings")}</span>
      </button>
      {onEditDock && (
        <button type="button" role="menuitem" className="context-action" onClick={onEditDock}>
          <Pencil size={14} />
          <span>{t("dockMenu.editDock")}</span>
        </button>
      )}
      <button type="button" role="menuitem" className="context-action" onClick={onTaskbar}>
        <SlidersHorizontal size={14} />
        <span>{t("dockMenu.taskbarSettings")}</span>
      </button>
      {onTaskManager && (
        <button type="button" role="menuitem" className="context-action" onClick={onTaskManager}>
          <Activity size={14} />
          <span>{t("dockMenu.taskManager")}</span>
        </button>
      )}
      <button type="button" role="menuitem" className="context-action" onClick={onStart}>
        <LayoutGrid size={14} />
        <span>{t("dockMenu.start")}</span>
      </button>
      <div className="context-sep" role="separator" />
      <button type="button" role="menuitem" className="context-action is-danger" onClick={onQuit}>
        <Power size={14} />
        <span>{t("dockMenu.quit")}</span>
      </button>
    </div>
  );
};
