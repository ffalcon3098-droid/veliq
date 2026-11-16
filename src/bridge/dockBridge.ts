import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  ActivationResult,
  AgentCenterSnapshot,
  DockSettings,
  DockSnapshot,
  MonitorInfo,
  PanelState,
  PinnedApp,
  ProviderHookStatus,
  QuickNote,
  TaskbarStateInfo,
  WidgetTelemetrySnapshot,
} from "../types/dock";

const EVENT_WINDOWS_UPDATED = "dock://windows-updated";
const EVENT_SETTINGS_UPDATED = "dock://settings-updated";
const EVENT_WIDGETS_UPDATED = "dock://widgets-updated";
const EVENT_PANEL_CHANGED = "dock://panel-changed";
const EVENT_AGENTS_UPDATED = "dock://agents-updated";

export const dockBridge = {
  getSnapshot(): Promise<DockSnapshot> {
    return invoke<DockSnapshot>("get_dock_snapshot");
  },

  activateWindow(hwnd: number): Promise<ActivationResult> {
    return invoke<ActivationResult>("activate_window", { hwnd });
  },

  minimizeWindow(hwnd: number): Promise<boolean> {
    return invoke<boolean>("minimize_window", { hwnd });
  },

  closeWindow(hwnd: number): Promise<boolean> {
    return invoke<boolean>("close_window", { hwnd });
  },

  launchApp(exePath: string): Promise<void> {
    return invoke<void>("launch_app", { exePath });
  },

  openStartMenu(): Promise<void> {
    return invoke<void>("open_start_menu");
  },

  pinApp(appItem: PinnedApp): Promise<DockSettings> {
    return invoke<DockSettings>("pin_app", { appItem });
  },

  unpinApp(appKey: string): Promise<DockSettings> {
    return invoke<DockSettings>("unpin_app", { appKey });
  },

  reorderPinnedApps(orderedKeys: string[]): Promise<DockSettings> {
    return invoke<DockSettings>("reorder_pinned_apps", { orderedKeys });
  },

  getMonitors(): Promise<MonitorInfo[]> {
    return invoke<MonitorInfo[]>("get_monitors");
  },

  getTaskbarState(): Promise<TaskbarStateInfo> {
    return invoke<TaskbarStateInfo>("get_taskbar_state");
  },

  openWindowsTaskbarSettings(): Promise<void> {
    return invoke<void>("open_windows_taskbar_settings");
  },

  setDockContentWidth(
    width: number,
    barHeight?: number,
    innerWidth?: number,
    innerHeight?: number,
    dpr?: number
  ): Promise<void> {
    return invoke<void>("set_dock_content_width", {
      width,
      barHeight,
      innerWidth,
      innerHeight,
      dpr,
    });
  },

  getSettings(): Promise<DockSettings> {
    return invoke<DockSettings>("get_settings");
  },

  updateSettings(newSettings: DockSettings): Promise<DockSettings> {
    return invoke<DockSettings>("update_settings", { newSettings });
  },

  getPanelState(): Promise<PanelState> {
    return invoke<PanelState>("get_panel_state");
  },

  openPanel(
    kind: PanelState["kind"],
    popoverId: string | null = null,
    contextAppKey: string | null = null
  ): Promise<void> {
    return invoke<void>("open_panel", { kind, popoverId, contextAppKey });
  },

  getWidgetTelemetry(): Promise<WidgetTelemetrySnapshot> {
    return invoke<WidgetTelemetrySnapshot>("get_widget_telemetry");
  },

  mediaControl(action: "play_pause" | "next" | "prev"): Promise<void> {
    return invoke<void>("media_control", { action });
  },

  getNotes(): Promise<QuickNote[]> {
    return invoke<QuickNote[]>("get_notes");
  },

  saveNotesList(notes: QuickNote[]): Promise<QuickNote[]> {
    return invoke<QuickNote[]>("save_notes_list", { notes });
  },

  refreshIntegrations(): Promise<void> {
    return invoke<void>("refresh_integrations");
  },

  setGitHubToken(token: string): Promise<void> {
    return invoke<void>("set_github_token", { token });
  },

  refreshWindows(): Promise<DockSnapshot> {
    return invoke<DockSnapshot>("refresh_windows");
  },

  getAgentCenterSnapshot(): Promise<AgentCenterSnapshot> {
    return invoke<AgentCenterSnapshot>("get_agent_center_snapshot");
  },

  getAgentHooksStatus(): Promise<ProviderHookStatus[]> {
    return invoke<ProviderHookStatus[]>("get_agent_hooks_status");
  },

  installAgentHook(provider: string): Promise<ProviderHookStatus[]> {
    return invoke<ProviderHookStatus[]>("install_agent_hook", { provider });
  },

  uninstallAgentHook(provider: string): Promise<ProviderHookStatus[]> {
    return invoke<ProviderHookStatus[]>("uninstall_agent_hook", { provider });
  },

  addAgentTask(
    workspacePath: string,
    title: string
  ): Promise<AgentCenterSnapshot> {
    return invoke<AgentCenterSnapshot>("add_agent_task", {
      workspacePath,
      title,
    });
  },

  toggleAgentTask(taskId: string): Promise<AgentCenterSnapshot> {
    return invoke<AgentCenterSnapshot>("toggle_agent_task", { taskId });
  },

  deleteAgentTask(taskId: string): Promise<AgentCenterSnapshot> {
    return invoke<AgentCenterSnapshot>("delete_agent_task", { taskId });
  },

  dismissAgentSession(sessionId: string): Promise<AgentCenterSnapshot> {
    return invoke<AgentCenterSnapshot>("dismiss_agent_session", { sessionId });
  },

  focusAgentWorkspace(
    workspacePath: string | null | undefined,
    provider: string
  ): Promise<ActivationResult> {
    return invoke<ActivationResult>("focus_agent_workspace", {
      workspacePath: workspacePath ?? null,
      provider,
    });
  },

  recordFocusSession(
    projectId: string | null,
    presetMinutes: number,
    durationSecs: number,
    completed: boolean
  ): Promise<void> {
    return invoke<void>("record_focus_session", {
      projectId,
      presetMinutes,
      durationSecs,
      completed,
    });
  },

  quitApp(): Promise<void> {
    return invoke<void>("quit_app");
  },

  onWindowsUpdated(
    handler: (snapshot: DockSnapshot) => void
  ): Promise<UnlistenFn> {
    return listen<DockSnapshot>(EVENT_WINDOWS_UPDATED, (event) => {
      handler(event.payload);
    });
  },

  onSettingsUpdated(
    handler: (settings: DockSettings) => void
  ): Promise<UnlistenFn> {
    return listen<DockSettings>(EVENT_SETTINGS_UPDATED, (event) => {
      handler(event.payload);
    });
  },

  onWidgetsUpdated(
    handler: (telemetry: WidgetTelemetrySnapshot) => void
  ): Promise<UnlistenFn> {
    return listen<WidgetTelemetrySnapshot>(EVENT_WIDGETS_UPDATED, (event) => {
      handler(event.payload);
    });
  },

  onPanelChanged(handler: (panel: PanelState) => void): Promise<UnlistenFn> {
    return listen<PanelState>(EVENT_PANEL_CHANGED, (event) => {
      handler(event.payload);
    });
  },

  onAgentsUpdated(
    handler: (snapshot: AgentCenterSnapshot) => void
  ): Promise<UnlistenFn> {
    return listen<AgentCenterSnapshot>(EVENT_AGENTS_UPDATED, (event) => {
      handler(event.payload);
    });
  },
};
