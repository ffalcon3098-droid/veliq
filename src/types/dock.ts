export interface WindowInfo {
  hwnd: number;
  pid: number;
  title: string;
  appKey: string;
  appName: string;
  exePath: string;
  isMinimized: boolean;
  isActive: boolean;
}

export interface AppGroup {
  appKey: string;
  appName: string;
  exePath: string;
  iconDataUrl: string | null;
  windows: WindowInfo[];
  isActive: boolean;
  isPinned: boolean;
}

export interface PinnedApp {
  appKey: string;
  appName: string;
  exePath: string;
}

export interface DockFolder {
  id: string;
  name: string;
  color?: string;
  appKeys: string[];
}

export type DockTheme =
  | "pixel-arcade"
  | "dot-matrix"
  | "nixie-tube"
  | "pastel-cloud"
  | "paper-craft"
  | "liquid-prism"
  | "mecha-hud"
  | "pastel-chalk"
  | "pixel-bit"
  | "split-islands"
  | "monolith-hud"
  | "kinetic-shelf"
  | "editorial-mono"
  | "aurora-glass"
  | "dark-glass"
  | "midnight-glass"
  | "ios-glass"
  | "light-glass"
  | "emerald-tint"
  | "solid-dark";
export type StudioSurface = "parchment" | "nocturne" | "aurora" | "timeline";
export type DockMode = "standard" | "replacement";
export type DockPosition = "bottom" | "top" | "left" | "right";
export type DockLayoutStyle = "pill" | "full-width";

export interface MonitorInfo {
  index: number;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  workX: number;
  workY: number;
  workWidth: number;
  workHeight: number;
  dpi: number;
  scaleFactor: number;
  isPrimary: boolean;
}

export interface TaskbarStateInfo {
  windowsTaskbarAutoHide: boolean;
  appbarRegistered: boolean;
}

export interface DockSnapshot {
  apps: AppGroup[];
  activeHwnd: number | null;
  compositionEnabled: boolean;
  isFullscreenHidden: boolean;
}

export type AppLanguage = "en" | "tr" | "es" | "de";
export type DockZone = "left" | "center" | "right";
export type DockModuleId =
  | "start"
  | "apps"
  | "agents"
  | "widgets"
  | "layouts"
  | "clock"
  | "settings";

export interface DockZoneLayout {
  left: DockModuleId[];
  center: DockModuleId[];
  right: DockModuleId[];
}

export type AppGroupingMode = "combined" | "split";

export interface ElementSurfaceStyle {
  radius: number;
  opacity: number;
  shadow: number;
}

export interface ElementAppearanceConfig {
  bar: ElementSurfaceStyle;
  menus: ElementSurfaceStyle;
  widgets: ElementSurfaceStyle;
}

export interface WallpaperAccentInfo {
  wallpaperPath: string;
  accentHex: string;
  palette: string[];
}

export interface DockSettings {
  iconSize: number;
  maxWidth: number;
  bottomMargin: number;
  monitorIndex: number;
  transparentMode: boolean;
  hideOnFullscreen: boolean;
  autoHide: boolean;
  mode: DockMode;
  position: DockPosition;
  layoutStyle: DockLayoutStyle;
  showStartButton: boolean;
  showTopBar?: boolean;
  showOnAllMonitors: boolean;
  reserveWorkspace: boolean;
  theme: DockTheme;
  studioSurface?: StudioSurface;
  language?: AppLanguage;
  dockLayout?: DockZoneLayout;
  appGrouping?: AppGroupingMode;
  accentColor?: string | null;
  matchWallpaperAccent?: boolean;
  reducedMotion?: boolean;
  elementAppearance?: ElementAppearanceConfig;
  startWithWindows: boolean;
  weatherCity: string;
  githubUsername: string;
  edgePanelSide: "right" | "left";
  edgePanelPinned: boolean;
  trackedGitRepo: string;
  trackedLogFile: string;
  vibePresetMinutes: number;
  vibeMinimizeDistractions: boolean;
  companionEnabled: boolean;
  companionLanAccess: boolean;
  companionPort: number;
  companionMdnsEnabled: boolean;
  companionAllowRemoteApprovals: boolean;
  companionOffload?: boolean;
  enabledWidgets: string[];
  pinnedApps: PinnedApp[];
  appFolders?: DockFolder[];
  activeKit?: WorkspaceKitId;
  industrialTargets?: IndustrialTargetDevice[];
  clientPitchMode?: boolean;
  mmoEventSchedule?: MmoEventPreset[];
  gameAutoSleep?: boolean;
  autoGameKitSwitch?: boolean;
  watchedGameExes?: string[];
  clipsFolder?: string;
  syncWindowsAccent?: boolean;
  syncWallpaperTheme?: boolean;
  syncTerminalTheme?: boolean;
  syncEditorTheme?: boolean;
  syncWindhawkBridge?: boolean;
  autoSyncGlobalTheme?: boolean;
  activeCommunityTheme?: string | null;
  globalTilingHotkeys?: boolean;
  showDesktopHud?: boolean;
  veliqOsMode?: boolean;
  interceptWinKey?: boolean;
  interceptWinE?: boolean;
  autoTiling?: boolean;
  tilingGapPx?: number;
  activeWindowBorder?: boolean;
  sharpWindowCorners?: boolean;
  minimalBarMode?: boolean;
  hideBottomDock?: boolean;
  syncBrowserTheme?: boolean;
  syncStarshipPrompt?: boolean;
}

export interface WorkspaceSnapshot {
  active: number;
  counts: number[];
  autoTiling: boolean;
  gapPx: number;
  activeBorder: boolean;
  sharpCorners: boolean;
  masterRatioPct: number;
  monocle: boolean;
  floatingCount: number;
  activeTitle: string;
}

export interface DevStackTool {
  id: string;
  name: string;
  wingetId: string;
  binary: string;
  category: string;
  description: string;
  installed: boolean;
}

export interface WebAppEntry {
  id: string;
  name: string;
  url: string;
  category: string;
  builtIn: boolean;
}

export interface OsdNotice {
  label: string;
  detail?: string;
  percent?: number | null;
}

export type WorkspaceKitId = "builder" | "industrial" | "gaming" | "hybrid";

export interface IndustrialTargetDevice {
  id: string;
  label: string;
  host: string;
  port?: number | null;
  protocol: "ping" | "modbus" | "s7" | "opcua" | "eip" | "mqtt" | "tcp" | string;
}

export interface NetworkAdapterInfo {
  name: string;
  description: string;
  ipv4: string;
  prefixLen: number;
  isEthernet: boolean;
}

export interface SerialPortInfo {
  port: string;
  devicePath: string;
}

export interface IndustrialDeviceStatus {
  id: string;
  label: string;
  host: string;
  port?: number | null;
  protocol: string;
  online: boolean;
  latencyMs?: number | null;
  detail: string;
  subnetMismatch?: boolean;
}

export interface IndustrialNetworkSnapshot {
  adapters: NetworkAdapterInfo[];
  serialPorts?: SerialPortInfo[];
  devices: IndustrialDeviceStatus[];
  onlineCount: number;
  totalCount: number;
  checkedAtMs: number;
}

export interface MmoEventPreset {
  id: string;
  name: string;
  times: string[];
  notifyMinutesBefore: number;
}

export interface WatchdogStatus {
  watchedHwnd: number | null;
  watchedTitle: string | null;
  state: "idle" | "alive" | "hung" | "closed" | "minimized" | string;
  gameAutoSleepActive: boolean;
  isFullscreen: boolean;
  checkedAtMs: number;
}

export interface WatchdogSnapshotResult {
  status: WatchdogStatus;
  imageDataUrl: string | null;
  frameHash?: number | null;
  frameChanged?: boolean | null;
  staticStreak?: number;
}

export interface AppAudioSession {
  pid: number;
  appName: string;
  volumePercent: number;
  muted: boolean;
  isActive: boolean;
}

export interface AudioMixerSnapshot {
  sessions: AppAudioSession[];
  micMuted: boolean;
  micAvailable: boolean;
  masterVolume: number;
  masterMuted: boolean;
}

export interface GamePingResult {
  host: string;
  resolvedIp: string | null;
  minMs: number | null;
  avgMs: number | null;
  maxMs: number | null;
  jitterMs: number | null;
  lossPercent: number;
  samples: Array<number | null>;
  detail: string;
}

export interface RecentClipItem {
  path: string;
  name: string;
  modifiedMs: number;
  sizeKb: number;
  thumbnailDataUrl: string | null;
}

export interface RecentClipsSnapshot {
  folder: string;
  items: RecentClipItem[];
}

export interface DevPortEntry {
  port: number;
  pid: number;
  processName: string;
  exePath: string | null;
  localUrl: string;
  lanUrl: string | null;
  killable: boolean;
}

export interface PortsSnapshot {
  ports: DevPortEntry[];
  lanIp: string | null;
}

export interface GitWorkspaceStatus {
  workspacePath: string;
  repoName: string;
  branch: string;
  dirtyCount: number;
  ahead: number;
  behind: number;
  lastCommit: string | null;
  isGitRepo: boolean;
}

export interface WeatherSnapshot {
  city: string;
  temperatureC: number;
  apparentC: number;
  windKmh: number;
  weatherCode: number;
  condition: string;
  status: string;
  errorMessage: string | null;
}

export interface GitHubEventItem {
  id: string;
  eventType: string;
  repoName: string;
  createdAt: string;
}

export interface GitHubWorkflowRun {
  id: number;
  repoName: string;
  name: string;
  status: string;
  conclusion: string | null;
  htmlUrl: string;
}

export interface GitHubSnapshot {
  username: string;
  hasToken: boolean;
  events: GitHubEventItem[];
  ciRuns?: GitHubWorkflowRun[];
  status: string;
  errorMessage: string | null;
}

export interface DockerContainerItem {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
  running: boolean;
}

export interface DockerSnapshot {
  available: boolean;
  runningCount: number;
  totalCount: number;
  containers: DockerContainerItem[];
}

export interface LogTailSnapshot {
  filePath: string;
  exists: boolean;
  errorCount: number;
  warnCount: number;
  lines: string[];
}

export interface PromptSnippet {
  id: string;
  title: string;
  category: string;
  body: string;
}

export interface PickedColor {
  hex: string;
  rgb: string;
  tailwind: string;
  ral?: string;
  ralAlternatives?: string[];
  r: number;
  g: number;
  b: number;
}

export interface SystemMetrics {
  cpuPercent: number;
  ramUsedGb: number;
  ramTotalGb: number;
  ramPercent: number;
  gpuPercent?: number | null;
  gpuVramUsedGb?: number | null;
  gpuVramTotalGb?: number | null;
  gpuName?: string | null;
  batteryPercent: number | null;
  isCharging: boolean;
  isLaptop: boolean;
  wifiConnected: boolean;
  wifiSsid?: string | null;
  bluetoothEnabled: boolean;
  volumePercent?: number;
  isMuted?: boolean;
  brightnessPercent?: number;
  brightnessSupported?: boolean;
}

export interface QuickControlsState {
  volumePercent: number;
  isMuted: boolean;
  brightnessPercent: number;
  brightnessSupported: boolean;
  wifiConnected: boolean;
  wifiSsid?: string | null;
  bluetoothEnabled: boolean;
  isLaptop: boolean;
  batteryPercent: number | null;
  isCharging: boolean;
}

export interface WifiNetworkInfo {
  ssid: string;
  signalPercent: number;
  security: string;
  secured: boolean;
  band: string;
  channel?: number | null;
  isSaved: boolean;
  isConnected: boolean;
}

export interface WifiDetailsSnapshot {
  adapterPresent: boolean;
  radioOn: boolean;
  connected: boolean;
  ssid?: string | null;
  bssid?: string | null;
  signalPercent?: number | null;
  band?: string | null;
  channel?: number | null;
  rxMbps?: number | null;
  txMbps?: number | null;
  ipv4?: string | null;
  statusNote?: string | null;
  networks: WifiNetworkInfo[];
}

export interface BluetoothDeviceInfo {
  name: string;
  address: string;
  category: string;
  isConnected: boolean;
  isPaired: boolean;
  isRemembered: boolean;
}

export interface BluetoothDetailsSnapshot {
  radioPresent: boolean;
  radioOn: boolean;
  radioName?: string | null;
  statusNote?: string | null;
  devices: BluetoothDeviceInfo[];
}

export interface TopProcessUsage {
  name: string;
  exeName?: string;
  pidCount: number;
  cpuPercent: number;
  ramMb: number;
  ramPercent: number;
  killable?: boolean;
}

export interface SystemProcessDetails {
  cpuPercent: number;
  ramUsedGb: number;
  ramTotalGb: number;
  ramPercent: number;
  logicalCores: number;
  totalProcesses?: number;
  uptimeSecs?: number;
  topCpu: TopProcessUsage[];
  topRam: TopProcessUsage[];
}

export interface MediaSnapshot {
  active: boolean;
  title: string;
  artist: string;
  album?: string;
  sourceApp?: string;
  playing: boolean;
  positionSecs?: number;
  durationSecs?: number;
  canSeek?: boolean;
  thumbnailDataUrl?: string | null;
}

export interface WidgetTelemetrySnapshot {
  system: SystemMetrics;
  weather: WeatherSnapshot;
  github: GitHubSnapshot;
  ports: PortsSnapshot;
  git: GitWorkspaceStatus | null;
  docker: DockerSnapshot;
  logs: LogTailSnapshot;
  media?: MediaSnapshot;
}

export interface QuickNote {
  id: string;
  text: string;
  body?: string;
  done: boolean;
  pinned?: boolean;
  kind?: "todo" | "note";
  createdAt: number;
  layoutId?: string;
  dueDate?: string;
}

export interface DownloadEntry {
  name: string;
  path: string;
  ext: string;
  sizeBytes: number;
  modifiedMs: number;
  isDir: boolean;
}

export interface WorkLayoutNotice {
  activeId: string;
  name: string;
  color?: string;
  icon?: string;
  noteIds: string[];
}

export interface LayoutWindow {
  exePath: string;
  title: string;
  appName: string;
  x: number;
  y: number;
  width: number;
  height: number;
  minimized: boolean;
  maximized: boolean;
  showCmd?: number;
  placementFlags?: number;
  minX?: number;
  minY?: number;
  visualX?: number;
  visualY?: number;
  visualWidth?: number;
  visualHeight?: number;
}

export interface LayoutPin {
  kind: "exe" | "file" | "folder" | "site" | string;
  path: string;
  label: string;
}

export interface PinInput {
  kind: string;
  path: string;
}

export interface WorkLayout {
  id: string;
  slot?: number | null;
  name: string;
  color: string;
  icon: string;
  updatedAt: number;
  position: string;
  layoutStyle: string;
  edgePanelSide: string;
  theme?: DockTheme | string | null;
  enabledWidgets?: string[] | null;
  kitOverride?: WorkspaceKitId | string | null;
  switchMode: "keep" | "minimize_others" | string;
  trackedGitRepo?: string | null;
  autoVibe: boolean;
  autoResumeAgent?: "terminal" | "claude" | "codex" | string | null;
  spaceMeta?: Record<string, string>;
  appFolders?: DockFolder[] | null;
  pinnedApps: PinnedApp[];
  noteIds: string[];
  focusLabel: string;
  focusExe: string;
  focusTitle: string;
  windows: LayoutWindow[];
  pins: LayoutPin[];
}

export interface WorkLayoutFile {
  activeId: string;
  layouts: WorkLayout[];
}

export interface LayoutProfilePatch {
  name?: string;
  color?: string;
  icon?: string;
  position?: string;
  theme?: string;
  enabledWidgets?: string[];
  kitOverride?: WorkspaceKitId | "";
  switchMode?: string;
  trackedGitRepo?: string;
  autoVibe?: boolean;
  autoResumeAgent?: string;
}

export type SpaceRollupStatus =
  | "needs_approval"
  | "error"
  | "working"
  | "done"
  | "idle";

export interface SpaceLiveMeta {
  layoutId: string;
  workspacePath: string;
  gitBranch?: string | null;
  gitDirty: number;
  ports: number[];
  agentCount: number;
  rollupStatus: SpaceRollupStatus;
  waitingCount: number;
  workingCount: number;
  doneCount: number;
  customMeta: Record<string, string>;
}

export interface LayoutApplyReport {
  file: WorkLayoutFile;
  placed: number;
  missing: number;
  launched: number;
  opened: number;
  minimized: number;
  focusLabel: string;
}

export interface LayoutWindowPreview {
  appName: string;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  minimized: boolean;
  focused: boolean;
  image: string;
}

export type ActivePopover =
  | "agents"
  | "pico_ai"
  | "pico_voice"
  | "pico_docs"
  | "vibe"
  | "ports"
  | "git"
  | "snippets"
  | "eyedropper"
  | "logs"
  | "docker"
  | "hub"
  | "controls"
  | "power"
  | "monitors"
  | "audio"
  | "tray"
  | "clipboard"
  | "downloads"
  | "workspaces"
  | "media"
  | "system"
  | "sys_hover_cpu"
  | "sys_hover_ram"
  | "weather"
  | "github"
  | "calendar"
  | "notes"
  | "pomodoro"
  | "ind_net"
  | "ind_calc"
  | "mmo_events"
  | "os_themes"
  | null;

export type AgentStatus =
  | "working"
  | "needs_approval"
  | "done"
  | "error"
  | "idle"
  | "disconnected";

export type StatusConfidence = "confirmed" | "inferred";

export interface ProviderCapabilities {
  sessionDiscovery: boolean;
  activityTracking: boolean;
  toolEvents: boolean;
  approvalDetection: boolean;
  remoteApproval: boolean;
  completionDetection: boolean;
  errorReporting: boolean;
  projectIdentification: boolean;
  taskSubmission: boolean;
  cancellation: boolean;
  focusDesktopApp: boolean;
  mechanism: string;
}

export interface PendingApprovalItem {
  id: string;
  sessionId: string;
  provider: string;
  projectId?: string | null;
  projectName?: string | null;
  workspacePath?: string | null;
  toolName: string;
  summary: string;
  canRemoteDecide: boolean;
  createdAt: string;
}

export type DeviceRole =
  | "read_only"
  | "qa_writer"
  | "macro_runner"
  | "approver";

export interface CompanionDeviceInfo {
  id: string;
  name: string;
  deviceType: string;
  role: DeviceRole;
  createdAt: string;
  lastSeenAt: string;
  revoked: boolean;
}

export interface QaIssueItem {
  id: string;
  projectId: string;
  projectName?: string | null;
  sessionId?: string | null;
  title: string;
  severity: string;
  notes: string;
  attachmentId?: string | null;
  annotationsJson?: string | null;
  taskId?: string | null;
  createdAt: string;
}

export interface AuditLogEntry {
  id: number;
  timestamp: string;
  actor: string;
  deviceId?: string | null;
  action: string;
  workspacePath?: string | null;
  outcome: string;
}

export type SafeMacroKind =
  | "run_tests"
  | "build_project"
  | "git_status"
  | "git_wip_checkpoint"
  | "focus_project"
  | "view_latest_error"
  | "start_focus_timer"
  | "stop_focus_timer"
  | "capture_bug_report"
  | "refresh_agent_status";

export interface MacroTileConfig {
  id: string;
  label: string;
  kind: SafeMacroKind;
  workspacePath?: string | null;
  requiresConfirm: boolean;
  sortOrder: number;
}

export interface MacroExecResult {
  macroId: string;
  ok: boolean;
  summary: string;
  outputTail: string;
}

export interface FirewallStatus {
  rulePresent: boolean;
  port: number;
  setupHint: string;
}

export interface CompanionHostStatus {
  enabled: boolean;
  running: boolean;
  bindUrl?: string | null;
  lanIp?: string | null;
  port: number;
  certFingerprint?: string | null;
  mdnsActive: boolean;
  firewall?: FirewallStatus;
  lastError?: string | null;
  activeDeviceCount?: number;
}

export interface PairingSessionInfo {
  pairCode: string;
  joinUrl: string;
  qrSvg: string;
  certFingerprint: string;
  expiresInSecs: number;
}

export interface PendingPairRequest {
  reqId: string;
  deviceName: string;
  deviceType: string;
  requestedRole: DeviceRole;
  expiresEpoch: number;
}

export interface AgentSession {
  id: string;
  provider: string;
  projectId?: string | null;
  projectName?: string | null;
  workspacePath?: string | null;
  status: AgentStatus;
  statusConfidence: StatusConfidence;
  currentTask?: string | null;
  startedAt: string;
  lastEventAt: string;
  capabilities?: ProviderCapabilities;
}

export interface AgentProject {
  id: string;
  name: string;
  workspacePath: string;
  lastActiveAt: string;
}

export interface AgentTask {
  id: string;
  projectId: string;
  title: string;
  done: boolean;
  sourceProvider?: string | null;
  createdAt: string;
  completedAt?: string | null;
}

export interface AgentAnalyticsSummary {
  workingCount: number;
  needsApprovalCount: number;
  doneCount: number;
  errorCount: number;
  idleCount: number;
  userFocusSecondsToday: number;
  agentWorkSecondsToday: number;
}

export interface ProviderHookStatus {
  provider: string;
  displayName: string;
  configPath: string;
  configExists: boolean;
  installed: boolean;
  supportsApproval: boolean;
  notes: string;
  capabilities?: ProviderCapabilities;
}

export interface AgentCenterSnapshot {
  sessions: AgentSession[];
  projects: AgentProject[];
  tasks: AgentTask[];
  analytics: AgentAnalyticsSummary;
  pendingApprovals?: PendingApprovalItem[];
  qaIssues?: QaIssueItem[];
}

export interface PanelState {
  kind:
    | "none"
    | "settings"
    | "command-palette"
    | "cheat-sheet"
    | "os-launcher"
    | "veliq-files"
    | "popover"
    | "context"
    | "app-tooltip"
    | "app-preview"
    | "start"
    | "dock-menu"
    | "layouts"
    | "folder";
  popoverId: ActivePopover | "search" | (string & {});
  contextAppKey: string | null;
  sourceLabel: string;
}

export interface ActivationResult {
  success: boolean;
  restored: boolean;
  foregroundGranted: boolean;
  message: string;
}

export type PowerProfileId = "power_saver" | "balanced" | "high_performance";

export interface PowerStatusSnapshot {
  hasBattery: boolean;
  percent: number | null;
  isCharging: boolean;
  acOnline: boolean;
  remainingMinutes: number | null;
  designedCapacityMwh: number | null;
  fullChargedCapacityMwh: number | null;
  healthPercent: number | null;
  cycleCount: number | null;
  powerRateMw: number | null;
  voltageMv: number | null;
  powerProfile: PowerProfileId | string;
  caffeineActive: boolean;
  caffeineMode: "off" | "indefinite" | "timed" | string;
  caffeineRemainingSecs: number | null;
  nightLightEnabled: boolean;
  nightLightKelvin: number;
  chargeGuard80: boolean;
  hibernateEnabled?: boolean;
}

export interface ClipboardEntry {
  id: string;
  text: string;
  preview: string;
  charCount: number;
  lineCount: number;
  pinned: boolean;
  capturedAtMs: number;
  kind: "url" | "color" | "code" | "text" | string;
}

export interface ClipboardSnapshot {
  items: ClipboardEntry[];
  paused: boolean;
}

export type WindowTileMode =
  | "left"
  | "right"
  | "top"
  | "bottom"
  | "top_left"
  | "top_right"
  | "bottom_left"
  | "bottom_right"
  | "center"
  | "maximize"
  | "next_monitor";

export interface GlobalThemeStatus {
  windowsDwmAvailable: boolean;
  wallpaperAvailable: boolean;
  windhawkDetected?: boolean;
  detectedTerminals: string[];
  detectedEditors: string[];
  hasBackup: boolean;
  lastSyncedPreset: string | null;
  lastSyncedTargets: string[];
}

export interface CommunityThemeTokens {
  barBg: string;
  surfaceBg: string;
  surfaceElevated: string;
  border: string;
  text: string;
  textMuted: string;
  accent: string;
  clockColor: string;
  barRadius: number;
  surfaceRadius: number;
  topbarRadius: number;
}

export interface CommunityThemeManifest {
  id: string;
  name: string;
  author: string;
  version: string;
  badge: string;
  tagline: string;
  builtIn: boolean;
  swatches: [string, string, string];
  dwmRgb: [number, number, number];
  tokens: CommunityThemeTokens;
  bgHex: string;
  bgElevatedHex: string;
  borderHex: string;
  fgHex: string;
  accentHex: string;
  accentFgHex: string;
  wallpaperStyle?: string | null;
  wallpaperImage?: string | null;
}

export interface DebloatTweakItem {
  id: string;
  title: string;
  trTitle: string;
  description: string;
  trDescription: string;
  category: string;
  enabled: boolean;
}

export interface DebloatSnapshot {
  tweaks: DebloatTweakItem[];
  hasBackup: boolean;
  appliedCount: number;
  totalCount: number;
  message: string | null;
}

export interface QuickPlace {
  id: string;
  label: string;
  path: string;
}

export interface DriveInfo {
  letter: string;
  path: string;
  freeGb: number;
  totalGb: number;
}

export interface BreadcrumbPart {
  label: string;
  path: string;
}

export interface FileEntry {
  name: string;
  path: string;
  isDir: boolean;
  sizeBytes: number;
  modifiedMs: number;
  ext: string;
  hidden: boolean;
}

export interface DirectoryListing {
  currentPath: string;
  parentPath: string | null;
  breadcrumbs: BreadcrumbPart[];
  quickPlaces: QuickPlace[];
  drives: DriveInfo[];
  entries: FileEntry[];
  totalDirs: number;
  totalFiles: number;
}

export interface FilePreviewResult {
  path: string;
  name: string;
  kind: "text" | "image" | "binary" | "dir" | string;
  sizeBytes: number;
  ext: string;
  textContent: string | null;
  imageDataUrl: string | null;
  imageWidth?: number | null;
  imageHeight?: number | null;
  lineCount?: number | null;
  language?: string | null;
  dirSubdirs?: number | null;
  dirFiles?: number | null;
  dirSample?: string[];
  truncated: boolean;
}

export interface InstalledAppEntry {
  id: string;
  name: string;
  path: string;
  category: "dev" | "browser" | "media" | "system" | "app" | string;
  iconDataUrl?: string | null;
}

export interface WindhawkEngineStatus {
  installed: boolean;
  running: boolean;
  wingetAvailable: boolean;
  explorerStylerInstalled: boolean;
  startStylerInstalled: boolean;
  notifStylerInstalled: boolean;
  lastRegPath: string | null;
  exportDir: string;
}

export interface DisplayModeOption {
  width: number;
  height: number;
  refreshRates: number[];
}

export interface DisplayMonitorInfo {
  deviceName: string;
  friendlyName: string;
  adapterName: string;
  isPrimary: boolean;
  width: number;
  height: number;
  refreshHz: number;
  orientationDeg: number;
  posX: number;
  posY: number;
  modes: DisplayModeOption[];
}

export interface AiCliTool {
  id: string;
  name: string;
  description: string;
  binary: string;
  installHint: string;
  installed: boolean;
}

export interface CaptureResult {
  path: string;
  width: number;
  height: number;
  copiedToClipboard: boolean;
}

export interface OcrResult {
  text: string;
  charCount: number;
  lineCount: number;
}

export interface RecordingStatus {
  recording: boolean;
  ffmpegAvailable: boolean;
  outputPath: string | null;
  elapsedSecs: number;
}

export interface TrayAppEntry {
  id: string;
  name: string;
  tooltip: string;
  exeName: string;
  exePath: string;
  pid: number;
  hwnd: number | null;
  iconDataUrl: string | null;
  isPromoted: boolean;
  killable: boolean;
}
