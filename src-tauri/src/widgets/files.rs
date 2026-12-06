use base64::Engine;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickPlace {
    pub id: String,
    pub label: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveInfo {
    pub letter: String,
    pub path: String,
    pub free_gb: f64,
    pub total_gb: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BreadcrumbPart {
    pub label: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size_bytes: u64,
    pub modified_ms: u64,
    pub ext: String,
    pub hidden: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryListing {
    pub current_path: String,
    pub parent_path: Option<String>,
    pub breadcrumbs: Vec<BreadcrumbPart>,
    pub quick_places: Vec<QuickPlace>,
    pub drives: Vec<DriveInfo>,
    pub entries: Vec<FileEntry>,
    pub total_dirs: usize,
    pub total_files: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FilePreviewResult {
    pub path: String,
    pub name: String,
    pub kind: String, // "text" | "image" | "binary" | "dir"
    pub size_bytes: u64,
    pub ext: String,
    pub text_content: Option<String>,
    pub image_data_url: Option<String>,
    pub image_width: Option<u32>,
    pub image_height: Option<u32>,
    pub line_count: Option<usize>,
    pub language: Option<String>,
    pub dir_subdirs: Option<usize>,
    pub dir_files: Option<usize>,
    pub dir_sample: Vec<String>,
    pub truncated: bool,
}

fn user_home_dir() -> PathBuf {
    std::env::var("USERPROFILE")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("C:\\"))
}

pub fn quick_places() -> Vec<QuickPlace> {
    let home = user_home_dir();
    let mut out = Vec::new();
    let candidates = [
        ("home", "Home", home.clone()),
        ("desktop", "Desktop", home.join("Desktop")),
        ("downloads", "Downloads", home.join("Downloads")),
        ("documents", "Documents", home.join("Documents")),
        ("pictures", "Pictures", home.join("Pictures")),
        ("projects", "Projects", home.join("Desktop").join("Projects")),
        ("dev", "Code", home.join("source").join("repos")),
    ];
    for (id, label, path) in candidates {
        if path.is_dir() {
            out.push(QuickPlace {
                id: id.into(),
                label: label.into(),
                path: path.to_string_lossy().to_string(),
            });
        }
    }
    out
}

#[cfg(windows)]
pub fn list_drives() -> Vec<DriveInfo> {
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::{GetDiskFreeSpaceExW, GetLogicalDrives};

    let mask = unsafe { GetLogicalDrives() };
    let mut drives = Vec::new();
    for i in 0..26u32 {
        if (mask & (1 << i)) == 0 {
            continue;
        }
        let letter = (b'A' + i as u8) as char;
        let root = format!("{letter}:\\");
        let wide: Vec<u16> = root.encode_utf16().chain(std::iter::once(0)).collect();
        let mut free_avail = 0u64;
        let mut total_bytes = 0u64;
        let mut total_free = 0u64;
        let ok = unsafe {
            GetDiskFreeSpaceExW(
                PCWSTR(wide.as_ptr()),
                Some(&mut free_avail),
                Some(&mut total_bytes),
                Some(&mut total_free),
            )
            .is_ok()
        };
        if ok && total_bytes > 0 {
            let gb = 1024.0 * 1024.0 * 1024.0;
            drives.push(DriveInfo {
                letter: format!("{letter}:"),
                path: root,
                free_gb: ((free_avail as f64 / gb) * 10.0).round() / 10.0,
                total_gb: ((total_bytes as f64 / gb) * 10.0).round() / 10.0,
            });
        }
    }
    drives
}

#[cfg(not(windows))]
pub fn list_drives() -> Vec<DriveInfo> {
    Vec::new()
}

fn build_breadcrumbs(path: &Path) -> Vec<BreadcrumbPart> {
    let mut parts = Vec::new();
    let mut accum = PathBuf::new();
    for comp in path.components() {
        accum.push(comp.as_os_str());
        if matches!(comp, std::path::Component::RootDir) {
            continue;
        }
        let label = comp.as_os_str().to_string_lossy().to_string();
        let clean_label = label.trim_end_matches('\\').to_string();
        let crumb_path = if matches!(comp, std::path::Component::Prefix(_)) {
            format!("{}\\", clean_label)
        } else {
            accum.to_string_lossy().to_string()
        };
        parts.push(BreadcrumbPart {
            label: if clean_label.is_empty() {
                label
            } else {
                clean_label
            },
            path: crumb_path,
        });
    }
    parts
}

#[cfg(windows)]
fn is_hidden_entry(name: &str, meta: &std::fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const FILE_ATTRIBUTE_HIDDEN: u32 = 0x2;
    const FILE_ATTRIBUTE_SYSTEM: u32 = 0x4;
    let attrs = meta.file_attributes();
    name.starts_with('.') || (attrs & (FILE_ATTRIBUTE_HIDDEN | FILE_ATTRIBUTE_SYSTEM)) != 0
}

#[cfg(not(windows))]
fn is_hidden_entry(name: &str, _meta: &std::fs::Metadata) -> bool {
    name.starts_with('.')
}

pub fn list_directory_detailed(
    path: Option<String>,
    show_hidden: bool,
) -> Result<DirectoryListing, String> {
    let target = match path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some("home") => user_home_dir(),
        Some("desktop") => user_home_dir().join("Desktop"),
        Some("downloads") => user_home_dir().join("Downloads"),
        Some("documents") => user_home_dir().join("Documents"),
        Some("pictures") => user_home_dir().join("Pictures"),
        Some(raw) => PathBuf::from(raw),
        None => user_home_dir(),
    };

    if !target.is_dir() {
        return Err(format!("Directory does not exist: {}", target.display()));
    }

    let read_dir = std::fs::read_dir(&target)
        .map_err(|e| format!("Cannot read directory {}: {e}", target.display()))?;

    let mut entries = Vec::new();
    for entry in read_dir.flatten() {
        let p = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        let hidden = is_hidden_entry(&name, &meta);
        if hidden && !show_hidden {
            continue;
        }
        let is_dir = meta.is_dir();
        let size_bytes = if is_dir { 0 } else { meta.len() };
        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        let ext = if is_dir {
            String::new()
        } else {
            p.extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_ascii_lowercase()
        };
        entries.push(FileEntry {
            name,
            path: p.to_string_lossy().to_string(),
            is_dir,
            size_bytes,
            modified_ms,
            ext,
            hidden,
        });
    }

    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
    });

    let total_dirs = entries.iter().filter(|e| e.is_dir).count();
    let total_files = entries.len().saturating_sub(total_dirs);

    if entries.len() > 600 {
        entries.truncate(600);
    }
    let parent_path = target
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .map(|p| p.to_string_lossy().to_string());

    Ok(DirectoryListing {
        current_path: target.to_string_lossy().to_string(),
        parent_path,
        breadcrumbs: build_breadcrumbs(&target),
        quick_places: quick_places(),
        drives: list_drives(),
        entries,
        total_dirs,
        total_files,
    })
}

fn detect_language_label(ext: &str, name: &str) -> &'static str {
    match ext {
        "ts" | "tsx" => "TypeScript",
        "js" | "jsx" | "mjs" | "cjs" => "JavaScript",
        "rs" => "Rust",
        "py" => "Python",
        "json" | "jsonc" => "JSON",
        "md" | "markdown" => "Markdown",
        "css" | "scss" => "CSS",
        "html" | "xml" => "HTML",
        "toml" => "TOML",
        "yaml" | "yml" => "YAML",
        "sql" => "SQL",
        "ps1" => "PowerShell",
        "sh" | "bash" | "zsh" => "Shell",
        "go" => "Go",
        "c" | "h" => "C",
        "cpp" | "hpp" => "C++",
        "cs" => "C#",
        "java" => "Java",
        "env" | "ini" | "cfg" | "conf" => "Config",
        "log" => "Log",
        _ if name.eq_ignore_ascii_case("dockerfile") => "Docker",
        _ if name.eq_ignore_ascii_case("makefile") => "Makefile",
        _ => "Text",
    }
}

pub fn read_file_preview(path: &str) -> Result<FilePreviewResult, String> {
    let p = PathBuf::from(path);
    let meta = std::fs::metadata(&p).map_err(|e| format!("Metadata failed: {e}"))?;
    let name = p
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(path)
        .to_string();
    if meta.is_dir() {
        let mut subdirs = 0usize;
        let mut files = 0usize;
        let mut sample = Vec::new();
        let mut dir_truncated = false;
        if let Ok(rd) = std::fs::read_dir(&p) {
            for (idx, ent) in rd.flatten().enumerate() {
                if idx >= 240 {
                    dir_truncated = true;
                    break;
                }
                let is_d = ent.file_type().map(|t| t.is_dir()).unwrap_or(false);
                if is_d {
                    subdirs += 1;
                } else {
                    files += 1;
                }
                if sample.len() < 10 {
                    let n = ent.file_name().to_string_lossy().to_string();
                    sample.push(if is_d { format!("{n}/") } else { n });
                }
            }
        }
        return Ok(FilePreviewResult {
            path: path.to_string(),
            name,
            kind: "dir".into(),
            size_bytes: 0,
            ext: String::new(),
            text_content: None,
            image_data_url: None,
            image_width: None,
            image_height: None,
            line_count: None,
            language: None,
            dir_subdirs: Some(subdirs),
            dir_files: Some(files),
            dir_sample: sample,
            truncated: dir_truncated,
        });
    }

    let size_bytes = meta.len();
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    if ext == "svg" && size_bytes <= 2_000_000 {
        if let Ok(bytes) = std::fs::read(&p) {
            let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
            return Ok(FilePreviewResult {
                path: path.to_string(),
                name,
                kind: "image".into(),
                size_bytes,
                ext,
                text_content: None,
                image_data_url: Some(format!("data:image/svg+xml;base64,{b64}")),
                image_width: None,
                image_height: None,
                line_count: None,
                language: Some("SVG".into()),
                dir_subdirs: None,
                dir_files: None,
                dir_sample: Vec::new(),
                truncated: false,
            });
        }
    }

    let is_image = matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" | "ico");
    if is_image && size_bytes <= 14_000_000 {
        if let Ok(bytes) = std::fs::read(&p) {
            let mut img_w = None;
            let mut img_h = None;
            let mut data_url: Option<String> = None;

            if let Ok(decoded) = image::load_from_memory(&bytes) {
                img_w = Some(decoded.width());
                img_h = Some(decoded.height());
                if size_bytes > 1_800_000 || decoded.width() > 1280 || decoded.height() > 1280 {
                    let thumb = decoded.thumbnail(1280, 1280);
                    let mut out = Vec::new();
                    let mut cursor = std::io::Cursor::new(&mut out);
                    if thumb.write_to(&mut cursor, image::ImageFormat::Png).is_ok() {
                        let b64 = base64::engine::general_purpose::STANDARD.encode(out);
                        data_url = Some(format!("data:image/png;base64,{b64}"));
                    }
                }
            }

            if data_url.is_none() {
                let mime = match ext.as_str() {
                    "jpg" | "jpeg" => "image/jpeg",
                    "webp" => "image/webp",
                    "gif" => "image/gif",
                    "bmp" => "image/bmp",
                    "ico" => "image/x-icon",
                    _ => "image/png",
                };
                let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
                data_url = Some(format!("data:{mime};base64,{b64}"));
            }

            return Ok(FilePreviewResult {
                path: path.to_string(),
                name,
                kind: "image".into(),
                size_bytes,
                ext,
                text_content: None,
                image_data_url: data_url,
                image_width: img_w,
                image_height: img_h,
                line_count: None,
                language: None,
                dir_subdirs: None,
                dir_files: None,
                dir_sample: Vec::new(),
                truncated: false,
            });
        }
    }

    let is_text = matches!(
        ext.as_str(),
        "txt"
            | "md"
            | "markdown"
            | "json"
            | "jsonc"
            | "ts"
            | "tsx"
            | "js"
            | "jsx"
            | "mjs"
            | "cjs"
            | "rs"
            | "toml"
            | "yaml"
            | "yml"
            | "css"
            | "scss"
            | "html"
            | "xml"
            | "py"
            | "go"
            | "java"
            | "c"
            | "cpp"
            | "h"
            | "hpp"
            | "cs"
            | "sql"
            | "sh"
            | "ps1"
            | "bat"
            | "cmd"
            | "ini"
            | "cfg"
            | "conf"
            | "env"
            | "log"
            | "csv"
            | "gitignore"
            | "lock"
    ) || name.starts_with('.')
        || name.eq_ignore_ascii_case("dockerfile")
        || name.eq_ignore_ascii_case("makefile");

    if is_text {
        use std::io::Read;
        let mut f = std::fs::File::open(&p).map_err(|e| format!("Open failed: {e}"))?;
        const MAX_PREVIEW: usize = 36_864;
        let mut buf = vec![0u8; MAX_PREVIEW];
        let n = f.read(&mut buf).map_err(|e| format!("Read failed: {e}"))?;
        buf.truncate(n);
        let text = String::from_utf8_lossy(&buf).to_string();
        let lines = text.lines().count();
        let lang = detect_language_label(&ext, &name).to_string();
        return Ok(FilePreviewResult {
            path: path.to_string(),
            name,
            kind: "text".into(),
            size_bytes,
            ext,
            text_content: Some(text),
            image_data_url: None,
            image_width: None,
            image_height: None,
            line_count: Some(lines),
            language: Some(lang),
            dir_subdirs: None,
            dir_files: None,
            dir_sample: Vec::new(),
            truncated: size_bytes as usize > n,
        });
    }

    Ok(FilePreviewResult {
        path: path.to_string(),
        name,
        kind: "binary".into(),
        size_bytes,
        ext,
        text_content: None,
        image_data_url: None,
        image_width: None,
        image_height: None,
        line_count: None,
        language: None,
        dir_subdirs: None,
        dir_files: None,
        dir_sample: Vec::new(),
        truncated: false,
    })
}

fn validate_win_entry_name(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Name cannot be empty.".into());
    }
    if trimmed == "." || trimmed == ".." {
        return Err("Invalid relative name.".into());
    }
    if trimmed.ends_with('.') || trimmed.ends_with(' ') {
        return Err("Windows filenames cannot end with a dot or space.".into());
    }
    if trimmed
        .chars()
        .any(|c| matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control())
    {
        return Err("Name contains invalid Windows filename characters.".into());
    }
    let stem = trimmed
        .split('.')
        .next()
        .unwrap_or("")
        .to_ascii_uppercase();
    const RESERVED: &[&str] = &[
        "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7",
        "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ];
    if RESERVED.contains(&stem.as_str()) {
        return Err(format!("'{trimmed}' is a reserved Windows device name."));
    }
    Ok(trimmed.to_string())
}

pub fn create_directory_at(parent: &str, name: &str) -> Result<String, String> {
    let clean = validate_win_entry_name(name)?;
    let target = PathBuf::from(parent).join(&clean);
    if target.exists() {
        return Err(format!("'{clean}' already exists."));
    }
    std::fs::create_dir(&target).map_err(|e| format!("Create folder failed: {e}"))?;
    Ok(target.to_string_lossy().to_string())
}

pub fn rename_entry(path: &str, new_name: &str) -> Result<String, String> {
    let clean = validate_win_entry_name(new_name)?;
    let src = PathBuf::from(path);
    let Some(parent) = src.parent() else {
        return Err("Cannot determine parent folder.".into());
    };
    let dst = parent.join(&clean);
    if dst.exists() && !src.to_string_lossy().eq_ignore_ascii_case(&dst.to_string_lossy()) {
        return Err(format!("'{clean}' already exists."));
    }
    std::fs::rename(&src, &dst).map_err(|e| format!("Rename failed: {e}"))?;
    Ok(dst.to_string_lossy().to_string())
}

/// Moves a file or folder safely to the Windows Recycle Bin (`FO_DELETE` + `FOF_ALLOWUNDO`).
#[cfg(windows)]
pub fn delete_to_trash(path: &str) -> Result<(), String> {
    use windows::core::PCWSTR;
    use windows::Win32::UI::Shell::{
        SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, FO_DELETE,
        SHFILEOPSTRUCTW,
    };

    if path.contains('\0') || path.contains('*') || path.contains('?') {
        return Err("Invalid path characters for Recycle Bin delete.".into());
    }
    let canon = std::fs::canonicalize(path)
        .map_err(|e| format!("Target path not found: {e}"))?;
    let clean_str = canon
        .to_string_lossy()
        .trim_start_matches("\\\\?\\")
        .replace('/', "\\");

    // Double-null-terminated UTF-16 string required by SHFileOperationW
    let mut wide: Vec<u16> = clean_str.encode_utf16().collect();
    wide.push(0);
    wide.push(0);

    let mut op = SHFILEOPSTRUCTW {
        hwnd: Default::default(),
        wFunc: FO_DELETE,
        pFrom: PCWSTR(wide.as_ptr()),
        pTo: PCWSTR::null(),
        fFlags: (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI).0 as u16,
        fAnyOperationsAborted: Default::default(),
        hNameMappings: std::ptr::null_mut(),
        lpszProgressTitle: PCWSTR::null(),
    };

    let code = unsafe { SHFileOperationW(&mut op) };
    if code != 0 {
        return Err(format!("Recycle Bin delete failed (code {code})."));
    }
    if op.fAnyOperationsAborted.as_bool() {
        return Err("Recycle Bin operation was aborted.".into());
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn delete_to_trash(path: &str) -> Result<(), String> {
    let p = PathBuf::from(path);
    if p.is_dir() {
        std::fs::remove_dir_all(&p).map_err(|e| e.to_string())
    } else {
        std::fs::remove_file(&p).map_err(|e| e.to_string())
    }
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dst)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let ty = entry.file_type()?;
        if ty.is_symlink() {
            continue;
        }
        let target = dst.join(entry.file_name());
        if ty.is_dir() {
            copy_dir_recursive(&entry.path(), &target)?;
        } else {
            std::fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

fn unique_copy_path(dest_dir: &Path, src: &Path) -> PathBuf {
    let stem = src.file_stem().and_then(|s| s.to_str()).unwrap_or("copy");
    let ext = src.extension().and_then(|s| s.to_str());
    for n in 1..=999usize {
        let suffix = if n == 1 {
            " - copy".to_string()
        } else {
            format!(" - copy ({n})")
        };
        let candidate = match ext {
            Some(e) if !e.is_empty() => dest_dir.join(format!("{stem}{suffix}.{e}")),
            _ => dest_dir.join(format!("{stem}{suffix}")),
        };
        if !candidate.exists() {
            return candidate;
        }
    }
    dest_dir.join(format!("{stem} - copy-overflow"))
}

pub fn copy_or_move_entry(src_path: &str, dest_dir: &str, is_move: bool) -> Result<String, String> {
    let src = std::fs::canonicalize(src_path).map_err(|e| format!("Source not found: {e}"))?;
    let dest = std::fs::canonicalize(dest_dir).map_err(|e| format!("Destination not found: {e}"))?;
    if !dest.is_dir() {
        return Err("Destination must be a directory.".into());
    }
    if src.is_dir() && (dest == src || dest.starts_with(&src)) {
        return Err("Cannot copy or move a folder into itself.".into());
    }

    let Some(file_name) = src.file_name() else {
        return Err("Invalid source path.".into());
    };
    let mut dst = dest.join(file_name);
    let same_target = dst.exists()
        && std::fs::canonicalize(&dst)
            .map(|c| c == src)
            .unwrap_or(false);

    if same_target {
        if is_move {
            return Ok(src.to_string_lossy().trim_start_matches("\\\\?\\").to_string());
        }
        dst = unique_copy_path(&dest, &src);
    } else if dst.exists() {
        if is_move {
            return Err(format!(
                "Destination '{}' already exists.",
                file_name.to_string_lossy()
            ));
        }
        dst = unique_copy_path(&dest, &src);
    }

    if is_move {
        if std::fs::rename(&src, &dst).is_err() {
            if src.is_dir() {
                copy_dir_recursive(&src, &dst).map_err(|e| format!("Move folder failed: {e}"))?;
                std::fs::remove_dir_all(&src).map_err(|e| format!("Cleanup source failed: {e}"))?;
            } else {
                std::fs::copy(&src, &dst).map_err(|e| format!("Move file failed: {e}"))?;
                std::fs::remove_file(&src).map_err(|e| format!("Cleanup source failed: {e}"))?;
            }
        }
    } else if src.is_dir() {
        copy_dir_recursive(&src, &dst).map_err(|e| format!("Copy folder failed: {e}"))?;
    } else {
        std::fs::copy(&src, &dst).map_err(|e| format!("Copy file failed: {e}"))?;
    }
    Ok(dst.to_string_lossy().trim_start_matches("\\\\?\\").to_string())
}

#[cfg(windows)]
fn shell_execute_open(path: &str) -> Result<(), String> {
    use windows::core::PCWSTR;
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let trimmed = path.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err("Empty or invalid path.".into());
    }
    let verb: Vec<u16> = "open".encode_utf16().chain(std::iter::once(0)).collect();
    let target: Vec<u16> = trimmed.encode_utf16().chain(std::iter::once(0)).collect();
    let res = unsafe {
        ShellExecuteW(
            None,
            PCWSTR(verb.as_ptr()),
            PCWSTR(target.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    if (res.0 as isize) <= 32 {
        return Err(format!("ShellExecuteW failed (code {})", res.0 as isize));
    }
    Ok(())
}

pub fn open_path_default(path: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        shell_execute_open(path)?;
    }
    Ok(())
}

#[cfg(windows)]
fn resolve_editor_exe(tool: &str) -> Option<PathBuf> {
    let local = std::env::var("LOCALAPPDATA").ok();
    let pf = std::env::var("ProgramFiles").ok();
    let mut candidates = Vec::new();
    match tool {
        "code" => {
            if let Some(ref l) = local {
                candidates.push(PathBuf::from(l).join("Programs\\Microsoft VS Code\\Code.exe"));
            }
            if let Some(ref p) = pf {
                candidates.push(PathBuf::from(p).join("Microsoft VS Code\\Code.exe"));
            }
        }
        "cursor" => {
            if let Some(ref l) = local {
                candidates.push(PathBuf::from(l).join("Programs\\cursor\\Cursor.exe"));
            }
        }
        _ => {}
    }
    candidates.into_iter().find(|p| p.is_file())
}

pub fn open_path_in_tool(path: &str, tool: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        let p = PathBuf::from(path);
        let dir = if p.is_dir() {
            p.clone()
        } else {
            p.parent().map(Path::to_path_buf).unwrap_or_else(|| p.clone())
        };
        let dir_str = dir.to_string_lossy().to_string();
        match tool {
            "terminal" => {
                let wt = std::process::Command::new("wt.exe")
                    .args(["-d", &dir_str])
                    .spawn();
                if wt.is_err() {
                    std::process::Command::new("powershell.exe")
                        .current_dir(&dir)
                        .spawn()
                        .map_err(|e| format!("Terminal launch failed: {e}"))?;
                }
            }
            "code" | "cursor" => {
                if let Some(exe) = resolve_editor_exe(tool) {
                    std::process::Command::new(exe)
                        .arg(path)
                        .spawn()
                        .map_err(|e| format!("{tool} launch failed: {e}"))?;
                } else {
                    return Err(format!(
                        "{} executable not found in standard install locations.",
                        if tool == "code" { "VS Code" } else { "Cursor" }
                    ));
                }
            }
            _ => {
                std::process::Command::new("explorer.exe")
                    .arg(&dir_str)
                    .spawn()
                    .map_err(|e| format!("Explorer launch failed: {e}"))?;
            }
        }
    }
    Ok(())
}
