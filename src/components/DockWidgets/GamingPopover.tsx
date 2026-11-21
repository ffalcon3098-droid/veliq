import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Camera,
  Check,
  Clock,
  Coins,
  Copy,
  Download,
  FolderOpen,
  Gamepad2,
  Image as ImageIcon,
  Mic,
  MicOff,
  Monitor,
  Moon,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Square,
  Swords,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wifi,
} from "lucide-react";
import { playWatchdogAlertChime } from "../../audio/alertChime";
import { dockBridge } from "../../bridge/dockBridge";
import {
  MMO_PRESET_PACKS,
  computeUpcomingMmoEvents,
  formatMmoCountdown,
  parseMmoScheduleJson,
} from "../../kits/mmoSchedule";
import type {
  AppGroup,
  AudioMixerSnapshot,
  DockSettings,
  GamePingResult,
  MmoEventPreset,
  PromptSnippet,
  RecentClipsSnapshot,
  WatchdogSnapshotResult,
  WatchdogStatus,
} from "../../types/dock";

interface GamingPopoverProps {
  settings: DockSettings;
  apps: AppGroup[];
  snippets: PromptSnippet[];
  onUpdateSettings: (next: DockSettings) => Promise<void> | void;
  onAddSnippet: (title: string, category: string, body: string) => void;
  onDeleteSnippet: (id: string) => void;
}

type GamingTab = "events" | "mixer" | "watchdog" | "economy" | "vault";
type VaultCategory = "All" | "Market" | "Party" | "Discord" | "Build";

interface BossTimer {
  id: string;
  label: string;
  targetEpochMs: number;
}

interface FarmSessionRecord {
  id: string;
  label: string;
  durationSec: number;
  netProfit: number;
  perHour: number;
  savedAt: string;
}

const BOSS_TIMERS_KEY = "veliq.gaming.bossTimers.v1";
const FARM_HISTORY_KEY = "veliq.gaming.farmHistory.v1";
const PING_PRESETS = [
  { label: "Cloudflare", host: "1.1.1.1" },
  { label: "Google DNS", host: "8.8.8.8" },
  { label: "Quad9", host: "9.9.9.9" },
];

function loadJsonArray<T>(key: string): T[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export const GamingPopover: React.FC<GamingPopoverProps> = ({
  settings,
  apps,
  snippets,
  onUpdateSettings,
  onAddSnippet,
  onDeleteSnippet,
}) => {
  const isTr = settings.language === "tr";
  const [tab, setTab] = useState<GamingTab>("events");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const flashCopy = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? null : curr));
    }, 1200);
  };

  // =========================================================================
  // TAB 1: EVENTS & BOSS TIMERS (P2)
  // =========================================================================
  const schedule = settings.mmoEventSchedule ?? [];
  const upcoming = useMemo(
    () => computeUpcomingMmoEvents(schedule, new Date(nowMs)),
    [schedule, nowMs]
  );

  const [selectedPack, setSelectedPack] = useState("ko");
  const [evName, setEvName] = useState("");
  const [evTimes, setEvTimes] = useState("20:00, 22:40");
  const [evNotify, setEvNotify] = useState("10");
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [importMsg, setImportMsg] = useState<string | null>(null);

  const handleLoadPack = async (packId: string) => {
    const pack = MMO_PRESET_PACKS.find((p) => p.id === packId) ?? MMO_PRESET_PACKS[0];
    await onUpdateSettings({
      ...settings,
      mmoEventSchedule: [...pack.events],
    });
  };

  const handleImportSchedule = async () => {
    setImportMsg(null);
    try {
      const parsed = parseMmoScheduleJson(importText);
      await onUpdateSettings({
        ...settings,
        mmoEventSchedule: parsed,
      });
      setImportText("");
      setImportOpen(false);
      setImportMsg(isTr ? `${parsed.length} etkinlik içe aktarıldı.` : `Imported ${parsed.length} events.`);
    } catch (err) {
      setImportMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAddEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = evName.trim();
    if (!name) return;
    const times = evTimes
      .split(",")
      .map((t) => t.trim())
      .filter((t) => /^\d{1,2}:\d{2}$/.test(t))
      .map((t) => {
        const [h, m] = t.split(":");
        return `${h.padStart(2, "0")}:${m.padStart(2, "0")}`;
      });
    if (times.length === 0) return;
    const notifyMinutesBefore = Math.max(1, Math.min(60, Number(evNotify) || 10));
    const nextItem: MmoEventPreset = {
      id: `mmo-${Date.now().toString(36)}`,
      name,
      times,
      notifyMinutesBefore,
    };
    setEvName("");
    await onUpdateSettings({
      ...settings,
      mmoEventSchedule: [...schedule, nextItem].slice(0, 24),
    });
  };

  const handleDeleteEvent = async (id: string) => {
    await onUpdateSettings({
      ...settings,
      mmoEventSchedule: schedule.filter((ev) => ev.id !== id),
    });
  };

  // Boss respawn timers
  const [bossTimers, setBossTimers] = useState<BossTimer[]>(() =>
    loadJsonArray<BossTimer>(BOSS_TIMERS_KEY)
  );
  const [bossLabel, setBossLabel] = useState("");

  useEffect(() => {
    try {
      window.localStorage.setItem(BOSS_TIMERS_KEY, JSON.stringify(bossTimers));
    } catch {
      // ignore
    }
  }, [bossTimers]);

  const startBossTimer = (minutes: number) => {
    const label = bossLabel.trim() || `Boss (${minutes}m)`;
    const item: BossTimer = {
      id: `boss-${Date.now().toString(36)}`,
      label,
      targetEpochMs: Date.now() + minutes * 60_000,
    };
    setBossLabel("");
    setBossTimers((prev) => [item, ...prev].slice(0, 6));
  };

  const shareBossTimer = (b: BossTimer) => {
    const d = new Date(b.targetEpochMs);
    const hhmm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    const remSec = Math.max(0, Math.floor((b.targetEpochMs - nowMs) / 1000));
    const text = isTr
      ? `[Boss] ${b.label} → ${hhmm} (kalan ${formatMmoCountdown(remSec)})`
      : `[Boss] ${b.label} spawns at ${hhmm} (in ${formatMmoCountdown(remSec)})`;
    flashCopy(`boss-${b.id}`, text);
  };

  // =========================================================================
  // TAB 2: PER-APP AUDIO MIXER & MIC MUTE (P1)
  // =========================================================================
  const [mixer, setMixer] = useState<AudioMixerSnapshot | null>(null);
  const [mixerBusy, setMixerBusy] = useState(false);
  const [mixerError, setMixerError] = useState<string | null>(null);

  const loadMixer = useCallback(async () => {
    setMixerBusy(true);
    setMixerError(null);
    try {
      const snap = await dockBridge.getAudioMixerSnapshot();
      setMixer(snap);
    } catch (err) {
      setMixerError(err instanceof Error ? err.message : String(err));
    } finally {
      setMixerBusy(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "mixer") {
      void loadMixer();
    }
  }, [tab, loadMixer]);

  const handleAppVolume = async (pid: number, vol: number) => {
    setMixer((prev) =>
      prev
        ? {
            ...prev,
            sessions: prev.sessions.map((s) =>
              s.pid === pid ? { ...s, volumePercent: vol, muted: vol === 0 ? s.muted : false } : s
            ),
          }
        : prev
    );
    try {
      const next = await dockBridge.setAppAudioVolume(pid, vol);
      setMixer(next);
    } catch {
      // ignore transient drag error
    }
  };

  const handleAppMute = async (pid: number, muted: boolean) => {
    try {
      const next = await dockBridge.setAppAudioMute(pid, muted);
      setMixer(next);
    } catch (err) {
      setMixerError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleMicToggle = async () => {
    if (!mixer) return;
    try {
      const next = await dockBridge.setMicMute(!mixer.micMuted);
      setMixer(next);
    } catch (err) {
      setMixerError(err instanceof Error ? err.message : String(err));
    }
  };

  // =========================================================================
  // TAB 3: PING/JITTER RADAR, AUTO-KIT SWITCH & AFK WATCHDOG (P1 + P3)
  // =========================================================================
  const [pingHost, setPingHost] = useState("1.1.1.1");
  const [pingRes, setPingRes] = useState<GamePingResult | null>(null);
  const [pingBusy, setPingBusy] = useState(false);

  const runPing = async (hostOverride?: string) => {
    const target = (hostOverride ?? pingHost).trim();
    if (!target) return;
    setPingHost(target);
    setPingBusy(true);
    try {
      const res = await dockBridge.pingGameServer(target);
      setPingRes(res);
    } catch (err) {
      setPingRes({
        host: target,
        resolvedIp: null,
        minMs: null,
        avgMs: null,
        maxMs: null,
        jitterMs: null,
        lossPercent: 100,
        samples: [],
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setPingBusy(false);
    }
  };

  const [exeDraft, setExeDraft] = useState("");
  const watchedExes = settings.watchedGameExes ?? [];

  const addWatchedExe = async (rawExe: string) => {
    const clean = rawExe.trim().split(/[/\\]/).pop()?.toLowerCase() ?? "";
    if (!clean || watchedExes.includes(clean)) return;
    await onUpdateSettings({
      ...settings,
      watchedGameExes: [...watchedExes, clean].slice(0, 24),
    });
    setExeDraft("");
  };

  const removeWatchedExe = async (exe: string) => {
    await onUpdateSettings({
      ...settings,
      watchedGameExes: watchedExes.filter((e) => e !== exe),
    });
  };

  const [watchdog, setWatchdog] = useState<WatchdogStatus | null>(null);
  const [watchdogSnap, setWatchdogSnap] = useState<WatchdogSnapshotResult | null>(null);
  const [selectedHwnd, setSelectedHwnd] = useState<number>(0);
  const [watchdogMsg, setWatchdogMsg] = useState<string | null>(null);
  const [watchdogBusy, setWatchdogBusy] = useState(false);
  const prevStateRef = useRef<string>("idle");

  const openWindows = useMemo(() => {
    const list: Array<{ hwnd: number; appName: string; title: string; exeName: string }> = [];
    for (const group of apps) {
      const exeName = group.exePath.split(/[/\\]/).pop() ?? "";
      for (const w of group.windows) {
        list.push({
          hwnd: w.hwnd,
          appName: w.appName || group.appName,
          title: w.title || group.appName,
          exeName,
        });
      }
    }
    return list;
  }, [apps]);

  const refreshWatchdog = useCallback(async () => {
    try {
      const status = await dockBridge.getGamingWatchdogStatus();
      if (
        prevStateRef.current === "alive" &&
        (status.state === "hung" || status.state === "closed")
      ) {
        playWatchdogAlertChime();
      }
      prevStateRef.current = status.state;
      setWatchdog(status);
      if (status.watchedHwnd) setSelectedHwnd(status.watchedHwnd);
    } catch (err) {
      setWatchdogMsg(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    if (tab !== "watchdog") return;
    void refreshWatchdog();
    const id = window.setInterval(() => void refreshWatchdog(), 5000);
    return () => window.clearInterval(id);
  }, [tab, refreshWatchdog]);

  const handleToggleWatch = async (watch: boolean) => {
    setWatchdogBusy(true);
    setWatchdogMsg(null);
    setWatchdogSnap(null);
    try {
      if (!watch) {
        const st = await dockBridge.setWatchedGameWindow(null, null);
        setWatchdog(st);
      } else {
        const win = openWindows.find((w) => w.hwnd === selectedHwnd) ?? openWindows[0];
        if (!win) return;
        setSelectedHwnd(win.hwnd);
        const st = await dockBridge.setWatchedGameWindow(
          win.hwnd,
          `${win.appName} — ${win.title}`
        );
        setWatchdog(st);
      }
    } catch (err) {
      setWatchdogMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setWatchdogBusy(false);
    }
  };

  const handleCaptureSnapshot = async () => {
    setWatchdogBusy(true);
    setWatchdogMsg(null);
    try {
      const res = await dockBridge.captureGamingWatchdogSnapshot();
      setWatchdog(res.status);
      setWatchdogSnap(res);
      if (!res.imageDataUrl) {
        setWatchdogMsg(
          isTr ? "Pencere simge durumunda veya yakalanamadı." : "Window minimized or unavailable."
        );
      }
    } catch (err) {
      setWatchdogMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setWatchdogBusy(false);
    }
  };

  // =========================================================================
  // TAB 4: MARKET TAX & FARM SESSION TRACKER (P2)
  // =========================================================================
  const [buyPrice, setBuyPrice] = useState("1000000");
  const [sellPrice, setSellPrice] = useState("1250000");
  const [taxPct, setTaxPct] = useState("3");
  const [qty, setQty] = useState("1");

  const marketCalc = useMemo(() => {
    const b = Math.max(0, Number(buyPrice) || 0);
    const s = Math.max(0, Number(sellPrice) || 0);
    const tax = Math.max(0, Math.min(50, Number(taxPct) || 0));
    const q = Math.max(1, Number(qty) || 1);
    const gross = s * q;
    const taxPaid = gross * (tax / 100);
    const netRevenue = gross - taxPaid;
    const netProfit = netRevenue - b * q;
    const breakEven = tax < 100 ? b / (1 - tax / 100) : b;
    return { taxPaid, netProfit, breakEven };
  }, [buyPrice, sellPrice, taxPct, qty]);

  const [farmLabel, setFarmLabel] = useState("");
  const [farmStartedAt, setFarmStartedAt] = useState<number | null>(null);
  const [farmGross, setFarmGross] = useState("0");
  const [farmCost, setFarmCost] = useState("0");
  const [farmHistory, setFarmHistory] = useState<FarmSessionRecord[]>(() =>
    loadJsonArray<FarmSessionRecord>(FARM_HISTORY_KEY)
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(FARM_HISTORY_KEY, JSON.stringify(farmHistory));
    } catch {
      // ignore
    }
  }, [farmHistory]);

  const farmElapsedSec = farmStartedAt ? Math.max(1, Math.floor((nowMs - farmStartedAt) / 1000)) : 0;
  const farmNet = (Number(farmGross) || 0) - (Number(farmCost) || 0);
  const farmPerHour = farmElapsedSec > 0 ? Math.round((farmNet / farmElapsedSec) * 3600) : 0;

  const stopAndSaveFarm = () => {
    if (!farmStartedAt) return;
    const rec: FarmSessionRecord = {
      id: `farm-${Date.now().toString(36)}`,
      label: farmLabel.trim() || (isTr ? "Farm Oturumu" : "Farm Session"),
      durationSec: farmElapsedSec,
      netProfit: farmNet,
      perHour: farmPerHour,
      savedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };
    setFarmHistory((prev) => [rec, ...prev].slice(0, 8));
    setFarmStartedAt(null);
    setFarmGross("0");
    setFarmCost("0");
  };

  // =========================================================================
  // TAB 5: CATEGORIZED VAULT & RECENT CLIPS / SCREENSHOTS (P4)
  // =========================================================================
  const [vaultCat, setVaultCat] = useState<VaultCategory>("All");
  const [vaultTitle, setVaultTitle] = useState("");
  const [vaultBody, setVaultBody] = useState("");
  const [vaultNewCat, setVaultNewCat] = useState<Exclude<VaultCategory, "All">>("Market");
  const [clips, setClips] = useState<RecentClipsSnapshot | null>(null);
  const [clipsBusy, setClipsBusy] = useState(false);

  const loadClips = useCallback(async () => {
    setClipsBusy(true);
    try {
      const snap = await dockBridge.listRecentClips();
      setClips(snap);
    } catch {
      // ignore
    } finally {
      setClipsBusy(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "vault") {
      void loadClips();
    }
  }, [tab, loadClips]);

  const filteredSnippets = useMemo(() => {
    if (vaultCat === "All") return snippets;
    return snippets.filter((s) => s.category.toLowerCase() === vaultCat.toLowerCase());
  }, [snippets, vaultCat]);

  const handleAddVault = (e: React.FormEvent) => {
    e.preventDefault();
    if (!vaultBody.trim()) return;
    onAddSnippet(vaultTitle.trim() || vaultNewCat, vaultNewCat, vaultBody.trim());
    setVaultTitle("");
    setVaultBody("");
  };

  const handleCopyClipImage = async (path: string) => {
    try {
      await dockBridge.copyClipImageToClipboard(path);
      setCopiedKey(`clip-${path}`);
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === `clip-${path}` ? null : curr));
      }, 1400);
    } catch {
      // ignore
    }
  };

  const autoSleepOn = settings.gameAutoSleep ?? true;
  const autoKitOn = settings.autoGameKitSwitch ?? false;

  return (
    <div className="popover-body gm-pop">
      <div className="gm-tab-bar" role="tablist">
        {(
          [
            ["events", Swords, isTr ? "Etkinlik" : "Events"],
            ["mixer", Sliders, isTr ? "Mikser" : "Mixer"],
            ["watchdog", Wifi, isTr ? "Ping/AFK" : "Ping/AFK"],
            ["economy", Coins, isTr ? "Pazar" : "Economy"],
            ["vault", ImageIcon, isTr ? "Klip/Pano" : "Clips"],
          ] as const
        ).map(([id, Icon, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`gm-tab-btn ${tab === id ? "is-active" : ""}`}
            onClick={() => setTab(id)}
          >
            <Icon size={12} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* ================= TAB 1: EVENTS & BOSS ================= */}
      {tab === "events" && (
        <div className="ind-pop-section">
          <div className="ind-add-row">
            <select
              className="notes-input ind-select"
              value={selectedPack}
              onChange={(e) => setSelectedPack(e.target.value)}
            >
              {MMO_PRESET_PACKS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="settings-btn"
              onClick={() => void handleLoadPack(selectedPack)}
            >
              {isTr ? "Yükle" : "Load"}
            </button>
            <button
              type="button"
              className="settings-icon-btn"
              title={isTr ? "Klan için JSON kopyala" : "Copy schedule JSON"}
              onClick={() => flashCopy("sched-exp", JSON.stringify(schedule, null, 2))}
            >
              {copiedKey === "sched-exp" ? <Check size={11} /> : <Download size={11} />}
            </button>
            <button
              type="button"
              className="settings-icon-btn"
              title={isTr ? "JSON İçe Aktar" : "Import JSON"}
              onClick={() => setImportOpen((v) => !v)}
            >
              <Upload size={11} />
            </button>
          </div>

          {importOpen && (
            <div className="ind-calc-card">
              <textarea
                rows={3}
                className="notes-input"
                placeholder='[{"name":"JR","times":["07:40","22:40"],"notifyMinutesBefore":10}]'
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
              />
              <button type="button" className="settings-btn" onClick={() => void handleImportSchedule()}>
                {isTr ? "Takvimi İçe Aktar" : "Apply Imported JSON"}
              </button>
            </div>
          )}
          {importMsg && <div className="ind-pitch-feedback">{importMsg}</div>}

          <div className="gm-event-list">
            {upcoming.length === 0 ? (
              <span className="settings-hint">
                {isTr ? "Etkinlik yok — yukarıdan oyun paketi yükleyebilirsiniz." : "No events — load a preset pack above."}
              </span>
            ) : (
              upcoming.map(({ event, nextTime, remainingSec, isSoon }) => (
                <div key={event.id} className={`gm-event-row ${isSoon ? "is-soon" : ""}`}>
                  <div className="gm-event-meta">
                    <span className="gm-event-name">
                      <strong>{event.name}</strong>
                      <span className="ind-proto-badge">{nextTime}</span>
                    </span>
                    <span className="gm-event-sub">{event.times.join(" · ")}</span>
                  </div>
                  <span className="gm-countdown">{formatMmoCountdown(remainingSec)}</span>
                  <button
                    type="button"
                    className="note-del-btn"
                    onClick={() => void handleDeleteEvent(event.id)}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))
            )}
          </div>

          <form className="ind-add-form" onSubmit={(e) => void handleAddEvent(e)}>
            <div className="ind-add-row">
              <input
                type="text"
                className="notes-input"
                placeholder={isTr ? "Etkinlik (JR/Raid)" : "Event (JR/Raid)"}
                value={evName}
                onChange={(e) => setEvName(e.target.value)}
                required
              />
              <input
                type="text"
                className="notes-input"
                placeholder="07:40, 22:40"
                value={evTimes}
                onChange={(e) => setEvTimes(e.target.value)}
                required
              />
              <label className="gm-notify-wrap" title={isTr ? "Kaç dk önce uyarsın" : "Warn minutes before"}>
                <span>{isTr ? "Dk" : "Min"}</span>
                <input
                  type="number"
                  min={1}
                  max={60}
                  className="notes-input gm-notify-input"
                  value={evNotify}
                  onChange={(e) => setEvNotify(e.target.value)}
                />
              </label>
              <button type="submit" className="notes-add-btn">
                <Plus size={14} />
              </button>
            </div>
          </form>

          <div className="ind-pop-bar gm-boss-head">
            <span className="ind-pop-heading">
              {isTr ? "Boss Respawn & Discord Paylaş" : "Boss Respawn & Discord Share"}
            </span>
          </div>
          <div className="gm-boss-controls">
            <input
              type="text"
              className="notes-input"
              placeholder={isTr ? "Boss adı (Samma...)" : "Boss name..."}
              value={bossLabel}
              onChange={(e) => setBossLabel(e.target.value)}
            />
            {[15, 30, 60, 120].map((m) => (
              <button
                key={m}
                type="button"
                className="settings-btn"
                onClick={() => startBossTimer(m)}
              >
                +{m >= 60 ? `${m / 60}h` : `${m}m`}
              </button>
            ))}
          </div>
          {bossTimers.length > 0 && (
            <div className="gm-boss-list">
              {bossTimers.map((b) => {
                const remSec = Math.max(0, Math.floor((b.targetEpochMs - nowMs) / 1000));
                return (
                  <div key={b.id} className={`gm-boss-row ${remSec === 0 ? "is-ready" : ""}`}>
                    <Clock size={11} />
                    <span className="gm-boss-label">{b.label}</span>
                    <span className="gm-countdown">
                      {remSec === 0 ? (isTr ? "HAZIR!" : "SPAWN!") : formatMmoCountdown(remSec)}
                    </span>
                    <button
                      type="button"
                      className="settings-icon-btn"
                      title={isTr ? "Discord için kopyala" : "Copy spawn time for Discord"}
                      onClick={() => shareBossTimer(b)}
                    >
                      {copiedKey === `boss-${b.id}` ? <Check size={11} /> : <Copy size={11} />}
                    </button>
                    <button
                      type="button"
                      className="note-del-btn"
                      onClick={() => setBossTimers((p) => p.filter((x) => x.id !== b.id))}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================= TAB 2: PER-APP AUDIO MIXER (P1) ================= */}
      {tab === "mixer" && (
        <div className="ind-pop-section">
          <div className="ind-pop-bar">
            <span className="ind-pop-heading">
              {isTr ? "Uygulama Ses Mikseri (CoreAudio)" : "Per-App Volume Mixer"}
            </span>
            <div className="ind-pop-bar-actions">
              <button
                type="button"
                className={`settings-btn ${mixer?.micMuted ? "is-danger-subtle" : ""}`}
                disabled={!mixer?.micAvailable}
                onClick={() => void handleMicToggle()}
              >
                {mixer?.micMuted ? <MicOff size={11} /> : <Mic size={11} />}
                <span>
                  {mixer?.micMuted
                    ? isTr ? "Mikrofon Kapalı" : "Mic Muted"
                    : isTr ? "Mikrofon Açık" : "Mic Live"}
                </span>
              </button>
              <button
                type="button"
                className="settings-icon-btn"
                disabled={mixerBusy}
                onClick={() => void loadMixer()}
              >
                <RefreshCw size={11} className={mixerBusy ? "is-spinning" : ""} />
              </button>
            </div>
          </div>

          {mixerError && <div className="ind-pop-error">{mixerError}</div>}

          <div className="gm-mixer-list">
            {(mixer?.sessions ?? []).length === 0 ? (
              <span className="settings-hint">
                {mixerBusy
                  ? isTr ? "Ses oturumları okunuyor..." : "Loading audio sessions..."
                  : isTr
                  ? "Aktif ses çıkışı yapan uygulama yok (Discord/Spotify/Oyun açılınca görünür)."
                  : "No active app audio sessions detected yet."}
              </span>
            ) : (
              (mixer?.sessions ?? []).map((s) => (
                <div key={s.pid} className={`gm-mixer-row ${s.isActive ? "is-playing" : ""}`}>
                  <div className="gm-mixer-top">
                    <span className="gm-mixer-name">
                      <span className={`ind-status-dot ${s.isActive ? "is-up" : "is-idle"}`} />
                      <strong>{s.appName}</strong>
                    </span>
                    <div className="ind-pop-bar-actions">
                      <span className="gm-mixer-pct">{s.muted ? "MUTE" : `${s.volumePercent}%`}</span>
                      <button
                        type="button"
                        className="settings-icon-btn"
                        onClick={() => void handleAppMute(s.pid, !s.muted)}
                      >
                        {s.muted ? <VolumeX size={11} /> : <Volume2 size={11} />}
                      </button>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={s.volumePercent}
                    className="gm-mixer-slider"
                    onChange={(e) => void handleAppVolume(s.pid, Number(e.target.value))}
                  />
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ================= TAB 3: PING RADAR, AUTO-KIT & WATCHDOG (P1 + P3) ================= */}
      {tab === "watchdog" && (
        <div className="ind-pop-section gm-scroll-col">
          {/* Ping & Jitter Radar */}
          <div className="ind-calc-card">
            <div className="ind-pop-bar">
              <span className="ind-pop-heading">
                <Activity size={11} /> {isTr ? "Ping & Jitter Radarı (ICMP)" : "Ping & Jitter Radar"}
              </span>
              <div className="gm-preset-pills">
                {PING_PRESETS.map((p) => (
                  <button
                    key={p.host}
                    type="button"
                    className="ind-subpill"
                    disabled={pingBusy}
                    onClick={() => void runPing(p.host)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="ind-add-row">
              <input
                type="text"
                className="notes-input"
                placeholder="1.1.1.1 / game gateway IP"
                value={pingHost}
                onChange={(e) => setPingHost(e.target.value)}
              />
              <button
                type="button"
                className="settings-btn"
                disabled={pingBusy}
                onClick={() => void runPing()}
              >
                <RefreshCw size={11} className={pingBusy ? "is-spinning" : ""} />
                <span>Ping</span>
              </button>
            </div>
            {pingRes && (
              <div className="ind-kpi-grid">
                <div className="ind-kpi is-highlight">
                  <span>Avg Ping</span>
                  <strong>{pingRes.avgMs !== null ? `${pingRes.avgMs} ms` : "--"}</strong>
                </div>
                <div className="ind-kpi">
                  <span>Jitter</span>
                  <strong>{pingRes.jitterMs !== null ? `±${pingRes.jitterMs} ms` : "--"}</strong>
                </div>
                <div className="ind-kpi">
                  <span>Loss</span>
                  <strong>{pingRes.lossPercent}%</strong>
                </div>
              </div>
            )}
          </div>

          {/* Auto-Sleep + Dual-Monitor HUD + Auto-Kit Switch */}
          <div className="gm-sleep-card">
            <div className="gm-sleep-top">
              <span className="gm-sleep-title">
                <Moon size={12} className="widget-accent-cyan" />
                <strong>Game Auto-Sleep</strong>
              </span>
              <label className="ind-pop-auto-toggle">
                <input
                  type="checkbox"
                  checked={autoSleepOn}
                  onChange={(e) => void onUpdateSettings({ ...settings, gameAutoSleep: e.target.checked })}
                />
                <span>{autoSleepOn ? (isTr ? "Açık" : "On") : (isTr ? "Kapalı" : "Off")}</span>
              </label>
            </div>
            <div className="gm-sleep-top">
              <span className="gm-sleep-title">
                <Monitor size={12} className="widget-accent-amber" />
                <strong>{isTr ? "Çift Monitör Oyun HUD" : "Dual-Monitor HUD"}</strong>
              </span>
              <label className="ind-pop-auto-toggle" title="Show dock on secondary monitor while hiding on fullscreen monitor">
                <input
                  type="checkbox"
                  checked={settings.showOnAllMonitors && settings.hideOnFullscreen}
                  onChange={(e) =>
                    void onUpdateSettings({
                      ...settings,
                      showOnAllMonitors: e.target.checked,
                      hideOnFullscreen: true,
                    })
                  }
                />
                <span>{settings.showOnAllMonitors ? "All Mon" : "Single"}</span>
              </label>
            </div>
            <div className="gm-sleep-top">
              <span className="gm-sleep-title">
                <Gamepad2 size={12} className="widget-accent-green" />
                <strong>{isTr ? "Otomatik Oyun Kit Geçişi" : "Auto-Kit on Game Launch"}</strong>
              </span>
              <label className="ind-pop-auto-toggle">
                <input
                  type="checkbox"
                  checked={autoKitOn}
                  onChange={(e) =>
                    void onUpdateSettings({ ...settings, autoGameKitSwitch: e.target.checked })
                  }
                />
                <span>{autoKitOn ? (isTr ? "Açık" : "On") : (isTr ? "Kapalı" : "Off")}</span>
              </label>
            </div>
            {autoKitOn && (
              <div className="gm-exe-box">
                <div className="ind-add-row">
                  <input
                    type="text"
                    className="notes-input"
                    placeholder="KnightOnLine.exe, cs2.exe..."
                    value={exeDraft}
                    onChange={(e) => setExeDraft(e.target.value)}
                  />
                  <button
                    type="button"
                    className="notes-add-btn"
                    onClick={() => void addWatchedExe(exeDraft)}
                  >
                    <Plus size={13} />
                  </button>
                </div>
                <div className="gm-exe-chips">
                  {watchedExes.map((exe) => (
                    <span key={exe} className="gm-exe-chip">
                      {exe}
                      <button type="button" onClick={() => void removeWatchedExe(exe)}>
                        ×
                      </button>
                    </span>
                  ))}
                  {watchedExes.length === 0 && (
                    <span className="settings-hint">
                      {isTr ? "Oyun .exe adı ekle (açılınca Gaming, kapanınca önceki kit)." : "Add game .exe name to auto-switch kit."}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Opt-in AFK Watchdog + Static Frame Diff */}
          <div className="gm-watchdog-status">
            <span
              className={`ind-status-dot ${
                watchdog?.state === "alive"
                  ? "is-up"
                  : watchdog?.state === "hung" || watchdog?.state === "closed"
                  ? "is-down"
                  : "is-idle"
              }`}
            />
            <div className="ind-device-main">
              <span className="ind-device-label">
                <strong>
                  {watchdog?.watchedTitle ?? (isTr ? "AFK Watchdog seçilmedi" : "No watched window")}
                </strong>
                <span className="ind-proto-badge">{(watchdog?.state ?? "idle").toUpperCase()}</span>
              </span>
              <span className="ind-device-sub">
                {(watchdogSnap?.staticStreak ?? 0) >= 3
                  ? isTr
                    ? `⚠ Ekran ${watchdogSnap?.staticStreak} kontroldür sabit (donma/DC olabilir)`
                    : `⚠ Frame static for ${watchdogSnap?.staticStreak} checks (possible freeze)`
                  : isTr
                  ? "Tek pencere opt-in izleme (Companion 3sn limit)"
                  : "Opt-in single-window watchdog (3s LAN limit)"}
              </span>
            </div>
            <button type="button" className="settings-icon-btn" onClick={() => void refreshWatchdog()}>
              <RefreshCw size={11} />
            </button>
          </div>

          <div className="ind-add-row">
            <select
              className="notes-input ind-select"
              value={selectedHwnd}
              onChange={(e) => setSelectedHwnd(Number(e.target.value))}
            >
              <option value={0}>{isTr ? "Pencere seçin..." : "Select window..."}</option>
              {openWindows.map((w) => (
                <option key={w.hwnd} value={w.hwnd}>
                  {w.appName} — {w.title.slice(0, 32)}
                </option>
              ))}
            </select>
            {watchdog?.watchedHwnd ? (
              <button
                type="button"
                className="settings-btn is-danger-subtle"
                disabled={watchdogBusy}
                onClick={() => void handleToggleWatch(false)}
              >
                {isTr ? "Durdur" : "Stop"}
              </button>
            ) : (
              <button
                type="button"
                className="settings-btn"
                disabled={watchdogBusy || openWindows.length === 0}
                onClick={() => void handleToggleWatch(true)}
              >
                <ShieldCheck size={11} />
                <span>{isTr ? "İzle" : "Watch"}</span>
              </button>
            )}
          </div>

          {watchdog?.watchedHwnd && (
            <button
              type="button"
              className="vibe-main-btn"
              disabled={watchdogBusy}
              onClick={() => void handleCaptureSnapshot()}
            >
              <Camera size={13} />
              <span>{isTr ? "Anlık Görüntü & Hareket Testi" : "Snapshot & Motion Check"}</span>
            </button>
          )}
          {watchdogMsg && <div className="ind-pitch-feedback">{watchdogMsg}</div>}
          {watchdogSnap?.imageDataUrl && (
            <div className="gm-snapshot-preview">
              <img src={watchdogSnap.imageDataUrl} alt="Watched game window" />
            </div>
          )}
        </div>
      )}

      {/* ================= TAB 4: MARKET TAX & FARM TRACKER (P2) ================= */}
      {tab === "economy" && (
        <div className="ind-pop-section gm-scroll-col">
          <div className="ind-calc-card">
            <span className="ind-pop-heading">
              {isTr ? "Pazar Vergi & Net Kâr Hesabı" : "Market Tax & Profit Calc"}
            </span>
            <div className="ind-field-grid">
              <label className="ind-field">
                <span>{isTr ? "Alış" : "Buy"}</span>
                <input
                  type="number"
                  className="notes-input"
                  value={buyPrice}
                  onChange={(e) => setBuyPrice(e.target.value)}
                />
              </label>
              <label className="ind-field">
                <span>{isTr ? "Satış" : "Sell"}</span>
                <input
                  type="number"
                  className="notes-input"
                  value={sellPrice}
                  onChange={(e) => setSellPrice(e.target.value)}
                />
              </label>
              <label className="ind-field">
                <span>{isTr ? "Vergi (%)" : "Tax (%)"}</span>
                <input
                  type="number"
                  step="0.5"
                  className="notes-input"
                  value={taxPct}
                  onChange={(e) => setTaxPct(e.target.value)}
                />
              </label>
            </div>
            <div className="ind-add-row">
              <label className="gm-notify-wrap">
                <span>{isTr ? "Adet" : "Qty"}</span>
                <input
                  type="number"
                  min={1}
                  className="notes-input gm-notify-input"
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                />
              </label>
              {[0, 3, 5, 10].map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`ind-subpill ${Number(taxPct) === t ? "is-active" : ""}`}
                  onClick={() => setTaxPct(String(t))}
                >
                  %{t}
                </button>
              ))}
            </div>
            <div className="ind-kpi-grid">
              <div className={`ind-kpi ${marketCalc.netProfit >= 0 ? "is-highlight" : ""}`}>
                <span>{isTr ? "Net Kâr" : "Net Profit"}</span>
                <strong>{Math.round(marketCalc.netProfit).toLocaleString()}</strong>
              </div>
              <div className="ind-kpi">
                <span>{isTr ? "Vergi" : "Tax"}</span>
                <strong>{Math.round(marketCalc.taxPaid).toLocaleString()}</strong>
              </div>
              <div className="ind-kpi">
                <span>{isTr ? "Başabaş" : "Break-Even"}</span>
                <strong>{Math.ceil(marketCalc.breakEven).toLocaleString()}</strong>
              </div>
            </div>
          </div>

          <div className="ind-calc-card">
            <div className="ind-pop-bar">
              <span className="ind-pop-heading">
                {isTr ? "Saatlik Farm & Drop Takibi" : "Hourly Farm Session"}
              </span>
              {farmStartedAt && (
                <span className="gm-countdown">{formatMmoCountdown(farmElapsedSec)}</span>
              )}
            </div>
            <div className="ind-add-row">
              <input
                type="text"
                className="notes-input"
                placeholder={isTr ? "Slot adı (örn. Eslant AOC)" : "Spot (e.g. Grind Spot)"}
                value={farmLabel}
                onChange={(e) => setFarmLabel(e.target.value)}
              />
              {!farmStartedAt ? (
                <button
                  type="button"
                  className="settings-btn"
                  onClick={() => setFarmStartedAt(Date.now())}
                >
                  <Play size={11} /> {isTr ? "Başlat" : "Start"}
                </button>
              ) : (
                <button
                  type="button"
                  className="settings-btn is-danger-subtle"
                  onClick={stopAndSaveFarm}
                >
                  <Square size={11} /> {isTr ? "Bitir" : "Save"}
                </button>
              )}
            </div>
            <div className="ind-field-grid">
              <label className="ind-field">
                <span>{isTr ? "Drop / Gelir" : "Loot / Gross"}</span>
                <input
                  type="number"
                  className="notes-input"
                  value={farmGross}
                  onChange={(e) => setFarmGross(e.target.value)}
                />
              </label>
              <label className="ind-field">
                <span>{isTr ? "Pot / Masraf" : "Supply Cost"}</span>
                <input
                  type="number"
                  className="notes-input"
                  value={farmCost}
                  onChange={(e) => setFarmCost(e.target.value)}
                />
              </label>
              <div className="ind-kpi is-highlight">
                <span>{isTr ? "Net / Saat" : "Net / Hr"}</span>
                <strong>{farmPerHour.toLocaleString()}</strong>
              </div>
            </div>
            {farmHistory.length > 0 && (
              <div className="gm-farm-hist">
                {farmHistory.slice(0, 3).map((rec) => (
                  <div key={rec.id} className="gm-boss-row">
                    <span className="gm-boss-label">
                      {rec.label} ({rec.savedAt})
                    </span>
                    <span className="gm-countdown">{rec.perHour.toLocaleString()}/h</span>
                    <button
                      type="button"
                      className="note-del-btn"
                      onClick={() => setFarmHistory((p) => p.filter((x) => x.id !== rec.id))}
                    >
                      <Trash2 size={10} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= TAB 5: CATEGORIZED VAULT & RECENT CLIPS (P4) ================= */}
      {tab === "vault" && (
        <div className="ind-pop-section gm-scroll-col">
          <div className="ind-pop-bar">
            <span className="ind-pop-heading">
              {isTr ? "Son Ekran Görüntüleri (1-Tık Discord Kopyala)" : "Recent Screenshots (1-Click Copy)"}
            </span>
            <div className="ind-pop-bar-actions">
              {clips?.folder && (
                <button
                  type="button"
                  className="settings-icon-btn"
                  title={clips.folder}
                  onClick={() => void dockBridge.revealWorkspace(clips.folder)}
                >
                  <FolderOpen size={11} />
                </button>
              )}
              <button
                type="button"
                className="settings-icon-btn"
                disabled={clipsBusy}
                onClick={() => void loadClips()}
              >
                <RefreshCw size={11} className={clipsBusy ? "is-spinning" : ""} />
              </button>
            </div>
          </div>

          {(clips?.items ?? []).length === 0 ? (
            <span className="settings-hint">
              {isTr
                ? "Pictures\\Screenshots klasöründe yakın tarihli ekran görüntüsü bulunamadı."
                : "No recent screenshots found in Pictures\\Screenshots."}
            </span>
          ) : (
            <div className="gm-clips-grid">
              {(clips?.items ?? []).map((item) => (
                <button
                  key={item.path}
                  type="button"
                  className="gm-clip-card"
                  title={`${item.name} (${item.sizeKb} KB) — Click to copy image`}
                  onClick={() => void handleCopyClipImage(item.path)}
                >
                  {item.thumbnailDataUrl ? (
                    <img src={item.thumbnailDataUrl} alt={item.name} />
                  ) : (
                    <div className="gm-clip-placeholder">
                      <ImageIcon size={16} />
                    </div>
                  )}
                  <span className="gm-clip-meta">
                    {copiedKey === `clip-${item.path}` ? (
                      <strong>{isTr ? "Kopyalandı!" : "Copied!"}</strong>
                    ) : (
                      <span>{item.name}</span>
                    )}
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className="ind-pop-bar gm-boss-head">
            <span className="ind-pop-heading">
              {isTr ? "Klan / Pazar / Build Panosu" : "Clan / Market / Build Vault"}
            </span>
          </div>
          <div className="ind-subpills">
            {(["All", "Market", "Party", "Discord", "Build"] as const).map((c) => (
              <button
                key={c}
                type="button"
                className={`ind-subpill ${vaultCat === c ? "is-active" : ""}`}
                onClick={() => setVaultCat(c)}
              >
                {c}
              </button>
            ))}
          </div>

          <form className="ind-add-form" onSubmit={handleAddVault}>
            <div className="ind-add-row">
              <select
                className="notes-input ind-select gm-cat-select"
                value={vaultNewCat}
                onChange={(e) => setVaultNewCat(e.target.value as Exclude<VaultCategory, "All">)}
              >
                <option value="Market">Market</option>
                <option value="Party">Party</option>
                <option value="Discord">Discord</option>
                <option value="Build">Build</option>
              </select>
              <input
                type="text"
                className="notes-input"
                placeholder={isTr ? "Başlık" : "Title"}
                value={vaultTitle}
                onChange={(e) => setVaultTitle(e.target.value)}
              />
            </div>
            <div className="ind-add-row">
              <input
                type="text"
                className="notes-input"
                placeholder={isTr ? "Panoya kopyalanacak metin..." : "Text to copy..."}
                value={vaultBody}
                onChange={(e) => setVaultBody(e.target.value)}
              />
              <button type="submit" className="notes-add-btn">
                <Plus size={14} />
              </button>
            </div>
          </form>

          <div className="gm-event-list">
            {filteredSnippets.map((s) => (
              <div key={s.id} className="ind-device-row">
                <div className="ind-device-main">
                  <span className="ind-device-label">
                    <strong>{s.title}</strong>
                    {s.category && <span className="ind-proto-badge">{s.category}</span>}
                  </span>
                  <span className="ind-device-sub">{s.body}</span>
                </div>
                <button
                  type="button"
                  className="settings-btn"
                  onClick={() => flashCopy(`snip-${s.id}`, s.body)}
                >
                  {copiedKey === `snip-${s.id}` ? <Check size={11} /> : <Copy size={11} />}
                </button>
                <button
                  type="button"
                  className="note-del-btn"
                  onClick={() => onDeleteSnippet(s.id)}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
