import React from "react";
import {
  Blocks,
  Cpu,
  ExternalLink,
  HardDrive,
  Play,
  Power,
  RefreshCw,
  RotateCw,
  Square,
  Zap,
} from "lucide-react";
import {
  dockBridge,
  type EcosystemAppStatus,
  type InstalledLocalModel,
  type LocalAiStatusSnapshot,
} from "../../bridge/dockBridge";

interface PicoEngineTabProps {
  status: LocalAiStatusSnapshot | null;
  models: InstalledLocalModel[];
  ecosystemApps?: EcosystemAppStatus[];
  busyKey: string | null;
  onControl: (
    service: "picocode" | "picodocs" | "picovoice" | "all",
    action: "start" | "stop" | "restart"
  ) => void;
  onSwitchModel: (modelId: string) => void;
  onControlEcosystem?: (appId: string, action: "start" | "stop") => void;
  onRefresh: () => void;
}

export const PicoEngineTab: React.FC<PicoEngineTabProps> = React.memo(
  ({
    status,
    models,
    ecosystemApps = [],
    busyKey,
    onControl,
    onSwitchModel,
    onControlEcosystem,
    onRefresh,
  }) => {
    const services: Array<{
      key: "picocode" | "picodocs" | "picovoice";
      label: string;
      port: string;
      role: string;
      hasWebUi: boolean;
      state?: { online: boolean; detail: string; url: string };
    }> = [
      {
        key: "picocode",
        label: "PicoCode",
        port: ":8080",
        role: "Local LLM (llama-server Vulkan)",
        hasWebUi: false,
        state: status?.picocode,
      },
      {
        key: "picodocs",
        label: "PicoDocs",
        port: ":7890",
        role: "Offline PDF/DOCX RAG Vault",
        hasWebUi: true,
        state: status?.picodocs,
      },
      {
        key: "picovoice",
        label: "PicoVoice",
        port: ":7880",
        role: "Whisper STT + Turkish Piper TTS",
        hasWebUi: true,
        state: status?.picovoice,
      },
    ];

    const anyOnline = Boolean(
      status?.picocode.online || status?.picodocs.online || status?.picovoice.online
    );
    const allOnline = Boolean(
      status?.picocode.online && status?.picodocs.online && status?.picovoice.online
    );
    const isGlobalBusy = busyKey !== null;

    return (
      <div className="pico-pane pico-engine-pane">
        {/* Global Power Controls */}
        <div className="pico-engine-toolbar">
          <button
            type="button"
            className="pico-engine-power-btn is-wake"
            disabled={isGlobalBusy || allOnline}
            onClick={() => onControl("all", "start")}
            title="Start all local Pico services"
          >
            <Zap size={11} />
            <span>{busyKey === "all:start" ? "Waking..." : "Wake All"}</span>
          </button>
          <button
            type="button"
            className="pico-engine-power-btn is-sleep"
            disabled={isGlobalBusy || !anyOnline}
            onClick={() => onControl("all", "stop")}
            title="Stop all local services to free RAM & VRAM"
          >
            <Power size={11} />
            <span>{busyKey === "all:stop" ? "Stopping..." : "Sleep All (Free RAM)"}</span>
          </button>
          <button
            type="button"
            className="settings-icon-btn"
            disabled={isGlobalBusy}
            onClick={onRefresh}
            title="Refresh service & model telemetry"
          >
            <RefreshCw size={11} />
          </button>
        </div>

        {/* Service Cards */}
        <div className="pico-engine-section">
          <div className="pico-section-head">
            <Cpu size={11} />
            <span>Local Services</span>
          </div>
          <div className="pico-engine-list">
            {services.map((svc) => {
              const online = Boolean(svc.state?.online);
              const starting = busyKey === `${svc.key}:start` || busyKey === "all:start";
              const stopping = busyKey === `${svc.key}:stop` || busyKey === "all:stop";
              const restarting = busyKey === `${svc.key}:restart`;
              return (
                <div
                  key={svc.key}
                  className={`pico-engine-card ${online ? "is-online" : "is-offline"}`}
                >
                  <div className="pico-engine-card-main">
                    <div className="pico-engine-card-title">
                      <span className="assist-service-dot" aria-hidden="true" />
                      <strong>{svc.label}</strong>
                      <code className="pico-port-tag">{svc.port}</code>
                    </div>
                    <div className="pico-engine-card-sub">
                      {starting
                        ? "Starting..."
                        : stopping
                        ? "Stopping..."
                        : restarting
                        ? "Restarting..."
                        : online
                        ? svc.state?.detail || "online"
                        : svc.role}
                    </div>
                  </div>
                  <div className="pico-engine-card-actions">
                    {online ? (
                      <>
                        {svc.hasWebUi && svc.state?.url && (
                          <button
                            type="button"
                            className="pico-mini-act"
                            onClick={() => void dockBridge.launchApp(svc.state!.url)}
                            title={`Open ${svc.label} Web UI`}
                          >
                            <ExternalLink size={10.5} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="pico-mini-act"
                          disabled={isGlobalBusy}
                          onClick={() => onControl(svc.key, "restart")}
                          title={`Restart ${svc.label}`}
                        >
                          <RotateCw size={10.5} />
                        </button>
                        <button
                          type="button"
                          className="pico-mini-act is-danger"
                          disabled={isGlobalBusy}
                          onClick={() => onControl(svc.key, "stop")}
                          title={`Stop ${svc.label} (Free RAM)`}
                        >
                          <Square size={9.5} />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="pico-mini-start"
                        disabled={isGlobalBusy}
                        onClick={() => onControl(svc.key, "start")}
                      >
                        <Play size={10} />
                        <span>{starting ? "..." : "Start"}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Installed Local Models — 1-Click Fast Hot-Swap */}
        <div className="pico-engine-section">
          <div className="pico-section-head">
            <HardDrive size={11} />
            <span>Installed GGUF Models</span>
            <span className="pico-section-hint">~3s fast-swap</span>
          </div>
          {models.length === 0 ? (
            <div className="pico-empty-hint">
              No local GGUF models detected in PicoCode/models.
            </div>
          ) : (
            <div className="pico-model-list">
              {models.map((m) => {
                const switching = busyKey === `model:${m.id}`;
                return (
                  <div
                    key={m.id}
                    className={`pico-model-row ${m.active ? "is-active" : ""} ${
                      !m.installed ? "is-missing" : ""
                    }`}
                  >
                    <div className="pico-model-info">
                      <div className="pico-model-name">
                        <strong>{m.label}</strong>
                        <span className="pico-arch-tag">{m.arch}</span>
                      </div>
                      <span className="pico-model-meta">
                        {m.installed ? `${m.sizeGb.toFixed(1)} GB · mmap` : "Not downloaded"}
                      </span>
                    </div>
                    <div className="pico-model-action">
                      {m.active ? (
                        <span className="pico-active-badge">Active</span>
                      ) : m.installed ? (
                        <button
                          type="button"
                          className="pico-mini-start"
                          disabled={isGlobalBusy}
                          onClick={() => onSwitchModel(m.id)}
                          title={`Hot-swap PicoCode to ${m.label}`}
                        >
                          <Zap size={10} />
                          <span>{switching ? "Loading..." : "Use"}</span>
                        </button>
                      ) : (
                        <span className="pico-missing-badge">Missing</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Optional Veliq × Pico Ecosystem Modules (PicoStudio IDE, localVid, PicoCode) */}
        {ecosystemApps.length > 0 && (
          <div className="pico-engine-section">
            <div className="pico-section-head">
              <Blocks size={11} />
              <span>Optional Ecosystem Apps</span>
            </div>
            <div className="pico-engine-list">
              {ecosystemApps.map((app) => {
                const starting = busyKey === `eco:${app.id}:start`;
                const stopping = busyKey === `eco:${app.id}:stop`;
                return (
                  <div
                    key={app.id}
                    className={`pico-engine-card ${app.online ? "is-online" : "is-offline"}`}
                  >
                    <div className="pico-engine-card-main">
                      <div className="pico-engine-card-title">
                        <span className="assist-service-dot" aria-hidden="true" />
                        <strong>{app.name}</strong>
                        <code className="pico-port-tag">:{app.port}</code>
                      </div>
                      <div className="pico-engine-card-sub">
                        {starting
                          ? "Launching..."
                          : stopping
                          ? "Stopping..."
                          : `${app.tagline} · ${app.detail}`}
                      </div>
                    </div>
                    <div className="pico-engine-card-actions">
                      {app.online ? (
                        <>
                          {app.id !== "picocode" && (
                            <button
                              type="button"
                              className="pico-mini-start"
                              onClick={() => void dockBridge.launchApp(app.url)}
                              title={`Open ${app.name} in browser`}
                            >
                              <ExternalLink size={10} />
                              <span>Open</span>
                            </button>
                          )}
                          <button
                            type="button"
                            className="pico-mini-act is-danger"
                            disabled={isGlobalBusy}
                            onClick={() => onControlEcosystem?.(app.id, "stop")}
                            title={`Stop ${app.name}`}
                          >
                            <Square size={9.5} />
                          </button>
                        </>
                      ) : app.installed ? (
                        <button
                          type="button"
                          className="pico-mini-start"
                          disabled={isGlobalBusy}
                          onClick={() => onControlEcosystem?.(app.id, "start")}
                          title={`Start ${app.name} locally`}
                        >
                          <Play size={10} />
                          <span>{starting ? "..." : "Launch"}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="pico-mini-act"
                          onClick={() => void dockBridge.launchApp(app.repoUrl)}
                          title={`Get ${app.name} on GitHub (optional)`}
                        >
                          <ExternalLink size={10} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }
);
