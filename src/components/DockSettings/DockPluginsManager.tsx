import React, { useCallback, useEffect, useState } from "react";
import { FolderOpen, Plus, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { dockBridge, type DockPluginState } from "../../bridge/dockBridge";

interface DockPluginsManagerProps {
  isTurkish?: boolean;
}

export const DockPluginsManager: React.FC<DockPluginsManagerProps> = ({
  isTurkish = false,
}) => {
  const [plugins, setPlugins] = useState<DockPluginState[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = await dockBridge.listDockPlugins();
      setPlugins(list);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (tpl: "ollama-models" | "local-dev-ping") => {
    setBusy(true);
    try {
      const next = await dockBridge.createSamplePlugin(tpl);
      setPlugins(next);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    setBusy(true);
    try {
      const next = await dockBridge.deleteDockPlugin(id);
      setPlugins(next);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="vstudio-section">
      <div className="vstudio-section-head">
        <span className="vstudio-group-label">
          <Sparkles size={12} />{" "}
          {isTurkish
            ? `Özel Yerel Plugin'ler (${plugins.length})`
            : `Custom Local Dock Plugins (${plugins.length})`}
        </span>
        <div className="vstudio-inline-ctrls">
          <button
            type="button"
            className="vstudio-choice-pill"
            disabled={busy}
            onClick={() => void handleCreate("ollama-models")}
          >
            <Plus size={11} /> Ollama Models Pill
          </button>
          <button
            type="button"
            className="vstudio-choice-pill"
            disabled={busy}
            onClick={() => void handleCreate("local-dev-ping")}
          >
            <Plus size={11} /> Dev :5173 Ping
          </button>
          <button
            type="button"
            className="vstudio-choice-pill"
            onClick={() => void dockBridge.openPluginsFolder()}
          >
            <FolderOpen size={11} /> {isTurkish ? "Klasör" : "Folder"}
          </button>
          <button
            type="button"
            className="vstudio-choice-pill"
            disabled={busy}
            onClick={() => void load()}
            title="Refresh"
          >
            <RefreshCw size={11} />
          </button>
        </div>
      </div>

      <div className="vstudio-card-group">
        {plugins.length === 0 ? (
          <div className="vstudio-empty">
            {isTurkish
              ? "Henüz özel plugin yok. Yukarıdan örnek ekleyin veya Claude/Codex ajanına %APPDATA%\\veliq\\plugins\\<ad>\\plugin.json yazdırın — Dock'ta canlı görünür."
              : "No custom plugins yet. Add a starter pill above or let Claude/Codex drop a plugin.json inside %APPDATA%\\veliq\\plugins\\<id>\\ — it renders live on your Dock."}
          </div>
        ) : (
          plugins.map((p) => (
            <div key={p.id} className="vstudio-row-item">
              <div className="vstudio-row-copy">
                <strong>
                  <span
                    className="vstudio-plugin-swatch"
                    style={{ background: p.accent }}
                  />
                  {p.name}{" "}
                  <span className="vstudio-muted-tag">{p.badge}</span>
                </strong>
                <small>
                  {p.subtext || p.pollUrl || p.folder}
                </small>
              </div>
              <button
                type="button"
                className="vstudio-mini-btn is-danger"
                disabled={busy}
                onClick={() => void handleDelete(p.id)}
                title={isTurkish ? "Sil" : "Remove"}
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
