use crate::security::read_secret;
use serde::{Deserialize, Serialize};
use std::time::Duration;

pub const GITHUB_SECRET_KEY: &str = "github-pat";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubEventItem {
    pub id: String,
    pub event_type: String,
    pub repo_name: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubSnapshot {
    pub username: String,
    pub has_token: bool,
    pub events: Vec<GitHubEventItem>,
    pub status: String, // "unconfigured" | "ready" | "error"
    pub error_message: Option<String>,
}

#[derive(Deserialize)]
struct RawGhEvent {
    id: String,
    #[serde(rename = "type")]
    event_type: String,
    repo: RawGhRepo,
    created_at: String,
}

#[derive(Deserialize)]
struct RawGhRepo {
    name: String,
}

pub fn fetch_github_activity(username: &str) -> GitHubSnapshot {
    let trimmed = username.trim();
    let token = read_secret(GITHUB_SECRET_KEY);
    let has_token = token.as_ref().map(|t| !t.is_empty()).unwrap_or(false);

    if trimmed.is_empty() {
        return GitHubSnapshot {
            username: String::new(),
            has_token,
            events: Vec::new(),
            status: "unconfigured".to_string(),
            error_message: None,
        };
    }

    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(6))
        .build();

    let url = format!("https://api.github.com/users/{trimmed}/events?per_page=8");
    let mut req = agent
        .get(&url)
        .set("User-Agent", "WindowsDock-PoC/0.1")
        .set("Accept", "application/vnd.github+json");

    if let Some(ref pat) = token {
        if !pat.is_empty() {
            req = req.set("Authorization", &format!("Bearer {pat}"));
        }
    }

    match req.call() {
        Ok(resp) => match resp.into_json::<Vec<RawGhEvent>>() {
            Ok(raw) => {
                let events = raw
                    .into_iter()
                    .take(6)
                    .map(|e| GitHubEventItem {
                        id: e.id,
                        event_type: e.event_type.trim_end_matches("Event").to_string(),
                        repo_name: e.repo.name,
                        created_at: e.created_at,
                    })
                    .collect();
                GitHubSnapshot {
                    username: trimmed.to_string(),
                    has_token,
                    events,
                    status: "ready".to_string(),
                    error_message: None,
                }
            }
            Err(e) => GitHubSnapshot {
                username: trimmed.to_string(),
                has_token,
                events: Vec::new(),
                status: "error".to_string(),
                error_message: Some(format!("Invalid GitHub response: {e}")),
            },
        },
        Err(ureq::Error::Status(code, _)) => GitHubSnapshot {
            username: trimmed.to_string(),
            has_token,
            events: Vec::new(),
            status: "error".to_string(),
            error_message: Some(format!("GitHub API HTTP {code} (rate limit or user not found)")),
        },
        Err(e) => GitHubSnapshot {
            username: trimmed.to_string(),
            has_token,
            events: Vec::new(),
            status: "error".to_string(),
            error_message: Some(format!("Network error: {e}")),
        },
    }
}
