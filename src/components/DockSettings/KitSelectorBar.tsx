import React from "react";
import { Cpu, Factory, Gamepad2, Layers, Sparkles } from "lucide-react";
import type { DockSettings, WorkspaceKitId } from "../../types/dock";
import {
  WORKSPACE_KITS,
  applyWorkspaceKitToSettings,
  filterWidgetsForKit,
  getWorkspaceKitMeta,
  normalizeWorkspaceKit,
} from "../../kits/workspaceKits";

const WIDGET_SHORT_LABEL: Record<string, string> = {
  agents: "AI Agents",
  vibe: "Vibe",
  ports: "Ports",
  git: "Git",
  docker: "Docker",
  logs: "Logs",
  github: "GitHub",
  ind_net: "PLC Radar",
  ind_calc: "Eng & Pitch",
  mmo_events: "MMO Events",
  eyedropper: "RAL / HEX",
  snippets: "Vault",
  controls: "Controls",
  system: "CPU / RAM",
  media: "Media",
  weather: "Weather",
  pomodoro: "Timer",
  notes: "Notes",
};

interface KitSelectorBarProps {
  settings: DockSettings;
  isTurkish: boolean;
  onUpdate: (next: DockSettings) => void;
}

function kitIcon(id: WorkspaceKitId): React.ReactNode {
  switch (id) {
    case "builder":
      return <Cpu size={12} strokeWidth={2} />;
    case "industrial":
      return <Factory size={12} strokeWidth={2} />;
    case "gaming":
      return <Gamepad2 size={12} strokeWidth={2} />;
    case "hybrid":
      return <Layers size={12} strokeWidth={2} />;
  }
}

export const KitSelectorBar: React.FC<KitSelectorBarProps> = ({
  settings,
  isTurkish,
  onUpdate,
}) => {
  const activeKit = normalizeWorkspaceKit(settings.activeKit);
  const activeMeta = getWorkspaceKitMeta(activeKit);
  const activeDockWidgets = filterWidgetsForKit(
    settings.enabledWidgets,
    activeKit
  ).slice(0, 7);

  return (
    <div className="vstudio-kitbar" role="region" aria-label="Workspace Kit">
      <div className="vstudio-kitbar-head">
        <span className="vstudio-kitbar-label">
          {isTurkish ? "Çalışma Kiti" : "Workspace Kit"}
        </span>
        <span className="vstudio-kitbar-hint">
          {isTurkish ? activeMeta.trTagline : activeMeta.tagline}
        </span>
      </div>
      <div className="vstudio-kitbar-controls">
        <div className="vstudio-kit-seg" role="tablist" aria-label="Select active kit">
          {WORKSPACE_KITS.map((kit) => {
            const active = kit.id === activeKit;
            return (
              <button
                key={kit.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`vstudio-kit-btn ${active ? "is-active" : ""}`}
                onClick={() => onUpdate(applyWorkspaceKitToSettings(settings, kit.id, false))}
              >
                {kitIcon(kit.id)}
                <span>{isTurkish ? kit.trLabel : kit.label}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className="vstudio-kit-preset-btn"
          title={
            isTurkish
              ? "Yalnızca bu kitin temiz varsayılan widget setini uygula"
              : "Reset dock widgets to this kit's clean preset"
          }
          onClick={() => onUpdate(applyWorkspaceKitToSettings(settings, activeKit, true))}
        >
          <Sparkles size={11} />
          <span>{isTurkish ? "Temiz Set" : "Clean Preset"}</span>
        </button>
      </div>
      <div className="vstudio-kitbar-active-pills">
        <span className="vstudio-kitbar-pills-lbl">
          {isTurkish ? "Dock'ta Aktif:" : "Active on Dock:"}
        </span>
        {activeDockWidgets.map((id) => (
          <span key={id} className="vstudio-kit-pill-chip">
            {WIDGET_SHORT_LABEL[id] ?? id}
          </span>
        ))}
      </div>
    </div>
  );
};
