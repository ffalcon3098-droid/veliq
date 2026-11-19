import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

interface WorkLayoutFile {
  activeId: string;
  layouts: { id: string; name: string }[];
}

export const DockLayoutFan: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [mark, setMark] = useState("");

  useEffect(() => {
    invoke<WorkLayoutFile>("list_work_layouts")
      .then((file) => {
        const active = file.layouts.find((layout) => layout.id === file.activeId);
        setMark(active ? active.name.slice(0, 1).toUpperCase() : "");
      })
      .catch(() => {});
    const pending = listen<{ open: boolean; phase: string }>("dock://layout-orbit", (event) => {
      if (event.payload.phase === "show") setOpen(true);
      if (event.payload.phase === "hidden") {
        setOpen(false);
        invoke<WorkLayoutFile>("list_work_layouts")
          .then((file) => {
            const active = file.layouts.find((layout) => layout.id === file.activeId);
            setMark(active ? active.name.slice(0, 1).toUpperCase() : "");
          })
          .catch(() => {});
      }
    });
    return () => {
      pending.then((unlisten) => unlisten()).catch(() => {});
    };
  }, []);

  return (
    <div className="layout-fan">
      <button
        type="button"
        className={`layout-hub ${open ? "is-open" : ""}`}
        aria-label="Çalışma düzenleri"
        aria-expanded={open}
        title="Çalışma düzenleri"
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          void invoke("toggle_layout_orbit", {
            anchorX: rect.left + rect.width / 2,
            anchorY: rect.top + rect.height / 2,
          });
        }}
      >
        {mark}
      </button>
    </div>
  );
};
