import React, { useState } from "react";
import { AppWindow, Check, FolderMinus, Pencil, Plus, X } from "lucide-react";
import { useI18n } from "../../i18n/useI18n";
import type { AgentSession, AppGroup, DockFolder } from "../../types/dock";

interface DockFolderPopoverProps {
  folder: DockFolder;
  allApps: AppGroup[];
  allFolders: DockFolder[];
  agentSessions: AgentSession[];
  onActivateApp: (group: AppGroup) => void;
  onAddApp: (folderId: string, appKey: string) => void;
  onRemoveApp: (folderId: string, appKey: string) => void;
  onRename: (folderId: string, name: string) => void;
  onDeleteFolder: (folderId: string) => void;
  onClose: () => void;
}

export const DockFolderPopover: React.FC<DockFolderPopoverProps> = ({
  folder,
  allApps,
  allFolders,
  agentSessions,
  onActivateApp,
  onAddApp,
  onRemoveApp,
  onRename,
  onDeleteFolder,
  onClose,
}) => {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [nameDraft, setNameDraft] = useState(folder.name);
  const [pickerOpen, setPickerOpen] = useState(false);

  const memberKeys = new Set(folder.appKeys.map((k) => k.toLowerCase()));
  const members = allApps.filter((a) => memberKeys.has(a.appKey.toLowerCase()));

  const assignedKeys = new Set(
    allFolders.flatMap((f) => f.appKeys.map((k) => k.toLowerCase()))
  );
  const ungroupedApps = allApps.filter(
    (a) => !assignedKeys.has(a.appKey.toLowerCase())
  );

  const commitRename = () => {
    const trimmed = nameDraft.trim();
    if (trimmed && trimmed !== folder.name) {
      onRename(folder.id, trimmed);
    }
    setEditing(false);
  };

  const agentStatusFor = (app: AppGroup): string | null => {
    const titles = app.windows.map((w) => w.title.toLowerCase()).join(" ");
    const hay = `${app.appKey} ${app.appName} ${app.exePath}`.toLowerCase();
    const hit = agentSessions.find((s) => {
      if (s.status === "disconnected") return false;
      const proj = (s.projectName ?? "").toLowerCase();
      const prov = s.provider.toLowerCase();
      return (
        (proj && titles.includes(proj)) ||
        (prov.includes("cursor") && hay.includes("cursor")) ||
        (prov.includes("antigravity") && hay.includes("antigravity")) ||
        (prov.includes("claude") && hay.includes("claude"))
      );
    });
    return hit ? hit.status : null;
  };

  return (
    <div className="dock-folder-popover" role="dialog" aria-label={folder.name}>
      <div className="context-header">
        {editing ? (
          <form
            className="folder-rename-form"
            onSubmit={(e) => {
              e.preventDefault();
              commitRename();
            }}
          >
            <input
              type="text"
              className="settings-input folder-rename-input"
              value={nameDraft}
              maxLength={28}
              autoFocus
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={commitRename}
            />
            <button type="submit" className="settings-icon-btn" title={t("common.save")}>
              <Check size={12} />
            </button>
          </form>
        ) : (
          <div className="folder-title-row">
            <span className="context-title">{folder.name}</span>
            <button
              type="button"
              className="settings-icon-btn"
              onClick={() => {
                setNameDraft(folder.name);
                setEditing(true);
              }}
              title={t("common.rename")}
            >
              <Pencil size={11} />
            </button>
          </div>
        )}

        <div className="settings-header-actions">
          <button
            type="button"
            className="settings-icon-btn"
            onClick={() => setPickerOpen((v) => !v)}
            title={t("folder.addApp")}
          >
            <Plus size={13} />
          </button>
          <button
            type="button"
            className="settings-icon-btn"
            onClick={() => {
              onDeleteFolder(folder.id);
              onClose();
            }}
            title={t("folder.disband")}
          >
            <FolderMinus size={12} />
          </button>
          <button
            type="button"
            className="settings-icon-btn"
            onClick={onClose}
            title={t("common.close")}
          >
            <X size={13} />
          </button>
        </div>
      </div>

      <div className="folder-apps-grid">
        {members.map((app) => {
          const isRunning = app.windows.length > 0;
          const aStatus = agentStatusFor(app);
          return (
            <div key={app.appKey} className="folder-app-cell">
              <button
                type="button"
                className={`folder-app-btn ${app.isActive ? "is-active" : ""}`}
                onClick={() => {
                  onActivateApp(app);
                  onClose();
                }}
                title={app.appName}
              >
                <span className="folder-app-icon-box">
                  {app.iconDataUrl ? (
                    <img
                      src={app.iconDataUrl}
                      alt={app.appName}
                      className="dock-icon-img"
                    />
                  ) : (
                    <AppWindow size={22} className="dock-icon-fallback" />
                  )}
                  {aStatus && (
                    <span
                      className={`dock-agent-dot is-${aStatus}`}
                      aria-hidden="true"
                    />
                  )}
                </span>
                <span className="folder-app-name">{app.appName}</span>
                {isRunning && (
                  <span
                    className={`dock-indicator ${app.isActive ? "active" : "running"}`}
                  />
                )}
              </button>
              <button
                type="button"
                className="folder-app-remove"
                onClick={() => onRemoveApp(folder.id, app.appKey)}
                title={t("folder.removeApp")}
                aria-label={`${app.appName} ${t("folder.removeApp")}`}
              >
                <X size={10} />
              </button>
            </div>
          );
        })}
      </div>

      {pickerOpen && (
        <div className="folder-add-drawer">
          <span className="settings-section-label">{t("folder.addApp")}</span>
          {ungroupedApps.length === 0 ? (
            <span className="dock-empty">{t("folder.empty")}</span>
          ) : (
            <div className="folder-add-chips">
              {ungroupedApps.map((app) => (
                <button
                  key={app.appKey}
                  type="button"
                  className="agent-proj-chip"
                  onClick={() => onAddApp(folder.id, app.appKey)}
                >
                  + {app.appName}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
