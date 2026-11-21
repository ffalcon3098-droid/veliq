import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  BatteryCharging,
  Bluetooth,
  Monitor,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Sun,
  Volume1,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  Zap,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import type { MediaSnapshot, SystemMetrics } from "../../types/dock";

interface IosVerticalSliderProps {
  label: string;
  value: number;
  disabled?: boolean;
  muted?: boolean;
  accentKind: "brightness" | "volume";
  statusNote?: string;
  onChange: (next: number) => void;
  onIconClick?: () => void;
  renderIcon: (value: number, dragging: boolean) => React.ReactNode;
}

const IosVerticalSlider: React.FC<IosVerticalSliderProps> = ({
  label,
  value,
  disabled = false,
  muted = false,
  accentKind,
  statusNote,
  onChange,
  onIconClick,
  renderIcon,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [edgeStretch, setEdgeStretch] = useState<"none" | "top" | "bottom">("none");

  const computeValue = useCallback((clientY: number) => {
    const el = trackRef.current;
    if (!el) return value;
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0) return value;
    const raw = ((rect.bottom - clientY) / rect.height) * 100;
    if (raw > 103) setEdgeStretch("top");
    else if (raw < -3) setEdgeStretch("bottom");
    else setEdgeStretch("none");
    return Math.round(Math.max(0, Math.min(100, raw)));
  }, [value]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    // Let dedicated bottom icon button handle its own tap (e.g. Mute toggle).
    if ((e.target as HTMLElement).closest(".cc-slider-icon-btn")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    onChange(computeValue(e.clientY));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || disabled) return;
    onChange(computeValue(e.clientY));
  };

  const handlePointerEnd = () => {
    setDragging(false);
    setEdgeStretch("none");
  };

  const displayPct = muted ? 0 : Math.max(0, Math.min(100, value));

  return (
    <div className="cc-slider-col">
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={displayPct}
        className={`cc-slider-capsule is-${accentKind} ${
          dragging ? "is-dragging" : ""
        } ${edgeStretch !== "none" ? `is-stretch-${edgeStretch}` : ""} ${
          disabled ? "is-disabled" : ""
        }`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onWheel={(e) => {
          if (disabled) return;
          e.preventDefault();
          const delta = e.deltaY < 0 ? 5 : -5;
          onChange(Math.max(0, Math.min(100, displayPct + delta)));
        }}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === "ArrowUp" || e.key === "ArrowRight") {
            e.preventDefault();
            onChange(Math.min(100, displayPct + 5));
          } else if (e.key === "ArrowDown" || e.key === "ArrowLeft") {
            e.preventDefault();
            onChange(Math.max(0, displayPct - 5));
          }
        }}
      >
        <div
          className="cc-slider-fill"
          style={{ height: `${displayPct}%` }}
        />
        <span className="cc-slider-pct">
          {muted ? "Mute" : `${displayPct}%`}
        </span>
        {onIconClick ? (
          <button
            type="button"
            className={`cc-slider-icon-btn ${displayPct > 24 ? "is-lit" : ""}`}
            onClick={(e) => {
              e.stopPropagation();
              onIconClick();
            }}
            title={muted ? "Unmute" : "Mute"}
            aria-label={muted ? "Unmute" : "Mute"}
          >
            {renderIcon(displayPct, dragging)}
          </button>
        ) : (
          <span className={`cc-slider-icon-btn is-passive ${displayPct > 24 ? "is-lit" : ""}`}>
            {renderIcon(displayPct, dragging)}
          </span>
        )}
      </div>
      <span className="cc-slider-label">
        {label}
        {statusNote ? <small>{statusNote}</small> : null}
      </span>
    </div>
  );
};

interface IosControlCenterProps {
  system: SystemMetrics;
  media: MediaSnapshot;
  vibeActive: boolean;
  onToggleDeepVibe: () => void;
  onMediaAction: (action: "play_pause" | "next" | "prev") => void;
}

export const IosControlCenter: React.FC<IosControlCenterProps> = ({
  system,
  media,
  vibeActive,
  onToggleDeepVibe,
  onMediaAction,
}) => {
  const [volume, setVolume] = useState<number>(system.volumePercent ?? 75);
  const [muted, setMuted] = useState<boolean>(system.isMuted ?? false);
  const [brightness, setBrightness] = useState<number>(system.brightnessPercent ?? 80);
  const [brightnessSupported, setBrightnessSupported] = useState<boolean>(
    system.brightnessSupported ?? true
  );
  const [wifiOn, setWifiOn] = useState<boolean>(system.wifiConnected);
  const [wifiSsid, setWifiSsid] = useState<string | null | undefined>(system.wifiSsid);
  const [btOn, setBtOn] = useState<boolean>(system.bluetoothEnabled);
  const [feedback, setFeedback] = useState<string | null>(null);

  const volTimerRef = useRef<number | null>(null);
  const briTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    dockBridge
      .getQuickControlsState()
      .then((qc) => {
        if (!alive) return;
        setVolume(qc.volumePercent);
        setMuted(qc.isMuted);
        setBrightness(qc.brightnessPercent);
        setBrightnessSupported(qc.brightnessSupported);
        setWifiOn(qc.wifiConnected);
        setWifiSsid(qc.wifiSsid);
        setBtOn(qc.bluetoothEnabled);
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (volTimerRef.current !== null) window.clearTimeout(volTimerRef.current);
      if (briTimerRef.current !== null) window.clearTimeout(briTimerRef.current);
    };
  }, []);

  const showNotice = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback((curr) => (curr === msg ? null : curr)), 2600);
  };

  const handleVolumeChange = (next: number) => {
    setVolume(next);
    setMuted(next === 0);
    if (volTimerRef.current !== null) window.clearTimeout(volTimerRef.current);
    volTimerRef.current = window.setTimeout(() => {
      dockBridge.setSystemVolume(next).catch(() => {});
    }, 35);
  };

  const handleToggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    dockBridge.setSystemMuted(nextMuted).catch(() => {});
  };

  const handleBrightnessChange = (next: number) => {
    setBrightness(next);
    if (briTimerRef.current !== null) window.clearTimeout(briTimerRef.current);
    briTimerRef.current = window.setTimeout(() => {
      dockBridge.setDisplayBrightness(next).catch(() => {});
    }, 45);
  };

  const handleRadioToggle = async (kind: "wifi" | "bluetooth") => {
    const prev = kind === "wifi" ? wifiOn : btOn;
    const next = !prev;
    if (kind === "wifi") setWifiOn(next);
    else setBtOn(next);
    try {
      await dockBridge.toggleSystemRadio(kind, next);
      if (kind === "wifi" && !next) setWifiSsid(null);
    } catch (err) {
      if (kind === "wifi") setWifiOn(prev);
      else setBtOn(prev);
      showNotice(
        err instanceof Error
          ? err.message
          : `Right-click to open Windows ${kind} settings.`
      );
    }
  };

  return (
    <div className="popover-body cc-grid">
      <div className="cc-top-row">
        <div className="cc-conn-card">
          <div className="cc-orb-grid">
            <button
              type="button"
              className={`cc-orb-btn is-blue ${wifiOn ? "is-on" : ""}`}
              onClick={() => void handleRadioToggle("wifi")}
              onContextMenu={(e) => {
                e.preventDefault();
                void dockBridge.openWindowsQuickPanel("wifi");
              }}
              title={wifiOn ? `Wi-Fi: ${wifiSsid ?? "Connected"} (Right-click: Settings)` : "Wi-Fi Off (Right-click: Settings)"}
              aria-label="Toggle Wi-Fi"
              aria-pressed={wifiOn}
            >
              {wifiOn ? <Wifi size={16} /> : <WifiOff size={16} />}
            </button>

            <button
              type="button"
              className={`cc-orb-btn is-blue ${btOn ? "is-on" : ""}`}
              onClick={() => void handleRadioToggle("bluetooth")}
              onContextMenu={(e) => {
                e.preventDefault();
                void dockBridge.openWindowsQuickPanel("bluetooth");
              }}
              title={btOn ? "Bluetooth On (Right-click: Settings)" : "Bluetooth Off (Right-click: Settings)"}
              aria-label="Toggle Bluetooth"
              aria-pressed={btOn}
            >
              <Bluetooth size={16} />
            </button>

            <button
              type="button"
              className={`cc-orb-btn is-amber ${vibeActive ? "is-on" : ""}`}
              onClick={onToggleDeepVibe}
              title={vibeActive ? "Stop Deep Vibe Focus" : "Start Deep Vibe Focus"}
              aria-label="Toggle Focus Flow"
              aria-pressed={vibeActive}
            >
              <Sparkles size={15} />
            </button>

            <button
              type="button"
              className={`cc-orb-btn is-green ${system.isCharging ? "is-on" : ""}`}
              onClick={() => void dockBridge.openWindowsQuickPanel("power")}
              title={
                system.batteryPercent !== null
                  ? `Battery ${system.batteryPercent}% · Open Power Settings`
                  : "Power & Sleep Settings"
              }
              aria-label="Open Power Settings"
            >
              {system.isCharging ? (
                <BatteryCharging size={15} />
              ) : system.isLaptop ? (
                <Zap size={15} />
              ) : (
                <Monitor size={15} />
              )}
            </button>
          </div>
          <span className="cc-conn-meta">
            {wifiOn ? wifiSsid ?? "Wi-Fi On" : "Wi-Fi Off"} · {btOn ? "BT On" : "BT Off"}
          </span>
        </div>

        <div className="cc-media-card">
          <div className="cc-media-head">
            <span className={`cc-media-eq ${media.playing ? "is-playing" : ""}`} aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            <span className="cc-media-tag">
              {media.playing ? "Playing" : media.active ? "Paused" : "Media"}
            </span>
          </div>
          <div className="cc-media-meta">
            <strong>{media.title || "No Active Media"}</strong>
            <span>{media.artist || "Windows Media"}</span>
          </div>
          <div className="cc-media-actions">
            <button
              type="button"
              className="cc-media-btn"
              onClick={() => onMediaAction("prev")}
              aria-label="Previous Track"
            >
              <SkipBack size={13} />
            </button>
            <button
              type="button"
              className="cc-media-btn is-primary"
              onClick={() => onMediaAction("play_pause")}
              aria-label={media.playing ? "Pause" : "Play"}
            >
              {media.playing ? <Pause size={14} /> : <Play size={14} />}
            </button>
            <button
              type="button"
              className="cc-media-btn"
              onClick={() => onMediaAction("next")}
              aria-label="Next Track"
            >
              <SkipForward size={13} />
            </button>
          </div>
        </div>
      </div>

      <div className="cc-sliders-row">
        <IosVerticalSlider
          label="Brightness"
          accentKind="brightness"
          value={brightness}
          disabled={!brightnessSupported}
          statusNote={!brightnessSupported ? "DDC off" : undefined}
          onChange={handleBrightnessChange}
          renderIcon={(val) => (
            <Sun
              size={18}
              style={{
                transform: `rotate(${Math.round(val * 1.8)}deg) scale(${(
                  0.88 +
                  val * 0.002
                ).toFixed(3)})`,
              }}
            />
          )}
        />

        <IosVerticalSlider
          label="Sound"
          accentKind="volume"
          value={volume}
          muted={muted}
          statusNote={muted ? "Muted" : undefined}
          onChange={handleVolumeChange}
          onIconClick={handleToggleMute}
          renderIcon={(val) =>
            muted || val === 0 ? (
              <VolumeX size={18} />
            ) : val < 50 ? (
              <Volume1 size={18} />
            ) : (
              <Volume2 size={18} />
            )
          }
        />
      </div>

      {feedback && <span className="cc-feedback-banner">{feedback}</span>}

      <div className="cc-bottom-bar">
        <button
          type="button"
          className={`settings-btn ${muted ? "is-selected" : ""}`}
          onClick={handleToggleMute}
        >
          {muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
          <span>{muted ? "Unmute" : "Mute"}</span>
        </button>

        <button
          type="button"
          className="settings-btn"
          onClick={() => void dockBridge.openWindowsQuickPanel("sound")}
        >
          <span>Output</span>
        </button>

        <button
          type="button"
          className="settings-btn"
          onClick={() => void dockBridge.openShellView("quick-settings")}
          title="Open Windows Quick Settings"
        >
          <Sliders size={12} />
          <span>Win Quick</span>
        </button>
      </div>
    </div>
  );
};
