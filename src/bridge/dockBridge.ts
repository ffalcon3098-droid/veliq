import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  ActivationResult,
  AgentCenterSnapshot,
  AudioMixerSnapshot,
  AuditLogEntry,
  CompanionDeviceInfo,
  CompanionHostStatus,
  DeviceRole,
  DockSettings,
  DockSnapshot,
  GamePingResult,
  IndustrialNetworkSnapshot,
  LayoutApplyReport,
  LayoutProfilePatch,
  LayoutWindowPreview,
  MacroExecResult,
  MacroTileConfig,
  MonitorInfo,
  PairingSessionInfo,
  PanelState,
  PendingPairRequest,
  PickedColor,
  PinInput,
  PinnedApp,
  PowerStatusSnapshot,
  PromptSnippet,
  ProviderHookStatus,
  QuickNote,
  RecentClipsSnapshot,
  SpaceLiveMeta,
  TaskbarStateInfo,
  WallpaperAccentInfo,
  WatchdogSnapshotResult,
  WatchdogStatus,
  WidgetTelemetrySnapshot,
  WorkLayoutFile,
  WorkLayoutNotice,
} from "../types/dock";

const EVENT_WINDOWS_UPDATED = "dock://windows-updated";
const EVENT_SETTINGS_UPDATED = "dock://settings-updated";
const EVENT_WIDGETS_UPDATED = "dock://widgets-updated";
const EVENT_PANEL_CHANGED = "dock://panel-changed";
const EVENT_AGENTS_UPDATED = "dock://agents-updated";
const EVENT_VIBE_TOGGLED = "dock://toggle-vibe";
const EVENT_EYEDROPPER_PREVIEW = "dock://eyedropper-preview";
const EVENT_NOTES_UPDATED = "dock://notes-updated";
const EVENT_SNIPPETS_UPDATED = "dock://snippets-updated";
const EVENT_HOOKS_UPDATED = "dock://hooks-updated";
const EVENT_COMPANION_UPDATED = "dock://companion-updated";
const EVENT_WORK_LAYOUT = "dock://work-layout";

export interface LocalServiceState {
  online: boolean;
  detail: string;
  url: string;
}

export interface LocalAiStatusSnapshot {
  picocode: LocalServiceState;
  picovoice: LocalServiceState;
  picodocs: LocalServiceState;
}

export interface QuickAssistResponse {
  answer: string;
  model: string;
  preset: string;
  elapsedMs: number;
}

export interface DocsSearchHit {
  docName: string;
  page: number;
  snippet: string;
  score: number;
}

export interface VoiceSpeakResponse {
  wavFile: string;
  audioUrl: string;
  sizeBytes: number;
}

export interface VoiceTranscribeResponse {
  text: string;
  summary: string;
  txtFile: string;
  srtFile: string;
}

export interface DocsUploadResponse {
  docId: number;
  name: string;
  chunks: number;
  pages: number;
  words: number;
  readMinutes: number;
  topKeywords: string[];
  headings: string[];
}

export interface DocsConvertResponse {
  outputName: string;
  downloadUrl: string;
  sizeBytes: number;
}

export interface InstalledLocalModel {
  id: string;
  label: string;
  sizeGb: number;
  installed: boolean;
  active: boolean;
  arch: string;
}

export interface DocsLibraryItem {
  id: number;
  name: string;
  pages: number;
  words: number;
  chunks: number;
}

export interface ChatStreamDeltaEvent {
  requestId: string;
  threadId: string;
  msgId?: string;
  delta: string;
  done: boolean;
  cancelled: boolean;
  model: string;
  elapsedMs: number;
}

export interface ActiveChatStreamSnapshot {
  requestId: string;
  threadId: string;
  msgId: string;
  text: string;
  done: boolean;
  cancelled: boolean;
  error?: string | null;
  model: string;
  elapsedMs: number;
  startedAtMs: number;
  updatedAtMs: number;
}

export interface DesktopAiContext {
  clipboardText: string;
  clipboardPreview: string;
  clipboardChars: number;
  activeAppName: string;
  activeWindowTitle: string;
  workspacePath: string;
  projectName: string;
  gitBranch?: string | null;
  gitDirty: number;
  gitSummary: string;
  activePorts: number[];
  agentSummary: string;
}

export interface EcosystemAppStatus {
  id: string;
  name: string;
  tagline: string;
  port: number;
  url: string;
  installed: boolean;
  online: boolean;
  detail: string;
  repoUrl: string;
}

export interface LocalAiSetupSnapshot {
  activeBackend: "picocode" | "ollama" | "lmstudio" | "offline" | string;
  activeUrl: string;
  activeModel?: string | null;
  picocodeOnline: boolean;
  ollamaInstalled: boolean;
  ollamaOnline: boolean;
  ollamaModels: string[];
  lmstudioOnline: boolean;
  lmstudioModels: string[];
  wingetAvailable: boolean;
  gitAvailable: boolean;
  appsRoot: string;
  activeInstall?: LocalAiInstallProgress | null;
}

export interface LocalAiInstallProgress {
  target: string;
  phase: string;
  line: string;
  percent?: number | null;
  downloadedBytes: number;
  totalBytes: number;
  speedMbps?: number | null;
  done: boolean;
  ok: boolean;
}

export interface ThemeSyncReport {
  presetId: string;
  schemeName: string;
  syncedApps: string[];
  message: string;
}

export interface DockPluginState {
  id: string;
  name: string;
  badge: string;
  subtext: string;
  icon: string;
  accent: string;
  clickUrl?: string | null;
  pollUrl?: string | null;
  online: boolean;
  enabled: boolean;
  folder: string;
}

export interface DetectedVault {
  name: string;
  path: string;
}

export interface DetectedNoteDestinations {
  obsidianVaults: DetectedVault[];
  defaultNotesDir: string;
  onenoteAvailable: boolean;
}

export interface SmartNoteDraft {
  title: string;
  category: string;
  tags: string[];
  summary: string;
  keyPoints: string[];
  decisions: string[];
  actionItems: string[];
  markdown: string;
  filename: string;
}

export interface SmartNoteExportResult {
  note: SmartNoteDraft;
  destination: string;
  savedPath?: string | null;
  obsidianUri?: string | null;
  onenoteSynced: boolean;
  dockNoteSaved: boolean;
  tasksCreated: number;
  message: string;
}

export interface AutomationsConfig {
  morningBrief: {
    enabled: boolean;
    timeHhmm: string;
    speakAloud: boolean;
    requireApproval: boolean;
    lastRunDate?: string | null;
  };
  docsWatcher: {
    enabled: boolean;
    watchDir: string;
    outputDir: string;
    requireApproval: boolean;
  };
  voiceToTasks: {
    enabled: boolean;
    watchDir: string;
    targetWorkspace: string;
    language: string;
    requireApproval: boolean;
    noteDestination: "obsidian" | "markdown" | "onenote" | "dock" | string;
    notesDir: string;
    alsoSyncOnenote: boolean;
  };
  hitlGate: {
    defaultTimeoutSecs: number;
  };
}

export interface AutomationRunLog {
  id: string;
  flowId: string;
  title: string;
  status: "running" | "waiting_approval" | "done" | "denied" | "error" | string;
  summary: string;
  outputPath?: string | null;
  audioUrl?: string | null;
  tasksCreated: number;
  createdAt: string;
}

export interface AutomationsSnapshot {
  config: AutomationsConfig;
  runs: AutomationRunLog[];
}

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

  snapWindow(hwnd: number, side: "left" | "right" | "maximize"): Promise<boolean> {
    return invoke<boolean>("snap_window", { hwnd, side });
  },

  captureWindowPreview(hwnd: number): Promise<string | null> {
    return invoke<string | null>("capture_window_preview", { hwnd });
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

  openWindowsQuickPanel(
    target: "wifi" | "bluetooth" | "power" | "focus" | "sound"
  ): Promise<void> {
    return invoke<void>("open_windows_quick_panel", { target });
  },

  openShellView(target: "notifications" | "quick-settings"): Promise<void> {
    return invoke<void>("open_shell_view", { target });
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
    contextAppKey: string | null = null,
    anchorX: number | null = null,
    anchorY: number | null = null
  ): Promise<void> {
    return invoke<void>("open_panel", {
      kind,
      popoverId,
      contextAppKey,
      anchorX,
      anchorY,
    });
  },

  getWidgetTelemetry(): Promise<WidgetTelemetrySnapshot> {
    return invoke<WidgetTelemetrySnapshot>("get_widget_telemetry");
  },

  mediaControl(action: "play_pause" | "next" | "prev"): Promise<void> {
    return invoke<void>("media_control", { action });
  },

  mediaSeek(positionSecs: number): Promise<void> {
    return invoke<void>("media_seek", { positionSecs });
  },

  getQuickControlsState(): Promise<import("../types/dock").QuickControlsState> {
    return invoke<import("../types/dock").QuickControlsState>("get_quick_controls_state");
  },

  setSystemVolume(level: number): Promise<number> {
    return invoke<number>("set_system_volume", { level });
  },

  setSystemMuted(muted: boolean): Promise<boolean> {
    return invoke<boolean>("set_system_muted", { muted });
  },

  setDisplayBrightness(level: number): Promise<number> {
    return invoke<number>("set_display_brightness", { level });
  },

  toggleSystemRadio(kind: "wifi" | "bluetooth", enabled: boolean): Promise<boolean> {
    return invoke<boolean>("toggle_system_radio", { kind, enabled });
  },

  openTaskManager(): Promise<void> {
    return invoke<void>("open_task_manager");
  },

  openResourceMonitor(): Promise<void> {
    return invoke<void>("open_resource_monitor");
  },

  closeHoverPanelIfOutside(): Promise<void> {
    return invoke<void>("close_hover_panel_if_outside");
  },

  getSystemProcessDetails(): Promise<import("../types/dock").SystemProcessDetails> {
    return invoke<import("../types/dock").SystemProcessDetails>("get_system_process_details");
  },

  getWifiDetails(): Promise<import("../types/dock").WifiDetailsSnapshot> {
    return invoke<import("../types/dock").WifiDetailsSnapshot>("get_wifi_details");
  },

  connectWifi(ssid: string, password?: string | null): Promise<string> {
    return invoke<string>("connect_wifi", { ssid, password: password ?? null });
  },

  disconnectWifi(): Promise<string> {
    return invoke<string>("disconnect_wifi");
  },

  forgetWifiProfile(ssid: string): Promise<string> {
    return invoke<string>("forget_wifi_profile", { ssid });
  },

  getBluetoothDetails(): Promise<import("../types/dock").BluetoothDetailsSnapshot> {
    return invoke<import("../types/dock").BluetoothDetailsSnapshot>("get_bluetooth_details");
  },

  setBluetoothDeviceConnected(address: string, connect: boolean): Promise<boolean> {
    return invoke<boolean>("set_bluetooth_device_connected", { address, connect });
  },

  removeBluetoothDevice(address: string): Promise<void> {
    return invoke<void>("remove_bluetooth_device", { address });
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

  revealWorkspace(path: string): Promise<void> {
    return invoke<void>("reveal_workspace", { path });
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

  toggleAgentCenter(open?: boolean): Promise<boolean> {
    return invoke<boolean>("toggle_agent_center", { open: open ?? null });
  },

  logUiError(message: string): Promise<void> {
    return invoke<void>("log_ui_error", { message });
  },

  killDevPort(pid: number): Promise<string> {
    return invoke<string>("kill_dev_port", { pid });
  },

  triggerGitCheckpoint(
    workspacePath: string,
    mode: "stash" | "commit"
  ): Promise<string> {
    return invoke<string>("trigger_git_checkpoint", { workspacePath, mode });
  },

  refreshDevTelemetry(workspacePath?: string): Promise<void> {
    return invoke<void>("refresh_dev_telemetry", {
      workspacePath: workspacePath ?? null,
    });
  },

  minimizeDistractionsForVibe(): Promise<number> {
    return invoke<number>("minimize_distractions_for_vibe");
  },

  restoreDistractionsFromVibe(): Promise<number> {
    return invoke<number>("restore_distractions_from_vibe");
  },

  getSnippets(): Promise<PromptSnippet[]> {
    return invoke<PromptSnippet[]>("get_snippets");
  },

  saveSnippetsList(snippets: PromptSnippet[]): Promise<PromptSnippet[]> {
    return invoke<PromptSnippet[]>("save_snippets_list", { snippets });
  },

  pickScreenColor(): Promise<PickedColor | null> {
    return invoke<PickedColor | null>("pick_screen_color");
  },

  probeIndustrialNetwork(): Promise<IndustrialNetworkSnapshot> {
    return invoke<IndustrialNetworkSnapshot>("probe_industrial_network");
  },

  toggleClientPitchMode(
    enable: boolean,
    allowedHwnds: number[]
  ): Promise<number> {
    return invoke<number>("toggle_client_pitch_mode", { enable, allowedHwnds });
  },

  openNetworkAdapters(): Promise<void> {
    return invoke<void>("open_network_adapters");
  },

  setWatchedGameWindow(
    hwnd: number | null,
    title?: string | null
  ): Promise<WatchdogStatus> {
    return invoke<WatchdogStatus>("set_watched_game_window", {
      hwnd,
      title: title ?? null,
    });
  },

  getGamingWatchdogStatus(): Promise<WatchdogStatus> {
    return invoke<WatchdogStatus>("get_gaming_watchdog_status");
  },

  captureGamingWatchdogSnapshot(): Promise<WatchdogSnapshotResult> {
    return invoke<WatchdogSnapshotResult>("capture_gaming_watchdog_snapshot");
  },

  getAudioMixerSnapshot(): Promise<AudioMixerSnapshot> {
    return invoke<AudioMixerSnapshot>("get_audio_mixer_snapshot");
  },

  setAppAudioVolume(pid: number, volume: number): Promise<AudioMixerSnapshot> {
    return invoke<AudioMixerSnapshot>("set_app_audio_volume", { pid, volume });
  },

  setAppAudioMute(pid: number, muted: boolean): Promise<AudioMixerSnapshot> {
    return invoke<AudioMixerSnapshot>("set_app_audio_mute", { pid, muted });
  },

  setMicMute(muted: boolean): Promise<AudioMixerSnapshot> {
    return invoke<AudioMixerSnapshot>("set_mic_mute", { muted });
  },

  pingGameServer(host: string): Promise<GamePingResult> {
    return invoke<GamePingResult>("ping_game_server", { host });
  },

  listRecentClips(): Promise<RecentClipsSnapshot> {
    return invoke<RecentClipsSnapshot>("list_recent_clips");
  },

  copyClipImageToClipboard(path: string): Promise<void> {
    return invoke<void>("copy_clip_image_to_clipboard", { path });
  },

  dockerAction(
    containerId: string,
    action: "start" | "stop" | "restart"
  ): Promise<string> {
    return invoke<string>("docker_action", { containerId, action });
  },

  getDockctlMcpConfig(): Promise<string> {
    return invoke<string>("get_dockctl_mcp_config");
  },

  getCompanionStatus(): Promise<CompanionHostStatus> {
    return invoke<CompanionHostStatus>("get_companion_status");
  },

  createCompanionPairing(): Promise<PairingSessionInfo> {
    return invoke<PairingSessionInfo>("create_companion_pairing");
  },

  listCompanionPendingPairs(): Promise<PendingPairRequest[]> {
    return invoke<PendingPairRequest[]>("list_companion_pending_pairs");
  },

  approveCompanionPair(
    reqId: string,
    role: DeviceRole
  ): Promise<CompanionDeviceInfo> {
    return invoke<CompanionDeviceInfo>("approve_companion_pair", {
      reqId,
      role,
    });
  },

  rejectCompanionPair(reqId: string): Promise<void> {
    return invoke<void>("reject_companion_pair", { reqId });
  },

  listCompanionDevices(): Promise<CompanionDeviceInfo[]> {
    return invoke<CompanionDeviceInfo[]>("list_companion_devices");
  },

  updateCompanionDeviceRole(
    deviceId: string,
    role: DeviceRole
  ): Promise<CompanionDeviceInfo[]> {
    return invoke<CompanionDeviceInfo[]>("update_companion_device_role", {
      deviceId,
      role,
    });
  },

  revokeCompanionDevice(deviceId: string): Promise<CompanionDeviceInfo[]> {
    return invoke<CompanionDeviceInfo[]>("revoke_companion_device", {
      deviceId,
    });
  },

  decidePendingApproval(
    approvalId: string,
    allow: boolean
  ): Promise<AgentCenterSnapshot> {
    return invoke<AgentCenterSnapshot>("decide_pending_approval", {
      approvalId,
      allow,
    });
  },

  getAuditLogs(): Promise<AuditLogEntry[]> {
    return invoke<AuditLogEntry[]>("get_audit_logs");
  },

  getMacros(): Promise<MacroTileConfig[]> {
    return invoke<MacroTileConfig[]>("get_macros");
  },

  saveMacrosList(macros: MacroTileConfig[]): Promise<MacroTileConfig[]> {
    return invoke<MacroTileConfig[]>("save_macros_list", { macros });
  },

  runSafeMacro(
    macroId: string,
    workspacePath?: string,
    confirmed = false
  ): Promise<MacroExecResult> {
    return invoke<MacroExecResult>("run_safe_macro", {
      macroId,
      workspacePath: workspacePath ?? null,
      confirmed,
    });
  },

  addQaIssue(
    workspacePath: string,
    sessionId: string | null,
    title: string,
    severity: string,
    notes: string,
    linkTask = true
  ): Promise<AgentCenterSnapshot> {
    return invoke<AgentCenterSnapshot>("add_qa_issue_cmd", {
      workspacePath,
      sessionId,
      title,
      severity,
      notes,
      linkTask,
    });
  },

  getQaAttachmentDataUrl(attachmentId: string): Promise<string> {
    return invoke<string>("get_qa_attachment_data_url", { attachmentId });
  },

  quitApp(): Promise<void> {
    return invoke<void>("quit_app");
  },

  listRecentDownloads(limit = 6): Promise<import("../types/dock").DownloadEntry[]> {
    return invoke<import("../types/dock").DownloadEntry[]>("list_recent_downloads", { limit });
  },

  openFilePath(path: string): Promise<void> {
    return invoke<void>("open_file_path", { path });
  },

  openFileWithApp(exePath: string, filePath: string): Promise<void> {
    return invoke<void>("open_file_with_app", { exePath, filePath });
  },

  openFilesWithApp(exePath: string, filePaths: string[]): Promise<void> {
    return invoke<void>("open_files_with_app", { exePath, filePaths });
  },

  springLoadWindow(hwnd: number): Promise<boolean> {
    return invoke<boolean>("spring_load_window", { hwnd });
  },

  systemPowerAction(action: "lock" | "sleep" | "downloads"): Promise<void> {
    return invoke<void>("system_power_action", { action });
  },

  switchVirtualDesktop(action: "prev" | "next" | "new" | "overview"): Promise<void> {
    return invoke<void>("switch_virtual_desktop", { action });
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

  onVibeToggled(handler: () => void): Promise<UnlistenFn> {
    return listen<void>(EVENT_VIBE_TOGGLED, () => {
      handler();
    });
  },

  onEyedropperPreview(
    handler: (color: PickedColor) => void
  ): Promise<UnlistenFn> {
    return listen<PickedColor>(EVENT_EYEDROPPER_PREVIEW, (event) => {
      handler(event.payload);
    });
  },

  onNotesUpdated(handler: (notes: QuickNote[]) => void): Promise<UnlistenFn> {
    return listen<QuickNote[]>(EVENT_NOTES_UPDATED, (event) => {
      handler(event.payload);
    });
  },

  onSnippetsUpdated(
    handler: (snippets: PromptSnippet[]) => void
  ): Promise<UnlistenFn> {
    return listen<PromptSnippet[]>(EVENT_SNIPPETS_UPDATED, (event) => {
      handler(event.payload);
    });
  },

  onHooksUpdated(
    handler: (hooks: ProviderHookStatus[]) => void
  ): Promise<UnlistenFn> {
    return listen<ProviderHookStatus[]>(EVENT_HOOKS_UPDATED, (event) => {
      handler(event.payload);
    });
  },

  onCompanionUpdated(handler: () => void): Promise<UnlistenFn> {
    return listen<void>(EVENT_COMPANION_UPDATED, () => {
      handler();
    });
  },

  listWorkLayouts(): Promise<WorkLayoutFile> {
    return invoke<WorkLayoutFile>("list_work_layouts");
  },

  ensureResumeLayout(): Promise<WorkLayoutFile> {
    return invoke<WorkLayoutFile>("ensure_resume_layout");
  },

  stampResumeLayout(): Promise<WorkLayoutFile> {
    return invoke<WorkLayoutFile>("stamp_resume_layout");
  },

  saveWorkLayout(
    name: string,
    pins: PinInput[],
    slot?: number
  ): Promise<WorkLayoutFile> {
    return invoke<WorkLayoutFile>("save_work_layout", {
      name,
      pins,
      slot: slot ?? null,
    });
  },

  updateWorkLayout(id: string): Promise<WorkLayoutFile> {
    return invoke<WorkLayoutFile>("update_work_layout", { id });
  },

  renameWorkLayout(id: string, name: string): Promise<WorkLayoutFile> {
    return invoke<WorkLayoutFile>("rename_work_layout", { id, name });
  },

  deleteWorkLayout(id: string): Promise<WorkLayoutFile> {
    return invoke<WorkLayoutFile>("delete_work_layout", { id });
  },

  applyWorkLayout(id: string): Promise<LayoutApplyReport> {
    return invoke<LayoutApplyReport>("apply_work_layout", { id });
  },

  updateWorkLayoutProfile(
    id: string,
    patch: LayoutProfilePatch
  ): Promise<WorkLayoutFile> {
    return invoke<WorkLayoutFile>("update_work_layout_profile", { id, patch });
  },

  removeLayoutWindow(id: string, index: number): Promise<WorkLayoutFile> {
    return invoke<WorkLayoutFile>("remove_layout_window", { id, index });
  },

  setWorkLayoutFocus(id: string, index: number): Promise<WorkLayoutFile> {
    return invoke<WorkLayoutFile>("set_work_layout_focus", { id, index });
  },

  duplicateWorkLayout(id: string): Promise<WorkLayoutFile> {
    return invoke<WorkLayoutFile>("duplicate_work_layout", { id });
  },

  createTemplateWorkLayout(preset: string): Promise<WorkLayoutFile> {
    return invoke<WorkLayoutFile>("create_template_work_layout", { preset });
  },

  createProjectSpace(
    folderPath: string,
    customName?: string,
    autoResumeAgent?: string,
    slot?: number
  ): Promise<WorkLayoutFile> {
    return invoke<WorkLayoutFile>("create_project_space", {
      folderPath,
      customName: customName ?? null,
      autoResumeAgent: autoResumeAgent ?? null,
      slot: slot ?? null,
    });
  },

  getSpacesMeta(): Promise<SpaceLiveMeta[]> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve([]);
    }
    return invoke<SpaceLiveMeta[]>("get_spaces_meta");
  },

  acknowledgeSpaceDone(workspacePath: string): Promise<boolean> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve(false);
    }
    return invoke<boolean>("acknowledge_space_done", { workspacePath });
  },

  addLiveWindowToLayout(id: string, hwnd: number): Promise<WorkLayoutFile> {
    return invoke<WorkLayoutFile>("add_live_window_to_layout", { id, hwnd });
  },

  setWorkLayoutWindowMode(
    id: string,
    index: number,
    mode: "normal" | "maximized" | "minimized"
  ): Promise<WorkLayoutFile> {
    return invoke<WorkLayoutFile>("set_work_layout_window_mode", {
      id,
      index,
      mode,
    });
  },

  clearWorkLayoutWindows(id: string): Promise<WorkLayoutFile> {
    return invoke<WorkLayoutFile>("clear_work_layout_windows", { id });
  },

  workLayoutDrift(): Promise<boolean> {
    return invoke<boolean>("work_layout_drift");
  },

  layoutWindowPreviews(id: string): Promise<LayoutWindowPreview[]> {
    return invoke<LayoutWindowPreview[]>("layout_window_previews", { id });
  },

  pickLayoutPaths(kind: string): Promise<string[]> {
    return invoke<string[]>("pick_layout_paths", { kind });
  },

  addLayoutPins(
    id: string,
    kind: string,
    paths: string[]
  ): Promise<WorkLayoutFile> {
    return invoke<WorkLayoutFile>("add_layout_pins", { id, kind, paths });
  },

  removeLayoutPin(id: string, index: number): Promise<WorkLayoutFile> {
    return invoke<WorkLayoutFile>("remove_layout_pin", { id, index });
  },

  toggleLayoutOrbit(anchorX?: number, anchorY?: number): Promise<void> {
    return invoke<void>("toggle_layout_orbit", {
      anchorX: anchorX ?? null,
      anchorY: anchorY ?? null,
    });
  },

  setLayoutOrbitStudio(studio: boolean): Promise<void> {
    return invoke<void>("set_layout_orbit_studio", { studio });
  },

  layoutOrbitOrigin(): Promise<{ x: number; y: number }> {
    return invoke<{ x: number; y: number }>("layout_orbit_origin");
  },

  finishLayoutOrbit(): Promise<void> {
    return invoke<void>("finish_layout_orbit");
  },

  getWallpaperAccent(): Promise<WallpaperAccentInfo> {
    return invoke<WallpaperAccentInfo>("get_wallpaper_accent");
  },

  onLayoutOrbit(
    handler: (notice: { open: boolean; phase: string }) => void
  ): Promise<UnlistenFn> {
    return listen<{ open: boolean; phase: string }>(
      "dock://layout-orbit",
      (event) => {
        handler(event.payload);
      }
    );
  },

  localAiStatus(): Promise<LocalAiStatusSnapshot> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve({
        picocode: { online: false, detail: "browser preview", url: "http://127.0.0.1:8080/v1" },
        picovoice: { online: false, detail: "browser preview", url: "http://127.0.0.1:7880" },
        picodocs: { online: false, detail: "browser preview", url: "http://127.0.0.1:7890" },
      });
    }
    return invoke<LocalAiStatusSnapshot>("local_ai_status");
  },

  localAiQuickAssist(
    prompt: string,
    preset: string,
    context = "",
    history: Array<{ role: "user" | "assistant"; content: string }> = []
  ): Promise<QuickAssistResponse> {
    return invoke<QuickAssistResponse>("local_ai_quick_assist", {
      prompt,
      preset,
      context,
      history,
    });
  },

  localAiDocsSearch(query: string, topK = 5): Promise<DocsSearchHit[]> {
    return invoke<DocsSearchHit[]>("local_ai_docs_search", { query, topK });
  },

  localAiVoiceSpeak(
    text: string,
    voice = "tr-dfki",
    speed = 1.0
  ): Promise<VoiceSpeakResponse> {
    return invoke<VoiceSpeakResponse>("local_ai_voice_speak", {
      text,
      voice,
      speed,
    });
  },

  localAiVoiceTranscribe(
    filename: string,
    dataB64: string,
    language = "tr",
    summarize = false
  ): Promise<VoiceTranscribeResponse> {
    return invoke<VoiceTranscribeResponse>("local_ai_voice_transcribe", {
      filename,
      dataB64,
      language,
      summarize,
    });
  },

  localAiDocsUpload(filename: string, dataB64: string): Promise<DocsUploadResponse> {
    return invoke<DocsUploadResponse>("local_ai_docs_upload", { filename, dataB64 });
  },

  localAiDocsAnalyze(docId: number, mode = "brief"): Promise<QuickAssistResponse> {
    return invoke<QuickAssistResponse>("local_ai_docs_analyze", { docId, mode });
  },

  localAiDocsConvert(
    docId: number,
    format = "docx",
    aiSummary = ""
  ): Promise<DocsConvertResponse> {
    return invoke<DocsConvertResponse>("local_ai_docs_convert", {
      docId,
      format,
      aiSummary,
    });
  },

  localAiDocsList(): Promise<DocsLibraryItem[]> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve([]);
    }
    return invoke<DocsLibraryItem[]>("local_ai_docs_list");
  },

  localAiDocsDelete(docId: number): Promise<void> {
    return invoke<void>("local_ai_docs_delete", { docId });
  },

  localAiWarmup(
    service: "picocode" | "picodocs" | "picovoice" | "all" = "picocode"
  ): Promise<LocalAiStatusSnapshot> {
    return invoke<LocalAiStatusSnapshot>("local_ai_warmup", { service });
  },

  localAiChatStream(params: {
    requestId: string;
    threadId: string;
    msgId?: string;
    prompt: string;
    preset: string;
    context?: string;
    history?: Array<{ role: "user" | "assistant"; content: string }>;
    attachedDocName?: string | null;
  }): Promise<QuickAssistResponse> {
    return invoke<QuickAssistResponse>("local_ai_chat_stream", {
      requestId: params.requestId,
      threadId: params.threadId,
      msgId: params.msgId ?? null,
      prompt: params.prompt,
      preset: params.preset,
      context: params.context ?? "",
      history: params.history ?? [],
      attachedDocName: params.attachedDocName ?? null,
    });
  },

  localAiChatCancel(requestId: string): Promise<void> {
    return invoke<void>("local_ai_chat_cancel", { requestId });
  },

  localAiChatActiveStreams(): Promise<ActiveChatStreamSnapshot[]> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve([]);
    }
    return invoke<ActiveChatStreamSnapshot[]>("local_ai_chat_active_streams");
  },

  picoChatLoad(): Promise<unknown | null> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve(null);
    }
    return invoke<unknown | null>("pico_chat_load");
  },

  picoChatSave(payload: unknown): Promise<void> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve();
    }
    return invoke<void>("pico_chat_save", { payload });
  },

  onPicoChatsSynced(handler: () => void): Promise<UnlistenFn> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve(() => {});
    }
    return listen("pico://chats-synced", () => {
      handler();
    });
  },

  onPicoChatDelta(
    handler: (ev: ChatStreamDeltaEvent) => void
  ): Promise<UnlistenFn> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve(() => {});
    }
    return listen<ChatStreamDeltaEvent>("pico://chat-delta", (event) => {
      handler(event.payload);
    });
  },

  localAiModels(): Promise<InstalledLocalModel[]> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve([]);
    }
    return invoke<InstalledLocalModel[]>("local_ai_models");
  },

  localAiSwitchModel(modelId: string): Promise<LocalAiStatusSnapshot> {
    return invoke<LocalAiStatusSnapshot>("local_ai_switch_model", { modelId });
  },

  localAiControl(
    service: "picocode" | "picodocs" | "picovoice" | "all",
    action: "start" | "stop" | "restart"
  ): Promise<LocalAiStatusSnapshot> {
    return invoke<LocalAiStatusSnapshot>("local_ai_control", {
      service,
      action,
    });
  },

  localAiDesktopContext(): Promise<DesktopAiContext> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve({
        clipboardText: "",
        clipboardPreview: "",
        clipboardChars: 0,
        activeAppName: "",
        activeWindowTitle: "",
        workspacePath: "",
        projectName: "",
        gitBranch: null,
        gitDirty: 0,
        gitSummary: "",
        activePorts: [],
        agentSummary: "",
      });
    }
    return invoke<DesktopAiContext>("local_ai_desktop_context");
  },

  localAiEcosystemStatus(): Promise<EcosystemAppStatus[]> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve([]);
    }
    return invoke<EcosystemAppStatus[]>("local_ai_ecosystem_status");
  },

  localAiEcosystemControl(
    appId: string,
    action: "start" | "stop"
  ): Promise<EcosystemAppStatus[]> {
    return invoke<EcosystemAppStatus[]>("local_ai_ecosystem_control", {
      appId,
      action,
    });
  },

  localAiSetupStatus(): Promise<LocalAiSetupSnapshot> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve({
        activeBackend: "offline",
        activeUrl: "",
        activeModel: null,
        picocodeOnline: false,
        ollamaInstalled: false,
        ollamaOnline: false,
        ollamaModels: [],
        lmstudioOnline: false,
        lmstudioModels: [],
        wingetAvailable: false,
        gitAvailable: false,
        appsRoot: "",
      });
    }
    return invoke<LocalAiSetupSnapshot>("local_ai_setup_status");
  },

  localAiInstallTarget(target: string): Promise<string> {
    return invoke<string>("local_ai_install_target", { target });
  },

  localAiCancelInstall(): Promise<boolean> {
    return invoke<boolean>("local_ai_cancel_install");
  },

  syncExternalThemes(presetId: string): Promise<ThemeSyncReport> {
    return invoke<ThemeSyncReport>("sync_external_themes", { presetId });
  },

  listDockPlugins(): Promise<DockPluginState[]> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve([]);
    }
    return invoke<DockPluginState[]>("list_dock_plugins");
  },

  createSamplePlugin(template: "ollama-models" | "local-dev-ping"): Promise<DockPluginState[]> {
    return invoke<DockPluginState[]>("create_sample_plugin", { template });
  },

  deleteDockPlugin(pluginId: string): Promise<DockPluginState[]> {
    return invoke<DockPluginState[]>("delete_dock_plugin", { pluginId });
  },

  openPluginsFolder(): Promise<void> {
    return invoke<void>("open_plugins_folder");
  },

  detectNoteDestinations(): Promise<DetectedNoteDestinations> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve({
        obsidianVaults: [],
        defaultNotesDir: "",
        onenoteAvailable: false,
      });
    }
    return invoke<DetectedNoteDestinations>("detect_note_destinations");
  },

  synthesizeAndExportVoiceNote(params: {
    transcript: string;
    destination: "obsidian" | "markdown" | "onenote" | "dock";
    targetDir?: string;
    language?: string;
    addTasks?: boolean;
    alsoOnenote?: boolean;
    workspacePath?: string;
  }): Promise<SmartNoteExportResult> {
    return invoke<SmartNoteExportResult>("synthesize_and_export_voice_note", {
      transcript: params.transcript,
      destination: params.destination,
      targetDir: params.targetDir ?? null,
      language: params.language ?? "tr",
      addTasks: params.addTasks ?? true,
      alsoOnenote: params.alsoOnenote ?? false,
      workspacePath: params.workspacePath ?? null,
    });
  },

  onLocalAiInstallProgress(
    handler: (payload: LocalAiInstallProgress) => void
  ): Promise<UnlistenFn> {
    return listen<LocalAiInstallProgress>("pico://install-progress", (event) => {
      handler(event.payload);
    });
  },

  setAgentCenterDetached(detached: boolean): Promise<void> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve();
    }
    return invoke<void>("set_agent_center_detached", { detached });
  },

  getAutomationsSnapshot(): Promise<AutomationsSnapshot> {
    return invoke<AutomationsSnapshot>("get_automations_snapshot");
  },

  updateAutomationsConfig(config: AutomationsConfig): Promise<AutomationsSnapshot> {
    return invoke<AutomationsSnapshot>("update_automations_config", { config });
  },

  clearAutomationRuns(): Promise<AutomationsSnapshot> {
    return invoke<AutomationsSnapshot>("clear_automation_runs");
  },

  runMorningBriefNow(speakAloud?: boolean): Promise<AutomationRunLog> {
    return invoke<AutomationRunLog>("run_morning_brief_now", {
      speakAloud: speakAloud ?? null,
    });
  },

  runDocAnalysisFile(filePath: string): Promise<AutomationRunLog> {
    return invoke<AutomationRunLog>("run_doc_analysis_file", { filePath });
  },

  runVoiceToTasksFile(filePath: string): Promise<AutomationRunLog> {
    return invoke<AutomationRunLog>("run_voice_to_tasks_file", { filePath });
  },

  testHitlApprovalGate(title?: string, command?: string): Promise<AutomationRunLog> {
    return invoke<AutomationRunLog>("test_hitl_approval_gate", {
      title: title ?? null,
      command: command ?? null,
    });
  },

  openAutomationFolder(folderPath: string): Promise<void> {
    return invoke<void>("open_automation_folder", { folderPath });
  },

  onWorkLayout(handler: (notice: WorkLayoutNotice) => void): Promise<UnlistenFn> {
    return listen<WorkLayoutNotice>(EVENT_WORK_LAYOUT, (event) => {
      handler(event.payload);
    });
  },

  getPowerStatus(): Promise<PowerStatusSnapshot> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve({
        hasBattery: false,
        percent: null,
        isCharging: false,
        acOnline: true,
        remainingMinutes: null,
        designedCapacityMwh: null,
        fullChargedCapacityMwh: null,
        healthPercent: null,
        cycleCount: null,
        powerRateMw: null,
        voltageMv: null,
        powerProfile: "balanced",
        caffeineActive: false,
        caffeineMode: "off",
        caffeineRemainingSecs: null,
        nightLightEnabled: false,
        nightLightKelvin: 3800,
        chargeGuard80: false,
      });
    }
    return invoke<PowerStatusSnapshot>("get_power_status");
  },

  setPowerProfile(profile: "power_saver" | "balanced" | "high_performance"): Promise<PowerStatusSnapshot> {
    return invoke<PowerStatusSnapshot>("set_power_profile", { profile });
  },

  setCaffeine(enabled: boolean, durationMinutes?: number | null): Promise<PowerStatusSnapshot> {
    return invoke<PowerStatusSnapshot>("set_caffeine", {
      enabled,
      durationMinutes: durationMinutes ?? null,
    });
  },

  setNightLight(enabled: boolean, kelvin: number): Promise<PowerStatusSnapshot> {
    return invoke<PowerStatusSnapshot>("set_night_light", { enabled, kelvin });
  },

  setChargeGuard(enabled: boolean): Promise<PowerStatusSnapshot> {
    return invoke<PowerStatusSnapshot>("set_charge_guard", { enabled });
  },

  onPowerUpdated(handler: (snapshot: PowerStatusSnapshot) => void): Promise<UnlistenFn> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve(() => {});
    }
    return listen<PowerStatusSnapshot>("dock://power-updated", (event) => {
      handler(event.payload);
    });
  },

  getGlobalThemeStatus(): Promise<import("../types/dock").GlobalThemeStatus> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve({
        windowsDwmAvailable: false,
        wallpaperAvailable: false,
        windhawkDetected: false,
        detectedTerminals: [],
        detectedEditors: [],
        hasBackup: false,
        lastSyncedPreset: null,
        lastSyncedTargets: [],
      });
    }
    return invoke<import("../types/dock").GlobalThemeStatus>("get_global_theme_status");
  },

  syncGlobalThemes(
    presetId: string,
    options: {
      windowsAccent: boolean;
      wallpaper?: boolean;
      terminal: boolean;
      editors: boolean;
      windhawkBridge?: boolean;
      browser?: boolean;
      starship?: boolean;
    }
  ): Promise<{ presetId: string; schemeName: string; syncedApps: string[]; message: string }> {
    return invoke("sync_global_themes", {
      presetId,
      options: {
        windowsAccent: options.windowsAccent,
        wallpaper: Boolean(options.wallpaper),
        terminal: options.terminal,
        editors: options.editors,
        windhawkBridge: Boolean(options.windhawkBridge),
        browser: Boolean(options.browser),
        starship: Boolean(options.starship),
      },
    });
  },

  restoreGlobalThemes(): Promise<{
    presetId: string;
    schemeName: string;
    syncedApps: string[];
    message: string;
  }> {
    return invoke("restore_global_themes");
  },

  killProcessByExe(exeName: string): Promise<number> {
    return invoke<number>("kill_process_by_exe", { exeName });
  },

  listFolderEntries(
    folder: "downloads" | "desktop" | "documents" | "home" | string,
    limit = 20
  ): Promise<import("../types/dock").DownloadEntry[]> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve([]);
    }
    return invoke<import("../types/dock").DownloadEntry[]>("list_folder_entries", {
      folder,
      limit,
    });
  },

  revealFileInExplorer(path: string): Promise<void> {
    return invoke<void>("reveal_file_in_explorer", { path });
  },

  getClipboardHistory(): Promise<import("../types/dock").ClipboardSnapshot> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve({ items: [], paused: false });
    }
    return invoke<import("../types/dock").ClipboardSnapshot>("get_clipboard_history");
  },

  copyClipboardItem(id: string): Promise<import("../types/dock").ClipboardSnapshot> {
    return invoke<import("../types/dock").ClipboardSnapshot>("copy_clipboard_item", { id });
  },

  togglePinClipboardItem(id: string): Promise<import("../types/dock").ClipboardSnapshot> {
    return invoke<import("../types/dock").ClipboardSnapshot>("toggle_pin_clipboard_item", { id });
  },

  deleteClipboardItem(id: string): Promise<import("../types/dock").ClipboardSnapshot> {
    return invoke<import("../types/dock").ClipboardSnapshot>("delete_clipboard_item", { id });
  },

  clearClipboardHistory(includePinned = false): Promise<import("../types/dock").ClipboardSnapshot> {
    return invoke<import("../types/dock").ClipboardSnapshot>("clear_clipboard_history", {
      includePinned,
    });
  },

  setClipboardPaused(paused: boolean): Promise<import("../types/dock").ClipboardSnapshot> {
    return invoke<import("../types/dock").ClipboardSnapshot>("set_clipboard_paused", { paused });
  },

  onClipboardUpdated(
    handler: (snap: import("../types/dock").ClipboardSnapshot) => void
  ): Promise<UnlistenFn> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve(() => {});
    }
    return listen<import("../types/dock").ClipboardSnapshot>(
      "dock://clipboard-updated",
      (event) => handler(event.payload)
    );
  },

  tileActiveWindow(mode: import("../types/dock").WindowTileMode): Promise<boolean> {
    return invoke<boolean>("tile_active_window", { mode });
  },

  triggerScreenSnip(): Promise<void> {
    return invoke<void>("trigger_screen_snip");
  },

  listCommunityThemes(): Promise<import("../types/dock").CommunityThemeManifest[]> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve([]);
    }
    return invoke<import("../types/dock").CommunityThemeManifest[]>("list_community_themes");
  },

  importCommunityTheme(rawJson: string): Promise<import("../types/dock").CommunityThemeManifest> {
    return invoke<import("../types/dock").CommunityThemeManifest>("import_community_theme", {
      rawJson,
    });
  },

  deleteCommunityTheme(id: string): Promise<void> {
    return invoke<void>("delete_community_theme", { id });
  },

  openThemesFolder(): Promise<void> {
    return invoke<void>("open_themes_folder");
  },

  getDebloatStatus(): Promise<import("../types/dock").DebloatSnapshot> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve({
        tweaks: [],
        hasBackup: false,
        appliedCount: 0,
        totalCount: 0,
        message: null,
      });
    }
    return invoke<import("../types/dock").DebloatSnapshot>("get_debloat_status");
  },

  setDebloatTweak(id: string, enabled: boolean): Promise<import("../types/dock").DebloatSnapshot> {
    return invoke<import("../types/dock").DebloatSnapshot>("set_debloat_tweak", { id, enabled });
  },

  applyDevDebloatProfile(): Promise<import("../types/dock").DebloatSnapshot> {
    return invoke<import("../types/dock").DebloatSnapshot>("apply_dev_debloat_profile");
  },

  restoreAllDebloatDefaults(): Promise<import("../types/dock").DebloatSnapshot> {
    return invoke<import("../types/dock").DebloatSnapshot>("restore_all_debloat_defaults");
  },

  listDirectoryDetailed(
    path?: string | null,
    showHidden = false
  ): Promise<import("../types/dock").DirectoryListing> {
    return invoke<import("../types/dock").DirectoryListing>("list_directory_detailed", {
      path: path ?? null,
      showHidden,
    });
  },

  readFilePreview(path: string): Promise<import("../types/dock").FilePreviewResult> {
    return invoke<import("../types/dock").FilePreviewResult>("read_file_preview", { path });
  },

  createDirectoryAt(parent: string, name: string): Promise<string> {
    return invoke<string>("create_directory_at", { parent, name });
  },

  openPathDefault(path: string): Promise<void> {
    return invoke<void>("open_path_default", { path });
  },

  openPathInTool(
    path: string,
    tool: "terminal" | "code" | "cursor" | "explorer"
  ): Promise<void> {
    return invoke<void>("open_path_in_tool", { path, tool });
  },

  listInstalledApps(): Promise<import("../types/dock").InstalledAppEntry[]> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve([]);
    }
    return invoke<import("../types/dock").InstalledAppEntry[]>("list_installed_apps");
  },

  launchInstalledApp(path: string): Promise<void> {
    return invoke<void>("launch_installed_app", { path });
  },

  runPowerAction(action: "lock" | "sleep" | "restart" | "shutdown"): Promise<void> {
    return invoke<void>("run_power_action", { action });
  },

  activateVeliqOsMode(options?: {
    themeId?: string;
    hideDesktopIcons?: boolean;
    applyDebloat?: boolean;
  }): Promise<DockSettings> {
    return invoke<DockSettings>("activate_veliq_os_mode", {
      themeId: options?.themeId ?? null,
      hideDesktopIcons: options?.hideDesktopIcons ?? true,
      applyDebloat: options?.applyDebloat ?? true,
    });
  },

  restoreWindowsMode(): Promise<DockSettings> {
    return invoke<DockSettings>("restore_windows_mode");
  },

  openVeliqFilesWindow(path?: string | null): Promise<void> {
    return invoke<void>("open_veliq_files_window", { path: path ?? null });
  },

  renameEntry(path: string, newName: string): Promise<string> {
    return invoke<string>("rename_entry", { path, newName });
  },

  deleteToTrash(path: string): Promise<void> {
    return invoke<void>("delete_to_trash", { path });
  },

  copyOrMoveEntry(srcPath: string, destDir: string, isMove: boolean): Promise<string> {
    return invoke<string>("copy_or_move_entry", { srcPath, destDir, isMove });
  },

  getWindhawkStatus(): Promise<import("../types/dock").WindhawkEngineStatus> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve({
        installed: false,
        running: false,
        wingetAvailable: false,
        explorerStylerInstalled: false,
        startStylerInstalled: false,
        notifStylerInstalled: false,
        lastRegPath: null,
        exportDir: "",
      });
    }
    return invoke<import("../types/dock").WindhawkEngineStatus>("get_windhawk_status");
  },

  installWindhawk(): Promise<void> {
    return invoke<void>("install_windhawk");
  },

  openWindhawkMods(): Promise<void> {
    return invoke<void>("open_windhawk_mods");
  },

  applyWindhawkLiveTheme(presetId: string): Promise<string> {
    return invoke<string>("apply_windhawk_live_theme", { presetId });
  },

  getWorkspaceSnapshot(): Promise<import("../types/dock").WorkspaceSnapshot> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve({
        active: 1,
        counts: [0, 0, 0, 0, 0],
        autoTiling: false,
        gapPx: 10,
        activeBorder: true,
        sharpCorners: false,
        masterRatioPct: 55,
        monocle: false,
        floatingCount: 0,
        activeTitle: "",
      });
    }
    return invoke<import("../types/dock").WorkspaceSnapshot>("get_workspace_snapshot");
  },

  switchTilerWorkspace(workspace: number): Promise<import("../types/dock").WorkspaceSnapshot> {
    return invoke<import("../types/dock").WorkspaceSnapshot>("switch_tiler_workspace", { workspace });
  },

  moveActiveToWorkspace(workspace: number): Promise<import("../types/dock").WorkspaceSnapshot> {
    return invoke<import("../types/dock").WorkspaceSnapshot>("move_active_to_workspace", { workspace });
  },

  retileNow(): Promise<import("../types/dock").WorkspaceSnapshot> {
    return invoke<import("../types/dock").WorkspaceSnapshot>("retile_now");
  },

  toggleActiveFloat(): Promise<import("../types/dock").WorkspaceSnapshot> {
    return invoke<import("../types/dock").WorkspaceSnapshot>("toggle_active_float");
  },

  swapActiveMaster(): Promise<import("../types/dock").WorkspaceSnapshot> {
    return invoke<import("../types/dock").WorkspaceSnapshot>("swap_active_master");
  },

  toggleActiveMonocle(): Promise<import("../types/dock").WorkspaceSnapshot> {
    return invoke<import("../types/dock").WorkspaceSnapshot>("toggle_active_monocle");
  },

  adjustTilerRatio(delta: number): Promise<import("../types/dock").WorkspaceSnapshot> {
    return invoke<import("../types/dock").WorkspaceSnapshot>("adjust_tiler_ratio", { delta });
  },

  swapTilerDirection(direction: "left" | "right" | "up" | "down"): Promise<import("../types/dock").WorkspaceSnapshot> {
    return invoke<import("../types/dock").WorkspaceSnapshot>("swap_tiler_direction", { direction });
  },

  activatePureOmarchyPreset(themeId?: string | null): Promise<DockSettings> {
    return invoke<DockSettings>("activate_pure_omarchy_preset", { themeId: themeId ?? null });
  },

  listWebApps(): Promise<import("../types/dock").WebAppEntry[]> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve([]);
    }
    return invoke<import("../types/dock").WebAppEntry[]>("list_web_apps");
  },

  saveWebApp(name: string, url: string, category: string): Promise<import("../types/dock").WebAppEntry[]> {
    return invoke<import("../types/dock").WebAppEntry[]>("save_web_app", { name, url, category });
  },

  deleteWebApp(id: string): Promise<import("../types/dock").WebAppEntry[]> {
    return invoke<import("../types/dock").WebAppEntry[]>("delete_web_app", { id });
  },

  launchWebApp(url: string): Promise<void> {
    return invoke<void>("launch_web_app", { url });
  },

  emitSwayOsd(label: string, detail?: string | null, percent?: number | null): Promise<void> {
    return invoke<void>("emit_sway_osd", {
      label,
      detail: detail ?? null,
      percent: percent ?? null,
    });
  },

  getLastSwayOsd(): Promise<import("../types/dock").OsdNotice | null> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve(null);
    }
    return invoke<import("../types/dock").OsdNotice | null>("get_last_sway_osd");
  },

  listDevStackTools(): Promise<import("../types/dock").DevStackTool[]> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve([]);
    }
    return invoke<import("../types/dock").DevStackTool[]>("list_dev_stack_tools");
  },

  installDevStackTool(toolId: string): Promise<string> {
    return invoke<string>("install_dev_stack_tool", { toolId });
  },

  exportDotfilesJson(): Promise<string> {
    return invoke<string>("export_dotfiles_json");
  },

  importDotfilesJson(rawJson: string): Promise<[DockSettings, number]> {
    return invoke<[DockSettings, number]>("import_dotfiles_json", { rawJson });
  },

  onWorkspacesUpdated(
    handler: (snap: import("../types/dock").WorkspaceSnapshot) => void
  ): Promise<UnlistenFn> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve(() => {});
    }
    return listen<import("../types/dock").WorkspaceSnapshot>(
      "veliq://workspaces-updated",
      (event) => handler(event.payload)
    );
  },

  onOsdNotice(
    handler: (notice: import("../types/dock").OsdNotice) => void
  ): Promise<UnlistenFn> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve(() => {});
    }
    return listen<import("../types/dock").OsdNotice>("veliq://osd", (event) =>
      handler(event.payload)
    );
  },

  listDisplayMonitors(): Promise<import("../types/dock").DisplayMonitorInfo[]> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve([]);
    }
    return invoke<import("../types/dock").DisplayMonitorInfo[]>("list_display_monitors");
  },

  applyDisplayMode(
    deviceName: string,
    width: number,
    height: number,
    refreshHz: number,
    orientationDeg: number
  ): Promise<import("../types/dock").DisplayMonitorInfo> {
    return invoke<import("../types/dock").DisplayMonitorInfo>("apply_display_mode", {
      deviceName,
      width,
      height,
      refreshHz,
      orientationDeg,
    });
  },

  setDisplayTopology(
    mode: "internal" | "clone" | "extend" | "external"
  ): Promise<void> {
    return invoke<void>("set_display_topology", { mode });
  },

  setHibernateEnabled(enabled: boolean): Promise<PowerStatusSnapshot> {
    return invoke<PowerStatusSnapshot>("set_hibernate_enabled", { enabled });
  },

  hibernateNow(): Promise<void> {
    return invoke<void>("hibernate_now");
  },

  openScreensaverWindow(): Promise<void> {
    return invoke<void>("open_screensaver_window");
  },

  listAiCliTools(): Promise<import("../types/dock").AiCliTool[]> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve([]);
    }
    return invoke<import("../types/dock").AiCliTool[]>("list_ai_cli_tools");
  },

  installAiCliTool(id: string): Promise<string> {
    return invoke<string>("install_ai_cli_tool", { id });
  },

  launchAiDevLayout(
    projectPath: string,
    editor: "code" | "cursor" | "none",
    agentId: string,
    swarmPanes: number
  ): Promise<string> {
    return invoke<string>("launch_ai_dev_layout", {
      projectPath,
      editor,
      agentId,
      swarmPanes,
    });
  },

  captureFullscreenScreenshot(): Promise<import("../types/dock").CaptureResult> {
    return invoke<import("../types/dock").CaptureResult>("capture_fullscreen_screenshot");
  },

  ocrClipboardImage(): Promise<import("../types/dock").OcrResult> {
    return invoke<import("../types/dock").OcrResult>("ocr_clipboard_image");
  },

  toggleScreenRecording(): Promise<import("../types/dock").RecordingStatus> {
    return invoke<import("../types/dock").RecordingStatus>("toggle_screen_recording");
  },

  getScreenRecordingStatus(): Promise<import("../types/dock").RecordingStatus> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve({
        recording: false,
        ffmpegAvailable: false,
        outputPath: null,
        elapsedSecs: 0,
      });
    }
    return invoke<import("../types/dock").RecordingStatus>("get_screen_recording_status");
  },

  listSystemTrayApps(): Promise<import("../types/dock").TrayAppEntry[]> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return Promise.resolve([]);
    }
    return invoke<import("../types/dock").TrayAppEntry[]>("list_system_tray_apps");
  },

  activateTrayApp(exePath: string, hwnd?: number | null): Promise<void> {
    return invoke<void>("activate_tray_app", { exePath, hwnd: hwnd ?? null });
  },

  openWindowsTrayOverflow(): Promise<void> {
    return invoke<void>("open_windows_tray_overflow");
  },
};
