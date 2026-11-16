pub mod notes;
pub mod system;

use crate::integrations::github::GitHubSnapshot;
use crate::integrations::weather::WeatherSnapshot;
use serde::Serialize;
use system::SystemMetrics;

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WidgetTelemetrySnapshot {
    pub system: SystemMetrics,
    pub weather: WeatherSnapshot,
    pub github: GitHubSnapshot,
}
