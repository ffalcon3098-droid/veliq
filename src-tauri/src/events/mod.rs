use crate::agents::AgentCenterSnapshot;
use crate::dock::controller::PanelState;
use crate::settings::DockSettings;
use crate::widgets::WidgetTelemetrySnapshot;
use crate::windows::DockSnapshot;
use tauri::{AppHandle, Emitter};
use tracing::warn;

pub const EVENT_WINDOWS_UPDATED: &str = "dock://windows-updated";
pub const EVENT_SETTINGS_UPDATED: &str = "dock://settings-updated";
pub const EVENT_WIDGETS_UPDATED: &str = "dock://widgets-updated";
pub const EVENT_PANEL_CHANGED: &str = "dock://panel-changed";
pub const EVENT_AGENTS_UPDATED: &str = "dock://agents-updated";

pub fn emit_windows_updated(app: &AppHandle, snapshot: &DockSnapshot) {
    if let Err(err) = app.emit(EVENT_WINDOWS_UPDATED, snapshot) {
        warn!(error = %err, "Failed to emit dock://windows-updated");
    }
}

pub fn emit_settings_updated(app: &AppHandle, settings: &DockSettings) {
    if let Err(err) = app.emit(EVENT_SETTINGS_UPDATED, settings) {
        warn!(error = %err, "Failed to emit dock://settings-updated");
    }
}

pub fn emit_widgets_updated(app: &AppHandle, telemetry: &WidgetTelemetrySnapshot) {
    if let Err(err) = app.emit(EVENT_WIDGETS_UPDATED, telemetry) {
        warn!(error = %err, "Failed to emit dock://widgets-updated");
    }
}

pub fn emit_panel_changed(app: &AppHandle, panel: &PanelState) {
    if let Err(err) = app.emit(EVENT_PANEL_CHANGED, panel) {
        warn!(error = %err, "Failed to emit dock://panel-changed");
    }
}

pub fn emit_agents_updated(app: &AppHandle, snapshot: &AgentCenterSnapshot) {
    if let Err(err) = app.emit(EVENT_AGENTS_UPDATED, snapshot) {
        warn!(error = %err, "Failed to emit dock://agents-updated");
    }
}
