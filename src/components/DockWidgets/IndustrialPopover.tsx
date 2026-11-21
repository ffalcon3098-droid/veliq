import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Binary,
  Cable,
  Calculator,
  Check,
  Copy,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Network,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  Trash2,
  Usb,
  Wifi,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import {
  buildIndustrialHandoverReport,
  calcQuoteMargin,
  calcThreePhaseMotor,
  computeModbusCrc16,
  lookupIso286Fit,
  registersToFloat32,
  scaleAnalog420mA,
  type Iso286FitCode,
} from "../../kits/industrialCalc";
import type {
  AppGroup,
  DockSettings,
  IndustrialNetworkSnapshot,
  IndustrialTargetDevice,
  QuickNote,
} from "../../types/dock";

interface IndustrialPopoverProps {
  initialTab: "radar" | "plc" | "calc" | "pitch";
  settings: DockSettings;
  apps: AppGroup[];
  notes?: QuickNote[];
  onUpdateSettings: (next: DockSettings) => Promise<void> | void;
}

type IndTab = "radar" | "plc" | "calc" | "pitch";
type CalcSection = "takt" | "iso" | "motor" | "units" | "tap" | "pneumatic" | "quote";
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
  notes = [],
  onUpdateSettings,
}) => {
  const isTr = settings.language === "tr";
  const [tab, setTab] = useState<IndTab>(initialTab);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const copyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? null : curr));
    }, 1300);
  };

  // =========================================================================
  // TAB 1: NIC, COM SERIAL & PLC RADAR + HANDOVER REPORT (I1 + I3)
  // =========================================================================
  const [netSnap, setNetSnap] = useState<IndustrialNetworkSnapshot | null>(null);
  const [probing, setProbing] = useState(false);
  const [autoPoll, setAutoPoll] = useState(false);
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
    const id = window.setInterval(() => void runProbe(), 15_000);
    return () => window.clearInterval(id);
  }, [autoPoll, tab, runProbe]);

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
    await onUpdateSettings({ ...settings, industrialTargets: nextTargets });
    window.setTimeout(() => void runProbe(), 120);
  };

  const handleDeleteTarget = async (id: string) => {
    const nextTargets = targets.filter((t) => t.id !== id);
    await onUpdateSettings({ ...settings, industrialTargets: nextTargets });
    window.setTimeout(() => void runProbe(), 120);
  };

  const handleCopyHandover = () => {
    const md = buildIndustrialHandoverReport(netSnap, notes);
    copyText("handover-md", md);
  };

  // =========================================================================
  // TAB 2: PLC DATA, 4–20mA SCALER, 16-BIT MASK, FLOAT32 & CRC-16 (I1)
  // =========================================================================
  const [analogMa, setAnalogMa] = useState("12");
  const [analogMin, setAnalogMin] = useState("0");
  const [analogMax, setAnalogMax] = useState("10");
  const analogOut = useMemo(
    () => scaleAnalog420mA(Number(analogMa) || 0, Number(analogMin) || 0, Number(analogMax) || 100),
    [analogMa, analogMin, analogMax]
  );

  const [bitWord, setBitWord] = useState(0x00a5);
  const [reg0Hex, setReg0Hex] = useState("4148");
  const [reg1Hex, setReg1Hex] = useState("0000");
  const [swapWords, setSwapWords] = useState(false);
  const floatVal = useMemo(() => {
    const r0 = parseInt(reg0Hex.replace(/[^0-9a-fA-F]/g, "") || "0", 16);
    const r1 = parseInt(reg1Hex.replace(/[^0-9a-fA-F]/g, "") || "0", 16);
    return registersToFloat32(r0, r1, swapWords);
  }, [reg0Hex, reg1Hex, swapWords]);

  const [crcHexInput, setCrcHexInput] = useState("01 03 00 00 00 0A");
  const crcOut = useMemo(() => computeModbusCrc16(crcHexInput), [crcHexInput]);

  // =========================================================================
  // TAB 3: ENGINEERING & B2B QUOTE / BOM CALCULATOR (I2 + I4)
  // =========================================================================
  const [calcSection, setCalcSection] = useState<CalcSection>("takt");
  const [cycleSec, setCycleSec] = useState("12");
  const [oeePct, setOeePct] = useState("85");
  const [shiftHours, setShiftHours] = useState("8");
  const [isoDia, setIsoDia] = useState("25");
  const [isoFit, setIsoFit] = useState<Iso286FitCode>("H7/g6");
  const [motorKw, setMotorKw] = useState("7.5");
  const [motorV, setMotorV] = useState("400");
  const [motorPf, setMotorPf] = useState("0.85");
  const [unitPair, setUnitPair] = useState<UnitPair>("mm_in");
  const [unitInput, setUnitInput] = useState("25.4");
  const [boreMm, setBoreMm] = useState("50");
  const [rodMm, setRodMm] = useState("20");
  const [pressureBar, setPressureBar] = useState("6");
  const [qMat, setQMat] = useState("4200");
  const [qHours, setQHours] = useState("24");
  const [qRate, setQRate] = useState("45");
  const [qOver, setQOver] = useState("15");
  const [qMargin, setQMargin] = useState("30");
  const [qDisc, setQDisc] = useState("10");

  const taktStats = useMemo(() => {
    const c = Math.max(0.1, Number(cycleSec) || 0);
    const oee = Math.max(1, Math.min(100, Number(oeePct) || 0));
    const hrs = Math.max(0.5, Number(shiftHours) || 0);
    const theoUph = c > 0 ? 3600 / c : 0;
    const effUph = theoUph * (oee / 100);
    return { theoUph, effUph, shiftOut: effUph * hrs };
  }, [cycleSec, oeePct, shiftHours]);

  const isoResult = useMemo(() => lookupIso286Fit(Number(isoDia) || 25, isoFit), [isoDia, isoFit]);
  const motorResult = useMemo(
    () => calcThreePhaseMotor(Number(motorKw) || 0, Number(motorV) || 400, Number(motorPf) || 0.85),
    [motorKw, motorV, motorPf]
  );
  const quoteResult = useMemo(
    () =>
      calcQuoteMargin(
        Number(qMat) || 0,
        Number(qHours) || 0,
        Number(qRate) || 0,
        Number(qOver) || 0,
        Number(qMargin) || 0,
        Number(qDisc) || 0
      ),
    [qMat, qHours, qRate, qOver, qMargin, qDisc]
  );

  const unitResult = useMemo(() => {
    const v = Number(unitInput);
    if (!Number.isFinite(v)) return { fwd: "--", rev: "--" };
    switch (unitPair) {
      case "mm_in":
        return { fwd: `${v} mm = ${(v / 25.4).toFixed(4)} in`, rev: `${v} in = ${(v * 25.4).toFixed(2)} mm` };
      case "bar_psi":
        return { fwd: `${v} bar = ${(v * 14.5038).toFixed(2)} psi`, rev: `${v} psi = ${(v / 14.5038).toFixed(3)} bar` };
      case "nm_lbft":
        return { fwd: `${v} Nm = ${(v * 0.737562).toFixed(2)} lb·ft`, rev: `${v} lb·ft = ${(v / 0.737562).toFixed(2)} Nm` };
      case "c_f":
        return { fwd: `${v} °C = ${((v * 9) / 5 + 32).toFixed(1)} °F`, rev: `${v} °F = ${(((v - 32) * 5) / 9).toFixed(1)} °C` };
      case "kw_hp":
        return { fwd: `${v} kW = ${(v * 1.34102).toFixed(2)} HP`, rev: `${v} HP = ${(v / 1.34102).toFixed(2)} kW` };
    }
  }, [unitInput, unitPair]);

  const pneumaticStats = useMemo(() => {
    const d = Math.max(1, Number(boreMm) || 0);
    const r = Math.max(0, Math.min(d - 1, Number(rodMm) || 0));
    const p = Math.max(0, Number(pressureBar) || 0);
    const areaPush = Math.PI * (d / 2) * (d / 2);
    const areaPull = Math.max(0, areaPush - Math.PI * (r / 2) * (r / 2));
    const pushN = areaPush * p * 0.1;
    const pullN = areaPull * p * 0.1;
    return { pushN, pullN, pushKgf: pushN / 9.80665, pullKgf: pullN / 9.80665 };
  }, [boreMm, rodMm, pressureBar]);

  // =========================================================================
  // TAB 4: ALLOWLIST PITCH SHIELD + COMPANION REMOTE (I4)
  // =========================================================================
  const openWindows = useMemo(() => {
    const flat: Array<{ hwnd: number; appName: string; title: string; isActive: boolean }> = [];
    for (const group of apps) {
      for (const w of group.windows) {
        flat.push({
          hwnd: w.hwnd,
          appName: w.appName || group.appName,
          title: w.title || group.appName,
          isActive: w.isActive,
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
      if (active) setAllowedHwnds([active.hwnd]);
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
      const count = await dockBridge.toggleClientPitchMode(enable, enable ? allowedHwnds : []);
      setPitchFeedback(
        enable
          ? isTr
            ? `${count} pencere gizlendi. İzinliler ekranda & Companion Pitch Remote aktif.`
            : `${count} window(s) minimized. Allowlist visible & Companion Pitch Remote armed.`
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
      <div className="ind-tab-bar-4" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "radar"}
          className={`gm-tab-btn ${tab === "radar" ? "is-active" : ""}`}
          onClick={() => setTab("radar")}
        >
          <Network size={12} />
          <span>{isTr ? "NIC / COM" : "NIC / COM"}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "plc"}
          className={`gm-tab-btn ${tab === "plc" ? "is-active" : ""}`}
          onClick={() => setTab("plc")}
        >
          <Binary size={12} />
          <span>4-20mA / PLC</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "calc"}
          className={`gm-tab-btn ${tab === "calc" ? "is-active" : ""}`}
          onClick={() => setTab("calc")}
        >
          <Calculator size={12} />
          <span>{isTr ? "Müh & BOM" : "Eng & BOM"}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "pitch"}
          className={`gm-tab-btn ${tab === "pitch" ? "is-active" : ""} ${
            settings.clientPitchMode ? "is-pitch-live" : ""
          }`}
          onClick={() => setTab("pitch")}
        >
          {settings.clientPitchMode ? <ShieldCheck size={12} /> : <Shield size={12} />}
          <span>{isTr ? "Sunum" : "Pitch"}</span>
        </button>
      </div>

      {/* ================= TAB 1: NIC, COM SERIAL & PLC RADAR + HANDOVER ================= */}
      {tab === "radar" && (
        <div className="ind-pop-section gm-scroll-col">
          <div className="ind-pop-bar">
            <span className="ind-pop-heading">
              {isTr ? "Aktif Ağ Kartları & COM Portları" : "Active NICs & COM Ports"}
            </span>
            <div className="ind-pop-bar-actions">
              <button
                type="button"
                className="settings-icon-btn"
                title="Open Windows Network Connections (ncpa.cpl)"
                onClick={() => void dockBridge.openNetworkAdapters()}
              >
                <ExternalLink size={11} />
              </button>
              <button
                type="button"
                className="settings-btn"
                title={isTr ? "Vardiya / Devreye Alma Raporunu Kopyala (Markdown)" : "Copy Shift Handover Report (Markdown)"}
                onClick={handleCopyHandover}
              >
                {copiedKey === "handover-md" ? <Check size={11} /> : <FileText size={11} />}
                <span>{copiedKey === "handover-md" ? (isTr ? "Kopyalandı" : "Copied") : (isTr ? "Rapor" : "Report")}</span>
              </button>
              <button
                type="button"
                className="settings-btn"
                disabled={probing}
                onClick={() => void runProbe()}
              >
                <RefreshCw size={11} className={probing ? "is-spinning" : ""} />
                <span>{isTr ? "Yokla" : "Probe"}</span>
              </button>
            </div>
          </div>

          {radarError && <div className="ind-pop-error">{radarError}</div>}

          <div className="ind-nic-list">
            {(netSnap?.adapters ?? []).length === 0 ? (
              <span className="settings-hint">
                {probing ? "Reading adapters..." : "No active IPv4 adapters."}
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
                    onClick={() => copyText(`nic-${ad.ipv4}`, ad.ipv4)}
                  >
                    {copiedKey === `nic-${ad.ipv4}` ? <Check size={11} /> : <Copy size={11} />}
                  </button>
                </div>
              ))
            )}
          </div>

          {/* Live COM / USB-RS485 Serial Ports */}
          <div className="ind-com-strip">
            <span className="ind-com-label">
              <Usb size={11} /> COM:
            </span>
            {(netSnap?.serialPorts ?? []).length === 0 ? (
              <span className="settings-hint">{isTr ? "Seri port yok" : "No COM ports"}</span>
            ) : (
              (netSnap?.serialPorts ?? []).map((sp) => (
                <button
                  key={sp.port}
                  type="button"
                  className="ind-com-chip"
                  title={`${sp.port} (${sp.devicePath}) — Click to copy`}
                  onClick={() => copyText(`com-${sp.port}`, sp.port)}
                >
                  {copiedKey === `com-${sp.port}` ? `${sp.port} ✓` : sp.port}
                </button>
              ))
            )}
          </div>

          <div className="ind-pop-bar">
            <span className="ind-pop-heading">
              {isTr ? "Kayıtlı PLC / Robot / HMI" : "Configured PLC / Robot / HMI"}
            </span>
            <div className="ind-pop-bar-actions">
              <label className="ind-pop-auto-toggle">
                <input
                  type="checkbox"
                  checked={autoPoll}
                  onChange={(e) => setAutoPoll(e.target.checked)}
                />
                <span>Auto 15s</span>
              </label>
              {netSnap && netSnap.totalCount > 0 && (
                <span className="ind-pop-count">
                  {netSnap.onlineCount}/{netSnap.totalCount}
                </span>
              )}
            </div>
          </div>

          <div className="ind-device-list">
            {targets.length === 0 ? (
              <span className="settings-hint">
                {isTr
                  ? "Ağ taraması kapalı (OT güvenli). Yalnızca eklediğiniz PLC/HMI IP'leri yoklanır."
                  : "No subnet scanning (OT safe). Only endpoints you add below are probed."}
              </span>
            ) : (
              targets.map((target) => {
                const live = netSnap?.devices.find((d) => d.id === target.id);
                const mismatch = Boolean(live?.subnetMismatch && !live.online);
                return (
                  <div key={target.id} className={`ind-device-row ${mismatch ? "is-mismatch" : ""}`}>
                    <span
                      className={`ind-status-dot ${
                        live ? (live.online ? "is-up" : "is-down") : "is-idle"
                      }`}
                    />
                    <div className="ind-device-main">
                      <span className="ind-device-label">
                        <strong>{target.label}</strong>
                        <span className="ind-proto-badge">{target.protocol.toUpperCase()}</span>
                        {mismatch && (
                          <span className="ind-mismatch-badge" title="PC NIC is on a different subnet">
                            <AlertTriangle size={9} /> Subnet
                          </span>
                        )}
                      </span>
                      <span className="ind-device-sub">
                        {target.host}
                        {target.port ? `:${target.port}` : ""} · {live?.detail ?? "Pending"}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="note-del-btn"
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
                placeholder={isTr ? "Etiket (Hat-1 S7)" : "Label (Cell-1 PLC)"}
                value={devLabel}
                onChange={(e) => setDevLabel(e.target.value)}
              />
              <input
                type="text"
                className="notes-input"
                placeholder="192.168.0.10"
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
              <button type="submit" className="notes-add-btn">
                <Plus size={14} />
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================= TAB 2: 4–20mA SCALER, 16-BIT MASK, FLOAT32 & CRC-16 ================= */}
      {tab === "plc" && (
        <div className="ind-pop-section gm-scroll-col">
          <div className="ind-calc-card">
            <span className="ind-pop-heading">
              4–20 mA ↔ PLC Raw (Siemens 27648 / 15-Bit)
            </span>
            <div className="ind-field-grid">
              <label className="ind-field">
                <span>Signal (mA)</span>
                <input
                  type="number"
                  step="0.1"
                  className="notes-input"
                  value={analogMa}
                  onChange={(e) => setAnalogMa(e.target.value)}
                />
              </label>
              <label className="ind-field">
                <span>Min Eng</span>
                <input
                  type="number"
                  step="any"
                  className="notes-input"
                  value={analogMin}
                  onChange={(e) => setAnalogMin(e.target.value)}
                />
              </label>
              <label className="ind-field">
                <span>Max Eng</span>
                <input
                  type="number"
                  step="any"
                  className="notes-input"
                  value={analogMax}
                  onChange={(e) => setAnalogMax(e.target.value)}
                />
              </label>
            </div>
            <div className="ind-kpi-grid">
              <div className="ind-kpi is-highlight">
                <span>Eng Value ({analogOut.pct.toFixed(1)}%)</span>
                <strong>{analogOut.eng.toFixed(2)}</strong>
              </div>
              <div className="ind-kpi">
                <span>Siemens S7</span>
                <strong>{analogOut.siemensRaw}</strong>
              </div>
              <div className="ind-kpi">
                <span>15-Bit Raw</span>
                <strong>{analogOut.raw15Bit}</strong>
              </div>
            </div>
          </div>

          <div className="ind-calc-card">
            <div className="ind-pop-bar">
              <span className="ind-pop-heading">16-Bit Word Mask</span>
              <span className="gm-countdown">
                0x{bitWord.toString(16).toUpperCase().padStart(4, "0")} · {bitWord}
              </span>
            </div>
            <div className="ind-bit-grid">
              {Array.from({ length: 16 }, (_, idx) => {
                const bit = 15 - idx;
                const on = ((bitWord >> bit) & 1) === 1;
                return (
                  <button
                    key={bit}
                    type="button"
                    className={`ind-bit-cell ${on ? "is-on" : ""}`}
                    onClick={() => setBitWord((w) => w ^ (1 << bit))}
                    title={`Bit ${bit}`}
                  >
                    <small>{bit}</small>
                    <b>{on ? "1" : "0"}</b>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="ind-calc-card">
            <div className="ind-pop-bar">
              <span className="ind-pop-heading">IEEE-754 Float32 (2×16-Bit Reg)</span>
              <label className="ind-pop-auto-toggle">
                <input
                  type="checkbox"
                  checked={swapWords}
                  onChange={(e) => setSwapWords(e.target.checked)}
                />
                <span>{swapWords ? "CDAB" : "ABCD"}</span>
              </label>
            </div>
            <div className="ind-add-row">
              <input
                type="text"
                className="notes-input"
                value={reg0Hex}
                onChange={(e) => setReg0Hex(e.target.value)}
                placeholder="Reg0 Hex"
              />
              <input
                type="text"
                className="notes-input"
                value={reg1Hex}
                onChange={(e) => setReg1Hex(e.target.value)}
                placeholder="Reg1 Hex"
              />
              <span className="gm-countdown">
                {Number.isFinite(floatVal) ? floatVal.toPrecision(6) : "NaN"}
              </span>
            </div>
          </div>

          <div className="ind-calc-card">
            <span className="ind-pop-heading">Modbus RTU CRC-16</span>
            <div className="ind-add-row">
              <input
                type="text"
                className="notes-input"
                value={crcHexInput}
                onChange={(e) => setCrcHexInput(e.target.value)}
                placeholder="01 03 00 00 00 0A"
              />
              {crcOut && (
                <button
                  type="button"
                  className="settings-btn"
                  onClick={() => copyText("crc", crcOut.loHiBytes)}
                >
                  {copiedKey === "crc" ? <Check size={11} /> : <Copy size={11} />}
                  <span>{crcOut.loHiBytes}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 3: ENG & B2B BOM/QUOTE CALCULATORS ================= */}
      {tab === "calc" && (
        <div className="ind-pop-section gm-scroll-col">
          <div className="ind-subpills">
            {(
              [
                ["takt", "Takt"],
                ["iso", "ISO 286"],
                ["motor", "3-Ph Motor"],
                ["quote", isTr ? "Teklif/BOM" : "Quote/BOM"],
                ["units", isTr ? "Birim" : "Units"],
                ["tap", "Tap"],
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
                  <input type="number" step="0.1" className="notes-input" value={cycleSec} onChange={(e) => setCycleSec(e.target.value)} />
                </label>
                <label className="ind-field">
                  <span>OEE (%)</span>
                  <input type="number" className="notes-input" value={oeePct} onChange={(e) => setOeePct(e.target.value)} />
                </label>
                <label className="ind-field">
                  <span>{isTr ? "Vardiya (sa)" : "Shift (hr)"}</span>
                  <input type="number" step="0.5" className="notes-input" value={shiftHours} onChange={(e) => setShiftHours(e.target.value)} />
                </label>
              </div>
              <div className="ind-kpi-grid">
                <div className="ind-kpi"><span>Theo UPH</span><strong>{taktStats.theoUph.toFixed(1)}</strong></div>
                <div className="ind-kpi is-highlight"><span>Eff UPH</span><strong>{taktStats.effUph.toFixed(1)}</strong></div>
                <div className="ind-kpi"><span>Shift</span><strong>{Math.round(taktStats.shiftOut).toLocaleString()}</strong></div>
              </div>
            </div>
          )}

          {calcSection === "iso" && (
            <div className="ind-calc-card">
              <div className="ind-add-row">
                <label className="ind-field" style={{ flex: 1 }}>
                  <span>Ø Nominal (3–180 mm)</span>
                  <input type="number" min={3} max={180} className="notes-input" value={isoDia} onChange={(e) => setIsoDia(e.target.value)} />
                </label>
                <label className="ind-field" style={{ flex: 1 }}>
                  <span>ISO 286 Fit</span>
                  <select className="notes-input ind-select" value={isoFit} onChange={(e) => setIsoFit(e.target.value as Iso286FitCode)}>
                    <option value="H7/g6">H7/g6 (Sliding)</option>
                    <option value="H7/f7">H7/f7 (Running)</option>
                    <option value="H7/h6">H7/h6 (Locational)</option>
                    <option value="H7/k6">H7/k6 (Transition)</option>
                    <option value="H7/p6">H7/p6 (Press)</option>
                  </select>
                </label>
              </div>
              <div className="ind-kpi-grid">
                <div className="ind-kpi">
                  <span>Hole (H7)</span>
                  <strong>+{isoResult.holeMaxUm}/{isoResult.holeMinUm}µm</strong>
                </div>
                <div className="ind-kpi">
                  <span>Shaft</span>
                  <strong>{isoResult.shaftMaxUm >= 0 ? "+" : ""}{isoResult.shaftMaxUm}/{isoResult.shaftMinUm}µm</strong>
                </div>
                <div className="ind-kpi is-highlight">
                  <span>{isoResult.fitType}</span>
                  <strong>{isoResult.minClearanceUm}..{isoResult.maxClearanceUm}µm</strong>
                </div>
              </div>
              <button type="button" className="settings-btn" onClick={() => copyText("iso", isoResult.callout)}>
                {copiedKey === "iso" ? <Check size={11} /> : <Copy size={11} />}
                <span>{isoResult.callout}</span>
              </button>
            </div>
          )}

          {calcSection === "motor" && (
            <div className="ind-calc-card">
              <div className="ind-field-grid">
                <label className="ind-field">
                  <span>Power (kW)</span>
                  <input type="number" step="0.5" className="notes-input" value={motorKw} onChange={(e) => setMotorKw(e.target.value)} />
                </label>
                <label className="ind-field">
                  <span>Voltage (V)</span>
                  <input type="number" className="notes-input" value={motorV} onChange={(e) => setMotorV(e.target.value)} />
                </label>
                <label className="ind-field">
                  <span>cos φ</span>
                  <input type="number" step="0.05" className="notes-input" value={motorPf} onChange={(e) => setMotorPf(e.target.value)} />
                </label>
              </div>
              <div className="ind-kpi-grid">
                <div className="ind-kpi is-highlight">
                  <span>Nominal In</span>
                  <strong>{motorResult.currentA.toFixed(1)} A</strong>
                </div>
                <div className="ind-kpi">
                  <span>Cu Cable</span>
                  <strong>{motorResult.cableMm2}</strong>
                </div>
                <div className="ind-kpi">
                  <span>Breaker</span>
                  <strong>{motorResult.breakerA} A</strong>
                </div>
              </div>
            </div>
          )}

          {calcSection === "quote" && (
            <div className="ind-calc-card">
              <div className="ind-field-grid">
                <label className="ind-field">
                  <span>{isTr ? "Malzeme/BOM" : "BOM Cost"}</span>
                  <input type="number" className="notes-input" value={qMat} onChange={(e) => setQMat(e.target.value)} />
                </label>
                <label className="ind-field">
                  <span>{isTr ? "İşçilik (sa)" : "Labor (hr)"}</span>
                  <input type="number" className="notes-input" value={qHours} onChange={(e) => setQHours(e.target.value)} />
                </label>
                <label className="ind-field">
                  <span>{isTr ? "Saat Ücreti" : "Rate/hr"}</span>
                  <input type="number" className="notes-input" value={qRate} onChange={(e) => setQRate(e.target.value)} />
                </label>
                <label className="ind-field">
                  <span>{isTr ? "Genel Gider %" : "Overhead %"}</span>
                  <input type="number" className="notes-input" value={qOver} onChange={(e) => setQOver(e.target.value)} />
                </label>
                <label className="ind-field">
                  <span>{isTr ? "Hedef Marj %" : "Margin %"}</span>
                  <input type="number" className="notes-input" value={qMargin} onChange={(e) => setQMargin(e.target.value)} />
                </label>
                <label className="ind-field">
                  <span>{isTr ? "Max İskonto %" : "Max Disc %"}</span>
                  <input type="number" className="notes-input" value={qDisc} onChange={(e) => setQDisc(e.target.value)} />
                </label>
              </div>
              <div className="ind-kpi-grid">
                <div className="ind-kpi">
                  <span>{isTr ? "Toplam Maliyet" : "Total Cost"}</span>
                  <strong>{Math.round(quoteResult.totalCost).toLocaleString()}</strong>
                </div>
                <div className="ind-kpi is-highlight">
                  <span>{isTr ? "Liste Fiyatı" : "List Price"}</span>
                  <strong>{Math.round(quoteResult.listPrice).toLocaleString()}</strong>
                </div>
                <div className="ind-kpi">
                  <span>{isTr ? "Alt Limit" : "Walk-Away"}</span>
                  <strong>{Math.round(quoteResult.floorPrice).toLocaleString()}</strong>
                  <small>{quoteResult.floorMarginPct.toFixed(1)}% margin</small>
                </div>
              </div>
            </div>
          )}

          {calcSection === "units" && (
            <div className="ind-calc-card">
              <div className="ind-add-row">
                <select className="notes-input ind-select" value={unitPair} onChange={(e) => setUnitPair(e.target.value as UnitPair)}>
                  <option value="mm_in">mm ↔ inch</option>
                  <option value="bar_psi">bar ↔ psi</option>
                  <option value="nm_lbft">Nm ↔ lb·ft</option>
                  <option value="c_f">°C ↔ °F</option>
                  <option value="kw_hp">kW ↔ HP</option>
                </select>
                <input type="number" step="any" className="notes-input" value={unitInput} onChange={(e) => setUnitInput(e.target.value)} />
              </div>
              <div className="ind-unit-out">
                <div className="ind-unit-row">
                  <span>{unitResult.fwd}</span>
                  <button type="button" className="settings-icon-btn" onClick={() => copyText("u-fwd", unitResult.fwd)}>
                    {copiedKey === "u-fwd" ? <Check size={11} /> : <Copy size={11} />}
                  </button>
                </div>
                <div className="ind-unit-row">
                  <span>{unitResult.rev}</span>
                  <button type="button" className="settings-icon-btn" onClick={() => copyText("u-rev", unitResult.rev)}>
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
                <label className="ind-field"><span>Bore (mm)</span><input type="number" className="notes-input" value={boreMm} onChange={(e) => setBoreMm(e.target.value)} /></label>
                <label className="ind-field"><span>Rod (mm)</span><input type="number" className="notes-input" value={rodMm} onChange={(e) => setRodMm(e.target.value)} /></label>
                <label className="ind-field"><span>Bar</span><input type="number" step="0.5" className="notes-input" value={pressureBar} onChange={(e) => setPressureBar(e.target.value)} /></label>
              </div>
              <div className="ind-kpi-grid ind-kpi-two">
                <div className="ind-kpi is-highlight"><span>Push Force</span><strong>{Math.round(pneumaticStats.pushN)} N</strong><small>{pneumaticStats.pushKgf.toFixed(1)} kgf</small></div>
                <div className="ind-kpi"><span>Pull Force</span><strong>{Math.round(pneumaticStats.pullN)} N</strong><small>{pneumaticStats.pullKgf.toFixed(1)} kgf</small></div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= TAB 4: ALLOWLIST PITCH SHIELD + COMPANION REMOTE ================= */}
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
                  ? isTr ? "Sunum Kalkanı + Companion Kumanda Aktif" : "Pitch Shield + Companion Remote Active"
                  : isTr ? "Allowlist Müşteri Sunum Kalkanı" : "Allowlist Client-Safe Pitch Shield"}
              </strong>
            </div>
            <span className="settings-hint">
              {isTr
                ? "Sadece işaretlediğiniz pencereler açık kalır; eşleşmiş telefonunuzdan yalnızca bu izinli pencereler arasında geçiş yapabilirsiniz."
                : "Only checked windows stay visible; your paired phone can switch exclusively among these allowlisted windows."}
            </span>
          </div>

          <div className="ind-window-list">
            {openWindows.length === 0 ? (
              <span className="settings-hint">No open desktop windows.</span>
            ) : (
              openWindows.map((win) => {
                const checked = allowedHwnds.includes(win.hwnd);
                return (
                  <label key={win.hwnd} className={`ind-window-row ${checked ? "is-allowed" : ""}`}>
                    <input type="checkbox" checked={checked} onChange={() => toggleAllowedHwnd(win.hwnd)} />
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
                <Cpu size={13} />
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
                <span>{isTr ? "Pencereleri Geri Getir" : "Restore Hidden Windows"}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
