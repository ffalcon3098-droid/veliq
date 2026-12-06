use crate::agents::model::now_epoch_secs;
use crate::integrations::local_ai::run_quick_assist;
use crate::widgets::notes::{load_notes, save_notes, QuickNote};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedVault {
    pub name: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedNoteDestinations {
    pub obsidian_vaults: Vec<DetectedVault>,
    pub default_notes_dir: String,
    pub onenote_available: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartNoteDraft {
    pub title: String,
    pub category: String,
    pub tags: Vec<String>,
    pub summary: String,
    pub key_points: Vec<String>,
    pub decisions: Vec<String>,
    pub action_items: Vec<String>,
    pub markdown: String,
    pub filename: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartNoteExportResult {
    pub note: SmartNoteDraft,
    pub destination: String,
    pub saved_path: Option<String>,
    pub obsidian_uri: Option<String>,
    pub onenote_synced: bool,
    pub dock_note_saved: bool,
    pub tasks_created: u32,
    pub message: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawLlmNoteJson {
    #[serde(default)]
    title: String,
    #[serde(default)]
    category: String,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    summary: String,
    #[serde(default)]
    key_points: Vec<String>,
    #[serde(default)]
    decisions: Vec<String>,
    #[serde(default)]
    action_items: Vec<String>,
}

pub fn default_veliq_notes_dir() -> PathBuf {
    if let Ok(profile) = std::env::var("USERPROFILE") {
        PathBuf::from(profile)
            .join("Documents")
            .join("VELIQ")
            .join("Notes")
    } else {
        PathBuf::from("C:\\VELIQ\\Notes")
    }
}

pub fn detect_obsidian_vaults() -> Vec<DetectedVault> {
    let mut vaults = Vec::new();
    let Ok(appdata) = std::env::var("APPDATA") else {
        return vaults;
    };
    let config_path = PathBuf::from(appdata).join("obsidian").join("obsidian.json");
    let Ok(raw) = fs::read_to_string(&config_path) else {
        return vaults;
    };
    let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return vaults;
    };
    let Some(map) = val.get("vaults").and_then(|v| v.as_object()) else {
        return vaults;
    };
    for (_id, entry) in map {
        if let Some(path_str) = entry.get("path").and_then(|p| p.as_str()) {
            let p = PathBuf::from(path_str);
            if p.is_dir() {
                let name = p
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("Obsidian Vault")
                    .to_string();
                vaults.push(DetectedVault {
                    name,
                    path: p.to_string_lossy().to_string(),
                });
            }
        }
    }
    vaults.sort_by(|a, b| a.name.cmp(&b.name));
    vaults
}

pub fn detect_onenote_available() -> bool {
    let candidates = [
        r"C:\Program Files\Microsoft Office\root\Office16\ONENOTE.EXE",
        r"C:\Program Files (x86)\Microsoft Office\root\Office16\ONENOTE.EXE",
        r"C:\Program Files\Microsoft Office\Office16\ONENOTE.EXE",
    ];
    candidates.iter().any(|p| Path::new(p).is_file())
}

pub fn detect_note_destinations() -> DetectedNoteDestinations {
    DetectedNoteDestinations {
        obsidian_vaults: detect_obsidian_vaults(),
        default_notes_dir: default_veliq_notes_dir().to_string_lossy().to_string(),
        onenote_available: detect_onenote_available(),
    }
}

fn local_date_yyyy_mm_dd() -> String {
    #[cfg(windows)]
    {
        use windows::Win32::System::SystemInformation::GetLocalTime;
        let st = unsafe { GetLocalTime() };
        if st.wYear >= 2000 && (1..=12).contains(&st.wMonth) && (1..=31).contains(&st.wDay) {
            return format!("{:04}-{:02}-{:02}", st.wYear, st.wMonth, st.wDay);
        }
    }
    let secs = now_epoch_secs().max(0);
    let days = secs / 86_400;
    // Civil date from Unix days (Howard Hinnant algorithm)
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if m <= 2 { 1 } else { 0 };
    format!("{year:04}-{m:02}-{d:02}")
}

pub fn sanitize_note_filename(date_prefix: &str, title: &str) -> String {
    let mut clean: String = title
        .trim()
        .chars()
        .map(|c| {
            if matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control()
            {
                ' '
            } else {
                c
            }
        })
        .collect();
    // Collapse consecutive spaces
    while clean.contains("  ") {
        clean = clean.replace("  ", " ");
    }
    let clipped: String = clean.trim().trim_matches('.').chars().take(72).collect();
    let final_title = if clipped.trim().is_empty() {
        "Akilli Ses Notu".to_string()
    } else {
        clipped.trim().to_string()
    };
    format!("{date_prefix} - {final_title}.md")
}

fn clean_list(items: Vec<String>, max_items: usize) -> Vec<String> {
    let mut out = Vec::new();
    for raw in items {
        let s = raw
            .trim()
            .trim_start_matches(|c: char| matches!(c, '-' | '*' | '•' | ' '))
            .trim()
            .to_string();
        if s.len() < 4 {
            continue;
        }
        if !out.iter().any(|x: &String| x.eq_ignore_ascii_case(&s)) {
            out.push(s.chars().take(240).collect());
        }
        if out.len() >= max_items {
            break;
        }
    }
    out
}

fn clean_tags(tags: Vec<String>) -> Vec<String> {
    let mut out = Vec::new();
    for t in tags {
        let cleaned: String = t
            .trim()
            .trim_start_matches('#')
            .to_lowercase()
            .chars()
            .map(|c| if c.is_whitespace() { '-' } else { c })
            .filter(|c| c.is_alphanumeric() || *c == '-' || *c == '_')
            .take(28)
            .collect();
        if !cleaned.is_empty() && !out.contains(&cleaned) {
            out.push(cleaned);
        }
        if out.len() >= 6 {
            break;
        }
    }
    if out.is_empty() {
        out.push("sesli-not".to_string());
        out.push("veliq".to_string());
    }
    out
}

fn extract_json_object(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let start = trimmed.find('{')?;
    let end = trimmed.rfind('}')?;
    if end <= start {
        return None;
    }
    Some(trimmed[start..=end].to_string())
}

fn fallback_parse_transcript(transcript: &str, is_tr: bool) -> RawLlmNoteJson {
    let sentences: Vec<String> = transcript
        .split(['.', '!', '?', '\n'])
        .map(str::trim)
        .filter(|s| s.len() >= 10)
        .map(str::to_string)
        .collect();

    let first_words: String = sentences
        .first()
        .cloned()
        .unwrap_or_else(|| {
            if is_tr {
                "Sesli Not Ozeti".to_string()
            } else {
                "Voice Note Summary".to_string()
            }
        })
        .split_whitespace()
        .take(6)
        .collect::<Vec<_>>()
        .join(" ");

    let action_keywords = [
        "yap", "gönder", "hazırla", "güncelle", "ara", "ekle", "kontrol", "bitir", "todo", "fix",
        "ship", "send", "update", "check", "build", "create",
    ];
    let mut actions = Vec::new();
    let mut points = Vec::new();
    for s in sentences.iter().take(10) {
        let low = s.to_lowercase();
        if action_keywords.iter().any(|kw| low.contains(kw)) && actions.len() < 6 {
            actions.push(s.clone());
        } else if points.len() < 6 {
            points.push(s.clone());
        }
    }
    if points.is_empty() && !sentences.is_empty() {
        points.push(sentences[0].clone());
    }

    RawLlmNoteJson {
        title: first_words,
        category: if is_tr {
            "Not".to_string()
        } else {
            "Note".to_string()
        },
        tags: vec!["sesli-not".into(), "veliq".into()],
        summary: sentences.iter().take(2).cloned().collect::<Vec<_>>().join(". "),
        key_points: points,
        decisions: Vec::new(),
        action_items: actions,
    }
}

pub fn build_obsidian_markdown(
    date: &str,
    source_label: &str,
    title: &str,
    category: &str,
    tags: &[String],
    summary: &str,
    key_points: &[String],
    decisions: &[String],
    action_items: &[String],
    raw_transcript: &str,
    is_tr: bool,
) -> String {
    let yaml_tags = tags
        .iter()
        .map(|t| format!("  - {t}"))
        .collect::<Vec<_>>()
        .join("\n");
    let mut md = format!(
        "---\ntitle: \"{}\"\ndate: {date}\ncategory: \"{}\"\nsource: \"{}\"\ncreated_by: VELIQ\ntags:\n{yaml_tags}\n---\n\n# {title}\n\n",
        title.replace('"', "'"),
        category.replace('"', "'"),
        source_label.replace('"', "'"),
    );

    if !summary.trim().is_empty() {
        md.push_str(if is_tr { "## Özet\n" } else { "## Summary\n" });
        md.push_str(summary.trim());
        md.push_str("\n\n");
    }

    if !key_points.is_empty() {
        md.push_str(if is_tr {
            "## Önemli Konular & Çıkarımlar\n"
        } else {
            "## Key Topics & Insights\n"
        });
        for p in key_points {
            md.push_str(&format!("- {p}\n"));
        }
        md.push('\n');
    }

    if !decisions.is_empty() {
        md.push_str(if is_tr {
            "## Alınan Kararlar\n"
        } else {
            "## Decisions\n"
        });
        for d in decisions {
            md.push_str(&format!("- {d}\n"));
        }
        md.push('\n');
    }

    if !action_items.is_empty() {
        md.push_str(if is_tr {
            "## Aksiyonlar\n"
        } else {
            "## Action Items\n"
        });
        for a in action_items {
            md.push_str(&format!("- [ ] {a}\n"));
        }
        md.push('\n');
    }

    let trimmed_raw = raw_transcript.trim();
    if !trimmed_raw.is_empty() {
        md.push_str(if is_tr {
            "<details>\n<summary>Ham Ses Dökümü (Arşiv)</summary>\n\n"
        } else {
            "<details>\n<summary>Raw Voice Transcript (Archive)</summary>\n\n"
        });
        md.push_str(trimmed_raw);
        md.push_str("\n\n</details>\n");
    }

    md
}

/// Analyzes a raw voice transcript using the active local LLM (PicoCode/Ollama/LM Studio),
/// filters out conversational filler, generates a clean new title, and structures only
/// meaningful topics, decisions, and action items.
pub fn synthesize_smart_note(
    transcript: &str,
    language: &str,
    source_label: &str,
) -> SmartNoteDraft {
    let is_tr = !language.trim().eq_ignore_ascii_case("en");
    let prompt = if is_tr {
        r#"Sen profesyonel bir bilgi yönetimi (PKM / Obsidian / OneNote) editörüsün.
Aşağıdaki ham ses kaydı dökümünü dikkatlice analiz et:
- Gereksiz tekrarları, dolgu kelimelerini ("şey", "yani", "ııı"), sohbet kısımlarını TAMAMEN ELE. Her şeyi olduğu gibi yazma!
- Yalnızca MANTIKLI, ÖNEMLİ ve kalıcı değeri olan konuları, kararları ve aksiyonları çıkar.
- Konuya özel, net, profesyonel ve anlamlı YENİ BİR BAŞLIK üret (3-7 kelime, asla 'Ses Kaydı' veya ham ilk cümle olmasın).
- YALNIZCA geçerli bir JSON objesi döndür, başka hiçbir açıklama ekleme:
{
  "title": "Kısa ve anlamlı konu başlığı",
  "category": "Toplantı | Fikir | Mimari | Karar | Araştırma | Kişisel",
  "tags": ["etiket1", "etiket2", "etiket3"],
  "summary": "2-3 cümlelik net yönetici özeti",
  "keyPoints": ["Önemli çıkarım 1", "Önemli çıkarım 2"],
  "decisions": ["Varsa alınan somut karar"],
  "actionItems": ["Varsa net yapılacak görev"]
}"#
    } else {
        r#"You are a professional Personal Knowledge Management (Obsidian / OneNote) editor.
Analyze the raw voice transcript below:
- STRIP OUT filler words, hesitation, repetition, and small talk. Never dump the transcript verbatim.
- Extract ONLY logical, high-signal topics, insights, concrete decisions, and clear action items.
- Invent a concise, meaningful NEW TITLE (3-7 words, never 'Voice Recording' or the raw opening sentence).
- Return ONLY valid JSON with no extra commentary:
{
  "title": "Concise meaningful topic title",
  "category": "Meeting | Idea | Architecture | Decision | Research | Personal",
  "tags": ["tag1", "tag2", "tag3"],
  "summary": "2-3 sentence executive synthesis",
  "keyPoints": ["Key logical insight 1", "Key logical insight 2"],
  "decisions": ["Concrete decision if any"],
  "actionItems": ["Clear actionable task if any"]
}"#
    };

    let parsed = match run_quick_assist(prompt, "summarize", transcript, &[]) {
        Ok(res) => extract_json_object(&res.answer)
            .and_then(|j| serde_json::from_str::<RawLlmNoteJson>(&j).ok())
            .unwrap_or_else(|| fallback_parse_transcript(transcript, is_tr)),
        Err(_) => fallback_parse_transcript(transcript, is_tr),
    };

    let date = local_date_yyyy_mm_dd();
    let title = {
        let t = parsed.title.trim();
        if t.len() >= 3 {
            t.chars().take(80).collect()
        } else if is_tr {
            "Akıllı Ses Notu".to_string()
        } else {
            "Smart Voice Note".to_string()
        }
    };
    let category = {
        let c = parsed.category.trim();
        if c.is_empty() {
            if is_tr { "Not".to_string() } else { "Note".to_string() }
        } else {
            c.chars().take(32).collect()
        }
    };
    let tags = clean_tags(parsed.tags);
    let summary = parsed.summary.trim().chars().take(600).collect::<String>();
    let key_points = clean_list(parsed.key_points, 10);
    let decisions = clean_list(parsed.decisions, 6);
    let action_items = clean_list(parsed.action_items, 8);

    let filename = sanitize_note_filename(&date, &title);
    let markdown = build_obsidian_markdown(
        &date,
        source_label,
        &title,
        &category,
        &tags,
        &summary,
        &key_points,
        &decisions,
        &action_items,
        transcript,
        is_tr,
    );

    SmartNoteDraft {
        title,
        category,
        tags,
        summary,
        key_points,
        decisions,
        action_items,
        markdown,
        filename,
    }
}

fn write_unique_markdown(dir: &Path, filename: &str, content: &str) -> Result<PathBuf, String> {
    fs::create_dir_all(dir)
        .map_err(|e| format!("Not klasörü oluşturulamadı ({}): {e}", dir.display()))?;
    let base = Path::new(filename)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("note");
    let mut candidate = dir.join(filename);
    let mut idx = 2u32;
    while candidate.exists() && idx < 100 {
        candidate = dir.join(format!("{base} ({idx}).md"));
        idx += 1;
    }
    fs::write(&candidate, content)
        .map_err(|e| format!("Not dosyası yazılamadı ({}): {e}", candidate.display()))?;
    Ok(candidate)
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

/// Attempts to create a structured OneNote page inside the default Unfiled Notes section
/// using Microsoft OneNote Desktop COM automation (zero external deps, safe failure).
fn try_push_to_onenote_com(note: &SmartNoteDraft) -> Result<bool, String> {
    #[cfg(windows)]
    {
        if !detect_onenote_available() {
            return Ok(false);
        }
        let mut oe_blocks = String::new();
        if !note.summary.is_empty() {
            oe_blocks.push_str(&format!(
                "<one:OE><one:T><![CDATA[<b>Özet:</b> {}]]></one:T></one:OE>",
                xml_escape(&note.summary)
            ));
        }
        for pt in &note.key_points {
            oe_blocks.push_str(&format!(
                "<one:OE><one:T><![CDATA[• {}]]></one:T></one:OE>",
                xml_escape(pt)
            ));
        }
        for dec in &note.decisions {
            oe_blocks.push_str(&format!(
                "<one:OE><one:T><![CDATA[✓ Karar: {}]]></one:T></one:OE>",
                xml_escape(dec)
            ));
        }
        for act in &note.action_items {
            oe_blocks.push_str(&format!(
                "<one:OE><one:T><![CDATA[☐ {}]]></one:T></one:OE>",
                xml_escape(act)
            ));
        }
        let title_esc = xml_escape(&note.title);
        let xml_payload = format!(
            r#"<?xml version="1.0" encoding="utf-8"?><one:Page xmlns:one="http://schemas.microsoft.com/office/onenote/2013/onenote" ID="{{PAGE_ID}}"><one:Title><one:OE><one:T><![CDATA[{title_esc}]]></one:T></one:OE></one:Title><one:Outline><one:OEChildren>{oe_blocks}</one:OEChildren></one:Outline></one:Page>"#
        );

        let xml_tmp = std::env::temp_dir().join(format!(
            "veliq-onenote-{}.xml",
            now_epoch_secs().max(0)
        ));
        fs::write(&xml_tmp, xml_payload).map_err(|e| format!("OneNote temp write error: {e}"))?;

        let ps_script = format!(
            r#"$ErrorActionPreference='Stop'; $on = New-Object -ComObject OneNote.Application; $xml=''; $on.GetHierarchy('', 4, [ref]$xml); $doc = [xml]$xml; $sec = $doc.SelectSingleNode('//*[local-name()="Section"]'); if (-not $sec) {{ exit 2 }}; $pageId=''; $on.CreateNewPage($sec.ID, [ref]$pageId, 0); $body = [System.IO.File]::ReadAllText('{}', [System.Text.Encoding]::UTF8).Replace('{{PAGE_ID}}', $pageId); $on.UpdatePageContent($body, [DateTime]::MinValue, 2)"#,
            xml_tmp.to_string_lossy().replace('\'', "''")
        );

        let status = std::process::Command::new("powershell")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps_script])
            .creation_flags(CREATE_NO_WINDOW)
            .status();
        let _ = fs::remove_file(&xml_tmp);
        match status {
            Ok(st) if st.success() => Ok(true),
            _ => Ok(false),
        }
    }
    #[cfg(not(windows))]
    {
        let _ = note;
        Ok(false)
    }
}

pub fn save_smart_note_to_dock<FN>(
    data_dir: &PathBuf,
    note: &SmartNoteDraft,
    saved_path: Option<&str>,
    emit_notes: &FN,
) -> bool
where
    FN: Fn(&[QuickNote]),
{
    let mut notes = load_notes(data_dir);
    let now_u64 = now_epoch_secs().max(0) as u64;
    let mut body_parts = Vec::new();
    if !note.summary.is_empty() {
        body_parts.push(note.summary.clone());
    }
    if !note.key_points.is_empty() {
        body_parts.push(
            note.key_points
                .iter()
                .take(4)
                .map(|p| format!("• {p}"))
                .collect::<Vec<_>>()
                .join("\n"),
        );
    }
    if let Some(p) = saved_path {
        body_parts.push(format!("Dosya: {p}"));
    }

    notes.insert(
        0,
        QuickNote {
            id: format!("smart-note-{now_u64}"),
            text: format!("[{}] {}", note.category, note.title),
            body: body_parts.join("\n\n"),
            done: false,
            pinned: false,
            kind: "note".to_string(),
            created_at: now_u64,
            layout_id: String::new(),
            due_date: None,
        },
    );

    if save_notes(data_dir, &notes).is_ok() {
        emit_notes(&notes);
        true
    } else {
        false
    }
}

pub fn export_smart_note<FN>(
    data_dir: &PathBuf,
    note: &SmartNoteDraft,
    destination: &str,
    target_dir: Option<&str>,
    also_onenote: bool,
    emit_notes: &FN,
) -> Result<SmartNoteExportResult, String>
where
    FN: Fn(&[QuickNote]),
{
    let dest = destination.trim().to_ascii_lowercase();
    let mut saved_path: Option<String> = None;
    let mut obsidian_uri: Option<String> = None;
    let mut onenote_synced = false;

    match dest.as_str() {
        "obsidian" => {
            let vault_dir = target_dir
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(PathBuf::from)
                .or_else(|| detect_obsidian_vaults().into_iter().next().map(|v| PathBuf::from(v.path)))
                .unwrap_or_else(default_veliq_notes_dir);
            let out_dir = if vault_dir
                .file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.eq_ignore_ascii_case("VELIQ Notes"))
            {
                vault_dir
            } else {
                vault_dir.join("VELIQ Notes")
            };
            let path = write_unique_markdown(&out_dir, &note.filename, &note.markdown)?;
            let path_str = path.to_string_lossy().to_string();
            obsidian_uri = Some(format!(
                "obsidian://open?path={}",
                crate::integrations::local_ai::percent_encode(&path_str)
            ));
            saved_path = Some(path_str);
        }
        "onenote" => {
            let out_dir = target_dir
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(PathBuf::from)
                .unwrap_or_else(default_veliq_notes_dir);
            let path = write_unique_markdown(&out_dir, &note.filename, &note.markdown)?;
            saved_path = Some(path.to_string_lossy().to_string());
            onenote_synced = try_push_to_onenote_com(note).unwrap_or(false);
        }
        "dock" => {
            // Dock-only note; no external file required
        }
        _ => {
            // "markdown" (compatible with Apple Notes / Logseq / Notion / OneDrive)
            let out_dir = target_dir
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(PathBuf::from)
                .unwrap_or_else(default_veliq_notes_dir);
            let path = write_unique_markdown(&out_dir, &note.filename, &note.markdown)?;
            saved_path = Some(path.to_string_lossy().to_string());
        }
    }

    if also_onenote && !onenote_synced {
        onenote_synced = try_push_to_onenote_com(note).unwrap_or(false);
    }

    let dock_note_saved = save_smart_note_to_dock(data_dir, note, saved_path.as_deref(), emit_notes);

    let message = match (dest.as_str(), saved_path.as_deref(), onenote_synced) {
        ("obsidian", Some(_), true) => {
            format!("Obsidian + OneNote kaydedildi: {}", note.filename)
        }
        ("obsidian", Some(_), false) => {
            format!("Obsidian notu oluşturuldu: {}", note.filename)
        }
        ("onenote", _, true) => {
            format!("OneNote sayfası oluşturuldu: \"{}\"", note.title)
        }
        ("onenote", Some(_), false) => {
            format!("OneNote masaüstü COM bulunamadı; temiz Markdown arşivi kaydedildi: {}", note.filename)
        }
        ("dock", _, _) => {
            format!("Akıllı not Dock Notlarına eklendi: \"{}\"", note.title)
        }
        (_, Some(_), true) => {
            format!("Markdown + OneNote kaydedildi: {}", note.filename)
        }
        _ => {
            format!("Akıllı Markdown notu kaydedildi: {}", note.filename)
        }
    };

    Ok(SmartNoteExportResult {
        note: note.clone(),
        destination: if dest.is_empty() { "markdown".to_string() } else { dest },
        saved_path,
        obsidian_uri,
        onenote_synced,
        dock_note_saved,
        tasks_created: 0,
        message,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_smart_note_filenames_cleanly() {
        let f = sanitize_note_filename("2026-11-30", "Q4: API / Güvenlik * Kararları?");
        assert_eq!(f, "2026-11-30 - Q4 API Güvenlik Kararları.md");
    }

    #[test]
    fn builds_obsidian_markdown_with_frontmatter_and_archive() {
        let md = build_obsidian_markdown(
            "2026-11-30",
            "PicoVoice",
            "Mimari Kararlar",
            "Mimari",
            &["mimari".into(), "veliq".into()],
            "Kısa özet.",
            &["Konu 1".into()],
            &["Karar 1".into()],
            &["Görev 1".into()],
            "Ham konuşma dökümü.",
            true,
        );
        assert!(md.starts_with("---\ntitle: \"Mimari Kararlar\""));
        assert!(md.contains("  - mimari\n  - veliq"));
        assert!(md.contains("## Önemli Konular & Çıkarımlar\n- Konu 1"));
        assert!(md.contains("## Aksiyonlar\n- [ ] Görev 1"));
        assert!(md.contains("<details>"));
    }

    #[test]
    fn exports_unique_markdown_without_overwriting() {
        let dir = std::env::temp_dir().join(format!(
            "veliq-smart-notes-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let data_dir = dir.join("data");
        let vault_dir = dir.join("vault");
        fs::create_dir_all(&data_dir).unwrap();
        fs::create_dir_all(&vault_dir).unwrap();

        let draft = SmartNoteDraft {
            title: "Proje Yol Haritası".into(),
            category: "Toplantı".into(),
            tags: vec!["proje".into()],
            summary: "Özet".into(),
            key_points: vec!["Önemli nokta".into()],
            decisions: vec!["Rust ile devam".into()],
            action_items: vec!["Testleri çalıştır".into()],
            markdown: "# Proje Yol Haritası\n".into(),
            filename: "2026-11-30 - Proje Yol Haritası.md".into(),
        };

        let r1 = export_smart_note(
            &data_dir,
            &draft,
            "obsidian",
            Some(&vault_dir.to_string_lossy()),
            false,
            &|_| {},
        )
        .unwrap();
        let r2 = export_smart_note(
            &data_dir,
            &draft,
            "obsidian",
            Some(&vault_dir.to_string_lossy()),
            false,
            &|_| {},
        )
        .unwrap();

        assert_ne!(r1.saved_path, r2.saved_path);
        assert!(r1.saved_path.as_deref().unwrap().ends_with("2026-11-30 - Proje Yol Haritası.md"));
        assert!(r2.saved_path.as_deref().unwrap().ends_with("2026-11-30 - Proje Yol Haritası (2).md"));
        assert!(r1.obsidian_uri.unwrap().starts_with("obsidian://open?path="));
        let _ = fs::remove_dir_all(&dir);
    }
}
