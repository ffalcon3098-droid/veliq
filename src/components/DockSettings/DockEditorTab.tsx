import React from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  Pin,
  Plus,
  X,
} from "lucide-react";
import type { TranslateFn } from "../../i18n/useI18n";
import type {
  AppGroup,
  AppGroupingMode,
  DockModuleId,
  DockSettings as DockSettingsType,
  DockZone,
  DockZoneLayout,
} from "../../types/dock";
import { WIDGET_REGISTRY } from "../../widgets/registry";

const ALL_MODULES: ReadonlyArray<DockModuleId> = [
  "start",
  "apps",
  "agents",
  "widgets",
  "layouts",
  "clock",
  "settings",
];

const DEFAULT_ZONES: DockZoneLayout = {
  left: ["start", "apps"],
  center: [],
  right: ["agents", "widgets", "layouts", "clock", "settings"],
};

interface DockEditorTabProps {
  settings: DockSettingsType;
  apps: AppGroup[];
  t: TranslateFn;
  onUpdate: (next: DockSettingsType) => void;
  onTogglePin?: (app: AppGroup) => void;
}

export const DockEditorTab: React.FC<DockEditorTabProps> = ({
  settings,
  apps,
  t,
  onUpdate,
  onTogglePin,
}) => {
  const zones: DockZoneLayout = settings.dockLayout ?? DEFAULT_ZONES;
  const appGrouping: AppGroupingMode = settings.appGrouping ?? "combined";
  const widgetDefById = new Map(WIDGET_REGISTRY.map((w) => [w.id, w]));

  const moduleLabel = (id: DockModuleId): string => {
    switch (id) {
      case "start":
        return t("edit.modStart");
      case "apps":
        return t("edit.modApps");
      case "agents":
        return t("edit.modAgents");
      case "widgets":
        return t("edit.modWidgets");
      case "layouts":
        return t("edit.modLayouts");
      case "clock":
        return t("edit.modClock");
      case "settings":
        return t("edit.modSettings");
    }
  };

  const applyZones = (nextZones: DockZoneLayout) => {
    const startPresent =
      nextZones.left.includes("start") ||
      nextZones.center.includes("start") ||
      nextZones.right.includes("start");
    onUpdate({
      ...settings,
      showStartButton: startPresent,
      dockLayout: nextZones,
    });
  };

  const applyPreset = (kind: "classic" | "balanced" | "centered") => {
    if (kind === "classic") {
      applyZones({
        left: ["start", "apps"],
        center: [],
        right: ["agents", "widgets", "layouts", "clock", "settings"],
      });
    } else if (kind === "balanced") {
      applyZones({
        left: ["start", "agents"],
        center: ["apps"],
        right: ["widgets", "layouts", "clock", "settings"],
      });
    } else {
      applyZones({
        left: [],
        center: ["start", "agents", "apps", "widgets", "layouts", "clock", "settings"],
        right: [],
      });
    }
  };

  const moveWithinZone = (zone: DockZone, idx: number, delta: -1 | 1) => {
    const targetIdx = idx + delta;
    const list = [...zones[zone]];
    if (targetIdx < 0 || targetIdx >= list.length) return;
    [list[idx], list[targetIdx]] = [list[targetIdx], list[idx]];
    applyZones({ ...zones, [zone]: list });
  };

  const moveAcrossZones = (from: DockZone, to: DockZone, id: DockModuleId) => {
    if (from === to) return;
    const next: DockZoneLayout = {
      left: zones.left.filter((m) => m !== id),
      center: zones.center.filter((m) => m !== id),
      right: zones.right.filter((m) => m !== id),
    };
    next[to] = [...next[to], id];
    applyZones(next);
  };

  const hideModule = (zone: DockZone, id: DockModuleId) => {
    if (id === "apps" || id === "settings") return;
    applyZones({
      ...zones,
      [zone]: zones[zone].filter((m) => m !== id),
    });
  };

  const showModule = (id: DockModuleId, targetZone: DockZone = "right") => {
    if (
      zones.left.includes(id) ||
      zones.center.includes(id) ||
      zones.right.includes(id)
    ) {
      return;
    }
    applyZones({
      ...zones,
      [targetZone]: [...zones[targetZone], id],
    });
  };

  const placedSet = new Set([...zones.left, ...zones.center, ...zones.right]);
  const hiddenModules = ALL_MODULES.filter((m) => !placedSet.has(m));

  const movePinned = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= settings.pinnedApps.length) return;
    const copy = [...settings.pinnedApps];
    [copy[index], copy[nextIdx]] = [copy[nextIdx], copy[index]];
    onUpdate({ ...settings, pinnedApps: copy });
  };

  const removePinned = (appKey: string) => {
    onUpdate({
      ...settings,
      pinnedApps: settings.pinnedApps.filter(
        (p) => p.appKey.toLowerCase() !== appKey.toLowerCase()
      ),
    });
  };

  const moveWidgetOrder = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= settings.enabledWidgets.length) return;
    const copy = [...settings.enabledWidgets];
    [copy[index], copy[nextIdx]] = [copy[nextIdx], copy[index]];
    onUpdate({ ...settings, enabledWidgets: copy });
  };

  const removeWidget = (id: string) => {
    onUpdate({
      ...settings,
      enabledWidgets: settings.enabledWidgets.filter((w) => w !== id),
    });
  };

  const pinnedSet = new Set(
    settings.pinnedApps.map((p) => p.appKey.toLowerCase())
  );
  const openUnpinned = apps.filter(
    (a) => a.windows.length > 0 && !pinnedSet.has(a.appKey.toLowerCase())
  );

  const renderZoneColumn = (zone: DockZone, title: string) => {
    const list = zones[zone];
    return (
      <div className="vstudio-zone-col" key={zone}>
        <div className="vstudio-zone-head">
          <strong>{title}</strong>
          <span>{list.length}</span>
        </div>
        <div className="vstudio-zone-list">
          {list.length === 0 ? (
            <div className="vstudio-zone-empty">{t("edit.zoneEmpty")}</div>
          ) : (
            list.map((modId, idx) => (
              <div key={modId} className="vstudio-zone-chip">
                <span className="vstudio-zone-chip-label">{moduleLabel(modId)}</span>
                <div className="vstudio-zone-chip-btns">
                  <button
                    type="button"
                    className="vstudio-mini-btn"
                    disabled={idx === 0}
                    title="Move earlier in zone"
                    onClick={() => moveWithinZone(zone, idx, -1)}
                  >
                    <ChevronLeft size={11} />
                  </button>
                  <button
                    type="button"
                    className="vstudio-mini-btn"
                    disabled={idx === list.length - 1}
                    title="Move later in zone"
                    onClick={() => moveWithinZone(zone, idx, 1)}
                  >
                    <ChevronRight size={11} />
                  </button>
                  {zone !== "left" && (
                    <button
                      type="button"
                      className="vstudio-mini-btn"
                      title={
                        zone === "right" ? t("edit.zoneCenter") : t("edit.zoneLeft")
                      }
                      onClick={() =>
                        moveAcrossZones(
                          zone,
                          zone === "right" ? "center" : "left",
                          modId
                        )
                      }
                    >
                      <ArrowLeft size={11} />
                    </button>
                  )}
                  {zone !== "right" && (
                    <button
                      type="button"
                      className="vstudio-mini-btn"
                      title={
                        zone === "left" ? t("edit.zoneCenter") : t("edit.zoneRight")
                      }
                      onClick={() =>
                        moveAcrossZones(
                          zone,
                          zone === "left" ? "center" : "right",
                          modId
                        )
                      }
                    >
                      <ArrowRight size={11} />
                    </button>
                  )}
                  {modId !== "apps" && modId !== "settings" && (
                    <button
                      type="button"
                      className="vstudio-mini-btn is-danger"
                      title="Hide module"
                      onClick={() => hideModule(zone, modId)}
                    >
                      <EyeOff size={11} />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="vstudio-section">
        <div className="vstudio-section-head">
          <span className="vstudio-group-label">{t("edit.presets")}</span>
          <div className="vstudio-inline-ctrls">
            <button
              type="button"
              className="vstudio-choice-pill"
              onClick={() => applyPreset("classic")}
            >
              {t("edit.presetClassic")}
            </button>
            <button
              type="button"
              className="vstudio-choice-pill"
              onClick={() => applyPreset("balanced")}
            >
              {t("edit.presetBalanced")}
            </button>
            <button
              type="button"
              className="vstudio-choice-pill"
              onClick={() => applyPreset("centered")}
            >
              {t("edit.presetCentered")}
            </button>
          </div>
        </div>
      </div>

      <div className="vstudio-section">
        <span className="vstudio-group-label">{t("edit.zonesHeading")}</span>
        <div className="vstudio-zones-grid">
          {renderZoneColumn("left", t("edit.zoneLeft"))}
          {renderZoneColumn("center", t("edit.zoneCenter"))}
          {renderZoneColumn("right", t("edit.zoneRight"))}
        </div>
        {hiddenModules.length > 0 && (
          <div className="vstudio-hidden-mods">
            <span className="vstudio-muted-note">{t("edit.hiddenModules")}:</span>
            <div className="vstudio-chip-row">
              {hiddenModules.map((modId) => (
                <button
                  key={modId}
                  type="button"
                  className="vstudio-choice-pill"
                  onClick={() =>
                    showModule(
                      modId,
                      modId === "start" ? "left" : "right"
                    )
                  }
                >
                  <Plus size={11} /> {moduleLabel(modId)}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="vstudio-section">
        <span className="vstudio-group-label">{t("edit.appsHeading")}</span>
        <div className="vstudio-card-group">
          <div className="vstudio-row-item">
            <div className="vstudio-row-copy">
              <strong>{t("edit.appGroupingLabel")}</strong>
              <small>
                {appGrouping === "split"
                  ? t("edit.groupingSplit")
                  : t("edit.groupingCombined")}
              </small>
            </div>
            <div className="vstudio-inline-ctrls">
              {(["combined", "split"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={`vstudio-choice-pill ${
                    appGrouping === mode ? "is-selected" : ""
                  }`}
                  onClick={() => onUpdate({ ...settings, appGrouping: mode })}
                >
                  {mode === "combined"
                    ? t("edit.groupingCombined")
                    : t("edit.groupingSplit")}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="vstudio-section">
        <span className="vstudio-group-label">
          {t("edit.pinnedAppsTitle")} ({settings.pinnedApps.length})
        </span>
        <div className="vstudio-card-group">
          {settings.pinnedApps.length === 0 ? (
            <div className="vstudio-empty">—</div>
          ) : (
            settings.pinnedApps.map((item, idx) => (
              <div key={item.appKey} className="vstudio-row-item">
                <div className="vstudio-row-copy">
                  <strong>{item.appName}</strong>
                  <small>{item.exePath}</small>
                </div>
                <div className="vstudio-inline-ctrls">
                  <button
                    type="button"
                    className="vstudio-mini-btn"
                    disabled={idx === 0}
                    onClick={() => movePinned(idx, -1)}
                  >
                    <ArrowUp size={12} />
                  </button>
                  <button
                    type="button"
                    className="vstudio-mini-btn"
                    disabled={idx === settings.pinnedApps.length - 1}
                    onClick={() => movePinned(idx, 1)}
                  >
                    <ArrowDown size={12} />
                  </button>
                  <button
                    type="button"
                    className="vstudio-mini-btn is-danger"
                    onClick={() => removePinned(item.appKey)}
                  >
                    <X size={12} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {openUnpinned.length > 0 && (
        <div className="vstudio-section">
          <span className="vstudio-group-label">
            {t("edit.openAppsTitle")} ({openUnpinned.length})
          </span>
          <div className="vstudio-card-group">
            {openUnpinned.map((app) => (
              <div key={app.appKey} className="vstudio-row-item">
                <div className="vstudio-row-copy">
                  <strong>{app.appName}</strong>
                  <small>{app.windows[0]?.title || app.exePath}</small>
                </div>
                {onTogglePin && (
                  <button
                    type="button"
                    className="vstudio-mini-btn"
                    onClick={() => onTogglePin(app)}
                  >
                    <Pin size={11} />
                    <span>{t("edit.pinBtn")}</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="vstudio-section">
        <span className="vstudio-group-label">
          {t("edit.widgetOrderHeading")} ({settings.enabledWidgets.length})
        </span>
        <div className="vstudio-card-group">
          {settings.enabledWidgets.map((wid, idx) => {
            const def = widgetDefById.get(wid);
            return (
              <div key={wid} className="vstudio-row-item">
                <div className="vstudio-row-copy">
                  <strong>{def?.label ?? wid}</strong>
                  <small>{def?.description ?? wid}</small>
                </div>
                <div className="vstudio-inline-ctrls">
                  <button
                    type="button"
                    className="vstudio-mini-btn"
                    disabled={idx === 0}
                    onClick={() => moveWidgetOrder(idx, -1)}
                  >
                    <ArrowUp size={12} />
                  </button>
                  <button
                    type="button"
                    className="vstudio-mini-btn"
                    disabled={idx === settings.enabledWidgets.length - 1}
                    onClick={() => moveWidgetOrder(idx, 1)}
                  >
                    <ArrowDown size={12} />
                  </button>
                  <button
                    type="button"
                    className="vstudio-mini-btn is-danger"
                    onClick={() => removeWidget(wid)}
                  >
                    <X size={12} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
};
