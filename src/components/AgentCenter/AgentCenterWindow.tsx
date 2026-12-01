import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  Bot,
  Check,
  FolderKanban,
  GripHorizontal,
  ListTodo,
  Minimize2,
  Moon,
  PanelLeft,
  PanelRight,
  Pin,
  PinOff,
  Plug,
  RefreshCw,
  Smartphone,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
  X,
  Zap,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import { useDockState } from "../../hooks/useDockState";
import { useI18n } from "../../i18n/useI18n";
import { resolveEffectiveSurface } from "../../utils/atelierTheme";
import { consumeRequestedEdgeTab } from "../../utils/picoStore";
import {
  computeProjectRollupStatus,
  getSpaceSoundsEnabled,
  playSpaceStatusChime,
  setSpaceSoundsEnabled,
} from "../../utils/spaceStatus";
import { PicoPopover } from "../DockWidgets/PicoPopover";
import { NotesBoard } from "../Notes/NotesBoard";
import {
  AgentsLiveTab,
  formatClock,
  formatDurationMinutes,
} from "./AgentsLiveTab";
import { ConnectTab } from "./ConnectTab";
import { FlowsTab } from "./FlowsTab";
import { WorkspaceTab } from "./WorkspaceTab";

type EdgeTab = "agents" | "assist" | "notes" | "workspace" | "flows" | "connect";

export const AgentCenterWindow: React.FC = () => {
  const {
    settings,
    telemetry,
    agentSnapshot,
    hookStatuses,
    companionStatus,
    companionDevices,
    pendingPairs,
    auditLogs,
    macros,
    pairingQr,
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
    snippets,
    pickedColor,
    eyedropperActive,
    mcpConfigJson,
    statusMessage,
    workLayout,
    updateSettings,
    toggleAgentCenter,
    focusAgentWorkspace,
    dismissAgentSession,
    notes,
    addNote,
    updateNote,
    clearDoneNotes,
    toggleNote,
    deleteNote,
    installAgentHook,
    uninstallAgentHook,
    generatePairingQr,
    approvePairRequest,
    rejectPairRequest,
    updateDeviceRole,
    revokeDevice,
    decideApproval,
    runSafeMacro,
    saveMacrosList,
    selectVibePreset,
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
    pickScreenColor,
    dockerAction,
  } = useDockState();

  const [tab, setTab] = useState<EdgeTab>(() => consumeRequestedEdgeTab() ?? "assist");
  const [selectedProjectId, setSelectedProjectId] = useState<string>("all");
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);
  const [ageTick, setAgeTick] = useState(0);
  const [spaceSounds, setSpaceSounds] = useState<boolean>(() => getSpaceSoundsEnabled());
  const prevStatusesRef = useRef<Map<string, string>>(new Map());

  // Subtle background sound alert when an agent transitions to `needs_approval` or `done`
  useEffect(() => {
    const prevMap = prevStatusesRef.current;
    const nextMap = new Map<string, string>();
    let playKind: "waiting" | "done" | null = null;
    for (const s of agentSnapshot.sessions) {
      nextMap.set(s.id, s.status);
      const prev = prevMap.get(s.id);
      if (prev && prev !== s.status) {
        if (s.status === "needs_approval") playKind = "waiting";
        else if (s.status === "done" && playKind !== "waiting") playKind = "done";
      }
    }
    prevStatusesRef.current = nextMap;
    if (playKind && spaceSounds) {
      playSpaceStatusChime(playKind);
    }
  }, [agentSnapshot.sessions, spaceSounds]);

  // Sync tab jumps from Dock Popovers ("Expand to Right Edge")
  useEffect(() => {
    const requested = consumeRequestedEdgeTab();
    if (requested) setTab(requested);

    const onStorage = (ev: StorageEvent) => {
      if (ev.key === "veliq.edge.requestedTab") {
        const next = consumeRequestedEdgeTab();
        if (next) setTab(next);
      }
    };
    window.addEventListener("storage", onStorage);

    let unlisten: (() => void) | null = null;
    if ("__TAURI_INTERNALS__" in window) {
      void listen<string>("dock://edge-tab", (ev) => {
        const payload = ev.payload;
        if (
          payload === "agents" ||
          payload === "assist" ||
          payload === "notes" ||
          payload === "workspace" ||
          payload === "flows" ||
          payload === "connect"
        ) {
          setTab(payload);
        }
      }).then((fn) => {
        unlisten = fn;
      });
    }
    return () => {
      window.removeEventListener("storage", onStorage);
      unlisten?.();
    };
  }, []);

  // Only tick relative timestamps when the live Agents tab is visible and has sessions
  useEffect(() => {
    if (tab !== "agents" || agentSnapshot.sessions.length === 0) return;
    const id = window.setInterval(() => setAgeTick((t) => t + 1), 15_000);
    return () => window.clearInterval(id);
  }, [tab, agentSnapshot.sessions.length]);

  // Only allow Escape to close if NOT manually pinned always-on-top and not consumed by an input/drawer
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !settings.edgePanelPinned) {
        toggleAgentCenter(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleAgentCenter, settings.edgePanelPinned]);

  const { sessions, projects, analytics } = agentSnapshot;

  const activeWorkspacePath = useMemo(() => {
    if (selectedProjectId !== "all") {
      const p = projects.find((x) => x.id === selectedProjectId);
      if (p) return p.workspacePath;
    }
    if (settings.trackedGitRepo.trim()) return settings.trackedGitRepo.trim();
    return projects[0]?.workspacePath ?? "";
  }, [selectedProjectId, projects, settings.trackedGitRepo]);

  const openNotesCount = useMemo(
    () => notes.filter((n) => !n.done).length,
    [notes]
  );

  const copyText = useCallback((txt: string, label: string) => {
    if (txt) {
      navigator.clipboard?.writeText(txt).catch(() => {});
    }
    setCopiedMsg(label);
    window.setTimeout(
      () => setCopiedMsg((curr) => (curr === label ? null : curr)),
      1600
    );
  }, []);

  const handleAssistAddNote = useCallback(
    (text: string) => {
      void addNote(text);
    },
    [addNote]
  );

  const handleAssistAddTask = useCallback(
    (ws: string, title: string) => {
      const targetWs =
        ws ||
        projects.find((p) => p.id === selectedProjectId)?.workspacePath ||
        projects[0]?.workspacePath ||
        "";
      void dockBridge.addAgentTask(targetWs, title);
    },
    [projects, selectedProjectId]
  );

  const handleOpenConnectTab = useCallback(() => setTab("connect"), []);

  const { t } = useI18n(settings.language);
  const studioSurface = resolveEffectiveSurface(settings.studioSurface);

  const handleStartDrag = useCallback((e: React.MouseEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, input, textarea, select, a")) return;
    if ("__TAURI_INTERNALS__" in window) {
      void dockBridge.setAgentCenterDetached(true).catch(() => {});
      void getCurrentWebviewWindow().startDragging().catch(() => {});
    }
  }, []);

  return (
    <div
      className="agent-edge-shell"
      data-studio-surface={studioSurface}
      data-dock-theme={settings.theme}
    >
      <header
        className="agent-edge-header is-draggable"
        onMouseDown={handleStartDrag}
        title="Drag to move anywhere on screen (edges are resizable)"
      >
        <div className="agent-edge-title-col">
          <div className="agent-edge-title">
            <GripHorizontal size={13} className="edge-drag-grip" />
            <Sparkles size={13} className="widget-accent-cyan" />
            <span>veliq. {t("agents.title")}</span>
            {settings.edgePanelPinned && (
              <span className="edge-pinned-badge" title="Always on top until manually minimized">
                TOP
              </span>
            )}
          </div>
        </div>

        <div className="settings-header-actions">
          <button
            type="button"
            className="settings-icon-btn"
            onClick={() =>
              updateSettings({
                ...settings,
                studioSurface:
                  studioSurface === "parchment" ? "nocturne" : "parchment",
              })
            }
            title={
              studioSurface === "parchment"
                ? t("studio.surface.toNocturne")
                : t("studio.surface.toParchment")
            }
          >
            {studioSurface === "parchment" ? <Moon size={13} /> : <Sun size={13} />}
          </button>
          <button
            type="button"
            className="settings-icon-btn"
            onClick={() => {
              void dockBridge.setAgentCenterDetached(false);
              void updateSettings({
                ...settings,
                edgePanelSide:
                  settings.edgePanelSide === "right" ? "left" : "right",
              });
            }}
            title={`Snap to ${settings.edgePanelSide === "right" ? "Left" : "Right"} edge`}
          >
            {settings.edgePanelSide === "right" ? (
              <PanelLeft size={13} />
            ) : (
              <PanelRight size={13} />
            )}
          </button>
          <button
            type="button"
            className={`settings-icon-btn ${
              settings.edgePanelPinned ? "is-active-pin" : ""
            }`}
            onClick={() =>
              updateSettings({
                ...settings,
                edgePanelPinned: !settings.edgePanelPinned,
              })
            }
            title={
              settings.edgePanelPinned
                ? "Always on top: ON (stays over all windows until minimized)"
                : "Always on top: OFF"
            }
          >
            {settings.edgePanelPinned ? <Pin size={13} /> : <PinOff size={13} />}
          </button>
          <button
            type="button"
            className={`settings-icon-btn ${spaceSounds ? "is-active-pin" : ""}`}
            onClick={() => {
              const next = !spaceSounds;
              setSpaceSounds(next);
              setSpaceSoundsEnabled(next);
              if (next) playSpaceStatusChime("done");
            }}
            title={
              spaceSounds
                ? "Agent status sounds: ON (chimes when waiting or done)"
                : "Agent status sounds: OFF"
            }
          >
            {spaceSounds ? <Volume2 size={13} /> : <VolumeX size={13} />}
          </button>
          <button
            type="button"
            className="settings-icon-btn"
            onClick={() => refreshDevTelemetry(activeWorkspacePath || undefined)}
            title="Refresh ports & git status"
          >
            <RefreshCw size={13} />
          </button>
          <button
            type="button"
            className="settings-icon-btn"
            onClick={() => toggleAgentCenter(false)}
            title="Minimize to Dock"
          >
            <Minimize2 size={13} />
          </button>
        </div>
      </header>

      {/* Compact Live Telemetry KPI Bar (shown on Agents/Work tabs, hidden on full-height Chat/Notes for max space) */}
      {(tab === "agents" || tab === "workspace") && (
        <div className="agent-kpi-strip">
          <div className={`agent-kpi-cell ${analytics.workingCount > 0 ? "is-live" : ""}`}>
            <span className="agent-kpi-label">Active</span>
            <strong className="agent-kpi-val">{analytics.workingCount}</strong>
          </div>
          <div
            className={`agent-kpi-cell ${
              analytics.needsApprovalCount > 0 ? "is-alert" : ""
            }`}
          >
            <span className="agent-kpi-label">Approvals</span>
            <strong className="agent-kpi-val">{analytics.needsApprovalCount}</strong>
          </div>
          <div className="agent-kpi-cell">
            <span className="agent-kpi-label">{vibeActive ? "Flow" : "Focus"}</span>
            <strong className="agent-kpi-val">
              {vibeActive
                ? formatClock(vibeSeconds)
                : formatDurationMinutes(analytics.userFocusSecondsToday)}
            </strong>
          </div>
        </div>
      )}

      {(statusMessage || copiedMsg) && (
        <div className="agent-edge-banner">{copiedMsg ?? statusMessage}</div>
      )}

      {tab === "agents" && projects.length > 1 && (
        <div className="agent-project-chips">
          <button
            type="button"
            className={`agent-proj-chip ${
              selectedProjectId === "all" ? "is-selected" : ""
            }`}
            onClick={() => setSelectedProjectId("all")}
          >
            All ({sessions.length})
          </button>
          {projects.map((p) => {
            const rollup = computeProjectRollupStatus(sessions, p.workspacePath);
            return (
              <button
                key={p.id}
                type="button"
                className={`agent-proj-chip ${
                  selectedProjectId === p.id ? "is-selected" : ""
                }`}
                onClick={() => {
                  setSelectedProjectId(p.id);
                  refreshDevTelemetry(p.workspacePath);
                  if (rollup === "done") {
                    void dockBridge.acknowledgeSpaceDone(p.workspacePath).catch(() => {});
                  }
                }}
                title={p.workspacePath}
              >
                {rollup !== "idle" && (
                  <span className={`space-status-dot is-${rollup} is-inline`} aria-hidden="true" />
                )}
                <span>{p.name}</span>
              </button>
            );
          })}
        </div>
      )}

      <nav className="agent-edge-tabs is-six">
        <button
          type="button"
          className={`agent-tab-btn ${tab === "assist" ? "is-active" : ""}`}
          onClick={() => setTab("assist")}
        >
          <Sparkles size={12} />
          <span>Pico AI</span>
        </button>
        <button
          type="button"
          className={`agent-tab-btn ${tab === "notes" ? "is-active" : ""}`}
          onClick={() => setTab("notes")}
        >
          <ListTodo size={12} />
          <span>Notes</span>
          {openNotesCount > 0 && <em className="agent-tab-count">{openNotesCount}</em>}
        </button>
        <button
          type="button"
          className={`agent-tab-btn ${tab === "agents" ? "is-active" : ""}`}
          onClick={() => setTab("agents")}
        >
          <Bot size={12} />
          <span>Agents</span>
          {sessions.length > 0 && <em className="agent-tab-count">{sessions.length}</em>}
        </button>
        <button
          type="button"
          className={`agent-tab-btn ${tab === "workspace" ? "is-active" : ""}`}
          onClick={() => setTab("workspace")}
        >
          <FolderKanban size={12} />
          <span>Work</span>
        </button>
        <button
          type="button"
          className={`agent-tab-btn ${tab === "flows" ? "is-active" : ""}`}
          onClick={() => setTab("flows")}
        >
          <Zap size={12} />
          <span>Flows</span>
        </button>
        <button
          type="button"
          className={`agent-tab-btn ${tab === "connect" ? "is-active" : ""}`}
          onClick={() => setTab("connect")}
        >
          <Plug size={12} />
          <span>Link</span>
          {pendingPairs.length > 0 ? (
            <em className="agent-tab-count is-alert">{pendingPairs.length}</em>
          ) : companionStatus.running ? (
            <span className="agent-tab-dot" aria-hidden="true" />
          ) : null}
        </button>
      </nav>

      <main className={`agent-edge-content ${tab === "assist" || tab === "notes" ? "is-full-pane" : ""}`}>
        {pendingPairs.map((req) => (
          <div key={req.reqId} className="agent-dev-card companion-pair-alert">
            <div className="agent-session-top">
              <span className="agent-provider-name">
                <Smartphone size={13} /> Pair Request: {req.deviceName} ({req.deviceType})
              </span>
            </div>
            <div className="agent-action-btns">
              <button
                type="button"
                className="settings-btn is-selected"
                onClick={() => approvePairRequest(req.reqId, req.requestedRole)}
              >
                <Check size={11} /> Approve ({req.requestedRole})
              </button>
              <button
                type="button"
                className="settings-btn is-danger-subtle"
                onClick={() => rejectPairRequest(req.reqId)}
              >
                <X size={11} /> Reject
              </button>
            </div>
          </div>
        ))}

        {/* Keep PicoPopover mounted once opened so tab switches NEVER lose scroll, draft, or chat state */}
        <div
          style={{
            display: tab === "assist" ? "flex" : "none",
            flexDirection: "column",
            flex: 1,
            minHeight: 0,
          }}
          aria-hidden={tab !== "assist"}
        >
          <PicoPopover
            mode="hub"
            expanded
            notes={notes}
            tasks={agentSnapshot.tasks}
            weather={telemetry.weather}
            weatherCity={settings.weatherCity}
            agentSessions={agentSnapshot.sessions}
            defaultWorkspacePath={activeWorkspacePath}
            onAddNote={handleAssistAddNote}
            onAddTask={handleAssistAddTask}
          />
        </div>

        {tab === "notes" && (
          <NotesBoard
            notes={notes}
            expanded
            layoutId={workLayout.activeId}
            layoutName={workLayout.name}
            noteIds={workLayout.noteIds}
            onAdd={addNote}
            onToggle={toggleNote}
            onUpdate={updateNote}
            onDelete={deleteNote}
            onClearDone={clearDoneNotes}
          />
        )}

        {tab === "agents" && (
          <AgentsLiveTab
            agentSnapshot={agentSnapshot}
            hookStatuses={hookStatuses}
            selectedProjectId={selectedProjectId}
            settings={settings}
            telemetry={telemetry}
            snippets={snippets}
            mcpConfigJson={mcpConfigJson}
            vibeActive={vibeActive}
            vibePaused={vibePaused}
            vibeTotalSeconds={vibeTotalSeconds}
            vibeSeconds={vibeSeconds}
            vibeIntention={vibeIntention}
            ambientPreset={ambientPreset}
            ambientMix={ambientMix}
            ambientVolume={ambientVolume}
            vibeMinimizedCount={vibeMinimizedCount}
            vibeDebrief={vibeDebrief}
            ageTick={ageTick}
            onDecideApproval={decideApproval}
            onFocusWorkspace={focusAgentWorkspace}
            onDismissSession={dismissAgentSession}
            onSelectVibePreset={selectVibePreset}
            onToggleDeepVibe={toggleDeepVibe}
            onPauseResumeVibe={pauseResumeVibe}
            onExtendVibeMinutes={extendVibeMinutes}
            onSetVibeIntention={setVibeIntention}
            onToggleAmbientLayer={toggleAmbientLayer}
            onUpdateAmbient={updateAmbient}
            onRestoreVibeDistractions={restoreVibeDistractions}
            onDismissVibeDebrief={dismissVibeDebrief}
            onTriggerGitCheckpoint={triggerGitCheckpoint}
            onCopyText={copyText}
            onOpenConnectTab={handleOpenConnectTab}
          />
        )}

        {tab === "workspace" && (
          <WorkspaceTab
            notes={notes}
            activeWorkspacePath={activeWorkspacePath}
            telemetry={telemetry}
            settings={settings}
            pickedColor={pickedColor}
            eyedropperActive={eyedropperActive}
            onAddNote={addNote}
            onToggleNote={toggleNote}
            onDeleteNote={deleteNote}
            onKillDevPort={killDevPort}
            onTriggerGitCheckpoint={triggerGitCheckpoint}
            onUpdateSettings={updateSettings}
            onRefreshDevTelemetry={refreshDevTelemetry}
            onPickScreenColor={pickScreenColor}
            onDockerAction={dockerAction}
            onCopyText={copyText}
          />
        )}

        {tab === "flows" && (
          <FlowsTab
            activeWorkspacePath={activeWorkspacePath}
            onCopyText={copyText}
          />
        )}

        {tab === "connect" && (
          <ConnectTab
            hookStatuses={hookStatuses}
            companionStatus={companionStatus}
            companionDevices={companionDevices}
            auditLogs={auditLogs}
            macros={macros}
            pairingQr={pairingQr}
            agentSnapshot={agentSnapshot}
            settings={settings}
            activeWorkspacePath={activeWorkspacePath}
            onInstallHook={installAgentHook}
            onUninstallHook={uninstallAgentHook}
            onUpdateSettings={updateSettings}
            onGeneratePairingQr={generatePairingQr}
            onUpdateDeviceRole={updateDeviceRole}
            onRevokeDevice={revokeDevice}
            onRunSafeMacro={runSafeMacro}
            onSaveMacrosList={saveMacrosList}
            onCopyText={copyText}
          />
        )}
      </main>
    </div>
  );
};
