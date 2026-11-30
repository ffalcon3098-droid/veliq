import React, { useCallback, useEffect, useState } from "react";
import {
  Blocks,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  FolderOpen,
  HardDrive,
  Play,
  Power,
  RefreshCw,
  Sparkles,
  Square,
  Zap,
} from "lucide-react";
import {
  dockBridge,
  type EcosystemAppStatus,
  type InstalledLocalModel,
  type LocalAiSetupSnapshot,
  type LocalAiStatusSnapshot,
} from "../../bridge/dockBridge";

const RECOMMENDED_OLLAMA_MODELS: ReadonlyArray<{
  tag: string;
  label: string;
  size: string;
  bestFor: string;
}> = [
  { tag: "qwen2.5-coder:7b", label: "Qwen 2.5 Coder 7B", size: "4.7 GB", bestFor: "Coding, git diffs & flows" },
  { tag: "llama3.2:3b", label: "Llama 3.2 3B", size: "2.0 GB", bestFor: "Ultra-fast laptops / low RAM" },
  { tag: "gemma3:4b", label: "Gemma 3 4B", size: "3.3 GB", bestFor: "Balanced daily chat & TR/EN" },
  { tag: "qwen3:8b", label: "Qwen 3 8B", size: "5.2 GB", bestFor: "Deep reasoning & summaries" },
];

export const LocalAiSettingsTab: React.FC = () => {
  const [setup, setSetup] = useState<LocalAiSetupSnapshot | null>(null);
  const [status, setStatus] = useState<LocalAiStatusSnapshot | null>(null);
  const [ggufModels, setGgufModels] = useState<InstalledLocalModel[]>([]);
  const [ecosystem, setEcosystem] = useState<EcosystemAppStatus[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [installLog, setInstallLog] = useState<{ target: string; line: string; ok: boolean } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [s, st, mods, eco] = await Promise.all([
        dockBridge.localAiSetupStatus(),
        dockBridge.localAiStatus(),
        dockBridge.localAiModels(),
        dockBridge.localAiEcosystemStatus(),
      ]);
      setSetup(s);
      setStatus(st);
      setGgufModels(mods);
      setEcosystem(eco);
    } catch (err) {
      setInstallLog({ target: "refresh", line: String(err), ok: false });
    }
  }, []);

  useEffect(() => {
    void refresh();
    let unlisten: (() => void) | null = null;
    void dockBridge
      .onLocalAiInstallProgress((payload) => {
        setInstallLog({ target: payload.target, line: payload.line, ok: payload.ok });
        if (payload.done) {
          setBusyKey(null);
          void refresh();
        }
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      if (unlisten) unlisten();
    };
  }, [refresh]);

  const runInstall = async (target: string) => {
    setBusyKey(`install:${target}`);
    setInstallLog({ target, line: `Starting ${target}...`, ok: true });
    try {
      const msg = await dockBridge.localAiInstallTarget(target);
      setInstallLog({ target, line: msg, ok: true });
      await refresh();
    } catch (err) {
      setInstallLog({ target, line: String(err), ok: false });
    } finally {
      setBusyKey(null);
    }
  };

  const controlService = async (
    service: "picocode" | "picodocs" | "picovoice" | "all",
    action: "start" | "stop" | "restart"
  ) => {
    setBusyKey(`${service}:${action}`);
    try {
      const next = await dockBridge.localAiControl(service, action);
      setStatus(next);
      await refresh();
    } catch (err) {
      setInstallLog({ target: service, line: String(err), ok: false });
    } finally {
      setBusyKey(null);
    }
  };

  const switchGguf = async (modelId: string) => {
    setBusyKey(`gguf:${modelId}`);
    try {
      await dockBridge.localAiSwitchModel(modelId);
      await refresh();
    } catch (err) {
      setInstallLog({ target: modelId, line: String(err), ok: false });
    } finally {
      setBusyKey(null);
    }
  };

  const controlEco = async (appId: string, action: "start" | "stop") => {
    setBusyKey(`eco:${appId}:${action}`);
    try {
      const next = await dockBridge.localAiEcosystemControl(appId, action);
      setEcosystem(next);
    } catch (err) {
      setInstallLog({ target: appId, line: String(err), ok: false });
    } finally {
      setBusyKey(null);
    }
  };

  const anyOnline = Boolean(
    status?.picocode.online || status?.picodocs.online || status?.picovoice.online || setup?.ollamaOnline || setup?.lmstudioOnline
  );

  return (
    <div className="vstudio-local-ai">
      {/* Active Runtime Status Banner */}
      <div className="vstudio-card vstudio-ai-banner">
        <div className="vstudio-ai-banner-main">
          <div className="vstudio-ai-banner-title">
            <span className={`vstudio-dot ${setup && setup.activeBackend !== "offline" ? "is-ok" : "is-warn"}`} />
            <strong>
              {setup?.activeBackend === "picocode"
                ? "PicoCode Vulkan Engine (:8080)"
                : setup?.activeBackend === "ollama"
                  ? "Ollama Local Runtime (:11434)"
                  : setup?.activeBackend === "lmstudio"
                    ? "LM Studio Local Server (:1234)"
                    : "No Active Local AI Runtime"}
            </strong>
          </div>
          <p className="vstudio-muted-line">
            {setup?.activeModel
              ? `Active model: ${setup.activeModel} · Auto-detected locally (0 bytes to cloud)`
              : "Auto-detects PicoCode (:8080) → Ollama (:11434) → LM Studio (:1234). Install Ollama or pull a model below in 1 click."}
          </p>
        </div>
        <div className="vstudio-ai-banner-actions">
          <button
            type="button"
            className="settings-btn is-selected"
            disabled={busyKey !== null}
            onClick={() => void controlService("all", "start")}
          >
            <Zap size={12} /> Wake All
          </button>
          <button
            type="button"
            className="settings-btn"
            disabled={busyKey !== null || !anyOnline}
            onClick={() => void controlService("all", "stop")}
          >
            <Power size={12} /> Sleep (Free VRAM)
          </button>
          <button
            type="button"
            className="settings-btn"
            disabled={busyKey !== null}
            onClick={() => void refresh()}
            title="Refresh runtimes"
          >
            <RefreshCw size={12} />
          </button>
        </div>
      </div>

      {installLog && (
        <div className={`vstudio-install-toast ${installLog.ok ? "is-ok" : "is-err"}`}>
          <Sparkles size={12} />
          <code>{installLog.line}</code>
        </div>
      )}

      {/* 1-Click Ollama & Model Downloader */}
      <div className="vstudio-card">
        <div className="vstudio-ai-section-head">
          <div>
            <h3>
              <Download size={14} /> 1-Click Local Model Setup (Ollama)
            </h3>
            <p className="vstudio-muted-line">
              Works out-of-the-box for any Windows machine—no manual config needed.
            </p>
          </div>
          <div className="vstudio-ai-head-right">
            {!setup?.ollamaInstalled ? (
              <button
                type="button"
                className="settings-btn is-selected"
                disabled={busyKey !== null || !setup?.wingetAvailable}
                onClick={() => void runInstall("ollama")}
              >
                <Download size={12} />
                {busyKey === "install:ollama" ? "Installing Ollama..." : "Install Ollama (winget)"}
              </button>
            ) : !setup.ollamaOnline ? (
              <button
                type="button"
                className="settings-btn is-selected"
                disabled={busyKey !== null}
                onClick={() => void runInstall("ollama-serve")}
              >
                <Play size={12} />
                {busyKey === "install:ollama-serve" ? "Starting..." : "Start Ollama (:11434)"}
              </button>
            ) : (
              <span className="vstudio-pill-ok">
                <CheckCircle2 size={12} /> Ollama Online ({setup.ollamaModels.length} models)
              </span>
            )}
          </div>
        </div>

        <div className="vstudio-model-grid">
          {RECOMMENDED_OLLAMA_MODELS.map((m) => {
            const installed = setup?.ollamaModels.some((n) => n === m.tag || n.startsWith(m.tag.split(":")[0])) ?? false;
            const pulling = busyKey === `install:ollama-model:${m.tag}`;
            return (
              <div key={m.tag} className={`vstudio-model-card ${installed ? "is-installed" : ""}`}>
                <div>
                  <strong>{m.label}</strong>
                  <small>{m.size} · {m.bestFor}</small>
                </div>
                {installed ? (
                  <span className="vstudio-pill-ok">
                    <CheckCircle2 size={11} /> Installed
                  </span>
                ) : (
                  <button
                    type="button"
                    className="settings-btn"
                    disabled={busyKey !== null || !setup?.ollamaInstalled}
                    onClick={() => void runInstall(`ollama-model:${m.tag}`)}
                    title={setup?.ollamaInstalled ? `ollama pull ${m.tag}` : "Install Ollama first"}
                  >
                    <Download size={11} />
                    {pulling ? "Downloading..." : "Download"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Installed PicoCode GGUF Hot-Swap (shown when detected) */}
      {ggufModels.length > 0 && (
        <div className="vstudio-card">
          <div className="vstudio-ai-section-head">
            <div>
              <h3>
                <HardDrive size={14} /> PicoCode Vulkan GGUF Models (~3s Hot-Swap)
              </h3>
              <p className="vstudio-muted-line">Direct local mmap models inside PicoCode/models.</p>
            </div>
          </div>
          <div className="vstudio-model-grid">
            {ggufModels.map((m) => (
              <div key={m.id} className={`vstudio-model-card ${m.active ? "is-installed" : ""}`}>
                <div>
                  <strong>{m.label}</strong>
                  <small>{m.installed ? `${m.sizeGb.toFixed(1)} GB · ${m.arch}` : "Not downloaded"}</small>
                </div>
                {m.active ? (
                  <span className="vstudio-pill-ok">Active</span>
                ) : m.installed ? (
                  <button
                    type="button"
                    className="settings-btn is-selected"
                    disabled={busyKey !== null}
                    onClick={() => void switchGguf(m.id)}
                  >
                    <Cpu size={11} /> {busyKey === `gguf:${m.id}` ? "Loading..." : "Use"}
                  </button>
                ) : (
                  <span className="vstudio-muted-tag">Missing</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Optional Open Ecosystem Apps (1-Click Clone / Launch / Stop) */}
      <div className="vstudio-card">
        <div className="vstudio-ai-section-head">
          <div>
            <h3>
              <Blocks size={14} /> Optional Local Ecosystem Apps
            </h3>
            <p className="vstudio-muted-line">
              100% optional. Installs cleanly into <code>{setup?.appsRoot || "Documents\\VELIQ\\Apps"}</code>.
            </p>
          </div>
          {setup?.appsRoot && (
            <button
              type="button"
              className="settings-btn"
              onClick={() => void dockBridge.openAutomationFolder(setup.appsRoot)}
            >
              <FolderOpen size={12} /> Apps Folder
            </button>
          )}
        </div>

        <div className="vstudio-eco-list">
          {ecosystem.map((app) => {
            const installing = busyKey === `install:ecosystem:${app.id}`;
            const starting = busyKey === `eco:${app.id}:start`;
            return (
              <div key={app.id} className="vstudio-eco-row">
                <div>
                  <div className="vstudio-ai-banner-title">
                    <span className={`vstudio-dot ${app.online ? "is-ok" : "is-muted"}`} />
                    <strong>{app.name}</strong>
                    <code className="pico-port-tag">:{app.port}</code>
                  </div>
                  <small className="vstudio-muted-line">
                    {app.tagline} · {app.detail}
                  </small>
                </div>
                <div className="vstudio-ai-banner-actions">
                  {app.online ? (
                    <>
                      {app.id !== "picocode" && (
                        <button
                          type="button"
                          className="settings-btn is-selected"
                          onClick={() => void dockBridge.launchApp(app.url)}
                        >
                          <ExternalLink size={11} /> Open
                        </button>
                      )}
                      <button
                        type="button"
                        className="settings-btn is-danger-subtle"
                        disabled={busyKey !== null}
                        onClick={() => void controlEco(app.id, "stop")}
                      >
                        <Square size={10} /> Stop
                      </button>
                    </>
                  ) : app.installed ? (
                    <button
                      type="button"
                      className="settings-btn is-selected"
                      disabled={busyKey !== null}
                      onClick={() => void controlEco(app.id, "start")}
                    >
                      <Play size={11} /> {starting ? "Launching..." : "Launch"}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="settings-btn is-selected"
                        disabled={busyKey !== null || !setup?.gitAvailable}
                        onClick={() => void runInstall(`ecosystem:${app.id}`)}
                        title={setup?.gitAvailable ? "Clone repo locally" : "Requires git"}
                      >
                        <Download size={11} /> {installing ? "Cloning..." : "Install"}
                      </button>
                      <button
                        type="button"
                        className="settings-btn"
                        onClick={() => void dockBridge.launchApp(app.repoUrl)}
                        title="Open GitHub repository"
                      >
                        <ExternalLink size={11} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
