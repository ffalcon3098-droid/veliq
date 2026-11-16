import { useCallback, useEffect, useState } from "react";
import { dockBridge } from "../bridge/dockBridge";
import type {
  ActivationResult,
  ActivePopover,
  AgentCenterSnapshot,
  AppGroup,
  DockSettings,
  DockSnapshot,
  MonitorInfo,
  PanelState,
  ProviderHookStatus,
  QuickNote,
  TaskbarStateInfo,
  WidgetTelemetrySnapshot,
} from "../types/dock";

const EMPTY_AGENTS: AgentCenterSnapshot = {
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

const DEFAULT_SETTINGS: DockSettings = {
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
  startWithWindows: false,
  weatherCity: "Istanbul",
  githubUsername: "",
  enabledWidgets: ["agents", "system", "weather", "media", "pomodoro", "notes"],
  pinnedApps: [],
};

const DEFAULT_PANEL: PanelState = {
  kind: "none",
  popoverId: null,
  contextAppKey: null,
  sourceLabel: "dock",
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
  const [telemetry, setTelemetry] = useState<WidgetTelemetrySnapshot>({
    system: {
      cpuPercent: 0,
      ramUsedGb: 0,
      ramTotalGb: 0,
      ramPercent: 0,
      batteryPercent: null,
      isCharging: false,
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
  });
  const [notes, setNotes] = useState<QuickNote[]>([]);
  const [agentSnapshot, setAgentSnapshot] =
    useState<AgentCenterSnapshot>(EMPTY_AGENTS);
  const [hookStatuses, setHookStatuses] = useState<ProviderHookStatus[]>([]);
  const [pomodoroSeconds, setPomodoroSeconds] = useState(25 * 60);
  const [pomodoroPresetMins, setPomodoroPresetMins] = useState(25);
  const [pomodoroRunning, setPomodoroRunning] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [initialized, setInitialized] = useState(false);

  useEffect(() => {
    if (!pomodoroRunning) return;
    const id = window.setInterval(() => {
      setPomodoroSeconds((prev) => {
        if (prev <= 1) {
          setPomodoroRunning(false);
          dockBridge
            .recordFocusSession(
              null,
              pomodoroPresetMins,
              pomodoroPresetMins * 60,
              true
            )
            .catch(() => {});
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [pomodoroRunning, pomodoroPresetMins]);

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

        const unlistenWin = await dockBridge.onWindowsUpdated((next) => {
          if (mounted) setSnapshot(next);
        });
        const unlistenSettings = await dockBridge.onSettingsUpdated((next) => {
          if (mounted) setSettings(next);
        });
        const unlistenWidgets = await dockBridge.onWidgetsUpdated((next) => {
          if (mounted) setTelemetry(next);
        });
        const unlistenPanel = await dockBridge.onPanelChanged((next) => {
          if (mounted) setPanelState(next);
        });
        const unlistenAgents = await dockBridge.onAgentsUpdated((next) => {
          if (mounted) setAgentSnapshot(next);
        });
        unlistenFns.push(
          unlistenWin,
          unlistenSettings,
          unlistenWidgets,
          unlistenPanel,
          unlistenAgents
        );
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

  const activateAppGroup = useCallback(
    async (group: AppGroup) => {
      if (group.windows.length === 0) {
        if (group.exePath) {
          try {
            await dockBridge.launchApp(group.exePath);
          } catch (err) {
            showTransientStatus(
              err instanceof Error ? err.message : "Failed to launch app"
            );
          }
        }
        return;
      }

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
    },
    [showTransientStatus]
  );

  const closePanel = useCallback(async () => {
    await dockBridge.openPanel("none");
  }, []);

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
    async (sourceKey: string, targetKey: string) => {
      if (sourceKey === targetKey) return;
      const pinnedKeys = settings.pinnedApps.map((p) => p.appKey.toLowerCase());
      const srcIdx = pinnedKeys.indexOf(sourceKey.toLowerCase());
      const dstIdx = pinnedKeys.indexOf(targetKey.toLowerCase());
      if (srcIdx < 0 || dstIdx < 0) return;

      const nextOrder = [...pinnedKeys];
      const [moved] = nextOrder.splice(srcIdx, 1);
      nextOrder.splice(dstIdx, 0, moved);

      const updated = await dockBridge.reorderPinnedApps(nextOrder);
      setSettings(updated);
    },
    [settings.pinnedApps]
  );

  const launchApp = useCallback(
    async (exePath: string) => {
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
    async (open: boolean) => {
      if (open) {
        const [m, tb] = await Promise.all([
          dockBridge.getMonitors(),
          dockBridge.getTaskbarState(),
        ]);
        setMonitors(m);
        setTaskbarState(tb);
        await dockBridge.openPanel("settings");
      } else {
        await dockBridge.openPanel("none");
      }
    },
    []
  );

  const setActivePopover = useCallback(async (popover: ActivePopover) => {
    if (popover === null) {
      await dockBridge.openPanel("none");
    } else {
      await dockBridge.openPanel("popover", popover);
    }
  }, []);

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

  const addNote = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      const next: QuickNote[] = [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          text: trimmed,
          done: false,
          createdAt: Date.now(),
        },
        ...notes,
      ];
      const saved = await dockBridge.saveNotesList(next);
      setNotes(saved);
    },
    [notes]
  );

  const toggleNote = useCallback(
    async (id: string) => {
      const next = notes.map((n) =>
        n.id === id ? { ...n, done: !n.done } : n
      );
      const saved = await dockBridge.saveNotesList(next);
      setNotes(saved);
    },
    [notes]
  );

  const deleteNote = useCallback(
    async (id: string) => {
      const next = notes.filter((n) => n.id !== id);
      const saved = await dockBridge.saveNotesList(next);
      setNotes(saved);
    },
    [notes]
  );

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

  const resetPomodoro = useCallback((minutes: number) => {
    setPomodoroRunning(false);
    setPomodoroPresetMins(minutes);
    setPomodoroSeconds(minutes * 60);
  }, []);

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

  const openTaskbarSettings = useCallback(async () => {
    try {
      await dockBridge.openWindowsTaskbarSettings();
    } catch (err) {
      showTransientStatus(
        err instanceof Error ? err.message : "Failed to open Taskbar Settings"
      );
    }
  }, [showTransientStatus]);

  const openStartMenu = useCallback(async () => {
    try {
      await dockBridge.openStartMenu();
    } catch (err) {
      showTransientStatus(
        err instanceof Error ? err.message : "Failed to open Start Menu"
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

  const quit = useCallback(async () => {
    await dockBridge.quitApp();
  }, []);

  const settingsOpen = panelState.kind === "settings";
  const activePopover: ActivePopover =
    panelState.kind === "popover" ? panelState.popoverId : null;
  const contextApp: AppGroup | null =
    panelState.kind === "context" && panelState.contextAppKey
      ? snapshot.apps.find((a) => a.appKey === panelState.contextAppKey) ?? null
      : null;

  return {
    snapshot,
    settings,
    monitors,
    taskbarState,
    panelState,
    settingsOpen,
    contextApp,
    activePopover,
    telemetry,
    notes,
    agentSnapshot,
    hookStatuses,
    pomodoroSeconds,
    pomodoroRunning,
    statusMessage,
    activateAppGroup,
    openContextMenu,
    closePanel,
    togglePin,
    reorderPinned,
    launchApp,
    focusWindow,
    closeWindow,
    updateSettings,
    setSettingsOpen,
    setActivePopover,
    mediaControl,
    addNote,
    toggleNote,
    deleteNote,
    setPomodoroRunning,
    resetPomodoro,
    installAgentHook,
    uninstallAgentHook,
    addAgentTask,
    toggleAgentTask,
    deleteAgentTask,
    dismissAgentSession,
    focusAgentWorkspace,
    refreshIntegrations,
    setGitHubToken,
    openTaskbarSettings,
    openStartMenu,
    refreshTaskbarState,
    syncContentWidth,
    initialized,
    refresh,
    quit,
  };
}
