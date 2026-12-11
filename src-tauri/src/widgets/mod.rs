pub mod ai_cli;
pub mod audio_mixer;
pub mod capture;
pub mod clipboard;
pub mod clips;
pub mod connectivity;
pub mod debloat;
pub mod displays;
pub mod docker;
pub mod eyedropper;
pub mod files;
pub mod gaming;
pub mod git;
pub mod industrial;
pub mod logs;
pub mod media;
pub mod notes;
pub mod os_shell;
pub mod ports;
pub mod power;
pub mod snippets;
pub mod system;
pub mod tray;

use crate::integrations::github::GitHubSnapshot;
use crate::integrations::weather::WeatherSnapshot;
use docker::DockerSnapshot;
use git::GitWorkspaceStatus;
use logs::LogTailSnapshot;
use media::MediaSnapshot;
use ports::PortsSnapshot;
use serde::Serialize;
use system::SystemMetrics;

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WidgetTelemetrySnapshot {
    pub system: SystemMetrics,
    pub weather: WeatherSnapshot,
    pub github: GitHubSnapshot,
    pub ports: PortsSnapshot,
    pub git: Option<GitWorkspaceStatus>,
    pub docker: DockerSnapshot,
    pub logs: LogTailSnapshot,
    pub media: MediaSnapshot,
}
