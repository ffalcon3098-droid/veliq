import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Battery,
  BatteryCharging,
  Coffee,
  Flame,
  Gauge,
  HardDrive,
  Leaf,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import { useI18n } from "../../i18n/useI18n";
import type { PowerProfileId, PowerStatusSnapshot } from "../../types/dock";

interface PowerBatteryPopoverProps {
  onClose: () => void;
}

function formatRemaining(mins: number | null, isTr: boolean): string {
  if (mins == null || mins <= 0) return "";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0) return isTr ? `${h}s ${m}dk` : `${h}h ${m}m`;
  return isTr ? `${m}dk` : `${m}m`;
}

function formatCountdown(secs: number | null): string {
  if (secs == null || secs <= 0) return "00:00";
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function healthToneClass(pct: number | null): string {
  if (pct == null) return "";
  if (pct >= 80) return "is-good";
  if (pct >= 65) return "is-warn";
  return "is-low";
}

export const PowerBatteryPopover: React.FC<PowerBatteryPopoverProps> = ({
  onClose,
}) => {
  const { lang } = useI18n();
  const isTr = lang === "tr";

  const [snap, setSnap] = useState<PowerStatusSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [kelvinDraft, setKelvinDraft] = useState<number>(3800);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedMins, setSelectedMins] = useState<number | null>(null);
  const kelvinTimerRef = useRef<number | null>(null);
  const draggingKelvinRef = useRef(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const next = await dockBridge.getPowerStatus();
      setSnap(next);
      if (!draggingKelvinRef.current) {
        setKelvinDraft(next.nightLightKelvin);
      }
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    let unlisten: (() => void) | null = null;
    dockBridge
      .onPowerUpdated((next) => {
        setSnap(next);
        if (!draggingKelvinRef.current) {
          setKelvinDraft(next.nightLightKelvin);
        }
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});

    // Follow-up read after WMI background probe settles + keep countdown fresh
    const initialFollowup = window.setTimeout(() => void refresh(), 2200);
    const pollId = window.setInterval(() => {
      dockBridge
        .getPowerStatus()
        .then((next) => {
          setSnap(next);
          if (!draggingKelvinRef.current) {
            setKelvinDraft(next.nightLightKelvin);
          }
        })
        .catch(() => {});
    }, 5000);

    return () => {
      unlisten?.();
      window.clearTimeout(initialFollowup);
      window.clearInterval(pollId);
      if (kelvinTimerRef.current !== null) {
        window.clearTimeout(kelvinTimerRef.current);
      }
    };
  }, [refresh]);

  // Smooth 1-second local countdown tick when Caffeine is timed
  useEffect(() => {
    if (!snap?.caffeineActive || snap.caffeineMode !== "timed") return;
    const id = window.setInterval(() => {
      setSnap((prev) => {
        if (!prev || prev.caffeineRemainingSecs == null) return prev;
        const nextSecs = Math.max(0, prev.caffeineRemainingSecs - 1);
        if (nextSecs === 0) {
          void refresh();
        }
        return { ...prev, caffeineRemainingSecs: nextSecs };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [snap?.caffeineActive, snap?.caffeineMode, refresh]);

  const handleProfile = async (profile: PowerProfileId) => {
    try {
      setSnap((prev) => (prev ? { ...prev, powerProfile: profile } : prev));
      const next = await dockBridge.setPowerProfile(profile);
      setSnap(next);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCaffeineToggle = async () => {
    const nextEnabled = !snap?.caffeineActive;
    try {
      const next = await dockBridge.setCaffeine(
        nextEnabled,
        nextEnabled ? selectedMins : null
      );
      setSnap(next);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCaffeineDuration = async (mins: number | null) => {
    setSelectedMins(mins);
    try {
      const next = await dockBridge.setCaffeine(true, mins);
      setSnap(next);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleNightLightToggle = async () => {
    const nextEnabled = !snap?.nightLightEnabled;
    const targetK = nextEnabled ? Math.min(kelvinDraft, 6200) : kelvinDraft;
    try {
      const next = await dockBridge.setNightLight(nextEnabled, targetK);
      setSnap(next);
      setKelvinDraft(next.nightLightKelvin);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleKelvinChange = (val: number) => {
    draggingKelvinRef.current = true;
    setKelvinDraft(val);
    if (kelvinTimerRef.current !== null) {
      window.clearTimeout(kelvinTimerRef.current);
    }
    kelvinTimerRef.current = window.setTimeout(() => {
      dockBridge
        .setNightLight(true, val)
        .then((next) => {
          draggingKelvinRef.current = false;
          setSnap(next);
          setErrorMsg(null);
        })
        .catch((err) => {
          draggingKelvinRef.current = false;
          setErrorMsg(err instanceof Error ? err.message : String(err));
        });
    }, 45);
  };

  const handleChargeGuardToggle = async () => {
    const nextEnabled = !snap?.chargeGuard80;
    try {
      const next = await dockBridge.setChargeGuard(nextEnabled);
      setSnap(next);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleHibernateToggle = async () => {
    const nextEnabled = !snap?.hibernateEnabled;
    try {
      const next = await dockBridge.setHibernateEnabled(nextEnabled);
      setSnap(next);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleHibernateNow = async () => {
    try {
      await dockBridge.hibernateNow();
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleScreensaver = async () => {
    try {
      await dockBridge.openScreensaverWindow();
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const hasBattery = Boolean(snap?.hasBattery);
  const subtitle = (() => {
    if (!snap) return isTr ? "Okunuyor…" : "Reading…";
    if (!snap.hasBattery) return isTr ? "Masaüstü · AC Güç" : "Desktop · AC Power";
    const pct = snap.percent != null ? `${snap.percent}%` : "—";
    if (snap.isCharging) return isTr ? `Şarj Oluyor · ${pct}` : `Charging · ${pct}`;
    if (snap.acOnline) return isTr ? `Prizde · ${pct}` : `Plugged In · ${pct}`;
    const rem = formatRemaining(snap.remainingMinutes, isTr);
    return rem ? `${pct} · ${rem}` : `${pct}`;
  })();

  const capacityLabel = (() => {
    if (snap?.fullChargedCapacityMwh && snap?.designedCapacityMwh) {
      const fullWh = (snap.fullChargedCapacityMwh / 1000).toFixed(1);
      const desWh = (snap.designedCapacityMwh / 1000).toFixed(1);
      return `${fullWh}/${desWh} Wh`;
    }
    if (snap?.fullChargedCapacityMwh) {
      return `${(snap.fullChargedCapacityMwh / 1000).toFixed(1)} Wh`;
    }
    return "—";
  })();

  const powerDrawLabel = (() => {
    if (snap?.powerRateMw != null && snap.powerRateMw !== 0) {
      const w = Math.abs(snap.powerRateMw / 1000).toFixed(1);
      const sign = snap.powerRateMw > 0 ? "+" : "-";
      return `${sign}${w} W`;
    }
    if (snap?.voltageMv != null && snap.voltageMv > 0) {
      return `${(snap.voltageMv / 1000).toFixed(2)} V`;
    }
    return "—";
  })();

  const healthVal = snap?.healthPercent != null ? Math.round(snap.healthPercent) : null;
  const activeProfile = (snap?.powerProfile ?? "balanced") as PowerProfileId;

  const caffeineStatus = (() => {
    if (!snap?.caffeineActive) return isTr ? "Kapalı" : "Off";
    if (snap.caffeineMode === "timed") {
      return formatCountdown(snap.caffeineRemainingSecs);
    }
    return isTr ? "Süresiz" : "Indefinite";
  })();

  return (
    <div className="pwr-shell">
      <div className="pwr-head">
        <div className="pwr-head-left">
          <span className="pwr-head-icon">
            {hasBattery ? (
              snap?.isCharging ? (
                <BatteryCharging size={14} />
              ) : (
                <Battery size={14} />
              )
            ) : (
              <Zap size={14} />
            )}
          </span>
          <div className="pwr-head-copy">
            <strong>{isTr ? "Güç ve Batarya" : "Power & Battery"}</strong>
            <span>{subtitle}</span>
          </div>
        </div>
        <div className="sm-head-actions">
          <button
            type="button"
            className="dl-icon-btn"
            onClick={() => void refresh()}
            title={isTr ? "Yenile" : "Refresh"}
          >
            <RefreshCw size={12} className={loading ? "is-spin" : ""} />
          </button>
          <button
            type="button"
            className="dl-icon-btn"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      <div className="pwr-body">
        {hasBattery && (
          <section className="pwr-card">
            <div className="pwr-card-top">
              <span className="pwr-label">
                {isTr ? "BATARYA SAĞLIĞI" : "BATTERY HEALTH"}
              </span>
              <span className={`pwr-health-val ${healthToneClass(healthVal)}`}>
                {healthVal != null ? `${healthVal}%` : isTr ? "Ölçülüyor…" : "Probing…"}
              </span>
            </div>
            <div className="pwr-bar-track">
              <span
                className={`pwr-bar-fill ${healthToneClass(healthVal)}`}
                style={{ width: `${Math.min(100, Math.max(0, healthVal ?? 0))}%` }}
              />
            </div>
            <div className="pwr-metrics-grid">
              <div className="pwr-metric">
                <span>{isTr ? "Kapasite" : "Capacity"}</span>
                <strong>{capacityLabel}</strong>
              </div>
              <div className="pwr-metric">
                <span>{isTr ? "Döngü" : "Cycles"}</span>
                <strong>{snap?.cycleCount != null ? snap.cycleCount : "—"}</strong>
              </div>
              <div className="pwr-metric">
                <span>{isTr ? "Güç Akışı" : "Power Draw"}</span>
                <strong>{powerDrawLabel}</strong>
              </div>
            </div>
            <button
              type="button"
              className={`pwr-guard-row ${snap?.chargeGuard80 ? "is-on" : ""}`}
              onClick={() => void handleChargeGuardToggle()}
            >
              <ShieldCheck size={13} />
              <span className="pwr-guard-copy">
                <strong>{isTr ? "%80 Şarj Koruması" : "80% Charge Guard"}</strong>
                <small>
                  {isTr
                    ? "Şarj %80 olunca üst barda sessizce uyar"
                    : "Quiet Top Bar alert when charge hits 80%"}
                </small>
              </span>
              <span className={`pwr-switch ${snap?.chargeGuard80 ? "is-on" : ""}`} />
            </button>
          </section>
        )}

        <section className="pwr-card">
          <div className="pwr-card-top">
            <span className="pwr-label">
              {isTr ? "GÜÇ PROFİLİ" : "POWER PROFILE"}
            </span>
          </div>
          <div className="pwr-seg">
            <button
              type="button"
              className={`pwr-seg-btn ${activeProfile === "power_saver" ? "is-active" : ""}`}
              onClick={() => void handleProfile("power_saver")}
            >
              <Leaf size={12} />
              <span>{isTr ? "Tasarruf" : "Saver"}</span>
            </button>
            <button
              type="button"
              className={`pwr-seg-btn ${activeProfile === "balanced" ? "is-active" : ""}`}
              onClick={() => void handleProfile("balanced")}
            >
              <Gauge size={12} />
              <span>{isTr ? "Dengeli" : "Balanced"}</span>
            </button>
            <button
              type="button"
              className={`pwr-seg-btn ${activeProfile === "high_performance" ? "is-active" : ""}`}
              onClick={() => void handleProfile("high_performance")}
            >
              <Flame size={12} />
              <span>{isTr ? "Performans" : "Perf"}</span>
            </button>
          </div>
        </section>

        <section className="pwr-card">
          <div className="pwr-toggle-head">
            <div className="pwr-toggle-title">
              <Coffee size={13} className={snap?.caffeineActive ? "pwr-ico-warm" : ""} />
              <div>
                <strong>{isTr ? "Kafein · Uyanık Tut" : "Caffeine · Keep Awake"}</strong>
                <small>{caffeineStatus}</small>
              </div>
            </div>
            <button
              type="button"
              className={`pwr-switch ${snap?.caffeineActive ? "is-on" : ""}`}
              onClick={() => void handleCaffeineToggle()}
              aria-label="Toggle Caffeine"
              aria-pressed={Boolean(snap?.caffeineActive)}
            />
          </div>
          <div className="pwr-chip-row">
            {[
              { label: "30m", mins: 30 },
              { label: "1h", mins: 60 },
              { label: "2h", mins: 120 },
              { label: "∞", mins: null },
            ].map((opt) => {
              const isSelected =
                Boolean(snap?.caffeineActive) &&
                ((opt.mins === null && snap?.caffeineMode === "indefinite") ||
                  (opt.mins !== null && selectedMins === opt.mins && snap?.caffeineMode === "timed"));
              return (
                <button
                  key={opt.label}
                  type="button"
                  className={`pwr-chip ${isSelected ? "is-active" : ""}`}
                  onClick={() => void handleCaffeineDuration(opt.mins)}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </section>

        <section className="pwr-card">
          <div className="pwr-toggle-head">
            <div className="pwr-toggle-title">
              <Moon size={13} className={snap?.nightLightEnabled ? "pwr-ico-warm" : ""} />
              <div>
                <strong>{isTr ? "Gece Işığı" : "Night Light"}</strong>
                <small>
                  {snap?.nightLightEnabled
                    ? `${kelvinDraft}K`
                    : isTr
                      ? "Kapalı · 6500K"
                      : "Off · 6500K"}
                </small>
              </div>
            </div>
            <button
              type="button"
              className={`pwr-switch ${snap?.nightLightEnabled ? "is-on" : ""}`}
              onClick={() => void handleNightLightToggle()}
              aria-label="Toggle Night Light"
              aria-pressed={Boolean(snap?.nightLightEnabled)}
            />
          </div>
          <div className="pwr-kelvin-wrap">
            <input
              type="range"
              className="pwr-kelvin-slider"
              min={2700}
              max={6500}
              step={100}
              value={kelvinDraft}
              onChange={(e) => handleKelvinChange(Number(e.target.value))}
              aria-label="Color Temperature Kelvin"
            />
            <div className="pwr-kelvin-scale">
              <span>2700K</span>
              <span>3800K</span>
              <span>6500K</span>
            </div>
          </div>
        </section>

        <section className="pwr-card">
          <div className="pwr-toggle-head">
            <div className="pwr-toggle-title">
              <HardDrive size={13} />
              <div>
                <strong>{isTr ? "Hazırda Beklet (Hibernate)" : "System Hibernation"}</strong>
                <small>
                  {snap?.hibernateEnabled
                    ? isTr
                      ? "Etkin · Oturum diske kaydedilir"
                      : "Enabled · Saves session to disk"
                    : isTr
                      ? "Devre Dışı (UAC ile aç)"
                      : "Disabled (enable via UAC)"}
                </small>
              </div>
            </div>
            <button
              type="button"
              className={`pwr-switch ${snap?.hibernateEnabled ? "is-on" : ""}`}
              onClick={() => void handleHibernateToggle()}
              aria-label="Toggle Hibernation"
              aria-pressed={Boolean(snap?.hibernateEnabled)}
            />
          </div>
          <div className="pwr-chip-row" style={{ marginTop: 6 }}>
            <button
              type="button"
              className="pwr-chip"
              onClick={() => {
                void dockBridge.runPowerAction("sleep").catch(() => {});
                onClose();
              }}
            >
              <Moon size={11} />
              <span>{isTr ? "Uyku" : "Sleep"}</span>
            </button>
            <button
              type="button"
              className="pwr-chip"
              disabled={!snap?.hibernateEnabled}
              onClick={() => void handleHibernateNow()}
            >
              <HardDrive size={11} />
              <span>{isTr ? "Hazırda Beklet" : "Hibernate"}</span>
            </button>
            <button
              type="button"
              className="pwr-chip"
              onClick={() => void handleScreensaver()}
            >
              <Sparkles size={11} />
              <span>{isTr ? "Ekran Koruyucu" : "Screensaver"}</span>
            </button>
          </div>
        </section>

        {errorMsg && <div className="pwr-error">{errorMsg}</div>}
      </div>
    </div>
  );
};
