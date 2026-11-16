import React, { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { useDockState } from "../../hooks/useDockState";
import { AppIcon } from "../AppIcon/AppIcon";
import { ContextMenu } from "../ContextMenu/ContextMenu";
import { SettingsPanel } from "../Settings/SettingsPanel";

export const Dock: React.FC = () => {
  const {
    snapshot,
    settings,
    monitors,
    settingsOpen,
    contextApp,
    statusMessage,
    activateAppGroup,
    openContextMenu,
    togglePin,
    reorderPinned,
    launchApp,
    focusWindow,
    closeWindow,
    updateSettings,
    setSettingsOpen,
    refresh,
    quit,
  } = useDockState();

  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [dragKey, setDragKey] = useState<string | null>(null);

  const useGlass =
    settings.transparentMode &&
    snapshot.compositionEnabled &&
    settings.theme !== "solid-dark";

  const themeClass = !useGlass
    ? "theme-solid-dark"
    : settings.theme === "light-glass"
    ? "theme-light-glass"
    : "theme-dark-glass";

  const hoveredIndex = hoveredKey
    ? snapshot.apps.findIndex((a) => a.appKey === hoveredKey)
    : -1;

  const getHoverScale = (index: number): number => {
    if (hoveredIndex < 0) return 1;
    const dist = Math.abs(index - hoveredIndex);
    if (dist === 0) return 1.18;
    if (dist === 1) return 1.07;
    return 1;
  };

  return (
    <div className="dock-viewport">
      {statusMessage && (
        <div className="dock-toast" role="status">
          {statusMessage}
        </div>
      )}

      {contextApp && !settingsOpen && (
        <ContextMenu
          group={contextApp}
          onFocusWindow={focusWindow}
          onCloseWindow={closeWindow}
          onLaunch={launchApp}
          onTogglePin={togglePin}
          onClose={() => openContextMenu(null)}
        />
      )}

      {settingsOpen && (
        <SettingsPanel
          settings={settings}
          monitors={monitors}
          compositionEnabled={snapshot.compositionEnabled}
          onUpdate={updateSettings}
          onRefresh={refresh}
          onClose={() => setSettingsOpen(false)}
          onQuit={quit}
        />
      )}

      <nav
        className={`dock-bar ${themeClass}`}
        style={{ maxWidth: `${settings.maxWidth - 24}px` }}
        aria-label="Application Dock"
      >
        <div className="dock-items">
          {snapshot.apps.length === 0 ? (
            <span className="dock-empty">No open application windows</span>
          ) : (
            snapshot.apps.map((group, idx) => (
              <AppIcon
                key={group.appKey}
                group={group}
                iconSize={settings.iconSize}
                hoverScale={getHoverScale(idx)}
                onHover={setHoveredKey}
                onActivate={activateAppGroup}
                onContextMenu={(g) => openContextMenu(g)}
                onDragStart={(key) => setDragKey(key)}
                onDropOn={(targetKey) => {
                  if (dragKey) {
                    reorderPinned(dragKey, targetKey);
                    setDragKey(null);
                  }
                }}
              />
            ))
          )}
        </div>

        <div className="dock-divider" />

        <button
          type="button"
          className={`dock-item dock-settings-btn ${
            settingsOpen ? "is-active" : ""
          }`}
          style={{
            width: `${settings.iconSize + 4}px`,
            height: `${settings.iconSize + 4}px`,
          }}
          onClick={() => setSettingsOpen(!settingsOpen)}
          title="Dock Settings"
          aria-label="Dock Settings"
        >
          <span className="dock-icon-frame">
            <SlidersHorizontal size={Math.round(settings.iconSize * 0.44)} />
          </span>
        </button>
      </nav>
    </div>
  );
};
