use super::{DockSettings, PinnedApp};
use crate::widgets::notes::assign_notes_to_layout;
use crate::windows::placement::LayoutWindow;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_LAYOUTS: usize = 8;
pub const RESUME_ID: &str = "resume";
const RESUME_NAME: &str = "Son nokta";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkLayout {
    pub id: String,
    pub name: String,
    pub color: String,
    pub updated_at: u64,
    pub position: String,
    pub layout_style: String,
    pub edge_panel_side: String,
    pub pinned_apps: Vec<PinnedApp>,
    pub note_ids: Vec<String>,
    pub focus_label: String,
    #[serde(default)]
    pub focus_exe: String,
    #[serde(default)]
    pub focus_title: String,
    #[serde(default)]
    pub windows: Vec<LayoutWindow>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkLayoutFile {
    pub active_id: String,
    pub layouts: Vec<WorkLayout>,
}

fn path(dir: &PathBuf) -> PathBuf {
    dir.join("dock_layouts.json")
}

fn safe_layout_id(id: &str) -> String {
    id.chars()
        .filter(|ch| ch.is_ascii_alphanumeric() || *ch == '-' || *ch == '_')
        .collect()
}

fn preview_dir(dir: &PathBuf, id: &str) -> PathBuf {
    dir.join("layout-previews").join(safe_layout_id(id))
}

pub fn store_window_previews(dir: &PathBuf, id: &str, pngs: &[Option<Vec<u8>>]) {
    let folder = preview_dir(dir, id);
    let _ = fs::remove_dir_all(&folder);
    if fs::create_dir_all(&folder).is_err() {
        return;
    }
    for (index, png) in pngs.iter().enumerate() {
        if let Some(bytes) = png {
            let _ = fs::write(folder.join(format!("{index}.png")), bytes);
        }
    }
}

pub fn read_window_preview(dir: &PathBuf, id: &str, index: usize) -> Option<Vec<u8>> {
    fs::read(preview_dir(dir, id).join(format!("{index}.png"))).ok()
}

pub fn write_window_preview(dir: &PathBuf, id: &str, index: usize, png: &[u8]) {
    let folder = preview_dir(dir, id);
    if fs::create_dir_all(&folder).is_err() {
        return;
    }
    let _ = fs::write(folder.join(format!("{index}.png")), png);
}

pub fn remove_window_previews(dir: &PathBuf, id: &str) {
    let _ = fs::remove_dir_all(preview_dir(dir, id));
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn palette(index: usize) -> String {
    const COLORS: [&str; 6] = ["#38bdf8", "#34d399", "#f59e0b", "#f43f5e", "#a78bfa", "#fb7185"];
    COLORS[index % COLORS.len()].to_string()
}

pub fn load_layouts(dir: &PathBuf, settings: &DockSettings) -> WorkLayoutFile {
    let file = path(dir);
    if let Ok(raw) = fs::read_to_string(&file) {
        if let Ok(mut parsed) = serde_json::from_str::<WorkLayoutFile>(&raw) {
            if !parsed.layouts.is_empty() {
                let changed = ensure_resume(&mut parsed, settings);
                if changed {
                    let _ = save_layouts(dir, &parsed);
                }
                return parsed;
            }
        }
    }
    let note_ids = assign_notes_to_layout(dir, "daily").unwrap_or_default();
    let mut initial = WorkLayoutFile {
        active_id: "daily".to_string(),
        layouts: vec![capture(
            "daily", "Günlük", 0, settings, note_ids, "", "", "", Vec::new(),
        )],
    };
    ensure_resume(&mut initial, settings);
    let _ = save_layouts(dir, &initial);
    initial
}

fn user_layout_count(file: &WorkLayoutFile) -> usize {
    file.layouts.iter().filter(|layout| layout.id != RESUME_ID).count()
}

fn ensure_resume(file: &mut WorkLayoutFile, settings: &DockSettings) -> bool {
    if let Some(layout) = file.layouts.iter_mut().find(|layout| layout.id == RESUME_ID) {
        let changed = layout.name != RESUME_NAME;
        layout.name = RESUME_NAME.to_string();
        return changed;
    }
    file.layouts.insert(
        0,
        capture(RESUME_ID, RESUME_NAME, 4, settings, Vec::new(), "", "", "", Vec::new()),
    );
    true
}

pub fn save_layouts(dir: &PathBuf, file: &WorkLayoutFile) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let json = serde_json::to_string_pretty(file).map_err(|e| e.to_string())?;
    fs::write(path(dir), json).map_err(|e| e.to_string())
}

fn capture(
    id: &str,
    name: &str,
    color_index: usize,
    settings: &DockSettings,
    note_ids: Vec<String>,
    focus_label: &str,
    focus_exe: &str,
    focus_title: &str,
    windows: Vec<LayoutWindow>,
) -> WorkLayout {
    WorkLayout {
        id: id.to_string(),
        name: name.to_string(),
        color: palette(color_index),
        updated_at: now_secs(),
        position: settings.position.clone(),
        layout_style: settings.layout_style.clone(),
        edge_panel_side: settings.edge_panel_side.clone(),
        pinned_apps: settings.pinned_apps.clone(),
        note_ids,
        focus_label: focus_label.to_string(),
        focus_exe: focus_exe.to_string(),
        focus_title: focus_title.to_string(),
        windows,
    }
}

fn claimed_notes(dir: &PathBuf, id: &str) -> Vec<String> {
    assign_notes_to_layout(dir, id).unwrap_or_default()
}

fn checked_name(name: &str) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 32 {
        return Err("Ad 1 ile 32 karakter olmalı".to_string());
    }
    Ok(name.to_string())
}

pub fn create_layout(
    dir: &PathBuf,
    settings: &DockSettings,
    name: &str,
    focus_label: &str,
    focus_exe: &str,
    focus_title: &str,
    windows: Vec<LayoutWindow>,
) -> Result<WorkLayoutFile, String> {
    let mut file = load_layouts(dir, settings);
    if user_layout_count(&file) >= MAX_LAYOUTS {
        return Err(format!("En fazla {MAX_LAYOUTS} düzen"));
    }
    let name = checked_name(name)?;
    let id = format!(
        "layout-{}",
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0)
    );
    let note_ids = claimed_notes(dir, &id);
    let layout = capture(
        &id,
        &name,
        file.layouts.len(),
        settings,
        note_ids,
        focus_label,
        focus_exe,
        focus_title,
        windows,
    );
    file.active_id = layout.id.clone();
    file.layouts.push(layout);
    save_layouts(dir, &file)?;
    Ok(file)
}

pub fn overwrite_layout(
    dir: &PathBuf,
    settings: &DockSettings,
    id: &str,
    focus_label: &str,
    focus_exe: &str,
    focus_title: &str,
    windows: Vec<LayoutWindow>,
) -> Result<WorkLayoutFile, String> {
    let mut file = load_layouts(dir, settings);
    let index = file
        .layouts
        .iter()
        .position(|layout| layout.id == id)
        .ok_or("Düzen yok")?;
    let name = file.layouts[index].name.clone();
    let color_index = index;
    let note_ids = claimed_notes(dir, id);
    file.layouts[index] = capture(
        id,
        &name,
        color_index,
        settings,
        note_ids,
        focus_label,
        focus_exe,
        focus_title,
        windows,
    );
    file.layouts[index].color = palette(color_index);
    file.active_id = id.to_string();
    save_layouts(dir, &file)?;
    Ok(file)
}

pub fn stamp_resume(
    dir: &PathBuf,
    settings: &DockSettings,
    focus_label: &str,
    focus_exe: &str,
    focus_title: &str,
    windows: Vec<LayoutWindow>,
) -> Result<WorkLayoutFile, String> {
    let mut file = load_layouts(dir, settings);
    let index = file
        .layouts
        .iter()
        .position(|layout| layout.id == RESUME_ID)
        .ok_or("Son nokta yok")?;
    let note_ids = file.layouts[index].note_ids.clone();
    file.layouts[index] = capture(
        RESUME_ID,
        RESUME_NAME,
        4,
        settings,
        note_ids,
        focus_label,
        focus_exe,
        focus_title,
        windows,
    );
    save_layouts(dir, &file)?;
    Ok(file)
}

pub fn rename_layout(
    dir: &PathBuf,
    settings: &DockSettings,
    id: &str,
    name: &str,
) -> Result<WorkLayoutFile, String> {
    if id == RESUME_ID {
        return Err("Son nokta yeniden adlandırılamaz".to_string());
    }
    let mut file = load_layouts(dir, settings);
    let name = checked_name(name)?;
    let layout = file
        .layouts
        .iter_mut()
        .find(|l| l.id == id)
        .ok_or("Düzen yok")?;
    layout.name = name.to_string();
    layout.updated_at = now_secs();
    save_layouts(dir, &file)?;
    Ok(file)
}

pub fn delete_layout(
    dir: &PathBuf,
    settings: &DockSettings,
    id: &str,
) -> Result<WorkLayoutFile, String> {
    if id == RESUME_ID {
        return Err("Son nokta silinemez".to_string());
    }
    let mut file = load_layouts(dir, settings);
    if user_layout_count(&file) <= 1 {
        return Err("Son düzen silinemez".to_string());
    }
    file.layouts.retain(|l| l.id != id);
    if !file.layouts.iter().any(|l| l.id == file.active_id) {
        file.active_id = file.layouts[0].id.clone();
    }
    remove_window_previews(dir, id);
    save_layouts(dir, &file)?;
    Ok(file)
}

pub fn layout_settings(file: &WorkLayoutFile, id: &str, base: DockSettings) -> Result<DockSettings, String> {
    let layout = file.layouts.iter().find(|l| l.id == id).ok_or("Düzen yok")?;
    let mut next = base;
    next.position = layout.position.clone();
    next.layout_style = layout.layout_style.clone();
    next.edge_panel_side = layout.edge_panel_side.clone();
    next.pinned_apps = layout.pinned_apps.clone();
    Ok(next)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn last_layout_cannot_be_deleted() {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("veliq-layouts-{stamp}"));
        let settings = DockSettings::default();
        let file = load_layouts(&dir, &settings);
        assert!(file.layouts.iter().any(|layout| layout.id == RESUME_ID));
        assert_eq!(file.layouts.iter().filter(|layout| layout.id != RESUME_ID).count(), 1);
        assert!(delete_layout(&dir, &settings, "daily").is_err());
        assert!(delete_layout(&dir, &settings, RESUME_ID).is_err());
        let _ = fs::remove_dir_all(dir);
    }
}
