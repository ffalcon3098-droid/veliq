use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tracing::warn;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickNote {
    pub id: String,
    pub text: String,
    #[serde(default)]
    pub body: String,
    pub done: bool,
    #[serde(default)]
    pub pinned: bool,
    /// "todo" or "note". Older files omit this and stay todos.
    #[serde(default = "default_note_kind")]
    pub kind: String,
    pub created_at: u64,
    /// Work layout that owns this note. Empty notes stay visible on every saved desk that listed them.
    #[serde(default)]
    pub layout_id: String,
    /// Optional calendar due date in YYYY-MM-DD format.
    #[serde(default)]
    pub due_date: Option<String>,
}

pub fn assign_notes_to_layout(app_data_dir: &PathBuf, layout_id: &str) -> Result<Vec<String>, String> {
    if layout_id.is_empty() {
        return Ok(Vec::new());
    }
    let mut notes = load_notes(app_data_dir);
    let mut ids = Vec::new();
    for note in &mut notes {
        if note.layout_id.is_empty() || note.layout_id == layout_id {
            note.layout_id = layout_id.to_string();
            ids.push(note.id.clone());
        }
    }
    save_notes(app_data_dir, &notes)?;
    Ok(ids)
}

fn default_note_kind() -> String {
    "todo".to_string()
}

fn notes_path(app_data_dir: &PathBuf) -> PathBuf {
    app_data_dir.join("dock_notes.json")
}

pub fn load_notes(app_data_dir: &PathBuf) -> Vec<QuickNote> {
    let path = notes_path(app_data_dir);
    if !path.exists() {
        return Vec::new();
    }
    match fs::read_to_string(&path) {
        Ok(raw) => serde_json::from_str::<Vec<QuickNote>>(&raw).unwrap_or_else(|e| {
            warn!(error = %e, "Failed to parse dock_notes.json");
            Vec::new()
        }),
        Err(_) => Vec::new(),
    }
}

pub fn save_notes(app_data_dir: &PathBuf, notes: &[QuickNote]) -> Result<(), String> {
    fs::create_dir_all(app_data_dir)
        .map_err(|e| format!("Failed to create app data directory: {e}"))?;
    let json = serde_json::to_string_pretty(notes)
        .map_err(|e| format!("Failed to serialize notes: {e}"))?;
    fs::write(notes_path(app_data_dir), json)
        .map_err(|e| format!("Failed to write notes: {e}"))?;
    Ok(())
}
