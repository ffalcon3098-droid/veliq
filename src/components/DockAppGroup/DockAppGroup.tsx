import React, { useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { AppWindow } from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import type { AgentSession, AppGroup, DockFolder } from "../../types/dock";
import { DockAppIcon, type AppDropIntent } from "../DockAppIcon/DockAppIcon";
import { DockFolderIcon } from "../DockFolders/DockFolderIcon";

export interface AppLiveMeta {
  port?: number | null;
  agent?: AgentSession | null;
}

interface DockAppGroupProps {
  apps: AppGroup[];
  folders?: DockFolder[];
  appGrouping?: "combined" | "split";
  iconSize: number;
  isVertical?: boolean;
  vibeActive?: boolean;
  liveMetaByApp?: Record<string, AppLiveMeta>;
  onActivate: (group: AppGroup) => void;
  onContextMenu: (group: AppGroup) => void;
  onReorderPinned: (sourceKey: string, targetKey: string, place?: "before" | "after") => void;
  onUnpin?: (group: AppGroup) => void;
  onOpenFolder?: (folderId: string) => void;
  onDropAppOnFolder?: (folderId: string, sourceKey: string) => void;
  onCreateFolderWith?: (sourceKey: string, targetKey: string) => void;
}

type DockSlot =
  | { kind: "app"; key: string; group: AppGroup }
  | { kind: "folder"; key: string; folder: DockFolder; members: AppGroup[] };

interface DragSession {
  sourceKey: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  active: boolean;
}

export const DockAppGroup: React.FC<DockAppGroupProps> = ({
  apps,
  folders = [],
  appGrouping = "combined",
  iconSize,
  isVertical = false,
  vibeActive = false,
  liveMetaByApp,
  onActivate,
  onContextMenu,
  onReorderPinned,
  onUnpin,
  onOpenFolder,
  onDropAppOnFolder,
  onCreateFolderWith,
}) => {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [fileDropKey, setFileDropKey] = useState<string | null>(null);
  const [drag, setDrag] = useState<DragSession | null>(null);
  const [dropState, setDropState] = useState<{
    kind: "app" | "folder";
    targetKey: string;
    intent: AppDropIntent;
  } | null>(null);

  const slotRefs = useRef<Map<string, HTMLElement>>(new Map());
  const suppressClickRef = useRef(false);
  const dragRef = useRef<DragSession | null>(null);
  dragRef.current = drag;
  const dropRef = useRef(dropState);
  dropRef.current = dropState;
  const tooltipOpenTimerRef = useRef<number | null>(null);
  const previewOpenTimerRef = useRef<number | null>(null);
  const previewCloseTimerRef = useRef<number | null>(null);

  const clearPreviewTimers = () => {
    if (tooltipOpenTimerRef.current !== null) {
      window.clearTimeout(tooltipOpenTimerRef.current);
      tooltipOpenTimerRef.current = null;
    }
    if (previewOpenTimerRef.current !== null) {
      window.clearTimeout(previewOpenTimerRef.current);
      previewOpenTimerRef.current = null;
    }
    if (previewCloseTimerRef.current !== null) {
      window.clearTimeout(previewCloseTimerRef.current);
      previewCloseTimerRef.current = null;
    }
  };

  const appsRef = useRef(apps);
  appsRef.current = apps;
  const prevHoveredRef = useRef<string | null>(null);

  useEffect(() => {
    clearPreviewTimers();
    if (drag?.active || fileDropKey) return;

    const prevHovered = prevHoveredRef.current;
    prevHoveredRef.current = hoveredKey;

    if (hoveredKey) {
      const el = slotRefs.current.get(hoveredKey);
      const rect = el?.getBoundingClientRect();
      const anchorX = rect
        ? Math.round(window.screenX + rect.left + rect.width / 2)
        : undefined;
      const anchorY = rect ? Math.round(window.screenY + rect.top) : undefined;

      if (hoveredKey.startsWith("folder:")) {
        const folderId = hoveredKey.slice("folder:".length);
        const folderSlot = slotsRef.current.find(
          (s) => s.kind === "folder" && s.folder.id === folderId
        );
        const label =
          folderSlot && folderSlot.kind === "folder"
            ? `${folderSlot.folder.name}||${folderSlot.members.length} apps`
            : "";
        if (label) {
          tooltipOpenTimerRef.current = window.setTimeout(() => {
            dockBridge
              .openPanel("app-tooltip", label, hoveredKey, anchorX, anchorY)
              .catch(() => {});
          }, 55);
        }
        return () => clearPreviewTimers();
      }

      const hoveredGroup = appsRef.current.find((a) => a.appKey === hoveredKey);
      if (hoveredGroup) {
        const winCount = hoveredGroup.windows.length;
        const label =
          winCount > 1
            ? `${hoveredGroup.appName} (${winCount})`
            : hoveredGroup.appName;

        tooltipOpenTimerRef.current = window.setTimeout(() => {
          dockBridge
            .openPanel("app-tooltip", label, hoveredGroup.appKey, anchorX, anchorY)
            .catch(() => {});
        }, 55);

        if (winCount > 0) {
          previewOpenTimerRef.current = window.setTimeout(() => {
            const liveRect = slotRefs.current.get(hoveredKey)?.getBoundingClientRect();
            const ax = liveRect
              ? Math.round(window.screenX + liveRect.left + liveRect.width / 2)
              : anchorX;
            const ay = liveRect
              ? Math.round(window.screenY + liveRect.top)
              : anchorY;
            dockBridge
              .openPanel(
                "app-preview",
                String(winCount),
                hoveredGroup.appKey,
                ax,
                ay
              )
              .catch(() => {});
          }, 360);
        }
        return () => clearPreviewTimers();
      }
    }

    if (prevHovered !== null && hoveredKey === null) {
      previewCloseTimerRef.current = window.setTimeout(() => {
        dockBridge.closeHoverPanelIfOutside().catch(() => {});
      }, 180);
    }

    return () => clearPreviewTimers();
  }, [hoveredKey, drag?.active, fileDropKey]);

  const slots = useMemo<DockSlot[]>(() => {
    if (folders.length === 0) {
      return apps.map((group) => ({ kind: "app", key: group.appKey, group }));
    }
    const folderByApp = new Map<string, DockFolder>();
    for (const folder of folders) {
      for (const k of folder.appKeys) {
        folderByApp.set(k.toLowerCase(), folder);
      }
    }
    const membersByFolder = new Map<string, AppGroup[]>();
    for (const app of apps) {
      const folder = folderByApp.get(app.appKey.toLowerCase());
      if (folder) {
        const list = membersByFolder.get(folder.id) ?? [];
        list.push(app);
        membersByFolder.set(folder.id, list);
      }
    }
    const out: DockSlot[] = [];
    const emittedFolders = new Set<string>();
    for (const app of apps) {
      const folder = folderByApp.get(app.appKey.toLowerCase());
      if (!folder) {
        out.push({ kind: "app", key: app.appKey, group: app });
      } else if (!emittedFolders.has(folder.id)) {
        emittedFolders.add(folder.id);
        const members = membersByFolder.get(folder.id) ?? [app];
        out.push({
          kind: "folder",
          key: `folder:${folder.id}`,
          folder,
          members,
        });
      }
    }
    return out;
  }, [apps, folders]);

  const slotsRef = useRef(slots);
  slotsRef.current = slots;

  const draggedApp = useMemo(
    () => (drag?.active ? apps.find((a) => a.appKey === drag.sourceKey) ?? null : null),
    [apps, drag]
  );

  useEffect(() => {
    if (!drag) return;

    const hitTest = (cx: number, cy: number) => {
      for (const slot of slotsRef.current) {
        const el = slotRefs.current.get(slot.key);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        const pad = 6;
        if (
          cx < rect.left - pad ||
          cx > rect.right + pad ||
          cy < rect.top - pad ||
          cy > rect.bottom + pad
        ) {
          continue;
        }
        if (slot.kind === "folder") {
          return {
            kind: "folder" as const,
            targetKey: slot.folder.id,
            intent: "merge" as AppDropIntent,
          };
        }
        if (slot.group.appKey === dragRef.current?.sourceKey) {
          return null;
        }
        const ratio = isVertical
          ? (cy - rect.top) / Math.max(1, rect.height)
          : (cx - rect.left) / Math.max(1, rect.width);
        const intent: AppDropIntent =
          ratio < 0.27 ? "before" : ratio > 0.73 ? "after" : "merge";
        return {
          kind: "app" as const,
          targetKey: slot.group.appKey,
          intent,
        };
      }
      return null;
    };

    const onMove = (e: PointerEvent) => {
      const cur = dragRef.current;
      if (!cur) return;
      const movedEnough =
        cur.active || Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY) >= 7;
      if (!movedEnough) return;
      setDrag({
        ...cur,
        active: true,
        x: e.clientX,
        y: e.clientY,
      });
      setDropState(hitTest(e.clientX, e.clientY));
    };

    const onUp = () => {
      const cur = dragRef.current;
      const drop = dropRef.current;
      setDrag(null);
      setDropState(null);
      if (!cur?.active) return;

      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 120);

      if (!drop) {
        const pullDist = isVertical
          ? Math.abs(cur.x - cur.startX)
          : Math.abs(cur.y - cur.startY);
        if (pullDist > 52 && onUnpin) {
          const targetApp = appsRef.current.find((a) => a.appKey === cur.sourceKey);
          if (targetApp?.isPinned) {
            onUnpin(targetApp);
          }
        }
        return;
      }
      if (drop.kind === "folder") {
        onDropAppOnFolder?.(drop.targetKey, cur.sourceKey);
      } else if (drop.intent === "merge") {
        onCreateFolderWith?.(cur.sourceKey, drop.targetKey);
      } else {
        onReorderPinned(
          cur.sourceKey,
          drop.targetKey,
          drop.intent === "after" ? "after" : "before"
        );
      }
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDrag(null);
        setDropState(null);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("keydown", onKey);
    };
  }, [Boolean(drag), isVertical, onCreateFolderWith, onDropAppOnFolder, onReorderPinned, onUnpin]);

  // Native OS file drag-and-drop + spring-loaded window focus on dock icons
  useEffect(() => {
    let cancelled = false;
    let unlistenDrop: (() => void) | undefined;
    let unlistenOsDrag: (() => void) | undefined;
    let springTimer: number | null = null;
    let currentDragKey: string | null = null;
    let springLoadedKey: string | null = null;

    const clearSpring = () => {
      if (springTimer !== null) {
        window.clearTimeout(springTimer);
        springTimer = null;
      }
    };

    const hitAppAt = (physX: number, physY: number): AppGroup | null => {
      const dpr = window.devicePixelRatio || 1;
      const lx = physX / dpr;
      const ly = physY / dpr;
      for (const slot of slotsRef.current) {
        if (slot.kind !== "app") continue;
        const el = slotRefs.current.get(slot.key);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (
          lx >= r.left - 6 &&
          lx <= r.right + 6 &&
          ly >= r.top - 16 &&
          ly <= r.bottom + 16
        ) {
          return slot.group;
        }
      }
      return null;
    };

    const showDragTooltip = (group: AppGroup, sub: string) => {
      const el = slotRefs.current.get(group.appKey);
      const rect = el?.getBoundingClientRect();
      const ax = rect ? Math.round(window.screenX + rect.left + rect.width / 2) : null;
      const ay = rect ? Math.round(window.screenY + rect.top) : null;
      dockBridge
        .openPanel("app-tooltip", `${group.appName}||${sub}`, group.appKey, ax, ay)
        .catch(() => {});
    };

    const handleDragMove = (physX: number, physY: number, isNativeFile: boolean) => {
      const hit = hitAppAt(physX, physY);
      const nextKey = hit?.appKey ?? null;
      setFileDropKey(nextKey);

      if (nextKey === currentDragKey) {
        return;
      }
      clearSpring();
      currentDragKey = nextKey;

      if (!hit) {
        dockBridge.closeHoverPanelIfOutside().catch(() => {});
        return;
      }

      const hasWindows = hit.windows.length > 0;
      if (hasWindows) {
        showDragTooltip(
          hit,
          springLoadedKey === hit.appKey
            ? "Ready — drop inside"
            : isNativeFile
            ? "Drop to open · Hold to switch"
            : "Hold to switch window"
        );
        if (springLoadedKey !== hit.appKey) {
          const targetHwnd = hit.windows[0].hwnd;
          const targetGroup = hit;
          springTimer = window.setTimeout(() => {
            springTimer = null;
            springLoadedKey = targetGroup.appKey;
            void dockBridge
              .springLoadWindow(targetHwnd)
              .then((ok) => {
                if (ok && currentDragKey === targetGroup.appKey) {
                  showDragTooltip(targetGroup, "Switched — drop inside");
                }
              })
              .catch(() => {});
          }, 400);
        }
      } else if (isNativeFile && hit.exePath) {
        showDragTooltip(hit, "Drop to open");
      } else {
        showDragTooltip(hit, "Not running");
      }
    };

    const handleDragEnd = () => {
      clearSpring();
      currentDragKey = null;
      springLoadedKey = null;
      setFileDropKey(null);
      dockBridge.closeHoverPanelIfOutside().catch(() => {});
    };

    const curWin = getCurrentWebviewWindow();

    curWin
      .onDragDropEvent((event) => {
        if (event.payload.type === "enter" || event.payload.type === "over") {
          handleDragMove(event.payload.position.x, event.payload.position.y, true);
        } else if (event.payload.type === "drop") {
          const hit = hitAppAt(event.payload.position.x, event.payload.position.y);
          const paths = (event.payload.paths ?? []).filter((p) => Boolean(p?.trim()));
          handleDragEnd();
          if (hit && paths.length > 0) {
            if (hit.exePath) {
              void dockBridge
                .openFilesWithApp(hit.exePath, paths)
                .then(() => {
                  if (hit.windows.length > 0) {
                    return dockBridge.springLoadWindow(hit.windows[0].hwnd);
                  }
                  return false;
                })
                .catch(() => {});
            } else if (hit.windows.length > 0) {
              void dockBridge.springLoadWindow(hit.windows[0].hwnd).catch(() => {});
            }
          }
        } else {
          handleDragEnd();
        }
      })
      .then((fn) => {
        if (cancelled) fn();
        else unlistenDrop = fn;
      })
      .catch(() => {});

    curWin
      .listen<{ active: boolean; x: number; y: number }>(
        "dock://os-drag-hover",
        (event) => {
          if (event.payload.active) {
            handleDragMove(event.payload.x, event.payload.y, false);
          } else {
            handleDragEnd();
          }
        }
      )
      .then((fn) => {
        if (cancelled) fn();
        else unlistenOsDrag = fn;
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      clearSpring();
      unlistenDrop?.();
      unlistenOsDrag?.();
    };
  }, []);

  const registerSlotRef = (key: string) => (el: HTMLElement | null) => {
    if (el) {
      slotRefs.current.set(key, el);
    } else {
      slotRefs.current.delete(key);
    }
  };

  const splitAfterIndex = useMemo(() => {
    if (appGrouping !== "split") return -1;
    const firstUnpinned = slots.findIndex(
      (s) => s.kind === "app" && !s.group.isPinned
    );
    return firstUnpinned > 0 ? firstUnpinned : -1;
  }, [appGrouping, slots]);

  const hoveredIndex = hoveredKey && !drag?.active
    ? slots.findIndex((s) => s.key === hoveredKey)
    : -1;

  const getHoverScale = (index: number): number => {
    if (hoveredIndex < 0) return 1;
    const dist = Math.abs(index - hoveredIndex);
    if (dist === 0) return 1.15;
    if (dist === 1) return 1.06;
    return 1;
  };

  if (slots.length === 0) {
    return <span className="dock-empty">No open apps</span>;
  }

  return (
    <div className="dock-items">
      {slots.map((slot, idx) => {
        const splitSep =
          idx === splitAfterIndex ? (
            <span
              key={`split-${slot.key}`}
              className="dock-apps-split-sep"
              aria-hidden="true"
            />
          ) : null;
        if (slot.kind === "folder") {
          return (
            <React.Fragment key={slot.key}>
              {splitSep}
              <DockFolderIcon
                folder={slot.folder}
                members={slot.members}
                iconSize={iconSize}
                hoverScale={getHoverScale(idx)}
                draggedApp={draggedApp}
                isDropTarget={
                  dropState?.kind === "folder" && dropState.targetKey === slot.folder.id
                }
                liveMetaByApp={liveMetaByApp}
                registerRef={registerSlotRef(slot.key)}
                onHover={setHoveredKey}
                onOpen={(id) => onOpenFolder?.(id)}
              />
            </React.Fragment>
          );
        }
        const { group } = slot;
        const meta = liveMetaByApp?.[group.appKey];
        const lowerApp = `${group.appKey} ${group.appName}`.toLowerCase();
        const isVibeDimmed =
          vibeActive &&
          !meta?.agent &&
          !meta?.port &&
          ["discord", "whatsapp", "telegram", "slack", "teams", "spotify"].some((k) =>
            lowerApp.includes(k)
          );
        const intentForThis =
          dropState?.kind === "app" && dropState.targetKey === group.appKey
            ? dropState.intent
            : null;
        return (
          <React.Fragment key={group.appKey}>
            {splitSep}
            <DockAppIcon
              group={group}
              iconSize={iconSize}
              hoverScale={getHoverScale(idx)}
              isDragging={Boolean(drag?.active && drag.sourceKey === group.appKey)}
              isFileDropTarget={fileDropKey === group.appKey}
              draggedApp={draggedApp}
              dropIntent={intentForThis}
              livePort={meta?.port}
              liveAgent={meta?.agent}
              vibeDimmed={isVibeDimmed}
              registerRef={registerSlotRef(slot.key)}
              onHover={setHoveredKey}
              onActivate={(g) => {
                clearPreviewTimers();
                if (!suppressClickRef.current) {
                  onActivate(g);
                }
              }}
              onContextMenu={(g) => {
                clearPreviewTimers();
                onContextMenu(g);
              }}
              onPointerStart={(e, g) => {
                if (e.button !== 0) return;
                clearPreviewTimers();
                setDrag({
                  sourceKey: g.appKey,
                  startX: e.clientX,
                  startY: e.clientY,
                  x: e.clientX,
                  y: e.clientY,
                  active: false,
                });
              }}
            />
          </React.Fragment>
        );
      })}

      {drag?.active && draggedApp && (
        <div
          className={`dock-drag-ghost${
            !dropState &&
            draggedApp.isPinned &&
            (isVertical
              ? Math.abs(drag.x - drag.startX) > 52
              : Math.abs(drag.y - drag.startY) > 52)
              ? " is-unpin-zone"
              : ""
          }`}
          style={{
            left: `${drag.x}px`,
            top: `${drag.y}px`,
            width: `${iconSize}px`,
            height: `${iconSize}px`,
          }}
          aria-hidden="true"
        >
          {draggedApp.iconDataUrl ? (
            <img
              src={draggedApp.iconDataUrl}
              alt=""
              className="dock-icon-img"
              draggable={false}
            />
          ) : (
            <AppWindow size={Math.round(iconSize * 0.56)} />
          )}
        </div>
      )}
    </div>
  );
};
