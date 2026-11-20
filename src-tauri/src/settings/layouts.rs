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
    #[serde(default)]
    pub theme: Option<String>,
    #[serde(default)]
    pub enabled_widgets: Option<Vec<String>>,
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

fn path(dir: &PathBuf) -> PathBuf {
    dir.join("dock_layouts.json")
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
            "daily", "Günlük", 0, settings, note_ids, "", "", "", Vec::new(), Vec::new(),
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
        capture(RESUME_ID, RESUME_NAME, 4, settings, Vec::new(), "", "", "", Vec::new(), Vec::new()),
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
    pins: Vec<LayoutPin>,
) -> WorkLayout {
    WorkLayout {
        id: id.to_string(),
        name: name.to_string(),
        color: palette(color_index),
        updated_at: now_secs(),
        position: settings.position.clone(),
        layout_style: settings.layout_style.clone(),
        edge_panel_side: settings.edge_panel_side.clone(),
        theme: Some(settings.theme.clone()),
        enabled_widgets: Some(settings.enabled_widgets.clone()),
        pinned_apps: settings.pinned_apps.clone(),
        note_ids,
        focus_label: focus_label.to_string(),
        focus_exe: focus_exe.to_string(),
        focus_title: focus_title.to_string(),
        windows,
        pins,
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
    pins: Vec<LayoutPin>,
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
        pins,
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
    let pins = file.layouts[index].pins.clone();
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
        pins,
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
    dir: &PathBuf,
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

pub fn remove_pin(dir: &PathBuf, settings: &DockSettings, id: &str, index: usize) -> Result<WorkLayoutFile, String> {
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
    "bat", "cmd", "ps1", "psm1", "psd1", "vbs", "vbe", "js", "jse", "wsf", "wsh", "hta",
    "msi", "msp", "lnk", "scr", "cpl", "pif", "com", "reg", "inf", "msc", "jar",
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
    next.pinned_apps = layout.pinned_apps.clone();
    Ok(next.sanitized())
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
