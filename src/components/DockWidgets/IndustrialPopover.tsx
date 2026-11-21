import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Cable,
  Calculator,
  Check,
  Copy,
  Eye,
  EyeOff,
  Network,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  Trash2,
  Wifi,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import type {
  AppGroup,
  DockSettings,
  IndustrialNetworkSnapshot,
  IndustrialTargetDevice,
} from "../../types/dock";

interface IndustrialPopoverProps {
  initialTab: "radar" | "calc" | "pitch";
  settings: DockSettings;
  apps: AppGroup[];
  onUpdateSettings: (next: DockSettings) => Promise<void> | void;
}

type IndTab = "radar" | "calc" | "pitch";
type CalcSection = "takt" | "units" | "tap" | "pneumatic";
type UnitPair = "mm_in" | "bar_psi" | "nm_lbft" | "c_f" | "kw_hp";

interface MetricTapRow {
  size: string;
  pitch: string;
  drill: string;
  clearance: string;
}

const METRIC_TAP_TABLE: ReadonlyArray<MetricTapRow> = [
  { size: "M3", pitch: "0.50", drill: "2.5", clearance: "3.4" },
  { size: "M4", pitch: "0.70", drill: "3.3", clearance: "4.5" },
  { size: "M5", pitch: "0.80", drill: "4.2", clearance: "5.5" },
  { size: "M6", pitch: "1.00", drill: "5.0", clearance: "6.6" },
  { size: "M8", pitch: "1.25", drill: "6.8", clearance: "9.0" },
  { size: "M10", pitch: "1.50", drill: "8.5", clearance: "11.0" },
  { size: "M12", pitch: "1.75", drill: "10.2", clearance: "13.5" },
  { size: "M16", pitch: "2.00", drill: "14.0", clearance: "17.5" },
  { size: "M20", pitch: "2.50", drill: "17.5", clearance: "22.0" },
  { size: "M24", pitch: "3.00", drill: "21.0", clearance: "26.0" },
];

const PROTOCOL_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "ping", label: "ICMP Ping (Safe)" },
  { value: "modbus", label: "Modbus TCP (:502)" },
  { value: "s7", label: "Siemens S7 (:102)" },
  { value: "opcua", label: "OPC-UA (:4840)" },
  { value: "eip", label: "EtherNet/IP (:44818)" },
  { value: "mqtt", label: "MQTT (:1883)" },
  { value: "tcp", label: "Custom TCP" },
];

export const IndustrialPopover: React.FC<IndustrialPopoverProps> = ({
  initialTab,
  settings,
  apps,
  onUpdateSettings,
}) => {
  const isTr = settings.language === "tr";
  const [tab, setTab] = useState<IndTab>(initialTab);

  // Sync tab when user opens ind_net vs ind_calc directly
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  // --- NIC & PLC Radar state ---
  const [netSnap, setNetSnap] = useState<IndustrialNetworkSnapshot | null>(null);
  const [probing, setProbing] = useState(false);
  const [autoPoll, setAutoPoll] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [devLabel, setDevLabel] = useState("");
  const [devHost, setDevHost] = useState("");
  const [devProto, setDevProto] = useState("ping");
  const [devPort, setDevPort] = useState("");
  const [radarError, setRadarError] = useState<string | null>(null);

  const runProbe = useCallback(async () => {
    setProbing(true);
    setRadarError(null);
    try {
      const snap = await dockBridge.probeIndustrialNetwork();
      setNetSnap(snap);
    } catch (err) {
      setRadarError(err instanceof Error ? err.message : String(err));
    } finally {
      setProbing(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "radar") {
      void runProbe();
    }
  }, [tab, runProbe]);

  useEffect(() => {
    if (!autoPoll || tab !== "radar") return;
    const id = window.setInterval(() => {
      void runProbe();
    }, 15_000);
    return () => window.clearInterval(id);
  }, [autoPoll, tab, runProbe]);

  const copyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? null : curr));
    }, 1200);
  };

  const targets = settings.industrialTargets ?? [];

  const handleAddTarget = async (e: React.FormEvent) => {
    e.preventDefault();
    const host = devHost.trim();
    if (!host) return;
    const parsedPort = devPort.trim() ? Number(devPort.trim()) : null;
    const port =
      parsedPort && Number.isFinite(parsedPort) && parsedPort >= 1 && parsedPort <= 65535
        ? Math.round(parsedPort)
        : null;
    const newTarget: IndustrialTargetDevice = {
      id: `dev-${Date.now().toString(36)}`,
      label: devLabel.trim() || host,
      host,
      port,
      protocol: devProto,
    };
    const nextTargets = [...targets, newTarget].slice(0, 24);
    setDevLabel("");
    setDevHost("");
    setDevPort("");
    await onUpdateSettings({
      ...settings,
      industrialTargets: nextTargets,
    });
    window.setTimeout(() => {
      void runProbe();
    }, 120);
  };

  const handleDeleteTarget = async (id: string) => {
    const nextTargets = targets.filter((t) => t.id !== id);
    await onUpdateSettings({
      ...settings,
      industrialTargets: nextTargets,
    });
    window.setTimeout(() => {
      void runProbe();
    }, 120);
  };

  // --- Engineering Calculator state ---
  const [calcSection, setCalcSection] = useState<CalcSection>("takt");
  const [cycleSec, setCycleSec] = useState("12");
  const [oeePct, setOeePct] = useState("85");
  const [shiftHours, setShiftHours] = useState("8");
  const [unitPair, setUnitPair] = useState<UnitPair>("mm_in");
  const [unitInput, setUnitInput] = useState("25.4");
  const [boreMm, setBoreMm] = useState("50");
  const [rodMm, setRodMm] = useState("20");
  const [pressureBar, setPressureBar] = useState("6");

  const taktStats = useMemo(() => {
    const c = Math.max(0.1, Number(cycleSec) || 0);
    const oee = Math.max(1, Math.min(100, Number(oeePct) || 0));
    const hrs = Math.max(0.5, Number(shiftHours) || 0);
    const theoUph = c > 0 ? 3600 / c : 0;
    const effUph = theoUph * (oee / 100);
    const shiftOut = effUph * hrs;
    return { theoUph, effUph, shiftOut };
  }, [cycleSec, oeePct, shiftHours]);

  const unitResult = useMemo(() => {
    const v = Number(unitInput);
    if (!Number.isFinite(v)) {
      return { fwd: "--", rev: "--" };
    }
    switch (unitPair) {
      case "mm_in":
        return {
          fwd: `${v} mm = ${(v / 25.4).toFixed(4)} in`,
          rev: `${v} in = ${(v * 25.4).toFixed(2)} mm`,
        };
      case "bar_psi":
        return {
          fwd: `${v} bar = ${(v * 14.5038).toFixed(2)} psi`,
          rev: `${v} psi = ${(v / 14.5038).toFixed(3)} bar`,
        };
      case "nm_lbft":
        return {
          fwd: `${v} Nm = ${(v * 0.737562).toFixed(2)} lb·ft`,
          rev: `${v} lb·ft = ${(v / 0.737562).toFixed(2)} Nm`,
        };
      case "c_f":
        return {
          fwd: `${v} °C = ${((v * 9) / 5 + 32).toFixed(1)} °F`,
          rev: `${v} °F = ${(((v - 32) * 5) / 9).toFixed(1)} °C`,
        };
      case "kw_hp":
        return {
          fwd: `${v} kW = ${(v * 1.34102).toFixed(2)} HP`,
          rev: `${v} HP = ${(v / 1.34102).toFixed(2)} kW`,
        };
    }
  }, [unitInput, unitPair]);

  const pneumaticStats = useMemo(() => {
    const d = Math.max(1, Number(boreMm) || 0);
    const r = Math.max(0, Math.min(d - 1, Number(rodMm) || 0));
    const p = Math.max(0, Number(pressureBar) || 0);
    // Area in mm²; 1 bar = 0.1 N/mm²
    const areaPush = Math.PI * (d / 2) * (d / 2);
    const areaPull = Math.max(0, areaPush - Math.PI * (r / 2) * (r / 2));
    const pushN = areaPush * p * 0.1;
    const pullN = areaPull * p * 0.1;
    const pushKgf = pushN / 9.80665;
    const pullKgf = pullN / 9.80665;
    return { pushN, pullN, pushKgf, pullKgf };
  }, [boreMm, rodMm, pressureBar]);

  // --- Pitch Shield (Allowlist) state ---
  const openWindows = useMemo(() => {
    const flat: Array<{
      hwnd: number;
      appName: string;
      title: string;
      isActive: boolean;
      isMinimized: boolean;
    }> = [];
    for (const group of apps) {
      for (const w of group.windows) {
        flat.push({
          hwnd: w.hwnd,
          appName: w.appName || group.appName,
          title: w.title || group.appName,
          isActive: w.isActive,
          isMinimized: w.isMinimized,
        });
      }
    }
    return flat.sort((a, b) => Number(b.isActive) - Number(a.isActive));
  }, [apps]);

  const [allowedHwnds, setAllowedHwnds] = useState<number[]>([]);
  const [pitchBusy, setPitchBusy] = useState(false);
  const [pitchFeedback, setPitchFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (allowedHwnds.length === 0 && openWindows.length > 0) {
      const active = openWindows.find((w) => w.isActive) ?? openWindows[0];
      if (active) {
        setAllowedHwnds([active.hwnd]);
      }
    }
  }, [openWindows, allowedHwnds.length]);

  const toggleAllowedHwnd = (hwnd: number) => {
    setAllowedHwnds((prev) =>
      prev.includes(hwnd) ? prev.filter((id) => id !== hwnd) : [...prev, hwnd]
    );
  };

  const handleTogglePitch = async (enable: boolean) => {
    setPitchBusy(true);
    setPitchFeedback(null);
    try {
      const count = await dockBridge.toggleClientPitchMode(
        enable,
        enable ? allowedHwnds : []
      );
      setPitchFeedback(
        enable
          ? isTr
            ? `${count} pencere gizlendi. İzin verilenler ekranda.`
            : `${count} window(s) minimized. Allowlist stays visible.`
          : isTr
          ? `${count} pencere geri getirildi.`
          : `${count} window(s) restored.`
      );
    } catch (err) {
      setPitchFeedback(err instanceof Error ? err.message : String(err));
    } finally {
      setPitchBusy(false);
    }
  };

  return (
    <div className="popover-body ind-pop">
      <div className="ind-pop-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "radar"}
          className={`ind-pop-tab ${tab === "radar" ? "is-active" : ""}`}
          onClick={() => setTab("radar")}
        >
          <Network size={12} />
          <span>{isTr ? "NIC & PLC" : "NIC & PLC"}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "calc"}
          className={`ind-pop-tab ${tab === "calc" ? "is-active" : ""}`}
          onClick={() => setTab("calc")}
        >
          <Calculator size={12} />
          <span>{isTr ? "Müh. Hesap" : "Eng Calc"}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "pitch"}
          className={`ind-pop-tab ${tab === "pitch" ? "is-active" : ""} ${
            settings.clientPitchMode ? "is-pitch-live" : ""
          }`}
          onClick={() => setTab("pitch")}
        >
          {settings.clientPitchMode ? <ShieldCheck size={12} /> : <Shield size={12} />}
          <span>{isTr ? "Sunum Kalkanı" : "Pitch Shield"}</span>
        </button>
      </div>

      {tab === "radar" && (
        <div className="ind-pop-section">
          <div className="ind-pop-bar">
            <span className="ind-pop-heading">
              {isTr ? "Aktif Ağ Kartları (IPv4)" : "Active Adapters (IPv4)"}
            </span>
            <div className="ind-pop-bar-actions">
              <label className="ind-pop-auto-toggle" title="Optional 15s ICMP/TCP refresh">
                <input
                  type="checkbox"
                  checked={autoPoll}
                  onChange={(e) => setAutoPoll(e.target.checked)}
                />
                <span>Auto 15s</span>
              </label>
              <button
                type="button"
                className="settings-btn"
                disabled={probing}
                onClick={() => void runProbe()}
              >
                <RefreshCw size={11} className={probing ? "is-spinning" : ""} />
                <span>{isTr ? "Kontrol" : "Probe"}</span>
              </button>
            </div>
          </div>

          {radarError && <div className="ind-pop-error">{radarError}</div>}

          <div className="ind-nic-list">
            {(netSnap?.adapters ?? []).length === 0 ? (
              <span className="settings-hint">
                {probing
                  ? isTr
                    ? "Ağ adaptörleri okunuyor..."
                    : "Reading network adapters..."
                  : isTr
                  ? "Aktif IPv4 adaptörü bulunamadı."
                  : "No active IPv4 adapters detected."}
              </span>
            ) : (
              (netSnap?.adapters ?? []).map((ad) => (
                <div key={`${ad.name}-${ad.ipv4}`} className="ind-nic-row">
                  <div className="ind-nic-meta">
                    <span className="ind-nic-name">
                      {ad.isEthernet ? <Cable size={11} /> : <Wifi size={11} />}
                      <strong>{ad.name}</strong>
                    </span>
                    <span className="ind-nic-ip">
                      {ad.ipv4}/{ad.prefixLen}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="settings-icon-btn"
                    title={`Copy ${ad.ipv4}`}
                    onClick={() => copyText(`nic-${ad.ipv4}`, ad.ipv4)}
                  >
                    {copiedKey === `nic-${ad.ipv4}` ? (
                      <Check size={11} />
                    ) : (
                      <Copy size={11} />
                    )}
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="ind-pop-bar">
            <span className="ind-pop-heading">
              {isTr ? "Kayıtlı PLC / Robot / HMI" : "Configured PLC / Robot / HMI"}
            </span>
            {netSnap && netSnap.totalCount > 0 && (
              <span className="ind-pop-count">
                {netSnap.onlineCount}/{netSnap.totalCount} online
              </span>
            )}
          </div>

          <div className="ind-device-list">
            {targets.length === 0 ? (
              <span className="settings-hint">
                {isTr
                  ? "Ağ taraması kapalı (güvenli). Yalnızca eklediğiniz PLC/HMI IP'leri sorgulanır."
                  : "No subnet scanning (safe). Only endpoints you add below are probed."}
              </span>
            ) : (
              targets.map((target) => {
                const live = netSnap?.devices.find((d) => d.id === target.id);
                return (
                  <div key={target.id} className="ind-device-row">
                    <span
                      className={`ind-status-dot ${
                        live ? (live.online ? "is-up" : "is-down") : "is-idle"
                      }`}
                    />
                    <div className="ind-device-main">
                      <span className="ind-device-label">
                        <strong>{target.label}</strong>
                        <span className="ind-proto-badge">
                          {target.protocol.toUpperCase()}
                        </span>
                      </span>
                      <span className="ind-device-sub">
                        {target.host}
                        {target.port ? `:${target.port}` : ""} ·{" "}
                        {live?.detail ?? (isTr ? "Bekliyor" : "Pending")}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="note-del-btn"
                      title={isTr ? "Sil" : "Remove"}
                      onClick={() => void handleDeleteTarget(target.id)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <form className="ind-add-form" onSubmit={(e) => void handleAddTarget(e)}>
            <div className="ind-add-row">
              <input
                type="text"
                className="notes-input"
                placeholder={isTr ? "Etiket (örn. Hat-1 PLC)" : "Label (e.g. Cell-1 PLC)"}
                value={devLabel}
                onChange={(e) => setDevLabel(e.target.value)}
              />
              <input
                type="text"
                className="notes-input"
                placeholder="192.168.1.10"
                value={devHost}
                onChange={(e) => setDevHost(e.target.value)}
                required
              />
            </div>
            <div className="ind-add-row">
              <select
                className="notes-input ind-select"
                value={devProto}
                onChange={(e) => setDevProto(e.target.value)}
              >
                {PROTOCOL_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {devProto === "tcp" && (
                <input
                  type="number"
                  min={1}
                  max={65535}
                  className="notes-input ind-port-input"
                  placeholder="Port"
                  value={devPort}
                  onChange={(e) => setDevPort(e.target.value)}
                />
              )}
              <button type="submit" className="notes-add-btn" title="Add device">
                <Plus size={14} />
              </button>
            </div>
          </form>
        </div>
      )}

      {tab === "calc" && (
        <div className="ind-pop-section">
          <div className="ind-subpills">
            {(
              [
                ["takt", "Takt / UPH"],
                ["units", isTr ? "Birim" : "Units"],
                ["tap", isTr ? "Metrik Kılavuz" : "Metric Tap"],
                ["pneumatic", isTr ? "Pnömatik" : "Pneumatic"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`ind-subpill ${calcSection === id ? "is-active" : ""}`}
                onClick={() => setCalcSection(id)}
              >
                {label}
              </button>
            ))}
          </div>

          {calcSection === "takt" && (
            <div className="ind-calc-card">
              <div className="ind-field-grid">
                <label className="ind-field">
                  <span>{isTr ? "Çevrim (sn)" : "Cycle (sec)"}</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    className="notes-input"
                    value={cycleSec}
                    onChange={(e) => setCycleSec(e.target.value)}
                  />
                </label>
                <label className="ind-field">
                  <span>OEE (%)</span>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    className="notes-input"
                    value={oeePct}
                    onChange={(e) => setOeePct(e.target.value)}
                  />
                </label>
                <label className="ind-field">
                  <span>{isTr ? "Vardiya (sa)" : "Shift (hr)"}</span>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    className="notes-input"
                    value={shiftHours}
                    onChange={(e) => setShiftHours(e.target.value)}
                  />
                </label>
              </div>
              <div className="ind-kpi-grid">
                <div className="ind-kpi">
                  <span>{isTr ? "Teorik UPH" : "Theoretical UPH"}</span>
                  <strong>{taktStats.theoUph.toFixed(1)}</strong>
                </div>
                <div className="ind-kpi is-highlight">
                  <span>{isTr ? "Efektif UPH" : "Effective UPH"}</span>
                  <strong>{taktStats.effUph.toFixed(1)}</strong>
                </div>
                <div className="ind-kpi">
                  <span>{isTr ? "Vardiya Adet" : "Shift Output"}</span>
                  <strong>{Math.round(taktStats.shiftOut).toLocaleString()}</strong>
                </div>
              </div>
            </div>
          )}

          {calcSection === "units" && (
            <div className="ind-calc-card">
              <div className="ind-add-row">
                <select
                  className="notes-input ind-select"
                  value={unitPair}
                  onChange={(e) => setUnitPair(e.target.value as UnitPair)}
                >
                  <option value="mm_in">mm ↔ inch</option>
                  <option value="bar_psi">bar ↔ psi</option>
                  <option value="nm_lbft">Nm ↔ lb·ft</option>
                  <option value="c_f">°C ↔ °F</option>
                  <option value="kw_hp">kW ↔ HP</option>
                </select>
                <input
                  type="number"
                  step="any"
                  className="notes-input"
                  value={unitInput}
                  onChange={(e) => setUnitInput(e.target.value)}
                />
              </div>
              <div className="ind-unit-out">
                <div className="ind-unit-row">
                  <span>{unitResult.fwd}</span>
                  <button
                    type="button"
                    className="settings-icon-btn"
                    onClick={() => copyText("u-fwd", unitResult.fwd)}
                  >
                    {copiedKey === "u-fwd" ? <Check size={11} /> : <Copy size={11} />}
                  </button>
                </div>
                <div className="ind-unit-row">
                  <span>{unitResult.rev}</span>
                  <button
                    type="button"
                    className="settings-icon-btn"
                    onClick={() => copyText("u-rev", unitResult.rev)}
                  >
                    {copiedKey === "u-rev" ? <Check size={11} /> : <Copy size={11} />}
                  </button>
                </div>
              </div>
            </div>
          )}

          {calcSection === "tap" && (
            <div className="ind-tap-table">
              <div className="ind-tap-head">
                <span>ISO</span>
                <span>{isTr ? "Adım" : "Pitch"}</span>
                <span>{isTr ? "Matkap" : "Drill"}</span>
                <span>{isTr ? "Boşluk" : "Clear"}</span>
              </div>
              {METRIC_TAP_TABLE.map((row) => (
                <div key={row.size} className="ind-tap-row">
                  <strong>{row.size}</strong>
                  <span>{row.pitch}</span>
                  <span className="ind-tap-drill">Ø{row.drill}</span>
                  <span>Ø{row.clearance}</span>
                </div>
              ))}
            </div>
          )}

          {calcSection === "pneumatic" && (
            <div className="ind-calc-card">
              <div className="ind-field-grid">
                <label className="ind-field">
                  <span>{isTr ? "Çap (mm)" : "Bore (mm)"}</span>
                  <input
                    type="number"
                    min="4"
                    className="notes-input"
                    value={boreMm}
                    onChange={(e) => setBoreMm(e.target.value)}
                  />
                </label>
                <label className="ind-field">
                  <span>{isTr ? "Mil (mm)" : "Rod (mm)"}</span>
                  <input
                    type="number"
                    min="0"
                    className="notes-input"
                    value={rodMm}
                    onChange={(e) => setRodMm(e.target.value)}
                  />
                </label>
                <label className="ind-field">
                  <span>{isTr ? "Basınç (bar)" : "Press (bar)"}</span>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    className="notes-input"
                    value={pressureBar}
                    onChange={(e) => setPressureBar(e.target.value)}
                  />
                </label>
              </div>
              <div className="ind-kpi-grid ind-kpi-two">
                <div className="ind-kpi is-highlight">
                  <span>{isTr ? "İtme Kuvveti" : "Push Force"}</span>
                  <strong>{Math.round(pneumaticStats.pushN)} N</strong>
                  <small>{pneumaticStats.pushKgf.toFixed(1)} kgf</small>
                </div>
                <div className="ind-kpi">
                  <span>{isTr ? "Çekme Kuvveti" : "Pull Force"}</span>
                  <strong>{Math.round(pneumaticStats.pullN)} N</strong>
                  <small>{pneumaticStats.pullKgf.toFixed(1)} kgf</small>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "pitch" && (
        <div className="ind-pop-section">
          <div className="ind-pitch-banner">
            <div className="ind-pitch-head">
              {settings.clientPitchMode ? (
                <ShieldCheck size={14} className="widget-accent-green" />
              ) : (
                <Activity size={14} className="widget-accent-amber" />
              )}
              <strong>
                {settings.clientPitchMode
                  ? isTr
                    ? "Sunum Kalkanı Aktif"
                    : "Pitch Shield Active"
                  : isTr
                  ? "İzin Listesi (Allowlist) Sunum Modu"
                  : "Allowlist Client-Safe Pitch Mode"}
              </strong>
            </div>
            <span className="settings-hint">
              {isTr
                ? "Sadece işaretlediğiniz pencereler ekranda kalır; diğer tüm pencereler tek tıkla güvenle simge durumuna alınır."
                : "Only checked windows remain visible; every other desktop window is safely minimized until restored."}
            </span>
          </div>

          <div className="ind-window-list">
            {openWindows.length === 0 ? (
              <span className="settings-hint">
                {isTr ? "Açık masaüstü penceresi yok." : "No open desktop windows detected."}
              </span>
            ) : (
              openWindows.map((win) => {
                const checked = allowedHwnds.includes(win.hwnd);
                return (
                  <label
                    key={win.hwnd}
                    className={`ind-window-row ${checked ? "is-allowed" : ""}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleAllowedHwnd(win.hwnd)}
                    />
                    <span className="ind-window-meta">
                      <strong>{win.appName}</strong>
                      <span>{win.title}</span>
                    </span>
                    <span className="ind-window-badge">
                      {checked ? <Eye size={11} /> : <EyeOff size={11} />}
                    </span>
                  </label>
                );
              })
            )}
          </div>

          {pitchFeedback && <div className="ind-pitch-feedback">{pitchFeedback}</div>}

          <div className="ind-pitch-actions">
            {!settings.clientPitchMode ? (
              <button
                type="button"
                className="vibe-main-btn"
                disabled={pitchBusy || openWindows.length === 0}
                onClick={() => void handleTogglePitch(true)}
              >
                <Shield size={13} />
                <span>
                  {isTr
                    ? `Sunum Kalkanını Aç (${allowedHwnds.length} izinli)`
                    : `Activate Pitch Shield (${allowedHwnds.length} allowed)`}
                </span>
              </button>
            ) : (
              <button
                type="button"
                className="vibe-main-btn is-pitch-restore"
                disabled={pitchBusy}
                onClick={() => void handleTogglePitch(false)}
              >
                <ShieldCheck size={13} />
                <span>
                  {isTr ? "Pencereleri Geri Getir" : "Restore Hidden Windows"}
                </span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
