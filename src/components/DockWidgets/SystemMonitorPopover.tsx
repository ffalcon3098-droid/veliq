import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Cpu,
  ExternalLink,
  HardDrive,
  Monitor,
  Pause,
  Play,
  Search,
  Square,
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

const HISTORY_LEN = 28;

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

function MiniSparkline({ values, tone }: { values: number[]; tone: string }) {
  const pts = values.length > 1 ? values : [0, 0];
  const w = 100;
  const h = 24;
  const step = w / Math.max(1, pts.length - 1);
  const path = pts
    .map((v, idx) => {
      const x = (idx * step).toFixed(1);
      const y = (h - 2 - (Math.max(0, Math.min(100, v)) / 100) * (h - 4)).toFixed(1);
      return `${idx === 0 ? "M" : "L"}${x},${y}`;
    })
    .join(" ");
  const area = `${path} L${w},${h} L0,${h} Z`;

  return (
    <svg
      className={`sm-spark ${tone}`}
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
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
  const [sortBy, setSortBy] = useState<"cpu" | "ram" | "name">("cpu");
  const [sortAsc, setSortAsc] = useState(false);
  const [filterMode, setFilterMode] = useState<"all" | "active" | "heavy">("all");
  const [paused, setPaused] = useState(false);
  const [frozenProcs, setFrozenProcs] = useState<SystemProcessDetails | null>(null);
  const [frozenSystem, setFrozenSystem] = useState<SystemMetrics | null>(null);
  const [query, setQuery] = useState("");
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
      confirmTimerRef.current = window.setTimeout(() => setConfirmExe(null), 3200);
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
    // Merge unique processes from topCpu + topRam so sorting & search cover everything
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
      list = list.filter((p) => p.cpuPercent >= 0.8);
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

    return list.slice(0, 26);
  }, [activeDetails, filterMode, query, sortBy, sortAsc]);

  return (
    <div className="sm-shell sm-shell-pro">
      <div className="sm-head">
        <span className="sm-title">
          <Activity size={14} style={{ color: "var(--q-accent)" }} />
          <span>{isTr ? "Görev Yöneticisi" : "Task Manager"}</span>
        </span>
        <div className="sm-head-actions">
          <button
            type="button"
            className="dl-stack-open-btn"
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
            className="dl-stack-open-btn"
            onClick={() => {
              void dockBridge.openTaskManager();
              onClose();
            }}
            title={isTr ? "Windows Görev Yöneticisi" : "Windows Task Manager"}
          >
            <ExternalLink size={10} />
          </button>
          <button
            type="button"
            className="tc-close"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* Hardware Summary Strip */}
      <div className="sm-hw-strip">
        <span>{activeDetails?.logicalCores ?? "—"} {isTr ? "Çekirdek" : "Threads"}</span>
        <span>·</span>
        <span>{activeDetails?.totalProcesses ?? "—"} {isTr ? "İşlem" : "Tasks"}</span>
        <span>·</span>
        <span>{isTr ? "Çalışma" : "Uptime"} {formatUptime(activeDetails?.uptimeSecs)}</span>
      </div>

      {/* 3 Precision Metric Cards */}
      <div className="sm-metrics">
        <div className={`sm-metric-card ${cpuTone}`}>
          <div className="sm-metric-top">
            <span className="sm-metric-label">
              <Cpu size={12} />
              <span>CPU</span>
              <em className="sm-status-tag">{loadText(cpuPct, isTr)}</em>
            </span>
            <strong className="sm-metric-val">{cpuPct}%</strong>
          </div>
          <div className="sm-bar-track">
            <span className="sm-bar-fill" style={{ width: `${cpuPct}%` }} />
          </div>
          <MiniSparkline values={cpuHist} tone={cpuTone} />
        </div>

        <div className={`sm-metric-card ${ramTone}`}>
          <div className="sm-metric-top">
            <span className="sm-metric-label">
              <HardDrive size={12} />
              <span>RAM</span>
            </span>
            <span className="sm-metric-sub">
              {activeSystem.ramUsedGb.toFixed(1)} / {activeSystem.ramTotalGb.toFixed(0)} GB
            </span>
            <strong className="sm-metric-val">{ramPct}%</strong>
          </div>
          <div className="sm-bar-track">
            <span className="sm-bar-fill" style={{ width: `${ramPct}%` }} />
          </div>
          <MiniSparkline values={ramHist} tone={ramTone} />
        </div>

        <div className={`sm-metric-card ${gpuTone}`}>
          <div className="sm-metric-top">
            <span className="sm-metric-label">
              <Monitor size={12} />
              <span>GPU</span>
            </span>
            <span className="sm-metric-sub" title={activeSystem.gpuName ?? undefined}>
              {activeSystem.gpuVramUsedGb != null && activeSystem.gpuVramTotalGb != null
                ? `${activeSystem.gpuVramUsedGb.toFixed(1)} / ${activeSystem.gpuVramTotalGb.toFixed(0)} GB`
                : activeSystem.gpuName
                  ? activeSystem.gpuName.replace(/AMD |NVIDIA |Intel\(R\) /i, "").slice(0, 18)
                  : hasGpu
                    ? "3D Engine"
                    : isTr
                      ? "Ölçülüyor..."
                      : "Sampling..."}
            </span>
            <strong className="sm-metric-val">{hasGpu ? `${gpuPct}%` : "—"}</strong>
          </div>
          <div className="sm-bar-track">
            <span
              className="sm-bar-fill"
              style={{ width: `${hasGpu ? gpuPct : 0}%` }}
            />
          </div>
          <MiniSparkline values={gpuHist} tone={gpuTone} />
        </div>
      </div>

      {/* Full Searchable & Sortable Task Table */}
      <div className="sm-procs">
        <div className="sm-procs-head">
          <div className="sm-proc-search">
            <Search size={11} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isTr ? "İşlem veya .exe ara..." : "Search process..."}
              aria-label="Filter processes"
            />
            {query && (
              <button
                type="button"
                className="sm-proc-clear"
                onClick={() => setQuery("")}
                aria-label="Clear search"
              >
                <X size={10} />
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
            <span>{isTr ? "İşlem" : "Process"}</span>
            {sortBy === "name" && (sortAsc ? <ArrowUp size={9} /> : <ArrowDown size={9} />)}
          </button>
          <button
            type="button"
            className={`sm-col-btn is-num ${sortBy === "cpu" ? "is-sorted" : ""}`}
            onClick={() => toggleSortCol("cpu")}
          >
            <span>CPU</span>
            {sortBy === "cpu" && (sortAsc ? <ArrowUp size={9} /> : <ArrowDown size={9} />)}
          </button>
          <button
            type="button"
            className={`sm-col-btn is-num ${sortBy === "ram" ? "is-sorted" : ""}`}
            onClick={() => toggleSortCol("ram")}
          >
            <span>RAM</span>
            {sortBy === "ram" && (sortAsc ? <ArrowUp size={9} /> : <ArrowDown size={9} />)}
          </button>
          <span />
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
              const exe = p.exeName ?? "";
              const isConfirming = Boolean(exe) && confirmExe === exe;
              const barPct =
                sortBy === "ram"
                  ? Math.min(100, Math.max(0, p.ramPercent * 2.4))
                  : Math.min(100, Math.max(0, p.cpuPercent * 2.2));
              return (
                <div key={(exe || p.name).toLowerCase()} className="sm-proc-row sm-proc-row-pro">
                  <span
                    className="sm-row-heat"
                    style={{ width: `${barPct.toFixed(1)}%` }}
                    aria-hidden="true"
                  />
                  <span className="sm-proc-name" title={exe || p.name}>
                    {p.name}
                    {p.pidCount > 1 && (
                      <em className="sm-proc-count">×{p.pidCount}</em>
                    )}
                  </span>
                  <span
                    className={`sm-proc-stat ${
                      p.cpuPercent >= 25 ? "is-hot" : ""
                    }`}
                  >
                    {p.cpuPercent.toFixed(1)}%
                  </span>
                  <span className="sm-proc-stat is-ram">
                    {formatRamMb(p.ramMb)}
                  </span>
                  <span className="sm-proc-act-cell">
                    {p.killable && exe && (
                      <button
                        type="button"
                        className={`sm-proc-kill ${isConfirming ? "is-confirm" : ""}`}
                        onClick={() => void handleKillClick(exe, p.name)}
                        title={
                          isConfirming
                            ? isTr
                              ? "Sonlandırmak için tekrar tıkla"
                              : "Click again to terminate"
                            : isTr
                              ? "İşlemi sonlandır"
                              : "End task"
                        }
                      >
                        {isConfirming ? (
                          <span>{isTr ? "Bitir?" : "End?"}</span>
                        ) : (
                          <Square size={9} />
                        )}
                      </button>
                    )}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
