use super::{DockFolder, DockSettings, PinnedApp};
use crate::widgets::notes::assign_notes_to_layout;
use crate::windows::placement::{norm_exe, LayoutWindow};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_LAYOUTS: usize = 8;
pub const RESUME_ID: &str = "resume";
const RESUME_NAME: &str = "Çalışma Düzenleri";

static LAYOUTS_IO_LOCK: Mutex<()> = Mutex::new(());
static LAYOUT_ID_SEQ: AtomicU64 = AtomicU64::new(1);

fn default_switch_mode() -> String {
    "keep".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkLayout {
    pub id: String,
    #[serde(default)]
    pub slot: Option<u8>,
    pub name: String,
    pub color: String,
    #[serde(default)]
    pub icon: String,
    pub updated_at: u64,
    pub position: String,
    pub layout_style: String,
    pub edge_panel_side: String,
    #[serde(default)]
    pub theme: Option<String>,
    #[serde(default)]
    pub enabled_widgets: Option<Vec<String>>,
    #[serde(default)]
    pub kit_override: Option<String>,
    #[serde(default = "default_switch_mode")]
    pub switch_mode: String,
    #[serde(default)]
    pub tracked_git_repo: Option<String>,
    #[serde(default)]
    pub auto_vibe: bool,
    #[serde(default)]
    pub auto_resume_agent: Option<String>,
    #[serde(default)]
    pub space_meta: std::collections::HashMap<String, String>,
    #[serde(default)]
    pub app_folders: Option<Vec<DockFolder>>,
    pub pinned_apps: Vec<PinnedApp>,
    pub note_ids: Vec<String>,
    pub focus_label: String,
    #[serde(default)]
    pub focus_exe: String,
    #[serde(default)]
    pub focus_title: String,
    #[serde(default)]
    pub windows: Vec<LayoutWindow>,
    #[serde(default)]
    pub pins: Vec<LayoutPin>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutProfilePatch {
    pub name: Option<String>,
    pub color: Option<String>,
    pub icon: Option<String>,
    pub position: Option<String>,
    pub theme: Option<String>,
    pub enabled_widgets: Option<Vec<String>>,
    pub kit_override: Option<String>,
    pub switch_mode: Option<String>,
    pub tracked_git_repo: Option<String>,
    pub auto_vibe: Option<bool>,
    pub auto_resume_agent: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutPin {
    pub kind: String,
    pub path: String,
    pub label: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PinInput {
    pub kind: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkLayoutFile {
    pub active_id: String,
    pub layouts: Vec<WorkLayout>,
}

fn path(dir: &Path) -> PathBuf {
    dir.join("dock_layouts.json")
}

fn next_layout_id() -> String {
    let ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let seq = LAYOUT_ID_SEQ.fetch_add(1, Ordering::Relaxed);
    format!("layout-{ms}-{seq}")
}

fn safe_layout_id(id: &str) -> String {
    id.chars()
        .filter(|ch| ch.is_ascii_alphanumeric() || *ch == '-' || *ch == '_')
        .collect()
}

fn preview_dir(dir: &std::path::Path, id: &str) -> Option<PathBuf> {
    let safe = safe_layout_id(id);
    if safe.is_empty() {
        return None;
    }
    Some(dir.join("layout-previews").join(safe))
}

pub fn store_window_previews(dir: &std::path::Path, id: &str, pngs: &[Option<Vec<u8>>]) {
    let Some(folder) = preview_dir(dir, id) else {
        return;
    };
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

pub fn read_window_preview(dir: &std::path::Path, id: &str, index: usize) -> Option<Vec<u8>> {
    let folder = preview_dir(dir, id)?;
    fs::read(folder.join(format!("{index}.png"))).ok()
}

pub fn write_window_preview(dir: &std::path::Path, id: &str, index: usize, png: &[u8]) {
    let Some(folder) = preview_dir(dir, id) else {
        return;
    };
    if fs::create_dir_all(&folder).is_err() {
        return;
    }
    let _ = fs::write(folder.join(format!("{index}.png")), png);
}

pub fn remove_window_previews(dir: &std::path::Path, id: &str) {
    if let Some(folder) = preview_dir(dir, id) {
        let _ = fs::remove_dir_all(folder);
    }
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

pub fn load_layouts(dir: &Path, settings: &DockSettings) -> WorkLayoutFile {
    let file = path(dir);
    if let Ok(raw) = fs::read_to_string(&file) {
        if let Ok(mut parsed) = serde_json::from_str::<WorkLayoutFile>(&raw) {
            if !parsed.layouts.is_empty() {
                let changed_resume = ensure_resume(&mut parsed, settings);
                let changed_slots = sanitize_slots(&mut parsed);
                if changed_resume || changed_slots {
                    let _ = save_layouts(dir, &parsed);
                }
                return parsed;
            }
        }
    }
    let dir_buf = dir.to_path_buf();
    let note_ids = assign_notes_to_layout(&dir_buf, "daily").unwrap_or_default();
    let mut initial = WorkLayoutFile {
        active_id: "daily".to_string(),
        layouts: vec![capture(
            "daily", "Günlük", 0, settings, note_ids, "", "", "", Vec::new(), Vec::new(),
        )],
    };
    ensure_resume(&mut initial, settings);
    sanitize_slots(&mut initial);
    let _ = save_layouts(dir, &initial);
    initial
}

fn first_free_slot(file: &WorkLayoutFile) -> Option<u8> {
    let used: std::collections::HashSet<u8> = file
        .layouts
        .iter()
        .filter(|l| l.id != RESUME_ID)
        .filter_map(|l| l.slot)
        .collect();
    (1..=MAX_LAYOUTS as u8).find(|s| !used.contains(s))
}

fn sanitize_slots(file: &mut WorkLayoutFile) -> bool {
    let mut changed = false;
    let mut used = std::collections::HashSet::new();
    for layout in &mut file.layouts {
        if layout.id == RESUME_ID {
            if layout.slot.is_some() {
                layout.slot = None;
                changed = true;
            }
            continue;
        }
        match layout.slot {
            Some(s) if (1..=MAX_LAYOUTS as u8).contains(&s) && used.insert(s) => {}
            _ => {
                if layout.slot.is_some() {
                    layout.slot = None;
                    changed = true;
                }
            }
        }
    }
    for layout in &mut file.layouts {
        if layout.id == RESUME_ID || layout.slot.is_some() {
            continue;
        }
        if let Some(free) = (1..=MAX_LAYOUTS as u8).find(|s| !used.contains(s)) {
            layout.slot = Some(free);
            used.insert(free);
            changed = true;
        }
    }
    changed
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
        capture(RESUME_ID, RESUME_NAME, 4, settings, Vec::new(), "", "", "", Vec::new(), Vec::new()),
    );
    true
}

pub fn save_layouts(dir: &Path, file: &WorkLayoutFile) -> Result<(), String> {
    let _guard = LAYOUTS_IO_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let json = serde_json::to_string_pretty(file).map_err(|e| e.to_string())?;
    let target = path(dir);
    let tmp = dir.join("dock_layouts.json.tmp");
    fs::write(&tmp, &json).map_err(|e| e.to_string())?;
    if fs::rename(&tmp, &target).is_err() {
        let _ = fs::remove_file(&tmp);
        fs::write(&target, json).map_err(|e| e.to_string())?;
    }
    Ok(())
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
    pins: Vec<LayoutPin>,
) -> WorkLayout {
    let repo = settings.tracked_git_repo.trim();
    WorkLayout {
        id: id.to_string(),
        slot: None,
        name: name.to_string(),
        color: palette(color_index),
        icon: String::new(),
        updated_at: now_secs(),
        position: settings.position.clone(),
        layout_style: settings.layout_style.clone(),
        edge_panel_side: settings.edge_panel_side.clone(),
        theme: Some(settings.theme.clone()),
        enabled_widgets: Some(settings.enabled_widgets.clone()),
        kit_override: Some(settings.active_kit.clone()),
        switch_mode: default_switch_mode(),
        tracked_git_repo: (!repo.is_empty()).then(|| repo.to_string()),
        auto_vibe: false,
        auto_resume_agent: None,
        space_meta: std::collections::HashMap::new(),
        app_folders: Some(settings.app_folders.clone()),
        pinned_apps: settings.pinned_apps.clone(),
        note_ids,
        focus_label: focus_label.to_string(),
        focus_exe: focus_exe.to_string(),
        focus_title: focus_title.to_string(),
        windows,
        pins,
    }
}

fn claimed_notes(dir: &Path, id: &str) -> Vec<String> {
    let dir_buf = dir.to_path_buf();
    assign_notes_to_layout(&dir_buf, id).unwrap_or_default()
}

fn checked_name(name: &str) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 32 {
        return Err("Ad 1 ile 32 karakter olmalı".to_string());
    }
    Ok(name.to_string())
}

pub fn create_layout(
    dir: &Path,
    settings: &DockSettings,
    name: &str,
    requested_slot: Option<u8>,
    focus_label: &str,
    focus_exe: &str,
    focus_title: &str,
    windows: Vec<LayoutWindow>,
    pins: Vec<LayoutPin>,
) -> Result<WorkLayoutFile, String> {
    let mut file = load_layouts(dir, settings);
    if user_layout_count(&file) >= MAX_LAYOUTS {
        return Err(format!("En fazla {MAX_LAYOUTS} düzen"));
    }
    let name = checked_name(name)?;
    let id = next_layout_id();
    let note_ids = claimed_notes(dir, &id);
    let mut layout = capture(
        &id,
        &name,
        file.layouts.len(),
        settings,
        note_ids,
        focus_label,
        focus_exe,
        focus_title,
        windows,
        pins,
    );
    let slot_taken = |s: u8| {
        file.layouts
            .iter()
            .any(|l| l.id != RESUME_ID && l.slot == Some(s))
    };
    layout.slot = match requested_slot {
        Some(s) if (1..=MAX_LAYOUTS as u8).contains(&s) && !slot_taken(s) => Some(s),
        _ => first_free_slot(&file),
    };
    file.active_id = layout.id.clone();
    file.layouts.push(layout);
    save_layouts(dir, &file)?;
    Ok(file)
}

pub fn overwrite_layout(
    dir: &Path,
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
    let prev = file.layouts[index].clone();
    let note_ids = claimed_notes(dir, id);
    let mut updated = capture(
        id,
        &prev.name,
        index,
        settings,
        note_ids,
        focus_label,
        focus_exe,
        focus_title,
        windows,
        prev.pins,
    );
    updated.slot = prev.slot;
    updated.color = if prev.color.trim().is_empty() {
        palette(index)
    } else {
        prev.color
    };
    updated.icon = prev.icon;
    updated.switch_mode = if prev.switch_mode.is_empty() {
        default_switch_mode()
    } else {
        prev.switch_mode
    };
    if prev.tracked_git_repo.is_some() {
        updated.tracked_git_repo = prev.tracked_git_repo;
    }
    updated.auto_vibe = prev.auto_vibe;
    if prev.theme.is_some() {
        updated.theme = prev.theme;
    }
    if prev.kit_override.is_some() {
        updated.kit_override = prev.kit_override;
    }
    file.layouts[index] = updated;
    file.active_id = id.to_string();
    save_layouts(dir, &file)?;
    Ok(file)
}

pub fn stamp_resume(
    dir: &Path,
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
        .ok_or("Çalışma Düzenleri bulunamadı")?;
    let note_ids = file.layouts[index].note_ids.clone();
    let pins = file.layouts[index].pins.clone();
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
        pins,
    );
    save_layouts(dir, &file)?;
    Ok(file)
}

pub fn rename_layout(
    dir: &Path,
    settings: &DockSettings,
    id: &str,
    name: &str,
) -> Result<WorkLayoutFile, String> {
    if id == RESUME_ID {
        return Err("Çalışma Düzenleri yeniden adlandırılamaz".to_string());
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
    dir: &Path,
    settings: &DockSettings,
    id: &str,
) -> Result<WorkLayoutFile, String> {
    if id == RESUME_ID {
        return Err("Çalışma Düzenleri silinemez".to_string());
    }
    let mut file = load_layouts(dir, settings);
    if user_layout_count(&file) <= 1 {
        return Err("Son düzen silinemez".to_string());
    }
    let before_len = file.layouts.len();
    file.layouts.retain(|l| l.id != id);
    if file.layouts.len() == before_len {
        return Err("Düzen bulunamadı".to_string());
    }
    if !file.layouts.iter().any(|l| l.id == file.active_id) {
        file.active_id = file.layouts[0].id.clone();
    }
    remove_window_previews(dir, id);
    save_layouts(dir, &file)?;
    Ok(file)
}

fn valid_hex_color(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.len() == 7
        && trimmed.starts_with('#')
        && trimmed[1..].chars().all(|c| c.is_ascii_hexdigit())
    {
        Some(trimmed.to_ascii_lowercase())
    } else {
        None
    }
}

pub fn update_layout_profile(
    dir: &Path,
    settings: &DockSettings,
    id: &str,
    patch: LayoutProfilePatch,
) -> Result<WorkLayoutFile, String> {
    let mut file = load_layouts(dir, settings);
    let layout = file
        .layouts
        .iter_mut()
        .find(|l| l.id == id)
        .ok_or("Düzen yok")?;
    if let Some(name) = patch.name {
        if id == RESUME_ID {
            return Err("Çalışma Düzenleri yeniden adlandırılamaz".to_string());
        }
        layout.name = checked_name(&name)?;
    }
    if let Some(color) = patch.color {
        if let Some(valid) = valid_hex_color(&color) {
            layout.color = valid;
        } else {
            return Err("Geçersiz renk kodu".to_string());
        }
    }
    if let Some(icon) = patch.icon {
        layout.icon = icon.trim().chars().take(4).collect();
    }
    if let Some(position) = patch.position {
        if matches!(position.as_str(), "bottom" | "top" | "left" | "right") {
            layout.position = position;
        } else {
            return Err("Geçersiz konum".to_string());
        }
    }
    if let Some(theme) = patch.theme {
        let mut probe = settings.clone();
        probe.theme = theme;
        layout.theme = Some(probe.sanitized().theme);
    }
    if let Some(widgets) = patch.enabled_widgets {
        let mut probe = settings.clone();
        probe.enabled_widgets = widgets;
        layout.enabled_widgets = Some(probe.sanitized().enabled_widgets);
    }
    if let Some(kit) = patch.kit_override {
        let trimmed = kit.trim();
        if trimmed.is_empty() {
            layout.kit_override = None;
        } else if matches!(trimmed, "builder" | "industrial" | "gaming" | "hybrid") {
            layout.kit_override = Some(trimmed.to_string());
        } else {
            return Err("Geçersiz çalışma kiti".to_string());
        }
    }
    if let Some(mode) = patch.switch_mode {
        if matches!(mode.as_str(), "keep" | "minimize_others") {
            layout.switch_mode = mode;
        } else {
            return Err("Geçersiz geçiş modu".to_string());
        }
    }
    if let Some(repo) = patch.tracked_git_repo {
        let trimmed = repo.trim();
        if trimmed.starts_with(r"\\") || trimmed.starts_with("//") {
            return Err("Ağ yolu kullanılamaz".to_string());
        }
        layout.tracked_git_repo = Some(trimmed.to_string());
    }
    if let Some(auto_vibe) = patch.auto_vibe {
        layout.auto_vibe = auto_vibe;
    }
    if let Some(resume_agent) = patch.auto_resume_agent {
        let trimmed = resume_agent.trim().to_ascii_lowercase();
        if trimmed.is_empty() || trimmed == "none" {
            layout.auto_resume_agent = None;
        } else if matches!(trimmed.as_str(), "terminal" | "claude" | "codex") {
            layout.auto_resume_agent = Some(trimmed);
        } else {
            return Err("Geçersiz ajan devam modu".to_string());
        }
    }
    layout.updated_at = now_secs();
    save_layouts(dir, &file)?;
    Ok(file)
}

pub fn remove_layout_window(
    dir: &Path,
    settings: &DockSettings,
    id: &str,
    index: usize,
) -> Result<WorkLayoutFile, String> {
    let mut file = load_layouts(dir, settings);
    let layout = file
        .layouts
        .iter_mut()
        .find(|l| l.id == id)
        .ok_or("Düzen yok")?;
    if index >= layout.windows.len() {
        return Err("Pencere yok".to_string());
    }
    let prev_len = layout.windows.len();
    let removed = layout.windows.remove(index);
    if !layout.focus_exe.is_empty()
        && norm_exe(&layout.focus_exe) == norm_exe(&removed.exe_path)
        && (layout.focus_title.is_empty()
            || layout.focus_title.eq_ignore_ascii_case(&removed.title))
    {
        layout.focus_label.clear();
        layout.focus_exe.clear();
        layout.focus_title.clear();
    }
    if let Some(folder) = preview_dir(dir, id) {
        if folder.exists() {
            for i in (index + 1)..prev_len {
                let src = folder.join(format!("{i}.png"));
                let dst = folder.join(format!("{}.png", i - 1));
                if src.exists() {
                    let _ = fs::remove_file(&dst);
                    let _ = fs::rename(&src, &dst);
                } else {
                    let _ = fs::remove_file(&dst);
                }
            }
            if prev_len > 0 {
                let _ = fs::remove_file(folder.join(format!("{}.png", prev_len - 1)));
            }
        }
    }
    layout.updated_at = now_secs();
    save_layouts(dir, &file)?;
    Ok(file)
}

pub fn set_layout_focus_window(
    dir: &Path,
    settings: &DockSettings,
    id: &str,
    index: usize,
) -> Result<WorkLayoutFile, String> {
    let mut file = load_layouts(dir, settings);
    let layout = file
        .layouts
        .iter_mut()
        .find(|l| l.id == id)
        .ok_or("Düzen yok")?;
    let win = layout.windows.get(index).ok_or("Pencere yok")?.clone();
    layout.focus_label = win.app_name;
    layout.focus_exe = win.exe_path;
    layout.focus_title = win.title;
    layout.updated_at = now_secs();
    save_layouts(dir, &file)?;
    Ok(file)
}

pub fn add_layout_window(
    dir: &Path,
    settings: &DockSettings,
    id: &str,
    window: LayoutWindow,
    preview_png: Option<Vec<u8>>,
) -> Result<WorkLayoutFile, String> {
    let mut file = load_layouts(dir, settings);
    let layout = file
        .layouts
        .iter_mut()
        .find(|l| l.id == id)
        .ok_or("Düzen yok")?;
    let existing = layout.windows.iter().position(|w| {
        norm_exe(&w.exe_path) == norm_exe(&window.exe_path)
            && w.title.eq_ignore_ascii_case(&window.title)
    });
    let slot_idx = if let Some(idx) = existing {
        layout.windows[idx] = window.clone();
        idx
    } else {
        if layout.windows.len() >= 24 {
            return Err("En fazla 24 pencere".to_string());
        }
        let idx = layout.windows.len();
        layout.windows.push(window.clone());
        idx
    };
    if layout.focus_exe.is_empty() {
        layout.focus_label = window.app_name;
        layout.focus_exe = window.exe_path;
        layout.focus_title = window.title;
    }
    if let Some(png) = preview_png {
        write_window_preview(dir, id, slot_idx, &png);
    }
    layout.updated_at = now_secs();
    save_layouts(dir, &file)?;
    Ok(file)
}

pub fn set_layout_window_mode(
    dir: &Path,
    settings: &DockSettings,
    id: &str,
    index: usize,
    mode: &str,
) -> Result<WorkLayoutFile, String> {
    let mut file = load_layouts(dir, settings);
    let layout = file
        .layouts
        .iter_mut()
        .find(|l| l.id == id)
        .ok_or("Düzen yok")?;
    let win = layout.windows.get_mut(index).ok_or("Pencere yok")?;
    match mode {
        "normal" => {
            win.minimized = false;
            win.maximized = false;
            win.show_cmd = 1;
        }
        "maximized" => {
            win.minimized = false;
            win.maximized = true;
            win.show_cmd = 3;
        }
        "minimized" => {
            win.minimized = true;
            win.maximized = false;
            win.show_cmd = 2;
        }
        _ => return Err("Geçersiz pencere modu".to_string()),
    }
    layout.updated_at = now_secs();
    save_layouts(dir, &file)?;
    Ok(file)
}

pub fn clear_layout_windows(
    dir: &Path,
    settings: &DockSettings,
    id: &str,
) -> Result<WorkLayoutFile, String> {
    let mut file = load_layouts(dir, settings);
    let layout = file
        .layouts
        .iter_mut()
        .find(|l| l.id == id)
        .ok_or("Düzen yok")?;
    layout.windows.clear();
    layout.focus_label.clear();
    layout.focus_exe.clear();
    layout.focus_title.clear();
    remove_window_previews(dir, id);
    layout.updated_at = now_secs();
    save_layouts(dir, &file)?;
    Ok(file)
}

pub fn duplicate_layout(
    dir: &Path,
    settings: &DockSettings,
    id: &str,
) -> Result<WorkLayoutFile, String> {
    let mut file = load_layouts(dir, settings);
    if user_layout_count(&file) >= MAX_LAYOUTS {
        return Err(format!("En fazla {MAX_LAYOUTS} düzen"));
    }
    let src = file
        .layouts
        .iter()
        .find(|l| l.id == id)
        .ok_or("Düzen yok")?
        .clone();
    let new_id = next_layout_id();
    let base_name: String = src.name.chars().take(28).collect();
    let new_name = format!("{base_name} (2)");
    let mut cloned = src;
    cloned.id = new_id.clone();
    cloned.slot = first_free_slot(&file);
    cloned.name = new_name;
    cloned.updated_at = now_secs();
    cloned.note_ids = claimed_notes(dir, &new_id);
    if let (Some(src_dir), Some(dst_dir)) = (preview_dir(dir, id), preview_dir(dir, &new_id)) {
        if src_dir.exists() && fs::create_dir_all(&dst_dir).is_ok() {
            if let Ok(entries) = fs::read_dir(&src_dir) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if p.is_file() {
                        if let Some(fname) = p.file_name() {
                            let _ = fs::copy(&p, dst_dir.join(fname));
                        }
                    }
                }
            }
        }
    }
    file.layouts.push(cloned);
    save_layouts(dir, &file)?;
    Ok(file)
}

pub fn create_template_layout(
    dir: &Path,
    settings: &DockSettings,
    preset: &str,
) -> Result<WorkLayoutFile, String> {
    let mut file = load_layouts(dir, settings);
    if user_layout_count(&file) >= MAX_LAYOUTS {
        return Err(format!("En fazla {MAX_LAYOUTS} düzen"));
    }
    let (name, icon, color, theme, switch_mode, widgets, auto_vibe) = match preset.trim() {
        "dev" => (
            "Kodlama",
            "⌘",
            "#38bdf8",
            "monolith-hud",
            "minimize_others",
            vec!["agents", "git", "ports", "system", "logs"],
            false,
        ),
        "focus" => (
            "Derin Odak",
            "✦",
            "#fbbf24",
            "kinetic-shelf",
            "minimize_others",
            vec!["vibe", "pomodoro", "notes"],
            true,
        ),
        "research" => (
            "Araştırma",
            "◈",
            "#a78bfa",
            "editorial-mono",
            "keep",
            vec!["notes", "snippets", "weather", "media"],
            false,
        ),
        "meeting" => (
            "Sunum & Toplantı",
            "◎",
            "#34d399",
            "split-islands",
            "minimize_others",
            vec!["controls", "weather", "notes"],
            false,
        ),
        _ => return Err("Bilinmeyen şablon".to_string()),
    };
    let id = next_layout_id();
    let note_ids = claimed_notes(dir, &id);
    let mut layout = capture(
        &id,
        name,
        file.layouts.len(),
        settings,
        note_ids,
        "",
        "",
        "",
        Vec::new(),
        Vec::new(),
    );
    layout.slot = first_free_slot(&file);
    layout.icon = icon.to_string();
    layout.color = color.to_string();
    layout.theme = Some(theme.to_string());
    layout.switch_mode = switch_mode.to_string();
    layout.enabled_widgets = Some(widgets.into_iter().map(str::to_string).collect());
    layout.auto_vibe = auto_vibe;
    file.layouts.push(layout);
    save_layouts(dir, &file)?;
    Ok(file)
}

/// Creates a folder-bound Project Space (Omarchy Spaces inspired):
/// auto-names from folder/repo basename, binds `tracked_git_repo`, sets `minimize_others`
/// for virtual space isolation, pins the folder, and configures optional agent resume.
pub fn create_project_space(
    dir: &Path,
    settings: &DockSettings,
    folder_path: &str,
    custom_name: Option<&str>,
    auto_resume_agent: Option<&str>,
    slot: Option<u8>,
) -> Result<WorkLayoutFile, String> {
    let trimmed_path = folder_path.trim().trim_end_matches(['\\', '/']);
    if trimmed_path.is_empty() || trimmed_path.starts_with(r"\\") || trimmed_path.starts_with("//") {
        return Err("Geçerli bir yerel proje klasörü seçin".to_string());
    }
    let path_obj = Path::new(trimmed_path);
    if !path_obj.is_dir() {
        return Err("Seçilen klasör bulunamadı".to_string());
    }

    let mut file = load_layouts(dir, settings);
    if user_layout_count(&file) >= MAX_LAYOUTS {
        return Err(format!("En fazla {MAX_LAYOUTS} çalışma alanı"));
    }

    let folder_name = path_obj
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Project".to_string());

    let resolved_name = custom_name
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&folder_name);
    let final_name = checked_name(resolved_name)?;

    let id = next_layout_id();
    let note_ids = claimed_notes(dir, &id);
    let pins = vec![LayoutPin {
        kind: "folder".to_string(),
        path: trimmed_path.to_string(),
        label: folder_name.clone(),
    }];

    let mut layout = capture(
        &id,
        &final_name,
        file.layouts.len(),
        settings,
        note_ids,
        "",
        "",
        "",
        Vec::new(),
        pins,
    );
    layout.slot = slot
        .filter(|s| (1..=MAX_LAYOUTS as u8).contains(s))
        .filter(|s| !file.layouts.iter().any(|l| l.slot == Some(*s)))
        .or_else(|| first_free_slot(&file));
    layout.icon = "⌘".to_string();
    layout.switch_mode = "minimize_others".to_string();
    layout.tracked_git_repo = Some(trimmed_path.to_string());
    layout.auto_resume_agent = auto_resume_agent
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| matches!(s.as_str(), "terminal" | "claude" | "codex"));

    file.layouts.push(layout);
    save_layouts(dir, &file)?;
    Ok(file)
}

const MAX_PINS: usize = 12;
const PIN_SKIP: &[&str] = &[
    "cmd",
    "powershell",
    "pwsh",
    "wscript",
    "cscript",
    "rundll32",
    "explorer",
    "regsvr32",
];

pub fn checked_pins(inputs: &[PinInput]) -> Result<Vec<LayoutPin>, String> {
    let mut pins = Vec::new();
    for input in inputs {
        push_pin(&mut pins, checked_pin(&input.kind, &input.path)?)?;
    }
    Ok(pins)
}

pub fn add_pins(
    dir: &Path,
    settings: &DockSettings,
    id: &str,
    kind: &str,
    paths: &[String],
) -> Result<WorkLayoutFile, String> {
    let mut file = load_layouts(dir, settings);
    let layout = file.layouts.iter_mut().find(|layout| layout.id == id).ok_or("Düzen yok")?;
    let mut added = 0usize;
    let mut first_err: Option<String> = None;
    for path in paths {
        match checked_pin(kind, path) {
            Ok(pin) => match push_pin(&mut layout.pins, pin) {
                Ok(true) => added += 1,
                Ok(false) => {}
                Err(err) => {
                    if first_err.is_none() {
                        first_err = Some(err);
                    }
                    break;
                }
            },
            Err(err) => {
                if first_err.is_none() {
                    first_err = Some(err);
                }
            }
        }
    }
    if added == 0 {
        return Err(first_err.unwrap_or_else(|| "Seçilmedi".to_string()));
    }
    layout.updated_at = now_secs();
    save_layouts(dir, &file)?;
    Ok(file)
}

pub fn remove_pin(dir: &Path, settings: &DockSettings, id: &str, index: usize) -> Result<WorkLayoutFile, String> {
    let mut file = load_layouts(dir, settings);
    let layout = file.layouts.iter_mut().find(|layout| layout.id == id).ok_or("Düzen yok")?;
    if index >= layout.pins.len() {
        return Err("Kayıt yok".to_string());
    }
    layout.pins.remove(index);
    layout.updated_at = now_secs();
    save_layouts(dir, &file)?;
    Ok(file)
}

fn push_pin(pins: &mut Vec<LayoutPin>, pin: LayoutPin) -> Result<bool, String> {
    if pins.iter().any(|saved| saved.kind == pin.kind && saved.path.eq_ignore_ascii_case(&pin.path)) {
        return Ok(false);
    }
    if pins.len() >= MAX_PINS {
        return Err(format!("En fazla {MAX_PINS} dosya veya program"));
    }
    pins.push(pin);
    Ok(true)
}

fn checked_pin(kind: &str, raw: &str) -> Result<LayoutPin, String> {
    match kind.trim() {
        "site" => site_pin(raw),
        "folder" => folder_pin(raw),
        "exe" => exe_pin(raw),
        "file" => file_pin(raw),
        _ => Err("Tür dosya, klasör, program veya site olmalı".to_string()),
    }
}

const BLOCKED_SCRIPT_EXTENSIONS: &[&str] = &[
    "bat", "cmd", "ps1", "psm1", "psd1", "ps2", "vbs", "vbe", "js", "jse", "wsf", "wsh", "hta",
    "msi", "msp", "msix", "appinstaller", "lnk", "url", "scr", "cpl", "pif", "com", "reg", "inf",
    "msc", "jar", "py", "pyw", "rb", "chm", "iso", "vhdx", "library-ms", "searchconnector-ms",
    "xlsm", "docm", "pptm", "ade", "adp",
];

fn file_pin(raw: &str) -> Result<LayoutPin, String> {
    let path = existing_path(raw)?;
    if path.is_dir() {
        return folder_from(path);
    }
    let ext = path
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if ext == "exe" {
        return exe_from(path);
    }
    if BLOCKED_SCRIPT_EXTENSIONS.contains(&ext.as_str()) {
        return Err("Çalıştırılabilir betik veya kısayol eklenemez".to_string());
    }
    let label = path.file_name().and_then(|name| name.to_str()).unwrap_or("Dosya").to_string();
    Ok(LayoutPin { kind: "file".to_string(), path: clean_path(&path), label })
}

fn folder_pin(raw: &str) -> Result<LayoutPin, String> {
    let path = existing_path(raw)?;
    if !path.is_dir() {
        return Err("Klasör değil".to_string());
    }
    folder_from(path)
}

fn folder_from(path: std::path::PathBuf) -> Result<LayoutPin, String> {
    let label = path.file_name().and_then(|name| name.to_str()).unwrap_or("Klasör").to_string();
    Ok(LayoutPin { kind: "folder".to_string(), path: clean_path(&path), label })
}

fn exe_pin(raw: &str) -> Result<LayoutPin, String> {
    let path = existing_path(raw)?;
    if !path.is_file() {
        return Err("Program dosyası değil".to_string());
    }
    exe_from(path)
}

fn exe_from(path: std::path::PathBuf) -> Result<LayoutPin, String> {
    let ext = path.extension().and_then(|ext| ext.to_str()).unwrap_or("");
    if !ext.eq_ignore_ascii_case("exe") {
        return Err("Program .exe olmalı".to_string());
    }
    let text = clean_path(&path);
    if crate::windows::placement::layout_skips_exe(&text) || skipped_host(&text) {
        return Err("Bu program kaydedilmez".to_string());
    }
    let label = path.file_stem().and_then(|name| name.to_str()).unwrap_or("Program").to_string();
    Ok(LayoutPin { kind: "exe".to_string(), path: text, label })
}

fn site_pin(raw: &str) -> Result<LayoutPin, String> {
    let path = raw.trim();
    if path.chars().count() > 300 || path.split_whitespace().nth(1).is_some() {
        return Err("Site adresi uygun değil".to_string());
    }
    let lower = path.to_ascii_lowercase();
    if !(lower.starts_with("https://") || lower.starts_with("http://")) {
        return Err("Site http veya https olmalı".to_string());
    }
    let label_src = lower
        .trim_start_matches("https://")
        .trim_start_matches("http://")
        .trim_end_matches('/');
    let label = if label_src.chars().count() > 42 {
        format!("{}…", label_src.chars().take(42).collect::<String>())
    } else {
        label_src.to_string()
    };
    if label.is_empty() {
        return Err("Site adresi uygun değil".to_string());
    }
    Ok(LayoutPin { kind: "site".to_string(), path: path.to_string(), label })
}

fn existing_path(raw: &str) -> Result<std::path::PathBuf, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.starts_with(r"\\") || trimmed.starts_with("//") {
        return Err("Ağ yolu kullanılamaz".to_string());
    }
    let path = std::path::Path::new(trimmed)
        .canonicalize()
        .map_err(|_| "Bu yol bu bilgisayarda yok".to_string())?;
    let display = path.display().to_string();
    if display.starts_with(r"\\?\UNC\") || display.starts_with(r"\\") && !display.starts_with(r"\\?\") {
        return Err("Ağ yolu kullanılamaz".to_string());
    }
    Ok(path)
}

fn clean_path(path: &std::path::Path) -> String {
    path.display().to_string().trim_start_matches(r"\\?\").to_string()
}

fn skipped_host(path: &str) -> bool {
    let stem = std::path::Path::new(path)
        .file_stem()
        .and_then(|name| name.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    PIN_SKIP.iter().any(|name| stem == *name)
}

pub fn layout_settings(file: &WorkLayoutFile, id: &str, base: DockSettings) -> Result<DockSettings, String> {
    let layout = file.layouts.iter().find(|l| l.id == id).ok_or("Düzen yok")?;
    let mut next = base;
    next.position = layout.position.clone();
    next.layout_style = layout.layout_style.clone();
    next.edge_panel_side = layout.edge_panel_side.clone();
    if let Some(ref theme) = layout.theme {
        if !theme.trim().is_empty() {
            next.theme = theme.clone();
        }
    }
    if let Some(ref widgets) = layout.enabled_widgets {
        next.enabled_widgets = widgets.clone();
    }
    if let Some(ref kit) = layout.kit_override {
        let trimmed = kit.trim();
        if matches!(trimmed, "builder" | "industrial" | "gaming" | "hybrid") {
            next.active_kit = trimmed.to_string();
        }
    }
    if let Some(ref repo) = layout.tracked_git_repo {
        let trimmed = repo.trim();
        if trimmed.is_empty() {
            next.tracked_git_repo.clear();
        } else if !trimmed.starts_with(r"\\") && !trimmed.starts_with("//") {
            next.tracked_git_repo = trimmed.to_string();
        }
    }
    if let Some(ref folders) = layout.app_folders {
        next.app_folders = folders.clone();
    }
    next.pinned_apps = layout.pinned_apps.clone();
    Ok(next.sanitized())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(tag: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("veliq-layouts-{tag}-{stamp}"))
    }

    fn sample_window(title: &str) -> LayoutWindow {
        LayoutWindow {
            exe_path: r"C:\Apps\Code.exe".into(),
            title: title.into(),
            app_name: "VS Code".into(),
            x: 0,
            y: 0,
            width: 800,
            height: 600,
            minimized: false,
            maximized: false,
            show_cmd: 1,
            placement_flags: 0,
            min_x: 0,
            min_y: 0,
            visual_x: 0,
            visual_y: 0,
            visual_width: 800,
            visual_height: 600,
        }
    }

    #[test]
    fn last_layout_cannot_be_deleted() {
        let dir = temp_dir("last");
        let settings = DockSettings::default();
        let file = load_layouts(&dir, &settings);
        assert!(file.layouts.iter().any(|layout| layout.id == RESUME_ID));
        assert_eq!(file.layouts.iter().filter(|layout| layout.id != RESUME_ID).count(), 1);
        assert!(delete_layout(&dir, &settings, "daily").is_err());
        assert!(delete_layout(&dir, &settings, RESUME_ID).is_err());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn profile_patch_window_edit_duplicate_and_templates_work() {
        let dir = temp_dir("studio");
        let settings = DockSettings::default();
        let file = create_layout(
            &dir,
            &settings,
            "Proje",
            Some(4),
            "VS Code",
            r"C:\Apps\Code.exe",
            "a.ts",
            vec![sample_window("a.ts"), sample_window("b.ts")],
            Vec::new(),
        )
        .unwrap();
        let id = file.active_id.clone();
        assert_eq!(
            file.layouts.iter().find(|l| l.id == id).and_then(|l| l.slot),
            Some(4)
        );

        let updated = update_layout_profile(
            &dir,
            &settings,
            &id,
            LayoutProfilePatch {
                name: Some("Kodlama Ana".into()),
                color: Some("#38BDF8".into()),
                icon: Some("⌘".into()),
                position: Some("left".into()),
                theme: Some("monolith-hud".into()),
                enabled_widgets: Some(vec!["agents".into(), "git".into(), "ports".into()]),
                kit_override: Some("industrial".into()),
                switch_mode: Some("minimize_others".into()),
                tracked_git_repo: Some(r"C:\dev\veliq".into()),
                auto_vibe: Some(true),
                auto_resume_agent: Some("claude".into()),
            },
        )
        .unwrap();
        let edited = updated.layouts.iter().find(|l| l.id == id).unwrap();
        assert_eq!(edited.name, "Kodlama Ana");
        assert_eq!(edited.color, "#38bdf8");
        assert_eq!(edited.icon, "⌘");
        assert_eq!(edited.position, "left");
        assert_eq!(
            edited.enabled_widgets.as_deref(),
            Some(["agents".to_string(), "git".to_string(), "ports".to_string()].as_slice())
        );
        assert_eq!(edited.switch_mode, "minimize_others");
        assert_eq!(edited.kit_override.as_deref(), Some("industrial"));
        assert!(edited.auto_vibe);
        let applied_settings = layout_settings(&updated, &id, settings.clone()).unwrap();
        assert_eq!(applied_settings.active_kit, "industrial");

        // overwrite_layout must preserve per-layout kit_override even when active global kit differs
        let overwritten = overwrite_layout(
            &dir,
            &settings,
            &id,
            "Code",
            r"C:\Apps\code.exe",
            "a.ts",
            vec![sample_window("a.ts"), sample_window("b.ts")],
        )
        .unwrap();
        let after_ow = overwritten.layouts.iter().find(|l| l.id == id).unwrap();
        assert_eq!(after_ow.kit_override.as_deref(), Some("industrial"));

        // Removing window 0 clears focus since a.ts was focused and shifts preview 1.png -> 0.png
        write_window_preview(&dir, &id, 1, b"png-1");
        let after_rm = remove_layout_window(&dir, &settings, &id, 0).unwrap();
        let edited = after_rm.layouts.iter().find(|l| l.id == id).unwrap();
        assert_eq!(edited.windows.len(), 1);
        assert!(edited.focus_exe.is_empty());
        assert_eq!(read_window_preview(&dir, &id, 0).as_deref(), Some(b"png-1".as_slice()));

        let focused = set_layout_focus_window(&dir, &settings, &id, 0).unwrap();
        assert_eq!(
            focused.layouts.iter().find(|l| l.id == id).unwrap().focus_title,
            "b.ts"
        );

        // add_layout_window inserts new window and updates existing matching entry in place
        let added = add_layout_window(
            &dir,
            &settings,
            &id,
            sample_window("c.ts"),
            Some(b"png-c".to_vec()),
        )
        .unwrap();
        assert_eq!(added.layouts.iter().find(|l| l.id == id).unwrap().windows.len(), 2);
        assert_eq!(read_window_preview(&dir, &id, 1).as_deref(), Some(b"png-c".as_slice()));

        let mut updated_c = sample_window("c.ts");
        updated_c.width = 1024;
        let replaced = add_layout_window(&dir, &settings, &id, updated_c, None).unwrap();
        let rep_wins = &replaced.layouts.iter().find(|l| l.id == id).unwrap().windows;
        assert_eq!(rep_wins.len(), 2);
        assert_eq!(rep_wins[1].width, 1024);

        let moded = set_layout_window_mode(&dir, &settings, &id, 1, "maximized").unwrap();
        let mod_win = &moded.layouts.iter().find(|l| l.id == id).unwrap().windows[1];
        assert!(mod_win.maximized && !mod_win.minimized && mod_win.show_cmd == 3);

        let moded = set_layout_window_mode(&dir, &settings, &id, 1, "minimized").unwrap();
        let mod_win = &moded.layouts.iter().find(|l| l.id == id).unwrap().windows[1];
        assert!(mod_win.minimized && !mod_win.maximized && mod_win.show_cmd == 2);

        let duped = duplicate_layout(&dir, &settings, &id).unwrap();
        assert!(duped.layouts.iter().any(|l| l.name == "Kodlama Ana (2)"));

        let cleared = clear_layout_windows(&dir, &settings, &id).unwrap();
        let cl_layout = cleared.layouts.iter().find(|l| l.id == id).unwrap();
        assert!(cl_layout.windows.is_empty());
        assert!(cl_layout.focus_exe.is_empty());
        assert!(read_window_preview(&dir, &id, 0).is_none());

        let templated = create_template_layout(&dir, &settings, "focus").unwrap();
        let focus_tmpl = templated.layouts.last().unwrap();
        assert_eq!(focus_tmpl.name, "Derin Odak");
        assert_eq!(focus_tmpl.switch_mode, "minimize_others");
        assert!(focus_tmpl.auto_vibe);

        let _ = fs::remove_dir_all(dir);
    }
}
