import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  Battery,
  BatteryCharging,
  Bluetooth,
  Check,
  ChevronRight,
  Coffee,
  Gamepad2,
  Headphones,
  Keyboard,
  Laptop,
  Lock,
  Mic,
  MicOff,
  Monitor,
  Moon,
  Mouse,
  Pause,
  Play,
  RefreshCw,
  SkipBack,
  SkipForward,
  Sliders,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Unlock,
  Volume1,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  Zap,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import { useI18n } from "../../i18n/useI18n";
import type {
  AudioMixerSnapshot,
  BluetoothDetailsSnapshot,
  MediaSnapshot,
  PowerStatusSnapshot,
  SystemMetrics,
  WifiDetailsSnapshot,
} from "../../types/dock";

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

type ControlTab = "overview" | "wifi" | "bluetooth" | "audio";

function renderBtCategoryIcon(cat: string): React.ReactNode {
  switch (cat) {
    case "audio":
      return <Headphones size={13} />;
    case "keyboard":
      return <Keyboard size={13} />;
    case "mouse":
      return <Mouse size={13} />;
    case "gamepad":
      return <Gamepad2 size={13} />;
    case "phone":
      return <Smartphone size={13} />;
    case "computer":
      return <Laptop size={13} />;
    default:
      return <Bluetooth size={13} />;
  }
}

interface IosControlCenterProps {
  system: SystemMetrics;
  media: MediaSnapshot;
  vibeActive: boolean;
  onToggleDeepVibe: () => void;
  onMediaAction: (action: "play_pause" | "next" | "prev") => void;
  onOpenPower?: () => void;
}

export const IosControlCenter: React.FC<IosControlCenterProps> = ({
  system,
  media,
  vibeActive,
  onToggleDeepVibe,
  onMediaAction,
  onOpenPower,
}) => {
  const { lang } = useI18n();
  const isTr = lang === "tr";

  const [tab, setTab] = useState<ControlTab>("overview");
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

  const [wifiDetails, setWifiDetails] = useState<WifiDetailsSnapshot | null>(null);
  const [wifiLoading, setWifiLoading] = useState(false);
  const [joiningSsid, setJoiningSsid] = useState<string | null>(null);
  const [joinPassword, setJoinPassword] = useState("");
  const [wifiBusySsid, setWifiBusySsid] = useState<string | null>(null);

  const [btDetails, setBtDetails] = useState<BluetoothDetailsSnapshot | null>(null);
  const [btLoading, setBtLoading] = useState(false);
  const [btBusyAddr, setBtBusyAddr] = useState<string | null>(null);

  const [audioSnap, setAudioSnap] = useState<AudioMixerSnapshot | null>(null);
  const [audioLoading, setAudioLoading] = useState(false);
  const [powerStatus, setPowerStatus] = useState<PowerStatusSnapshot | null>(null);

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
    dockBridge
      .getPowerStatus()
      .then((ps) => {
        if (alive) setPowerStatus(ps);
      })
      .catch(() => {});
    let unlistenPower: (() => void) | null = null;
    dockBridge
      .onPowerUpdated((ps) => {
        if (alive) setPowerStatus(ps);
      })
      .then((fn) => {
        unlistenPower = fn;
      })
      .catch(() => {});
    return () => {
      alive = false;
      unlistenPower?.();
      if (volTimerRef.current !== null) window.clearTimeout(volTimerRef.current);
      if (briTimerRef.current !== null) window.clearTimeout(briTimerRef.current);
    };
  }, []);

  const showNotice = useCallback((msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback((curr) => (curr === msg ? null : curr)), 3200);
  }, []);

  const refreshWifiDetails = useCallback(async () => {
    setWifiLoading(true);
    try {
      const snap = await dockBridge.getWifiDetails();
      setWifiDetails(snap);
      setWifiOn(snap.radioOn || snap.connected);
      setWifiSsid(snap.ssid ?? null);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setWifiLoading(false);
    }
  }, [showNotice]);

  const refreshBtDetails = useCallback(async () => {
    setBtLoading(true);
    try {
      const snap = await dockBridge.getBluetoothDetails();
      setBtDetails(snap);
      setBtOn(snap.radioOn);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setBtLoading(false);
    }
  }, [showNotice]);

  const refreshAudioDetails = useCallback(async () => {
    setAudioLoading(true);
    try {
      const snap = await dockBridge.getAudioMixerSnapshot();
      setAudioSnap(snap);
      setVolume(snap.masterVolume);
      setMuted(snap.masterMuted);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setAudioLoading(false);
    }
  }, [showNotice]);

  useEffect(() => {
    if (tab === "wifi") void refreshWifiDetails();
    else if (tab === "bluetooth") void refreshBtDetails();
    else if (tab === "audio") void refreshAudioDetails();
  }, [tab, refreshWifiDetails, refreshBtDetails, refreshAudioDetails]);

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
    dockBridge.setSystemVolume(nextMuted ? volume : Math.max(volume, 1)).catch(() => {});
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
      if (kind === "wifi") {
        if (!next) setWifiSsid(null);
        if (tab === "wifi") void refreshWifiDetails();
      } else if (tab === "bluetooth") {
        void refreshBtDetails();
      }
    } catch (err) {
      if (kind === "wifi") setWifiOn(prev);
      else setBtOn(prev);
      showNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const handleConnectWifi = async (ssid: string, secured: boolean, isSaved: boolean) => {
    if (secured && !isSaved && joiningSsid !== ssid) {
      setJoiningSsid(ssid);
      setJoinPassword("");
      return;
    }
    setWifiBusySsid(ssid);
    try {
      const msg = await dockBridge.connectWifi(
        ssid,
        joiningSsid === ssid ? joinPassword : null
      );
      setJoiningSsid(null);
      setJoinPassword("");
      showNotice(msg);
      window.setTimeout(() => void refreshWifiDetails(), 750);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setWifiBusySsid(null);
    }
  };

  const handleDisconnectWifi = async () => {
    setWifiBusySsid("__disconnect__");
    try {
      const msg = await dockBridge.disconnectWifi();
      showNotice(msg);
      window.setTimeout(() => void refreshWifiDetails(), 350);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setWifiBusySsid(null);
    }
  };

  const handleForgetWifi = async (ssid: string) => {
    setWifiBusySsid(ssid);
    try {
      const msg = await dockBridge.forgetWifiProfile(ssid);
      showNotice(msg);
      void refreshWifiDetails();
    } catch (err) {
      showNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setWifiBusySsid(null);
    }
  };

  const handleBtConnectToggle = async (address: string, nextConnect: boolean) => {
    setBtBusyAddr(address);
    try {
      await dockBridge.setBluetoothDeviceConnected(address, nextConnect);
      showNotice(
        nextConnect
          ? isTr ? "Bluetooth bağlantısı kuruldu" : "Bluetooth device connected"
          : isTr ? "Bluetooth bağlantısı kesildi" : "Bluetooth device disconnected"
      );
      window.setTimeout(() => void refreshBtDetails(), 450);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setBtBusyAddr(null);
    }
  };

  const handleBtForget = async (address: string) => {
    setBtBusyAddr(address);
    try {
      await dockBridge.removeBluetoothDevice(address);
      showNotice(isTr ? "Cihaz eşleşmesi kaldırıldı" : "Device unpaired");
      void refreshBtDetails();
    } catch (err) {
      showNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setBtBusyAddr(null);
    }
  };

  return (
    <div className="popover-body cc-grid">
      <div className="cc-nav-tabs" role="tablist">
        {(
          [
            ["overview", Sliders, isTr ? "Kontrol" : "Control"],
            ["wifi", Wifi, "Wi-Fi"],
            ["bluetooth", Bluetooth, "Bluetooth"],
            ["audio", Volume2, isTr ? "Ses" : "Audio"],
          ] as const
        ).map(([id, Icon, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`cc-nav-tab ${tab === id ? "is-active" : ""}`}
            onClick={() => setTab(id)}
          >
            <Icon size={12} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <>
          <div className="cc-top-row">
            <div className="cc-conn-card">
              <div className="cc-orb-grid">
                <button
                  type="button"
                  className={`cc-orb-btn is-blue ${wifiOn ? "is-on" : ""}`}
                  onClick={() => void handleRadioToggle("wifi")}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setTab("wifi");
                  }}
                  title={
                    wifiOn
                      ? `Wi-Fi: ${wifiSsid ?? "Connected"} (Right-click: Details)`
                      : "Wi-Fi Off (Right-click: Details)"
                  }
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
                    setTab("bluetooth");
                  }}
                  title={
                    btOn
                      ? "Bluetooth On (Right-click: Devices)"
                      : "Bluetooth Off (Right-click: Devices)"
                  }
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
                  onClick={() => void dockBridge.openTaskManager()}
                  title={isTr ? "Görev Yöneticisini Aç" : "Open Task Manager"}
                  aria-label="Open Task Manager"
                >
                  <Activity size={15} />
                </button>
              </div>

              <div className="cc-detail-links">
                <button
                  type="button"
                  className="cc-detail-link"
                  onClick={() => setTab("wifi")}
                >
                  <span>{wifiOn ? (wifiSsid ? wifiSsid.slice(0, 7) : "Wi-Fi") : "Wi-Fi"}</span>
                  <ChevronRight size={11} />
                </button>
                <button
                  type="button"
                  className="cc-detail-link"
                  onClick={() => setTab("bluetooth")}
                >
                  <span>BT</span>
                  <ChevronRight size={11} />
                </button>
              </div>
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
              label={isTr ? "Parlaklık" : "Brightness"}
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
              label={isTr ? "Ses" : "Sound"}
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

          <div className="cc-power-strip">
            <button
              type="button"
              className={`cc-power-pill ${powerStatus?.caffeineActive ? "is-on" : ""}`}
              onClick={() => {
                const next = !powerStatus?.caffeineActive;
                dockBridge
                  .setCaffeine(next, null)
                  .then(setPowerStatus)
                  .catch((err) =>
                    showNotice(err instanceof Error ? err.message : String(err))
                  );
              }}
              aria-pressed={Boolean(powerStatus?.caffeineActive)}
              title={isTr ? "Ekranı uyanık tut" : "Keep display & system awake"}
            >
              <Coffee size={13} />
              <span>{isTr ? "Kafein" : "Caffeine"}</span>
            </button>

            <button
              type="button"
              className={`cc-power-pill ${powerStatus?.nightLightEnabled ? "is-on" : ""}`}
              onClick={() => {
                const next = !powerStatus?.nightLightEnabled;
                const k = powerStatus?.nightLightKelvin ?? 3800;
                dockBridge
                  .setNightLight(next, k)
                  .then(setPowerStatus)
                  .catch((err) =>
                    showNotice(err instanceof Error ? err.message : String(err))
                  );
              }}
              aria-pressed={Boolean(powerStatus?.nightLightEnabled)}
              title={isTr ? "Ekran renk sıcaklığı (Gece Işığı)" : "Display color warmth (Night Light)"}
            >
              <Moon size={13} />
              <span>{isTr ? "Gece Işığı" : "Night Light"}</span>
            </button>

            {onOpenPower && (
              <button
                type="button"
                className="cc-power-pill is-icon-only"
                onClick={onOpenPower}
                title={isTr ? "Güç ve Batarya Sağlığı" : "Power & Battery Health"}
                aria-label="Open Power & Battery"
              >
                {system.isLaptop ? <Battery size={13} /> : <Zap size={13} />}
              </button>
            )}
          </div>

          <div className="cc-bottom-bar">
            <button
              type="button"
              className={`settings-btn ${muted ? "is-selected" : ""}`}
              onClick={handleToggleMute}
            >
              {muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
              <span>{muted ? (isTr ? "Sesi Aç" : "Unmute") : (isTr ? "Sessiz" : "Mute")}</span>
            </button>

            <button
              type="button"
              className="settings-btn"
              onClick={() => setTab("audio")}
            >
              <Sliders size={12} />
              <span>{isTr ? "Ses Mikseri" : "App Mixer"}</span>
            </button>

            <button
              type="button"
              className="settings-btn"
              onClick={() => void dockBridge.openTaskManager()}
              title={isTr ? "Görev Yöneticisi" : "Task Manager"}
            >
              {system.isCharging ? <BatteryCharging size={12} /> : <Zap size={12} />}
              <span>TaskMgr</span>
            </button>
          </div>
        </>
      )}

      {tab === "wifi" && (
        <div className="cc-subpanel">
          <div className="cc-subpanel-head">
            <div className="cc-subpanel-title">
              {wifiOn ? <Wifi size={14} className="widget-accent-cyan" /> : <WifiOff size={14} />}
              <strong>{isTr ? "Kablosuz Ağlar" : "Wi-Fi Networks"}</strong>
            </div>
            <div className="cc-subpanel-actions">
              <button
                type="button"
                className={`cc-radio-pill ${wifiOn ? "is-on" : ""}`}
                onClick={() => void handleRadioToggle("wifi")}
              >
                {wifiOn ? (isTr ? "Açık" : "On") : (isTr ? "Kapalı" : "Off")}
              </button>
              <button
                type="button"
                className="cc-icon-mini-btn"
                onClick={() => void refreshWifiDetails()}
                disabled={wifiLoading}
                title={isTr ? "Ağları Tara" : "Scan Networks"}
              >
                <RefreshCw size={12} className={wifiLoading ? "is-spinning" : ""} />
              </button>
            </div>
          </div>

          {wifiDetails?.connected && wifiDetails.ssid && (
            <div className="cc-active-net-card">
              <div className="cc-active-net-info">
                <strong>{wifiDetails.ssid}</strong>
                <span>
                  {[
                    wifiDetails.signalPercent != null ? `${wifiDetails.signalPercent}%` : null,
                    wifiDetails.band,
                    wifiDetails.channel ? `Ch ${wifiDetails.channel}` : null,
                    wifiDetails.rxMbps ? `${wifiDetails.rxMbps} Mbps` : null,
                    wifiDetails.ipv4,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>
              <button
                type="button"
                className="settings-btn"
                disabled={wifiBusySsid === "__disconnect__"}
                onClick={() => void handleDisconnectWifi()}
              >
                {isTr ? "Kes" : "Disconnect"}
              </button>
            </div>
          )}

          {wifiDetails?.statusNote ? (
            <div className="cc-empty-box">
              <span>{wifiDetails.statusNote}</span>
              <button
                type="button"
                className="settings-btn"
                onClick={() => void dockBridge.openNetworkAdapters()}
              >
                <Monitor size={11} /> ncpa.cpl
              </button>
            </div>
          ) : (
            <div className="cc-device-list">
              {(wifiDetails?.networks ?? []).map((net) => {
                const isPromptOpen = joiningSsid === net.ssid;
                const isBusy = wifiBusySsid === net.ssid;
                return (
                  <div key={net.ssid} className={`cc-device-row ${net.isConnected ? "is-connected" : ""}`}>
                    <div className="cc-device-main">
                      <div className="cc-device-meta">
                        <span className="cc-device-title">
                          <Wifi size={12} />
                          <strong>{net.ssid}</strong>
                          {net.secured ? <Lock size={10} /> : <Unlock size={10} />}
                          {net.isSaved && (
                            <span className="cc-tag-pill">{isTr ? "Kayıtlı" : "Saved"}</span>
                          )}
                        </span>
                        <small>
                          {net.signalPercent}% · {net.band} · {net.security}
                        </small>
                      </div>
                      <div className="cc-device-btns">
                        {net.isConnected ? (
                          <span className="cc-connected-badge">
                            <Check size={10} /> {isTr ? "Bağlı" : "Connected"}
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="settings-btn is-selected"
                            disabled={isBusy}
                            onClick={() => void handleConnectWifi(net.ssid, net.secured, net.isSaved)}
                          >
                            {isBusy ? "..." : isTr ? "Bağlan" : "Connect"}
                          </button>
                        )}
                        {net.isSaved && (
                          <button
                            type="button"
                            className="cc-icon-mini-btn"
                            disabled={isBusy}
                            title={isTr ? "Ağı Unut" : "Forget Network"}
                            onClick={() => void handleForgetWifi(net.ssid)}
                          >
                            <Trash2 size={11} />
                          </button>
                        )}
                      </div>
                    </div>

                    {isPromptOpen && (
                      <form
                        className="cc-wifi-pass-form"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleConnectWifi(net.ssid, net.secured, true);
                        }}
                      >
                        <input
                          type="password"
                          className="settings-input"
                          placeholder={isTr ? "Wi-Fi Şifresi..." : "Wi-Fi passphrase..."}
                          value={joinPassword}
                          autoFocus
                          onChange={(e) => setJoinPassword(e.target.value)}
                        />
                        <button type="submit" className="settings-btn is-selected">
                          {isTr ? "Katıl" : "Join"}
                        </button>
                        <button
                          type="button"
                          className="settings-btn"
                          onClick={() => setJoiningSsid(null)}
                        >
                          {isTr ? "İptal" : "Cancel"}
                        </button>
                      </form>
                    )}
                  </div>
                );
              })}

              {!wifiLoading && (wifiDetails?.networks?.length ?? 0) === 0 && (
                <div className="cc-empty-box">
                  <span>{isTr ? "Yakında Wi-Fi ağı bulunamadı." : "No Wi-Fi networks in range."}</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tab === "bluetooth" && (
        <div className="cc-subpanel">
          <div className="cc-subpanel-head">
            <div className="cc-subpanel-title">
              <Bluetooth size={14} className={btOn ? "widget-accent-cyan" : ""} />
              <strong>{isTr ? "Bluetooth Cihazları" : "Bluetooth Devices"}</strong>
            </div>
            <div className="cc-subpanel-actions">
              <button
                type="button"
                className={`cc-radio-pill ${btOn ? "is-on" : ""}`}
                onClick={() => void handleRadioToggle("bluetooth")}
              >
                {btOn ? (isTr ? "Açık" : "On") : (isTr ? "Kapalı" : "Off")}
              </button>
              <button
                type="button"
                className="cc-icon-mini-btn"
                onClick={() => void refreshBtDetails()}
                disabled={btLoading}
                title={isTr ? "Cihazları Yenile" : "Refresh Devices"}
              >
                <RefreshCw size={12} className={btLoading ? "is-spinning" : ""} />
              </button>
            </div>
          </div>

          {btDetails?.statusNote && (btDetails.devices.length === 0 || !btDetails.radioPresent) && (
            <div className="cc-empty-box">
              <span>{btDetails.statusNote}</span>
            </div>
          )}

          <div className="cc-device-list">
            {(btDetails?.devices ?? []).map((dev) => {
              const busy = btBusyAddr === dev.address;
              return (
                <div key={dev.address} className={`cc-device-row ${dev.isConnected ? "is-connected" : ""}`}>
                  <div className="cc-device-main">
                    <div className="cc-device-meta">
                      <span className="cc-device-title">
                        {renderBtCategoryIcon(dev.category)}
                        <strong>{dev.name}</strong>
                      </span>
                      <small>
                        {dev.isConnected
                          ? isTr ? "Bağlı" : "Connected"
                          : dev.isPaired
                            ? isTr ? "Eşleşti" : "Paired"
                            : isTr ? "Hatırlanan" : "Remembered"}{" "}
                        · {dev.address}
                      </small>
                    </div>
                    <div className="cc-device-btns">
                      <button
                        type="button"
                        className={`settings-btn ${dev.isConnected ? "" : "is-selected"}`}
                        disabled={busy}
                        onClick={() => void handleBtConnectToggle(dev.address, !dev.isConnected)}
                      >
                        {busy
                          ? "..."
                          : dev.isConnected
                            ? isTr ? "Kes" : "Disconnect"
                            : isTr ? "Bağlan" : "Connect"}
                      </button>
                      <button
                        type="button"
                        className="cc-icon-mini-btn"
                        disabled={busy}
                        title={isTr ? "Eşleşmeyi Kaldır" : "Remove Device"}
                        onClick={() => void handleBtForget(dev.address)}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === "audio" && (
        <div className="cc-subpanel">
          <div className="cc-subpanel-head">
            <div className="cc-subpanel-title">
              <Volume2 size={14} className="widget-accent-cyan" />
              <strong>{isTr ? "Canlı Ses Mikseri" : "Live Audio Mixer"}</strong>
            </div>
            <div className="cc-subpanel-actions">
              <button
                type="button"
                className={`cc-radio-pill ${audioSnap?.micMuted ? "is-alert" : "is-on"}`}
                disabled={!audioSnap?.micAvailable}
                onClick={async () => {
                  if (!audioSnap) return;
                  try {
                    await dockBridge.setMicMute(!audioSnap.micMuted);
                    void refreshAudioDetails();
                  } catch (err) {
                    showNotice(err instanceof Error ? err.message : String(err));
                  }
                }}
              >
                {audioSnap?.micMuted ? <MicOff size={11} /> : <Mic size={11} />}
                <span>{audioSnap?.micMuted ? (isTr ? "Mikrofon Kapalı" : "Mic Muted") : (isTr ? "Mikrofon Açık" : "Mic Live")}</span>
              </button>
              <button
                type="button"
                className="cc-icon-mini-btn"
                onClick={() => void refreshAudioDetails()}
                disabled={audioLoading}
              >
                <RefreshCw size={12} className={audioLoading ? "is-spinning" : ""} />
              </button>
            </div>
          </div>

          <div className="cc-device-list">
            {(audioSnap?.sessions ?? []).map((sess) => (
              <div key={`${sess.pid}-${sess.appName}`} className={`cc-audio-row ${sess.isActive ? "is-playing" : ""}`}>
                <div className="cc-audio-top">
                  <strong>{sess.appName}</strong>
                  <div className="cc-device-btns">
                    <span className="cc-audio-pct">{sess.muted ? "Mute" : `${sess.volumePercent}%`}</span>
                    <button
                      type="button"
                      className="cc-icon-mini-btn"
                      onClick={async () => {
                        await dockBridge.setAppAudioMute(sess.pid, !sess.muted);
                        void refreshAudioDetails();
                      }}
                    >
                      {sess.muted ? <VolumeX size={11} /> : <Volume2 size={11} />}
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={sess.volumePercent}
                  className="gm-mixer-slider"
                  onChange={async (e) => {
                    const next = Number(e.target.value);
                    setAudioSnap((prev) =>
                      prev
                        ? {
                            ...prev,
                            sessions: prev.sessions.map((s) =>
                              s.pid === sess.pid ? { ...s, volumePercent: next } : s
                            ),
                          }
                        : prev
                    );
                    await dockBridge.setAppAudioVolume(sess.pid, next);
                  }}
                />
              </div>
            ))}

            {!audioLoading && (audioSnap?.sessions?.length ?? 0) === 0 && (
              <div className="cc-empty-box">
                <span>
                  {isTr
                    ? "Aktif ses çıkışı yapan uygulama yok."
                    : "No active audio streams detected right now."}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {feedback && <span className="cc-feedback-banner">{feedback}</span>}
    </div>
  );
};
