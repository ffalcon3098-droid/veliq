import React, { useEffect } from "react";
import { useDockState } from "../../hooks/useDockState";
import { resolveEffectiveSurface } from "../../utils/atelierTheme";
import { DockContextMenu } from "../DockContextMenu/DockContextMenu";
import { DockFolderPopover } from "../DockFolders/DockFolderPopover";
import { DockBarMenu } from "../DockMenu/DockBarMenu";
import { DockSettings } from "../DockSettings/DockSettings";
import { DockWidgetPopover } from "../DockWidgets/DockWidgetPopover";


export const DockPanelHost: React.FC = () => {
  const {
    snapshot,
    settings,
    monitors,
    taskbarState,
    settingsOpen,
    panelState,
    contextApp,
    activeFolder,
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
    activateAppGroup,
    createAppFolder,
    addAppToFolder,
    removeAppFromFolder,
    renameAppFolder,
    deleteAppFolder,
    togglePin,
    launchApp,
    focusWindow,
    closeWindow,
    snapWindow,
    captureWindowPreview,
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
    setSettingsOpen,
    openWindowsStart,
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
    <div
      className={`panel-host-viewport${activePopover === "calendar" ? " is-tray" : ""}${settingsOpen ? " is-studio" : ""}`}
      data-studio-surface={resolveEffectiveSurface(settings.studioSurface)}
    >
      {settingsOpen && (
        <DockSettings
          settings={settings}
          requestedCategory={
            panelState.kind === "settings" ? panelState.popoverId : null
          }
          monitors={monitors}
          taskbarState={taskbarState}
          compositionEnabled={snapshot.compositionEnabled}
          apps={snapshot.apps}
          onTogglePin={togglePin}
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
          folders={settings.appFolders ?? []}
          onFocusWindow={focusWindow}
          onCloseWindow={closeWindow}
          onSnapWindow={snapWindow}
          onCapturePreview={captureWindowPreview}
          onAddToFolder={addAppToFolder}
          onRemoveFromFolder={removeAppFromFolder}
          onCreateFolder={createAppFolder}
          onLaunch={launchApp}
          onTogglePin={togglePin}
          onClose={closePanel}
        />
      )}

      {activeFolder && (
        <DockFolderPopover
          folder={activeFolder}
          allApps={snapshot.apps}
          allFolders={settings.appFolders ?? []}
          agentSessions={agentSnapshot.sessions}
          onActivateApp={activateAppGroup}
          onAddApp={addAppToFolder}
          onRemoveApp={removeAppFromFolder}
          onRename={renameAppFolder}
          onDeleteFolder={deleteAppFolder}
          onClose={closePanel}
        />
      )}

      {panelState.kind === "dock-menu" && (
        <DockBarMenu
          onSettings={() => {
            void setSettingsOpen(true);
          }}
          onEditDock={() => {
            void setSettingsOpen(true, "edit");
          }}
          onTaskbar={() => {
            void openTaskbarSettings();
            void closePanel();
          }}
          onStart={() => {
            void openWindowsStart();
          }}
          onQuit={() => {
            void quit();
          }}
        />
      )}
    </div>
  );
};
