use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const PICOCODE_BASE: &str = "http://127.0.0.1:8080/v1";
const PICOCODE_HEALTH: &str = "http://127.0.0.1:8080/health";
const OLLAMA_BASE: &str = "http://127.0.0.1:11434";
const OLLAMA_V1: &str = "http://127.0.0.1:11434/v1";
const LMSTUDIO_V1: &str = "http://127.0.0.1:1234/v1";
const PICOVOICE_BASE: &str = "http://127.0.0.1:7880";
const PICODOCS_BASE: &str = "http://127.0.0.1:7890";

static PICOCODE_BOOT_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
static PICODOCS_BOOT_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
static PICOVOICE_BOOT_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
static ACTIVE_STREAMS: OnceLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = OnceLock::new();
static ACTIVE_STREAM_STATES: OnceLock<Mutex<HashMap<String, ActiveChatStreamSnapshot>>> = OnceLock::new();
static INSTALL_CANCEL: OnceLock<AtomicBool> = OnceLock::new();
static INSTALL_IN_PROGRESS: OnceLock<AtomicBool> = OnceLock::new();
static ACTIVE_INSTALL_STATE: OnceLock<Mutex<Option<InstallProgressPayload>>> = OnceLock::new();

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalServiceState {
    pub online: bool,
    pub detail: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAiStatusSnapshot {
    pub picocode: LocalServiceState,
    pub picovoice: LocalServiceState,
    pub picodocs: LocalServiceState,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickAssistResponse {
    pub answer: String,
    pub model: String,
    pub preset: String,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocsSearchHit {
    pub doc_name: String,
    pub page: i64,
    pub snippet: String,
    pub score: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceSpeakResponse {
    pub wav_file: String,
    pub audio_url: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceTranscribeResponse {
    pub text: String,
    pub summary: String,
    pub txt_file: String,
    pub srt_file: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocsUploadResponse {
    pub doc_id: i64,
    pub name: String,
    pub chunks: u64,
    pub pages: u64,
    pub words: u64,
    pub read_minutes: u64,
    pub top_keywords: Vec<String>,
    pub headings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocsConvertResponse {
    pub output_name: String,
    pub download_url: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledLocalModel {
    pub id: String,
    pub label: String,
    pub size_gb: f64,
    pub installed: bool,
    pub active: bool,
    pub arch: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocsLibraryItem {
    pub id: i64,
    pub name: String,
    pub pages: u64,
    pub words: u64,
    pub chunks: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatStreamDeltaEvent {
    pub request_id: String,
    pub thread_id: String,
    pub msg_id: String,
    pub delta: String,
    pub done: bool,
    pub cancelled: bool,
    pub model: String,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveChatStreamSnapshot {
    pub request_id: String,
    pub thread_id: String,
    pub msg_id: String,
    pub text: String,
    pub done: bool,
    pub cancelled: bool,
    pub error: Option<String>,
    pub model: String,
    pub elapsed_ms: u64,
    pub started_at_ms: u64,
    pub updated_at_ms: u64,
}

fn short_agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_millis(800))
        .timeout_read(Duration::from_millis(1800))
        .build()
}

fn llm_agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(3))
        .timeout_read(Duration::from_secs(180))
        .build()
}

pub(crate) fn percent_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for b in input.as_bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*b as char);
            }
            _ => {
                out.push_str(&format!("%{:02X}", b));
            }
        }
    }
    out
}

fn detect_active_model(agent: &ureq::Agent) -> Option<String> {
    let resp = agent
        .get(&format!("{PICOCODE_BASE}/models"))
        .call()
        .ok()?;
    let val: serde_json::Value = resp.into_json().ok()?;
    if let Some(id) = val
        .get("data")
        .and_then(|d| d.as_array())
        .and_then(|a| a.first())
        .and_then(|m| m.get("id"))
        .and_then(|s| s.as_str())
    {
        return Some(id.to_string());
    }
    if let Some(name) = val
        .get("models")
        .and_then(|d| d.as_array())
        .and_then(|a| a.first())
        .and_then(|m| m.get("name"))
        .and_then(|s| s.as_str())
    {
        return Some(name.to_string());
    }
    Some("local-llm".to_string())
}

fn picocode_is_ready(agent: &ureq::Agent) -> bool {
    matches!(agent.get(PICOCODE_HEALTH).call(), Ok(resp) if resp.status() == 200)
}

fn find_project_dir(dir_name: &str, env_var: &str) -> Option<PathBuf> {
    if let Ok(raw) = std::env::var(env_var) {
        let p = PathBuf::from(raw.trim());
        if p.is_dir() {
            return Some(p);
        }
    }
    let mut roots: Vec<PathBuf> = Vec::new();
    if let Ok(profile) = std::env::var("USERPROFILE") {
        let home = PathBuf::from(profile);
        roots.push(home.join("Documents").join("VELIQ").join("Apps"));
        roots.push(home.join("Desktop").join("Projects"));
        roots.push(home.join("Projects"));
        roots.push(home);
    }
    if let Ok(cwd) = std::env::current_dir() {
        for anc in cwd.ancestors().take(4) {
            roots.push(anc.to_path_buf());
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        for anc in exe.ancestors().take(6) {
            roots.push(anc.to_path_buf());
        }
    }
    for root in roots {
        let cand = root.join(dir_name);
        if cand.is_dir() {
            return Some(cand);
        }
    }
    None
}

fn spawn_hidden(program: &str, args: &[String], cwd: &Path) -> Result<(), String> {
    let mut cmd = Command::new(program);
    cmd.args(args)
        .current_dir(cwd)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.spawn()
        .map(|_| ())
        .map_err(|e| format!("Failed to start {program}: {e}"))
}

fn spawn_python_script(cwd: &Path, args: &[&str]) -> Result<(), String> {
    let arg_vec: Vec<String> = args.iter().map(|s| s.to_string()).collect();
    if spawn_hidden("py", &arg_vec, cwd).is_ok() {
        return Ok(());
    }
    spawn_hidden("python", &arg_vec, cwd)
}

fn find_fast_picocode_launch(root: &Path) -> Option<(PathBuf, PathBuf, &'static str, bool, bool)> {
    // Locate llama-server binary (prefer Vulkan on Windows, fallback CUDA)
    let engine_exe = [
        root.join("engine").join("llama-vulkan").join("llama-server.exe"),
        root.join("engine").join("llama-cuda").join("llama-server.exe"),
    ]
    .into_iter()
    .find(|p| p.is_file())?;

    // Pick fastest cold-start model available on disk:
    // 1. Dense 7B (~4.3 GB, ~1.5s start)
    // 2. Qwen3-Coder-30B-A3B MoE (direct answers, zero reasoning overhead, ~3-5s with mmap + --no-warmup)
    // 3. Inkling-2-Mini (fallback MoE, capped reasoning budget, skip heavy mmproj/dspark for fast ramp-up)
    let candidates: [(&str, &str, bool, bool); 3] = [
        (
            "models/qwen25/qwen2.5-coder-7b-instruct-q4_k_m.gguf",
            "qwen25-coder-7b",
            false,
            false,
        ),
        (
            "models/qwen3/Qwen3-Coder-30B-A3B-Instruct-IQ4_XS.gguf",
            "qwen3-coder-30b",
            true,
            false,
        ),
        (
            "models/inkling2/Inkling-2-Mini-UD-Q4_K_M.gguf",
            "inkling2-mini",
            true,
            true,
        ),
    ];

    for (rel, alias, is_moe, is_looped) in candidates {
        let model_path = root.join(rel);
        if model_path.is_file() {
            return Some((engine_exe, model_path, alias, is_moe, is_looped));
        }
    }
    None
}

pub fn ensure_picocode_running() -> Result<String, String> {
    let probe = short_agent();
    if picocode_is_ready(&probe) {
        if let Some(m) = detect_active_model(&probe) {
            return Ok(m);
        }
    }

    let lock = PICOCODE_BOOT_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock.lock().map_err(|_| "PicoCode boot lock poisoned".to_string())?;

    // Re-check after acquiring single-flight lock (another request may have just started it)
    if picocode_is_ready(&probe) {
        if let Some(m) = detect_active_model(&probe) {
            return Ok(m);
        }
    }

    let root = find_project_dir("PicoCode", "PICOCODE_DIR").ok_or_else(|| {
        "PicoCode folder not found (set PICOCODE_DIR or place at Desktop\\Projects\\PicoCode)."
            .to_string()
    })?;

    // Check if llama-server is ALREADY mid-boot (TCP listening with 503 Loading)
    let already_loading = matches!(probe.get(PICOCODE_HEALTH).call(), Err(ureq::Error::Status(503, _)));

    if !already_loading {
        if let Some((exe, model_path, alias, is_moe, is_looped)) = find_fast_picocode_launch(&root)
        {
            let logical_cpus = std::thread::available_parallelism()
                .map(|n| n.get())
                .unwrap_or(8);
            let phys_threads = if logical_cpus <= 4 {
                (logical_cpus.saturating_sub(1)).max(2)
            } else {
                (logical_cpus / 2).max(4)
            };

            // Fast-ramp direct launch: zero Python/WMI probe delay, --no-warmup (skips 10-15s empty run),
            // OS mmap (maps GGUF in ~1-2s instead of 15-20s blocking read), 8K context (fast VRAM alloc).
            let mut args: Vec<String> = vec![
                "-m".into(),
                model_path.to_string_lossy().to_string(),
                "--alias".into(),
                alias.into(),
                "--host".into(),
                "127.0.0.1".into(),
                "--port".into(),
                "8080".into(),
                "-np".into(),
                "1".into(),
                "-c".into(),
                "8192".into(),
                "-ngl".into(),
                if is_moe { "99".into() } else { "20".into() },
                "-t".into(),
                phys_threads.to_string(),
                "-tb".into(),
                logical_cpus.to_string(),
                "-b".into(),
                "1024".into(),
                "-ub".into(),
                "256".into(),
                "-ctk".into(),
                "q8_0".into(),
                "-ctv".into(),
                "q8_0".into(),
                "-fa".into(),
                "on".into(),
                "-fit".into(),
                "off".into(),
                "-lm".into(),
                "mmap".into(),
                "--no-repack".into(),
                "--no-warmup".into(),
                "--poll".into(),
                "100".into(),
                "--jinja".into(),
                "--temp".into(),
                "0.35".into(),
                "--top-p".into(),
                "0.9".into(),
                "--min-p".into(),
                "0.05".into(),
            ];

            if !is_looped {
                args.extend(["--cache-reuse".into(), "256".into()]);
            }
            if is_moe {
                args.extend([
                    "--cpu-moe".into(),
                    "--no-op-offload".into(),
                    "--no-host".into(),
                ]);
                if is_looped {
                    args.extend([
                        "--reasoning-budget".into(),
                        "512".into(),
                        "--no-reasoning-preserve".into(),
                    ]);
                } else {
                    args.extend(["--spec-type".into(), "ngram-mod".into()]);
                }
            } else {
                args.push("--no-op-offload".into());
            }

            spawn_hidden(&exe.to_string_lossy(), &args, &root)?;
        } else {
            // Fallback to serve.py --fast-start
            spawn_python_script(
                &root,
                &[
                    "scripts/serve.py",
                    "--fast-start",
                    "--no-vision",
                    "--no-draft",
                    "--ctx-size",
                    "8192",
                ],
            )?;
        }
    }

    let deadline = Instant::now() + Duration::from_secs(60);
    while Instant::now() < deadline {
        if picocode_is_ready(&probe) {
            return Ok(detect_active_model(&probe).unwrap_or_else(|| "local-llm".to_string()));
        }
        std::thread::sleep(Duration::from_millis(200));
    }

    Err("PicoCode (:8080) is still warming up — please try again in a few seconds.".to_string())
}

pub fn ensure_picodocs_running() -> Result<(), String> {
    let probe = short_agent();
    if probe.get(&format!("{PICODOCS_BASE}/api/stats")).call().is_ok() {
        return Ok(());
    }

    let lock = PICODOCS_BOOT_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock.lock().map_err(|_| "PicoDocs boot lock poisoned".to_string())?;

    if probe.get(&format!("{PICODOCS_BASE}/api/stats")).call().is_ok() {
        return Ok(());
    }

    let root = find_project_dir("PicoDocs", "PICODOCS_DIR").ok_or_else(|| {
        "PicoDocs folder not found (set PICODOCS_DIR or place at Desktop\\Projects\\PicoDocs)."
            .to_string()
    })?;

    spawn_python_script(&root, &["picodocs/cli.py", "web", "--port", "7890", "--no-browser"])?;

    let deadline = Instant::now() + Duration::from_secs(12);
    while Instant::now() < deadline {
        if probe.get(&format!("{PICODOCS_BASE}/api/stats")).call().is_ok() {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(150));
    }

    Err("PicoDocs (:7890) failed to start within 12s.".to_string())
}

pub fn ensure_picovoice_running() -> Result<(), String> {
    let probe = short_agent();
    if probe.get(&format!("{PICOVOICE_BASE}/api/status")).call().is_ok() {
        return Ok(());
    }

    let lock = PICOVOICE_BOOT_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock.lock().map_err(|_| "PicoVoice boot lock poisoned".to_string())?;

    if probe.get(&format!("{PICOVOICE_BASE}/api/status")).call().is_ok() {
        return Ok(());
    }

    let root = find_project_dir("PicoVoice", "PICOVOICE_DIR").ok_or_else(|| {
        "PicoVoice folder not found (set PICOVOICE_DIR or place at Desktop\\Projects\\PicoVoice)."
            .to_string()
    })?;

    spawn_python_script(&root, &["scripts/web_ui.py", "--port", "7880", "--no-browser"])?;

    let deadline = Instant::now() + Duration::from_secs(12);
    while Instant::now() < deadline {
        if probe.get(&format!("{PICOVOICE_BASE}/api/status")).call().is_ok() {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(150));
    }

    Err("PicoVoice (:7880) failed to start within 12s.".to_string())
}

pub fn warmup_local_service(service: &str) -> Result<LocalAiStatusSnapshot, String> {
    match service.trim().to_ascii_lowercase().as_str() {
        "picocode" | "code" | "ask" => {
            ensure_picocode_running()?;
        }
        "picodocs" | "docs" => {
            ensure_picodocs_running()?;
        }
        "picovoice" | "voice" => {
            ensure_picovoice_running()?;
        }
        "all" => {
            let _ = ensure_picodocs_running();
            let _ = ensure_picovoice_running();
            ensure_picocode_running()?;
        }
        _ => {
            ensure_picocode_running()?;
        }
    }
    Ok(probe_local_ai_status())
}

pub fn probe_local_ai_status() -> LocalAiStatusSnapshot {
    let agent = short_agent();

    let picocode = if picocode_is_ready(&agent) {
        let model = detect_active_model(&agent).unwrap_or_else(|| "local-llm".to_string());
        LocalServiceState {
            online: true,
            detail: model,
            url: PICOCODE_BASE.to_string(),
        }
    } else if matches!(agent.get(PICOCODE_HEALTH).call(), Err(ureq::Error::Status(503, _))) {
        LocalServiceState {
            online: false,
            detail: "warming up...".to_string(),
            url: PICOCODE_BASE.to_string(),
        }
    } else {
        let (ol_online, ol_models) = probe_ollama_models(&agent);
        if ol_online {
            LocalServiceState {
                online: true,
                detail: pick_preferred_model(&ol_models)
                    .map(|m| format!("ollama · {m}"))
                    .unwrap_or_else(|| "ollama (:11434 · no model)".to_string()),
                url: OLLAMA_V1.to_string(),
            }
        } else {
            let (lm_online, lm_models) = probe_lmstudio_models(&agent);
            if lm_online {
                LocalServiceState {
                    online: true,
                    detail: pick_preferred_model(&lm_models)
                        .map(|m| format!("lmstudio · {m}"))
                        .unwrap_or_else(|| "lmstudio (:1234)".to_string()),
                    url: LMSTUDIO_V1.to_string(),
                }
            } else {
                LocalServiceState {
                    online: false,
                    detail: "standby (auto-start)".to_string(),
                    url: PICOCODE_BASE.to_string(),
                }
            }
        }
    };

    let picovoice = match agent.get(&format!("{PICOVOICE_BASE}/api/status")).call() {
        Ok(resp) => {
            let ver = resp
                .into_json::<serde_json::Value>()
                .ok()
                .and_then(|v| v.get("version").and_then(|s| s.as_str()).map(String::from))
                .unwrap_or_else(|| "online".to_string());
            LocalServiceState {
                online: true,
                detail: format!("v{ver}"),
                url: PICOVOICE_BASE.to_string(),
            }
        }
        Err(_) => LocalServiceState {
            online: false,
            detail: "offline (:7880)".to_string(),
            url: PICOVOICE_BASE.to_string(),
        },
    };

    let picodocs = match agent.get(&format!("{PICODOCS_BASE}/api/stats")).call() {
        Ok(resp) => {
            let detail = resp
                .into_json::<serde_json::Value>()
                .ok()
                .map(|v| {
                    let docs = v.get("documents").and_then(|n| n.as_u64()).unwrap_or(0);
                    let chunks = v.get("chunks").and_then(|n| n.as_u64()).unwrap_or(0);
                    format!("{docs} docs · {chunks} chunks")
                })
                .unwrap_or_else(|| "online".to_string());
            LocalServiceState {
                online: true,
                detail,
                url: PICODOCS_BASE.to_string(),
            }
        }
        Err(_) => LocalServiceState {
            online: false,
            detail: "offline (:7890)".to_string(),
            url: PICODOCS_BASE.to_string(),
        },
    };

    LocalAiStatusSnapshot {
        picocode,
        picovoice,
        picodocs,
    }
}

pub fn preset_system_prompt(preset: &str) -> (&'static str, u32) {
    match preset {
        "translate" => (
            "You are a precise technical and business translator. If the input is Turkish, translate it into natural professional English. If it is English (or another language), translate it into natural professional Turkish. Output ONLY the translation.",
            512,
        ),
        "reply" => (
            "You are a sharp executive communication assistant. Write a concise, polite, ready-to-send reply (email or WhatsApp style) in the same language as the input. No fluff.",
            400,
        ),
        "summarize" => (
            "Summarize the provided text into 3 crisp, high-signal bullet points in the same language as the input.",
            350,
        ),
        "actions" => (
            "Extract concrete, actionable tasks from the input. Output ONLY a plain bullet list starting with '- ', one short task per line, in the same language as the input.",
            350,
        ),
        "morning_brief" => (
            "You are veliq Daily Assistant. Produce a crisp, practical daily brief using ONLY the real facts provided in CONTEXT (date/time, weather, open tasks, notes, active AI agents, indexed docs). NEVER invent or output bracketed placeholders like [Current weather] or [Top headline]. If tasks/notes are empty, suggest 2 concrete next actions based on the active workspace/docs. Format with 4 concise bullet points (Weather & Day, Priorities, Workspace & Agents, Focus Tip). Reply in Turkish.",
            480,
        ),
        _ => (
            "You are veliq Quick Assist, a fast offline daily assistant. Give a direct, helpful, concise answer in the user's language.",
            600,
        ),
    }
}

fn fetch_live_weather_line(city: &str) -> Option<String> {
    let clean = city.trim();
    let target = if clean.is_empty() { "Istanbul" } else { clean };
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_millis(1200))
        .timeout_read(Duration::from_millis(2200))
        .build();
    let geo_url = format!(
        "https://geocoding-api.open-meteo.com/v1/search?name={}&count=1&language=en&format=json",
        percent_encode(target)
    );
    let geo: serde_json::Value = agent.get(&geo_url).call().ok()?.into_json().ok()?;
    let first = geo.get("results")?.as_array()?.first()?;
    let lat = first.get("latitude")?.as_f64()?;
    let lon = first.get("longitude")?.as_f64()?;
    let resolved = first
        .get("name")
        .and_then(|s| s.as_str())
        .unwrap_or(target);

    let wx_url = format!(
        "https://api.open-meteo.com/v1/forecast?latitude={lat:.4}&longitude={lon:.4}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m"
    );
    let wx: serde_json::Value = agent.get(&wx_url).call().ok()?.into_json().ok()?;
    let cur = wx.get("current")?;
    let temp = cur.get("temperature_2m")?.as_f64()?;
    let feels = cur.get("apparent_temperature").and_then(|v| v.as_f64()).unwrap_or(temp);
    let wind = cur.get("wind_speed_10m").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let code = cur.get("weather_code").and_then(|v| v.as_i64()).unwrap_or(0);
    let cond = match code {
        0 => "Açık / Clear",
        1..=3 => "Parçalı Bulutlu / Partly Cloudy",
        45 | 48 => "Sisli / Fog",
        51..=67 => "Yağmurlu / Rain",
        71..=77 => "Karlı / Snow",
        80..=82 => "Sağanak / Showers",
        95..=99 => "Fırtınalı / Thunderstorm",
        _ => "Bulutlu / Cloudy",
    };
    Some(format!(
        "{resolved}: {:.0}°C (hissedilen {:.0}°C), {cond}, rüzgar {:.0} km/h",
        temp, feels, wind
    ))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatTurn {
    pub role: String,
    pub content: String,
}

pub fn run_quick_assist(
    prompt: &str,
    preset: &str,
    context: &str,
    history: &[ChatTurn],
) -> Result<QuickAssistResponse, String> {
    let trimmed = prompt.trim();
    if trimmed.is_empty() && context.trim().is_empty() {
        return Err("Prompt is empty.".to_string());
    }
    let t0 = Instant::now();
    let (llm_base, model) = resolve_active_llm_endpoint()?;

    let (sys_prompt, max_tokens) = preset_system_prompt(preset);
    let mut enriched_context = context.trim().to_string();
    if preset == "morning_brief" {
        if enriched_context.contains("Weather unavailable") || !enriched_context.contains("Weather:") {
            let city = enriched_context
                .lines()
                .find_map(|l| l.strip_prefix("City:"))
                .map(|s| s.trim())
                .unwrap_or("Istanbul");
            if let Some(live_wx) = fetch_live_weather_line(city) {
                if enriched_context.contains("Weather: Weather unavailable") {
                    enriched_context =
                        enriched_context.replace("Weather: Weather unavailable", &format!("Weather: {live_wx}"));
                } else {
                    enriched_context = format!("Weather: {live_wx}\n{enriched_context}");
                }
            }
        }
        // Attach live PicoDocs stats if running
        let probe = short_agent();
        if let Ok(resp) = probe.get(&format!("{PICODOCS_BASE}/api/stats")).call() {
            if let Ok(v) = resp.into_json::<serde_json::Value>() {
                let docs = v.get("documents").and_then(|n| n.as_u64()).unwrap_or(0);
                let chunks = v.get("chunks").and_then(|n| n.as_u64()).unwrap_or(0);
                enriched_context.push_str(&format!("\nLocal PicoDocs Vault: {docs} indexed documents ({chunks} chunks)"));
            }
        }
    }

    let user_content = if enriched_context.is_empty() {
        trimmed.to_string()
    } else if trimmed.is_empty() {
        enriched_context
    } else {
        format!("CONTEXT:\n{}\n\nREQUEST:\n{}", enriched_context, trimmed)
    };

    let mut messages: Vec<serde_json::Value> = vec![serde_json::json!({
        "role": "system",
        "content": sys_prompt
    })];
    // Include recent conversation memory (up to last 10 turns) for real multi-turn chat
    let start = history.len().saturating_sub(10);
    for turn in &history[start..] {
        let role = match turn.role.as_str() {
            "assistant" => "assistant",
            _ => "user",
        };
        let text = turn.content.trim();
        if !text.is_empty() {
            let clipped: String = text.chars().take(1600).collect();
            messages.push(serde_json::json!({
                "role": role,
                "content": clipped
            }));
        }
    }
    messages.push(serde_json::json!({
        "role": "user",
        "content": user_content
    }));

    let payload = serde_json::json!({
        "model": model,
        "messages": messages,
        "temperature": 0.25,
        "max_tokens": max_tokens
    });

    let resp = llm_agent()
        .post(&format!("{llm_base}/chat/completions"))
        .set("Content-Type", "application/json")
        .send_json(payload)
        .map_err(|e| format!("Local AI request failed: {e}"))?;

    let data: serde_json::Value = resp
        .into_json()
        .map_err(|e| format!("Invalid JSON from PicoCode: {e}"))?;

    let answer = data
        .get("choices")
        .and_then(|c| c.as_array())
        .and_then(|a| a.first())
        .and_then(|ch| ch.get("message"))
        .and_then(|m| m.get("content"))
        .and_then(|s| s.as_str())
        .unwrap_or("")
        .trim()
        .to_string();

    Ok(QuickAssistResponse {
        answer,
        model,
        preset: preset.to_string(),
        elapsed_ms: t0.elapsed().as_millis() as u64,
    })
}

pub fn search_picodocs(query: &str, top_k: usize) -> Result<Vec<DocsSearchHit>, String> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    ensure_picodocs_running()?;
    let url = format!(
        "{PICODOCS_BASE}/api/search?q={}&top_k={}",
        percent_encode(q),
        top_k.clamp(1, 12)
    );
    let resp = short_agent()
        .get(&url)
        .call()
        .map_err(|e| format!("PicoDocs (:7890) unreachable: {e}"))?;
    let val: serde_json::Value = resp
        .into_json()
        .map_err(|e| format!("Invalid PicoDocs response: {e}"))?;
    let hits = val
        .get("citations")
        .and_then(|c| c.as_array())
        .map(|arr| {
            arr.iter()
                .map(|item| DocsSearchHit {
                    doc_name: item
                        .get("doc_name")
                        .and_then(|s| s.as_str())
                        .unwrap_or("")
                        .to_string(),
                    page: item.get("page").and_then(|n| n.as_i64()).unwrap_or(1),
                    snippet: item
                        .get("snippet")
                        .and_then(|s| s.as_str())
                        .unwrap_or("")
                        .to_string(),
                    score: item.get("score").and_then(|n| n.as_f64()).unwrap_or(0.0),
                })
                .collect()
        })
        .unwrap_or_default();
    Ok(hits)
}

pub fn speak_via_picovoice(
    text: &str,
    voice: &str,
    speed: f32,
) -> Result<VoiceSpeakResponse, String> {
    let clean = text.trim();
    if clean.is_empty() {
        return Err("Nothing to speak.".to_string());
    }
    ensure_picovoice_running()?;
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(2))
        .timeout_read(Duration::from_secs(45))
        .build();

    let html = agent
        .get(&format!("{PICOVOICE_BASE}/"))
        .call()
        .map_err(|e| format!("PicoVoice (:7880) unreachable: {e}"))?
        .into_string()
        .map_err(|e| format!("Failed reading PicoVoice page: {e}"))?;

    let token = extract_js_csrf(&html)
        .ok_or_else(|| "Could not read PicoVoice session token.".to_string())?;

    let chosen_voice = if voice.trim().is_empty() {
        "tr-dfki"
    } else {
        voice.trim()
    };

    let clamped_speed = if speed.is_finite() {
        speed.clamp(0.7, 1.5)
    } else {
        1.0
    };
    let clipped: String = clean.chars().take(900).collect();

    let resp = agent
        .post(&format!("{PICOVOICE_BASE}/api/speak"))
        .set("Content-Type", "application/json")
        .set("Origin", PICOVOICE_BASE)
        .set("X-PicoVoice-Token", &token)
        .send_json(serde_json::json!({
            "text": clipped,
            "voice": chosen_voice,
            "speed": clamped_speed
        }))
        .map_err(|e| format!("PicoVoice synthesis failed: {e}"))?;

    let val: serde_json::Value = resp
        .into_json()
        .map_err(|e| format!("Invalid PicoVoice JSON: {e}"))?;
    let wav_file = val
        .get("wav_file")
        .and_then(|s| s.as_str())
        .unwrap_or("")
        .to_string();
    let size_bytes = val.get("size_bytes").and_then(|n| n.as_u64()).unwrap_or(0);
    if wav_file.is_empty() {
        return Err("PicoVoice returned no audio file.".to_string());
    }
    Ok(VoiceSpeakResponse {
        audio_url: format!("{PICOVOICE_BASE}/api/file?name={}", percent_encode(&wav_file)),
        wav_file,
        size_bytes,
    })
}

pub fn transcribe_via_picovoice(
    filename: &str,
    data_b64: &str,
    language: &str,
    summarize: bool,
) -> Result<VoiceTranscribeResponse, String> {
    if data_b64.trim().is_empty() {
        return Err("Audio payload is empty.".to_string());
    }
    ensure_picovoice_running()?;
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(2))
        .timeout_read(Duration::from_secs(180))
        .build();

    let html = agent
        .get(&format!("{PICOVOICE_BASE}/"))
        .call()
        .map_err(|e| format!("PicoVoice (:7880) unreachable: {e}"))?
        .into_string()
        .map_err(|e| format!("Failed reading PicoVoice page: {e}"))?;

    let token = extract_js_csrf(&html)
        .ok_or_else(|| "Could not read PicoVoice session token.".to_string())?;

    let resp = agent
        .post(&format!("{PICOVOICE_BASE}/api/transcribe"))
        .set("Content-Type", "application/json")
        .set("Origin", PICOVOICE_BASE)
        .set("X-PicoVoice-Token", &token)
        .send_json(serde_json::json!({
            "filename": if filename.trim().is_empty() { "mic_note.webm" } else { filename.trim() },
            "data_b64": data_b64,
            "model": "large-v3-turbo",
            "language": if language.trim().is_empty() { "tr" } else { language.trim() },
            "summarize": summarize,
            "burn_subs": false
        }))
        .map_err(|e| format!("PicoVoice transcription failed: {e}"))?;

    let val: serde_json::Value = resp
        .into_json()
        .map_err(|e| format!("Invalid PicoVoice JSON: {e}"))?;
    Ok(VoiceTranscribeResponse {
        text: val.get("text").and_then(|s| s.as_str()).unwrap_or("").trim().to_string(),
        summary: val.get("summary").and_then(|s| s.as_str()).unwrap_or("").trim().to_string(),
        txt_file: val.get("txt_file").and_then(|s| s.as_str()).unwrap_or("").to_string(),
        srt_file: val.get("srt_file").and_then(|s| s.as_str()).unwrap_or("").to_string(),
    })
}

pub fn upload_doc_to_picodocs(
    filename: &str,
    data_b64: &str,
) -> Result<DocsUploadResponse, String> {
    if data_b64.trim().is_empty() {
        return Err("Document payload is empty.".to_string());
    }
    ensure_picodocs_running()?;
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(2))
        .timeout_read(Duration::from_secs(60))
        .build();

    let html = agent
        .get(&format!("{PICODOCS_BASE}/"))
        .call()
        .map_err(|e| format!("PicoDocs (:7890) unreachable: {e}"))?
        .into_string()
        .map_err(|e| format!("Failed reading PicoDocs page: {e}"))?;

    let token = extract_js_csrf(&html)
        .ok_or_else(|| "Could not read PicoDocs session token.".to_string())?;

    let resp = agent
        .post(&format!("{PICODOCS_BASE}/api/upload"))
        .set("Content-Type", "application/json")
        .set("Origin", PICODOCS_BASE)
        .set("X-PicoDocs-Token", &token)
        .send_json(serde_json::json!({
            "filename": filename,
            "data_b64": data_b64
        }))
        .map_err(|e| format!("PicoDocs upload failed: {e}"))?;

    let val: serde_json::Value = resp
        .into_json()
        .map_err(|e| format!("Invalid PicoDocs JSON: {e}"))?;

    let an = val.get("analysis");
    let top_keywords = an
        .and_then(|a| a.get("top_keywords"))
        .and_then(|k| k.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| item.get("word").and_then(|s| s.as_str()).map(String::from))
                .take(8)
                .collect()
        })
        .unwrap_or_default();
    let headings = an
        .and_then(|a| a.get("headings"))
        .and_then(|h| h.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|s| s.as_str().map(String::from))
                .take(6)
                .collect()
        })
        .unwrap_or_default();

    Ok(DocsUploadResponse {
        doc_id: val.get("doc_id").and_then(|n| n.as_i64()).unwrap_or(0),
        name: val.get("name").and_then(|s| s.as_str()).unwrap_or(filename).to_string(),
        chunks: val.get("chunks").and_then(|n| n.as_u64()).unwrap_or(0),
        pages: an.and_then(|a| a.get("pages")).and_then(|n| n.as_u64()).unwrap_or(0),
        words: an.and_then(|a| a.get("words")).and_then(|n| n.as_u64()).unwrap_or(0),
        read_minutes: an.and_then(|a| a.get("read_minutes")).and_then(|n| n.as_u64()).unwrap_or(0),
        top_keywords,
        headings,
    })
}

pub fn analyze_doc_in_picodocs(doc_id: i64, mode: &str) -> Result<QuickAssistResponse, String> {
    let t0 = Instant::now();
    ensure_picodocs_running()?;
    ensure_picocode_running()?;
    let agent = llm_agent();
    let html = agent
        .get(&format!("{PICODOCS_BASE}/"))
        .call()
        .map_err(|e| format!("PicoDocs (:7890) unreachable: {e}"))?
        .into_string()
        .map_err(|e| format!("Failed reading PicoDocs page: {e}"))?;
    let token = extract_js_csrf(&html)
        .ok_or_else(|| "Could not read PicoDocs session token.".to_string())?;

    let resp = agent
        .post(&format!("{PICODOCS_BASE}/api/analyze"))
        .set("Content-Type", "application/json")
        .set("Origin", PICODOCS_BASE)
        .set("X-PicoDocs-Token", &token)
        .send_json(serde_json::json!({
            "id": doc_id,
            "use_llm": true,
            "mode": if mode.trim().is_empty() { "brief" } else { mode.trim() }
        }))
        .map_err(|e| format!("PicoDocs AI analysis failed: {e}"))?;

    let val: serde_json::Value = resp
        .into_json()
        .map_err(|e| format!("Invalid PicoDocs JSON: {e}"))?;

    Ok(QuickAssistResponse {
        answer: val.get("ai_summary").and_then(|s| s.as_str()).unwrap_or("").trim().to_string(),
        model: val.get("ai_model").and_then(|s| s.as_str()).unwrap_or("local-llm").to_string(),
        preset: mode.to_string(),
        elapsed_ms: t0.elapsed().as_millis() as u64,
    })
}

pub fn convert_doc_in_picodocs(
    doc_id: i64,
    format: &str,
    ai_summary: &str,
) -> Result<DocsConvertResponse, String> {
    ensure_picodocs_running()?;
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(2))
        .timeout_read(Duration::from_secs(30))
        .build();
    let html = agent
        .get(&format!("{PICODOCS_BASE}/"))
        .call()
        .map_err(|e| format!("PicoDocs (:7890) unreachable: {e}"))?
        .into_string()
        .map_err(|e| format!("Failed reading PicoDocs page: {e}"))?;
    let token = extract_js_csrf(&html)
        .ok_or_else(|| "Could not read PicoDocs session token.".to_string())?;

    let resp = agent
        .post(&format!("{PICODOCS_BASE}/api/convert"))
        .set("Content-Type", "application/json")
        .set("Origin", PICODOCS_BASE)
        .set("X-PicoDocs-Token", &token)
        .send_json(serde_json::json!({
            "id": doc_id,
            "format": if format.trim().is_empty() { "docx" } else { format.trim() },
            "include_analysis": true,
            "ai_summary": ai_summary
        }))
        .map_err(|e| format!("PicoDocs convert failed: {e}"))?;

    let val: serde_json::Value = resp
        .into_json()
        .map_err(|e| format!("Invalid PicoDocs JSON: {e}"))?;
    let output_name = val
        .get("output_name")
        .and_then(|s| s.as_str())
        .unwrap_or("")
        .to_string();
    let size_bytes = val.get("size_bytes").and_then(|n| n.as_u64()).unwrap_or(0);
    if output_name.is_empty() {
        return Err("PicoDocs returned no export filename.".to_string());
    }
    Ok(DocsConvertResponse {
        download_url: format!(
            "{PICODOCS_BASE}/api/export?name={}",
            percent_encode(&output_name)
        ),
        output_name,
        size_bytes,
    })
}

fn extract_js_csrf(html: &str) -> Option<String> {
    let marker = "const CSRF = \"";
    let start = html.find(marker)? + marker.len();
    let rest = &html[start..];
    let end = rest.find('"')?;
    Some(rest[..end].to_string())
}

fn kill_picocode_process() {
    #[cfg(windows)]
    {
        let mut cmd = Command::new("taskkill");
        cmd.args(["/F", "/IM", "llama-server.exe"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW);
        let _ = cmd.status();
    }
}

fn kill_python_port_process(port: u16) {
    #[cfg(windows)]
    {
        let script = format!(
            "Get-CimInstance Win32_Process | Where-Object {{ $_.CommandLine -match '--port\\s+{port}' }} | ForEach-Object {{ Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }}"
        );
        let mut cmd = Command::new("powershell");
        cmd.args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &script])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW);
        let _ = cmd.status();
    }
}

pub fn list_installed_models() -> Vec<InstalledLocalModel> {
    let probe = short_agent();
    let active_id = if picocode_is_ready(&probe) {
        detect_active_model(&probe).unwrap_or_default().to_lowercase()
    } else {
        String::new()
    };
    let root = find_project_dir("PicoCode", "PICOCODE_DIR");
    let catalog: [(&str, &str, &str, &str); 3] = [
        (
            "qwen3-coder-30b",
            "Qwen3-Coder 30B-A3B (MoE)",
            "models/qwen3/Qwen3-Coder-30B-A3B-Instruct-IQ4_XS.gguf",
            "MoE · Direct",
        ),
        (
            "inkling2-mini",
            "Inkling 2 Mini 26B (MoE)",
            "models/inkling2/Inkling-2-Mini-UD-Q4_K_M.gguf",
            "MoE · Reasoning",
        ),
        (
            "qwen25-coder-7b",
            "Qwen2.5-Coder 7B (Dense)",
            "models/qwen25/qwen2.5-coder-7b-instruct-q4_k_m.gguf",
            "Dense · Ultra-Fast",
        ),
    ];

    catalog
        .iter()
        .map(|(id, label, rel, arch)| {
            let meta = root
                .as_ref()
                .map(|r| r.join(rel))
                .and_then(|p| std::fs::metadata(p).ok());
            let installed = meta.is_some();
            let size_gb = meta
                .map(|m| (m.len() as f64) / (1024.0 * 1024.0 * 1024.0))
                .unwrap_or(0.0);
            let active = !active_id.is_empty() && active_id.contains(id);
            InstalledLocalModel {
                id: (*id).to_string(),
                label: (*label).to_string(),
                size_gb: (size_gb * 10.0).round() / 10.0,
                installed,
                active,
                arch: (*arch).to_string(),
            }
        })
        .collect()
}

pub fn switch_picocode_model(model_id: &str) -> Result<LocalAiStatusSnapshot, String> {
    let lock = PICOCODE_BOOT_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock.lock().map_err(|_| "PicoCode boot lock poisoned".to_string())?;

    let root = find_project_dir("PicoCode", "PICOCODE_DIR")
        .ok_or_else(|| "PicoCode directory not found.".to_string())?;
    let engine_exe = [
        root.join("engine").join("llama-vulkan").join("llama-server.exe"),
        root.join("engine").join("llama-cuda").join("llama-server.exe"),
    ]
    .into_iter()
    .find(|p| p.is_file())
    .ok_or_else(|| "llama-server.exe not found in PicoCode\\engine.".to_string())?;

    let (rel, alias, is_moe, is_looped) = match model_id.trim() {
        "qwen25-coder-7b" => (
            "models/qwen25/qwen2.5-coder-7b-instruct-q4_k_m.gguf",
            "qwen25-coder-7b",
            false,
            false,
        ),
        "inkling2-mini" => (
            "models/inkling2/Inkling-2-Mini-UD-Q4_K_M.gguf",
            "inkling2-mini",
            true,
            true,
        ),
        _ => (
            "models/qwen3/Qwen3-Coder-30B-A3B-Instruct-IQ4_XS.gguf",
            "qwen3-coder-30b",
            true,
            false,
        ),
    };
    let model_path = root.join(rel);
    if !model_path.is_file() {
        return Err(format!("Model file not installed: {rel}"));
    }

    kill_picocode_process();
    std::thread::sleep(Duration::from_millis(350));

    let logical_cpus = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(8);
    let phys_threads = if logical_cpus <= 4 {
        (logical_cpus.saturating_sub(1)).max(2)
    } else {
        (logical_cpus / 2).max(4)
    };

    let mut args: Vec<String> = vec![
        "-m".into(),
        model_path.to_string_lossy().to_string(),
        "--alias".into(),
        alias.into(),
        "--host".into(),
        "127.0.0.1".into(),
        "--port".into(),
        "8080".into(),
        "-np".into(),
        "1".into(),
        "-c".into(),
        "8192".into(),
        "-ngl".into(),
        if is_moe { "99".into() } else { "20".into() },
        "-t".into(),
        phys_threads.to_string(),
        "-tb".into(),
        logical_cpus.to_string(),
        "-b".into(),
        "1024".into(),
        "-ub".into(),
        "256".into(),
        "-ctk".into(),
        "q8_0".into(),
        "-ctv".into(),
        "q8_0".into(),
        "-fa".into(),
        "on".into(),
        "-fit".into(),
        "off".into(),
        "-lm".into(),
        "mmap".into(),
        "--no-repack".into(),
        "--no-warmup".into(),
        "--poll".into(),
        "100".into(),
        "--jinja".into(),
        "--temp".into(),
        "0.35".into(),
        "--top-p".into(),
        "0.9".into(),
        "--min-p".into(),
        "0.05".into(),
    ];
    if !is_looped {
        args.extend(["--cache-reuse".into(), "256".into()]);
    }
    if is_moe {
        args.extend([
            "--cpu-moe".into(),
            "--no-op-offload".into(),
            "--no-host".into(),
        ]);
        if is_looped {
            args.extend([
                "--reasoning-budget".into(),
                "512".into(),
                "--no-reasoning-preserve".into(),
            ]);
        } else {
            args.extend(["--spec-type".into(), "ngram-mod".into()]);
        }
    } else {
        args.push("--no-op-offload".into());
    }

    spawn_hidden(&engine_exe.to_string_lossy(), &args, &root)?;
    let probe = short_agent();
    let deadline = Instant::now() + Duration::from_secs(60);
    while Instant::now() < deadline {
        if picocode_is_ready(&probe) {
            return Ok(probe_local_ai_status());
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    Err("Model switch timed out waiting for PicoCode (:8080).".to_string())
}

pub fn control_local_service(
    service: &str,
    action: &str,
) -> Result<LocalAiStatusSnapshot, String> {
    let svc = service.trim().to_ascii_lowercase();
    let act = action.trim().to_ascii_lowercase();
    match (svc.as_str(), act.as_str()) {
        ("picocode", "stop") => {
            kill_picocode_process();
            std::thread::sleep(Duration::from_millis(250));
        }
        ("picocode", "restart") => {
            kill_picocode_process();
            std::thread::sleep(Duration::from_millis(350));
            ensure_picocode_running()?;
        }
        ("picocode", "start") => {
            ensure_picocode_running()?;
        }
        ("picodocs", "stop") => {
            kill_python_port_process(7890);
            std::thread::sleep(Duration::from_millis(250));
        }
        ("picodocs", "restart") => {
            kill_python_port_process(7890);
            std::thread::sleep(Duration::from_millis(300));
            ensure_picodocs_running()?;
        }
        ("picodocs", "start") => {
            ensure_picodocs_running()?;
        }
        ("picovoice", "stop") => {
            kill_python_port_process(7880);
            std::thread::sleep(Duration::from_millis(250));
        }
        ("picovoice", "restart") => {
            kill_python_port_process(7880);
            std::thread::sleep(Duration::from_millis(300));
            ensure_picovoice_running()?;
        }
        ("picovoice", "start") => {
            ensure_picovoice_running()?;
        }
        ("all", "stop") => {
            kill_picocode_process();
            kill_python_port_process(7890);
            kill_python_port_process(7880);
            std::thread::sleep(Duration::from_millis(300));
        }
        ("all", "start") => {
            let _ = ensure_picodocs_running();
            let _ = ensure_picovoice_running();
            ensure_picocode_running()?;
        }
        _ => return Err(format!("Unsupported service/action: {svc}/{act}")),
    }
    Ok(probe_local_ai_status())
}

pub fn list_picodocs_documents() -> Result<Vec<DocsLibraryItem>, String> {
    ensure_picodocs_running()?;
    let resp = short_agent()
        .get(&format!("{PICODOCS_BASE}/api/docs"))
        .call()
        .map_err(|e| format!("PicoDocs (:7890) unreachable: {e}"))?;
    let val: serde_json::Value = resp
        .into_json()
        .map_err(|e| format!("Invalid PicoDocs JSON: {e}"))?;
    let items = val
        .get("documents")
        .and_then(|d| d.as_array())
        .map(|arr| {
            arr.iter()
                .map(|item| DocsLibraryItem {
                    id: item.get("id").and_then(|n| n.as_i64()).unwrap_or(0),
                    name: item
                        .get("name")
                        .and_then(|s| s.as_str())
                        .unwrap_or("Document")
                        .to_string(),
                    pages: item.get("pages").and_then(|n| n.as_u64()).unwrap_or(0),
                    words: item.get("words").and_then(|n| n.as_u64()).unwrap_or(0),
                    chunks: item.get("chunks").and_then(|n| n.as_u64()).unwrap_or(0),
                })
                .collect()
        })
        .unwrap_or_default();
    Ok(items)
}

pub fn delete_picodocs_document(doc_id: i64) -> Result<(), String> {
    ensure_picodocs_running()?;
    let agent = short_agent();
    let html = agent
        .get(&format!("{PICODOCS_BASE}/"))
        .call()
        .map_err(|e| format!("PicoDocs (:7890) unreachable: {e}"))?
        .into_string()
        .map_err(|e| format!("Failed reading PicoDocs page: {e}"))?;
    let token = extract_js_csrf(&html)
        .ok_or_else(|| "Could not read PicoDocs session token.".to_string())?;
    agent
        .post(&format!("{PICODOCS_BASE}/api/docs/delete"))
        .set("Content-Type", "application/json")
        .set("Origin", PICODOCS_BASE)
        .set("X-PicoDocs-Token", &token)
        .send_json(serde_json::json!({ "id": doc_id }))
        .map_err(|e| format!("Delete document failed: {e}"))?;
    Ok(())
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn list_active_chat_streams() -> Vec<ActiveChatStreamSnapshot> {
    let states = ACTIVE_STREAM_STATES.get_or_init(|| Mutex::new(HashMap::new()));
    let now = now_ms();
    if let Ok(mut guard) = states.lock() {
        // Keep active streams + recently completed streams for 5 minutes so reopened windows recover effortlessly
        guard.retain(|_, v| !v.done || now.saturating_sub(v.updated_at_ms) < 300_000);
        return guard.values().cloned().collect();
    }
    Vec::new()
}

static PICO_CHATS_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

pub fn load_pico_chats(data_dir: &Path) -> Option<serde_json::Value> {
    let _guard = PICO_CHATS_LOCK.get_or_init(|| Mutex::new(())).lock().ok();
    let path = data_dir.join("pico_chats.json");
    let raw = fs::read_to_string(path).ok()?;
    serde_json::from_str(&raw).ok()
}

pub fn save_pico_chats(data_dir: &Path, payload: &serde_json::Value) -> Result<(), String> {
    let _guard = PICO_CHATS_LOCK
        .get_or_init(|| Mutex::new(()))
        .lock()
        .map_err(|_| "Pico chats lock poisoned".to_string())?;
    fs::create_dir_all(data_dir).map_err(|e| format!("create_dir_all failed: {e}"))?;
    let path = data_dir.join("pico_chats.json");
    let tmp = data_dir.join(format!("pico_chats.{}.tmp", now_ms()));
    let serialized = serde_json::to_string_pretty(payload)
        .map_err(|e| format!("Failed to serialize chats: {e}"))?;
    fs::write(&tmp, serialized.as_bytes()).map_err(|e| format!("Failed to write chat tmp: {e}"))?;
    if fs::rename(&tmp, &path).is_err() {
        fs::write(&path, serialized.as_bytes())
            .map_err(|e| format!("Failed to save pico_chats.json: {e}"))?;
        let _ = fs::remove_file(&tmp);
    }
    Ok(())
}

pub fn cancel_chat_stream(request_id: &str) {
    let map = ACTIVE_STREAMS.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(guard) = map.lock() {
        if let Some(flag) = guard.get(request_id) {
            flag.store(true, Ordering::SeqCst);
        }
    }
}

pub fn run_quick_assist_stream(
    app: &AppHandle,
    request_id: &str,
    thread_id: &str,
    msg_id: &str,
    prompt: &str,
    preset: &str,
    context: &str,
    history: &[ChatTurn],
    attached_doc_name: Option<&str>,
) -> Result<QuickAssistResponse, String> {
    let trimmed = prompt.trim();
    if trimmed.is_empty() && context.trim().is_empty() {
        return Err("Prompt is empty.".to_string());
    }
    let t0 = Instant::now();
    let started_ms = now_ms();
    let cancel_flag = Arc::new(AtomicBool::new(false));
    {
        let map = ACTIVE_STREAMS.get_or_init(|| Mutex::new(HashMap::new()));
        if let Ok(mut guard) = map.lock() {
            guard.insert(request_id.to_string(), Arc::clone(&cancel_flag));
        }
    }
    {
        let states = ACTIVE_STREAM_STATES.get_or_init(|| Mutex::new(HashMap::new()));
        if let Ok(mut guard) = states.lock() {
            guard.insert(
                request_id.to_string(),
                ActiveChatStreamSnapshot {
                    request_id: request_id.to_string(),
                    thread_id: thread_id.to_string(),
                    msg_id: msg_id.to_string(),
                    text: String::new(),
                    done: false,
                    cancelled: false,
                    error: None,
                    model: String::new(),
                    elapsed_ms: 0,
                    started_at_ms: started_ms,
                    updated_at_ms: started_ms,
                },
            );
        }
    }

    let cleanup = || {
        let map = ACTIVE_STREAMS.get_or_init(|| Mutex::new(HashMap::new()));
        if let Ok(mut guard) = map.lock() {
            guard.remove(request_id);
        }
    };

    let mark_state_error = |err_msg: &str| {
        let states = ACTIVE_STREAM_STATES.get_or_init(|| Mutex::new(HashMap::new()));
        if let Ok(mut guard) = states.lock() {
            if let Some(st) = guard.get_mut(request_id) {
                st.done = true;
                st.error = Some(err_msg.to_string());
                st.elapsed_ms = t0.elapsed().as_millis() as u64;
                st.updated_at_ms = now_ms();
            }
        }
    };

    let (llm_base, model) = match resolve_active_llm_endpoint() {
        Ok(pair) => pair,
        Err(e) => {
            mark_state_error(&e);
            cleanup();
            return Err(e);
        }
    };
    {
        let states = ACTIVE_STREAM_STATES.get_or_init(|| Mutex::new(HashMap::new()));
        if let Ok(mut guard) = states.lock() {
            if let Some(st) = guard.get_mut(request_id) {
                st.model = model.clone();
                st.updated_at_ms = now_ms();
            }
        }
    }

    let (sys_prompt, max_tokens) = preset_system_prompt(preset);
    let mut enriched_context = context.trim().to_string();

    if preset == "morning_brief" {
        if enriched_context.contains("Weather unavailable") || !enriched_context.contains("Weather:") {
            let city = enriched_context
                .lines()
                .find_map(|l| l.strip_prefix("City:"))
                .map(|s| s.trim())
                .unwrap_or("Istanbul");
            if let Some(live_wx) = fetch_live_weather_line(city) {
                if enriched_context.contains("Weather: Weather unavailable") {
                    enriched_context = enriched_context
                        .replace("Weather: Weather unavailable", &format!("Weather: {live_wx}"));
                } else {
                    enriched_context = format!("Weather: {live_wx}\n{enriched_context}");
                }
            }
        }
        let probe = short_agent();
        if let Ok(resp) = probe.get(&format!("{PICODOCS_BASE}/api/stats")).call() {
            if let Ok(v) = resp.into_json::<serde_json::Value>() {
                let docs = v.get("documents").and_then(|n| n.as_u64()).unwrap_or(0);
                let chunks = v.get("chunks").and_then(|n| n.as_u64()).unwrap_or(0);
                enriched_context.push_str(&format!(
                    "\nLocal PicoDocs Vault: {docs} indexed documents ({chunks} chunks)"
                ));
            }
        }
    }

    // If user attached a document from PicoDocs vault, pull grounded passages automatically
    if let Some(doc_name) = attached_doc_name.filter(|s| !s.trim().is_empty()) {
        if let Ok(hits) = search_picodocs(trimmed, 5) {
            let matched: Vec<String> = hits
                .into_iter()
                .filter(|h| h.doc_name.eq_ignore_ascii_case(doc_name) || hits_fallback(&h.doc_name, doc_name))
                .take(4)
                .map(|h| format!("[{} p.{}]: {}", h.doc_name, h.page, h.snippet))
                .collect();
            if !matched.is_empty() {
                if !enriched_context.is_empty() {
                    enriched_context.push_str("\n\n");
                }
                enriched_context.push_str(&format!(
                    "GROUNDED DOCUMENT EXCERPTS ({doc_name}):\n{}",
                    matched.join("\n")
                ));
            }
        }
    }

    let user_content = if enriched_context.is_empty() {
        trimmed.to_string()
    } else if trimmed.is_empty() {
        enriched_context
    } else {
        format!("CONTEXT:\n{}\n\nREQUEST:\n{}", enriched_context, trimmed)
    };

    let mut messages: Vec<serde_json::Value> = vec![serde_json::json!({
        "role": "system",
        "content": sys_prompt
    })];
    let start = history.len().saturating_sub(10);
    for turn in &history[start..] {
        let role = if turn.role == "assistant" { "assistant" } else { "user" };
        let text = turn.content.trim();
        if !text.is_empty() {
            let clipped: String = text.chars().take(1600).collect();
            messages.push(serde_json::json!({ "role": role, "content": clipped }));
        }
    }
    messages.push(serde_json::json!({ "role": "user", "content": user_content }));

    let payload = serde_json::json!({
        "model": model,
        "messages": messages,
        "temperature": 0.25,
        "max_tokens": max_tokens,
        "stream": true
    });

    let resp = match llm_agent()
        .post(&format!("{llm_base}/chat/completions"))
        .set("Content-Type", "application/json")
        .send_json(payload)
    {
        Ok(r) => r,
        Err(e) => {
            let err_str = format!("Local AI stream failed: {e}");
            mark_state_error(&err_str);
            cleanup();
            return Err(err_str);
        }
    };

    let reader = BufReader::new(resp.into_reader());
    let mut full_answer = String::new();
    let mut reasoning_fallback = String::new();
    let mut was_cancelled = false;
    let mut stream_io_err: Option<String> = None;

    for line_res in reader.lines() {
        if cancel_flag.load(Ordering::SeqCst) {
            was_cancelled = true;
            break;
        }
        let line = match line_res {
            Ok(l) => l,
            Err(e) => {
                stream_io_err = Some(format!("Stream interrupted: {e}"));
                break;
            }
        };
        let trimmed_line = line.trim();
        let Some(data_str) = trimmed_line.strip_prefix("data:") else {
            continue;
        };
        let payload_str = data_str.trim();
        if payload_str == "[DONE]" {
            break;
        }
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(payload_str) {
            let delta_obj = val
                .get("choices")
                .and_then(|c| c.as_array())
                .and_then(|a| a.first())
                .and_then(|ch| ch.get("delta"));
            if let Some(r_txt) = delta_obj
                .and_then(|d| d.get("reasoning_content").or_else(|| d.get("reasoning")))
                .and_then(|s| s.as_str())
            {
                if !r_txt.is_empty() && reasoning_fallback.len() < 4000 {
                    reasoning_fallback.push_str(r_txt);
                }
            }
            if let Some(delta) = delta_obj
                .and_then(|d| d.get("content"))
                .and_then(|s| s.as_str())
            {
                if !delta.is_empty() {
                    full_answer.push_str(delta);
                    let elapsed = t0.elapsed().as_millis() as u64;
                    {
                        let states = ACTIVE_STREAM_STATES.get_or_init(|| Mutex::new(HashMap::new()));
                        if let Ok(mut guard) = states.lock() {
                            if let Some(st) = guard.get_mut(request_id) {
                                st.text.push_str(delta);
                                st.elapsed_ms = elapsed;
                                st.updated_at_ms = now_ms();
                            }
                        }
                    }
                    let _ = app.emit(
                        "pico://chat-delta",
                        ChatStreamDeltaEvent {
                            request_id: request_id.to_string(),
                            thread_id: thread_id.to_string(),
                            msg_id: msg_id.to_string(),
                            delta: delta.to_string(),
                            done: false,
                            cancelled: false,
                            model: model.clone(),
                            elapsed_ms: elapsed,
                        },
                    );
                }
            }
        }
    }

    // Reasoning-model fallback: if model spent its token budget in reasoning_content and emitted 0 content tokens,
    // surface the reasoning text instead of leaving an empty assistant bubble.
    if full_answer.trim().is_empty() && !was_cancelled && !reasoning_fallback.trim().is_empty() {
        full_answer = reasoning_fallback.trim().to_string();
        let elapsed = t0.elapsed().as_millis() as u64;
        {
            let states = ACTIVE_STREAM_STATES.get_or_init(|| Mutex::new(HashMap::new()));
            if let Ok(mut guard) = states.lock() {
                if let Some(st) = guard.get_mut(request_id) {
                    st.text = full_answer.clone();
                    st.elapsed_ms = elapsed;
                    st.updated_at_ms = now_ms();
                }
            }
        }
        let _ = app.emit(
            "pico://chat-delta",
            ChatStreamDeltaEvent {
                request_id: request_id.to_string(),
                thread_id: thread_id.to_string(),
                msg_id: msg_id.to_string(),
                delta: full_answer.clone(),
                done: false,
                cancelled: false,
                model: model.clone(),
                elapsed_ms: elapsed,
            },
        );
    }

    cleanup();
    let elapsed_ms = t0.elapsed().as_millis() as u64;
    if let Some(err_msg) = stream_io_err {
        if full_answer.trim().is_empty() {
            {
                let states = ACTIVE_STREAM_STATES.get_or_init(|| Mutex::new(HashMap::new()));
                if let Ok(mut guard) = states.lock() {
                    if let Some(st) = guard.get_mut(request_id) {
                        st.done = true;
                        st.error = Some(err_msg.clone());
                        st.elapsed_ms = elapsed_ms;
                        st.updated_at_ms = now_ms();
                    }
                }
            }
            let _ = app.emit(
                "pico://chat-delta",
                ChatStreamDeltaEvent {
                    request_id: request_id.to_string(),
                    thread_id: thread_id.to_string(),
                    msg_id: msg_id.to_string(),
                    delta: String::new(),
                    done: true,
                    cancelled: false,
                    model: model.clone(),
                    elapsed_ms,
                },
            );
            return Err(err_msg);
        }
    }
    {
        let states = ACTIVE_STREAM_STATES.get_or_init(|| Mutex::new(HashMap::new()));
        if let Ok(mut guard) = states.lock() {
            if let Some(st) = guard.get_mut(request_id) {
                st.done = true;
                st.cancelled = was_cancelled;
                st.elapsed_ms = elapsed_ms;
                st.updated_at_ms = now_ms();
            }
        }
    }
    let _ = app.emit(
        "pico://chat-delta",
        ChatStreamDeltaEvent {
            request_id: request_id.to_string(),
            thread_id: thread_id.to_string(),
            msg_id: msg_id.to_string(),
            delta: String::new(),
            done: true,
            cancelled: was_cancelled,
            model: model.clone(),
            elapsed_ms,
        },
    );

    Ok(QuickAssistResponse {
        answer: full_answer.trim().to_string(),
        model,
        preset: preset.to_string(),
        elapsed_ms,
    })
}

fn hits_fallback(hit_name: &str, wanted: &str) -> bool {
    hit_name.to_lowercase().contains(&wanted.to_lowercase())
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopAiContext {
    pub clipboard_text: String,
    pub clipboard_preview: String,
    pub clipboard_chars: usize,
    pub active_app_name: String,
    pub active_window_title: String,
    pub workspace_path: String,
    pub project_name: String,
    pub git_branch: Option<String>,
    pub git_dirty: usize,
    pub git_summary: String,
    pub active_ports: Vec<u16>,
    pub agent_summary: String,
}

/// Reads plain UTF-16 text from the Windows clipboard without prompting WebView permissions.
#[cfg(windows)]
pub fn read_clipboard_text(max_chars: usize) -> String {
    use windows::Win32::Foundation::{HANDLE, HGLOBAL, HWND};
    use windows::Win32::System::DataExchange::{CloseClipboard, GetClipboardData, OpenClipboard};
    use windows::Win32::System::Memory::{GlobalLock, GlobalUnlock};

    const CF_UNICODETEXT: u32 = 13;
    unsafe {
        if OpenClipboard(HWND(std::ptr::null_mut())).is_err() {
            return String::new();
        }
        let mut out = String::new();
        if let Ok(handle) = GetClipboardData(CF_UNICODETEXT) {
            let hglobal = HGLOBAL(handle.0 as *mut _);
            if !hglobal.0.is_null() {
                let ptr = GlobalLock(hglobal) as *const u16;
                if !ptr.is_null() {
                    let mut len = 0usize;
                    let limit = max_chars.saturating_mul(2).max(256);
                    while len < limit && *ptr.add(len) != 0 {
                        len += 1;
                    }
                    let slice = std::slice::from_raw_parts(ptr, len);
                    out = String::from_utf16_lossy(slice)
                        .chars()
                        .take(max_chars)
                        .collect();
                    let _ = GlobalUnlock(hglobal);
                }
            }
        }
        let _ = CloseClipboard();
        let _ = HANDLE(std::ptr::null_mut());
        out.trim().to_string()
    }
}

#[cfg(not(windows))]
pub fn read_clipboard_text(_max_chars: usize) -> String {
    String::new()
}

pub fn build_git_diff_summary(workspace_path: &str) -> (Option<String>, usize, String) {
    let trimmed = workspace_path.trim();
    if trimmed.is_empty() || !Path::new(trimmed).is_dir() {
        return (None, 0, String::new());
    }
    let st = crate::widgets::git::probe_git_workspace(trimmed);
    if !st.is_git_repo {
        return (None, 0, String::new());
    }
    let mut cmd = Command::new("git");
    cmd.args(["-c", "core.fsmonitor=false", "-C", trimmed, "status", "--short"]);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let short_status = cmd
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| {
            String::from_utf8_lossy(&o.stdout)
                .lines()
                .take(18)
                .collect::<Vec<_>>()
                .join("\n")
        })
        .unwrap_or_default();

    let mut diff_cmd = Command::new("git");
    diff_cmd.args(["-c", "core.fsmonitor=false", "-C", trimmed, "diff", "--stat"]);
    #[cfg(windows)]
    diff_cmd.creation_flags(CREATE_NO_WINDOW);
    let diff_stat = diff_cmd
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| {
            String::from_utf8_lossy(&o.stdout)
                .lines()
                .take(14)
                .collect::<Vec<_>>()
                .join("\n")
        })
        .unwrap_or_default();

    let mut parts = vec![format!(
        "Repo: {} | Branch: {} | Changed files: {}",
        st.repo_name, st.branch, st.dirty_count
    )];
    if !short_status.is_empty() {
        parts.push(format!("git status --short:\n{short_status}"));
    }
    if !diff_stat.is_empty() {
        parts.push(format!("git diff --stat:\n{diff_stat}"));
    }
    (Some(st.branch), st.dirty_count, parts.join("\n\n"))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EcosystemAppStatus {
    pub id: String,
    pub name: String,
    pub tagline: String,
    pub port: u16,
    pub url: String,
    pub installed: bool,
    pub online: bool,
    pub detail: String,
    pub repo_url: String,
}

fn find_optional_repo(env_key: &str, folder_name: &str, marker: &str) -> Option<PathBuf> {
    if let Ok(v) = std::env::var(env_key) {
        let p = PathBuf::from(v.trim());
        if p.join(marker).is_file() {
            return Some(p);
        }
    }
    if let Ok(profile) = std::env::var("USERPROFILE") {
        for rel in [
            format!("Desktop\\Projects\\{folder_name}"),
            format!("Projects\\{folder_name}"),
            format!("Desktop\\{folder_name}"),
        ] {
            let p = PathBuf::from(&profile).join(rel);
            if p.join(marker).is_file() {
                return Some(p);
            }
        }
    }
    None
}

fn probe_http_alive(agent: &ureq::Agent, url: &str) -> bool {
    match agent.get(url).call() {
        Ok(_) => true,
        Err(ureq::Error::Status(code, _)) => code < 500,
        Err(_) => false,
    }
}

pub fn probe_ecosystem_apps() -> Vec<EcosystemAppStatus> {
    let agent = short_agent();

    let picostudio_dir = find_optional_repo("VELIQ_PICOSTUDIO_DIR", "PicoStudio", "picostudio\\cli.py");
    let picostudio_online = probe_http_alive(&agent, "http://127.0.0.1:7900");

    let localvid_dir = find_optional_repo("VELIQ_LOCALVID_DIR", "localVid", "scripts\\web_ui.py");
    let localvid_online = probe_http_alive(&agent, "http://127.0.0.1:7860");

    let picocode_dir = find_optional_repo("VELIQ_PICOCODE_DIR", "PicoCode", "scripts\\serve.py");
    let picocode_online = probe_http_alive(&agent, PICOCODE_HEALTH);

    vec![
        EcosystemAppStatus {
            id: "picostudio".into(),
            name: "PicoStudio IDE".into(),
            tagline: "Local Agentic Coding IDE".into(),
            port: 7900,
            url: "http://127.0.0.1:7900".into(),
            installed: picostudio_dir.is_some(),
            online: picostudio_online,
            detail: if picostudio_online {
                "running (:7900)".into()
            } else if picostudio_dir.is_some() {
                "installed · standby".into()
            } else {
                "optional · not installed".into()
            },
            repo_url: "https://github.com/ffalcon3098-droid/PicoStudio".into(),
        },
        EcosystemAppStatus {
            id: "localvid".into(),
            name: "localVid Studio".into(),
            tagline: "Offline AI Video Cinema".into(),
            port: 7860,
            url: "http://127.0.0.1:7860".into(),
            installed: localvid_dir.is_some(),
            online: localvid_online,
            detail: if localvid_online {
                "running (:7860)".into()
            } else if localvid_dir.is_some() {
                "installed · standby".into()
            } else {
                "optional · not installed".into()
            },
            repo_url: "https://github.com/ffalcon3098-droid/localVid".into(),
        },
        EcosystemAppStatus {
            id: "picocode".into(),
            name: "PicoCode Engine".into(),
            tagline: "Vulkan GGUF Local LLM".into(),
            port: 8080,
            url: "http://127.0.0.1:8080".into(),
            installed: picocode_dir.is_some(),
            online: picocode_online,
            detail: if picocode_online {
                detect_active_model(&agent).unwrap_or_else(|| "online (:8080)".into())
            } else if picocode_dir.is_some() {
                "installed · ~3s cold start".into()
            } else {
                "optional · not installed".into()
            },
            repo_url: "https://github.com/ffalcon3098-droid/PicoCode".into(),
        },
    ]
}

fn kill_python_by_script(script_fragment: &str) {
    #[cfg(windows)]
    {
        let ps = format!(
            "Get-CimInstance Win32_Process | Where-Object {{ $_.CommandLine -like '*{script_fragment}*' }} | ForEach-Object {{ Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }}"
        );
        let _ = Command::new("powershell")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
    }
}

pub fn control_ecosystem_app(
    app_id: &str,
    action: &str,
) -> Result<Vec<EcosystemAppStatus>, String> {
    let id = app_id.trim().to_ascii_lowercase();
    let act = action.trim().to_ascii_lowercase();
    if id == "picocode" {
        let _ = control_local_service("picocode", &act)?;
        return Ok(probe_ecosystem_apps());
    }

    let (env_key, folder, marker, script_rel, port, kill_frag) = match id.as_str() {
        "picostudio" => (
            "VELIQ_PICOSTUDIO_DIR",
            "PicoStudio",
            "picostudio\\cli.py",
            vec!["picostudio\\cli.py", "ide", "--port", "7900", "--no-browser"],
            7900u16,
            "picostudio",
        ),
        "localvid" => (
            "VELIQ_LOCALVID_DIR",
            "localVid",
            "scripts\\web_ui.py",
            vec!["scripts\\web_ui.py", "--port", "7860", "--no-browser"],
            7860u16,
            "localVid",
        ),
        _ => return Err(format!("Unknown ecosystem app: {app_id}")),
    };

    if act == "stop" {
        kill_python_by_script(kill_frag);
        std::thread::sleep(Duration::from_millis(350));
        return Ok(probe_ecosystem_apps());
    }

    let root = find_optional_repo(env_key, folder, marker)
        .ok_or_else(|| format!("{folder} is not installed locally (optional module)."))?;

    let agent = short_agent();
    let url = format!("http://127.0.0.1:{port}");
    if !probe_http_alive(&agent, &url) {
        let mut cmd = Command::new("py");
        cmd.args(&script_rel)
            .current_dir(&root)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);
        let spawned = cmd.spawn().or_else(|_| {
            let mut fb = Command::new("python");
            fb.args(&script_rel)
                .current_dir(&root)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            #[cfg(windows)]
            fb.creation_flags(CREATE_NO_WINDOW);
            fb.spawn()
        });
        spawned.map_err(|e| format!("Failed to start {folder}: {e}"))?;

        let deadline = Instant::now() + Duration::from_secs(12);
        while Instant::now() < deadline {
            if probe_http_alive(&agent, &url) {
                break;
            }
            std::thread::sleep(Duration::from_millis(300));
        }
    }

    Ok(probe_ecosystem_apps())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAiSetupSnapshot {
    pub active_backend: String, // "picocode" | "ollama" | "lmstudio" | "offline"
    pub active_url: String,
    pub active_model: Option<String>,
    pub picocode_online: bool,
    pub ollama_installed: bool,
    pub ollama_online: bool,
    pub ollama_models: Vec<String>,
    pub lmstudio_online: bool,
    pub lmstudio_models: Vec<String>,
    pub winget_available: bool,
    pub git_available: bool,
    pub apps_root: String,
    pub active_install: Option<InstallProgressPayload>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallProgressPayload {
    pub target: String,
    pub phase: String,
    pub line: String,
    pub percent: Option<u8>,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub speed_mbps: Option<f64>,
    pub done: bool,
    pub ok: bool,
}

fn command_exists(bin: &str) -> bool {
    let mut cmd = Command::new("where");
    cmd.arg(bin)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd.status().map(|s| s.success()).unwrap_or(false)
}

fn find_ollama_binary() -> Option<String> {
    if command_exists("ollama") {
        return Some("ollama".to_string());
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        let p = PathBuf::from(local).join("Programs").join("Ollama").join("ollama.exe");
        if p.is_file() {
            return Some(p.to_string_lossy().to_string());
        }
    }
    None
}

fn probe_ollama_models(agent: &ureq::Agent) -> (bool, Vec<String>) {
    let Ok(resp) = agent.get(&format!("{OLLAMA_BASE}/api/tags")).call() else {
        return (false, Vec::new());
    };
    let Ok(val) = resp.into_json::<serde_json::Value>() else {
        return (true, Vec::new());
    };
    let models = val
        .get("models")
        .and_then(|m| m.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| item.get("name").and_then(|s| s.as_str()).map(str::to_string))
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    (true, models)
}

fn probe_lmstudio_models(agent: &ureq::Agent) -> (bool, Vec<String>) {
    let Ok(resp) = agent.get(&format!("{LMSTUDIO_V1}/models")).call() else {
        return (false, Vec::new());
    };
    let Ok(val) = resp.into_json::<serde_json::Value>() else {
        return (true, Vec::new());
    };
    let models = val
        .get("data")
        .and_then(|m| m.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| item.get("id").and_then(|s| s.as_str()).map(str::to_string))
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    (true, models)
}

fn pick_preferred_model(models: &[String]) -> Option<String> {
    for needle in ["coder", "qwen", "llama", "gemma", "deepseek", "mistral"] {
        if let Some(m) = models.iter().find(|m| m.to_ascii_lowercase().contains(needle)) {
            return Some(m.clone());
        }
    }
    models.first().cloned()
}

/// Resolves the best active local OpenAI-compatible runtime:
/// 1) PicoCode (:8080, auto-booted if installed), 2) Ollama (:11434), 3) LM Studio (:1234).
pub fn resolve_active_llm_endpoint() -> Result<(String, String), String> {
    let probe = short_agent();
    if picocode_is_ready(&probe) {
        if let Some(m) = detect_active_model(&probe) {
            return Ok((PICOCODE_BASE.to_string(), m));
        }
    }

    // If PicoCode is installed locally, try booting it first
    if find_project_dir("PicoCode", "PICOCODE_DIR").is_some() {
        if let Ok(m) = ensure_picocode_running() {
            return Ok((PICOCODE_BASE.to_string(), m));
        }
    }

    // Fallback #1: Ollama (:11434)
    let (ol_online, ol_models) = probe_ollama_models(&probe);
    if ol_online {
        if let Some(m) = pick_preferred_model(&ol_models) {
            return Ok((OLLAMA_V1.to_string(), m));
        }
        return Err(
            "Ollama is running on :11434, but no model is pulled yet. Pull a model in Settings → Local AI."
                .to_string(),
        );
    }

    // Fallback #2: LM Studio (:1234)
    let (lm_online, lm_models) = probe_lmstudio_models(&probe);
    if lm_online {
        if let Some(m) = pick_preferred_model(&lm_models) {
            return Ok((LMSTUDIO_V1.to_string(), m));
        }
    }

    Err(
        "No local AI engine running (checked PicoCode :8080, Ollama :11434, LM Studio :1234). Open Settings → Local AI to install Ollama or pull a model in 1 click."
            .to_string(),
    )
}

pub fn default_veliq_apps_root() -> PathBuf {
    if let Ok(profile) = std::env::var("USERPROFILE") {
        PathBuf::from(profile).join("Documents").join("VELIQ").join("Apps")
    } else {
        PathBuf::from("C:\\VELIQ\\Apps")
    }
}

pub fn probe_local_ai_setup() -> LocalAiSetupSnapshot {
    let probe = short_agent();
    let picocode_online = picocode_is_ready(&probe);
    let picocode_model = if picocode_online {
        detect_active_model(&probe)
    } else {
        None
    };
    let (ollama_online, ollama_models) = probe_ollama_models(&probe);
    let (lmstudio_online, lmstudio_models) = probe_lmstudio_models(&probe);

    let (active_backend, active_url, active_model) = if picocode_online {
        ("picocode".to_string(), PICOCODE_BASE.to_string(), picocode_model)
    } else if ollama_online {
        (
            "ollama".to_string(),
            OLLAMA_V1.to_string(),
            pick_preferred_model(&ollama_models),
        )
    } else if lmstudio_online {
        (
            "lmstudio".to_string(),
            LMSTUDIO_V1.to_string(),
            pick_preferred_model(&lmstudio_models),
        )
    } else {
        ("offline".to_string(), String::new(), None)
    };

    let active_install = ACTIVE_INSTALL_STATE
        .get_or_init(|| Mutex::new(None))
        .lock()
        .ok()
        .and_then(|g| g.clone());

    LocalAiSetupSnapshot {
        active_backend,
        active_url,
        active_model,
        picocode_online,
        ollama_installed: find_ollama_binary().is_some(),
        ollama_online,
        ollama_models,
        lmstudio_online,
        lmstudio_models,
        winget_available: command_exists("winget"),
        git_available: command_exists("git"),
        apps_root: default_veliq_apps_root().to_string_lossy().to_string(),
        active_install,
    }
}

pub fn cancel_local_ai_install() -> bool {
    let flag = INSTALL_CANCEL.get_or_init(|| AtomicBool::new(false));
    flag.store(true, Ordering::SeqCst);
    true
}

fn is_install_cancelled() -> bool {
    INSTALL_CANCEL
        .get_or_init(|| AtomicBool::new(false))
        .load(Ordering::SeqCst)
}

fn format_bytes_human(bytes: u64) -> String {
    const GB: f64 = 1024.0 * 1024.0 * 1024.0;
    const MB: f64 = 1024.0 * 1024.0;
    const KB: f64 = 1024.0;
    let b = bytes as f64;
    if b >= GB {
        format!("{:.2} GB", b / GB)
    } else if b >= MB {
        format!("{:.1} MB", b / MB)
    } else {
        format!("{:.0} KB", (b / KB).max(1.0))
    }
}

fn strip_ansi_codes(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\x1b' {
            if matches!(chars.peek(), Some('[')) {
                chars.next();
                while let Some(&nc) = chars.peek() {
                    chars.next();
                    if ('@'..='~').contains(&nc) {
                        break;
                    }
                }
            }
            continue;
        }
        if c.is_control() && c != ' ' && c != '\t' {
            continue;
        }
        out.push(c);
    }
    out.trim().to_string()
}

fn extract_percent_from_line(line: &str) -> Option<u8> {
    for token in line.split(|c: char| !c.is_ascii_digit() && c != '%') {
        if let Some(num_str) = token.strip_suffix('%') {
            if !num_str.is_empty() {
                if let Ok(v) = num_str.parse::<u16>() {
                    if v <= 100 {
                        return Some(v as u8);
                    }
                }
            }
        }
    }
    None
}

fn emit_install_progress(app: &AppHandle, payload: InstallProgressPayload) {
    if let Ok(mut guard) = ACTIVE_INSTALL_STATE.get_or_init(|| Mutex::new(None)).lock() {
        if payload.done {
            *guard = None;
        } else {
            *guard = Some(payload.clone());
        }
    }
    let _ = app.emit("pico://install-progress", payload);
}

fn spawn_ollama_serve_and_wait(bin: &str, timeout_secs: u64) -> Result<(), String> {
    let probe = short_agent();
    if probe_ollama_models(&probe).0 {
        return Ok(());
    }
    let mut cmd = Command::new(bin);
    cmd.arg("serve")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd.spawn()
        .map_err(|e| format!("Failed to start Ollama serve: {e}"))?;

    let deadline = Instant::now() + Duration::from_secs(timeout_secs);
    while Instant::now() < deadline {
        if is_install_cancelled() {
            return Err("Cancelled by user.".to_string());
        }
        if probe_ollama_models(&probe).0 {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(300));
    }
    Err("Ollama started, but :11434 did not respond in time.".to_string())
}

fn install_ollama_direct(app: &AppHandle, target: &str) -> Result<String, String> {
    const OLLAMA_SETUP_URL: &str = "https://ollama.com/download/OllamaSetup.exe";
    emit_install_progress(
        app,
        InstallProgressPayload {
            target: target.to_string(),
            phase: "downloading".to_string(),
            line: "Connecting to ollama.com for OllamaSetup.exe...".to_string(),
            percent: Some(0),
            downloaded_bytes: 0,
            total_bytes: 0,
            speed_mbps: None,
            done: false,
            ok: true,
        },
    );

    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(20))
        .timeout_read(Duration::from_secs(60))
        .redirects(10)
        .build();

    let resp = agent
        .get(OLLAMA_SETUP_URL)
        .set("User-Agent", "VELIQ/0.3.7")
        .call()
        .map_err(|e| format!("Failed to download OllamaSetup.exe: {e}"))?;

    let total_bytes = resp
        .header("Content-Length")
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(0);

    let part_path = std::env::temp_dir().join("veliq-OllamaSetup.exe.part");
    let final_path = std::env::temp_dir().join("veliq-OllamaSetup.exe");
    let _ = std::fs::remove_file(&part_path);
    let _ = std::fs::remove_file(&final_path);

    let mut file = std::fs::File::create(&part_path)
        .map_err(|e| format!("Failed creating temp installer: {e}"))?;
    let mut reader = resp.into_reader();
    let mut buf = [0u8; 64 * 1024];
    let mut downloaded: u64 = 0;
    let started = Instant::now();
    let mut last_emit = Instant::now() - Duration::from_secs(1);

    loop {
        if is_install_cancelled() {
            drop(file);
            let _ = std::fs::remove_file(&part_path);
            return Err("Ollama download cancelled.".to_string());
        }
        let n = reader
            .read(&mut buf)
            .map_err(|e| {
                let _ = std::fs::remove_file(&part_path);
                format!("Download interrupted: {e}")
            })?;
        if n == 0 {
            break;
        }
        file.write_all(&buf[..n]).map_err(|e| {
            let _ = std::fs::remove_file(&part_path);
            format!("Disk write error: {e}")
        })?;
        downloaded += n as u64;

        if last_emit.elapsed() >= Duration::from_millis(220) {
            let elapsed = started.elapsed().as_secs_f64().max(0.05);
            let speed_mbps = (downloaded as f64) / (1024.0 * 1024.0) / elapsed;
            let pct = if total_bytes > 0 {
                (((downloaded as f64 / total_bytes as f64) * 92.0).min(92.0)) as u8
            } else {
                0
            };
            let line = if total_bytes > 0 {
                format!(
                    "Downloading OllamaSetup.exe... {}% ({} / {} · {:.1} MB/s)",
                    ((downloaded as f64 / total_bytes as f64) * 100.0).min(100.0) as u8,
                    format_bytes_human(downloaded),
                    format_bytes_human(total_bytes),
                    speed_mbps
                )
            } else {
                format!(
                    "Downloading OllamaSetup.exe... {} ({:.1} MB/s)",
                    format_bytes_human(downloaded),
                    speed_mbps
                )
            };
            emit_install_progress(
                app,
                InstallProgressPayload {
                    target: target.to_string(),
                    phase: "downloading".to_string(),
                    line,
                    percent: if total_bytes > 0 { Some(pct) } else { None },
                    downloaded_bytes: downloaded,
                    total_bytes,
                    speed_mbps: Some((speed_mbps * 10.0).round() / 10.0),
                    done: false,
                    ok: true,
                },
            );
            last_emit = Instant::now();
        }
    }

    file.flush()
        .map_err(|e| format!("Failed flushing installer file: {e}"))?;
    drop(file);

    if downloaded < 10 * 1024 * 1024 {
        let _ = std::fs::remove_file(&part_path);
        return Err("Downloaded Ollama installer appears incomplete.".to_string());
    }
    std::fs::rename(&part_path, &final_path)
        .map_err(|e| format!("Failed preparing installer: {e}"))?;

    emit_install_progress(
        app,
        InstallProgressPayload {
            target: target.to_string(),
            phase: "installing".to_string(),
            line: "Installing Ollama silently (Inno Setup, no UAC)...".to_string(),
            percent: Some(95),
            downloaded_bytes: downloaded,
            total_bytes: total_bytes.max(downloaded),
            speed_mbps: None,
            done: false,
            ok: true,
        },
    );

    let mut cmd = Command::new(&final_path);
    cmd.args(["/VERYSILENT", "/NORESTART", "/SUPPRESSMSGBOXES"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed launching OllamaSetup.exe: {e}"))?;

    let status = loop {
        if is_install_cancelled() {
            let _ = child.kill();
            let _ = std::fs::remove_file(&final_path);
            return Err("Ollama installation cancelled.".to_string());
        }
        match child.try_wait() {
            Ok(Some(st)) => break st,
            Ok(None) => std::thread::sleep(Duration::from_millis(300)),
            Err(e) => {
                let _ = std::fs::remove_file(&final_path);
                return Err(format!("Installer wait error: {e}"));
            }
        }
    };
    let _ = std::fs::remove_file(&final_path);

    if !status.success() {
        return Err(format!(
            "OllamaSetup.exe exited with code {:?}",
            status.code()
        ));
    }

    emit_install_progress(
        app,
        InstallProgressPayload {
            target: target.to_string(),
            phase: "starting".to_string(),
            line: "Ollama installed! Starting local server (:11434)...".to_string(),
            percent: Some(98),
            downloaded_bytes: downloaded,
            total_bytes: total_bytes.max(downloaded),
            speed_mbps: None,
            done: false,
            ok: true,
        },
    );

    if let Some(bin) = find_ollama_binary() {
        let _ = spawn_ollama_serve_and_wait(&bin, 10);
    }

    Ok("Ollama installed and ready on :11434.".to_string())
}

fn pull_ollama_model_streaming(app: &AppHandle, target: &str, tag: &str) -> Result<String, String> {
    let bin = find_ollama_binary()
        .ok_or_else(|| "Ollama is not installed yet. Click Install Ollama first.".to_string())?;

    emit_install_progress(
        app,
        InstallProgressPayload {
            target: target.to_string(),
            phase: "starting".to_string(),
            line: format!("Ensuring Ollama (:11434) is online before pulling {tag}..."),
            percent: Some(0),
            downloaded_bytes: 0,
            total_bytes: 0,
            speed_mbps: None,
            done: false,
            ok: true,
        },
    );
    spawn_ollama_serve_and_wait(&bin, 12)?;

    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(10))
        .timeout_read(Duration::from_secs(120))
        .build();

    let resp = agent
        .post(&format!("{OLLAMA_BASE}/api/pull"))
        .set("Content-Type", "application/json")
        .send_json(serde_json::json!({ "name": tag, "stream": true }))
        .map_err(|e| format!("Ollama /api/pull failed for {tag}: {e}"))?;

    let reader = BufReader::new(resp.into_reader());
    let started = Instant::now();
    let mut last_emit = Instant::now() - Duration::from_secs(1);
    let mut last_status = String::new();

    for line_res in reader.lines() {
        if is_install_cancelled() {
            return Err(format!("Cancelled downloading {tag}."));
        }
        let raw = line_res.map_err(|e| format!("Stream interrupted while pulling {tag}: {e}"))?;
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed) else {
            continue;
        };
        if let Some(err) = val.get("error").and_then(|s| s.as_str()) {
            return Err(format!("Ollama pull error: {err}"));
        }
        let status_txt = val
            .get("status")
            .and_then(|s| s.as_str())
            .unwrap_or("pulling")
            .to_string();
        let total = val.get("total").and_then(|n| n.as_u64()).unwrap_or(0);
        let completed = val.get("completed").and_then(|n| n.as_u64()).unwrap_or(0);

        let status_changed = status_txt != last_status;
        if status_changed || last_emit.elapsed() >= Duration::from_millis(200) {
            let pct = if total > 0 {
                Some(((completed as f64 / total as f64) * 100.0).min(100.0) as u8)
            } else if status_txt.eq_ignore_ascii_case("success") {
                Some(100)
            } else {
                None
            };
            let elapsed = started.elapsed().as_secs_f64().max(0.1);
            let speed_mbps = if completed > 0 {
                Some(((completed as f64 / (1024.0 * 1024.0) / elapsed) * 10.0).round() / 10.0)
            } else {
                None
            };
            let line = if total > 0 {
                format!(
                    "{tag} — {}% ({} / {}){}",
                    pct.unwrap_or(0),
                    format_bytes_human(completed),
                    format_bytes_human(total),
                    speed_mbps
                        .map(|s| format!(" · {s:.1} MB/s"))
                        .unwrap_or_default()
                )
            } else {
                format!("{tag} — {status_txt}")
            };

            emit_install_progress(
                app,
                InstallProgressPayload {
                    target: target.to_string(),
                    phase: "pulling".to_string(),
                    line,
                    percent: pct,
                    downloaded_bytes: completed,
                    total_bytes: total,
                    speed_mbps,
                    done: false,
                    ok: true,
                },
            );
            last_status = status_txt;
            last_emit = Instant::now();
        }
    }

    Ok(format!("Model {tag} downloaded and ready."))
}

fn spawn_stream_reader<R: Read + Send + 'static>(
    mut stream: R,
    app: AppHandle,
    target: String,
    last_line_shared: Arc<Mutex<String>>,
) -> std::thread::JoinHandle<()> {
    std::thread::spawn(move || {
        let mut buf = [0u8; 4096];
        let mut acc = Vec::<u8>::new();
        let mut last_emit = Instant::now() - Duration::from_secs(1);

        let mut flush_segment = |segment: &[u8]| {
            let raw = String::from_utf8_lossy(segment);
            let cleaned = strip_ansi_codes(&raw);
            if cleaned.is_empty() {
                return;
            }
            let clipped: String = cleaned.chars().take(180).collect();
            if let Ok(mut g) = last_line_shared.lock() {
                *g = clipped.clone();
            }
            if last_emit.elapsed() >= Duration::from_millis(180) {
                let pct = extract_percent_from_line(&clipped);
                emit_install_progress(
                    &app,
                    InstallProgressPayload {
                        target: target.clone(),
                        phase: "cloning".to_string(),
                        line: clipped,
                        percent: pct,
                        downloaded_bytes: 0,
                        total_bytes: 0,
                        speed_mbps: None,
                        done: false,
                        ok: true,
                    },
                );
                last_emit = Instant::now();
            }
        };

        while let Ok(n) = stream.read(&mut buf) {
            if n == 0 {
                break;
            }
            for &b in &buf[..n] {
                if b == b'\r' || b == b'\n' {
                    if !acc.is_empty() {
                        flush_segment(&acc);
                        acc.clear();
                    }
                } else if acc.len() < 512 {
                    acc.push(b);
                }
            }
        }
        if !acc.is_empty() {
            flush_segment(&acc);
        }
    })
}

fn run_streaming_command(
    app: &AppHandle,
    target: &str,
    program: &str,
    args: &[&str],
) -> Result<String, String> {
    let mut cmd = Command::new(program);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to run {program}: {e}"))?;

    let last_line = Arc::new(Mutex::new(String::new()));
    let mut handles = Vec::new();
    if let Some(stdout) = child.stdout.take() {
        handles.push(spawn_stream_reader(
            stdout,
            app.clone(),
            target.to_string(),
            Arc::clone(&last_line),
        ));
    }
    if let Some(stderr) = child.stderr.take() {
        handles.push(spawn_stream_reader(
            stderr,
            app.clone(),
            target.to_string(),
            Arc::clone(&last_line),
        ));
    }

    let status = loop {
        if is_install_cancelled() {
            let _ = child.kill();
            for h in handles {
                let _ = h.join();
            }
            return Err(format!("{program} cancelled by user."));
        }
        match child.try_wait() {
            Ok(Some(st)) => break st,
            Ok(None) => std::thread::sleep(Duration::from_millis(180)),
            Err(e) => {
                for h in handles {
                    let _ = h.join();
                }
                return Err(format!("Failed waiting for {program}: {e}"));
            }
        }
    };

    for h in handles {
        let _ = h.join();
    }

    let final_line = last_line
        .lock()
        .ok()
        .map(|g| g.clone())
        .unwrap_or_default();

    if status.success() {
        Ok(if final_line.is_empty() {
            "Completed.".to_string()
        } else {
            final_line
        })
    } else if !final_line.is_empty() {
        Err(format!("{program} failed: {final_line}"))
    } else {
        Err(format!("{program} exited with code {:?}", status.code()))
    }
}

/// Safe allowlisted 1-click installer for Ollama, Ollama models, and optional public ecosystem repos.
pub fn install_local_ai_target(app: &AppHandle, target: &str) -> Result<String, String> {
    let clean = target.trim();
    let in_progress = INSTALL_IN_PROGRESS.get_or_init(|| AtomicBool::new(false));
    if in_progress.swap(true, Ordering::SeqCst) {
        return Err("Another Local AI download/install is already in progress.".to_string());
    }
    INSTALL_CANCEL
        .get_or_init(|| AtomicBool::new(false))
        .store(false, Ordering::SeqCst);

    struct Guard<'a>(&'a AtomicBool);
    impl Drop for Guard<'_> {
        fn drop(&mut self) {
            self.0.store(false, Ordering::SeqCst);
        }
    }
    let _guard = Guard(in_progress);

    emit_install_progress(
        app,
        InstallProgressPayload {
            target: clean.to_string(),
            phase: "starting".to_string(),
            line: format!("Starting {clean}..."),
            percent: Some(0),
            downloaded_bytes: 0,
            total_bytes: 0,
            speed_mbps: None,
            done: false,
            ok: true,
        },
    );

    let res = if clean == "ollama" {
        install_ollama_direct(app, clean)
    } else if clean == "ollama-serve" {
        let bin = find_ollama_binary()
            .ok_or_else(|| "Ollama is not installed yet. Install Ollama first.".to_string())?;
        spawn_ollama_serve_and_wait(&bin, 12)
            .map(|()| "Ollama server started on :11434.".to_string())
    } else if let Some(model_tag) = clean.strip_prefix("ollama-model:") {
        let tag = model_tag.trim();
        let valid = !tag.is_empty()
            && tag.len() <= 80
            && tag
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | ':' | '-' | '/'));
        if !valid {
            Err("Invalid Ollama model tag.".to_string())
        } else {
            pull_ollama_model_streaming(app, clean, tag)
        }
    } else if let Some(eco_id) = clean.strip_prefix("ecosystem:") {
        let (repo_url, folder) = match eco_id {
            "picocode" => ("https://github.com/ffalcon3098-droid/PicoCode.git", "PicoCode"),
            "picostudio" => ("https://github.com/ffalcon3098-droid/PicoStudio.git", "PicoStudio"),
            "localvid" => ("https://github.com/ffalcon3098-droid/localVid.git", "localVid"),
            _ => ("", ""),
        };
        if repo_url.is_empty() {
            Err(format!("Unknown ecosystem target: {eco_id}"))
        } else {
            let apps_root = default_veliq_apps_root();
            let _ = std::fs::create_dir_all(&apps_root);
            let dest = apps_root.join(folder);
            if dest.is_dir() {
                Ok(format!("{folder} is already installed at {}", dest.display()))
            } else {
                let dest_str = dest.to_string_lossy().to_string();
                run_streaming_command(
                    app,
                    clean,
                    "git",
                    &["clone", "--progress", "--depth", "1", repo_url, &dest_str],
                )
                .map(|_| format!("Installed {folder} to {dest_str}"))
            }
        }
    } else {
        Err(format!("Unsupported install target: {clean}"))
    };

    match &res {
        Ok(msg) => emit_install_progress(
            app,
            InstallProgressPayload {
                target: clean.to_string(),
                phase: "done".to_string(),
                line: msg.clone(),
                percent: Some(100),
                downloaded_bytes: 0,
                total_bytes: 0,
                speed_mbps: None,
                done: true,
                ok: true,
            },
        ),
        Err(err) => emit_install_progress(
            app,
            InstallProgressPayload {
                target: clean.to_string(),
                phase: if is_install_cancelled() {
                    "cancelled".to_string()
                } else {
                    "error".to_string()
                },
                line: err.clone(),
                percent: None,
                downloaded_bytes: 0,
                total_bytes: 0,
                speed_mbps: None,
                done: true,
                ok: false,
            },
        ),
    }
    res
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn percent_encodes_turkish_and_spaces() {
        assert_eq!(percent_encode("çelik boru"), "%C3%A7elik%20boru");
    }

    #[test]
    fn extracts_csrf_from_html() {
        let html = r#"<script>const CSRF = "abc_123-XYZ";</script>"#;
        assert_eq!(extract_js_csrf(html).as_deref(), Some("abc_123-XYZ"));
    }

    #[test]
    fn selects_distinct_presets() {
        let (tr, _) = preset_system_prompt("translate");
        let (mb, _) = preset_system_prompt("morning_brief");
        assert!(tr.contains("translator"));
        assert!(mb.to_lowercase().contains("brief") || mb.contains("brifing") || mb.contains("Günlük"));
    }

    #[test]
    fn saves_and_loads_pico_chats_atomically() {
        let dir = std::env::temp_dir().join(format!("veliq-chats-test-{}", now_ms()));
        let payload = serde_json::json!({
            "activeThreadId": "chat_1",
            "threads": [{
                "id": "chat_1",
                "title": "Test Thread",
                "messages": [{ "id": "u1", "role": "user", "content": "Merhaba" }]
            }]
        });
        save_pico_chats(&dir, &payload).expect("save chats");
        let loaded = load_pico_chats(&dir).expect("load chats");
        assert_eq!(loaded["activeThreadId"], "chat_1");
        assert_eq!(loaded["threads"][0]["messages"][0]["content"], "Merhaba");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn parses_ansi_and_progress_percentages() {
        let clean = strip_ansi_codes("\x1b[32mReceiving objects:  64% (12/19)\x1b[0m\r");
        assert_eq!(clean, "Receiving objects:  64% (12/19)");
        assert_eq!(extract_percent_from_line(&clean), Some(64));
        assert_eq!(format_bytes_human(1_953_925_384), "1.82 GB");
        assert_eq!(format_bytes_human(524_288_000), "500.0 MB");
    }
}
