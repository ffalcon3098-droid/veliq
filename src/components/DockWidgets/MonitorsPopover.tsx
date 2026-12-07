import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  Columns2,
  Copy,
  Laptop,
  Monitor,
  MonitorSpeaker,
  RefreshCw,
  RotateCw,
  X,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import { useI18n } from "../../i18n/useI18n";
import type { DisplayMonitorInfo } from "../../types/dock";
import "../VeliqOS/veliq-os.css";

interface MonitorsPopoverProps {
  onClose: () => void;
}

interface DraftState {
  width: number;
  height: number;
  refreshHz: number;
  orientationDeg: number;
}

export const MonitorsPopover: React.FC<MonitorsPopoverProps> = ({ onClose }) => {
  const { locale } = useI18n();
  const isTr = locale.startsWith("tr");
  const [monitors, setMonitors] = useState<DisplayMonitorInfo[]>([]);
  const [drafts, setDrafts] = useState<Record<string, DraftState>>({});
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await dockBridge.listDisplayMonitors();
      setMonitors(list);
      const nextDrafts: Record<string, DraftState> = {};
      for (const m of list) {
        nextDrafts[m.deviceName] = {
          width: m.width,
          height: m.height,
          refreshHz: m.refreshHz,
          orientationDeg: m.orientationDeg,
        };
      }
      setDrafts(nextDrafts);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleTopology = async (mode: "internal" | "clone" | "extend" | "external") => {
    setBusyKey(`topo-${mode}`);
    try {
      await dockBridge.setDisplayTopology(mode);
      setNotice(
        isTr
          ? "Ekran düzeni uygulandı."
          : "Display topology updated."
      );
      window.setTimeout(() => void load(), 900);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleApply = async (mon: DisplayMonitorInfo) => {
    const d = drafts[mon.deviceName];
    if (!d) return;
    setBusyKey(mon.deviceName);
    setNotice(null);
    try {
      await dockBridge.applyDisplayMode(
        mon.deviceName,
        d.width,
        d.height,
        d.refreshHz,
        d.orientationDeg
      );
      setNotice(
        isTr
          ? `${mon.friendlyName}: ${d.width}×${d.height} @ ${d.refreshHz}Hz uygulandı.`
          : `${mon.friendlyName}: applied ${d.width}×${d.height} @ ${d.refreshHz}Hz.`
      );
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="sm-shell sm-shell-pro mon-shell">
      <div className="sm-head sm-head-pro">
        <span className="sm-title">
          <Monitor size={15} style={{ color: "var(--q-accent)" }} />
          <span>{isTr ? "Ekranlar" : "Displays"}</span>
        </span>
        <div className="sm-head-actions">
          <button
            type="button"
            className="sm-icon-btn"
            onClick={() => void load()}
            title={isTr ? "Ekranları yenile" : "Refresh displays"}
          >
            <RefreshCw size={12} />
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

      {/* Multi-Monitor Topology Switcher */}
      <div className="mon-topo-strip">
        {(
          [
            ["internal", isTr ? "Sadece PC" : "PC Only", Laptop],
            ["clone", isTr ? "Yinele" : "Duplicate", Copy],
            ["extend", isTr ? "Genişlet" : "Extend", Columns2],
            ["external", isTr ? "2. Ekran" : "2nd Only", MonitorSpeaker],
          ] as const
        ).map(([mode, label, Icon]) => (
          <button
            key={mode}
            type="button"
            className="mon-topo-btn"
            disabled={busyKey === `topo-${mode}`}
            onClick={() => void handleTopology(mode)}
          >
            <Icon size={13} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {notice && <div className="sm-kill-notice">{notice}</div>}

      <div className="mon-list">
        {loading && monitors.length === 0 ? (
          <div className="sm-proc-empty">
            {isTr ? "Monitörler algılanıyor..." : "Detecting connected displays..."}
          </div>
        ) : (
          monitors.map((mon) => {
            const d = drafts[mon.deviceName] ?? {
              width: mon.width,
              height: mon.height,
              refreshHz: mon.refreshHz,
              orientationDeg: mon.orientationDeg,
            };
            const selectedMode =
              mon.modes.find((m) => m.width === d.width && m.height === d.height) ??
              mon.modes[0];
            const hzOptions = selectedMode?.refreshRates ?? [mon.refreshHz];
            const isDirty =
              d.width !== mon.width ||
              d.height !== mon.height ||
              d.refreshHz !== mon.refreshHz ||
              d.orientationDeg !== mon.orientationDeg;

            return (
              <div key={mon.deviceName} className="mon-card">
                <div className="mon-card-head">
                  <div className="mon-card-title">
                    <strong>{mon.friendlyName}</strong>
                    {mon.isPrimary && (
                      <span className="mon-primary-badge">
                        {isTr ? "Ana" : "Primary"}
                      </span>
                    )}
                    <small>{mon.adapterName || mon.deviceName}</small>
                  </div>
                  <span className="mon-current-chip">
                    {mon.width}×{mon.height} · {mon.refreshHz}Hz
                  </span>
                </div>

                <div className="mon-control-row">
                  <label className="mon-field-lbl">{isTr ? "Çözünürlük" : "Resolution"}</label>
                  <select
                    className="mon-select"
                    value={`${d.width}x${d.height}`}
                    onChange={(e) => {
                      const [wStr, hStr] = e.target.value.split("x");
                      const w = Number(wStr);
                      const h = Number(hStr);
                      const nextMode = mon.modes.find((m) => m.width === w && m.height === h);
                      const bestHz = nextMode?.refreshRates.includes(d.refreshHz)
                        ? d.refreshHz
                        : nextMode?.refreshRates[0] ?? d.refreshHz;
                      setDrafts((prev) => ({
                        ...prev,
                        [mon.deviceName]: {
                          ...d,
                          width: w,
                          height: h,
                          refreshHz: bestHz,
                        },
                      }));
                    }}
                  >
                    {mon.modes.map((m) => (
                      <option key={`${m.width}x${m.height}`} value={`${m.width}x${m.height}`}>
                        {m.width} × {m.height}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="mon-control-row">
                  <label className="mon-field-lbl">{isTr ? "Yenileme" : "Refresh"}</label>
                  <div className="mon-pill-row">
                    {hzOptions.slice(0, 6).map((hz) => (
                      <button
                        key={hz}
                        type="button"
                        className={`mon-pill ${d.refreshHz === hz ? "is-active" : ""}`}
                        onClick={() =>
                          setDrafts((prev) => ({
                            ...prev,
                            [mon.deviceName]: { ...d, refreshHz: hz },
                          }))
                        }
                      >
                        {hz}Hz
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mon-control-row">
                  <label className="mon-field-lbl">
                    <RotateCw size={11} />
                    <span>{isTr ? "Döndür" : "Rotate"}</span>
                  </label>
                  <div className="mon-pill-row">
                    {[0, 90, 180, 270].map((deg) => (
                      <button
                        key={deg}
                        type="button"
                        className={`mon-pill ${d.orientationDeg === deg ? "is-active" : ""}`}
                        onClick={() =>
                          setDrafts((prev) => ({
                            ...prev,
                            [mon.deviceName]: { ...d, orientationDeg: deg },
                          }))
                        }
                      >
                        {deg}°
                      </button>
                    ))}
                  </div>
                </div>

                {isDirty && (
                  <div className="mon-apply-bar">
                    <button
                      type="button"
                      className="vos-icon-btn is-primary"
                      disabled={busyKey === mon.deviceName}
                      onClick={() => void handleApply(mon)}
                    >
                      <Check size={12} />
                      <span>
                        {busyKey === mon.deviceName
                          ? isTr
                            ? "Uygulanıyor..."
                            : "Applying..."
                          : isTr
                            ? `Uygula (${d.width}×${d.height} @ ${d.refreshHz}Hz)`
                            : `Apply (${d.width}×${d.height} @ ${d.refreshHz}Hz)`}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="vos-icon-btn"
                      onClick={() =>
                        setDrafts((prev) => ({
                          ...prev,
                          [mon.deviceName]: {
                            width: mon.width,
                            height: mon.height,
                            refreshHz: mon.refreshHz,
                            orientationDeg: mon.orientationDeg,
                          },
                        }))
                      }
                    >
                      {isTr ? "Vazgeç" : "Reset"}
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
