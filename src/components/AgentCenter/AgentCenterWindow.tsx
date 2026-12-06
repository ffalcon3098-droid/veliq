import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  Bot,
  GripHorizontal,
  ListTodo,
  PanelLeft,
  PanelRight,
  Pin,
  PinOff,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import { useDockState } from "../../hooks/useDockState";
import { consumeRequestedEdgeTab } from "../../utils/picoStore";
import {
  computeProjectRollupStatus,
  getSpaceSoundsEnabled,
  playSpaceStatusChime,
  setSpaceSoundsEnabled,
} from "../../utils/spaceStatus";
import { PicoPopover } from "../DockWidgets/PicoPopover";
import { NotesBoard } from "../Notes/NotesBoard";
import { AgentsLiveTab } from "./AgentsLiveTab";
import "./agent-center-quarz.css";

type EdgeTab = "assist" | "agents" | "notes";

function normalizeEdgeTab(raw: string | null | undefined): {
  tab: EdgeTab;
  openHooks?: boolean;
} | null {
  if (!raw) return null;
  if (raw === "assist" || raw === "agents" || raw === "notes") {
    return { tab: raw };
  }
  if (raw === "connect") {
    return { tab: "agents", openHooks: true };
  }
  if (raw === "workspace" || raw === "flows") {
    return { tab: "assist" };
  }
  return null;
}

export const AgentCenterWindow: React.FC = () => {
  const {
    settings,
    telemetry,
    agentSnapshot,
    hookStatuses,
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
    decideApproval,
    selectVibePreset,
    toggleDeepVibe,
    pauseResumeVibe,
    extendVibeMinutes,
    setVibeIntention,
    toggleAmbientLayer,
    updateAmbient,
    restoreVibeDistractions,
    dismissVibeDebrief,
    triggerGitCheckpoint,
  } = useDockState("agent-center");

  const initialRequested = normalizeEdgeTab(consumeRequestedEdgeTab());
  const [tab, setTab] = useState<EdgeTab>(initialRequested?.tab ?? "assist");
  const [hooksDrawerOpen, setHooksDrawerOpen] = useState<boolean>(
    Boolean(initialRequested?.openHooks)
  );
  const [selectedProjectId, setSelectedProjectId] = useState<string>("all");
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);
  const [ageTick, setAgeTick] = useState(0);
  const [spaceSounds, setSpaceSounds] = useState<boolean>(() =>
    getSpaceSoundsEnabled()
  );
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

  // Sync tab jumps from Dock / Top Bar
  useEffect(() => {
    const requested = normalizeEdgeTab(consumeRequestedEdgeTab());
    if (requested) {
      setTab(requested.tab);
      if (requested.openHooks) setHooksDrawerOpen(true);
    }

    const onStorage = (ev: StorageEvent) => {
      if (ev.key === "veliq.edge.requestedTab") {
        const next = normalizeEdgeTab(consumeRequestedEdgeTab());
        if (next) {
          setTab(next.tab);
          if (next.openHooks) setHooksDrawerOpen(true);
        }
      }
    };
    window.addEventListener("storage", onStorage);

    let unlisten: (() => void) | null = null;
    if ("__TAURI_INTERNALS__" in window) {
      void listen<string>("dock://edge-tab", (ev) => {
        const next = normalizeEdgeTab(ev.payload);
        if (next) {
          setTab(next.tab);
          if (next.openHooks) setHooksDrawerOpen(true);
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

  // Tick relative timestamps when Agents tab is visible and has sessions
  useEffect(() => {
    if (tab !== "agents" || agentSnapshot.sessions.length === 0) return;
    const id = window.setInterval(() => setAgeTick((t) => t + 1), 15_000);
    return () => window.clearInterval(id);
  }, [tab, agentSnapshot.sessions.length]);

  // Escape closes unless pinned always-on-top or consumed by a child drawer/input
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
    return projects[0]?.workspacePath ?? settings.trackedGitRepo ?? "";
  }, [projects, selectedProjectId, settings.trackedGitRepo]);

  const copyText = useCallback((txt: string, label: string) => {
    if (txt) {
      navigator.clipboard?.writeText(txt).catch(() => {});
    }
    setCopiedMsg(label);
    window.setTimeout(() => setCopiedMsg(null), 1800);
  }, []);

  const openNotesCount = useMemo(
    () => notes.filter((n) => !n.done).length,
    [notes]
  );

  const handleAssistAddNote = useCallback(
    (txt: string) => {
      void addNote(txt, "", "note");
    },
    [addNote]
  );

  const handleAssistAddTask = useCallback(
    (wsPath: string, title: string) => {
      void addNote(title, wsPath, "todo");
    },
    [addNote]
  );

  const handleStartFocus = useCallback(
    (taskTitle: string) => {
      setVibeIntention(taskTitle);
      if (!vibeActive) {
        toggleDeepVibe(settings.vibePresetMinutes || 25);
      }
      copyText("", `Focus started: ${taskTitle.slice(0, 36)}`);
    },
    [copyText, setVibeIntention, settings.vibePresetMinutes, toggleDeepVibe, vibeActive]
  );

  const handleStartDrag = useCallback((e: React.MouseEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, input, select, textarea, a")) return;
    if ("__TAURI_INTERNALS__" in window) {
      void dockBridge.setAgentCenterDetached(true).catch(() => {});
      void getCurrentWebviewWindow().startDragging().catch(() => {});
    }
  }, []);

  const pendingApprovalCount =
    (agentSnapshot.pendingApprovals?.length ?? 0) || analytics.needsApprovalCount;

  return (
    <div
      className="agent-edge-shell is-quarz"
      data-studio-surface="nocturne"
      data-dock-theme={settings.theme}
    >
      {/* Minimal 38px Quarz Header */}
      <header
        className="q-ac-header"
        onMouseDown={handleStartDrag}
        title="Drag to move window"
      >
        <div className="q-ac-brand">
          <GripHorizontal size={13} className="q-ac-grip" />
          <span className="q-ac-wordmark">veliq</span>
          <span className="q-ac-sep" aria-hidden="true">·</span>
          <span className="q-ac-edition">Quarz</span>
        </div>

        <div className="q-ac-win-actions">
          <button
            type="button"
            className={`q-ac-icon-btn ${spaceSounds ? "is-on" : ""}`}
            onClick={() => {
              const next = !spaceSounds;
              setSpaceSounds(next);
              setSpaceSoundsEnabled(next);
              if (next) playSpaceStatusChime("done");
            }}
            title={spaceSounds ? "Status chime: ON" : "Status chime: OFF"}
          >
            {spaceSounds ? <Volume2 size={13} /> : <VolumeX size={13} />}
          </button>
          <button
            type="button"
            className={`q-ac-icon-btn ${settings.edgePanelPinned ? "is-on" : ""}`}
            onClick={() =>
              updateSettings({
                ...settings,
                edgePanelPinned: !settings.edgePanelPinned,
              })
            }
            title={
              settings.edgePanelPinned
                ? "Always on top: ON"
                : "Always on top: OFF"
            }
          >
            {settings.edgePanelPinned ? <Pin size={13} /> : <PinOff size={13} />}
          </button>
          <button
            type="button"
            className="q-ac-icon-btn"
            onClick={() => {
              void dockBridge.setAgentCenterDetached(false);
              void updateSettings({
                ...settings,
                edgePanelSide:
                  settings.edgePanelSide === "right" ? "left" : "right",
              });
            }}
            title={`Snap to ${
              settings.edgePanelSide === "right" ? "Left" : "Right"
            } edge`}
          >
            {settings.edgePanelSide === "right" ? (
              <PanelLeft size={13} />
            ) : (
              <PanelRight size={13} />
            )}
          </button>
          <button
            type="button"
            className="q-ac-icon-btn"
            onClick={() => toggleAgentCenter(false)}
            title="Close (Esc)"
          >
            <X size={13} />
          </button>
        </div>
      </header>

      {/* Clean 3-Tab Segmented Navigation — ZERO Clipping, ZERO Clutter */}
      <nav className="q-ac-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "assist"}
          className={`q-ac-tab ${tab === "assist" ? "is-active" : ""}`}
          onClick={() => setTab("assist")}
        >
          <Sparkles size={12} />
          <span>Pico AI</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={tab === "agents"}
          className={`q-ac-tab ${tab === "agents" ? "is-active" : ""}`}
          onClick={() => setTab("agents")}
        >
          <Bot size={12} />
          <span>Agents</span>
          {pendingApprovalCount > 0 ? (
            <em className="q-ac-badge is-amber">{pendingApprovalCount}</em>
          ) : sessions.length > 0 ? (
            <em className="q-ac-badge">{sessions.length}</em>
          ) : null}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={tab === "notes"}
          className={`q-ac-tab ${tab === "notes" ? "is-active" : ""}`}
          onClick={() => setTab("notes")}
        >
          <ListTodo size={12} />
          <span>Notes</span>
          {openNotesCount > 0 && <em className="q-ac-badge">{openNotesCount}</em>}
        </button>
      </nav>

      {(statusMessage || copiedMsg) && (
        <div className="q-ac-toast">{copiedMsg ?? statusMessage}</div>
      )}

      {tab === "agents" && projects.length > 1 && (
        <div className="q-ac-project-strip">
          <button
            type="button"
            className={`q-ac-proj-pill ${
              selectedProjectId === "all" ? "is-active" : ""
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
                className={`q-ac-proj-pill ${
                  selectedProjectId === p.id ? "is-active" : ""
                }`}
                onClick={() => {
                  setSelectedProjectId(p.id);
                  if (rollup === "done") {
                    void dockBridge
                      .acknowledgeSpaceDone(p.workspacePath)
                      .catch(() => {});
                  }
                }}
                title={p.workspacePath}
              >
                {rollup !== "idle" && (
                  <span
                    className={`q-status-dot is-${rollup}`}
                    aria-hidden="true"
                  />
                )}
                <span>{p.name}</span>
              </button>
            );
          })}
        </div>
      )}

      <main
        className={`q-ac-main ${
          tab === "assist" || tab === "notes" ? "is-full-pane" : ""
        }`}
      >
        {/* Keep PicoPopover mounted so tab switches never lose scroll, draft, or active stream */}
        <div
          className="q-ac-pico-host"
          style={{ display: tab === "assist" ? "flex" : "none" }}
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
            onStartFocus={handleStartFocus}
          />
        </div>

        {tab === "agents" && (
          <AgentsLiveTab
            agentSnapshot={agentSnapshot}
            hookStatuses={hookStatuses}
            selectedProjectId={selectedProjectId}
            settings={settings}
            telemetry={telemetry}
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
            hooksOpen={hooksDrawerOpen}
            onToggleHooksOpen={() => setHooksDrawerOpen((v) => !v)}
            onInstallHook={installAgentHook}
            onUninstallHook={uninstallAgentHook}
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
          />
        )}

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
            onStartFocus={handleStartFocus}
          />
        )}
      </main>
    </div>
  );
};
