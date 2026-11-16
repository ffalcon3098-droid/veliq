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

export type DockTheme =
  | "dark-glass"
  | "midnight-glass"
  | "ios-glass"
  | "light-glass"
  | "emerald-tint"
  | "solid-dark";
export type DockMode = "standard" | "replacement";
export type DockPosition = "bottom" | "top";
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
  showOnAllMonitors: boolean;
  reserveWorkspace: boolean;
  theme: DockTheme;
  startWithWindows: boolean;
  weatherCity: string;
  githubUsername: string;
  enabledWidgets: string[];
  pinnedApps: PinnedApp[];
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

export interface GitHubSnapshot {
  username: string;
  hasToken: boolean;
  events: GitHubEventItem[];
  status: string;
  errorMessage: string | null;
}

export interface SystemMetrics {
  cpuPercent: number;
  ramUsedGb: number;
  ramTotalGb: number;
  ramPercent: number;
  batteryPercent: number | null;
  isCharging: boolean;
}

export interface WidgetTelemetrySnapshot {
  system: SystemMetrics;
  weather: WeatherSnapshot;
  github: GitHubSnapshot;
}

export interface QuickNote {
  id: string;
  text: string;
  done: boolean;
  createdAt: number;
}

export type ActivePopover =
  | "agents"
  | "system"
  | "weather"
  | "github"
  | "calendar"
  | "notes"
  | "pomodoro"
  | null;

export type AgentStatus =
  | "working"
  | "needs_approval"
  | "done"
  | "error"
  | "idle"
  | "disconnected";

export type StatusConfidence = "confirmed" | "inferred";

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
}

export interface AgentCenterSnapshot {
  sessions: AgentSession[];
  projects: AgentProject[];
  tasks: AgentTask[];
  analytics: AgentAnalyticsSummary;
}

export interface PanelState {
  kind: "none" | "settings" | "popover" | "context";
  popoverId: ActivePopover;
  contextAppKey: string | null;
  sourceLabel: string;
}

export interface ActivationResult {
  success: boolean;
  restored: boolean;
  foregroundGranted: boolean;
  message: string;
}
