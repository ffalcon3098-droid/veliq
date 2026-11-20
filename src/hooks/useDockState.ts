import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { useCallback, useEffect, useRef, useState } from "react";
import { ambientEngine, type AmbientPreset } from "../audio/ambientEngine";
import { dockBridge } from "../bridge/dockBridge";
import {
  applyAtelierRuntimeTokens,
  DEFAULT_ELEMENT_APPEARANCE,
} from "../utils/atelierTheme";
import type {
  ActivationResult,
  ActivePopover,
  AgentCenterSnapshot,
  AppGroup,
  AuditLogEntry,
  CompanionDeviceInfo,
  CompanionHostStatus,
  DeviceRole,
  DockFolder,
  DockSettings,
  DockSnapshot,
  MacroExecResult,
  MacroTileConfig,
  MonitorInfo,
  PairingSessionInfo,
  PanelState,
  PendingPairRequest,
  PickedColor,
  PromptSnippet,
  ProviderHookStatus,
  QuickNote,
  TaskbarStateInfo,
  WidgetTelemetrySnapshot,
  WorkLayoutNotice,
} from "../types/dock";

export const EMPTY_AGENTS: AgentCenterSnapshot = {
  sessions: [],
  projects: [],
  tasks: [],
  analytics: {
    workingCount: 0,
    needsApprovalCount: 0,
    doneCount: 0,
    errorCount: 0,
    idleCount: 0,
    userFocusSecondsToday: 0,
    agentWorkSecondsToday: 0,
  },
};

export const DEFAULT_SETTINGS: DockSettings = {
  iconSize: 44,
  maxWidth: 1450,
  bottomMargin: 10,
  monitorIndex: 0,
  transparentMode: true,
  hideOnFullscreen: true,
  autoHide: false,
  mode: "standard",
  position: "bottom",
  layoutStyle: "pill",
  showStartButton: true,
  showOnAllMonitors: true,
  reserveWorkspace: true,
  theme: "dark-glass",
  studioSurface: "parchment",
  language: "en",
  startWithWindows: false,
  weatherCity: "Istanbul",
  githubUsername: "",
  edgePanelSide: "right",
  edgePanelPinned: true,
  trackedGitRepo: "",
  trackedLogFile: "",
  vibePresetMinutes: 50,
  vibeMinimizeDistractions: false,
  companionEnabled: false,
  companionLanAccess: true,
  companionPort: 47832,
  companionMdnsEnabled: true,
  companionAllowRemoteApprovals: false,
  companionOffload: false,
  enabledWidgets: ["agents", "system", "weather", "media", "pomodoro", "notes"],
  pinnedApps: [],
  appFolders: [],
  dockLayout: {
    left: ["start", "apps"],
    center: [],
    right: ["agents", "widgets", "layouts", "clock", "settings"],
  },
  appGrouping: "combined",
  accentColor: null,
  matchWallpaperAccent: false,
  reducedMotion: false,
  elementAppearance: DEFAULT_ELEMENT_APPEARANCE,
};

const DEFAULT_PANEL: PanelState = {
  kind: "none",
  popoverId: null,
  contextAppKey: null,
  sourceLabel: "dock",
};

export const DEFAULT_TELEMETRY: WidgetTelemetrySnapshot = {
    system: {
      cpuPercent: 0,
      ramUsedGb: 0,
      ramTotalGb: 0,
      ramPercent: 0,
      batteryPercent: null,
      isCharging: false,
      isLaptop: false,
      wifiConnected: false,
      wifiSsid: null,
      bluetoothEnabled: false,
    },
    weather: {
      city: "Istanbul",
      temperatureC: 0,
      apparentC: 0,
      windKmh: 0,
      weatherCode: 0,
      condition: "Loading",
      status: "loading",
      errorMessage: null,
    },
    github: {
      username: "",
      hasToken: false,
      events: [],
      status: "unconfigured",
      errorMessage: null,
    },
    ports: {
      ports: [],
      lanIp: null,
    },
    git: null,
    docker: {
      available: false,
      runningCount: 0,
      totalCount: 0,
      containers: [],
    },
    logs: {
      filePath: "",
      exists: false,
      errorCount: 0,
      warnCount: 0,
      lines: [],
    },
  };

export function useDockState() {
  const [snapshot, setSnapshot] = useState<DockSnapshot>({
    apps: [],
    activeHwnd: null,
    compositionEnabled: true,
    isFullscreenHidden: false,
  });
  const [settings, setSettings] = useState<DockSettings>(DEFAULT_SETTINGS);
  const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
  const [taskbarState, setTaskbarState] = useState<TaskbarStateInfo>({
    windowsTaskbarAutoHide: false,
    appbarRegistered: false,
  });
  const [panelState, setPanelState] = useState<PanelState>(DEFAULT_PANEL);
  const [telemetry, setTelemetry] = useState<WidgetTelemetrySnapshot>(DEFAULT_TELEMETRY);
  const [notes, setNotes] = useState<QuickNote[]>([]);
  const [snippets, setSnippets] = useState<PromptSnippet[]>([]);
  const [pickedColor, setPickedColor] = useState<PickedColor | null>(null);
  const [eyedropperActive, setEyedropperActive] = useState(false);
  const [mcpConfigJson, setMcpConfigJson] = useState("");
  const [agentSnapshot, setAgentSnapshot] =
    useState<AgentCenterSnapshot>(EMPTY_AGENTS);
  const [hookStatuses, setHookStatuses] = useState<ProviderHookStatus[]>([]);
  const [companionStatus, setCompanionStatus] = useState<CompanionHostStatus>({
    enabled: false,
    running: false,
    port: 47832,
    mdnsActive: false,
  });
  const [companionDevices, setCompanionDevices] = useState<CompanionDeviceInfo[]>([]);
  const [pendingPairs, setPendingPairs] = useState<PendingPairRequest[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [macros, setMacros] = useState<MacroTileConfig[]>([]);
  const [pairingQr, setPairingQr] = useState<PairingSessionInfo | null>(null);
  const [pomodoroSeconds, setPomodoroSeconds] = useState(25 * 60);
  const [pomodoroPresetMins, setPomodoroPresetMins] = useState(25);
  const [pomodoroRunning, setPomodoroRunning] = useState(false);
  const [vibeActive, setVibeActive] = useState(false);
  const [vibeSeconds, setVibeSeconds] = useState(50 * 60);
  const [ambientPreset, setAmbientPreset] = useState<AmbientPreset>("off");
  const [ambientVolume, setAmbientVolume] = useState(0.45);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [initialized, setInitialized] = useState(false);

  const isPrimaryDockHost = (() => {
    try {
      return getCurrentWebviewWindow().label === "dock";
    } catch {
      return false;
    }
  })();

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const vibeRef = useRef({
    active: vibeActive,
    seconds: vibeSeconds,
    ambient: ambientPreset,
    volume: ambientVolume,
  });
  vibeRef.current = {
    active: vibeActive,
    seconds: vibeSeconds,
    ambient: ambientPreset,
    volume: ambientVolume,
  };
  const pomoRef = useRef({
    running: pomodoroRunning,
    seconds: pomodoroSeconds,
    presetMins: pomodoroPresetMins,
  });
  pomoRef.current = {
    running: pomodoroRunning,
    seconds: pomodoroSeconds,
    presetMins: pomodoroPresetMins,
  };
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const [workLayout, setWorkLayout] = useState<WorkLayoutNotice>({
    activeId: "",
    name: "",
    color: "#60a5fa",
    icon: "",
    noteIds: [],
  });
  const workLayoutRef = useRef(workLayout);
  workLayoutRef.current = workLayout;
  const snippetsRef = useRef(snippets);
  snippetsRef.current = snippets;
  const lastLaunchAtRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    if (typeof document === "undefined") return;
    const applyNow = () => {
      applyAtelierRuntimeTokens(document.documentElement, settings);
    };
    applyNow();
    if (settings.studioSurface !== "timeline") return;
    const timer = window.setInterval(applyNow, 60_000);
    return () => window.clearInterval(timer);
  }, [
    settings.studioSurface,
    settings.accentColor,
    settings.reducedMotion,
    settings.elementAppearance,
    settings.language,
  ]);

  useEffect(() => {
    if (!isPrimaryDockHost) return;
    ambientEngine.apply(vibeActive ? ambientPreset : "off", ambientVolume);
  }, [isPrimaryDockHost, vibeActive, ambientPreset, ambientVolume]);

  useEffect(() => {
    return () => {
      ambientEngine.stop();
    };
  }, []);

  useEffect(() => {
    if (!vibeActive) return;
    const id = window.setInterval(() => {
      setVibeSeconds((prev) => {
        if (prev <= 1) {
          setVibeActive(false);
          if (isPrimaryDockHost) {
            const mins = settingsRef.current.vibePresetMinutes;
            dockBridge
              .recordFocusSession(null, mins, mins * 60, true)
              .catch(() => {});
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [vibeActive, isPrimaryDockHost]);

  useEffect(() => {
    if (!pomodoroRunning) return;
    const id = window.setInterval(() => {
      setPomodoroSeconds((prev) => {
        if (prev <= 1) {
          setPomodoroRunning(false);
          if (isPrimaryDockHost) {
            const mins = pomoRef.current.presetMins;
            dockBridge
              .recordFocusSession(null, mins, mins * 60, true)
              .catch(() => {});
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [pomodoroRunning, isPrimaryDockHost]);

  useEffect(() => {
    const onErr = (ev: ErrorEvent) => {
      dockBridge
        .logUiError(`window.error: ${ev.message} (${ev.filename}:${ev.lineno})`)
        .catch(() => {});
    };
    const onRej = (ev: PromiseRejectionEvent) => {
      const msg =
        ev.reason instanceof Error ? ev.reason.message : String(ev.reason);
      dockBridge.logUiError(`unhandledrejection: ${msg}`).catch(() => {});
    };
    window.addEventListener("error", onErr);
    window.addEventListener("unhandledrejection", onRej);
    return () => {
      window.removeEventListener("error", onErr);
      window.removeEventListener("unhandledrejection", onRej);
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    const unlistenFns: Array<() => void> = [];

    async function init() {
      try {
        const [
          initialSnap,
          initialSettings,
          initialMonitors,
          initialTaskbar,
          initialTelemetry,
          initialNotes,
          initialPanel,
          initialAgents,
          initialHooks,
          initialSnips,
          initialMcp,
          initialCompStatus,
          initialDevices,
          initialPairs,
          initialAudit,
          initialMacros,
        ] = await Promise.all([
          dockBridge.getSnapshot(),
          dockBridge.getSettings(),
          dockBridge.getMonitors(),
          dockBridge.getTaskbarState(),
          dockBridge.getWidgetTelemetry(),
          dockBridge.getNotes(),
          dockBridge.getPanelState(),
          dockBridge.getAgentCenterSnapshot().catch(() => EMPTY_AGENTS),
          dockBridge.getAgentHooksStatus().catch(() => []),
          dockBridge.getSnippets().catch(() => []),
          dockBridge.getDockctlMcpConfig().catch(() => ""),
          dockBridge.getCompanionStatus().catch(() => ({
            enabled: false,
            running: false,
            port: 47832,
            mdnsActive: false,
          })),
          dockBridge.listCompanionDevices().catch(() => []),
          dockBridge.listCompanionPendingPairs().catch(() => []),
          dockBridge.getAuditLogs().catch(() => []),
          dockBridge.getMacros().catch(() => []),
        ]);

        if (!mounted) return;
        setSnapshot(initialSnap);
        setSettings(initialSettings);
        setMonitors(initialMonitors);
        setTaskbarState(initialTaskbar);
        setTelemetry(initialTelemetry);
        setNotes(initialNotes);
        setPanelState(initialPanel);
        setAgentSnapshot(initialAgents);
        setHookStatuses(initialHooks);
        setSnippets(initialSnips);
        setMcpConfigJson(initialMcp);
        setCompanionStatus(initialCompStatus);
        setCompanionDevices(initialDevices);
        setPendingPairs(initialPairs);
        setAuditLogs(initialAudit);
        setMacros(initialMacros);
        setVibeSeconds(initialSettings.vibePresetMinutes * 60);

        const register = async (promise: Promise<() => void>) => {
          const fn = await promise;
          if (!mounted) {
            fn();
            return;
          }
          unlistenFns.push(fn);
        };

        await register(
          dockBridge.onWindowsUpdated((next) => {
            if (mounted) setSnapshot(next);
          })
        );
        await register(
          dockBridge.onSettingsUpdated((next) => {
            if (mounted) setSettings(next);
          })
        );
        await register(
          dockBridge.onWidgetsUpdated((next) => {
            if (mounted) setTelemetry(next);
          })
        );
        await register(
          dockBridge.onPanelChanged((next) => {
            if (mounted) setPanelState(next);
          })
        );
        await register(
          dockBridge.onAgentsUpdated((next) => {
            if (mounted) setAgentSnapshot(next);
          })
        );
        await register(
          dockBridge.onNotesUpdated((next) => {
            if (mounted) setNotes(next);
          })
        );
        await register(
          dockBridge.onSnippetsUpdated((next) => {
            if (mounted) setSnippets(next);
          })
        );
        await register(
          dockBridge.onHooksUpdated((next) => {
            if (mounted) setHookStatuses(next);
          })
        );
        await register(
          listen<{
            active: boolean;
            seconds: number;
            ambient: AmbientPreset;
            volume: number;
          }>("dock://vibe-sync", (ev) => {
            if (!mounted) return;
            setVibeActive(ev.payload.active);
            setVibeSeconds(ev.payload.seconds);
            setAmbientPreset(ev.payload.ambient);
            setAmbientVolume(ev.payload.volume);
          })
        );
        await register(
          listen<{
            running: boolean;
            seconds: number;
            presetMins: number;
          }>("dock://pomodoro-sync", (ev) => {
            if (!mounted) return;
            setPomodoroRunning(ev.payload.running);
            setPomodoroSeconds(ev.payload.seconds);
            setPomodoroPresetMins(ev.payload.presetMins);
          })
        );
        await register(
          listen("dock://request-live-sync", () => {
            if (!mounted || !isPrimaryDockHost) return;
            emit("dock://vibe-sync", vibeRef.current).catch(() => {});
            emit("dock://pomodoro-sync", pomoRef.current).catch(() => {});
          })
        );
        await register(
          dockBridge.onVibeToggled(() => {
            if (!mounted || !isPrimaryDockHost) return;
            const s = settingsRef.current;
            const cur = vibeRef.current;
            const next = !cur.active;
            const mins = s.vibePresetMinutes;
            const nextSecs = next ? mins * 60 : cur.seconds;
            const nextAmbient =
              next && cur.ambient === "off" ? "brown" : cur.ambient;
            setVibeActive(next);
            setVibeSeconds(nextSecs);
            setAmbientPreset(nextAmbient);
            if (next && s.vibeMinimizeDistractions) {
              dockBridge.minimizeDistractionsForVibe().catch(() => {});
            }
            if (!next && cur.seconds < mins * 60) {
              const elapsed = mins * 60 - cur.seconds;
              if (elapsed >= 30) {
                dockBridge
                  .recordFocusSession(null, mins, elapsed, false)
                  .catch(() => {});
              }
            }
            emit("dock://vibe-sync", {
              active: next,
              seconds: nextSecs,
              ambient: nextAmbient,
              volume: cur.volume,
            }).catch(() => {});
          })
        );
        await register(
          dockBridge.onEyedropperPreview((c) => {
            if (mounted) setPickedColor(c);
          })
        );
        const layoutFile = await dockBridge.listWorkLayouts().catch(() => null);
        if (mounted && layoutFile) {
          const active = layoutFile.layouts.find((layout) => layout.id === layoutFile.activeId);
          if (active) {
            const notice = {
              activeId: active.id,
              name: active.name,
              color: active.color,
              icon: active.icon,
              noteIds: active.noteIds ?? [],
            };
            workLayoutRef.current = notice;
            setWorkLayout(notice);
          }
        }
        await register(
          dockBridge.onWorkLayout((notice) => {
            if (!mounted) return;
            workLayoutRef.current = notice;
            setWorkLayout(notice);
          })
        );
        await register(
          dockBridge.onCompanionUpdated(async () => {
            if (!mounted) return;
            const [st, devs, pairs, audit] = await Promise.all([
              dockBridge.getCompanionStatus().catch(() => null),
              dockBridge.listCompanionDevices().catch(() => null),
              dockBridge.listCompanionPendingPairs().catch(() => null),
              dockBridge.getAuditLogs().catch(() => null),
            ]);
            if (!mounted) return;
            if (st) setCompanionStatus(st);
            if (devs) setCompanionDevices(devs);
            if (pairs) setPendingPairs(pairs);
            if (audit) setAuditLogs(audit);
          })
        );
        if (!isPrimaryDockHost) {
          emit("dock://request-live-sync", {}).catch(() => {});
        }
      } catch (err) {
        if (mounted) {
          const msg =
            err instanceof Error
              ? err.message
              : typeof err === "string"
              ? err
              : "Failed to initialize dock";
          setStatusMessage(msg);
        }
      } finally {
        if (mounted) {
          setInitialized(true);
        }
      }
    }

    init();

    return () => {
      mounted = false;
      for (const fn of unlistenFns) fn();
    };
  }, []);

  const showTransientStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => {
      setStatusMessage((curr) => (curr === msg ? null : curr));
    }, 2600);
  }, []);

  const launchAppWithCooldown = useCallback(
    async (exePath: string) => {
      const key = exePath.trim().toLowerCase();
      if (!key) return;
      const now = Date.now();
      const prev = lastLaunchAtRef.current.get(key) ?? 0;
      if (now - prev < 750) return;
      lastLaunchAtRef.current.set(key, now);
      try {
        await dockBridge.launchApp(exePath);
      } catch (err) {
        showTransientStatus(
          err instanceof Error ? err.message : "Failed to launch app"
        );
      }
    },
    [showTransientStatus]
  );

  const activateAppGroup = useCallback(
    async (group: AppGroup) => {
      if (group.windows.length === 0) {
        if (group.exePath) {
          await launchAppWithCooldown(group.exePath);
        }
        return;
      }

      try {
        const activeIdx = group.windows.findIndex((w) => w.isActive);
        let target = group.windows[0];

        if (activeIdx >= 0 && group.windows.length > 1) {
          target = group.windows[(activeIdx + 1) % group.windows.length];
        } else if (activeIdx >= 0 && group.windows.length === 1) {
          await dockBridge.minimizeWindow(group.windows[0].hwnd);
          return;
        }

        const result: ActivationResult = await dockBridge.activateWindow(
          target.hwnd
        );
        if (!result.foregroundGranted && result.message) {
          showTransientStatus(result.message);
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Failed to switch window";
        dockBridge.logUiError(`activateAppGroup: ${msg}`).catch(() => {});
        showTransientStatus(msg);
      }
    },
    [showTransientStatus]
  );

  const snapWindow = useCallback(
    async (hwnd: number, side: "left" | "right" | "maximize") => {
      try {
        await dockBridge.snapWindow(hwnd, side);
      } catch (err) {
        showTransientStatus(
          err instanceof Error ? err.message : "Failed to snap window"
        );
      }
    },
    [showTransientStatus]
  );

  const captureWindowPreview = useCallback(async (hwnd: number) => {
    try {
      return await dockBridge.captureWindowPreview(hwnd);
    } catch {
      return null;
    }
  }, []);

  const closePanel = useCallback(async () => {
    await dockBridge.openPanel("none");
  }, []);

  const openPanel = useCallback(
    async (kind: PanelState["kind"]) => {
      try {
        await dockBridge.openPanel(kind);
      } catch (err) {
        showTransientStatus(err instanceof Error ? err.message : "Panel açılamadı");
      }
    },
    [showTransientStatus]
  );

  const openDockMenu = useCallback(async () => {
    try {
      if (panelState.kind === "dock-menu") {
        await dockBridge.openPanel("none");
      } else {
        await dockBridge.openPanel("dock-menu");
      }
    } catch (err) {
      showTransientStatus(
        err instanceof Error ? err.message : "Failed to open dock menu"
      );
    }
  }, [panelState.kind, showTransientStatus]);

  const openContextMenu = useCallback(
    async (group: AppGroup | null) => {
      if (!group) {
        await dockBridge.openPanel("none");
        return;
      }
      if (
        panelState.kind === "context" &&
        panelState.contextAppKey === group.appKey
      ) {
        await dockBridge.openPanel("none");
      } else {
        await dockBridge.openPanel("context", null, group.appKey);
      }
    },
    [panelState.kind, panelState.contextAppKey]
  );

  const togglePin = useCallback(
    async (group: AppGroup) => {
      try {
        const updated = group.isPinned
          ? await dockBridge.unpinApp(group.appKey)
          : await dockBridge.pinApp({
              appKey: group.appKey,
              appName: group.appName,
              exePath: group.exePath,
            });
        setSettings(updated);
      } catch (err) {
        showTransientStatus(
          err instanceof Error ? err.message : "Failed to update pin"
        );
      }
    },
    [showTransientStatus]
  );

  const reorderPinned = useCallback(
    async (
      sourceKey: string,
      targetKey: string,
      place: "before" | "after" = "before"
    ) => {
      const srcNorm = sourceKey.toLowerCase();
      const dstNorm = targetKey.toLowerCase();
      if (srcNorm === dstNorm) return;

      let currentPinned = settingsRef.current.pinnedApps;
      const ensurePinned = async (key: string) => {
        if (currentPinned.some((p) => p.appKey.toLowerCase() === key)) return;
        const appGroup = snapshot.apps.find((a) => a.appKey.toLowerCase() === key);
        if (!appGroup || !appGroup.exePath) return;
        try {
          const updated = await dockBridge.pinApp({
            appKey: appGroup.appKey,
            appName: appGroup.appName,
            exePath: appGroup.exePath,
          });
          currentPinned = updated.pinnedApps;
          setSettings(updated);
        } catch {
          // ignore unpinnable non-exe items
        }
      };

      await ensurePinned(srcNorm);
      await ensurePinned(dstNorm);

      const pinnedKeys = currentPinned.map((p) => p.appKey.toLowerCase());
      const srcIdx = pinnedKeys.indexOf(srcNorm);
      let dstIdx = pinnedKeys.indexOf(dstNorm);
      if (srcIdx < 0 || dstIdx < 0) return;

      const nextOrder = [...pinnedKeys];
      const [moved] = nextOrder.splice(srcIdx, 1);
      dstIdx = nextOrder.indexOf(dstNorm);
      if (dstIdx < 0) return;
      const insertAt = place === "after" ? dstIdx + 1 : dstIdx;
      nextOrder.splice(insertAt, 0, moved);

      const updated = await dockBridge.reorderPinnedApps(nextOrder);
      setSettings(updated);
    },
    [snapshot.apps]
  );

  const launchApp = useCallback(
    async (exePath: string) => {
      await launchAppWithCooldown(exePath);
    },
    [launchAppWithCooldown]
  );

  const focusWindow = useCallback(
    async (hwnd: number) => {
      const res = await dockBridge.activateWindow(hwnd);
      if (!res.foregroundGranted && res.message) {
        showTransientStatus(res.message);
      }
    },
    [showTransientStatus]
  );

  const closeWindow = useCallback(async (hwnd: number) => {
    await dockBridge.closeWindow(hwnd);
  }, []);

  const updateSettings = useCallback(
    async (next: DockSettings) => {
      try {
        const saved = await dockBridge.updateSettings(next);
        setSettings(saved);
        const tb = await dockBridge.getTaskbarState();
        setTaskbarState(tb);
      } catch (err) {
        showTransientStatus(
          err instanceof Error ? err.message : "Failed to save settings"
        );
      }
    },
    [showTransientStatus]
  );

  const setSettingsOpen = useCallback(
    async (open: boolean, initialCategory?: string) => {
      try {
        if (open) {
          const [m, tb] = await Promise.all([
            dockBridge.getMonitors(),
            dockBridge.getTaskbarState(),
          ]);
          setMonitors(m);
          setTaskbarState(tb);
          await dockBridge.openPanel("settings", initialCategory ?? null);
        } else {
          await dockBridge.openPanel("none");
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to toggle settings";
        dockBridge.logUiError(`setSettingsOpen: ${msg}`).catch(() => {});
        showTransientStatus(msg);
      }
    },
    [showTransientStatus]
  );

  const setActivePopover = useCallback(
    async (popover: ActivePopover) => {
      try {
        if (popover === null) {
          await dockBridge.openPanel("none");
        } else {
          await dockBridge.openPanel("popover", popover);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to toggle widget";
        dockBridge.logUiError(`setActivePopover: ${msg}`).catch(() => {});
        showTransientStatus(msg);
      }
    },
    [showTransientStatus]
  );

  const mediaControl = useCallback(
    async (action: "play_pause" | "next" | "prev") => {
      try {
        await dockBridge.mediaControl(action);
      } catch (err) {
        showTransientStatus(
          err instanceof Error ? err.message : "Media control failed"
        );
      }
    },
    [showTransientStatus]
  );

  const addNote = useCallback(async (text: string, body = "", kind: "todo" | "note" = "todo") => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const next: QuickNote[] = [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        text: trimmed,
        body: body.trim(),
        done: false,
        pinned: false,
        kind,
        layoutId: workLayoutRef.current.activeId,
        createdAt: Date.now(),
      },
      ...notesRef.current,
    ];
    const saved = await dockBridge.saveNotesList(next);
    setNotes(saved);
  }, []);

  const updateNote = useCallback(async (id: string, patch: Partial<QuickNote>) => {
    const next = notesRef.current.map((n) => (n.id === id ? { ...n, ...patch, id: n.id } : n));
    const saved = await dockBridge.saveNotesList(next);
    setNotes(saved);
  }, []);

  const toggleNote = useCallback(async (id: string) => {
    const next = notesRef.current.map((n) =>
      n.id === id ? { ...n, done: !n.done } : n
    );
    const saved = await dockBridge.saveNotesList(next);
    setNotes(saved);
  }, []);

  const clearDoneNotes = useCallback(async () => {
    const next = notesRef.current.filter((n) => !n.done);
    const saved = await dockBridge.saveNotesList(next);
    setNotes(saved);
  }, []);

  const deleteNote = useCallback(async (id: string) => {
    const next = notesRef.current.filter((n) => n.id !== id);
    const saved = await dockBridge.saveNotesList(next);
    setNotes(saved);
  }, []);

  const refreshIntegrations = useCallback(async () => {
    await dockBridge.refreshIntegrations();
  }, []);

  const setGitHubToken = useCallback(
    async (token: string) => {
      try {
        await dockBridge.setGitHubToken(token);
        showTransientStatus(
          token.trim()
            ? "GitHub token saved in Windows Credential Manager."
            : "GitHub token removed."
        );
      } catch (err) {
        showTransientStatus(
          err instanceof Error ? err.message : "Failed to save token"
        );
      }
    },
    [showTransientStatus]
  );

  const broadcastPomodoro = useCallback(
    (running: boolean, seconds: number, presetMins: number) => {
      setPomodoroRunning(running);
      setPomodoroSeconds(seconds);
      setPomodoroPresetMins(presetMins);
      emit("dock://pomodoro-sync", { running, seconds, presetMins }).catch(
        () => {}
      );
    },
    []
  );

  const togglePomodoroRunning = useCallback(
    (nextRunning: boolean) => {
      const cur = pomoRef.current;
      broadcastPomodoro(nextRunning, cur.seconds, cur.presetMins);
    },
    [broadcastPomodoro]
  );

  const resetPomodoro = useCallback(
    (minutes: number) => {
      broadcastPomodoro(false, minutes * 60, minutes);
    },
    [broadcastPomodoro]
  );

  const installAgentHook = useCallback(
    async (provider: string) => {
      try {
        const nextHooks = await dockBridge.installAgentHook(provider);
        setHookStatuses(nextHooks);
        showTransientStatus(`Hook installed for ${provider}`);
      } catch (err) {
        showTransientStatus(
          err instanceof Error ? err.message : "Failed to install hook"
        );
      }
    },
    [showTransientStatus]
  );

  const uninstallAgentHook = useCallback(
    async (provider: string) => {
      try {
        const nextHooks = await dockBridge.uninstallAgentHook(provider);
        setHookStatuses(nextHooks);
        showTransientStatus(`Hook removed for ${provider}`);
      } catch (err) {
        showTransientStatus(
          err instanceof Error ? err.message : "Failed to remove hook"
        );
      }
    },
    [showTransientStatus]
  );

  const addAgentTask = useCallback(
    async (workspacePath: string, title: string) => {
      try {
        const snap = await dockBridge.addAgentTask(workspacePath, title);
        setAgentSnapshot(snap);
      } catch (err) {
        showTransientStatus(
          err instanceof Error ? err.message : "Failed to add task"
        );
      }
    },
    [showTransientStatus]
  );

  const toggleAgentTask = useCallback(async (taskId: string) => {
    const snap = await dockBridge.toggleAgentTask(taskId);
    setAgentSnapshot(snap);
  }, []);

  const deleteAgentTask = useCallback(async (taskId: string) => {
    const snap = await dockBridge.deleteAgentTask(taskId);
    setAgentSnapshot(snap);
  }, []);

  const dismissAgentSession = useCallback(async (sessionId: string) => {
    const snap = await dockBridge.dismissAgentSession(sessionId);
    setAgentSnapshot(snap);
  }, []);

  const focusAgentWorkspace = useCallback(
    async (workspacePath: string | null | undefined, provider: string) => {
      const res = await dockBridge.focusAgentWorkspace(workspacePath, provider);
      if (!res.success) {
        showTransientStatus(res.message);
      }
    },
    [showTransientStatus]
  );

  const toggleAgentCenter = useCallback(
    async (open?: boolean) => {
      try {
        return await dockBridge.toggleAgentCenter(open);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to toggle Agent Center";
        dockBridge.logUiError(`toggleAgentCenter: ${msg}`).catch(() => {});
        showTransientStatus(msg);
        return false;
      }
    },
    [showTransientStatus]
  );

  const broadcastVibe = useCallback(
    (nextActive: boolean, nextSecs: number, nextAmbient: AmbientPreset, nextVol: number) => {
      setVibeActive(nextActive);
      setVibeSeconds(nextSecs);
      setAmbientPreset(nextAmbient);
      setAmbientVolume(nextVol);
      emit("dock://vibe-sync", {
        active: nextActive,
        seconds: nextSecs,
        ambient: nextAmbient,
        volume: nextVol,
      }).catch(() => {});
    },
    []
  );

  const selectVibePreset = useCallback(
    async (minutes: number) => {
      await updateSettings({
        ...settingsRef.current,
        vibePresetMinutes: minutes,
      });
      const cur = vibeRef.current;
      if (!cur.active) {
        broadcastVibe(false, minutes * 60, cur.ambient, cur.volume);
      }
    },
    [updateSettings, broadcastVibe]
  );

  const toggleDeepVibe = useCallback(
    async (presetMins?: number) => {
      const s = settingsRef.current;
      const cur = vibeRef.current;
      const mins = presetMins ?? s.vibePresetMinutes;
      const next = !cur.active;
      const nextSecs = next ? mins * 60 : cur.seconds;
      const nextAmbient =
        next && cur.ambient === "off" ? "brown" : cur.ambient;
      broadcastVibe(next, nextSecs, nextAmbient, cur.volume);
      if (next && s.vibeMinimizeDistractions) {
        await dockBridge.minimizeDistractionsForVibe().catch(() => 0);
      }
      if (!next && cur.seconds < mins * 60) {
        const elapsed = mins * 60 - cur.seconds;
        if (elapsed >= 30) {
          dockBridge
            .recordFocusSession(null, mins, elapsed, false)
            .catch(() => {});
        }
      }
    },
    [broadcastVibe]
  );

  const updateAmbient = useCallback(
    (preset: AmbientPreset, volume: number) => {
      const cur = vibeRef.current;
      broadcastVibe(cur.active, cur.seconds, preset, volume);
    },
    [broadcastVibe]
  );

  const killDevPort = useCallback(
    async (pid: number) => {
      try {
        const msg = await dockBridge.killDevPort(pid);
        showTransientStatus(msg);
      } catch (err) {
        showTransientStatus(
          err instanceof Error ? err.message : "Failed to stop process"
        );
      }
    },
    [showTransientStatus]
  );

  const triggerGitCheckpoint = useCallback(
    async (workspacePath: string, mode: "stash" | "commit") => {
      try {
        const msg = await dockBridge.triggerGitCheckpoint(workspacePath, mode);
        showTransientStatus(msg);
      } catch (err) {
        showTransientStatus(
          err instanceof Error ? err.message : "Git checkpoint failed"
        );
      }
    },
    [showTransientStatus]
  );

  const refreshDevTelemetry = useCallback(async (workspacePath?: string) => {
    await dockBridge.refreshDevTelemetry(workspacePath).catch(() => {});
  }, []);

  const addSnippet = useCallback(async (title: string, category: string, body: string) => {
    const next: PromptSnippet[] = [
      {
        id: `snip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: title.trim() || "Custom Prompt",
        category: category.trim() || "Prompt",
        body,
      },
      ...snippetsRef.current,
    ];
    const saved = await dockBridge.saveSnippetsList(next);
    setSnippets(saved);
  }, []);

  const deleteSnippet = useCallback(async (id: string) => {
    const next = snippetsRef.current.filter((s) => s.id !== id);
    const saved = await dockBridge.saveSnippetsList(next);
    setSnippets(saved);
  }, []);

  const pickScreenColor = useCallback(async () => {
    setEyedropperActive(true);
    try {
      const picked = await dockBridge.pickScreenColor();
      if (picked) {
        setPickedColor(picked);
        navigator.clipboard?.writeText(picked.hex).catch(() => {});
        showTransientStatus(`Copied ${picked.hex} (${picked.tailwind})`);
      }
      return picked;
    } catch (err) {
      showTransientStatus(
        err instanceof Error ? err.message : "Color picker failed"
      );
      return null;
    } finally {
      setEyedropperActive(false);
    }
  }, [showTransientStatus]);

  const dockerAction = useCallback(
    async (containerId: string, action: "start" | "stop" | "restart") => {
      try {
        const msg = await dockBridge.dockerAction(containerId, action);
        showTransientStatus(msg);
      } catch (err) {
        showTransientStatus(
          err instanceof Error ? err.message : "Docker command failed"
        );
      }
    },
    [showTransientStatus]
  );

  const openTaskbarSettings = useCallback(async () => {
    try {
      await dockBridge.openWindowsTaskbarSettings();
    } catch (err) {
      showTransientStatus(
        err instanceof Error ? err.message : "Failed to open Taskbar Settings"
      );
    }
  }, [showTransientStatus]);

  const openStartMenu = useCallback(
    async (focusSearch = false) => {
      try {
        const already =
          panelState.kind === "start" &&
          (panelState.popoverId === "search") === focusSearch;
        if (already) {
          await dockBridge.openPanel("none");
          return;
        }
        await dockBridge.openPanel("start", focusSearch ? "search" : null);
      } catch (err) {
        showTransientStatus(
          err instanceof Error ? err.message : "Failed to open Start Menu"
        );
      }
    },
    [panelState.kind, panelState.popoverId, showTransientStatus]
  );

  const openWindowsStart = useCallback(async () => {
    try {
      await dockBridge.openPanel("none");
      await dockBridge.openStartMenu();
    } catch (err) {
      showTransientStatus(
        err instanceof Error ? err.message : "Failed to open Windows Start"
      );
    }
  }, [showTransientStatus]);

  const refreshTaskbarState = useCallback(async () => {
    const tb = await dockBridge.getTaskbarState();
    setTaskbarState(tb);
  }, []);

  const syncContentWidth = useCallback((width: number, barHeight?: number) => {
    dockBridge
      .setDockContentWidth(
        Math.ceil(width),
        barHeight !== undefined ? Math.ceil(barHeight) : undefined,
        Math.round(window.innerWidth),
        Math.round(window.innerHeight),
        window.devicePixelRatio
      )
      .catch(() => {});
  }, []);

  const refresh = useCallback(async () => {
    const [next, tb] = await Promise.all([
      dockBridge.refreshWindows(),
      dockBridge.getTaskbarState(),
    ]);
    setSnapshot(next);
    setTaskbarState(tb);
  }, []);

  const generatePairingQr = useCallback(async () => {
    try {
      const qr = await dockBridge.createCompanionPairing();
      setPairingQr(qr);
      return qr;
    } catch (err) {
      showTransientStatus(
        err instanceof Error ? err.message : "Failed to create QR code"
      );
      return null;
    }
  }, [showTransientStatus]);

  const approvePairRequest = useCallback(
    async (reqId: string, role: DeviceRole) => {
      try {
        const dev = await dockBridge.approveCompanionPair(reqId, role);
        setPairingQr(null);
        showTransientStatus(`Paired ${dev.name} (${role})`);
      } catch (err) {
        showTransientStatus(
          err instanceof Error ? err.message : "Pairing approval failed"
        );
      }
    },
    [showTransientStatus]
  );

  const rejectPairRequest = useCallback(async (reqId: string) => {
    await dockBridge.rejectCompanionPair(reqId).catch(() => {});
  }, []);

  const updateDeviceRole = useCallback(
    async (deviceId: string, role: DeviceRole) => {
      const list = await dockBridge.updateCompanionDeviceRole(deviceId, role);
      setCompanionDevices(list);
    },
    []
  );

  const revokeDevice = useCallback(
    async (deviceId: string) => {
      const list = await dockBridge.revokeCompanionDevice(deviceId);
      setCompanionDevices(list);
      showTransientStatus("Companion device revoked");
    },
    [showTransientStatus]
  );

  const decideApproval = useCallback(
    async (approvalId: string, allow: boolean) => {
      try {
        const snap = await dockBridge.decidePendingApproval(approvalId, allow);
        setAgentSnapshot(snap);
        showTransientStatus(allow ? "Approved action" : "Denied action");
      } catch (err) {
        showTransientStatus(
          err instanceof Error ? err.message : "Approval failed"
        );
      }
    },
    [showTransientStatus]
  );

  const runSafeMacro = useCallback(
    async (
      macroId: string,
      workspacePath?: string,
      confirmed = false
    ): Promise<MacroExecResult | null> => {
      try {
        const res = await dockBridge.runSafeMacro(
          macroId,
          workspacePath,
          confirmed
        );
        showTransientStatus(res.summary);
        const audit = await dockBridge.getAuditLogs().catch(() => null);
        if (audit) setAuditLogs(audit);
        return res;
      } catch (err) {
        showTransientStatus(
          err instanceof Error ? err.message : "Macro execution failed"
        );
        return null;
      }
    },
    [showTransientStatus]
  );

  const openFolder = useCallback(
    async (folderId: string) => {
      try {
        await dockBridge.openPanel("folder", folderId);
      } catch (err) {
        showTransientStatus(err instanceof Error ? err.message : "Klasör açılamadı");
      }
    },
    [showTransientStatus]
  );

  const createAppFolder = useCallback(
    async (name: string, appKeys: string[]) => {
      const s = settingsRef.current;
      const existing = s.appFolders ?? [];
      const normKeys = Array.from(
        new Set(appKeys.map((k) => k.trim().toLowerCase()).filter(Boolean))
      );
      if (normKeys.length === 0) return null;
      const keySet = new Set(normKeys);
      const cleaned = existing
        .map((f) => ({
          ...f,
          appKeys: f.appKeys.filter((k) => !keySet.has(k.toLowerCase())),
        }))
        .filter((f) => f.appKeys.length > 0);
      const folder: DockFolder = {
        id: `folder-${Date.now().toString(36)}`,
        name: name.trim() || `Grup ${cleaned.length + 1}`,
        color: "",
        appKeys: normKeys,
      };
      await updateSettings({ ...s, appFolders: [...cleaned, folder] });
      return folder;
    },
    [updateSettings]
  );

  const addAppToFolder = useCallback(
    async (folderId: string, appKey: string) => {
      const s = settingsRef.current;
      const norm = appKey.trim().toLowerCase();
      if (!norm) return;
      const nextFolders = (s.appFolders ?? [])
        .map((f) => {
          const without = f.appKeys.filter((k) => k.toLowerCase() !== norm);
          if (f.id === folderId) {
            return { ...f, appKeys: [...without, norm] };
          }
          return { ...f, appKeys: without };
        })
        .filter((f) => f.appKeys.length > 0);
      await updateSettings({ ...s, appFolders: nextFolders });
    },
    [updateSettings]
  );

  const removeAppFromFolder = useCallback(
    async (folderId: string, appKey: string) => {
      const s = settingsRef.current;
      const norm = appKey.trim().toLowerCase();
      const nextFolders = (s.appFolders ?? [])
        .map((f) =>
          f.id === folderId
            ? { ...f, appKeys: f.appKeys.filter((k) => k.toLowerCase() !== norm) }
            : f
        )
        .filter((f) => f.appKeys.length > 0);
      await updateSettings({ ...s, appFolders: nextFolders });
      if (!nextFolders.some((f) => f.id === folderId)) {
        await dockBridge.openPanel("none").catch(() => {});
      }
    },
    [updateSettings]
  );

  const renameAppFolder = useCallback(
    async (folderId: string, name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const s = settingsRef.current;
      const nextFolders = (s.appFolders ?? []).map((f) =>
        f.id === folderId ? { ...f, name: trimmed } : f
      );
      await updateSettings({ ...s, appFolders: nextFolders });
    },
    [updateSettings]
  );

  const deleteAppFolder = useCallback(
    async (folderId: string) => {
      const s = settingsRef.current;
      const nextFolders = (s.appFolders ?? []).filter((f) => f.id !== folderId);
      await updateSettings({ ...s, appFolders: nextFolders });
    },
    [updateSettings]
  );

  const saveMacrosList = useCallback(
    async (next: MacroTileConfig[]) => {
      const saved = await dockBridge.saveMacrosList(next);
      setMacros(saved);
      showTransientStatus("Macro Pad layout saved");
      return saved;
    },
    [showTransientStatus]
  );

  const quit = useCallback(async () => {
    await dockBridge.quitApp();
  }, []);

  const settingsOpen = panelState.kind === "settings";
  const startOpen = panelState.kind === "start";
  const startFocusSearch = startOpen && panelState.popoverId === "search";
  const activePopover: ActivePopover =
    panelState.kind === "popover" && panelState.popoverId !== "search"
      ? (panelState.popoverId as ActivePopover)
      : null;
  const contextApp: AppGroup | null =
    panelState.kind === "context" && panelState.contextAppKey
      ? snapshot.apps.find((a) => a.appKey === panelState.contextAppKey) ?? null
      : null;
  const activeFolder: DockFolder | null =
    panelState.kind === "folder" && panelState.popoverId
      ? (settings.appFolders ?? []).find((f) => f.id === panelState.popoverId) ?? null
      : null;

  return {
    snapshot,
    settings,
    monitors,
    taskbarState,
    panelState,
    settingsOpen,
    startOpen,
    startFocusSearch,
    contextApp,
    activeFolder,
    activePopover,
    telemetry,
    notes,
    workLayout,
    snippets,
    pickedColor,
    eyedropperActive,
    mcpConfigJson,
    agentSnapshot,
    hookStatuses,
    companionStatus,
    companionDevices,
    pendingPairs,
    auditLogs,
    macros,
    pairingQr,
    pomodoroSeconds,
    pomodoroRunning,
    vibeActive,
    vibeSeconds,
    ambientPreset,
    ambientVolume,
    statusMessage,
    activateAppGroup,
    openContextMenu,
    openDockMenu,
    openPanel,
    closePanel,
    openFolder,
    createAppFolder,
    addAppToFolder,
    removeAppFromFolder,
    renameAppFolder,
    deleteAppFolder,
    togglePin,
    reorderPinned,
    launchApp,
    focusWindow,
    closeWindow,
    snapWindow,
    captureWindowPreview,
    updateSettings,
    setSettingsOpen,
    setActivePopover,
    mediaControl,
    addNote,
    updateNote,
    clearDoneNotes,
    toggleNote,
    deleteNote,
    setPomodoroRunning: togglePomodoroRunning,
    resetPomodoro,
    toggleAgentCenter,
    selectVibePreset,
    toggleDeepVibe,
    updateAmbient,
    killDevPort,
    triggerGitCheckpoint,
    refreshDevTelemetry,
    addSnippet,
    deleteSnippet,
    pickScreenColor,
    dockerAction,
    installAgentHook,
    uninstallAgentHook,
    addAgentTask,
    toggleAgentTask,
    deleteAgentTask,
    dismissAgentSession,
    focusAgentWorkspace,
    generatePairingQr,
    approvePairRequest,
    rejectPairRequest,
    updateDeviceRole,
    revokeDevice,
    decideApproval,
    runSafeMacro,
    saveMacrosList,
    refreshIntegrations,
    setGitHubToken,
    openTaskbarSettings,
    openStartMenu,
    openWindowsStart,
    refreshTaskbarState,
    syncContentWidth,
    initialized,
    refresh,
    quit,
  };
}
