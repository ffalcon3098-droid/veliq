import React, { useCallback, useEffect, useState } from "react";
import {
  ExternalLink,
  Mic,
  MicOff,
  RefreshCw,
  Sliders,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import { useI18n } from "../../i18n/useI18n";
import type { AudioMixerSnapshot } from "../../types/dock";
import "../VeliqOS/veliq-os.css";

interface AudioMixerPopoverProps {
  onClose: () => void;
}

export const AudioMixerPopover: React.FC<AudioMixerPopoverProps> = ({ onClose }) => {
  const { locale } = useI18n();
  const isTr = locale.startsWith("tr");
  const [snap, setSnap] = useState<AudioMixerSnapshot | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await dockBridge.getAudioMixerSnapshot();
      setSnap(next);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 2500);
    return () => window.clearInterval(id);
  }, [load]);

  const masterVol = snap?.masterVolume ?? 50;
  const masterMuted = Boolean(snap?.masterMuted);
  const micMuted = Boolean(snap?.micMuted);

  return (
    <div className="sm-shell sm-shell-pro aud-shell">
      <div className="sm-head sm-head-pro">
        <span className="sm-title">
          <Sliders size={14} style={{ color: "var(--q-accent)" }} />
          <span>{isTr ? "Ses Mikseri" : "Audio Mixer"}</span>
        </span>
        <div className="sm-head-actions">
          <button
            type="button"
            className="sm-icon-btn"
            onClick={() => void load()}
            title={isTr ? "Yenile" : "Refresh"}
          >
            <RefreshCw size={12} />
          </button>
          <button
            type="button"
            className="sm-icon-btn"
            onClick={() => {
              void dockBridge.launchInstalledApp("ms-settings:sound").catch(() => {});
              onClose();
            }}
            title={isTr ? "Çıkış Cihazı & Windows Ses Ayarları" : "Output Devices & Windows Sound"}
          >
            <ExternalLink size={12} />
          </button>
          <button
            type="button"
            className="sm-icon-btn"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* Master Output + Microphone Card */}
      <div className="aud-master-card">
        <div className="aud-row">
          <button
            type="button"
            className={`aud-mute-btn ${masterMuted ? "is-muted" : ""}`}
            onClick={() => {
              const next = !masterMuted;
              setSnap((prev) => (prev ? { ...prev, masterMuted: next } : prev));
              void dockBridge.setSystemMuted(next).then(() => load()).catch(() => {});
            }}
            title={masterMuted ? (isTr ? "Sesi Aç" : "Unmute") : isTr ? "Sessize Al" : "Mute"}
          >
            {masterMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
          <div className="aud-slider-col">
            <div className="aud-slider-top">
              <strong>{isTr ? "Ana Çıkış" : "Master Output"}</strong>
              <span>{masterMuted ? "MUTED" : `${masterVol}%`}</span>
            </div>
            <input
              type="range"
              className="aud-slider"
              min={0}
              max={100}
              value={masterMuted ? 0 : masterVol}
              onChange={(e) => {
                const v = Number(e.target.value);
                setSnap((prev) => (prev ? { ...prev, masterVolume: v, masterMuted: v === 0 } : prev));
                void dockBridge.setSystemVolume(v).catch(() => {});
              }}
            />
          </div>
        </div>

        <div className="aud-mic-row">
          <span className="aud-mic-label">
            {micMuted ? <MicOff size={13} /> : <Mic size={13} />}
            <span>
              {isTr ? "Mikrofon" : "Microphone"}
              {!snap?.micAvailable && ` (${isTr ? "Yok" : "None"})`}
            </span>
          </span>
          <button
            type="button"
            className={`sm-pill-btn ${micMuted ? "is-paused" : "is-live"}`}
            disabled={!snap?.micAvailable}
            onClick={() => {
              const next = !micMuted;
              setSnap((prev) => (prev ? { ...prev, micMuted: next } : prev));
              void dockBridge
                .setMicMute(next)
                .then(setSnap)
                .catch(() => {});
            }}
          >
            {micMuted ? <MicOff size={11} /> : <Mic size={11} />}
            <span>{micMuted ? (isTr ? "Kapalı" : "Muted") : isTr ? "Açık" : "Live"}</span>
          </button>
        </div>
      </div>

      {notice && <div className="sm-kill-notice">{notice}</div>}

      {/* Per-App Audio Sessions */}
      <div className="aud-section-lbl">
        <span>{isTr ? "Uygulama Sesleri" : "Application Streams"}</span>
        <span>{snap?.sessions.length ?? 0}</span>
      </div>

      <div className="aud-sessions">
        {!snap ? (
          <div className="sm-proc-empty">{isTr ? "Ses akışları okunuyor..." : "Reading audio streams..."}</div>
        ) : snap.sessions.length === 0 ? (
          <div className="sm-proc-empty">
            {isTr
              ? "Şu an ses çalan uygulama yok."
              : "No active application audio streams."}
          </div>
        ) : (
          snap.sessions.map((s) => (
            <div key={s.pid} className="aud-app-card">
              <button
                type="button"
                className={`aud-mute-btn ${s.muted ? "is-muted" : ""}`}
                onClick={() => {
                  const next = !s.muted;
                  setSnap((prev) =>
                    prev
                      ? {
                          ...prev,
                          sessions: prev.sessions.map((x) =>
                            x.pid === s.pid ? { ...x, muted: next } : x
                          ),
                        }
                      : prev
                  );
                  void dockBridge
                    .setAppAudioMute(s.pid, next)
                    .then(setSnap)
                    .catch(() => {});
                }}
              >
                {s.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
              </button>
              <div className="aud-slider-col">
                <div className="aud-slider-top">
                  <strong>
                    {s.appName}
                    {s.isActive && <i className="aud-live-dot" aria-hidden="true" />}
                  </strong>
                  <span>{s.muted ? "MUTED" : `${s.volumePercent}%`}</span>
                </div>
                <input
                  type="range"
                  className="aud-slider"
                  min={0}
                  max={100}
                  value={s.muted ? 0 : s.volumePercent}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setSnap((prev) =>
                      prev
                        ? {
                            ...prev,
                            sessions: prev.sessions.map((x) =>
                              x.pid === s.pid ? { ...x, volumePercent: v, muted: v === 0 } : x
                            ),
                          }
                        : prev
                    );
                    void dockBridge
                      .setAppAudioVolume(s.pid, v)
                      .then(setSnap)
                      .catch(() => {});
                  }}
                />
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
