import React, { useEffect, useMemo } from "react";
import { dockBridge } from "../../bridge/dockBridge";
import { useDockState } from "../../hooks/useDockState";
import { resolveEffectiveSurface } from "../../utils/atelierTheme";
import { DockContextMenu } from "../DockContextMenu/DockContextMenu";
import { DockFolderPopover } from "../DockFolders/DockFolderPopover";
import { DockBarMenu } from "../DockMenu/DockBarMenu";
import { DockWindowPreview } from "../DockPreview/DockWindowPreview";
import { DockSettings } from "../DockSettings/DockSettings";
import { DockWidgetPopover } from "../DockWidgets/DockWidgetPopover";
import { OmniCommandPalette } from "../CommandPalette/OmniCommandPalette";
import { HotkeyCheatSheet } from "../CommandPalette/HotkeyCheatSheet";


export const DockPanelHost: React.FC = () => {
  const {
    snapshot,
    settings,
    monitors,
    taskbarState,
    settingsOpen,
    panelState,
    contextApp,
    previewApp,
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
    vibePaused,
    vibeTotalSeconds,
    vibeSeconds,
    vibeIntention,
    ambientPreset,
    ambientMix,
    ambientVolume,
    vibeMinimizedCount,
    vibeDebrief,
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
    mediaControl,
    toggleDeepVibe,
    pauseResumeVibe,
    extendVibeMinutes,
    setVibeIntention,
    toggleAmbientLayer,
    updateAmbient,
    restoreVibeDistractions,
    dismissVibeDebrief,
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
      if (e.key === "Escape" && !e.defaultPrevented) {
        closePanel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closePanel]);

  const contextLiveMeta = useMemo(() => {
    if (!contextApp) return { port: null as number | null, localUrl: null as string | null, agent: null as (typeof agentSnapshot.sessions)[number] | null };
    const pids = new Set(contextApp.windows.map((w) => w.pid));
    const portEntry = telemetry.ports.ports.find((p) => pids.has(p.pid)) ?? null;
    const hay = `${contextApp.appKey} ${contextApp.appName} ${contextApp.exePath}`.toLowerCase();
    const titleHay = contextApp.windows.map((w) => w.title).join(" ").toLowerCase();
    const agent =
      agentSnapshot.sessions.find((s) => {
        if (s.status === "disconnected") return false;
        const prov = s.provider.toLowerCase();
        const proj = (s.projectName ?? "").toLowerCase();
        if (proj && titleHay.includes(proj)) return true;
        if (prov.includes("cursor") && hay.includes("cursor")) return true;
        if (prov.includes("antigravity") && hay.includes("antigravity")) return true;
        if (prov.includes("codex") && (hay.includes("codex") || hay.includes("chatgpt"))) return true;
        if (prov.includes("claude") && hay.includes("claude")) return true;
        return false;
      }) ?? null;
    return {
      port: portEntry?.port ?? null,
      localUrl: portEntry?.localUrl ?? null,
      agent,
    };
  }, [contextApp, telemetry.ports.ports, agentSnapshot.sessions]);

  return (
    <div
      className={`panel-host-viewport${activePopover === "calendar" ? " is-tray" : ""}${settingsOpen || panelState.kind === "command-palette" || panelState.kind === "cheat-sheet" ? " is-studio" : ""}${previewApp ? " is-preview" : ""}`}
      data-studio-surface={resolveEffectiveSurface(settings.studioSurface)}
      data-dock-theme={settings.theme}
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

      {panelState.kind === "command-palette" && (
        <OmniCommandPalette
          settings={settings}
          onUpdateSettings={(next) => {
            void updateSettings(next);
          }}
          onToggleVibe={() => {
            void toggleDeepVibe();
          }}
          onOpenSettings={(cat) => {
            void setSettingsOpen(true, cat);
          }}
          onOpenCheatSheet={() => {
            void dockBridge.openPanel("cheat-sheet");
          }}
          onClose={closePanel}
        />
      )}

      {panelState.kind === "cheat-sheet" && (
        <HotkeyCheatSheet
          language={settings.language ?? "en"}
          onOpenPalette={() => {
            void dockBridge.openPanel("command-palette");
          }}
          onClose={closePanel}
        />
      )}

      {activePopover && (
        <DockWidgetPopover
          activePopover={activePopover}
          enabledWidgets={settings.enabledWidgets}
          settings={settings}
          apps={snapshot.apps}
          onUpdateSettings={updateSettings}
          onSelectPopover={setActivePopover}
          agentSnapshot={agentSnapshot}
          hookStatuses={hookStatuses}
          system={telemetry.system}
          media={
            telemetry.media ?? {
              active: false,
              title: "",
              artist: "",
              playing: false,
            }
          }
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
          vibePaused={vibePaused}
          vibeTotalSeconds={vibeTotalSeconds}
          vibeSeconds={vibeSeconds}
          vibeIntention={vibeIntention}
          vibePresetMinutes={settings.vibePresetMinutes}
          ambientPreset={ambientPreset}
          ambientMix={ambientMix}
          ambientVolume={ambientVolume}
          vibeMinimizedCount={vibeMinimizedCount}
          vibeDebrief={vibeDebrief}
          onToggleDeepVibe={toggleDeepVibe}
          onPauseResumeVibe={pauseResumeVibe}
          onExtendVibeMinutes={extendVibeMinutes}
          onSetVibeIntention={setVibeIntention}
          onToggleAmbientLayer={toggleAmbientLayer}
          onUpdateAmbient={updateAmbient}
          onRestoreVibeDistractions={restoreVibeDistractions}
          onDismissVibeDebrief={dismissVibeDebrief}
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
          onMediaAction={mediaControl}
          onClose={closePanel}
        />
      )}

      {contextApp && (
        <DockContextMenu
          group={contextApp}
          folders={settings.appFolders ?? []}
          livePort={contextLiveMeta.port}
          livePortUrl={contextLiveMeta.localUrl}
          liveAgent={contextLiveMeta.agent}
          onOpenPortUrl={(url) => {
            window.open(url, "_blank", "noopener");
          }}
          onFocusAgentWorkspace={focusAgentWorkspace}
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

      {previewApp && previewApp.windows.length > 0 && (
        <DockWindowPreview
          group={previewApp}
          onCapturePreview={captureWindowPreview}
          onFocusWindow={focusWindow}
          onCloseWindow={closeWindow}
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
          onCommandPalette={() => {
            void dockBridge.openPanel("command-palette");
          }}
          onCheatSheet={() => {
            void dockBridge.openPanel("cheat-sheet");
          }}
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
          onTaskManager={() => {
            void dockBridge.openTaskManager();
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
