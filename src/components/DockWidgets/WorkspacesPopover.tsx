import React, { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  Layers,
  LayoutGrid,
  Maximize2,
  Monitor,
  PanelLeft,
  PanelRight,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import { useI18n } from "../../i18n/useI18n";
import type { WindowTileMode, WorkLayout } from "../../types/dock";

interface WorkspacesPopoverProps {
  activeLayoutId?: string;
  onClose: () => void;
}

const QUICK_SPACE_PRESETS = [
  { key: "Dev", tr: "Geliştirme", en: "Development" },
  { key: "Focus", tr: "Odak", en: "Deep Focus" },
  { key: "Research", tr: "Araştırma", en: "Research" },
];

export const WorkspacesPopover: React.FC<WorkspacesPopoverProps> = ({
  activeLayoutId,
  onClose,
}) => {
  const { locale } = useI18n();
  const isTr = locale.startsWith("tr");
  const [layouts, setLayouts] = useState<WorkLayout[]>([]);
  const [nameDraft, setNameDraft] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = () => {
    dockBridge
      .listWorkLayouts()
      .then((file) => setLayouts(file.layouts ?? []))
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, []);

  const saveNamedSpace = async (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setBusyId("save");
    try {
      const file = await dockBridge.saveWorkLayout(trimmed, []);
      setLayouts(file.layouts ?? []);
      setNameDraft("");
    } catch {
      // ignore
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveCurrent = (e: React.FormEvent) => {
    e.preventDefault();
    void saveNamedSpace(nameDraft);
  };

  const handleApply = async (id: string) => {
    setBusyId(id);
    try {
      await dockBridge.applyWorkLayout(id);
      onClose();
    } catch {
      setBusyId(null);
    }
  };

  const handleUpdate = async (id: string) => {
    setBusyId(`upd-${id}`);
    try {
      const file = await dockBridge.updateWorkLayout(id);
      setLayouts(file.layouts ?? []);
    } catch {
      // ignore
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const file = await dockBridge.deleteWorkLayout(id);
      setLayouts(file.layouts ?? []);
    } catch {
      // ignore
    }
  };

  return (
    <div className="ws-shell">
      <div className="ws-head">
        <span className="ws-title">
          <Layers size={14} />
          <span>{isTr ? "Çalışma Alanları" : "Workspaces"}</span>
        </span>
        <button
          type="button"
          className="tc-close"
          onClick={onClose}
          aria-label="Close"
        >
          <X size={13} />
        </button>
      </div>

      {/* Windows Virtual Desktops Segmented Bar */}
      <div className="ws-vdesk-strip">
        <button
          type="button"
          className="ws-vdesk-btn"
          onClick={() => {
            onClose();
            void dockBridge.switchVirtualDesktop("prev");
          }}
          title={isTr ? "Önceki Masaüstü (Win+Ctrl+←)" : "Previous Desktop"}
        >
          <ChevronLeft size={13} />
          <span>{isTr ? "Önceki" : "Prev"}</span>
        </button>
        <button
          type="button"
          className="ws-vdesk-btn"
          onClick={() => {
            onClose();
            void dockBridge.switchVirtualDesktop("overview");
          }}
          title="Task View (Win+Tab)"
        >
          <LayoutGrid size={12} />
          <span>{isTr ? "Genel Bakış" : "Overview"}</span>
        </button>
        <button
          type="button"
          className="ws-vdesk-btn"
          onClick={() => {
            onClose();
            void dockBridge.switchVirtualDesktop("next");
          }}
          title={isTr ? "Sonraki Masaüstü (Win+Ctrl+→)" : "Next Desktop"}
        >
          <span>{isTr ? "Sonraki" : "Next"}</span>
          <ChevronRight size={13} />
        </button>
        <button
          type="button"
          className="ws-vdesk-btn is-icon"
          onClick={() => {
            onClose();
            void dockBridge.switchVirtualDesktop("new");
          }}
          title={isTr ? "Yeni Sanal Masaüstü" : "New Virtual Desktop"}
          aria-label="New Desktop"
        >
          <Plus size={13} />
        </button>
      </div>

      {/* Hyprland-Style 1-Click Window Tiling */}
      <div className="ws-tile-box">
        <span className="ws-tile-label">
          {isTr ? "AKTİF PENCEREYİ HİZALA" : "TILE ACTIVE WINDOW"}
        </span>
        <div className="ws-tile-grid">
          {(
            [
              { mode: "left", label: isTr ? "Sol" : "Left", icon: <PanelLeft size={12} /> },
              { mode: "right", label: isTr ? "Sağ" : "Right", icon: <PanelRight size={12} /> },
              { mode: "center", label: isTr ? "Orta" : "Center", icon: <Columns2 size={12} /> },
              { mode: "maximize", label: isTr ? "Tam" : "Max", icon: <Maximize2 size={12} /> },
              { mode: "next_monitor", label: isTr ? "Ekran" : "Mon", icon: <Monitor size={12} /> },
            ] as Array<{ mode: WindowTileMode; label: string; icon: React.ReactNode }>
          ).map((t) => (
            <button
              key={t.mode}
              type="button"
              className="ws-tile-btn"
              onClick={() => {
                onClose();
                void dockBridge.tileActiveWindow(t.mode);
              }}
              title={t.label}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Save Current Desktop Composer */}
      <form className="ws-composer" onSubmit={handleSaveCurrent}>
        <input
          type="text"
          className="ws-input"
          value={nameDraft}
          onChange={(e) => setNameDraft(e.target.value)}
          placeholder={
            isTr
              ? "Açık pencereleri yeni alan olarak kaydet..."
              : "Save open windows as new space..."
          }
        />
        <button
          type="submit"
          className="ws-save-btn"
          disabled={!nameDraft.trim() || busyId === "save"}
          aria-label="Save workspace"
        >
          <Plus size={13} />
        </button>
      </form>

      {/* Modern 2-Column Visual Space Cards */}
      <div className="ws-grid-wrap">
        {layouts.length === 0 ? (
          <div className="ws-empty-modern">
            <p>
              {isTr
                ? "Mevcut açık pencerelerini tek tıkla bir çalışma alanına kaydet:"
                : "Capture your current windows into a starter space:"}
            </p>
            <div className="ws-preset-row">
              {QUICK_SPACE_PRESETS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  className="ws-preset-chip"
                  disabled={busyId === "save"}
                  onClick={() => void saveNamedSpace(isTr ? p.tr : p.en)}
                >
                  <Plus size={11} />
                  <span>{isTr ? p.tr : p.en}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="ws-card-grid">
            {layouts.map((layout, idx) => {
              const active = layout.id === activeLayoutId;
              const winCount = layout.windows?.length ?? 0;
              const previewCount = Math.min(3, Math.max(1, winCount));
              return (
                <div
                  key={layout.id}
                  className={`ws-space-card ${active ? "is-active" : ""}`}
                >
                  <div className="ws-space-top">
                    <span className="ws-slot-num">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <div className="ws-space-acts">
                      <button
                        type="button"
                        className="ws-mini-act"
                        onClick={() => void handleUpdate(layout.id)}
                        title={
                          isTr
                            ? "Mevcut pencerelerle güncelle"
                            : "Update with current windows"
                        }
                      >
                        <RefreshCw size={10} />
                      </button>
                      <button
                        type="button"
                        className="ws-mini-act is-del"
                        onClick={() => void handleDelete(layout.id)}
                        title={isTr ? "Sil" : "Delete"}
                      >
                        <Trash2 size={10} />
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="ws-space-body"
                    disabled={busyId === layout.id}
                    onClick={() => void handleApply(layout.id)}
                  >
                    {/* Minimalist Window Layout Wireframe Preview */}
                    <div className="ws-wireframe" aria-hidden="true">
                      {Array.from({ length: previewCount }).map((_, i) => (
                        <span
                          key={i}
                          className={`ws-wire-pane p-${previewCount}-${i}`}
                        />
                      ))}
                    </div>

                    <div className="ws-space-meta">
                      <strong>{layout.name}</strong>
                      <small>
                        {winCount} {isTr ? "pencere" : "win"}
                        {active ? (isTr ? " · Aktif" : " · Active") : ""}
                      </small>
                    </div>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
