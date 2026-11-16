import React, { useEffect } from "react";
import { useDockState } from "../../hooks/useDockState";
import { DockContextMenu } from "../DockContextMenu/DockContextMenu";
import { DockSettings } from "../DockSettings/DockSettings";
import { DockWidgetPopover } from "../DockWidgets/DockWidgetPopover";

export const DockPanelHost: React.FC = () => {
  const {
    snapshot,
    settings,
    monitors,
    taskbarState,
    settingsOpen,
    contextApp,
    activePopover,
    telemetry,
    notes,
    pomodoroSeconds,
    pomodoroRunning,
    closePanel,
    togglePin,
    launchApp,
    focusWindow,
    closeWindow,
    updateSettings,
    addNote,
    toggleNote,
    deleteNote,
    setPomodoroRunning,
    resetPomodoro,
    refreshIntegrations,
    setGitHubToken,
    openTaskbarSettings,
    refresh,
    quit,
  } = useDockState();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closePanel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closePanel]);

  return (
    <div className="panel-host-viewport">
      {settingsOpen && (
        <DockSettings
          settings={settings}
          monitors={monitors}
          taskbarState={taskbarState}
          compositionEnabled={snapshot.compositionEnabled}
          onUpdate={updateSettings}
          onOpenTaskbarSettings={openTaskbarSettings}
          onRefresh={refresh}
          onClose={closePanel}
          onQuit={quit}
        />
      )}

      {activePopover && (
        <DockWidgetPopover
          activePopover={activePopover}
          system={telemetry.system}
          weather={telemetry.weather}
          github={telemetry.github}
          weatherCity={settings.weatherCity}
          githubUsername={settings.githubUsername}
          notes={notes}
          pomodoroSeconds={pomodoroSeconds}
          pomodoroRunning={pomodoroRunning}
          onUpdateCity={async (city) => {
            await updateSettings({ ...settings, weatherCity: city });
            await refreshIntegrations();
          }}
          onUpdateGitHubUser={async (username) => {
            await updateSettings({ ...settings, githubUsername: username });
            await refreshIntegrations();
          }}
          onSaveGitHubToken={setGitHubToken}
          onRefreshIntegrations={refreshIntegrations}
          onAddNote={addNote}
          onToggleNote={toggleNote}
          onDeleteNote={deleteNote}
          onTogglePomodoro={() => setPomodoroRunning(!pomodoroRunning)}
          onResetPomodoro={resetPomodoro}
          onClose={closePanel}
        />
      )}

      {contextApp && (
        <DockContextMenu
          group={contextApp}
          onFocusWindow={focusWindow}
          onCloseWindow={closeWindow}
          onLaunch={launchApp}
          onTogglePin={togglePin}
          onClose={closePanel}
        />
      )}
    </div>
  );
};
