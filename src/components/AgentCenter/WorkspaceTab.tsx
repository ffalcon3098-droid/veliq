import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Container,
  Copy,
  ExternalLink,
  FileWarning,
  FolderPlus,
  GitBranch,
  Layers,
  Pipette,
  Play,
  Plus,
  Radio,
  Save,
  Square,
  Trash2,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import type {
  DockSettings,
  PickedColor,
  QuickNote,
  SpaceLiveMeta,
  WidgetTelemetrySnapshot,
  WorkLayoutFile,
} from "../../types/dock";

interface WorkspaceTabProps {
  notes: QuickNote[];
  activeWorkspacePath: string;
  telemetry: WidgetTelemetrySnapshot;
  settings: DockSettings;
  pickedColor: PickedColor | null;
  eyedropperActive: boolean;
  onAddNote: (text: string, body?: string, kind?: "todo" | "note") => void;
  onToggleNote: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onKillDevPort: (pid: number) => void;
  onTriggerGitCheckpoint: (workspacePath: string, mode: "stash" | "commit") => void;
  onUpdateSettings: (next: DockSettings) => void;
  onRefreshDevTelemetry: (workspacePath?: string) => void;
  onPickScreenColor: () => void;
  onDockerAction: (containerId: string, action: "start" | "stop" | "restart") => void;
  onCopyText: (txt: string, label: string) => void;
}

export const WorkspaceTab: React.FC<WorkspaceTabProps> = React.memo(({
  notes,
  activeWorkspacePath,
  telemetry,
  settings,
  pickedColor,
  eyedropperActive,
  onAddNote,
  onToggleNote,
  onDeleteNote,
  onKillDevPort,
  onTriggerGitCheckpoint,
  onUpdateSettings,
  onRefreshDevTelemetry,
  onPickScreenColor,
  onDockerAction,
  onCopyText,
}) => {
  const [taskTitle, setTaskTitle] = useState("");
  const [gitRepoDraft, setGitRepoDraft] = useState(settings.trackedGitRepo);
  const [showMoreDev, setShowMoreDev] = useState(false);
  const [layoutFile, setLayoutFile] = useState<WorkLayoutFile | null>(null);
  const [spacesMeta, setSpacesMeta] = useState<SpaceLiveMeta[]>([]);
  const [spaceBusyId, setSpaceBusyId] = useState<string | null>(null);

  const loadSpaces = useCallback(async () => {
    try {
      const [lf, meta] = await Promise.all([
        dockBridge.listWorkLayouts().catch(() => null),
        dockBridge.getSpacesMeta().catch(() => [] as SpaceLiveMeta[]),
      ]);
      if (lf) setLayoutFile(lf);
      setSpacesMeta(meta);
    } catch {
      // ignore outside Tauri
    }
  }, []);

  useEffect(() => {
    void loadSpaces();
  }, [loadSpaces]);

  const metaById = useMemo(() => {
    const m = new Map<string, SpaceLiveMeta>();
    for (const item of spacesMeta) m.set(item.layoutId, item);
    return m;
  }, [spacesMeta]);

  const userSpaces = useMemo(
    () => (layoutFile?.layouts ?? []).filter((l) => l.id !== "resume"),
    [layoutFile]
  );

  const handleQuickNewProjectSpace = async () => {
    setSpaceBusyId("__new__");
    try {
      const picked = await dockBridge.pickLayoutPaths("folder");
      const folder = picked[0];
      if (!folder) return;
      await dockBridge.createProjectSpace(folder, undefined, "terminal");
      await loadSpaces();
    } catch {
      // ignore cancel
    } finally {
      setSpaceBusyId(null);
    }
  };

  const handleSwitchSpace = async (id: string) => {
    setSpaceBusyId(id);
    try {
      await dockBridge.applyWorkLayout(id);
      await loadSpaces();
    } catch {
      // ignore
    } finally {
      setSpaceBusyId(null);
    }
  };

  useEffect(() => {
    setGitRepoDraft(settings.trackedGitRepo);
  }, [settings.trackedGitRepo]);

  const todoNotes = useMemo(
    () => notes.filter((n) => (n.kind ?? "todo") !== "note"),
    [notes]
  );

  return (
    <div className="agent-edge-section">
      {/* Project Spaces Switcher (Omarchy Spaces Roll-up + Micro-Badges) */}
      <div className="agent-dev-card">
        <div className="agent-session-top">
          <span className="agent-provider-name">
            <Layers size={13} className="widget-accent-cyan" /> Project Spaces (
            {userSpaces.length})
          </span>
          <button
            type="button"
            className="settings-btn"
            disabled={spaceBusyId !== null}
            onClick={() => void handleQuickNewProjectSpace()}
            title="Create folder-bound Project Space"
          >
            <FolderPlus size={11} />
            <span>{spaceBusyId === "__new__" ? "..." : "+ Space"}</span>
          </button>
        </div>

        {userSpaces.length === 0 ? (
          <span className="settings-hint">No spaces yet. Click + Space to bind a repo folder.</span>
        ) : (
          <div className="space-switcher-list">
            {userSpaces.map((sp) => {
              const meta = metaById.get(sp.id);
              const isActive = layoutFile?.activeId === sp.id;
              const rollup = meta?.rollupStatus ?? "idle";
              return (
                <div
                  key={sp.id}
                  className={`space-switcher-row ${isActive ? "is-active" : ""}`}
                >
                  <div className="space-switcher-info">
                    <div className="space-switcher-title">
                      {rollup !== "idle" ? (
                        <span className={`space-status-dot is-${rollup} is-inline`} />
                      ) : (
                        <span
                          className="space-color-dot"
                          style={{ background: sp.color || "#38bdf8" }}
                        />
                      )}
                      <strong>{sp.name}</strong>
                      {isActive && <span className="space-active-pill">Active</span>}
                      {sp.autoResumeAgent && (
                        <span className="space-resume-pill">{sp.autoResumeAgent}</span>
                      )}
                    </div>
                    <div className="space-micro-strip">
                      <span>{sp.windows.length}w</span>
                      {meta?.gitBranch && (
                        <span className="space-micro-git">
                          {meta.gitBranch}
                          {meta.gitDirty > 0 ? ` +${meta.gitDirty}` : ""}
                        </span>
                      )}
                      {meta && meta.ports.length > 0 && (
                        <span className="space-micro-port">:{meta.ports[0]}</span>
                      )}
                      {meta && meta.agentCount > 0 && (
                        <span className="space-micro-agent">{meta.agentCount} agent</span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="settings-btn"
                    disabled={spaceBusyId !== null}
                    onClick={() => void handleSwitchSpace(sp.id)}
                    title={`Switch to ${sp.name}`}
                  >
                    <Play size={10} />
                    <span>{spaceBusyId === sp.id ? "..." : isActive ? "Focus" : "Switch"}</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="agent-dev-card">
        <div className="agent-session-top">
          <span className="agent-provider-name">Vibe Checklist</span>
          <span className="agent-confidence-tag">
            {todoNotes.filter((n) => !n.done).length} open
          </span>
        </div>
        <form
          className="notes-input-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (!taskTitle.trim()) return;
            onAddNote(taskTitle.trim(), activeWorkspacePath || "", "todo");
            setTaskTitle("");
          }}
        >
          <input
            type="text"
            className="notes-input"
            value={taskTitle}
            onChange={(e) => setTaskTitle(e.target.value)}
            placeholder={
              activeWorkspacePath
                ? `Task for ${activeWorkspacePath.split(/[\\/]/).pop() ?? "repo"}...`
                : "Next thing to ship..."
            }
          />
          <button type="submit" className="notes-add-btn" title="Add task">
            <Plus size={14} />
          </button>
        </form>
        <div className="notes-list">
          {todoNotes.length === 0 ? (
            <span className="notes-empty">No open tasks.</span>
          ) : (
            todoNotes.map((n) => (
              <div key={n.id} className={`note-row ${n.done ? "is-done" : ""}`}>
                <button
                  type="button"
                  className="note-check-btn"
                  onClick={() => onToggleNote(n.id)}
                >
                  {n.done && <Check size={11} />}
                </button>
                <span className="note-text">{n.text}</span>
                <button
                  type="button"
                  className="note-del-btn"
                  onClick={() => onDeleteNote(n.id)}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="agent-dev-card">
        <div className="agent-session-top">
          <span className="agent-provider-name">
            <Radio size={13} className="widget-accent-cyan" /> Dev Servers (
            {telemetry.ports.ports.length})
          </span>
          {telemetry.ports.lanIp && (
            <span className="agent-confidence-tag">LAN {telemetry.ports.lanIp}</span>
          )}
        </div>
        {telemetry.ports.ports.length === 0 ? (
          <span className="settings-hint">No local dev servers running.</span>
        ) : (
          <div className="agent-ports-list">
            {telemetry.ports.ports.map((p) => (
              <div key={`${p.port}-${p.pid}`} className="agent-port-row">
                <div className="agent-port-info">
                  <span className="port-live-dot" aria-hidden="true" />
                  <span className="port-badge">:{p.port}</span>
                  <span className="port-proc-name">{p.processName}</span>
                </div>
                <div className="agent-action-btns">
                  <button
                    type="button"
                    className="settings-btn"
                    onClick={() => window.open(p.localUrl, "_blank")}
                    title={`Open ${p.localUrl}`}
                  >
                    <ExternalLink size={11} />
                    <span>Open</span>
                  </button>
                  <button
                    type="button"
                    className="settings-icon-btn"
                    onClick={() =>
                      onCopyText(
                        p.lanUrl ?? p.localUrl,
                        `Copied ${p.lanUrl ?? p.localUrl}`
                      )
                    }
                    title={`Copy ${p.lanUrl ?? p.localUrl}`}
                  >
                    <Copy size={11} />
                  </button>
                  {p.killable && (
                    <button
                      type="button"
                      className="settings-btn is-danger-subtle"
                      onClick={() => onKillDevPort(p.pid)}
                      title={`Stop ${p.processName}`}
                    >
                      <Square size={10} />
                      <span>Stop</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="agent-dev-card">
        <div className="agent-session-top">
          <span className="agent-provider-name">
            <GitBranch size={13} className="widget-accent-green" /> Git Checkpoint
          </span>
          {telemetry.git?.isGitRepo && (
            <span className="agent-confidence-tag">
              {telemetry.git.branch} · {telemetry.git.dirtyCount} changed
            </span>
          )}
        </div>
        {telemetry.git?.isGitRepo ? (
          <div className="agent-action-btns">
            <button
              type="button"
              className="settings-btn"
              onClick={() =>
                onTriggerGitCheckpoint(telemetry.git!.workspacePath, "stash")
              }
            >
              <Save size={11} /> Stash WIP
            </button>
            <button
              type="button"
              className="settings-btn"
              onClick={() =>
                onTriggerGitCheckpoint(telemetry.git!.workspacePath, "commit")
              }
            >
              <GitBranch size={11} /> Save WIP Commit
            </button>
          </div>
        ) : (
          <div className="agent-git-path-row">
            <input
              type="text"
              className="settings-input"
              placeholder="C:\path\to\project"
              value={gitRepoDraft}
              onChange={(e) => setGitRepoDraft(e.target.value)}
              onBlur={() => {
                if (gitRepoDraft !== settings.trackedGitRepo) {
                  onUpdateSettings({ ...settings, trackedGitRepo: gitRepoDraft });
                }
              }}
            />
            <button
              type="button"
              className="settings-btn"
              onClick={() => {
                if (gitRepoDraft !== settings.trackedGitRepo) {
                  onUpdateSettings({ ...settings, trackedGitRepo: gitRepoDraft });
                }
                onRefreshDevTelemetry(gitRepoDraft);
              }}
            >
              Scan
            </button>
          </div>
        )}
      </div>

      <button
        type="button"
        className="vibe-disclosure-btn"
        onClick={() => setShowMoreDev((v) => !v)}
      >
        <span>More Tools (Docker, Logs, Color Picker)</span>
        <span>{showMoreDev ? "Hide" : "Show"}</span>
      </button>

      {showMoreDev && (
        <>
          <div className="agent-dev-card">
            <div className="agent-session-top">
              <span className="agent-provider-name">
                <Container size={13} className="widget-accent-cyan" /> Docker (
                {telemetry.docker.runningCount}/{telemetry.docker.totalCount})
              </span>
              <button
                type="button"
                className="settings-btn"
                disabled={eyedropperActive}
                onClick={onPickScreenColor}
              >
                <Pipette size={11} />{" "}
                {eyedropperActive
                  ? "Pick..."
                  : pickedColor
                  ? pickedColor.hex
                  : "Eyedropper"}
              </button>
            </div>
            {telemetry.docker.available && telemetry.docker.containers.length > 0 ? (
              <div className="agent-ports-list">
                {telemetry.docker.containers.slice(0, 5).map((c) => (
                  <div key={c.id} className="agent-port-row">
                    <div className="agent-port-info">
                      <strong>{c.name}</strong>
                      <span className="settings-hint">{c.state}</span>
                    </div>
                    <button
                      type="button"
                      className={`settings-btn ${c.running ? "is-danger-subtle" : ""}`}
                      onClick={() =>
                        onDockerAction(c.id, c.running ? "stop" : "start")
                      }
                    >
                      {c.running ? "Stop" : "Start"}
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <span className="settings-hint">No Docker containers detected.</span>
            )}
          </div>

          <div className="agent-dev-card">
            <div className="agent-session-top">
              <span className="agent-provider-name">
                <FileWarning size={13} className="widget-accent-amber" /> Logs (ERR{" "}
                {telemetry.logs.errorCount})
              </span>
              <button
                type="button"
                className="settings-btn"
                onClick={() =>
                  onCopyText(
                    telemetry.logs.lines.slice(-16).join("\n"),
                    "Copied recent log tail"
                  )
                }
              >
                <Copy size={11} /> Copy
              </button>
            </div>
            <pre className="log-tail-pre">
              {telemetry.logs.exists && telemetry.logs.lines.length > 0
                ? telemetry.logs.lines.slice(-6).join("\n")
                : "Waiting for log entries..."}
            </pre>
          </div>

          <div className="agent-dev-card">
            <label className="settings-toggle">
              <span>Auto-minimize chat apps on Focus</span>
              <input
                type="checkbox"
                checked={settings.vibeMinimizeDistractions}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    vibeMinimizeDistractions: e.target.checked,
                  })
                }
              />
            </label>
          </div>
        </>
      )}
    </div>
  );
});
