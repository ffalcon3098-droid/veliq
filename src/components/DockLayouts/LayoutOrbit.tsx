import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppWindow,
  Check,
  Copy,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  GitBranch,
  Globe,
  Layers,
  LayoutGrid,
  Monitor,
  Moon,
  Orbit,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Star,
  StickyNote,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import { useI18n } from "../../i18n/useI18n";
import {
  applyAtelierRuntimeTokens,
  resolveEffectiveSurface,
} from "../../utils/atelierTheme";
import {
  applyThemePresetToSettings,
  detectActiveThemePreset,
  getNextThemePresetId,
  getThemePreset,
} from "../../themes/themePresets";
import { WIDGET_REGISTRY } from "../../widgets/registry";
import { WORKSPACE_KITS } from "../../kits/workspaceKits";
import { MacroRing } from "./MacroRing";
import { buildMacroSlotMap, computeRingSlotCount } from "./macroSlots";
import type {
  DockTheme,
  LayoutPin,
  LayoutProfilePatch,
  LayoutWindow,
  LayoutWindowPreview,
  MonitorInfo,
  SpaceLiveMeta,
  StudioSurface,
  WindowInfo,
  WorkLayout,
  WorkLayoutFile,
} from "../../types/dock";
import { rollupStatusLabel } from "../../utils/spaceStatus";

const RESUME_ID = "resume";
const BLUEPRINT_STORAGE_KEY = "veliq.deskStudio.showBlueprint";

const ACCENT_PALETTE = [
  "#38bdf8",
  "#60a5fa",
  "#34d399",
  "#a78bfa",
  "#fbbf24",
  "#fb7185",
  "#f97316",
  "#e2e8f0",
];

const GLYPH_PRESETS = ["", "⌘", "✦", "◈", "◎", "⚡", "⌂", "♪", "▤"];

const DOCK_THEME_OPTIONS: ReadonlyArray<{ id: DockTheme; label: string; short: string }> = [
  { id: "dark-glass", label: "Dark Glass", short: "Dark" },
  { id: "midnight-glass", label: "Midnight", short: "Mid" },
  { id: "ios-glass", label: "iOS Glass", short: "iOS" },
  { id: "light-glass", label: "Light Glass", short: "Light" },
  { id: "emerald-tint", label: "Emerald", short: "Emr" },
  { id: "solid-dark", label: "Solid Dark", short: "Solid" },
  { id: "split-islands", label: "Split Islands", short: "Split" },
  { id: "monolith-hud", label: "Monolith HUD", short: "HUD" },
  { id: "kinetic-shelf", label: "Kinetic Shelf", short: "Shelf" },
  { id: "editorial-mono", label: "Editorial Mono", short: "Mono" },
  { id: "aurora-glass", label: "Aurora Glass", short: "Aurora" },
];

const DOCK_POSITION_OPTIONS: ReadonlyArray<{
  id: "bottom" | "top" | "left" | "right";
  trLabel: string;
  enLabel: string;
}> = [
  { id: "bottom", trLabel: "Alt", enLabel: "Bottom" },
  { id: "top", trLabel: "Üst", enLabel: "Top" },
  { id: "left", trLabel: "Sol", enLabel: "Left" },
  { id: "right", trLabel: "Sağ", enLabel: "Right" },
];

const DEFAULT_WIDGET_IDS = WIDGET_REGISTRY.filter((w) => w.defaultEnabled).map(
  (w) => w.id
);

const DESK_TEMPLATES = [
  {
    preset: "dev",
    trTitle: "Kodlama",
    enTitle: "Coding",
    icon: "⌘",
    color: "#38bdf8",
    trMeta: "Monolith HUD · Diğerlerini küçült · Ajan/Git/Port",
    enMeta: "Monolith HUD · Minimize others · Agents/Git/Ports",
  },
  {
    preset: "focus",
    trTitle: "Derin Odak",
    enTitle: "Deep Focus",
    icon: "✦",
    color: "#fbbf24",
    trMeta: "Kinetic Shelf · Oto Deep Vibe · Sade masa",
    enMeta: "Kinetic Shelf · Auto Deep Vibe · Minimal desk",
  },
  {
    preset: "research",
    trTitle: "Araştırma",
    enTitle: "Research",
    icon: "◈",
    color: "#a78bfa",
    trMeta: "Editorial Mono · Mevcudu koru · Not/Snippet",
    enMeta: "Editorial Mono · Keep open windows · Notes/Snippets",
  },
  {
    preset: "meeting",
    trTitle: "Sunum & Toplantı",
    enTitle: "Presentation & Meeting",
    icon: "◎",
    color: "#34d399",
    trMeta: "Split Islands · Diğerlerini küçült · Temiz sahne",
    enMeta: "Split Islands · Minimize others · Clean stage",
  },
] as const;

type StudioTab = "windows" | "pins" | "widgets" | "profile";

interface ConfirmState {
  kind: "overwrite" | "delete" | "clearWindows";
  id: string;
  name: string;
}

interface PlacedWin {
  index: number;
  appName: string;
  title: string;
  focused: boolean;
  image: string;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
}

interface SpatialScreen {
  key: string;
  label: string;
  aspectRatio: number;
  flexGrow: number;
  windows: PlacedWin[];
}

interface MinimizedWin {
  index: number;
  appName: string;
  title: string;
  focused: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function normExe(p: string): string {
  return p.trim().replace(/\//g, "\\").toLowerCase();
}

function exeBaseName(path: string): string {
  const part = path.split(/[\\/]/).filter(Boolean).pop() ?? "";
  return part.replace(/\.exe$/i, "") || path;
}

function isFocusedWindow(layout: WorkLayout, win: LayoutWindow): boolean {
  if (!layout.focusExe) return false;
  if (normExe(win.exePath) !== normExe(layout.focusExe)) return false;
  if (!layout.focusTitle) return true;
  return win.title.toLowerCase() === layout.focusTitle.toLowerCase();
}

function getWindowMode(win: LayoutWindow): "normal" | "maximized" | "minimized" {
  if (win.minimized) return "minimized";
  if (win.maximized) return "maximized";
  return "normal";
}

function nextWindowMode(
  mode: "normal" | "maximized" | "minimized"
): "normal" | "maximized" | "minimized" {
  if (mode === "normal") return "maximized";
  if (mode === "maximized") return "minimized";
  return "normal";
}

function windowModeLabel(
  mode: "normal" | "maximized" | "minimized",
  isTr: boolean
): string {
  if (mode === "maximized") return isTr ? "Tam Ekran" : "Maximized";
  if (mode === "minimized") return isTr ? "Küçültülü" : "Minimized";
  return "Normal";
}

function buildSpatialBlueprint(
  layout: WorkLayout,
  monitors: MonitorInfo[],
  previews: LayoutWindowPreview[],
  isTr: boolean
): { screens: SpatialScreen[]; minimized: MinimizedWin[] } {
  const minimized: MinimizedWin[] = [];
  const rawVisible: Array<{
    index: number;
    appName: string;
    title: string;
    x: number;
    y: number;
    width: number;
    height: number;
    focused: boolean;
    image: string;
  }> = [];

  layout.windows.forEach((win, index) => {
    const pv = previews[index];
    const isMin = pv ? pv.minimized : win.minimized;
    const focused = pv ? pv.focused : isFocusedWindow(layout, win);
    if (isMin) {
      minimized.push({
        index,
        appName: pv?.appName || win.appName || exeBaseName(win.exePath),
        title: pv?.title || win.title,
        focused,
      });
      return;
    }
    const useVisual =
      win.visualWidth !== undefined &&
      win.visualHeight !== undefined &&
      win.visualWidth > 40 &&
      win.visualHeight > 30;
    const x = pv && pv.width > 0 ? pv.x : useVisual ? win.visualX! : win.x;
    const y = pv && pv.height > 0 ? pv.y : useVisual ? win.visualY! : win.y;
    const width =
      pv && pv.width > 0 ? pv.width : useVisual ? win.visualWidth! : win.width;
    const height =
      pv && pv.height > 0 ? pv.height : useVisual ? win.visualHeight! : win.height;
    rawVisible.push({
      index,
      appName: pv?.appName || win.appName || exeBaseName(win.exePath),
      title: pv?.title || win.title,
      x,
      y,
      width: Math.max(80, width),
      height: Math.max(60, height),
      focused,
      image: pv?.image || "",
    });
  });

  const sortedMonitors = [...monitors].sort((a, b) =>
    a.x !== b.x ? a.x - b.x : a.y - b.y
  );

  const syntheticMonitor = (): MonitorInfo => {
    if (rawVisible.length === 0) {
      return {
        index: 0,
        name: "Ana Ekran",
        x: 0,
        y: 0,
        width: 1920,
        height: 1080,
        workX: 0,
        workY: 0,
        workWidth: 1920,
        workHeight: 1080,
        dpi: 96,
        scaleFactor: 1,
        isPrimary: true,
      };
    }
    let minX = rawVisible[0].x;
    let minY = rawVisible[0].y;
    let maxX = rawVisible[0].x + rawVisible[0].width;
    let maxY = rawVisible[0].y + rawVisible[0].height;
    for (const w of rawVisible) {
      minX = Math.min(minX, w.x);
      minY = Math.min(minY, w.y);
      maxX = Math.max(maxX, w.x + w.width);
      maxY = Math.max(maxY, w.y + w.height);
    }
    const width = Math.max(1280, maxX - minX + 64);
    const height = Math.max(720, maxY - minY + 64);
    return {
      index: 0,
      name: isTr ? "Ekran" : "Screen",
      x: minX - 32,
      y: minY - 32,
      width,
      height,
      workX: minX - 32,
      workY: minY - 32,
      workWidth: width,
      workHeight: height,
      dpi: 96,
      scaleFactor: 1,
      isPrimary: true,
    };
  };

  const targetMonitors =
    sortedMonitors.length > 0 ? sortedMonitors : [syntheticMonitor()];

  const buckets = targetMonitors.map(() => [] as typeof rawVisible);
  for (const w of rawVisible) {
    let bestIdx = 0;
    let bestOverlap = -1;
    let bestDist = Number.POSITIVE_INFINITY;
    const cx = w.x + w.width / 2;
    const cy = w.y + w.height / 2;

    targetMonitors.forEach((m, mIdx) => {
      const ix = Math.max(0, Math.min(w.x + w.width, m.x + m.width) - Math.max(w.x, m.x));
      const iy = Math.max(0, Math.min(w.y + w.height, m.y + m.height) - Math.max(w.y, m.y));
      const area = ix * iy;
      const mcx = m.x + m.width / 2;
      const mcy = m.y + m.height / 2;
      const dist = (cx - mcx) ** 2 + (cy - mcy) ** 2;
      if (area > bestOverlap || (area === bestOverlap && dist < bestDist)) {
        bestOverlap = area;
        bestDist = dist;
        bestIdx = mIdx;
      }
    });
    buckets[bestIdx].push(w);
  }

  const screens: SpatialScreen[] = targetMonitors.map((m, mIdx) => {
    const mw = Math.max(1, m.width);
    const mh = Math.max(1, m.height);
    const windows: PlacedWin[] = buckets[mIdx].map((w) => {
      const leftPct = clamp(((w.x - m.x) / mw) * 100, 1, 90);
      const topPct = clamp(((w.y - m.y) / mh) * 100, 1, 86);
      const widthPct = clamp((w.width / mw) * 100, 10, 99 - leftPct);
      const heightPct = clamp((w.height / mh) * 100, 14, 99 - topPct);
      return {
        index: w.index,
        appName: w.appName,
        title: w.title,
        focused: w.focused,
        image: w.image,
        leftPct,
        topPct,
        widthPct,
        heightPct,
      };
    });
    const ratio = clamp(mw / mh, 0.56, 2.6);
    return {
      key: `${m.index}-${m.x}-${m.y}`,
      label:
        targetMonitors.length > 1
          ? `${isTr ? "Ekran" : "Screen"} ${mIdx + 1}${m.isPrimary ? " ★" : ""} · ${m.width}×${m.height}`
          : `${m.width}×${m.height}`,
      aspectRatio: ratio,
      flexGrow: ratio,
      windows,
    };
  });

  return { screens, minimized };
}

function normalizeSiteUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function loadShowBlueprintPref(): boolean {
  try {
    const raw = window.localStorage.getItem(BLUEPRINT_STORAGE_KEY);
    return raw === null ? true : raw === "true";
  } catch {
    return true;
  }
}

export const LayoutOrbit: React.FC = () => {
  const { t, lang } = useI18n();
  const isTr = lang === "tr";
  const [file, setFile] = useState<WorkLayoutFile | null>(null);
  const [spacesMeta, setSpacesMeta] = useState<SpaceLiveMeta[]>([]);
  const [newSpaceResumeAgent, setNewSpaceResumeAgent] = useState<string>("terminal");
  const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
  const [previews, setPreviews] = useState<LayoutWindowPreview[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [tab, setTab] = useState<StudioTab>("windows");
  const [showBlueprint, setShowBlueprint] = useState<boolean>(loadShowBlueprintPref);
  const [livePickerOpen, setLivePickerOpen] = useState(false);
  const [liveWindows, setLiveWindows] = useState<WindowInfo[]>([]);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [draftPins, setDraftPins] = useState<LayoutPin[]>([]);
  const [newSite, setNewSite] = useState("");
  const [nameDraft, setNameDraft] = useState("");
  const [gitRepoDraft, setGitRepoDraft] = useState("");
  const [drift, setDrift] = useState(false);
  const [origin, setOrigin] = useState({ x: 50, y: 100 });
  const [entered, setEntered] = useState(false);
  const [closing, setClosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [studioMode, setStudioMode] = useState(false);
  const [studioSurface, setStudioSurface] = useState<StudioSurface>("parchment");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);

  const closeTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const toggleBlueprint = useCallback(() => {
    setShowBlueprint((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(BLUEPRINT_STORAGE_KEY, String(next));
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  }, []);

  const triggerClose = useCallback(() => {
    if (closeTimerRef.current !== null) return;
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      dockBridge.finishLayoutOrbit().catch(() => {});
      if (mountedRef.current) {
        setClosing(false);
        setStudioMode(false);
      }
    }, 170);
  }, []);

  const openStudioEditor = useCallback((focusId?: string) => {
    if (focusId) setSelectedId(focusId);
    setStudioMode(true);
    setCreating(false);
    dockBridge.setLayoutOrbitStudio(true).catch(() => {});
  }, []);

  const returnToRing = useCallback(() => {
    setStudioMode(false);
    setCreating(false);
    setLivePickerOpen(false);
    setConfirm(null);
    dockBridge.setLayoutOrbitStudio(false).catch(() => {});
  }, []);

  const loadLiveWindows = useCallback(async () => {
    try {
      const snap = await dockBridge.getSnapshot();
      if (!mountedRef.current) return;
      const seen = new Set<number>();
      const collected: WindowInfo[] = [];
      for (const group of snap.apps ?? []) {
        for (const w of group.windows ?? []) {
          if (seen.has(w.hwnd)) continue;
          seen.add(w.hwnd);
          if (w.exePath.toLowerCase().includes("veliq")) continue;
          collected.push(w);
        }
      }
      collected.sort((a, b) => Number(b.isActive) - Number(a.isActive));
      setLiveWindows(collected);
    } catch {
      if (mountedRef.current) setLiveWindows([]);
    }
  }, []);

  const spacesMetaMap = useMemo(() => {
    const m = new Map<string, SpaceLiveMeta>();
    for (const item of spacesMeta) m.set(item.layoutId, item);
    return m;
  }, [spacesMeta]);

  const refreshStudioData = useCallback(async () => {
    try {
      const [ensured, mons, orig, isDirty, metaList] = await Promise.all([
        dockBridge.ensureResumeLayout().catch(() => dockBridge.listWorkLayouts()),
        dockBridge.getMonitors().catch(() => [] as MonitorInfo[]),
        dockBridge.layoutOrbitOrigin().catch(() => ({ x: 50, y: 100 })),
        dockBridge.workLayoutDrift().catch(() => false),
        dockBridge.getSpacesMeta().catch(() => [] as SpaceLiveMeta[]),
      ]);
      if (!mountedRef.current) return;
      setFile(ensured);
      setMonitors(mons);
      setOrigin(orig);
      setDrift(isDirty);
      setSpacesMeta(metaList);
      setSelectedId((prev) => {
        if (prev && ensured.layouts.some((l) => l.id === prev)) return prev;
        return ensured.activeId || ensured.layouts[0]?.id || "";
      });
    } catch (err) {
      if (mountedRef.current) setError(String(err));
    }
  }, []);

  const handleCreateProjectSpace = useCallback(async () => {
    if (busy) return;
    setError("");
    try {
      const picked = await dockBridge.pickLayoutPaths("folder");
      const folder = picked[0];
      if (!folder) return;
      setBusy(true);
      const next = await dockBridge.createProjectSpace(
        folder,
        newName.trim() || undefined,
        newSpaceResumeAgent === "none" ? undefined : newSpaceResumeAgent
      );
      if (!mountedRef.current) return;
      setFile(next);
      setCreating(false);
      setNewName("");
      const created = next.layouts[next.layouts.length - 1];
      if (created) setSelectedId(created.id);
      const metaList = await dockBridge.getSpacesMeta().catch(() => [] as SpaceLiveMeta[]);
      if (mountedRef.current) setSpacesMeta(metaList);
      setStatus(
        isTr
          ? `Proje alanı oluşturuldu: ${created?.name ?? ""}`
          : `Created project space: ${created?.name ?? ""}`
      );
    } catch (err) {
      if (mountedRef.current) setError(String(err));
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }, [busy, isTr, newName, newSpaceResumeAgent]);

  useEffect(() => {
    mountedRef.current = true;
    const raf = window.requestAnimationFrame(() => setEntered(true));
    void refreshStudioData();

    dockBridge
      .getSettings()
      .then((s) => {
        if (!mountedRef.current) return;
        const surf = s.studioSurface ?? "parchment";
        setStudioSurface(surf);
        applyAtelierRuntimeTokens(document.documentElement, s);
      })
      .catch(() => {});

    let unlistenSettings: (() => void) | null = null;
    dockBridge
      .onSettingsUpdated((s) => {
        if (!mountedRef.current) return;
        const surf = s.studioSurface ?? "parchment";
        setStudioSurface(surf);
        applyAtelierRuntimeTokens(document.documentElement, s);
      })
      .then((fn) => {
        if (mountedRef.current) unlistenSettings = fn;
        else fn();
      })
      .catch(() => {});

    let unlisten: (() => void) | null = null;
    dockBridge
      .onLayoutOrbit((notice) => {
        if (!mountedRef.current) return;
        if (notice.phase === "hide") {
          triggerClose();
        } else if (notice.phase === "show") {
          if (closeTimerRef.current !== null) {
            window.clearTimeout(closeTimerRef.current);
            closeTimerRef.current = null;
          }
          setClosing(false);
          setEntered(true);
          setStudioMode(false);
          setConfirm(null);
          setError("");
          setStatus("");
          void refreshStudioData();
        }
      })
      .then((fn) => {
        if (mountedRef.current) unlisten = fn;
        else fn();
      })
      .catch(() => {});

    return () => {
      mountedRef.current = false;
      window.cancelAnimationFrame(raf);
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      if (unlisten) unlisten();
      if (unlistenSettings) unlistenSettings();
    };
  }, [refreshStudioData, triggerClose]);

  const resolvedSurface = resolveEffectiveSurface(studioSurface);

  const toggleStudioSurface = useCallback(async () => {
    try {
      const current = await dockBridge.getSettings();
      const activePreset = detectActiveThemePreset(current);
      const nextPresetId = getNextThemePresetId(activePreset);
      const preset = getThemePreset(nextPresetId);
      const updated = applyThemePresetToSettings(current, nextPresetId);
      setStudioSurface(updated.studioSurface ?? "aurora");
      applyAtelierRuntimeTokens(document.documentElement, updated);
      await dockBridge.updateSettings(updated);
      setStatus(`${t("ring.theme")}: ${preset.name}`);
    } catch {
      const next: StudioSurface =
        resolvedSurface === "parchment"
          ? "nocturne"
          : resolvedSurface === "nocturne"
            ? "aurora"
            : "parchment";
      setStudioSurface(next);
      document.documentElement.dataset.studioSurface = next;
    }
  }, [resolvedSurface, t]);

  const allLayouts = useMemo(() => file?.layouts ?? [], [file]);
  const resumeLayout = useMemo(
    () => allLayouts.find((l) => l.id === RESUME_ID) ?? null,
    [allLayouts]
  );
  const userLayouts = useMemo(
    () => allLayouts.filter((l) => l.id !== RESUME_ID),
    [allLayouts]
  );
  const selected = useMemo(
    () =>
      allLayouts.find((l) => l.id === selectedId) ??
      allLayouts.find((l) => l.id === file?.activeId) ??
      userLayouts[0] ??
      resumeLayout,
    [allLayouts, selectedId, file?.activeId, userLayouts, resumeLayout]
  );
  const activeLayout = useMemo(
    () => allLayouts.find((l) => l.id === file?.activeId) ?? null,
    [allLayouts, file?.activeId]
  );

  useEffect(() => {
    if (!selected) return;
    setNameDraft(selected.name);
    setGitRepoDraft(selected.trackedGitRepo ?? "");
    setConfirm(null);
  }, [selected?.id, selected?.name, selected?.trackedGitRepo]);

  const selectedWinSignature = selected
    ? `${selected.id}:${selected.windows.length}:${selected.updatedAt}:${selected.focusExe}:${selected.focusTitle}`
    : "";

  useEffect(() => {
    if (!selected || creating || !showBlueprint) {
      setPreviews([]);
      return;
    }
    let active = true;
    dockBridge
      .layoutWindowPreviews(selected.id)
      .then((list) => {
        if (active) setPreviews(list);
      })
      .catch(() => {
        if (active) setPreviews([]);
      });
    return () => {
      active = false;
    };
  }, [selectedWinSignature, creating, showBlueprint, selected?.id]);

  useEffect(() => {
    if (livePickerOpen) {
      void loadLiveWindows();
    }
  }, [livePickerOpen, loadLiveWindows]);

  const blueprint = useMemo(() => {
    if (!selected) return { screens: [], minimized: [] };
    return buildSpatialBlueprint(selected, monitors, previews, isTr);
  }, [selected, monitors, previews, isTr]);

  const selectedWidgetIds = useMemo(() => {
    if (!selected) return DEFAULT_WIDGET_IDS;
    return selected.enabledWidgets && selected.enabledWidgets.length > 0
      ? selected.enabledWidgets
      : DEFAULT_WIDGET_IDS;
  }, [selected]);

  const handleApply = useCallback(
    async (id: string) => {
      if (busy) return;
      setBusy(true);
      setError("");
      setStatus(isTr ? "Masa hazırlanıyor…" : "Preparing workspace…");
      try {
        const report = await dockBridge.applyWorkLayout(id);
        if (!mountedRef.current) return;
        setFile(report.file);
        setSelectedId(id);
        setCreating(false);
        setDrift(false);
        const parts: string[] = [];
        if (report.placed > 0) parts.push(`${report.placed} ${isTr ? "yerleşti" : "placed"}`);
        if (report.launched > 0) parts.push(`${report.launched} ${isTr ? "açıldı" : "launched"}`);
        if (report.minimized > 0) parts.push(`${report.minimized} ${isTr ? "küçültüldü" : "minimized"}`);
        if (report.opened > 0) parts.push(`${report.opened} ${isTr ? "kayıt" : "opened"}`);
        if (report.missing > 0) parts.push(`${report.missing} ${isTr ? "eksik" : "missing"}`);
        setStatus(parts.length > 0 ? parts.join(" · ") : isTr ? "Masa aktif" : "Workspace active");
      } catch (err) {
        if (mountedRef.current) setError(String(err));
      } finally {
        if (mountedRef.current) setBusy(false);
      }
    },
    [busy, isTr]
  );

  const handleOverwrite = useCallback(
    async (id: string) => {
      if (busy) return;
      setBusy(true);
      setError("");
      setConfirm(null);
      setStatus(t("ring.saving"));
      try {
        const next = await dockBridge.updateWorkLayout(id);
        if (!mountedRef.current) return;
        setFile(next);
        if (next.activeId === id) setDrift(false);
        const saved = next.layouts.find((l) => l.id === id);
        setStatus(
          saved
            ? t("ring.savedNamed", { name: saved.name })
            : t("ring.savedFallback")
        );
      } catch (err) {
        if (mountedRef.current) setError(String(err));
      } finally {
        if (mountedRef.current) setBusy(false);
      }
    },
    [busy, t]
  );

  const handleQuickApply = useCallback(
    async (id: string) => {
      await handleApply(id);
      if (mountedRef.current) triggerClose();
    },
    [handleApply, triggerClose]
  );

  const slotMap = useMemo(() => buildMacroSlotMap(userLayouts), [userLayouts]);
  const slotCount = useMemo(() => computeRingSlotCount(slotMap), [slotMap]);

  const handleQuickRecordSlot = useCallback(
    async (slotNum: number) => {
      if (busy) return;
      setBusy(true);
      setError("");
      setStatus(t("ring.recording", { slot: slotNum }));
      try {
        const next = await dockBridge.saveWorkLayout(
          `Macro ${slotNum}`,
          [],
          slotNum
        );
        if (!mountedRef.current) return;
        setFile(next);
        setDrift(false);
        const added = next.layouts[next.layouts.length - 1];
        if (added) setSelectedId(added.id);
        setStatus(t("ring.recorded", { slot: slotNum }));
      } catch (err) {
        if (mountedRef.current) setError(String(err));
      } finally {
        if (mountedRef.current) setBusy(false);
      }
    },
    [busy, t]
  );

  const handleStampResume = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const next = await dockBridge.stampResumeLayout();
      if (!mountedRef.current) return;
      setFile(next);
      setStatus(t("ring.resumeUpdated"));
    } catch (err) {
      if (mountedRef.current) setError(String(err));
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }, [busy, t]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName ?? "";
      const isTyping = tag === "INPUT" || tag === "TEXTAREA";

      if (event.key === "Escape") {
        event.preventDefault();
        if (confirm) {
          setConfirm(null);
          return;
        }
        if (livePickerOpen) {
          setLivePickerOpen(false);
          return;
        }
        if (creating) {
          setCreating(false);
          return;
        }
        triggerClose();
        return;
      }

      if (isTyping) return;

      if (!studioMode) {
        if (event.key === "0" && resumeLayout) {
          event.preventDefault();
          void handleQuickApply(resumeLayout.id);
          return;
        }
        if (event.key >= "1" && event.key <= "8") {
          const slotNum = Number(event.key);
          const targetLayout = slotMap.get(slotNum);
          event.preventDefault();
          if (targetLayout) {
            void handleQuickApply(targetLayout.id);
          } else if (slotNum <= 4) {
            void handleQuickRecordSlot(slotNum);
          }
          return;
        }
        if (event.key.toLowerCase() === "s" && activeLayout) {
          event.preventDefault();
          void handleOverwrite(activeLayout.id);
          return;
        }
        if (event.key.toLowerCase() === "e") {
          event.preventDefault();
          openStudioEditor(selected?.id);
          return;
        }
        return;
      }

      if (event.key >= "1" && event.key <= "8") {
        const idx = Number(event.key) - 1;
        const targetLayout = userLayouts[idx];
        if (targetLayout) {
          event.preventDefault();
          setCreating(false);
          setSelectedId(targetLayout.id);
        }
        return;
      }

      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const ordered = [
          ...(resumeLayout ? [resumeLayout] : []),
          ...userLayouts,
        ];
        if (ordered.length === 0) return;
        event.preventDefault();
        setCreating(false);
        const curIdx = Math.max(
          0,
          ordered.findIndex((item) => item.id === selected?.id)
        );
        const delta = event.key === "ArrowDown" ? 1 : -1;
        const nextIdx = (curIdx + delta + ordered.length) % ordered.length;
        setSelectedId(ordered[nextIdx].id);
        return;
      }

      if (
        event.key === "Enter" &&
        tag !== "BUTTON" &&
        !creating &&
        selected &&
        !confirm
      ) {
        event.preventDefault();
        void handleApply(selected.id);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeLayout,
    confirm,
    creating,
    handleApply,
    handleOverwrite,
    handleQuickApply,
    handleQuickRecordSlot,
    livePickerOpen,
    openStudioEditor,
    resumeLayout,
    selected,
    slotMap,
    studioMode,
    triggerClose,
    userLayouts,
  ]);

  const handleDelete = async (id: string) => {
    setBusy(true);
    setError("");
    setConfirm(null);
    try {
      const next = await dockBridge.deleteWorkLayout(id);
      if (!mountedRef.current) return;
      setFile(next);
      setSelectedId(next.activeId || next.layouts[0]?.id || "");
      setStatus(isTr ? "Masa silindi" : "Workspace deleted");
    } catch (err) {
      if (mountedRef.current) setError(String(err));
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const handleClearWindows = async (id: string) => {
    setBusy(true);
    setError("");
    setConfirm(null);
    try {
      const next = await dockBridge.clearWorkLayoutWindows(id);
      if (!mountedRef.current) return;
      setFile(next);
      setPreviews([]);
      setStatus(isTr ? "Kayıtlı pencereler temizlendi" : "Saved windows cleared");
    } catch (err) {
      if (mountedRef.current) setError(String(err));
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const handleDuplicate = async (id: string) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const next = await dockBridge.duplicateWorkLayout(id);
      if (!mountedRef.current) return;
      setFile(next);
      const added = next.layouts[next.layouts.length - 1];
      if (added) setSelectedId(added.id);
      setStatus(isTr ? "Masa kopyalandı" : "Workspace duplicated");
    } catch (err) {
      if (mountedRef.current) setError(String(err));
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const handleSaveNew = async () => {
    const clean = newName.trim();
    if (!clean) {
      setError(isTr ? "Yeni masa için bir ad girin" : "Enter a name for the new desk");
      return;
    }
    setBusy(true);
    setError("");
    setStatus(isTr ? "Masa yakalanıyor…" : "Capturing desk…");
    try {
      const next = await dockBridge.saveWorkLayout(
        clean,
        draftPins.map((p) => ({ kind: p.kind, path: p.path }))
      );
      if (!mountedRef.current) return;
      setFile(next);
      setSelectedId(next.activeId);
      setCreating(false);
      setNewName("");
      setDraftPins([]);
      setDrift(false);
      setStatus(isTr ? `'${clean}' kaydedildi` : `Saved '${clean}'`);
    } catch (err) {
      if (mountedRef.current) setError(String(err));
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const handleCreateTemplate = async (preset: string) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const next = await dockBridge.createTemplateWorkLayout(preset);
      if (!mountedRef.current) return;
      setFile(next);
      const added = next.layouts[next.layouts.length - 1];
      if (added) {
        setSelectedId(added.id);
        setTab("windows");
      }
      setCreating(false);
      setStatus(
        isTr
          ? "Şablon eklendi · 'Yaz' veya '+ Açık Pencere Ekle' ile doldurun"
          : "Template added · Populate with 'Save' or '+ Add Open Window'"
      );
    } catch (err) {
      if (mountedRef.current) setError(String(err));
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const handleAddLiveWindow = async (hwnd: number) => {
    if (!selected || busy) return;
    setError("");
    try {
      const next = await dockBridge.addLiveWindowToLayout(selected.id, hwnd);
      if (mountedRef.current) {
        setFile(next);
        setStatus(isTr ? "Pencere masaya eklendi" : "Window added to desk");
      }
    } catch (err) {
      if (mountedRef.current) setError(String(err));
    }
  };

  const handleCycleWindowMode = async (index: number, win: LayoutWindow) => {
    if (!selected || busy) return;
    const nextMode = nextWindowMode(getWindowMode(win));
    setError("");
    try {
      const next = await dockBridge.setWorkLayoutWindowMode(
        selected.id,
        index,
        nextMode
      );
      if (mountedRef.current) {
        setFile(next);
        setStatus(
          `${isTr ? "Pencere durumu" : "Window state"}: ${windowModeLabel(nextMode, isTr)}`
        );
      }
    } catch (err) {
      if (mountedRef.current) setError(String(err));
    }
  };

  const handleSetFocusWindow = async (index: number) => {
    if (!selected || busy) return;
    setError("");
    try {
      const next = await dockBridge.setWorkLayoutFocus(selected.id, index);
      if (mountedRef.current) {
        setFile(next);
        setStatus(isTr ? "Odak penceresi güncellendi" : "Focus window updated");
      }
    } catch (err) {
      if (mountedRef.current) setError(String(err));
    }
  };

  const handleRemoveWindow = async (index: number) => {
    if (!selected || busy) return;
    setError("");
    try {
      const next = await dockBridge.removeLayoutWindow(selected.id, index);
      if (mountedRef.current) {
        setFile(next);
        setStatus(isTr ? "Pencere masadan çıkarıldı" : "Window removed from desk");
      }
    } catch (err) {
      if (mountedRef.current) setError(String(err));
    }
  };

  const handlePickPins = async (kind: "exe" | "folder" | "file") => {
    setError("");
    try {
      const paths = await dockBridge.pickLayoutPaths(kind);
      if (!mountedRef.current || paths.length === 0) return;
      if (creating) {
        setDraftPins((cur) => {
          const next = [...cur];
          for (const p of paths) {
            if (next.length >= 12) break;
            if (
              next.some(
                (item) =>
                  item.kind === kind &&
                  item.path.toLowerCase() === p.toLowerCase()
              )
            ) {
              continue;
            }
            const label = p.split(/[\\/]/).filter(Boolean).pop() ?? p;
            next.push({ kind, path: p, label });
          }
          return next;
        });
      } else if (selected) {
        const next = await dockBridge.addLayoutPins(selected.id, kind, paths);
        if (mountedRef.current) {
          setFile(next);
          setStatus(isTr ? `${paths.length} kayıt eklendi` : `${paths.length} items added`);
        }
      }
    } catch (err) {
      if (mountedRef.current) setError(String(err));
    }
  };

  const handlePickGitRepo = async () => {
    if (!selected) return;
    setError("");
    try {
      const paths = await dockBridge.pickLayoutPaths("folder");
      if (!mountedRef.current || paths.length === 0) return;
      const picked = paths[0];
      setGitRepoDraft(picked);
      const next = await dockBridge.updateWorkLayoutProfile(selected.id, {
        trackedGitRepo: picked,
      });
      if (mountedRef.current) {
        setFile(next);
        setStatus(isTr ? "Git repo klasörü bağlandı" : "Git repo folder linked");
      }
    } catch (err) {
      if (mountedRef.current) setError(String(err));
    }
  };

  const handleAddSite = async () => {
    const normalized = normalizeSiteUrl(newSite);
    if (!normalized) return;
    setError("");
    try {
      if (creating) {
        setDraftPins((cur) => {
          if (
            cur.length >= 12 ||
            cur.some((i) => i.kind === "site" && i.path === normalized)
          ) {
            return cur;
          }
          return [
            ...cur,
            {
              kind: "site",
              path: normalized,
              label: normalized.replace(/^https?:\/\//i, ""),
            },
          ];
        });
        setNewSite("");
      } else if (selected) {
        const next = await dockBridge.addLayoutPins(selected.id, "site", [
          normalized,
        ]);
        if (mountedRef.current) {
          setFile(next);
          setNewSite("");
          setStatus(isTr ? "Web sitesi eklendi" : "Website added");
        }
      }
    } catch (err) {
      if (mountedRef.current) setError(String(err));
    }
  };

  const handleRemovePin = async (index: number) => {
    if (creating) {
      setDraftPins((cur) => cur.filter((_, idx) => idx !== index));
      return;
    }
    if (!selected) return;
    try {
      const next = await dockBridge.removeLayoutPin(selected.id, index);
      if (mountedRef.current) setFile(next);
    } catch (err) {
      if (mountedRef.current) setError(String(err));
    }
  };

  const patchProfile = async (patch: LayoutProfilePatch, notice?: string) => {
    if (!selected) return;
    setError("");
    try {
      const next = await dockBridge.updateWorkLayoutProfile(selected.id, patch);
      if (mountedRef.current) {
        setFile(next);
        if (notice) setStatus(notice);
      }
    } catch (err) {
      if (mountedRef.current) setError(String(err));
    }
  };

  const handleToggleWidget = (widgetId: string) => {
    const exists = selectedWidgetIds.includes(widgetId);
    const next = exists
      ? selectedWidgetIds.filter((id) => id !== widgetId)
      : [...selectedWidgetIds, widgetId];
    void patchProfile(
      { enabledWidgets: next },
      isTr ? "Widget profili güncellendi" : "Widget profile updated"
    );
  };

  const accent = selected?.color || activeLayout?.color || "#38bdf8";
  const isResumeSelected = selected?.id === RESUME_ID;
  const canDeleteSelected =
    Boolean(selected) && !isResumeSelected && userLayouts.length > 1;
  const canDuplicateSelected =
    Boolean(selected) && userLayouts.length < 8;

  const selectedThemeLabel =
    DOCK_THEME_OPTIONS.find((item) => item.id === selected?.theme)?.label ||
    (isTr ? "Mevcut Tema" : "Current Theme");

  const pinIcon = (kind: string) => {
    if (kind === "exe") return <AppWindow size={12} />;
    if (kind === "folder") return <FolderOpen size={12} />;
    if (kind === "file") return <FileText size={12} />;
    return <Globe size={12} />;
  };

  return (
    <div className="desk-studio-root" data-studio-surface={resolvedSurface}>
      <button
        type="button"
        className="desk-studio-dismiss"
        aria-label={t("common.close")}
        onClick={triggerClose}
      />

      {!studioMode ? (
        <MacroRing
          closing={closing}
          entered={entered}
          busy={busy}
          drift={drift}
          status={status}
          error={error}
          accent={accent}
          studioSurface={resolvedSurface}
          activeId={file?.activeId}
          selectedId={selected?.id}
          activeLayout={activeLayout}
          resumeLayout={resumeLayout}
          slotMap={slotMap}
          slotCount={slotCount}
          spacesMetaMap={spacesMetaMap}
          t={t}
          onApply={(id) => void handleQuickApply(id)}
          onOverwrite={(id) => void handleOverwrite(id)}
          onRecordSlot={(slotNum) => void handleQuickRecordSlot(slotNum)}
          onStampResume={() => void handleStampResume()}
          onOpenStudio={(focusId) => openStudioEditor(focusId)}
          onToggleSurface={() => void toggleStudioSurface()}
          onClose={triggerClose}
        />
      ) : (
        <section
        className={`desk-studio-stage ${
          closing ? "is-close" : entered ? "is-open" : ""
        }`}
        style={
          {
            "--ox": `${origin.x}%`,
            "--oy": `${origin.y}%`,
            "--desk-accent": accent,
          } as React.CSSProperties
        }
        aria-label={t("desk.title")}
      >
        <header className="desk-studio-head">
          <div className="desk-head-left">
            <span className="desk-head-title">
              <Layers size={13} />
              <span>{t("desk.title")}</span>
            </span>

            {drift && activeLayout && (
              <button
                type="button"
                className="desk-drift-btn"
                disabled={busy}
                onClick={() => void handleOverwrite(activeLayout.id)}
                title={t("ring.saveTooltip")}
              >
                <Sparkles size={11} />
                <span>{t("desk.driftBtn")}</span>
              </button>
            )}
          </div>

          <div className="desk-head-right">
            <button
              type="button"
              className="desk-drift-btn"
              title={t("desk.ringTooltip")}
              onClick={returnToRing}
            >
              <Orbit size={12} />
              <span>{t("desk.ringBtn")}</span>
            </button>
            <button
              type="button"
              className="desk-icon-btn"
              title={`${t("ring.theme")} (${
                resolvedSurface === "aurora"
                  ? "Aurora"
                  : resolvedSurface === "nocturne"
                    ? "Nocturne"
                    : "Daylight"
              })`}
              aria-label={t("ring.theme")}
              onClick={() => void toggleStudioSurface()}
            >
              {resolvedSurface === "aurora" ? (
                <Sparkles size={13} />
              ) : resolvedSurface === "nocturne" ? (
                <Moon size={13} />
              ) : (
                <Sun size={13} />
              )}
            </button>
            <button
              type="button"
              className="desk-icon-btn"
              title={t("common.refresh")}
              aria-label={t("common.refresh")}
              onClick={() => void refreshStudioData()}
            >
              <RefreshCw size={13} />
            </button>
            <button
              type="button"
              className="desk-icon-btn"
              title={`${t("common.close")} (Esc)`}
              aria-label={t("common.close")}
              onClick={triggerClose}
            >
              <X size={14} />
            </button>
          </div>
        </header>

        <div className="desk-studio-body">
          <aside className="desk-rail">
            {resumeLayout && (
              <button
                type="button"
                className={`desk-rail-resume ${
                  !creating && selected?.id === resumeLayout.id ? "is-selected" : ""
                } ${file?.activeId === resumeLayout.id ? "is-active" : ""}`}
                onClick={() => {
                  setCreating(false);
                  setSelectedId(resumeLayout.id);
                }}
                onDoubleClick={() => void handleApply(resumeLayout.id)}
              >
                <span className="desk-rail-mark is-resume">
                  <RotateCcw size={13} />
                </span>
                <span className="desk-rail-info">
                  <strong>{t("desk.railResume")}</strong>
                  <small>
                    {t("ring.windowsCount", {
                      count: resumeLayout.windows.length,
                    })}
                  </small>
                </span>
                {file?.activeId === resumeLayout.id && (
                  <span className="desk-live-dot" title={t("common.active")} />
                )}
              </button>
            )}

            <div className="desk-rail-section">
              <span>{t("desk.railSection")}</span>
              <span>{userLayouts.length}/8</span>
            </div>

            <div className="desk-rail-list">
              {userLayouts.map((layout) => {
                const isSelected = !creating && selected?.id === layout.id;
                const isActive = file?.activeId === layout.id;
                const customGlyph = layout.icon?.trim();
                const showCustomEmoji =
                  Boolean(customGlyph) && !/^[A-Za-z0-9⊞]$/.test(customGlyph!);
                const meta = spacesMetaMap.get(layout.id);
                const rollup = meta?.rollupStatus ?? "idle";

                return (
                  <button
                    key={layout.id}
                    type="button"
                    className={`desk-rail-item ${isSelected ? "is-selected" : ""} ${
                      isActive ? "is-active" : ""
                    }`}
                    style={
                      {
                        "--item-c": layout.color || "#38bdf8",
                      } as React.CSSProperties
                    }
                    title={
                      rollup !== "idle"
                        ? `${rollupStatusLabel(rollup, isTr)} · ${
                            isTr ? "Çift tıkla uygula" : "Double-click to switch"
                          }`
                        : isTr
                          ? "Seç · Çift tıkla uygula"
                          : "Select · Double-click to apply"
                    }
                    onClick={() => {
                      setCreating(false);
                      setSelectedId(layout.id);
                    }}
                    onDoubleClick={() => void handleApply(layout.id)}
                  >
                    <span className="desk-rail-mark">
                      {showCustomEmoji ? customGlyph : <Layers size={12} />}
                    </span>
                    <span className="desk-rail-info">
                      <strong>{layout.name}</strong>
                      <small className="space-micro-strip">
                        <span>{layout.windows.length}w</span>
                        {meta?.gitBranch && (
                          <span className="space-micro-git">
                            {meta.gitBranch}
                            {meta.gitDirty > 0 ? ` +${meta.gitDirty}` : ""}
                          </span>
                        )}
                        {meta && meta.ports.length > 0 && (
                          <span className="space-micro-port">:{meta.ports[0]}</span>
                        )}
                        {meta && meta.agentCount > 0 && (
                          <span className="space-micro-agent">{meta.agentCount}a</span>
                        )}
                      </small>
                    </span>
                    {rollup !== "idle" ? (
                      <span
                        className={`space-status-dot is-${rollup}`}
                        title={rollupStatusLabel(rollup, isTr)}
                      />
                    ) : (
                      isActive && (
                        <span className="desk-live-dot" title={t("common.active")} />
                      )
                    )}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className={`desk-new-btn ${creating ? "is-selected" : ""}`}
              disabled={userLayouts.length >= 8}
              onClick={() => {
                setError("");
                setConfirm(null);
                setCreating(true);
              }}
            >
              <Plus size={14} />
              <span>
                {userLayouts.length >= 8
                  ? t("desk.newDeskLimit")
                  : t("desk.newDesk")}
              </span>
            </button>
          </aside>

          <main className="desk-main">
            {creating ? (
              <div className="desk-create-pane">
                <div className="desk-create-top">
                  <div>
                    <h3>{isTr ? "Yeni Çalışma Masası" : "New Workspace Desk"}</h3>
                    <p>
                      {isTr
                        ? "Mevcut pencereleri kaydet veya rolüne özel hazır şablonla başla."
                        : "Save your open windows or start with a role-tailored preset template."}
                    </p>
                  </div>
                  {selected && (
                    <button
                      type="button"
                      className="desk-ghost-btn"
                      onClick={() => setCreating(false)}
                    >
                      {isTr ? "← Geri dön" : "← Back"}
                    </button>
                  )}
                </div>

                <div className="desk-create-box">
                  <label className="desk-field-label" htmlFor="desk-new-name">
                    {isTr ? "Anlık Masaüstünü Kaydet" : "Save Current Desktop"}
                  </label>
                  <div className="desk-inline-form">
                    <input
                      id="desk-new-name"
                      type="text"
                      className="desk-input"
                      maxLength={32}
                      autoFocus
                      placeholder={
                        isTr
                          ? "Örn: Sabah Kodlama, Sprint Review..."
                          : "e.g. Morning Coding, Sprint Review..."
                      }
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleSaveNew();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="desk-primary-btn"
                      disabled={busy || !newName.trim()}
                      onClick={() => void handleSaveNew()}
                    >
                      <Check size={14} />
                      <span>
                        {isTr
                          ? "Mevcut Pencerelerle Kaydet"
                          : "Save With Open Windows"}
                      </span>
                    </button>
                  </div>

                  <div className="desk-pin-bar">
                    <button
                      type="button"
                      className="desk-mini-btn"
                      onClick={() => void handlePickPins("exe")}
                    >
                      <AppWindow size={12} /> {isTr ? "+ Uygulama" : "+ App"}
                    </button>
                    <button
                      type="button"
                      className="desk-mini-btn"
                      onClick={() => void handlePickPins("folder")}
                    >
                      <FolderOpen size={12} /> {isTr ? "+ Klasör" : "+ Folder"}
                    </button>
                    <button
                      type="button"
                      className="desk-mini-btn"
                      onClick={() => void handlePickPins("file")}
                    >
                      <FileText size={12} /> {isTr ? "+ Dosya" : "+ File"}
                    </button>
                    <div className="desk-site-inline">
                      <input
                        type="text"
                        className="desk-input is-compact"
                        placeholder="https://..."
                        value={newSite}
                        onChange={(e) => setNewSite(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void handleAddSite();
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="desk-mini-btn"
                        onClick={() => void handleAddSite()}
                      >
                        <Globe size={12} /> {isTr ? "Ekle" : "Add"}
                      </button>
                    </div>
                  </div>

                  {draftPins.length > 0 && (
                    <div className="desk-draft-chips">
                      {draftPins.map((pin, idx) => (
                        <span key={`${pin.kind}-${pin.path}`} className="desk-chip">
                          {pinIcon(pin.kind)}
                          <span>{pin.label}</span>
                          <button
                            type="button"
                            aria-label={isTr ? "Kaldır" : "Remove"}
                            onClick={() => void handleRemovePin(idx)}
                          >
                            <X size={10} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="desk-create-box is-project-space">
                  <label className="desk-field-label">
                    <FolderOpen size={11} />{" "}
                    {isTr
                      ? "Klasör Odaklı Proje Alanı (Project Space)"
                      : "Folder-Bound Project Space"}
                  </label>
                  <p className="space-create-hint">
                    {isTr
                      ? "Repo klasörünü seç; isim otomatik klasörden alınır, geçişte diğer pencereler küçültülür ve seçili ajan kaldığı yerden açılır."
                      : "Pick a project folder — auto-named from the repo, isolates windows on switch, and resumes your preferred terminal/agent."}
                  </p>
                  <div className="desk-inline-form">
                    <div className="desk-seg-row" role="radiogroup">
                      {(
                        [
                          { id: "terminal", label: "Terminal" },
                          { id: "claude", label: "Claude (--continue)" },
                          { id: "codex", label: "Codex" },
                          { id: "none", label: isTr ? "Sadece Klasör" : "Folder Only" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className={newSpaceResumeAgent === opt.id ? "is-on" : ""}
                          onClick={() => setNewSpaceResumeAgent(opt.id)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="desk-primary-btn"
                      disabled={busy}
                      onClick={() => void handleCreateProjectSpace()}
                    >
                      <FolderOpen size={13} />
                      <span>
                        {isTr ? "Klasör Seç & Space Oluştur" : "Pick Folder & Create Space"}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="desk-template-section">
                  <span className="desk-field-label">
                    {isTr ? "Hazır Akıllı Şablonlar" : "Smart Preset Templates"}
                  </span>
                  <div className="desk-template-grid">
                    {DESK_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.preset}
                        type="button"
                        className="desk-template-card"
                        style={{ "--tpl-c": tpl.color } as React.CSSProperties}
                        disabled={busy || userLayouts.length >= 8}
                        onClick={() => void handleCreateTemplate(tpl.preset)}
                      >
                        <span className="desk-template-icon">{tpl.icon}</span>
                        <span className="desk-template-copy">
                          <strong>{isTr ? tpl.trTitle : tpl.enTitle}</strong>
                          <small>{isTr ? tpl.trMeta : tpl.enMeta}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {(error || status) && (
                  <div className={`desk-banner ${error ? "is-err" : ""}`}>
                    {error || status}
                  </div>
                )}
              </div>
            ) : selected ? (
              <>
                <div
                  className={`desk-blueprint ${
                    showBlueprint ? "" : "is-collapsed"
                  }`}
                >
                  <div className="desk-blueprint-bar">
                    <span className="desk-blueprint-title">
                      <Monitor size={12} />
                      <strong>{selected.name}</strong>
                      <span>
                        {blueprint.screens.length}{" "}
                        {isTr ? "ekran" : blueprint.screens.length === 1 ? "screen" : "screens"} ·{" "}
                        {selected.windows.length}{" "}
                        {isTr ? "pencere" : selected.windows.length === 1 ? "window" : "windows"}
                      </span>
                    </span>
                    <div className="desk-blueprint-tools">
                      {selected.focusLabel && (
                        <span className="desk-blueprint-hint">
                          ★ {isTr ? "Odak" : "Focus"}: {selected.focusLabel}
                        </span>
                      )}
                      <button
                        type="button"
                        className="desk-blueprint-toggle"
                        onClick={toggleBlueprint}
                        title={
                          showBlueprint
                            ? isTr
                              ? "Mekânsal ön izlemeyi gizle"
                              : "Hide spatial preview"
                            : isTr
                              ? "Mekânsal ön izlemeyi göster"
                              : "Show spatial preview"
                        }
                      >
                        {showBlueprint ? (
                          <EyeOff size={11} />
                        ) : (
                          <Eye size={11} />
                        )}
                        <span>
                          {showBlueprint
                            ? isTr
                              ? "Önizlemeyi Gizle"
                              : "Hide Preview"
                            : isTr
                              ? "Önizlemeyi Göster"
                              : "Show Preview"}
                        </span>
                      </button>
                    </div>
                  </div>

                  {showBlueprint && (
                    <>
                      <div className="desk-blueprint-screens">
                        {blueprint.screens.map((screen) => (
                          <div
                            key={screen.key}
                            className="desk-monitor-frame"
                            style={{
                              flexGrow: screen.flexGrow,
                              aspectRatio: `${screen.aspectRatio}`,
                            }}
                          >
                            <span className="desk-monitor-label">
                              {screen.label}
                            </span>
                            {screen.windows.length === 0 &&
                              blueprint.minimized.length === 0 && (
                                <span className="desk-monitor-empty">
                                  {isTr ? "Kayıtlı pencere yok" : "No saved windows"}
                                </span>
                              )}
                            {screen.windows.map((win) => (
                              <div
                                key={`${win.index}-${win.appName}`}
                                role="button"
                                tabIndex={0}
                                className={`desk-bp-win ${
                                  win.focused ? "is-focus" : ""
                                }`}
                                style={{
                                  left: `${win.leftPct}%`,
                                  top: `${win.topPct}%`,
                                  width: `${win.widthPct}%`,
                                  height: `${win.heightPct}%`,
                                }}
                                title={`${win.appName} — ${
                                  win.title || (isTr ? "(başlıksız)" : "(untitled)")
                                } · ${isTr ? "Odak yapmak için tıkla" : "Click to set focus"}`}
                                onClick={() =>
                                  void handleSetFocusWindow(win.index)
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    void handleSetFocusWindow(win.index);
                                  }
                                }}
                              >
                                {win.image ? (
                                  <img src={win.image} alt={win.appName} />
                                ) : (
                                  <span className="desk-bp-fallback">
                                    {win.appName}
                                  </span>
                                )}
                                <span className="desk-bp-caption">
                                  {win.focused && <Star size={8} />}
                                  <span>{win.appName}</span>
                                </span>
                                <button
                                  type="button"
                                  className="desk-bp-remove"
                                  aria-label={
                                    isTr
                                      ? `${win.appName} penceresini çıkar`
                                      : `Remove ${win.appName}`
                                  }
                                  title={
                                    isTr
                                      ? "Bu pencereyi düzenden çıkar"
                                      : "Remove window from layout"
                                  }
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleRemoveWindow(win.index);
                                  }}
                                >
                                  <X size={9} />
                                </button>
                              </div>
                            ))}
                          </div>
                        ))}
                      </div>

                      {blueprint.minimized.length > 0 && (
                        <div className="desk-min-tray">
                          <span className="desk-min-tag">
                            {isTr ? "Küçültülmüş:" : "Minimized:"}
                          </span>
                          {blueprint.minimized.map((mw) => (
                            <span
                              key={`${mw.index}-${mw.appName}`}
                              className={`desk-min-chip ${
                                mw.focused ? "is-focus" : ""
                              }`}
                            >
                              <button
                                type="button"
                                className="desk-min-focus"
                                title={
                                  isTr ? "Odak pencere yap" : "Set as focus window"
                                }
                                onClick={() =>
                                  void handleSetFocusWindow(mw.index)
                                }
                              >
                                {mw.appName}
                              </button>
                              <button
                                type="button"
                                className="desk-min-del"
                                aria-label={isTr ? "Çıkar" : "Remove"}
                                onClick={() =>
                                  void handleRemoveWindow(mw.index)
                                }
                              >
                                <X size={9} />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>

                <div className="desk-summary-strip">
                  <button
                    type="button"
                    className={`desk-sum-pill ${
                      tab === "windows" ? "is-on" : ""
                    }`}
                    onClick={() => setTab("windows")}
                  >
                    <AppWindow size={11} />
                    <span>
                      {selected.windows.length} {isTr ? "Pencere" : "Windows"}
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`desk-sum-pill ${tab === "pins" ? "is-on" : ""}`}
                    onClick={() => setTab("pins")}
                  >
                    <FolderOpen size={11} />
                    <span>
                      {selected.pins.length} {isTr ? "Kayıt" : "Items"}
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`desk-sum-pill ${
                      tab === "widgets" ? "is-on" : ""
                    }`}
                    onClick={() => setTab("widgets")}
                  >
                    <LayoutGrid size={11} />
                    <span>{selectedWidgetIds.length} Widget</span>
                  </button>
                  <button
                    type="button"
                    className="desk-sum-pill"
                    onClick={() => setTab("pins")}
                    title={
                      isTr
                        ? "Masadaki sabit dock uygulamaları ve notlar"
                        : "Pinned dock apps and notes on this desk"
                    }
                  >
                    <StickyNote size={11} />
                    <span>
                      {selected.pinnedApps.length} {isTr ? "Sabit Uyg" : "Pinned"} ·{" "}
                      {selected.noteIds.length} {isTr ? "Not" : "Notes"}
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`desk-sum-pill ${
                      tab === "profile" ? "is-on" : ""
                    }`}
                    onClick={() => setTab("profile")}
                  >
                    <SlidersHorizontal size={11} />
                    <span>
                      {selectedThemeLabel} ·{" "}
                      {selected.switchMode === "minimize_others"
                        ? isTr
                          ? "Diğerlerini Küçült"
                          : "Minimize Others"
                        : isTr
                          ? "Mevcudu Koru"
                          : "Keep Open"}
                    </span>
                  </button>
                </div>

                <div className="desk-tabs" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === "windows"}
                    className={tab === "windows" ? "is-active" : ""}
                    onClick={() => setTab("windows")}
                  >
                    <AppWindow size={12} />
                    <span>
                      {t("desk.tab.windows")} ({selected.windows.length})
                    </span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === "pins"}
                    className={tab === "pins" ? "is-active" : ""}
                    onClick={() => setTab("pins")}
                  >
                    <FolderOpen size={12} />
                    <span>
                      {t("desk.tab.pins")} ({selected.pins.length})
                    </span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === "widgets"}
                    className={tab === "widgets" ? "is-active" : ""}
                    onClick={() => setTab("widgets")}
                  >
                    <LayoutGrid size={12} />
                    <span>
                      {t("desk.tab.widgets")} ({selectedWidgetIds.length})
                    </span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === "profile"}
                    className={tab === "profile" ? "is-active" : ""}
                    onClick={() => setTab("profile")}
                  >
                    <SlidersHorizontal size={12} />
                    <span>{t("desk.tab.profile")}</span>
                  </button>
                </div>

                <div className="desk-tab-panel">
                  {tab === "windows" && (
                    <div className="desk-win-tab">
                      <div className="desk-win-toolbar">
                        <button
                          type="button"
                          className={`desk-mini-btn ${
                            livePickerOpen ? "is-accent" : ""
                          }`}
                          onClick={() => setLivePickerOpen((v) => !v)}
                        >
                          <Plus size={12} />
                          <span>
                            {livePickerOpen
                              ? isTr
                                ? "Açık Pencere Seçiciyi Kapat"
                                : "Close Open Window Picker"
                              : isTr
                                ? "+ Açık Pencere Ekle"
                                : "+ Add Open Window"}
                          </span>
                        </button>

                        {selected.windows.length > 0 && (
                          <button
                            type="button"
                            className="desk-mini-btn is-danger"
                            disabled={busy}
                            onClick={() =>
                              setConfirm({
                                kind: "clearWindows",
                                id: selected.id,
                                name: selected.name,
                              })
                            }
                          >
                            <Trash2 size={11} />
                            <span>{isTr ? "Tümünü Temizle" : "Clear All"}</span>
                          </button>
                        )}
                      </div>

                      {livePickerOpen && (
                        <div className="desk-live-picker">
                          <div className="desk-live-picker-head">
                            <span>
                              {isTr
                                ? "Masaüstündeki açık pencerelerden tek tıkla ekle"
                                : "One-click add from currently open desktop windows"}
                            </span>
                            <div>
                              <button
                                type="button"
                                className="desk-mini-btn"
                                onClick={() => void loadLiveWindows()}
                              >
                                <RefreshCw size={11} /> {isTr ? "Yenile" : "Refresh"}
                              </button>
                              <button
                                type="button"
                                className="desk-mini-btn"
                                onClick={() => setLivePickerOpen(false)}
                              >
                                <X size={11} />
                              </button>
                            </div>
                          </div>
                          <div className="desk-live-picker-list">
                            {liveWindows.length === 0 ? (
                              <span className="desk-live-empty">
                                {isTr
                                  ? "Eklenebilir açık pencere bulunamadı."
                                  : "No eligible open windows found."}
                              </span>
                            ) : (
                              liveWindows.map((lw) => {
                                const alreadyIn = selected.windows.some(
                                  (sw) =>
                                    normExe(sw.exePath) ===
                                      normExe(lw.exePath) &&
                                    sw.title.toLowerCase() ===
                                      lw.title.toLowerCase()
                                );
                                return (
                                  <div
                                    key={lw.hwnd}
                                    className="desk-live-picker-row"
                                  >
                                    <span className="desk-win-meta">
                                      <strong>
                                        {lw.appName || exeBaseName(lw.exePath)}
                                        {lw.isMinimized && (
                                          <em>{isTr ? "Küçültülü" : "Minimized"}</em>
                                        )}
                                        {lw.isActive && (
                                          <em>{isTr ? "Aktif" : "Active"}</em>
                                        )}
                                      </strong>
                                      <small>{lw.title || lw.exePath}</small>
                                    </span>
                                    <button
                                      type="button"
                                      className={`desk-mini-btn ${
                                        alreadyIn ? "" : "is-accent"
                                      }`}
                                      disabled={busy}
                                      onClick={() =>
                                        void handleAddLiveWindow(lw.hwnd)
                                      }
                                    >
                                      {alreadyIn
                                        ? isTr
                                          ? "Güncelle"
                                          : "Update"
                                        : isTr
                                          ? "Ekle"
                                          : "Add"}
                                    </button>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        </div>
                      )}

                      <div className="desk-list">
                        {selected.windows.length === 0 ? (
                          <div className="desk-empty-state">
                            <span>
                              {isTr
                                ? "Bu masada kayıtlı pencere yok."
                                : "No windows saved in this desk yet."}
                            </span>
                            <small>
                              {isTr ? (
                                <>
                                  Yukarıdan <strong>+ Açık Pencere Ekle</strong> ile tek
                                  tek ekleyebilir veya alttaki <strong>Yaz</strong>{" "}
                                  butonuyla tüm açık pencereleri yakalayabilirsiniz.
                                </>
                              ) : (
                                <>
                                  Add open apps above with{" "}
                                  <strong>+ Add Open Window</strong> or capture all open
                                  windows using <strong>{t("ring.save")}</strong> below.
                                </>
                              )}
                            </small>
                          </div>
                        ) : (
                          selected.windows.map((win, index) => {
                            const focused =
                              previews[index]?.focused ??
                              isFocusedWindow(selected, win);
                            const mode = getWindowMode(win);
                            const dims =
                              win.visualWidth && win.visualWidth > 40
                                ? `${win.visualWidth}×${win.visualHeight}`
                                : `${win.width}×${win.height}`;
                            return (
                              <div
                                key={`${index}-${win.exePath}-${win.title}`}
                                className={`desk-win-row ${
                                  focused ? "is-focus" : ""
                                }`}
                              >
                                <span
                                  className="desk-win-meta"
                                  title={win.exePath}
                                >
                                  <strong>
                                    {win.appName || exeBaseName(win.exePath)}
                                    {focused && (
                                      <em>★ {isTr ? "Odak" : "Focus"}</em>
                                    )}
                                  </strong>
                                  <small>{win.title || win.exePath}</small>
                                </span>
                                <span className="desk-win-dims">{dims}</span>
                                <div className="desk-row-btns">
                                  <button
                                    type="button"
                                    className={`desk-state-pill is-${mode}`}
                                    title={
                                      isTr
                                        ? "Durumu değiştir: Normal → Tam Ekran → Küçültülü"
                                        : "Cycle state: Normal → Maximized → Minimized"
                                    }
                                    onClick={() =>
                                      void handleCycleWindowMode(index, win)
                                    }
                                  >
                                    {windowModeLabel(mode, isTr)}
                                  </button>
                                  {!focused && (
                                    <button
                                      type="button"
                                      className="desk-mini-btn"
                                      onClick={() =>
                                        void handleSetFocusWindow(index)
                                      }
                                      title={
                                        isTr
                                          ? "Bu masaya geçince önce bunu odakla"
                                          : "Focus this window first when switching to desk"
                                      }
                                    >
                                      <Star size={11} /> {isTr ? "Odak" : "Focus"}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="desk-mini-btn is-danger"
                                    onClick={() =>
                                      void handleRemoveWindow(index)
                                    }
                                    title={
                                      isTr
                                        ? "Bu pencereyi masadan çıkar"
                                        : "Remove window from desk"
                                    }
                                  >
                                    <X size={11} />
                                  </button>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}

                  {tab === "pins" && (
                    <div className="desk-pins-pane">
                      <div className="desk-pin-bar">
                        <button
                          type="button"
                          className="desk-mini-btn"
                          onClick={() => void handlePickPins("exe")}
                        >
                          <AppWindow size={12} /> {isTr ? "+ Uygulama" : "+ App"}
                        </button>
                        <button
                          type="button"
                          className="desk-mini-btn"
                          onClick={() => void handlePickPins("folder")}
                        >
                          <FolderOpen size={12} /> {isTr ? "+ Klasör" : "+ Folder"}
                        </button>
                        <button
                          type="button"
                          className="desk-mini-btn"
                          onClick={() => void handlePickPins("file")}
                        >
                          <FileText size={12} /> {isTr ? "+ Dosya" : "+ File"}
                        </button>
                        <div className="desk-site-inline">
                          <input
                            type="text"
                            className="desk-input is-compact"
                            placeholder="https://github.com/..."
                            value={newSite}
                            onChange={(e) => setNewSite(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                void handleAddSite();
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="desk-mini-btn"
                            onClick={() => void handleAddSite()}
                          >
                            <Globe size={12} /> {isTr ? "Ekle" : "Add"}
                          </button>
                        </div>
                      </div>

                      <div className="desk-list">
                        {selected.pins.length === 0 ? (
                          <div className="desk-empty-state">
                            <span>
                              {isTr
                                ? "Bu masada ekli program, klasör veya URL yok."
                                : "No apps, folders, or URLs attached to this desk."}
                            </span>
                            <small>
                              {isTr
                                ? "Masaya geçtiğinizde otomatik açılmasını istediğiniz kayıtları yukarıdan ekleyin."
                                : "Add items above to launch automatically when switching to this desk."}
                            </small>
                          </div>
                        ) : (
                          selected.pins.map((pin, idx) => (
                            <div
                              key={`${pin.kind}-${pin.path}`}
                              className="desk-win-row"
                            >
                              <span className="desk-pin-kind">
                                {pinIcon(pin.kind)}
                              </span>
                              <span className="desk-win-meta" title={pin.path}>
                                <strong>{pin.label}</strong>
                                <small>{pin.path}</small>
                              </span>
                              <button
                                type="button"
                                className="desk-mini-btn is-danger"
                                onClick={() => void handleRemovePin(idx)}
                                aria-label={isTr ? "Kaydı kaldır" : "Remove item"}
                              >
                                <X size={11} />
                              </button>
                            </div>
                          ))
                        )}
                      </div>

                      <div className="desk-dock-inventory">
                        <span className="desk-field-label">
                          {isTr ? "Masadaki Sabit Dock İçeriği" : "Pinned Dock Contents"}
                        </span>
                        <div className="desk-inv-grid">
                          <div className="desk-inv-box">
                            <strong>
                              {isTr ? "Sabit Uygulamalar" : "Pinned Apps"} (
                              {selected.pinnedApps.length})
                            </strong>
                            <div className="desk-inv-chips">
                              {selected.pinnedApps.length === 0 ? (
                                <span className="desk-inv-muted">
                                  {isTr ? "Yok" : "None"}
                                </span>
                              ) : (
                                selected.pinnedApps.map((app) => (
                                  <span
                                    key={app.appKey}
                                    className="desk-chip"
                                    title={app.exePath}
                                  >
                                    {app.appName}
                                  </span>
                                ))
                              )}
                            </div>
                          </div>

                          <div className="desk-inv-box">
                            <strong>
                              {isTr ? "Klasörler & Notlar" : "Folders & Notes"} (
                              {(selected.appFolders?.length ?? 0)}{" "}
                              {isTr ? "klasör" : "folders"} · {selected.noteIds.length}{" "}
                              {isTr ? "not" : "notes"})
                            </strong>
                            <div className="desk-inv-chips">
                              {(selected.appFolders ?? []).map((folder) => (
                                <span key={folder.id} className="desk-chip">
                                  <FolderOpen size={10} />
                                  <span>
                                    {folder.name} ({folder.appKeys.length})
                                  </span>
                                </span>
                              ))}
                              <span className="desk-chip">
                                <StickyNote size={10} />
                                <span>
                                  {selected.noteIds.length}{" "}
                                  {isTr ? "bağlı not" : "linked notes"}
                                </span>
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {tab === "widgets" && (
                    <div className="desk-widgets-pane">
                      <div className="desk-win-toolbar">
                        <span className="desk-field-label">
                          {isTr
                            ? "Bu masada görünür olacak Dock widget'ları"
                            : "Visible Dock widgets on this desk"}{" "}
                          ({selectedWidgetIds.length}/{WIDGET_REGISTRY.length})
                        </span>
                        <button
                          type="button"
                          className="desk-mini-btn"
                          onClick={() =>
                            void patchProfile(
                              { enabledWidgets: DEFAULT_WIDGET_IDS },
                              isTr
                                ? "Varsayılan widget'lar yüklendi"
                                : "Default widgets restored"
                            )
                          }
                        >
                          {isTr ? "Varsayılanlara Dön" : "Reset to Defaults"}
                        </button>
                      </div>

                      <div className="desk-widget-grid">
                        {WIDGET_REGISTRY.map((w) => {
                          const enabled = selectedWidgetIds.includes(w.id);
                          return (
                            <button
                              key={w.id}
                              type="button"
                              className={`desk-widget-card ${
                                enabled ? "is-on" : ""
                              }`}
                              onClick={() => handleToggleWidget(w.id)}
                            >
                              <span className="desk-widget-head">
                                <strong>{w.label}</strong>
                                <span className="desk-widget-check">
                                  {enabled && <Check size={11} />}
                                </span>
                              </span>
                              <small>{w.description}</small>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {tab === "profile" && (
                    <div className="desk-profile-pane">
                      <div className="desk-profile-row">
                        <label className="desk-field-label">
                          {isTr ? "Masa Adı" : "Desk Name"}
                        </label>
                        <div className="desk-inline-form">
                          <input
                            type="text"
                            className="desk-input is-compact"
                            maxLength={32}
                            disabled={isResumeSelected}
                            value={nameDraft}
                            onChange={(e) => setNameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && !isResumeSelected) {
                                e.preventDefault();
                                void patchProfile(
                                  { name: nameDraft },
                                  isTr ? "Ad güncellendi" : "Name updated"
                                );
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="desk-mini-btn"
                            disabled={
                              isResumeSelected ||
                              !nameDraft.trim() ||
                              nameDraft.trim() === selected.name
                            }
                            onClick={() =>
                              void patchProfile(
                                { name: nameDraft },
                                isTr ? "Ad güncellendi" : "Name updated"
                              )
                            }
                          >
                            <Check size={12} /> {isTr ? "Uygula" : "Apply"}
                          </button>
                        </div>
                      </div>

                      <div className="desk-profile-split">
                        <div className="desk-profile-row">
                          <label className="desk-field-label">
                            {isTr ? "Vurgu Rengi" : "Accent Color"}
                          </label>
                          <div className="desk-swatches">
                            {ACCENT_PALETTE.map((hex) => (
                              <button
                                key={hex}
                                type="button"
                                className={`desk-swatch ${
                                  selected.color.toLowerCase() === hex
                                    ? "is-active"
                                    : ""
                                }`}
                                style={{ backgroundColor: hex }}
                                aria-label={`${isTr ? "Renk" : "Color"} ${hex}`}
                                onClick={() =>
                                  void patchProfile(
                                    { color: hex },
                                    isTr ? "Renk güncellendi" : "Color updated"
                                  )
                                }
                              />
                            ))}
                          </div>
                        </div>

                        <div className="desk-profile-row">
                          <label className="desk-field-label">
                            {isTr ? "Dock Simgesi" : "Dock Icon"}
                          </label>
                          <div className="desk-glyphs">
                            {GLYPH_PRESETS.map((g) => (
                              <button
                                key={g || "auto"}
                                type="button"
                                className={`desk-glyph-btn ${
                                  (selected.icon || "") === g ? "is-active" : ""
                                }`}
                                onClick={() =>
                                  void patchProfile(
                                    { icon: g },
                                    isTr ? "Simge güncellendi" : "Icon updated"
                                  )
                                }
                              >
                                {g || (isTr ? "Harf" : "Auto")}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="desk-profile-split">
                        <div className="desk-profile-row">
                          <label className="desk-field-label">
                            {isTr
                              ? "Dock Tema Profili (bu masaya özel)"
                              : "Dock Theme Override (this desk)"}
                          </label>
                          <div className="desk-theme-pills">
                            {DOCK_THEME_OPTIONS.map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                className={`desk-pill-choice ${
                                  selected.theme === item.id ? "is-active" : ""
                                }`}
                                onClick={() =>
                                  void patchProfile(
                                    { theme: item.id },
                                    `${isTr ? "Tema" : "Theme"}: ${item.label}`
                                  )
                                }
                              >
                                {item.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="desk-profile-row">
                          <label className="desk-field-label">
                            {isTr ? "Dock Konumu" : "Dock Position"}
                          </label>
                          <div className="desk-seg-btns">
                            {DOCK_POSITION_OPTIONS.map((pos) => (
                              <button
                                key={pos.id}
                                type="button"
                                className={`desk-pill-choice ${
                                  selected.position === pos.id ? "is-active" : ""
                                }`}
                                onClick={() =>
                                  void patchProfile(
                                    { position: pos.id },
                                    `${isTr ? "Konum" : "Position"}: ${
                                      isTr ? pos.trLabel : pos.enLabel
                                    }`
                                  )
                                }
                              >
                                {isTr ? pos.trLabel : pos.enLabel}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="desk-profile-split">
                        <div className="desk-profile-row">
                          <label className="desk-field-label">
                            {isTr ? "Geçiş Modu" : "Switch Mode"}
                          </label>
                          <div className="desk-seg-btns">
                            <button
                              type="button"
                              className={`desk-pill-choice ${
                                selected.switchMode !== "minimize_others"
                                  ? "is-active"
                                  : ""
                              }`}
                              onClick={() =>
                                void patchProfile(
                                  { switchMode: "keep" },
                                  isTr ? "Geçiş: Mevcudu koru" : "Switch: Keep open"
                                )
                              }
                            >
                              {isTr ? "Mevcudu Koru" : "Keep Open"}
                            </button>
                            <button
                              type="button"
                              className={`desk-pill-choice ${
                                selected.switchMode === "minimize_others"
                                  ? "is-active"
                                  : ""
                              }`}
                              onClick={() =>
                                void patchProfile(
                                  { switchMode: "minimize_others" },
                                  isTr
                                    ? "Geçiş: Diğerlerini küçült"
                                    : "Switch: Minimize others"
                                )
                              }
                            >
                              {isTr ? "Diğerlerini Küçült" : "Minimize Others"}
                            </button>
                          </div>
                        </div>

                        <div className="desk-profile-row">
                          <label className="desk-field-label">
                            {isTr ? "Otomasyon" : "Automation"}
                          </label>
                          <button
                            type="button"
                            className={`desk-toggle-pill ${
                              selected.autoVibe ? "is-on" : ""
                            }`}
                            onClick={() =>
                              void patchProfile(
                                { autoVibe: !selected.autoVibe },
                                !selected.autoVibe
                                  ? isTr
                                    ? "Masaya geçince Deep Vibe tetiklenecek"
                                    : "Deep Vibe will start on desk switch"
                                  : isTr
                                    ? "Oto Deep Vibe kapalı"
                                    : "Auto Deep Vibe disabled"
                              )
                            }
                          >
                            <Sparkles size={12} />
                            <span>
                              {isTr ? "Geçişte Deep Vibe" : "Auto Deep Vibe"}:{" "}
                              <strong>
                                {selected.autoVibe
                                  ? isTr
                                    ? "Açık"
                                    : "On"
                                  : isTr
                                    ? "Kapalı"
                                    : "Off"}
                              </strong>
                            </span>
                          </button>
                        </div>
                      </div>

                      <div className="desk-profile-row">
                        <label className="desk-field-label">
                          {isTr
                            ? "Sahneye Bağlı Çalışma Kiti (Opsiyonel)"
                            : "Linked Workspace Kit (Optional)"}
                        </label>
                        <div
                          className="desk-seg-row"
                          role="radiogroup"
                          aria-label={isTr ? "Çalışma kiti geçersiz kılma" : "Workspace kit override"}
                        >
                          <button
                            type="button"
                            className={!selected.kitOverride ? "is-on" : ""}
                            onClick={() =>
                              void patchProfile(
                                { kitOverride: "" },
                                isTr
                                  ? "Varsayılan kit kullanılacak"
                                  : "Using default workspace kit"
                              )
                            }
                          >
                            {isTr ? "Varsayılan" : "Default"}
                          </button>
                          {WORKSPACE_KITS.map((kit) => (
                            <button
                              key={kit.id}
                              type="button"
                              className={selected.kitOverride === kit.id ? "is-on" : ""}
                              onClick={() =>
                                void patchProfile(
                                  { kitOverride: kit.id },
                                  `${isTr ? "Sahne kiti" : "Desk kit"}: ${
                                    isTr ? kit.trLabel : kit.label
                                  }`
                                )
                              }
                            >
                              {isTr ? kit.trLabel : kit.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="desk-profile-row">
                        <label className="desk-field-label">
                          <GitBranch size={11} />{" "}
                          {isTr ? "Bağlı Git Repo Klasörü" : "Linked Git Repo Folder"}
                        </label>
                        <div className="desk-inline-form">
                          <input
                            type="text"
                            className="desk-input is-compact"
                            placeholder={
                              isTr
                                ? "Örn: C:\\Users\\...\\Projects\\veliq"
                                : "e.g. C:\\Users\\...\\Projects\\veliq"
                            }
                            value={gitRepoDraft}
                            onChange={(e) => setGitRepoDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                void patchProfile(
                                  { trackedGitRepo: gitRepoDraft },
                                  isTr ? "Git repo güncellendi" : "Git repo updated"
                                );
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="desk-mini-btn"
                            onClick={() => void handlePickGitRepo()}
                          >
                            <FolderOpen size={12} />{" "}
                            {isTr ? "Klasör Seç" : "Pick Folder"}
                          </button>
                          <button
                            type="button"
                            className="desk-mini-btn"
                            onClick={() =>
                              void patchProfile(
                                { trackedGitRepo: gitRepoDraft },
                                isTr ? "Git repo güncellendi" : "Git repo updated"
                              )
                            }
                          >
                            <Check size={12} /> {isTr ? "Kaydet" : "Save"}
                          </button>
                        </div>
                      </div>

                      <div className="desk-profile-row">
                        <label className="desk-field-label">
                          {isTr
                            ? "Alana Geçerken Ajan / Terminal Devam Et (Resume)"
                            : "Auto-Resume Agent / Terminal on Space Switch"}
                        </label>
                        <div className="desk-seg-row" role="radiogroup">
                          {(
                            [
                              { id: "none", label: isTr ? "Kapalı" : "Off" },
                              { id: "terminal", label: "Terminal" },
                              { id: "claude", label: "Claude (--continue)" },
                              { id: "codex", label: "Codex CLI" },
                            ] as const
                          ).map((opt) => {
                            const currentVal = selected.autoResumeAgent || "none";
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                className={currentVal === opt.id ? "is-on" : ""}
                                onClick={() =>
                                  void patchProfile(
                                    { autoResumeAgent: opt.id === "none" ? "" : opt.id },
                                    `${isTr ? "Otomatik devam" : "Auto-resume"}: ${opt.label}`
                                  )
                                }
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {confirm && (
                  <div className="desk-confirm-bar">
                    <span>
                      {confirm.kind === "overwrite"
                        ? isTr
                          ? `Açık pencerelerin güncel yerleşimi '${confirm.name}' üzerine yazılsın mı?`
                          : `Overwrite '${confirm.name}' with your current open windows?`
                        : confirm.kind === "clearWindows"
                          ? isTr
                            ? `'${confirm.name}' içindeki tüm kayıtlı pencereler temizlensin mi?`
                            : `Clear all saved windows from '${confirm.name}'?`
                          : isTr
                            ? `'${confirm.name}' masası kalıcı olarak silinsin mi?`
                            : `Permanently delete desk '${confirm.name}'?`}
                    </span>
                    <div className="desk-confirm-btns">
                      <button
                        type="button"
                        className={`desk-mini-btn ${
                          confirm.kind === "overwrite"
                            ? "is-accent"
                            : "is-danger"
                        }`}
                        disabled={busy}
                        onClick={() => {
                          if (confirm.kind === "overwrite") {
                            void handleOverwrite(confirm.id);
                          } else if (confirm.kind === "clearWindows") {
                            void handleClearWindows(confirm.id);
                          } else {
                            void handleDelete(confirm.id);
                          }
                        }}
                      >
                        {confirm.kind === "overwrite"
                          ? isTr
                            ? "Evet, Üzerine Yaz"
                            : "Yes, Overwrite"
                          : confirm.kind === "clearWindows"
                            ? isTr
                              ? "Evet, Temizle"
                              : "Yes, Clear"
                            : isTr
                              ? "Evet, Sil"
                              : "Yes, Delete"}
                      </button>
                      <button
                        type="button"
                        className="desk-mini-btn"
                        onClick={() => setConfirm(null)}
                      >
                        {isTr ? "Vazgeç" : "Cancel"}
                      </button>
                    </div>
                  </div>
                )}

                {(error || status) && !confirm && (
                  <div className={`desk-banner ${error ? "is-err" : ""}`}>
                    {error || status}
                  </div>
                )}

                <footer className="desk-footer">
                  <button
                    type="button"
                    className="desk-primary-btn"
                    disabled={busy}
                    onClick={() => void handleApply(selected.id)}
                  >
                    <span>{t("desk.apply")} ↵</span>
                  </button>

                  <div className="desk-footer-actions">
                    <button
                      type="button"
                      className="desk-ghost-btn"
                      disabled={busy}
                      title={t("ring.saveTooltip")}
                      onClick={() => {
                        if (isResumeSelected) {
                          void handleOverwrite(selected.id);
                        } else {
                          setConfirm({
                            kind: "overwrite",
                            id: selected.id,
                            name: selected.name,
                          });
                        }
                      }}
                    >
                      <RefreshCw size={12} />
                      <span>{t("ring.save")}</span>
                    </button>
                    <button
                      type="button"
                      className="desk-ghost-btn"
                      disabled={busy || !canDuplicateSelected}
                      onClick={() => void handleDuplicate(selected.id)}
                    >
                      <Copy size={12} />
                      <span>{t("desk.duplicate")}</span>
                    </button>
                    {canDeleteSelected && (
                      <button
                        type="button"
                        className="desk-ghost-btn is-danger"
                        disabled={busy}
                        onClick={() =>
                          setConfirm({
                            kind: "delete",
                            id: selected.id,
                            name: selected.name,
                          })
                        }
                      >
                        <Trash2 size={12} />
                        <span>{t("desk.delete")}</span>
                      </button>
                    )}
                  </div>
                </footer>
              </>
            ) : (
              <div className="desk-empty-state">
                <span>{isTr ? "Masa yükleniyor…" : "Loading workspace…"}</span>
              </div>
            )}
          </main>
        </div>
        </section>
      )}
    </div>
  );
};
