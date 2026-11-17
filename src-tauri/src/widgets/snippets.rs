use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptSnippet {
    pub id: String,
    pub title: String,
    pub category: String,
    pub body: String,
}

pub fn default_snippets() -> Vec<PromptSnippet> {
    vec![
        PromptSnippet {
            id: "snip-debug".to_string(),
            title: "Root-Cause Debug".to_string(),
            category: "Debug".to_string(),
            body: "Find the exact root cause first. Quote the failing line/state, propose the minimal patch, and verify with tests.".to_string(),
        },
        PromptSnippet {
            id: "snip-review".to_string(),
            title: "Strict Diff Audit".to_string(),
            category: "Review".to_string(),
            body: "Audit this diff for race conditions, duplicated logic, error handling gaps, and missing regression tests.".to_string(),
        },
        PromptSnippet {
            id: "snip-test".to_string(),
            title: "Regression Test".to_string(),
            category: "Test".to_string(),
            body: "Write a fast deterministic unit test covering this bug and edge cases before editing production logic.".to_string(),
        },
        PromptSnippet {
            id: "snip-polish".to_string(),
            title: "UI Polish".to_string(),
            category: "UI".to_string(),
            body: "Simplify visual hierarchy, keep spacing consistent, and verify alignment at 100%, 125%, and 150% DPI.".to_string(),
        },
    ]
}

fn snippets_path(app_data_dir: &PathBuf) -> PathBuf {
    app_data_dir.join("snippets.json")
}

pub fn load_snippets(app_data_dir: &PathBuf) -> Vec<PromptSnippet> {
    let path = snippets_path(app_data_dir);
    if !path.exists() {
        return default_snippets();
    }
    fs::read_to_string(&path)
        .ok()
        .and_then(|s| serde_json::from_str::<Vec<PromptSnippet>>(&s).ok())
        .filter(|list| !list.is_empty())
        .unwrap_or_else(default_snippets)
}

pub fn save_snippets(
    app_data_dir: &PathBuf,
    snippets: &[PromptSnippet],
) -> Result<Vec<PromptSnippet>, String> {
    fs::create_dir_all(app_data_dir).map_err(|e| e.to_string())?;
    let json = serde_json::to_string_pretty(snippets).map_err(|e| e.to_string())?;
    fs::write(snippets_path(app_data_dir), json).map_err(|e| e.to_string())?;
    Ok(snippets.to_vec())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn snippets_roundtrip_and_defaults_work() {
        let dir = std::env::temp_dir().join(format!("veliq-snip-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let init = load_snippets(&dir);
        assert!(init.len() >= 4);

        let mut next = init.clone();
        next.push(PromptSnippet {
            id: "custom-1".into(),
            title: "Ship".into(),
            category: "Ops".into(),
            body: "Run build and verify".into(),
        });
        save_snippets(&dir, &next).unwrap();
        let reloaded = load_snippets(&dir);
        assert_eq!(reloaded.len(), next.len());
        let _ = fs::remove_dir_all(&dir);
    }
}
