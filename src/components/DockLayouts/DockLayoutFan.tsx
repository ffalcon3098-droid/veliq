import React, { useEffect, useState } from "react";
import {
  Briefcase,
  Compass,
  Layers,
  LayoutGrid,
  Sparkles,
  TerminalSquare,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import { useI18n } from "../../i18n/useI18n";

interface ActiveDeskBadge {
  id: string;
  name: string;
  color: string;
  icon: string;
}

function renderDeskVectorIcon(desk: ActiveDeskBadge): React.ReactNode {
  const custom = desk.icon.trim();
  // Preserve explicit multi-codepoint / emoji glyphs chosen by the user,
  // while replacing empty or plain single ASCII letters ("S", "G", "K", etc.)
  // with crisp vector iconography.
  if (custom && !/^[A-Za-z0-9⊞]$/.test(custom)) {
    return <span className="layout-desk-emoji">{custom}</span>;
  }

  const key = `${desk.id} ${desk.name}`.toLowerCase();
  if (
    desk.id === "resume" ||
    key.includes("son nokta") ||
    key.includes("çalışma düzen") ||
    key.includes("calisma duzen") ||
    key.includes("resume") ||
    key.includes("last")
  ) {
    return <Layers size={12.5} strokeWidth={2.2} />;
  }
  if (key.includes("code") || key.includes("dev") || key.includes("vibe") || key.includes("term")) {
    return <TerminalSquare size={12.5} strokeWidth={2.2} />;
  }
  if (key.includes("daily") || key.includes("günlük") || key.includes("gunluk")) {
    return <Layers size={12.5} strokeWidth={2.2} />;
  }
  if (key.includes("work") || key.includes("iş") || key.includes("focus")) {
    return <Briefcase size={12.5} strokeWidth={2.2} />;
  }
  if (key.includes("design") || key.includes("studio")) {
    return <Sparkles size={12.5} strokeWidth={2.2} />;
  }
  if (key.includes("browse") || key.includes("research")) {
    return <Compass size={12.5} strokeWidth={2.2} />;
  }
  return <LayoutGrid size={12.5} strokeWidth={2.2} />;
}

export const DockLayoutFan: React.FC = () => {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [desk, setDesk] = useState<ActiveDeskBadge>({
    id: "resume",
    name: "",
    color: "#8b5cf6",
    icon: "",
  });

  useEffect(() => {
    let alive = true;
    const unlisteners: Array<() => void> = [];

    const setup = async () => {
      try {
        const u1 = await dockBridge.onLayoutOrbit((notice) => {
          if (alive) setOpen(notice.open && notice.phase === "show");
        });
        if (alive) unlisteners.push(u1);
        else u1();
      } catch {
        // Ignore outside Tauri runtime (e.g. website preview).
      }

      try {
        const u2 = await dockBridge.onWorkLayout((notice) => {
          if (!alive) return;
          setDesk({
            id: notice.activeId || "",
            name: notice.name || "",
            color: notice.color || "#38bdf8",
            icon: notice.icon || "",
          });
        });
        if (alive) unlisteners.push(u2);
        else u2();
      } catch {
        // Ignore outside Tauri runtime.
      }

      try {
        const file = await dockBridge.listWorkLayouts();
        if (!alive || !file?.layouts?.length) return;
        const active =
          file.layouts.find((item) => item.id === file.activeId) ??
          file.layouts[0];
        if (active) {
          setDesk({
            id: active.id || "",
            name: active.name || "",
            color: active.color || "#38bdf8",
            icon: active.icon || "",
          });
        }
      } catch {
        // Ignore outside Tauri runtime.
      }
    };

    void setup();

    return () => {
      alive = false;
      for (const unlisten of unlisteners) {
        try {
          unlisten();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const rawName = desk.name.trim();
  const normalizedRaw = rawName.toLowerCase();
  const isDefaultResumeLabel =
    desk.id === "resume" ||
    normalizedRaw === "son nokta" ||
    normalizedRaw === "çalışma düzenleri" ||
    normalizedRaw === "calisma duzenleri" ||
    normalizedRaw === "last state" ||
    normalizedRaw === "work layouts";
  const shortName = isDefaultResumeLabel
    ? t("dockFan.workLayouts")
    : rawName || t("dockFan.workLayouts");

  return (
    <div className="layout-fan">
      <button
        type="button"
        className={`layout-desk-pill ${open ? "is-open" : ""}`}
        style={{ "--desk-accent": desk.color } as React.CSSProperties}
        aria-label={t("dockFan.aria", { name: shortName })}
        aria-expanded={open}
        title={t("dockFan.tooltip", { name: shortName })}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          dockBridge
            .toggleLayoutOrbit(
              rect.left + rect.width / 2,
              rect.top + rect.height / 2
            )
            .catch(() => {});
        }}
      >
        <span className="layout-desk-icon" aria-hidden="true">
          {renderDeskVectorIcon(desk)}
        </span>
        <span className="layout-desk-label">{shortName}</span>
      </button>
    </div>
  );
};
