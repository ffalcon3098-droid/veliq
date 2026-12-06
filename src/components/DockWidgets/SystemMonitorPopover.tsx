import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Cpu,
  ExternalLink,
  HardDrive,
  Monitor,
  Search,
  Square,
  X,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import { useI18n } from "../../i18n/useI18n";
import type { SystemMetrics, SystemProcessDetails } from "../../types/dock";

interface SystemMonitorPopoverProps {
  system: SystemMetrics;
  procDetails: SystemProcessDetails | null;
  onClose: () => void;
}

const HISTORY_LEN = 26;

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
  const [procTab, setProcTab] = useState<"cpu" | "ram">("cpu");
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
    setCpuHist((prev) => [...prev.slice(1), Math.round(system.cpuPercent)]);
    setRamHist((prev) => [...prev.slice(1), Math.round(system.ramPercent)]);
    setGpuHist((prev) => [...prev.slice(1), Math.round(system.gpuPercent ?? 0)]);
  }, [system.cpuPercent, system.ramPercent, system.gpuPercent]);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current !== null) window.clearTimeout(confirmTimerRef.current);
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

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

  const cpuPct = Math.round(system.cpuPercent);
  const ramPct = Math.round(system.ramPercent);
  const hasGpu = system.gpuPercent !== undefined && system.gpuPercent !== null;
  const gpuPct = Math.round(system.gpuPercent ?? 0);

  const cpuTone = loadLevel(cpuPct);
  const ramTone = loadLevel(ramPct);
  const gpuTone = hasGpu ? loadLevel(gpuPct) : "is-ok";

  const procs = useMemo(() => {
    const raw =
      procTab === "cpu"
        ? procDetails?.topCpu ?? []
        : procDetails?.topRam ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return raw.slice(0, 10);
    return raw
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.exeName ?? "").toLowerCase().includes(q)
      )
      .slice(0, 12);
  }, [procTab, procDetails, query]);

  return (
    <div className="sm-shell">
      <div className="sm-head">
        <span className="sm-title">
          <Activity size={14} />
          <span>{isTr ? "Sistem & İşlemler" : "System & Tasks"}</span>
        </span>
        <div className="sm-head-actions">
          <button
            type="button"
            className="dl-stack-open-btn"
            onClick={() => {
              void dockBridge.openTaskManager();
              onClose();
            }}
          >
            <span>{isTr ? "Görev Yön." : "Task Mgr"}</span>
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

      {/* 3 Precision Metric Cards with Green / Amber / Red Semantic Load */}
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
              {system.ramUsedGb.toFixed(1)} / {system.ramTotalGb.toFixed(0)} GB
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
            <span className="sm-metric-sub" title={system.gpuName ?? undefined}>
              {system.gpuVramUsedGb != null && system.gpuVramTotalGb != null
                ? `${system.gpuVramUsedGb.toFixed(1)} / ${system.gpuVramTotalGb.toFixed(0)} GB`
                : system.gpuName
                ? system.gpuName.replace(/AMD |NVIDIA |Intel\(R\) /i, "").slice(0, 18)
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

      {/* Searchable Mini Task Manager */}
      <div className="sm-procs">
        <div className="sm-procs-head">
          <div className="sm-proc-search">
            <Search size={11} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isTr ? "İşlem ara..." : "Filter tasks..."}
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
            <button
              type="button"
              className={`sm-proc-tab ${procTab === "cpu" ? "is-active" : ""}`}
              onClick={() => setProcTab("cpu")}
            >
              CPU
            </button>
            <button
              type="button"
              className={`sm-proc-tab ${procTab === "ram" ? "is-active" : ""}`}
              onClick={() => setProcTab("ram")}
            >
              RAM
            </button>
          </div>
        </div>

        {killNotice && <div className="sm-kill-notice">{killNotice}</div>}

        <div className="sm-proc-list">
          {procs.length === 0 ? (
            <div className="sm-proc-empty">
              {query
                ? isTr
                  ? "Eşleşen işlem yok."
                  : "No matching processes."
                : isTr
                  ? "Süreç verisi alınıyor..."
                  : "Collecting process data..."}
            </div>
          ) : (
            procs.map((p, idx) => {
              const exe = p.exeName ?? "";
              const isConfirming = Boolean(exe) && confirmExe === exe;
              return (
                <div key={`${p.name}-${idx}`} className="sm-proc-row">
                  <span className="sm-proc-name" title={exe || p.name}>
                    {p.name}
                    {p.pidCount > 1 && (
                      <em className="sm-proc-count">×{p.pidCount}</em>
                    )}
                  </span>
                  <span className="sm-proc-stat">
                    {procTab === "cpu"
                      ? `${p.cpuPercent.toFixed(1)}%`
                      : `${Math.round(p.ramMb)} MB`}
                  </span>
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
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
