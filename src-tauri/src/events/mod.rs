use crate::agents::{AgentCenterSnapshot, ProviderHookStatus};
use crate::dock::controller::PanelState;
use crate::settings::DockSettings;
use crate::widgets::eyedropper::PickedColor;
use crate::widgets::notes::QuickNote;
use crate::widgets::snippets::PromptSnippet;
use crate::widgets::WidgetTelemetrySnapshot;
use crate::windows::DockSnapshot;
use tauri::{AppHandle, Emitter};
use tracing::warn;

pub const EVENT_WINDOWS_UPDATED: &str = "dock://windows-updated";
pub const EVENT_SETTINGS_UPDATED: &str = "dock://settings-updated";
pub const EVENT_WIDGETS_UPDATED: &str = "dock://widgets-updated";
pub const EVENT_PANEL_CHANGED: &str = "dock://panel-changed";
pub const EVENT_AGENTS_UPDATED: &str = "dock://agents-updated";
pub const EVENT_VIBE_TOGGLED: &str = "dock://toggle-vibe";
pub const EVENT_EYEDROPPER_PREVIEW: &str = "dock://eyedropper-preview";
pub const EVENT_NOTES_UPDATED: &str = "dock://notes-updated";
pub const EVENT_SNIPPETS_UPDATED: &str = "dock://snippets-updated";
pub const EVENT_HOOKS_UPDATED: &str = "dock://hooks-updated";
pub const EVENT_WORK_LAYOUT: &str = "dock://work-layout";
pub const EVENT_LAYOUT_ORBIT: &str = "dock://layout-orbit";

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutOrbitNotice {
    pub open: bool,
    pub phase: String,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkLayoutNotice {
    pub active_id: String,
    pub name: String,
    pub color: String,
    pub icon: String,
    pub note_ids: Vec<String>,
}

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

pub fn emit_vibe_toggled(app: &AppHandle) {
    if let Err(err) = app.emit(EVENT_VIBE_TOGGLED, ()) {
        warn!(error = %err, "Failed to emit dock://toggle-vibe");
    }
}

pub fn emit_eyedropper_preview(app: &AppHandle, color: &PickedColor) {
    if let Err(err) = app.emit(EVENT_EYEDROPPER_PREVIEW, color) {
        warn!(error = %err, "Failed to emit dock://eyedropper-preview");
    }
}

pub fn emit_notes_updated(app: &AppHandle, notes: &[QuickNote]) {
    if let Err(err) = app.emit(EVENT_NOTES_UPDATED, notes) {
        warn!(error = %err, "Failed to emit dock://notes-updated");
    }
}

pub fn emit_snippets_updated(app: &AppHandle, snippets: &[PromptSnippet]) {
    if let Err(err) = app.emit(EVENT_SNIPPETS_UPDATED, snippets) {
        warn!(error = %err, "Failed to emit dock://snippets-updated");
    }
}

pub fn emit_hooks_updated(app: &AppHandle, hooks: &[ProviderHookStatus]) {
    if let Err(err) = app.emit(EVENT_HOOKS_UPDATED, hooks) {
        warn!(error = %err, "Failed to emit dock://hooks-updated");
    }
}

pub fn emit_work_layout(app: &AppHandle, notice: &WorkLayoutNotice) {
    if let Err(err) = app.emit(EVENT_WORK_LAYOUT, notice) {
        warn!(error = %err, "Failed to emit dock://work-layout");
    }
}

pub fn emit_layout_orbit(app: &AppHandle, notice: &LayoutOrbitNotice) {
    if let Err(err) = app.emit(EVENT_LAYOUT_ORBIT, notice) {
        warn!(error = %err, "Failed to emit dock://layout-orbit");
    }
}
