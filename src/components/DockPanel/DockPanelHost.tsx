import React, { useEffect } from "react";
import { useDockState } from "../../hooks/useDockState";
import { DockContextMenu } from "../DockContextMenu/DockContextMenu";
import { DockSettings } from "../DockSettings/DockSettings";
import { DockWidgetPopover } from "../DockWidgets/DockWidgetPopover";
import { StartMenu } from "../StartMenu/StartMenu";


export const DockPanelHost: React.FC = () => {
  const {
    snapshot,
    settings,
    monitors,
    taskbarState,
    settingsOpen,
    setSettingsOpen,
    startOpen,
    startFocusSearch,
    openWindowsStart,
    contextApp,
    activePopover,
    telemetry,
    notes,
    workLayout,
    snippets,
    pickedColor,
    eyedropperActive,
    agentSnapshot,
    hookStatuses,
    pomodoroSeconds,
    pomodoroRunning,
    vibeActive,
    vibeSeconds,
    ambientPreset,
    ambientVolume,
    closePanel,
    togglePin,
    launchApp,
    focusWindow,
    closeWindow,
    updateSettings,
    addNote,
    updateNote,
    clearDoneNotes,
    toggleNote,
    deleteNote,
    addSnippet,
    deleteSnippet,
    pickScreenColor,
    dockerAction,
    setActivePopover,
    setPomodoroRunning,
    resetPomodoro,
    toggleDeepVibe,
    updateAmbient,
    killDevPort,
    triggerGitCheckpoint,
    refreshDevTelemetry,
    installAgentHook,
    uninstallAgentHook,
    addAgentTask,
    toggleAgentTask,
    deleteAgentTask,
    dismissAgentSession,
    focusAgentWorkspace,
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

      {startOpen && (
        <StartMenu
          apps={snapshot.apps}
          focusSearch={startFocusSearch}
          onLaunch={(exe) => {
            void launchApp(exe);
            void closePanel();
          }}
          onOpenSettings={() => {
            void setSettingsOpen(true);
          }}
          onOpenWindowsStart={() => {
            void openWindowsStart();
          }}
          onClose={closePanel}
        />
      )}

      {activePopover && (
        <DockWidgetPopover
          activePopover={activePopover}
          enabledWidgets={settings.enabledWidgets}
          onSelectPopover={setActivePopover}
          agentSnapshot={agentSnapshot}
          hookStatuses={hookStatuses}
          system={telemetry.system}
          weather={telemetry.weather}
          github={telemetry.github}
          ports={telemetry.ports}
          git={telemetry.git}
          docker={telemetry.docker}
          logs={telemetry.logs}
          snippets={snippets}
          pickedColor={pickedColor}
          eyedropperActive={eyedropperActive}
          weatherCity={settings.weatherCity}
          githubUsername={settings.githubUsername}
          notes={notes}
          layoutId={workLayout.activeId}
          layoutName={workLayout.name}
          layoutNoteIds={workLayout.noteIds}
          pomodoroSeconds={pomodoroSeconds}
          pomodoroRunning={pomodoroRunning}
          vibeActive={vibeActive}
          vibeSeconds={vibeSeconds}
          vibePresetMinutes={settings.vibePresetMinutes}
          ambientPreset={ambientPreset}
          ambientVolume={ambientVolume}
          onToggleDeepVibe={toggleDeepVibe}
          onUpdateAmbient={updateAmbient}
          onKillDevPort={killDevPort}
          onTriggerGitCheckpoint={triggerGitCheckpoint}
          onRefreshDevTelemetry={() => refreshDevTelemetry()}
          onAddSnippet={addSnippet}
          onDeleteSnippet={deleteSnippet}
          onPickScreenColor={pickScreenColor}
          onDockerAction={dockerAction}
          onFocusAgentWorkspace={focusAgentWorkspace}
          onDismissAgentSession={dismissAgentSession}
          onAddAgentTask={addAgentTask}
          onToggleAgentTask={toggleAgentTask}
          onDeleteAgentTask={deleteAgentTask}
          onInstallAgentHook={installAgentHook}
          onUninstallAgentHook={uninstallAgentHook}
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
          onUpdateNote={updateNote}
          onClearDoneNotes={clearDoneNotes}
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
