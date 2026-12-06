use crate::agents::model::{now_epoch_secs, now_iso_utc};
use crate::agents::PendingApprovalHub;
use crate::agents::store::AgentStore;
use crate::integrations::local_ai::{
    analyze_doc_in_picodocs, run_quick_assist, speak_via_picovoice, transcribe_via_picovoice,
    upload_doc_to_picodocs,
};
use crate::integrations::smart_notes::{
    default_veliq_notes_dir, detect_obsidian_vaults, export_smart_note, synthesize_smart_note,
};
use crate::settings::layouts::WorkLayout;
use crate::widgets::git::probe_git_workspace;
use crate::widgets::notes::{load_notes, save_notes, QuickNote};
use crate::widgets::ports::scan_listening_dev_ports;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, UNIX_EPOCH};
use tracing::info;

const AUTOMATIONS_FILE: &str = "automations.json";
const MAX_RUN_LOGS: usize = 30;
const DOC_EXTS: &[&str] = &["pdf", "docx", "txt", "md"];
const VOICE_EXTS: &[&str] = &["wav", "mp3", "m4a", "ogg", "flac", "webm"];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MorningBriefConfig {
    pub enabled: bool,
    pub time_hhmm: String,
    pub speak_aloud: bool,
    pub require_approval: bool,
    #[serde(default)]
    pub last_run_date: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocsWatcherConfig {
    pub enabled: bool,
    pub watch_dir: String,
    pub output_dir: String,
    pub require_approval: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceToTasksConfig {
    pub enabled: bool,
    pub watch_dir: String,
    pub target_workspace: String,
    pub language: String,
    pub require_approval: bool,
    #[serde(default = "default_note_destination")]
    pub note_destination: String, // "obsidian" | "markdown" | "onenote" | "dock"
    #[serde(default)]
    pub notes_dir: String,
    #[serde(default)]
    pub also_sync_onenote: bool,
}

fn default_note_destination() -> String {
    if !detect_obsidian_vaults().is_empty() {
        "obsidian".to_string()
    } else {
        "markdown".to_string()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HitlGateConfig {
    pub default_timeout_secs: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationRunLog {
    pub id: String,
    pub flow_id: String, // "morning_brief" | "docs_watcher" | "voice_to_tasks" | "hitl_gate"
    pub title: String,
    pub status: String, // "running" | "waiting_approval" | "done" | "denied" | "error"
    pub summary: String,
    #[serde(default)]
    pub output_path: Option<String>,
    #[serde(default)]
    pub audio_url: Option<String>,
    #[serde(default)]
    pub tasks_created: u32,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationsConfig {
    pub morning_brief: MorningBriefConfig,
    pub docs_watcher: DocsWatcherConfig,
    pub voice_to_tasks: VoiceToTasksConfig,
    pub hitl_gate: HitlGateConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct PersistedAutomations {
    config: Option<AutomationsConfig>,
    #[serde(default)]
    runs: Vec<AutomationRunLog>,
    #[serde(default)]
    processed_files: HashMap<String, u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationsSnapshot {
    pub config: AutomationsConfig,
    pub runs: Vec<AutomationRunLog>,
}

pub fn default_veliq_inbox_root() -> PathBuf {
    if let Ok(profile) = std::env::var("USERPROFILE") {
        PathBuf::from(profile).join("Documents").join("VELIQ")
    } else {
        PathBuf::from("C:\\VELIQ")
    }
}

impl Default for AutomationsConfig {
    fn default() -> Self {
        let root = default_veliq_inbox_root();
        Self {
            morning_brief: MorningBriefConfig {
                enabled: false,
                time_hhmm: "08:45".to_string(),
                speak_aloud: false,
                require_approval: false,
                last_run_date: None,
            },
            docs_watcher: DocsWatcherConfig {
                enabled: false,
                watch_dir: root.join("Inbox_Docs").to_string_lossy().to_string(),
                output_dir: root.join("Reports").to_string_lossy().to_string(),
                require_approval: false,
            },
            voice_to_tasks: VoiceToTasksConfig {
                enabled: false,
                watch_dir: root.join("Inbox_Voice").to_string_lossy().to_string(),
                target_workspace: root.to_string_lossy().to_string(),
                language: "tr".to_string(),
                require_approval: true,
                note_destination: default_note_destination(),
                notes_dir: detect_obsidian_vaults()
                    .into_iter()
                    .next()
                    .map(|v| v.path)
                    .unwrap_or_else(|| default_veliq_notes_dir().to_string_lossy().to_string()),
                also_sync_onenote: false,
            },
            hitl_gate: HitlGateConfig {
                default_timeout_secs: 60,
            },
        }
    }
}

impl AutomationsConfig {
    pub fn sanitized(mut self) -> Self {
        let trimmed_time = self.morning_brief.time_hhmm.trim();
        let valid_time = trimmed_time.len() == 5
            && trimmed_time.as_bytes().get(2) == Some(&b':')
            && trimmed_time[0..2].parse::<u32>().map(|h| h < 24).unwrap_or(false)
            && trimmed_time[3..5].parse::<u32>().map(|m| m < 60).unwrap_or(false);
        if !valid_time {
            self.morning_brief.time_hhmm = "08:45".to_string();
        }
        let root = default_veliq_inbox_root();
        if self.docs_watcher.watch_dir.trim().is_empty() {
            self.docs_watcher.watch_dir = root.join("Inbox_Docs").to_string_lossy().to_string();
        }
        if self.docs_watcher.output_dir.trim().is_empty() {
            self.docs_watcher.output_dir = root.join("Reports").to_string_lossy().to_string();
        }
        if self.voice_to_tasks.watch_dir.trim().is_empty() {
            self.voice_to_tasks.watch_dir = root.join("Inbox_Voice").to_string_lossy().to_string();
        }
        if self.voice_to_tasks.language.trim().is_empty() {
            self.voice_to_tasks.language = "tr".to_string();
        }
        if !matches!(
            self.voice_to_tasks.note_destination.as_str(),
            "obsidian" | "markdown" | "onenote" | "dock"
        ) {
            self.voice_to_tasks.note_destination = default_note_destination();
        }
        if self.voice_to_tasks.notes_dir.trim().is_empty() {
            self.voice_to_tasks.notes_dir = detect_obsidian_vaults()
                .into_iter()
                .next()
                .map(|v| v.path)
                .unwrap_or_else(|| default_veliq_notes_dir().to_string_lossy().to_string());
        }
        self.hitl_gate.default_timeout_secs = self.hitl_gate.default_timeout_secs.clamp(10, 300);
        self
    }
}

pub struct AutomationsManager {
    data_dir: PathBuf,
    inner: Mutex<AutomationsInner>,
}

struct AutomationsInner {
    config: AutomationsConfig,
    runs: Vec<AutomationRunLog>,
    processed_files: HashMap<String, u64>,
    in_flight: HashMap<String, bool>,
}

impl AutomationsManager {
    pub fn new(app_data_dir: PathBuf) -> Self {
        let path = app_data_dir.join(AUTOMATIONS_FILE);
        let persisted: PersistedAutomations = fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        let config = persisted.config.unwrap_or_default().sanitized();
        let mut runs = persisted.runs;
        if runs.len() > MAX_RUN_LOGS {
            runs.truncate(MAX_RUN_LOGS);
        }
        Self {
            data_dir: app_data_dir,
            inner: Mutex::new(AutomationsInner {
                config,
                runs,
                processed_files: persisted.processed_files,
                in_flight: HashMap::new(),
            }),
        }
    }

    pub fn snapshot(&self) -> AutomationsSnapshot {
        let guard = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        AutomationsSnapshot {
            config: guard.config.clone(),
            runs: guard.runs.clone(),
        }
    }

    pub fn update_config(&self, next: AutomationsConfig) -> AutomationsSnapshot {
        let clean = next.sanitized();
        // Ensure watched & output directories exist when enabled
        if clean.docs_watcher.enabled {
            let _ = fs::create_dir_all(&clean.docs_watcher.watch_dir);
            let _ = fs::create_dir_all(&clean.docs_watcher.output_dir);
        }
        if clean.voice_to_tasks.enabled {
            let _ = fs::create_dir_all(&clean.voice_to_tasks.watch_dir);
        }
        let mut guard = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        guard.config = clean;
        self.save_locked(&guard);
        AutomationsSnapshot {
            config: guard.config.clone(),
            runs: guard.runs.clone(),
        }
    }

    pub fn clear_runs(&self) -> AutomationsSnapshot {
        let mut guard = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        guard.runs.clear();
        self.save_locked(&guard);
        AutomationsSnapshot {
            config: guard.config.clone(),
            runs: guard.runs.clone(),
        }
    }

    pub fn push_run(&self, log: AutomationRunLog) {
        let mut guard = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        if let Some(existing) = guard.runs.iter_mut().find(|r| r.id == log.id) {
            *existing = log;
        } else {
            guard.runs.insert(0, log);
            if guard.runs.len() > MAX_RUN_LOGS {
                guard.runs.truncate(MAX_RUN_LOGS);
            }
        }
        self.save_locked(&guard);
    }

    pub fn mark_morning_brief_date(&self, date: &str) {
        let mut guard = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        guard.config.morning_brief.last_run_date = Some(date.to_string());
        self.save_locked(&guard);
    }

    #[cfg(test)]
    pub fn claim_new_files(&self, dir: &str, allowed_exts: &[&str]) -> Vec<PathBuf> {
        self.claim_new_files_with_min_age(dir, allowed_exts, 0)
    }

    pub fn claim_new_files_with_min_age(
        &self,
        dir: &str,
        allowed_exts: &[&str],
        min_age_secs: u64,
    ) -> Vec<PathBuf> {
        let path = Path::new(dir);
        if !path.is_dir() {
            return Vec::new();
        }
        let Ok(entries) = fs::read_dir(path) else {
            return Vec::new();
        };
        let now_secs = now_epoch_secs().max(0) as u64;
        let mut guard = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        let mut ready = Vec::new();
        for entry in entries.flatten() {
            let p = entry.path();
            if !p.is_file() {
                continue;
            }
            let Some(name) = p.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if name.starts_with('.') || name.starts_with("~$") || name.ends_with("_veliq_brief.md") {
                continue;
            }
            let ext = p
                .extension()
                .and_then(|e| e.to_str())
                .map(|s| s.to_ascii_lowercase())
                .unwrap_or_default();
            if !allowed_exts.iter().any(|&a| a == ext) {
                continue;
            }
            let mtime = entry
                .metadata()
                .ok()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or(0);
            if min_age_secs > 0 && now_secs.saturating_sub(mtime) < min_age_secs {
                // File is still settling (Explorer copy may still be writing bytes); check next tick.
                continue;
            }
            let key = p.to_string_lossy().to_string();
            if guard.in_flight.get(&key).copied().unwrap_or(false) {
                continue;
            }
            if guard.processed_files.get(&key).copied() == Some(mtime) {
                continue;
            }
            guard.in_flight.insert(key.clone(), true);
            guard.processed_files.insert(key, mtime);
            ready.push(p);
        }
        if !ready.is_empty() {
            self.save_locked(&guard);
        }
        ready
    }

    pub fn unmark_file(&self, file_path: &Path) {
        let mut guard = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        let key = file_path.to_string_lossy().to_string();
        guard.in_flight.remove(&key);
        guard.processed_files.remove(&key);
        self.save_locked(&guard);
    }

    pub fn data_dir(&self) -> &PathBuf {
        &self.data_dir
    }

    pub fn release_in_flight(&self, file_path: &Path) {
        let mut guard = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        guard.in_flight.remove(&file_path.to_string_lossy().to_string());
    }

    fn save_locked(&self, guard: &AutomationsInner) {
        let payload = PersistedAutomations {
            config: Some(guard.config.clone()),
            runs: guard.runs.clone(),
            processed_files: guard.processed_files.clone(),
        };
        if let Ok(json) = serde_json::to_string_pretty(&payload) {
            let _ = fs::create_dir_all(&self.data_dir);
            let _ = fs::write(self.data_dir.join(AUTOMATIONS_FILE), json);
        }
    }
}

/// Returns local (YYYY-MM-DD, HH:MM) using Windows GetLocalTime (zero external chrono dependency).
pub fn current_local_date_and_hhmm() -> (String, String) {
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::SYSTEMTIME;
        use windows::Win32::System::SystemInformation::GetLocalTime;
        let st: SYSTEMTIME = unsafe { GetLocalTime() };
        (
            format!("{:04}-{:02}-{:02}", st.wYear, st.wMonth, st.wDay),
            format!("{:02}:{:02}", st.wHour, st.wMinute),
        )
    }
    #[cfg(not(windows))]
    {
        let iso = now_iso_utc();
        (
            iso.get(0..10).unwrap_or("2026-01-01").to_string(),
            iso.get(11..16).unwrap_or("08:45").to_string(),
        )
    }
}

/// Blocks waiting for a real Human-in-the-Loop Allow / Deny decision on the VELIQ Dock & Companion.
pub fn request_human_approval<F>(
    store: &AgentStore,
    approval_hub: &PendingApprovalHub,
    title: &str,
    summary: &str,
    workspace_path: Option<&str>,
    timeout_secs: u64,
    emit_agents: &F,
) -> Result<bool, String>
where
    F: Fn(crate::agents::model::AgentCenterSnapshot),
{
    let timeout = timeout_secs.clamp(10, 300);
    let session_id = format!("flow-hitl-{}", now_epoch_secs());
    let item = store.open_pending_approval(
        &session_id,
        "veliq-flow",
        workspace_path,
        title,
        summary,
        true,
        timeout as i64,
    )?;
    let aid = item.id.clone();
    let rx = approval_hub.register(&aid);
    if let Ok(snap) = store.snapshot() {
        emit_agents(snap);
    }
    match rx.recv_timeout(Duration::from_secs(timeout)) {
        Ok(allow) => {
            let behavior = if allow { "allow" } else { "deny" };
            let _ = store.resolve_pending_approval(&aid, behavior);
            if let Ok(after) = store.snapshot() {
                emit_agents(after);
            }
            Ok(allow)
        }
        Err(_) => {
            approval_hub.cancel(&aid);
            let _ = store.resolve_pending_approval(&aid, "timeout_fallback");
            if let Ok(after) = store.snapshot() {
                emit_agents(after);
            }
            Ok(false)
        }
    }
}

/// Extracts crisp action items from an LLM bullet list or plain transcript fallback.
pub fn extract_action_tasks(text: &str) -> Vec<String> {
    let mut tasks = Vec::new();
    for raw in text.lines() {
        let trimmed = raw
            .trim()
            .trim_start_matches(|c: char| matches!(c, '-' | '*' | '•' | '–' | '—'))
            .trim();
        // Strip leading "1. " or "1) "
        let cleaned = if let Some(rest) = trimmed.strip_prefix(|c: char| c.is_ascii_digit()) {
            let r = rest.trim_start_matches(|c: char| c.is_ascii_digit());
            r.strip_prefix(". ")
                .or_else(|| r.strip_prefix(") "))
                .map(str::trim)
                .unwrap_or(trimmed)
        } else {
            trimmed
        };
        let cleaned = cleaned.trim_matches(|c| c == '"' || c == '`' || c == '*').trim();
        if cleaned.chars().count() < 6 || cleaned.chars().count() > 160 {
            continue;
        }
        let lower = cleaned.to_ascii_lowercase();
        if lower.starts_with("özet") || lower.starts_with("summary") || lower.starts_with("aksiyon") {
            continue;
        }
        if !tasks.iter().any(|t: &String| t.eq_ignore_ascii_case(cleaned)) {
            tasks.push(cleaned.to_string());
        }
        if tasks.len() >= 8 {
            break;
        }
    }
    if tasks.is_empty() {
        let fallback = text.trim();
        if !fallback.is_empty() {
            let snippet: String = fallback.chars().take(120).collect();
            tasks.push(format!("Sesli notu incele: {snippet}"));
        }
    }
    tasks
}

fn new_run_id(prefix: &str) -> String {
    format!("{prefix}-{}", now_epoch_secs())
}

/// Automation #2: Local Morning Brief (Spaces + Git + Ports + Pending Tasks + Optional PicoVoice)
pub fn execute_morning_brief<F>(
    mgr: &AutomationsManager,
    store: &AgentStore,
    approval_hub: &PendingApprovalHub,
    layouts: &[WorkLayout],
    weather_city: &str,
    speak_override: Option<bool>,
    emit_agents: &F,
) -> AutomationRunLog
where
    F: Fn(crate::agents::model::AgentCenterSnapshot),
{
    let snap_cfg = mgr.snapshot().config;
    let run_id = new_run_id("brief");
    let (today, hhmm) = current_local_date_and_hhmm();
    let reports_dir = PathBuf::from(&snap_cfg.docs_watcher.output_dir);
    let _ = fs::create_dir_all(&reports_dir);

    if let Ok(s) = store.set_cli_status("working", None, Some("veliq-morning-brief"), Some("Morning Brief"), Some("veliq-flow")) {
        emit_agents(s);
    }

    mgr.push_run(AutomationRunLog {
        id: run_id.clone(),
        flow_id: "morning_brief".into(),
        title: format!("Sabah Brifingi ({today} {hhmm})"),
        status: "running".into(),
        summary: "Project Spaces, Git, portlar ve görevler toplanıyor...".into(),
        output_path: None,
        audio_url: None,
        tasks_created: 0,
        created_at: now_iso_utc(),
    });

    // Gather 100% local context
    let mut ctx_lines = Vec::new();
    ctx_lines.push(format!("Date: {today} {hhmm}"));
    ctx_lines.push(format!("City: {}", if weather_city.trim().is_empty() { "Istanbul" } else { weather_city.trim() }));

    let mut space_summaries = Vec::new();
    for layout in layouts {
        if let Some(root) = layout.tracked_git_repo.as_deref().filter(|r| !r.trim().is_empty()) {
            let git = probe_git_workspace(root);
            if !git.branch.trim().is_empty() {
                space_summaries.push(format!(
                    "- {} ({} · +{} dirty)",
                    layout.name, git.branch, git.dirty_count
                ));
            } else {
                space_summaries.push(format!("- {} ({root})", layout.name));
            }
        }
    }
    if !space_summaries.is_empty() {
        ctx_lines.push("Project Spaces:".into());
        ctx_lines.extend(space_summaries.iter().cloned());
    }

    let ports = scan_listening_dev_ports(std::process::id());
    if !ports.ports.is_empty() {
        let port_list: Vec<String> = ports
            .ports
            .iter()
            .take(8)
            .map(|p| format!(":{} ({})", p.port, p.process_name))
            .collect();
        ctx_lines.push(format!("Open Dev Ports: {}", port_list.join(", ")));
    }

    let agent_snap = store.snapshot().ok();
    let pending_tasks: Vec<String> = agent_snap
        .as_ref()
        .map(|s| {
            s.tasks
                .iter()
                .filter(|t| !t.done)
                .take(10)
                .map(|t| format!("- [{}] {}", t.project_id, t.title))
                .collect()
        })
        .unwrap_or_default();
    if !pending_tasks.is_empty() {
        ctx_lines.push("Pending Agent Tasks:".into());
        ctx_lines.extend(pending_tasks.iter().cloned());
    }

    let open_dock_todos: Vec<String> = load_notes(mgr.data_dir())
        .into_iter()
        .filter(|n| !n.done && n.kind == "todo")
        .take(10)
        .map(|n| format!("- {}", n.text))
        .collect();
    if !open_dock_todos.is_empty() {
        ctx_lines.push("Open Dock To-Do Items:".into());
        ctx_lines.extend(open_dock_todos.iter().cloned());
    }

    let context_blob = ctx_lines.join("\n");

    if snap_cfg.morning_brief.require_approval {
        mgr.push_run(AutomationRunLog {
            id: run_id.clone(),
            flow_id: "morning_brief".into(),
            title: format!("Sabah Brifingi ({today} {hhmm})"),
            status: "waiting_approval".into(),
            summary: "Dock üzerinden Allow / Deny onayı bekleniyor...".into(),
            output_path: None,
            audio_url: None,
            tasks_created: 0,
            created_at: now_iso_utc(),
        });
        let approved = request_human_approval(
            store,
            approval_hub,
            "Morning Brief",
            &format!("Sabah brifingi oluştur ve kaydet ({today})"),
            None,
            snap_cfg.hitl_gate.default_timeout_secs,
            emit_agents,
        )
        .unwrap_or(false);
        if !approved {
            let _ = store.set_cli_status("clear", None, Some("veliq-morning-brief"), None, Some("veliq-flow"));
            let denied = AutomationRunLog {
                id: run_id,
                flow_id: "morning_brief".into(),
                title: format!("Sabah Brifingi ({today} {hhmm})"),
                status: "denied".into(),
                summary: "Kullanıcı tarafından reddedildi / zaman aşımı.".into(),
                output_path: None,
                audio_url: None,
                tasks_created: 0,
                created_at: now_iso_utc(),
            };
            mgr.push_run(denied.clone());
            return denied;
        }
    }

    // Generate briefing via Local LLM (fallback to crisp offline summary if offline)
    let brief_text = match run_quick_assist(
        "Bugünkü çalışma alanları, açık portlar ve bekleyen görevler için kısa, net, 5 maddelik Türkçe sabah brifingi oluştur.",
        "morning_brief",
        &context_blob,
        &[],
    ) {
        Ok(res) if !res.answer.trim().is_empty() => res.answer,
        _ => format!(
            "# VELIQ Sabah Brifingi ({today} {hhmm})\n\n{}\n\n*(Yerel LLM çevrimdışı olduğu için doğrudan sistem verisinden üretildi.)*",
            context_blob
        ),
    };

    let report_path = reports_dir.join(format!("morning_brief_{today}.md"));
    let _ = fs::write(&report_path, &brief_text);

    let want_voice = speak_override.unwrap_or(snap_cfg.morning_brief.speak_aloud);
    let audio_url = if want_voice {
        speak_via_picovoice(&brief_text, "tr-dfki", 1.0)
            .ok()
            .map(|r| r.audio_url)
    } else {
        None
    };

    mgr.mark_morning_brief_date(&today);
    if let Ok(s) = store.set_cli_status("done", None, Some("veliq-morning-brief"), Some("Morning Brief Ready"), Some("veliq-flow")) {
        emit_agents(s);
    }

    let log = AutomationRunLog {
        id: run_id,
        flow_id: "morning_brief".into(),
        title: format!("Sabah Brifingi ({today} {hhmm})"),
        status: "done".into(),
        summary: brief_text.chars().take(420).collect(),
        output_path: Some(report_path.to_string_lossy().to_string()),
        audio_url,
        tasks_created: 0,
        created_at: now_iso_utc(),
    };
    mgr.push_run(log.clone());
    log
}

/// Automation #1: Drop File -> Local Doc Analysis (PicoDocs + Local LLM -> Markdown Brief)
pub fn execute_doc_analysis<F>(
    mgr: &AutomationsManager,
    store: &AgentStore,
    approval_hub: &PendingApprovalHub,
    file_path: &Path,
    emit_agents: &F,
) -> AutomationRunLog
where
    F: Fn(crate::agents::model::AgentCenterSnapshot),
{
    let cfg = mgr.snapshot().config;
    let run_id = new_run_id("doc");
    let filename = file_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("document")
        .to_string();
    let stem = file_path
        .file_stem()
        .and_then(|n| n.to_str())
        .unwrap_or("document")
        .to_string();
    let workspace_hint = file_path
        .parent()
        .map(|p| p.to_string_lossy().to_string());

    if cfg.docs_watcher.require_approval {
        mgr.push_run(AutomationRunLog {
            id: run_id.clone(),
            flow_id: "docs_watcher".into(),
            title: format!("Belge Analizi: {filename}"),
            status: "waiting_approval".into(),
            summary: "Dock üzerinden Allow / Deny onayı bekleniyor...".into(),
            output_path: None,
            audio_url: None,
            tasks_created: 0,
            created_at: now_iso_utc(),
        });
        let approved = request_human_approval(
            store,
            approval_hub,
            "Doc Analyzer",
            &format!("Analiz et ve özet raporu oluştur: {filename}"),
            workspace_hint.as_deref(),
            cfg.hitl_gate.default_timeout_secs,
            emit_agents,
        )
        .unwrap_or(false);
        if !approved {
            let denied = AutomationRunLog {
                id: run_id,
                flow_id: "docs_watcher".into(),
                title: format!("Belge Analizi: {filename}"),
                status: "denied".into(),
                summary: "Belge analizi kullanıcı tarafından reddedildi.".into(),
                output_path: None,
                audio_url: None,
                tasks_created: 0,
                created_at: now_iso_utc(),
            };
            mgr.push_run(denied.clone());
            return denied;
        }
    }

    if let Ok(s) = store.set_cli_status(
        "working",
        workspace_hint.as_deref(),
        Some("veliq-docs-flow"),
        Some(&format!("Analyzing {filename}")),
        Some("veliq-flow"),
    ) {
        emit_agents(s);
    }

    mgr.push_run(AutomationRunLog {
        id: run_id.clone(),
        flow_id: "docs_watcher".into(),
        title: format!("Belge Analizi: {filename}"),
        status: "running".into(),
        summary: "PicoDocs + yerel LLM ile belge işleniyor...".into(),
        output_path: None,
        audio_url: None,
        tasks_created: 0,
        created_at: now_iso_utc(),
    });

    let bytes = match fs::read(file_path) {
        Ok(b) => b,
        Err(err) => {
            let _ = store.set_cli_status("error", workspace_hint.as_deref(), Some("veliq-docs-flow"), Some("Read error"), Some("veliq-flow"));
            let fail = AutomationRunLog {
                id: run_id,
                flow_id: "docs_watcher".into(),
                title: format!("Belge Analizi: {filename}"),
                status: "error".into(),
                summary: format!("Dosya okunamadı: {err}"),
                output_path: None,
                audio_url: None,
                tasks_created: 0,
                created_at: now_iso_utc(),
            };
            mgr.push_run(fail.clone());
            return fail;
        }
    };

    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    let ext = file_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    let analysis_result = match upload_doc_to_picodocs(&filename, &b64) {
        Ok(up) => match analyze_doc_in_picodocs(up.doc_id, "brief") {
            Ok(an) => Ok(format!(
                "# {filename} — VELIQ Yerel Belge Raporu\n\n- **Sayfa:** {} · **Kelime:** {} · **Anahtar Kelimeler:** {}\n\n{}\n",
                up.pages,
                up.words,
                up.top_keywords.join(", "),
                an.answer
            )),
            Err(err) => Ok(format!(
                "# {filename} — PicoDocs İndeks Özeti\n\n- **Sayfa:** {} · **Kelime:** {}\n- **Anahtar Kelimeler:** {}\n- **Başlıklar:** {}\n\n*(LLM analizi alınamadı: {err})*\n",
                up.pages,
                up.words,
                up.top_keywords.join(", "),
                up.headings.join(" · ")
            )),
        },
        Err(pico_err) => {
            if ext == "txt" || ext == "md" {
                let raw_text = String::from_utf8_lossy(&bytes);
                let clipped: String = raw_text.chars().take(6000).collect();
                match run_quick_assist(
                    "Bu belgeyi analiz et: 1) Kısa özet, 2) Kritik riskler/dikkat edilecekler, 3) Aksiyon maddeleri.",
                    "bullets",
                    &clipped,
                    &[],
                ) {
                    Ok(res) => Ok(format!("# {filename} — VELIQ Yerel Analiz\n\n{}\n", res.answer)),
                    Err(e) => Err(format!("PicoDocs çevrimdışı ({pico_err}); yerel LLM de yanıt vermedi ({e}).")),
                }
            } else {
                Err(format!("PicoDocs (:7890) erişilemedi: {pico_err}"))
            }
        }
    };

    match analysis_result {
        Ok(markdown) => {
            let out_dir = PathBuf::from(&cfg.docs_watcher.output_dir);
            let _ = fs::create_dir_all(&out_dir);
            let out_path = out_dir.join(format!("{stem}_veliq_brief.md"));
            let _ = fs::write(&out_path, &markdown);

            if let Ok(s) = store.set_cli_status(
                "done",
                workspace_hint.as_deref(),
                Some("veliq-docs-flow"),
                Some(&format!("Brief ready: {filename}")),
                Some("veliq-flow"),
            ) {
                emit_agents(s);
            }

            let ok_log = AutomationRunLog {
                id: run_id,
                flow_id: "docs_watcher".into(),
                title: format!("Belge Analizi: {filename}"),
                status: "done".into(),
                summary: markdown.chars().take(420).collect(),
                output_path: Some(out_path.to_string_lossy().to_string()),
                audio_url: None,
                tasks_created: 0,
                created_at: now_iso_utc(),
            };
            mgr.push_run(ok_log.clone());
            ok_log
        }
        Err(err) => {
            if let Ok(s) = store.set_cli_status(
                "error",
                workspace_hint.as_deref(),
                Some("veliq-docs-flow"),
                Some("Doc flow failed"),
                Some("veliq-flow"),
            ) {
                emit_agents(s);
            }
            let fail = AutomationRunLog {
                id: run_id,
                flow_id: "docs_watcher".into(),
                title: format!("Belge Analizi: {filename}"),
                status: "error".into(),
                summary: err,
                output_path: None,
                audio_url: None,
                tasks_created: 0,
                created_at: now_iso_utc(),
            };
            mgr.push_run(fail.clone());
            fail
        }
    }
}

/// Persists extracted tasks into both VELIQ's dock To-Do list (`dock_notes.json`) and SQLite `AgentStore`.
pub fn persist_tasks_to_veliq<F, FN>(
    data_dir: &PathBuf,
    store: &AgentStore,
    target_ws: &str,
    tasks: &[String],
    source_provider: &str,
    emit_agents: &F,
    emit_notes: &FN,
) -> u32
where
    F: Fn(crate::agents::model::AgentCenterSnapshot),
    FN: Fn(&[QuickNote]),
{
    let mut added = 0u32;
    let mut notes = load_notes(data_dir);
    let now_u64 = now_epoch_secs().max(0) as u64;
    let mut notes_changed = false;

    for (idx, t) in tasks.iter().enumerate() {
        if let Ok(snap) = store.add_task(target_ws, t, Some(source_provider)) {
            added += 1;
            emit_agents(snap);
        }
        let already_in_notes = notes
            .iter()
            .any(|n| !n.done && n.text.eq_ignore_ascii_case(t));
        if !already_in_notes {
            notes.insert(
                0,
                QuickNote {
                    id: format!("voice-{now_u64}-{idx}"),
                    text: t.clone(),
                    body: format!("Kaynak: {source_provider}"),
                    done: false,
                    pinned: false,
                    kind: "todo".to_string(),
                    created_at: now_u64,
                    layout_id: String::new(),
                    due_date: None,
                },
            );
            notes_changed = true;
        }
    }

    if notes_changed && save_notes(data_dir, &notes).is_ok() {
        emit_notes(&notes);
    }
    added
}

/// Automation #3: Voice Note / Recording -> Local Transcription (PicoVoice) -> Action Tasks in VELIQ
pub fn execute_voice_to_tasks<F, FN>(
    mgr: &AutomationsManager,
    store: &AgentStore,
    approval_hub: &PendingApprovalHub,
    file_path: &Path,
    emit_agents: &F,
    emit_notes: &FN,
) -> AutomationRunLog
where
    F: Fn(crate::agents::model::AgentCenterSnapshot),
    FN: Fn(&[QuickNote]),
{
    let cfg = mgr.snapshot().config;
    let run_id = new_run_id("voice");
    let filename = file_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("voice_note")
        .to_string();
    let target_ws = if cfg.voice_to_tasks.target_workspace.trim().is_empty() {
        file_path
            .parent()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|| default_veliq_inbox_root().to_string_lossy().to_string())
    } else {
        cfg.voice_to_tasks.target_workspace.clone()
    };

    if let Ok(s) = store.set_cli_status(
        "working",
        Some(&target_ws),
        Some("veliq-voice-flow"),
        Some(&format!("Transcribing {filename}")),
        Some("veliq-flow"),
    ) {
        emit_agents(s);
    }

    mgr.push_run(AutomationRunLog {
        id: run_id.clone(),
        flow_id: "voice_to_tasks".into(),
        title: format!("Sesli Not → Görevler: {filename}"),
        status: "running".into(),
        summary: "PicoVoice (:7880) ile ses metne çevriliyor...".into(),
        output_path: None,
        audio_url: None,
        tasks_created: 0,
        created_at: now_iso_utc(),
    });

    let bytes = match fs::read(file_path) {
        Ok(b) => b,
        Err(err) => {
            let _ = store.set_cli_status("error", Some(&target_ws), Some("veliq-voice-flow"), Some("Read error"), Some("veliq-flow"));
            let fail = AutomationRunLog {
                id: run_id,
                flow_id: "voice_to_tasks".into(),
                title: format!("Sesli Not → Görevler: {filename}"),
                status: "error".into(),
                summary: format!("Ses dosyası okunamadı: {err}"),
                output_path: None,
                audio_url: None,
                tasks_created: 0,
                created_at: now_iso_utc(),
            };
            mgr.push_run(fail.clone());
            return fail;
        }
    };

    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    let tr = match transcribe_via_picovoice(&filename, &b64, &cfg.voice_to_tasks.language, true) {
        Ok(v) => v,
        Err(err) => {
            if let Ok(s) = store.set_cli_status("error", Some(&target_ws), Some("veliq-voice-flow"), Some("PicoVoice offline"), Some("veliq-flow")) {
                emit_agents(s);
            }
            let fail = AutomationRunLog {
                id: run_id,
                flow_id: "voice_to_tasks".into(),
                title: format!("Sesli Not → Görevler: {filename}"),
                status: "error".into(),
                summary: format!("PicoVoice deşifre hatası: {err}"),
                output_path: None,
                audio_url: None,
                tasks_created: 0,
                created_at: now_iso_utc(),
            };
            mgr.push_run(fail.clone());
            return fail;
        }
    };

    let source_text = if !tr.text.is_empty() { tr.text.clone() } else { tr.summary.clone() };
    let smart_note = synthesize_smart_note(&source_text, &cfg.voice_to_tasks.language, &filename);
    let tasks = if !smart_note.action_items.is_empty() {
        smart_note.action_items.clone()
    } else {
        extract_action_tasks(&source_text)
    };

    if cfg.voice_to_tasks.require_approval {
        let preview = format!(
            "Akıllı not \"{}\" ({}) + {} görev kaydedilsin mi?",
            smart_note.title,
            cfg.voice_to_tasks.note_destination,
            tasks.len()
        );
        mgr.push_run(AutomationRunLog {
            id: run_id.clone(),
            flow_id: "voice_to_tasks".into(),
            title: format!("Akıllı Ses Notu: {}", smart_note.title),
            status: "waiting_approval".into(),
            summary: format!("Dock onayı bekleniyor: {preview}"),
            output_path: None,
            audio_url: None,
            tasks_created: 0,
            created_at: now_iso_utc(),
        });
        let approved = request_human_approval(
            store,
            approval_hub,
            "Voice → Smart Note",
            &preview,
            Some(&target_ws),
            cfg.hitl_gate.default_timeout_secs,
            emit_agents,
        )
        .unwrap_or(false);
        if !approved {
            let _ = store.set_cli_status("clear", Some(&target_ws), Some("veliq-voice-flow"), None, Some("veliq-flow"));
            let denied = AutomationRunLog {
                id: run_id,
                flow_id: "voice_to_tasks".into(),
                title: format!("Akıllı Ses Notu: {}", smart_note.title),
                status: "denied".into(),
                summary: "Akıllı ses notunun kaydedilmesi reddedildi.".into(),
                output_path: None,
                audio_url: None,
                tasks_created: 0,
                created_at: now_iso_utc(),
            };
            mgr.push_run(denied.clone());
            return denied;
        }
    }

    let exported = export_smart_note(
        mgr.data_dir(),
        &smart_note,
        &cfg.voice_to_tasks.note_destination,
        Some(&cfg.voice_to_tasks.notes_dir),
        cfg.voice_to_tasks.also_sync_onenote,
        emit_notes,
    )
    .ok();

    let added = persist_tasks_to_veliq(
        mgr.data_dir(),
        store,
        &target_ws,
        &tasks,
        "veliq-voice-flow",
        emit_agents,
        emit_notes,
    );

    if let Ok(s) = store.set_cli_status(
        "done",
        Some(&target_ws),
        Some("veliq-voice-flow"),
        Some(&format!("Note: {} (+{added} tasks)", smart_note.title)),
        Some("veliq-flow"),
    ) {
        emit_agents(s);
    }

    let mut summary_parts = vec![
        format!("Başlık: {} [{}]", smart_note.title, smart_note.category),
    ];
    if let Some(ref exp) = exported {
        summary_parts.push(exp.message.clone());
    }
    if !smart_note.key_points.is_empty() {
        summary_parts.push(
            smart_note
                .key_points
                .iter()
                .take(3)
                .map(|p| format!("• {p}"))
                .collect::<Vec<_>>()
                .join("\n"),
        );
    }
    if added > 0 {
        summary_parts.push(format!("+{added} aksiyon görevi To-Do listesine eklendi."));
    }

    let ok_log = AutomationRunLog {
        id: run_id,
        flow_id: "voice_to_tasks".into(),
        title: format!("Akıllı Ses Notu: {}", smart_note.title),
        status: "done".into(),
        summary: summary_parts.join("\n"),
        output_path: exported.and_then(|e| e.saved_path),
        audio_url: None,
        tasks_created: added,
        created_at: now_iso_utc(),
    };
    mgr.push_run(ok_log.clone());
    ok_log
}

/// Automation #4: Interactive Human-in-the-Loop Gate Test / Trigger
pub fn execute_hitl_gate_test<F>(
    mgr: &AutomationsManager,
    store: &AgentStore,
    approval_hub: &PendingApprovalHub,
    title: &str,
    command: &str,
    emit_agents: &F,
) -> AutomationRunLog
where
    F: Fn(crate::agents::model::AgentCenterSnapshot),
{
    let cfg = mgr.snapshot().config;
    let run_id = new_run_id("hitl");
    let clean_title = if title.trim().is_empty() { "Automation Gate" } else { title.trim() };
    let clean_cmd = if command.trim().is_empty() {
        "dockctl approve --title \"Deploy release\""
    } else {
        command.trim()
    };

    mgr.push_run(AutomationRunLog {
        id: run_id.clone(),
        flow_id: "hitl_gate".into(),
        title: format!("Onay Kapısı: {clean_title}"),
        status: "waiting_approval".into(),
        summary: format!("Dock / Companion üzerinde Allow veya Deny bekleniyor: {clean_cmd}"),
        output_path: None,
        audio_url: None,
        tasks_created: 0,
        created_at: now_iso_utc(),
    });

    let approved = request_human_approval(
        store,
        approval_hub,
        clean_title,
        clean_cmd,
        None,
        cfg.hitl_gate.default_timeout_secs,
        emit_agents,
    )
    .unwrap_or(false);

    let log = AutomationRunLog {
        id: run_id,
        flow_id: "hitl_gate".into(),
        title: format!("Onay Kapısı: {clean_title}"),
        status: if approved { "done".into() } else { "denied".into() },
        summary: if approved {
            format!("✓ Onaylandı (Allow): {clean_cmd}")
        } else {
            format!("✗ Reddedildi veya zaman aşımı: {clean_cmd}")
        },
        output_path: None,
        audio_url: None,
        tasks_created: 0,
        created_at: now_iso_utc(),
    };
    mgr.push_run(log.clone());
    log
}

/// Spawns the lightweight 3-second local automations scheduler & watch-folder daemon.
pub fn spawn_automations_daemon<FL, FW, FE, FN>(
    mgr: Arc<AutomationsManager>,
    store: Arc<AgentStore>,
    approval_hub: Arc<PendingApprovalHub>,
    shutdown: Arc<AtomicBool>,
    get_layouts: FL,
    get_weather_city: FW,
    emit_agents: FE,
    emit_notes: FN,
) where
    FL: Fn() -> Vec<WorkLayout> + Send + Sync + 'static,
    FW: Fn() -> String + Send + Sync + 'static,
    FE: Fn(crate::agents::model::AgentCenterSnapshot) + Send + Sync + 'static,
    FN: Fn(&[QuickNote]) + Send + Sync + 'static,
{
    let get_layouts = Arc::new(get_layouts);
    let get_weather_city = Arc::new(get_weather_city);
    let emit_agents = Arc::new(emit_agents);
    let emit_notes = Arc::new(emit_notes);

    let _ = std::thread::Builder::new()
        .name("veliq-automations".to_string())
        .spawn(move || {
            info!("VELIQ local automations daemon started");
            let brief_busy = Arc::new(AtomicBool::new(false));

            while !shutdown.load(Ordering::Relaxed) {
                let cfg = mgr.snapshot().config;

                // 1) Scheduled Morning Brief (#2)
                if cfg.morning_brief.enabled && !brief_busy.load(Ordering::Relaxed) {
                    let (today, hhmm) = current_local_date_and_hhmm();
                    let already_ran = cfg.morning_brief.last_run_date.as_deref() == Some(today.as_str());
                    if !already_ran && hhmm == cfg.morning_brief.time_hhmm {
                        if brief_busy
                            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                            .is_ok()
                        {
                            let mgr_c = Arc::clone(&mgr);
                            let store_c = Arc::clone(&store);
                            let hub_c = Arc::clone(&approval_hub);
                            let layouts_c = get_layouts();
                            let city_c = get_weather_city();
                            let emit_c = Arc::clone(&emit_agents);
                            let busy_c = Arc::clone(&brief_busy);
                            let _ = std::thread::Builder::new()
                                .name("veliq-flow-brief".into())
                                .spawn(move || {
                                    execute_morning_brief(
                                        &mgr_c,
                                        &store_c,
                                        &hub_c,
                                        &layouts_c,
                                        &city_c,
                                        None,
                                        &*emit_c,
                                    );
                                    busy_c.store(false, Ordering::SeqCst);
                                });
                        }
                    }
                }

                // 2) Watch-Folder Docs Analyzer (#1) — 2s settling guard against partial copy
                if cfg.docs_watcher.enabled {
                    let files = mgr.claim_new_files_with_min_age(&cfg.docs_watcher.watch_dir, DOC_EXTS, 2);
                    for file_path in files {
                        let mgr_c = Arc::clone(&mgr);
                        let store_c = Arc::clone(&store);
                        let hub_c = Arc::clone(&approval_hub);
                        let emit_c = Arc::clone(&emit_agents);
                        let _ = std::thread::Builder::new()
                            .name("veliq-flow-doc".into())
                            .spawn(move || {
                                let res = execute_doc_analysis(&mgr_c, &store_c, &hub_c, &file_path, &*emit_c);
                                if res.status == "error" && res.summary.contains("okunamadı") {
                                    mgr_c.unmark_file(&file_path);
                                } else {
                                    mgr_c.release_in_flight(&file_path);
                                }
                            });
                    }
                }

                // 3) Watch-Folder Voice -> Tasks (#3) — 2s settling guard against partial copy
                if cfg.voice_to_tasks.enabled {
                    let files = mgr.claim_new_files_with_min_age(&cfg.voice_to_tasks.watch_dir, VOICE_EXTS, 2);
                    for file_path in files {
                        let mgr_c = Arc::clone(&mgr);
                        let store_c = Arc::clone(&store);
                        let hub_c = Arc::clone(&approval_hub);
                        let emit_c = Arc::clone(&emit_agents);
                        let emit_n = Arc::clone(&emit_notes);
                        let _ = std::thread::Builder::new()
                            .name("veliq-flow-voice".into())
                            .spawn(move || {
                                let res = execute_voice_to_tasks(
                                    &mgr_c,
                                    &store_c,
                                    &hub_c,
                                    &file_path,
                                    &*emit_c,
                                    &*emit_n,
                                );
                                if res.status == "error" && res.summary.contains("okunamadı") {
                                    mgr_c.unmark_file(&file_path);
                                } else {
                                    mgr_c.release_in_flight(&file_path);
                                }
                            });
                    }
                }

                for _ in 0..6 {
                    if shutdown.load(Ordering::Relaxed) {
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(500));
                }
            }
            info!("VELIQ local automations daemon stopped");
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_clean_action_tasks_from_bullets_and_numbers() {
        let raw = "Özet:\n- [ ] API limitini 60 saniyeye çıkar\n1. Docker compose dosyasını güncelle\n2) Yeni v0.3.7 kurulumunu test et\n";
        let tasks = extract_action_tasks(raw);
        assert_eq!(tasks.len(), 3);
        assert!(tasks[1].contains("Docker compose"));
        assert!(tasks[2].contains("v0.3.7"));
    }

    #[test]
    fn sanitizes_invalid_schedule_time_and_timeout() {
        let mut cfg = AutomationsConfig::default();
        cfg.morning_brief.time_hhmm = "99:99".into();
        cfg.hitl_gate.default_timeout_secs = 2;
        let clean = cfg.sanitized();
        assert_eq!(clean.morning_brief.time_hhmm, "08:45");
        assert_eq!(clean.hitl_gate.default_timeout_secs, 10);
    }

    #[test]
    fn watch_folder_claims_new_files_once_only() {
        let tmp = std::env::temp_dir().join(format!("veliq_auto_test_{}", now_epoch_secs()));
        let inbox = tmp.join("inbox");
        let _ = fs::create_dir_all(&inbox);
        let sample = inbox.join("spec.pdf");
        fs::write(&sample, b"hello pdf").unwrap();
        let brief = inbox.join("spec_veliq_brief.md");
        fs::write(&brief, b"ignored brief").unwrap();

        let mgr = AutomationsManager::new(tmp.clone());
        let first = mgr.claim_new_files(inbox.to_str().unwrap(), DOC_EXTS);
        assert_eq!(first.len(), 1);
        assert!(first[0].ends_with("spec.pdf"));
        mgr.release_in_flight(&first[0]);

        // Unmodified file must not trigger twice
        let second = mgr.claim_new_files(inbox.to_str().unwrap(), DOC_EXTS);
        assert!(second.is_empty());

        // Unmarking after transient lock allows clean retry
        mgr.unmark_file(&sample);
        let third = mgr.claim_new_files(inbox.to_str().unwrap(), DOC_EXTS);
        assert_eq!(third.len(), 1);

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn e2e_morning_brief_includes_dock_todos_sqlite_tasks_and_writes_report() {
        let tmp = std::env::temp_dir().join(format!("veliq_e2e_brief_{}", now_epoch_secs()));
        let reports = tmp.join("Reports");
        let _ = fs::create_dir_all(&reports);
        let mgr = AutomationsManager::new(tmp.clone());
        let mut cfg = mgr.snapshot().config;
        cfg.docs_watcher.output_dir = reports.to_string_lossy().to_string();
        cfg.morning_brief.speak_aloud = false;
        cfg.morning_brief.require_approval = false;
        mgr.update_config(cfg);

        // Seed a dock To-Do note + an AgentStore task
        let seed_note = QuickNote {
            id: "n-1".into(),
            text: "v0.3.7 otomasyon testlerini tamamla".into(),
            body: String::new(),
            done: false,
            pinned: false,
            kind: "todo".into(),
            created_at: 1,
            layout_id: String::new(),
            due_date: None,
        };
        save_notes(&tmp, &[seed_note]).unwrap();

        let store = AgentStore::open(&tmp).unwrap();
        let _ = store.add_task(tmp.to_str().unwrap(), "GitHub release hazirla", Some("test"));
        let hub = PendingApprovalHub::default();

        let log = execute_morning_brief(&mgr, &store, &hub, &[], "Istanbul", Some(false), &|_| {});
        assert_eq!(log.status, "done");
        let report_path = PathBuf::from(log.output_path.expect("report path expected"));
        assert!(report_path.is_file());
        let content = fs::read_to_string(&report_path).unwrap();
        assert!(content.len() > 20);
        // Verify Focus-to-Clear `done` session exists in AgentStore
        let snap = store.snapshot().unwrap();
        assert!(snap.sessions.iter().any(|s| s.id == "veliq-morning-brief"));
        assert!(mgr.snapshot().config.morning_brief.last_run_date.is_some());

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn e2e_voice_tasks_sync_to_both_dock_notes_and_sqlite_without_duplicates() {
        let tmp = std::env::temp_dir().join(format!("veliq_e2e_voice_{}", now_epoch_secs()));
        let _ = fs::create_dir_all(&tmp);
        let store = AgentStore::open(&tmp).unwrap();
        let tasks = vec![
            "Müşteri teklif PDF dosyasını gözden geçir".to_string(),
            "Docker imajını yeniden derle".to_string(),
        ];

        let notes_emitted = Arc::new(Mutex::new(0usize));
        let notes_emitted_c = Arc::clone(&notes_emitted);
        let added = persist_tasks_to_veliq(
            &tmp,
            &store,
            tmp.to_str().unwrap(),
            &tasks,
            "veliq-voice-flow",
            &|_| {},
            &move |notes| {
                *notes_emitted_c.lock().unwrap() = notes.len();
            },
        );
        assert_eq!(added, 2);
        assert_eq!(*notes_emitted.lock().unwrap(), 2);

        // Verify both dock_notes.json and SQLite AgentStore contain the 2 tasks
        let loaded_notes = load_notes(&tmp);
        assert_eq!(loaded_notes.len(), 2);
        assert_eq!(store.snapshot().unwrap().tasks.len(), 2);

        // Re-running with same tasks must not duplicate dock To-Do entries
        let _ = persist_tasks_to_veliq(
            &tmp,
            &store,
            tmp.to_str().unwrap(),
            &tasks,
            "veliq-voice-flow",
            &|_| {},
            &|_| {},
        );
        assert_eq!(load_notes(&tmp).len(), 2);

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn e2e_hitl_approval_gate_supports_allow_deny_and_blocks_doc_when_denied() {
        let tmp = std::env::temp_dir().join(format!("veliq_e2e_hitl_{}", now_epoch_secs()));
        let _ = fs::create_dir_all(&tmp);
        let mgr = Arc::new(AutomationsManager::new(tmp.clone()));
        let store = Arc::new(AgentStore::open(&tmp).unwrap());
        let hub = Arc::new(PendingApprovalHub::default());

        // 1) Test ALLOW flow
        let store_allow = Arc::clone(&store);
        let hub_allow = Arc::clone(&hub);
        let responder_allow = std::thread::spawn(move || {
            for _ in 0..40 {
                if let Ok(snap) = store_allow.snapshot() {
                    if let Some(apr) = snap.pending_approvals.first() {
                        assert!(hub_allow.decide(&apr.id, true));
                        return;
                    }
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            panic!("Approval never appeared for ALLOW test");
        });
        let allow_log = execute_hitl_gate_test(&mgr, &store, &hub, "Deploy", "git push", &|_| {});
        responder_allow.join().unwrap();
        assert_eq!(allow_log.status, "done");
        assert!(store.snapshot().unwrap().pending_approvals.is_empty());

        // 2) Test DENY gating on Doc Analyzer (#1 + #4 combined)
        let mut cfg = mgr.snapshot().config;
        cfg.docs_watcher.require_approval = true;
        mgr.update_config(cfg);
        let sample_doc = tmp.join("contract.md");
        fs::write(&sample_doc, b"# Contract\nTest content").unwrap();

        let store_deny = Arc::clone(&store);
        let hub_deny = Arc::clone(&hub);
        let responder_deny = std::thread::spawn(move || {
            for _ in 0..40 {
                if let Ok(snap) = store_deny.snapshot() {
                    if let Some(apr) = snap.pending_approvals.first() {
                        assert!(hub_deny.decide(&apr.id, false));
                        return;
                    }
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            panic!("Approval never appeared for DENY test");
        });
        let deny_log = execute_doc_analysis(&mgr, &store, &hub, &sample_doc, &|_| {});
        responder_deny.join().unwrap();
        assert_eq!(deny_log.status, "denied");
        assert!(deny_log.output_path.is_none());
        assert!(store.snapshot().unwrap().pending_approvals.is_empty());

        let _ = fs::remove_dir_all(&tmp);
    }
}
