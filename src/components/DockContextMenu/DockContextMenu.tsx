import React, { useEffect, useState } from "react";
import {
  Bot,
  ExternalLink,
  FolderMinus,
  FolderPlus,
  Globe,
  Maximize2,
  PanelLeft,
  PanelRight,
  Pin,
  PinOff,
  X,
  XCircle,
} from "lucide-react";
import type { AgentSession, AppGroup, DockFolder } from "../../types/dock";
import { useI18n } from "../../i18n/useI18n";

interface DockContextMenuProps {
  group: AppGroup;
  folders?: DockFolder[];
  livePort?: number | null;
  livePortUrl?: string | null;
  liveAgent?: AgentSession | null;
  onOpenPortUrl?: (url: string) => void;
  onFocusAgentWorkspace?: (workspacePath: string | null | undefined, provider: string) => void;
  onFocusWindow: (hwnd: number) => void;
  onCloseWindow: (hwnd: number) => void;
  onSnapWindow?: (hwnd: number, side: "left" | "right" | "maximize") => void;
  onCapturePreview?: (hwnd: number) => Promise<string | null>;
  onAddToFolder?: (folderId: string, appKey: string) => void;
  onRemoveFromFolder?: (folderId: string, appKey: string) => void;
  onCreateFolder?: (name: string, appKeys: string[]) => void;
  onLaunch: (exePath: string) => void;
  onTogglePin: (group: AppGroup) => void;
  onClose: () => void;
}

export const DockContextMenu: React.FC<DockContextMenuProps> = ({
  group,
  folders = [],
  livePort = null,
  livePortUrl = null,
  liveAgent = null,
  onOpenPortUrl,
  onFocusAgentWorkspace,
  onFocusWindow,
  onCloseWindow,
  onSnapWindow,
  onCapturePreview,
  onAddToFolder,
  onRemoveFromFolder,
  onCreateFolder,
  onLaunch,
  onTogglePin,
  onClose,
}) => {
  const { t } = useI18n();
  const primaryWin = group.windows.find((w) => w.isActive) ?? group.windows[0] ?? null;
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const currentFolder = folders.find((f) =>
    f.appKeys.some((k) => k.toLowerCase() === group.appKey.toLowerCase())
  );

  useEffect(() => {
    if (!primaryWin || !onCapturePreview) {
      setPreviewUrl(null);
      return;
    }
    let alive = true;
    onCapturePreview(primaryWin.hwnd)
      .then((url) => {
        if (alive) setPreviewUrl(url);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [primaryWin?.hwnd, onCapturePreview]);

  return (
    <div className="dock-context-menu" role="menu" aria-label={group.appName}>
      <div className="context-header">
        <span className="context-title">{group.appName}</span>
        <button
          type="button"
          className="settings-icon-btn"
          onClick={onClose}
          title={t("common.close")}
        >
          <X size={13} />
        </button>
      </div>

      {(livePort || liveAgent) && (
        <div className="context-dev-bar">
          {livePort && livePortUrl && onOpenPortUrl && (
            <button
              type="button"
              className="context-dev-chip"
              onClick={() => {
                onOpenPortUrl(livePortUrl);
                onClose();
              }}
            >
              <Globe size={12} />
              <span>Open :{livePort}</span>
            </button>
          )}
          {liveAgent && onFocusAgentWorkspace && (
            <button
              type="button"
              className="context-dev-chip is-agent"
              onClick={() => {
                onFocusAgentWorkspace(liveAgent.workspacePath, liveAgent.provider);
                onClose();
              }}
            >
              <Bot size={12} />
              <span>
                {liveAgent.provider} · {liveAgent.status.replace(/_/g, " ")}
              </span>
            </button>
          )}
        </div>
      )}

      {primaryWin && (
        <div className="context-peek-card">
          {previewUrl ? (
            <button
              type="button"
              className="context-peek-thumb-btn"
              onClick={() => {
                onFocusWindow(primaryWin.hwnd);
                onClose();
              }}
              title={t("context.focusWindow")}
            >
              <img src={previewUrl} alt={primaryWin.title} className="context-peek-img" />
            </button>
          ) : null}
          {onSnapWindow && (
            <div className="context-snap-row">
              <button
                type="button"
                className="context-snap-btn"
                onClick={() => {
                  onSnapWindow(primaryWin.hwnd, "left");
                  onClose();
                }}
                title={t("context.snapLeft")}
              >
                <PanelLeft size={12} />
                <span>{t("context.snapLeft")}</span>
              </button>
              <button
                type="button"
                className="context-snap-btn"
                onClick={() => {
                  onSnapWindow(primaryWin.hwnd, "right");
                  onClose();
                }}
                title={t("context.snapRight")}
              >
                <PanelRight size={12} />
                <span>{t("context.snapRight")}</span>
              </button>
              <button
                type="button"
                className="context-snap-btn"
                onClick={() => {
                  onSnapWindow(primaryWin.hwnd, "maximize");
                  onClose();
                }}
                title={t("context.snapMax")}
              >
                <Maximize2 size={12} />
                <span>{t("context.snapMax")}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {group.windows.length > 0 && (
        <div className="context-section">
          {group.windows.map((win) => (
            <div key={win.hwnd} className="context-window-row">
              <button
                type="button"
                className={`context-action context-window-btn ${
                  win.isActive ? "is-active" : ""
                }`}
                onClick={() => {
                  onFocusWindow(win.hwnd);
                  onClose();
                }}
              >
                <span className="context-window-title">{win.title}</span>
              </button>
              <button
                type="button"
                className="context-close-win-btn"
                title={t("context.closeWindow")}
                onClick={() => {
                  onCloseWindow(win.hwnd);
                  onClose();
                }}
              >
                <XCircle size={13} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="context-section">
        {group.exePath && (
          <button
            type="button"
            className="context-action"
            onClick={() => {
              onLaunch(group.exePath);
              onClose();
            }}
          >
            <ExternalLink size={13} />
            <span>{group.windows.length === 0 ? t("context.launch") : t("context.launch")}</span>
          </button>
        )}

        <button
          type="button"
          className="context-action"
          onClick={() => {
            onTogglePin(group);
            onClose();
          }}
        >
          {group.isPinned ? <PinOff size={13} /> : <Pin size={13} />}
          <span>{group.isPinned ? t("context.unpin") : t("context.pin")}</span>
        </button>

        {currentFolder && onRemoveFromFolder ? (
          <button
            type="button"
            className="context-action"
            onClick={() => {
              onRemoveFromFolder(currentFolder.id, group.appKey);
              onClose();
            }}
          >
            <FolderMinus size={13} />
            <span>Klasörden çıkar ({currentFolder.name})</span>
          </button>
        ) : (
          onCreateFolder && (
            <>
              <button
                type="button"
                className="context-action"
                onClick={() => setNewFolderOpen((v) => !v)}
              >
                <FolderPlus size={13} />
                <span>{t("dockMenu.addToFolder")}</span>
              </button>
              {newFolderOpen && (
                <div className="context-folder-box">
                  {folders.length > 0 && onAddToFolder && (
                    <div className="context-folder-chips">
                      {folders.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          className="agent-proj-chip"
                          onClick={() => {
                            onAddToFolder(f.id, group.appKey);
                            onClose();
                          }}
                        >
                          + {f.name}
                        </button>
                      ))}
                    </div>
                  )}
                  <form
                    className="context-folder-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      onCreateFolder(
                        newFolderName.trim() || `${t("dockMenu.defaultFolder")} ${folders.length + 1}`,
                        [group.appKey]
                      );
                      onClose();
                    }}
                  >
                    <input
                      type="text"
                      className="settings-input"
                      placeholder={t("dockMenu.defaultFolder") + "..."}
                      value={newFolderName}
                      maxLength={28}
                      onChange={(e) => setNewFolderName(e.target.value)}
                    />
                    <button type="submit" className="dock-morph-btn is-allow">
                      Oluştur
                    </button>
                  </form>
                </div>
              )}
            </>
          )
        )}
      </div>
    </div>
  );
};
