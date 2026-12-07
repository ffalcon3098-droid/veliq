import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Cpu,
  ExternalLink,
  HardDrive,
  ListTree,
  Monitor,
  Pause,
  Play,
  Power,
  Search,
  Shield,
  X,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import { useI18n } from "../../i18n/useI18n";
import type {
  SystemMetrics,
  SystemProcessDetails,
  TopProcessUsage,
} from "../../types/dock";
import "../VeliqOS/veliq-os.css";

interface SystemMonitorPopoverProps {
  system: SystemMetrics;
  procDetails: SystemProcessDetails | null;
  onClose: () => void;
}

const HISTORY_LEN = 36;

function loadLevel(pct: number): "is-ok" | "is-warn" | "is-high" {
  if (pct >= 80) return "is-high";
  if (pct >= 55) return "is-warn";
  return "is-ok";
}

function loadText(pct: number, isTr: boolean): string {
  if (pct >= 80) return isTr ? "Yüksek" : "High";
  if (pct >= 55) return isTr ? "Yoğun" : "Moderate";
  return isTr ? "Normal" : "Optimal";
}

function formatUptime(secs?: number): string {
  if (!secs || secs <= 0) return "—";
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function formatRamMb(mb: number): string {
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${Math.round(mb)} MB`;
}

function PerfAreaChart({ values, tone }: { values: number[]; tone: string }) {
  const pts = values.length > 1 ? values : [0, 0];
  const w = 240;
  const h = 64;
  const step = w / Math.max(1, pts.length - 1);
  const path = pts
    .map((v, idx) => {
      const x = (idx * step).toFixed(1);
      const y = (h - 4 - (Math.max(0, Math.min(100, v)) / 100) * (h - 8)).toFixed(1);
      return `${idx === 0 ? "M" : "L"}${x},${y}`;
    })
    .join(" ");
  const area = `${path} L${w},${h} L0,${h} Z`;

  return (
    <svg
      className={`sm-perf-chart ${tone}`}
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <line x1="0" y1={h * 0.25} x2={w} y2={h * 0.25} className="sm-chart-grid" />
      <line x1="0" y1={h * 0.5} x2={w} y2={h * 0.5} className="sm-chart-grid" />
      <line x1="0" y1={h * 0.75} x2={w} y2={h * 0.75} className="sm-chart-grid" />
      <path d={area} className="sm-spark-area" />
      <path d={path} className="sm-spark-line" />
    </svg>
  );
}

export const SystemMonitorPopover: React.FC<SystemMonitorPopoverProps> = ({
  system,
  procDetails,
  onClose,
}) => {
  const { locale } = useI18n();
  const isTr = locale.startsWith("tr");
  const [viewTab, setViewTab] = useState<"processes" | "performance">("processes");
  const [sortBy, setSortBy] = useState<"cpu" | "ram" | "name">("cpu");
  const [sortAsc, setSortAsc] = useState(false);
  const [filterMode, setFilterMode] = useState<"all" | "active" | "heavy">("all");
  const [paused, setPaused] = useState(false);
  const [frozenProcs, setFrozenProcs] = useState<SystemProcessDetails | null>(null);
  const [frozenSystem, setFrozenSystem] = useState<SystemMetrics | null>(null);
  const [query, setQuery] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [confirmExe, setConfirmExe] = useState<string | null>(null);
  const [killNotice, setKillNotice] = useState<string | null>(null);
  const confirmTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const [cpuHist, setCpuHist] = useState<number[]>(() =>
    Array(HISTORY_LEN).fill(Math.round(system.cpuPercent))
  );
  const [ramHist, setRamHist] = useState<number[]>(() =>
    Array(HISTORY_LEN).fill(Math.round(system.ramPercent))
  );
  const [gpuHist, setGpuHist] = useState<number[]>(() =>
    Array(HISTORY_LEN).fill(Math.round(system.gpuPercent ?? 0))
  );

  useEffect(() => {
    if (paused) return;
    setCpuHist((prev) => [...prev.slice(1), Math.round(system.cpuPercent)]);
    setRamHist((prev) => [...prev.slice(1), Math.round(system.ramPercent)]);
    setGpuHist((prev) => [...prev.slice(1), Math.round(system.gpuPercent ?? 0)]);
  }, [paused, system.cpuPercent, system.ramPercent, system.gpuPercent]);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current !== null) window.clearTimeout(confirmTimerRef.current);
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const activeDetails = paused ? frozenProcs : procDetails;
  const activeSystem = paused && frozenSystem ? frozenSystem : system;

  const showNotice = (msg: string) => {
    setKillNotice(msg);
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setKillNotice(null), 2800);
  };

  const handleKillClick = async (exeName: string, label: string) => {
    if (confirmExe !== exeName) {
      setConfirmExe(exeName);
      if (confirmTimerRef.current !== null) window.clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = window.setTimeout(() => setConfirmExe(null), 3400);
      return;
    }
    setConfirmExe(null);
    try {
      const killed = await dockBridge.killProcessByExe(exeName);
      showNotice(
        isTr
          ? `${label} sonlandırıldı (${killed})`
          : `Ended ${label} (${killed})`
      );
    } catch (err) {
      showNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const cpuPct = Math.round(activeSystem.cpuPercent);
  const ramPct = Math.round(activeSystem.ramPercent);
  const hasGpu = activeSystem.gpuPercent !== undefined && activeSystem.gpuPercent !== null;
  const gpuPct = Math.round(activeSystem.gpuPercent ?? 0);

  const cpuTone = loadLevel(cpuPct);
  const ramTone = loadLevel(ramPct);
  const gpuTone = hasGpu ? loadLevel(gpuPct) : "is-ok";

  const toggleSortCol = (col: "cpu" | "ram" | "name") => {
    if (sortBy === col) {
      setSortAsc((a) => !a);
    } else {
      setSortBy(col);
      setSortAsc(col === "name");
    }
  };

  const procs = useMemo(() => {
    const byKey = new Map<string, TopProcessUsage>();
    for (const p of activeDetails?.topCpu ?? []) {
      byKey.set((p.exeName || p.name).toLowerCase(), p);
    }
    for (const p of activeDetails?.topRam ?? []) {
      const k = (p.exeName || p.name).toLowerCase();
      if (!byKey.has(k)) byKey.set(k, p);
    }

    let list = Array.from(byKey.values());
    if (filterMode === "active") {
      list = list.filter((p) => p.cpuPercent >= 0.5);
    } else if (filterMode === "heavy") {
      list = list.filter((p) => p.ramMb >= 150);
    }

    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.exeName ?? "").toLowerCase().includes(q)
      );
    }

    const dir = sortAsc ? 1 : -1;
    list.sort((a, b) => {
      if (sortBy === "name") return a.name.localeCompare(b.name) * dir;
      if (sortBy === "ram") return (a.ramMb - b.ramMb) * dir || (b.cpuPercent - a.cpuPercent);
      return (a.cpuPercent - b.cpuPercent) * dir || (b.ramMb - a.ramMb);
    });

    return list.slice(0, 60);
  }, [activeDetails, filterMode, query, sortBy, sortAsc]);

  const selectedProc = useMemo(() => {
    if (!selectedKey) return null;
    return procs.find((p) => (p.exeName || p.name).toLowerCase() === selectedKey) ?? null;
  }, [procs, selectedKey]);

  const gpuSub =
    activeSystem.gpuVramUsedGb != null && activeSystem.gpuVramTotalGb != null
      ? `${activeSystem.gpuVramUsedGb.toFixed(1)} / ${activeSystem.gpuVramTotalGb.toFixed(0)} GB VRAM`
      : activeSystem.gpuName
        ? activeSystem.gpuName.replace(/AMD |NVIDIA |Intel\(R\) /i, "").slice(0, 26)
        : hasGpu
          ? "3D Engine"
          : isTr
            ? "Ölçülüyor..."
            : "Sampling...";

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (viewTab !== "processes" || procs.length === 0) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT") return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const idx = selectedKey
        ? procs.findIndex((p) => (p.exeName || p.name).toLowerCase() === selectedKey)
        : -1;
      const next =
        e.key === "ArrowDown"
          ? Math.min(procs.length - 1, idx + 1)
          : Math.max(0, idx <= 0 ? 0 : idx - 1);
      const target = procs[next];
      if (target) setSelectedKey((target.exeName || target.name).toLowerCase());
    } else if (e.key === "Delete" && selectedProc && selectedProc.killable && selectedProc.exeName) {
      e.preventDefault();
      void handleKillClick(selectedProc.exeName, selectedProc.name);
    }
  };

  return (
    <div className="sm-shell sm-shell-pro" tabIndex={0} onKeyDown={handleKeyDown}>
      {/* Top Header with Processes / Performance Segmented Tabs */}
      <div className="sm-head sm-head-pro">
        <div className="sm-head-left">
          <span className="sm-title">
            <Activity size={15} style={{ color: "var(--q-accent)" }} />
            <span>{isTr ? "Görev Yöneticisi" : "Task Manager"}</span>
          </span>
          <div className="sm-view-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={viewTab === "processes"}
              className={`sm-view-tab ${viewTab === "processes" ? "is-active" : ""}`}
              onClick={() => setViewTab("processes")}
            >
              <ListTree size={12} />
              <span>{isTr ? "İşlemler" : "Processes"}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewTab === "performance"}
              className={`sm-view-tab ${viewTab === "performance" ? "is-active" : ""}`}
              onClick={() => setViewTab("performance")}
            >
              <BarChart3 size={12} />
              <span>{isTr ? "Performans" : "Performance"}</span>
            </button>
          </div>
        </div>

        <div className="sm-head-actions">
          <button
            type="button"
            className={`sm-pill-btn ${paused ? "is-paused" : "is-live"}`}
            onClick={() => {
              if (!paused) {
                setFrozenProcs(procDetails);
                setFrozenSystem(system);
              }
              setPaused((v) => !v);
            }}
            title={paused ? (isTr ? "Devam Et" : "Resume") : isTr ? "Duraklat" : "Pause"}
          >
            {paused ? <Play size={10} /> : <Pause size={10} />}
            <span>{paused ? (isTr ? "Durdu" : "Paused") : isTr ? "Canlı" : "Live"}</span>
          </button>
          <button
            type="button"
            className="sm-icon-btn"
            onClick={() => {
              void dockBridge.openTaskManager();
              onClose();
            }}
            title={isTr ? "Windows Görev Yöneticisi" : "Windows Task Manager"}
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

      {viewTab === "processes" ? (
        <>
          {/* Ultra-Compact 1-Row Live Telemetry Strip (46px total → max space for process table) */}
          <div className="sm-slim-meters">
            <button
              type="button"
              className={`sm-slim-meter ${cpuTone}`}
              onClick={() => setViewTab("performance")}
              title={isTr ? "Performans grafiğini aç" : "Open Performance graphs"}
            >
              <div className="sm-slim-top">
                <span className="sm-slim-lbl">
                  <Cpu size={11} />
                  <span>CPU</span>
                </span>
                <strong className="sm-slim-val">{cpuPct}%</strong>
              </div>
              <div className="sm-bar-track">
                <span className="sm-bar-fill" style={{ width: `${cpuPct}%` }} />
              </div>
            </button>

            <button
              type="button"
              className={`sm-slim-meter ${ramTone}`}
              onClick={() => setViewTab("performance")}
              title={isTr ? "Performans grafiğini aç" : "Open Performance graphs"}
            >
              <div className="sm-slim-top">
                <span className="sm-slim-lbl">
                  <HardDrive size={11} />
                  <span>RAM</span>
                  <em>
                    {activeSystem.ramUsedGb.toFixed(1)}/{activeSystem.ramTotalGb.toFixed(0)}G
                  </em>
                </span>
                <strong className="sm-slim-val">{ramPct}%</strong>
              </div>
              <div className="sm-bar-track">
                <span className="sm-bar-fill" style={{ width: `${ramPct}%` }} />
              </div>
            </button>

            <button
              type="button"
              className={`sm-slim-meter ${gpuTone}`}
              onClick={() => setViewTab("performance")}
              title={activeSystem.gpuName ?? (isTr ? "Performans grafiğini aç" : "Open Performance graphs")}
            >
              <div className="sm-slim-top">
                <span className="sm-slim-lbl">
                  <Monitor size={11} />
                  <span>GPU</span>
                </span>
                <strong className="sm-slim-val">{hasGpu ? `${gpuPct}%` : "—"}</strong>
              </div>
              <div className="sm-bar-track">
                <span className="sm-bar-fill" style={{ width: `${hasGpu ? gpuPct : 0}%` }} />
              </div>
            </button>
          </div>

          {/* Search & Quick Filter Bar */}
          <div className="sm-procs sm-procs-pro">
            <div className="sm-procs-head">
              <div className="sm-proc-search">
                <Search size={12} />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={isTr ? "İşlem veya .exe ara..." : "Filter process or .exe..."}
                  aria-label="Filter processes"
                />
                {query && (
                  <button
                    type="button"
                    className="sm-proc-clear"
                    onClick={() => setQuery("")}
                    aria-label="Clear search"
                  >
                    <X size={11} />
                  </button>
                )}
              </div>
              <div className="sm-proc-tabs">
                {(
                  [
                    ["all", isTr ? "Tümü" : "All"],
                    ["active", "CPU"],
                    ["heavy", "RAM+"],
                  ] as const
                ).map(([id, lbl]) => (
                  <button
                    key={id}
                    type="button"
                    className={`sm-proc-tab ${filterMode === id ? "is-active" : ""}`}
                    onClick={() => setFilterMode(id)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="sm-table-cols">
              <button
                type="button"
                className={`sm-col-btn ${sortBy === "name" ? "is-sorted" : ""}`}
                onClick={() => toggleSortCol("name")}
              >
                <span>
                  {isTr ? "İşlem" : "Process"} ({procs.length})
                </span>
                {sortBy === "name" && (sortAsc ? <ArrowUp size={10} /> : <ArrowDown size={10} />)}
              </button>
              <button
                type="button"
                className={`sm-col-btn is-num ${sortBy === "cpu" ? "is-sorted" : ""}`}
                onClick={() => toggleSortCol("cpu")}
              >
                <span>CPU</span>
                {sortBy === "cpu" && (sortAsc ? <ArrowUp size={10} /> : <ArrowDown size={10} />)}
              </button>
              <button
                type="button"
                className={`sm-col-btn is-num ${sortBy === "ram" ? "is-sorted" : ""}`}
                onClick={() => toggleSortCol("ram")}
              >
                <span>RAM</span>
                {sortBy === "ram" && (sortAsc ? <ArrowUp size={10} /> : <ArrowDown size={10} />)}
              </button>
              <span className="sm-col-end-lbl" />
            </div>

            {killNotice && <div className="sm-kill-notice">{killNotice}</div>}

            <div className="sm-proc-list sm-proc-list-pro">
              {procs.length === 0 ? (
                <div className="sm-proc-empty">
                  {!activeDetails
                    ? isTr
                      ? "Süreç verisi alınıyor..."
                      : "Collecting process data..."
                    : isTr
                      ? "Eşleşen işlem yok."
                      : "No matching processes."}
                </div>
              ) : (
                procs.map((p) => {
                  const key = (p.exeName || p.name).toLowerCase();
                  const exe = p.exeName ?? "";
                  const isSelected = selectedKey === key;
                  const isConfirming = Boolean(exe) && confirmExe === exe;
                  const barPct =
                    sortBy === "ram"
                      ? Math.min(100, Math.max(0, p.ramPercent * 2.4))
                      : Math.min(100, Math.max(0, p.cpuPercent * 2.2));
                  const dotTone =
                    p.cpuPercent >= 25 || p.ramMb >= 2048
                      ? "is-high"
                      : p.cpuPercent >= 8 || p.ramMb >= 600
                        ? "is-warn"
                        : "is-ok";
                  const showExeSub =
                    exe && exe.toLowerCase().replace(/\.exe$/, "") !== p.name.toLowerCase();
                  return (
                    <div
                      key={key}
                      className={`sm-proc-row sm-proc-row-pro ${isSelected ? "is-selected" : ""} ${isConfirming ? "is-confirming" : ""}`}
                      onClick={() => setSelectedKey(key)}
                    >
                      <span
                        className="sm-row-heat"
                        style={{ width: `${barPct.toFixed(1)}%` }}
                        aria-hidden="true"
                      />
                      <span className="sm-proc-name-cell" title={exe || p.name}>
                        <i className={`sm-proc-dot ${dotTone}`} aria-hidden="true" />
                        <span className="sm-proc-name">{p.name}</span>
                        {showExeSub && <span className="sm-proc-exe">{exe}</span>}
                        {p.pidCount > 1 && <em className="sm-proc-count">×{p.pidCount}</em>}
                      </span>
                      <span
                        className={`sm-proc-stat ${
                          p.cpuPercent >= 25 ? "is-hot" : p.cpuPercent >= 8 ? "is-warm" : ""
                        }`}
                      >
                        {p.cpuPercent.toFixed(1)}%
                      </span>
                      <span className="sm-proc-stat is-ram">{formatRamMb(p.ramMb)}</span>
                      <span className="sm-proc-act-cell">
                        {p.killable && exe ? (
                          <button
                            type="button"
                            className={`sm-proc-kill ${isConfirming ? "is-confirm" : ""}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleKillClick(exe, p.name);
                            }}
                            title={
                              isConfirming
                                ? isTr
                                  ? "Sonlandırmak için tekrar tıkla"
                                  : "Click again to terminate"
                                : isTr
                                  ? "Görevi Sonlandır"
                                  : "End Task"
                            }
                          >
                            {isConfirming ? (
                              <span>{isTr ? "Bitir?" : "End?"}</span>
                            ) : (
                              <X size={11} />
                            )}
                          </button>
                        ) : (
                          <span
                            className="sm-proc-lock"
                            title={isTr ? "Korumalı sistem işlemi" : "Protected system process"}
                          >
                            <Shield size={10} />
                          </span>
                        )}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Dedicated Bottom Action Footer */}
          <footer className="sm-footer-bar">
            {selectedProc ? (
              <>
                <div className="sm-footer-sel">
                  <strong>{selectedProc.name}</strong>
                  <span>
                    {selectedProc.exeName}
                    {selectedProc.pidCount > 1 ? ` · ${selectedProc.pidCount}×` : ""} ·{" "}
                    {selectedProc.cpuPercent.toFixed(1)}% CPU · {formatRamMb(selectedProc.ramMb)}
                  </span>
                </div>
                {selectedProc.killable && selectedProc.exeName ? (
                  <button
                    type="button"
                    className={`sm-end-task-btn ${confirmExe === selectedProc.exeName ? "is-confirm" : ""}`}
                    onClick={() => {
                      const exe = selectedProc.exeName;
                      if (exe) void handleKillClick(exe, selectedProc.name);
                    }}
                  >
                    <Power size={11} />
                    <span>
                      {confirmExe === selectedProc.exeName
                        ? isTr
                          ? "Onayla ve Sonlandır"
                          : "Confirm End Task"
                        : isTr
                          ? "Görevi Sonlandır"
                          : "End Task"}
                    </span>
                  </button>
                ) : (
                  <span className="sm-protected-pill">
                    <Shield size={11} />
                    <span>{isTr ? "Sistem Korumalı" : "Protected"}</span>
                  </span>
                )}
              </>
            ) : (
              <div className="sm-footer-hw">
                <span>
                  {activeDetails?.logicalCores ?? "—"} {isTr ? "İş Parçacığı" : "Threads"}
                </span>
                <span>·</span>
                <span>
                  {activeDetails?.totalProcesses ?? "—"} {isTr ? "İşlem" : "Tasks"}
                </span>
                <span>·</span>
                <span>
                  {isTr ? "Çalışma" : "Uptime"} {formatUptime(activeDetails?.uptimeSecs)}
                </span>
              </div>
            )}
          </footer>
        </>
      ) : (
        /* Dedicated Performance Tab — Big Spacious Live Area Charts */
        <div className="sm-perf-view">
          <div className={`sm-perf-card ${cpuTone}`}>
            <div className="sm-perf-head">
              <div>
                <span className="sm-perf-title">
                  <Cpu size={13} />
                  <span>CPU</span>
                  <em className="sm-status-tag">{loadText(cpuPct, isTr)}</em>
                </span>
                <small className="sm-perf-sub">
                  {activeDetails?.logicalCores ?? "—"} {isTr ? "Mantıksal Çekirdek" : "Logical Threads"} ·{" "}
                  {activeDetails?.totalProcesses ?? "—"} {isTr ? "Aktif İşlem" : "Running Tasks"}
                </small>
              </div>
              <strong className="sm-perf-big">{cpuPct}%</strong>
            </div>
            <PerfAreaChart values={cpuHist} tone={cpuTone} />
          </div>

          <div className={`sm-perf-card ${ramTone}`}>
            <div className="sm-perf-head">
              <div>
                <span className="sm-perf-title">
                  <HardDrive size={13} />
                  <span>{isTr ? "Bellek (RAM)" : "Memory (RAM)"}</span>
                </span>
                <small className="sm-perf-sub">
                  {activeSystem.ramUsedGb.toFixed(1)} GB {isTr ? "kullanımda" : "used"} /{" "}
                  {activeSystem.ramTotalGb.toFixed(0)} GB {isTr ? "toplam" : "total"}
                </small>
              </div>
              <strong className="sm-perf-big">{ramPct}%</strong>
            </div>
            <PerfAreaChart values={ramHist} tone={ramTone} />
          </div>

          <div className={`sm-perf-card ${gpuTone}`}>
            <div className="sm-perf-head">
              <div>
                <span className="sm-perf-title">
                  <Monitor size={13} />
                  <span>GPU</span>
                </span>
                <small className="sm-perf-sub">{gpuSub}</small>
              </div>
              <strong className="sm-perf-big">{hasGpu ? `${gpuPct}%` : "—"}</strong>
            </div>
            <PerfAreaChart values={gpuHist} tone={gpuTone} />
          </div>

          <div className="sm-perf-stats-row">
            <div className="sm-perf-stat-box">
              <span>{isTr ? "Çalışma Süresi" : "System Uptime"}</span>
              <strong>{formatUptime(activeDetails?.uptimeSecs)}</strong>
            </div>
            <div className="sm-perf-stat-box">
              <span>{isTr ? "Toplam İşlem" : "Total Processes"}</span>
              <strong>{activeDetails?.totalProcesses ?? "—"}</strong>
            </div>
            <div className="sm-perf-stat-box">
              <span>{isTr ? "Çekirdek" : "CPU Threads"}</span>
              <strong>{activeDetails?.logicalCores ?? "—"}</strong>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
