import React from "react";
import { AppWindow } from "lucide-react";
import { useI18n } from "../../i18n/useI18n";
import type { AgentSession, AppGroup, DockFolder } from "../../types/dock";
import type { AppLiveMeta } from "../DockAppGroup/DockAppGroup";
import { DockTooltip } from "../DockTooltip/DockTooltip";

interface DockFolderIconProps {
  folder: DockFolder;
  members: AppGroup[];
  iconSize: number;
  hoverScale: number;
  draggedApp?: AppGroup | null;
  isDropTarget?: boolean;
  liveMetaByApp?: Record<string, AppLiveMeta>;
  registerRef?: (el: HTMLElement | null) => void;
  onHover: (key: string | null) => void;
  onOpen: (folderId: string) => void;
}

function pickHighestAgent(
  members: AppGroup[],
  liveMetaByApp?: Record<string, AppLiveMeta>
): AgentSession | null {
  if (!liveMetaByApp) return null;
  const priority = (s: AgentSession["status"]) =>
    s === "needs_approval"
      ? 0
      : s === "working"
      ? 1
      : s === "error"
      ? 2
      : s === "done"
      ? 3
      : s === "idle"
      ? 4
      : 5;
  let best: AgentSession | null = null;
  for (const app of members) {
    const agent = liveMetaByApp[app.appKey]?.agent;
    if (!agent || agent.status === "disconnected") continue;
    if (!best || priority(agent.status) < priority(best.status)) {
      best = agent;
    }
  }
  return best;
}

export const DockFolderIcon: React.FC<DockFolderIconProps> = ({
  folder,
  members,
  iconSize,
  hoverScale,
  draggedApp = null,
  isDropTarget = false,
  liveMetaByApp,
  registerRef,
  onHover,
  onOpen,
}) => {
  const isRunning = members.some((m) => m.windows.length > 0);
  const isActive = members.some((m) => m.isActive);
  const { t, lang } = useI18n();
  const isTr = lang === "tr";
  const topAgent = pickHighestAgent(members, liveMetaByApp);
  const agentStatus =
    topAgent && topAgent.status !== "disconnected" ? topAgent.status : null;

  const firstPort = members
    .map((m) => liveMetaByApp?.[m.appKey]?.port)
    .find((p): p is number => typeof p === "number" && p > 0) ?? null;

  const slotSize = iconSize + 10;
  const liftY = hoverScale > 1.01 ? -Math.round((hoverScale - 1) * 26) : 0;
  const previewMembers =
    isDropTarget && draggedApp && members.length < 4
      ? [...members, draggedApp]
      : members.slice(0, 4);

  return (
    <div
      ref={registerRef}
      className={`dock-item-wrap ${isDropTarget ? "is-drop-merge" : ""}`}
    >
      <button
        type="button"
        className={`dock-item dock-folder-item ${isActive ? "is-active" : ""} ${
          isRunning ? "is-running" : "is-pinned-idle"
        } ${agentStatus ? "has-agent-dot" : ""}`}
        style={{
          width: `${slotSize}px`,
          height: `${slotSize}px`,
          transform: isDropTarget
            ? "scale(1.14)"
            : `translateY(${liftY}px) scale(${hoverScale})`,
        }}
        onMouseEnter={() => onHover(`folder:${folder.id}`)}
        onMouseLeave={() => onHover(null)}
        onClick={() => onOpen(folder.id)}
        aria-label={`${folder.name} (${members.length})`}
      >
        {!isDropTarget && (
          <DockTooltip
            text={t("dockFolder.appsCount", { name: folder.name, count: members.length })}
            port={firstPort}
            agentLabel={
              topAgent
                ? topAgent.status === "needs_approval"
                  ? isTr ? "Onay bekliyor" : "Needs approval"
                  : topAgent.status === "working"
                  ? isTr ? "Ajan çalışıyor" : "Agent working"
                  : topAgent.status === "error"
                  ? isTr ? "Hata" : "Error"
                  : topAgent.status === "done"
                  ? isTr ? "Tamamlandı" : "Done"
                  : null
                : null
            }
            agentStatus={agentStatus}
          />
        )}

        <span
          className={`dock-icon-frame dock-folder-frame ${
            isDropTarget ? "is-merge-folder-preview" : ""
          }`}
          style={{
            width: `${iconSize}px`,
            height: `${iconSize}px`,
          }}
        >
          <span className="dock-folder-mini-grid">
            {previewMembers.map((member, index) => (
              <span
                key={`${member.appKey}-${index}`}
                className={`dock-folder-mini-cell ${
                  isDropTarget && draggedApp && member.appKey === draggedApp.appKey
                    ? "is-ghost-member"
                    : ""
                }`}
              >
                {member.iconDataUrl ? (
                  <img
                    src={member.iconDataUrl}
                    alt=""
                    className="dock-folder-mini-img"
                    draggable={false}
                  />
                ) : (
                  <AppWindow size={10} />
                )}
              </span>
            ))}
          </span>

          {agentStatus && (
            <span
              className={`dock-agent-dot is-${agentStatus}`}
              aria-hidden="true"
            />
          )}

          {members.length > 4 && (
            <span className="dock-window-badge">{members.length}</span>
          )}
        </span>

        <span className="dock-indicator-row">
          {isRunning && (
            <span className={`dock-indicator ${isActive ? "active" : "running"}`} />
          )}
        </span>
      </button>
    </div>
  );
};
