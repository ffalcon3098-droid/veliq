import React, { useEffect, useState } from "react";
import { dockBridge } from "../../bridge/dockBridge";
import { useI18n } from "../../i18n/useI18n";

interface ActiveDeskBadge {
  name: string;
  color: string;
  icon: string;
}

export const DockLayoutFan: React.FC = () => {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [desk, setDesk] = useState<ActiveDeskBadge>({
    name: "Günlük",
    color: "#6c6396",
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
            name: notice.name || "Masalar",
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
            name: active.name || "Masalar",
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

  const shortName = desk.name.trim() || t("dockFan.defaultGroup");
  const glyph =
    desk.icon.trim() || shortName.slice(0, 1).toUpperCase() || "⊞";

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
        <span className="layout-desk-dot" aria-hidden="true" />
        <span className="layout-desk-icon" aria-hidden="true">
          {glyph}
        </span>
        <span className="layout-desk-label">{shortName}</span>
      </button>
    </div>
  );
};
