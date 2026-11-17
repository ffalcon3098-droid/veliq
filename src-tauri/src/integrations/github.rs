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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubWorkflowRun {
    pub id: u64,
    pub repo_name: String,
    pub name: String,
    pub status: String,
    pub conclusion: Option<String>,
    pub html_url: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubSnapshot {
    pub username: String,
    pub has_token: bool,
    pub events: Vec<GitHubEventItem>,
    #[serde(default)]
    pub ci_runs: Vec<GitHubWorkflowRun>,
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

pub fn is_valid_github_username(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 39
        && !name.starts_with('-')
        && !name.ends_with('-')
        && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

pub fn is_valid_github_repo(repo: &str) -> bool {
    let Some((owner, name)) = repo.split_once('/') else {
        return false;
    };
    !owner.is_empty()
        && !name.is_empty()
        && !name.contains('/')
        && is_valid_github_username(owner)
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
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
            ci_runs: Vec::new(),
            status: "unconfigured".to_string(),
            error_message: None,
        };
    }

    if !is_valid_github_username(trimmed) {
        return GitHubSnapshot {
            username: trimmed.to_string(),
            has_token,
            events: Vec::new(),
            ci_runs: Vec::new(),
            status: "error".to_string(),
            error_message: Some("Invalid GitHub username format".to_string()),
        };
    }

    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(6))
        .build();

    let url = format!("https://api.github.com/users/{trimmed}/events?per_page=8");
    let mut req = agent
        .get(&url)
        .set("User-Agent", "veliq/0.2")
        .set("Accept", "application/vnd.github+json");

    if let Some(ref pat) = token {
        if !pat.is_empty() {
            req = req.set("Authorization", &format!("Bearer {pat}"));
        }
    }

    match req.call() {
        Ok(resp) => match resp.into_json::<Vec<RawGhEvent>>() {
            Ok(raw) => {
                let events: Vec<GitHubEventItem> = raw
                    .into_iter()
                    .take(6)
                    .map(|e| GitHubEventItem {
                        id: e.id,
                        event_type: e.event_type.trim_end_matches("Event").to_string(),
                        repo_name: e.repo.name,
                        created_at: e.created_at,
                    })
                    .collect();

                let ci_runs = events
                    .first()
                    .map(|e| fetch_repo_ci_runs(&agent, &e.repo_name, token.as_deref()))
                    .unwrap_or_default();

                GitHubSnapshot {
                    username: trimmed.to_string(),
                    has_token,
                    events,
                    ci_runs,
                    status: "ready".to_string(),
                    error_message: None,
                }
            }
            Err(e) => GitHubSnapshot {
                username: trimmed.to_string(),
                has_token,
                events: Vec::new(),
                ci_runs: Vec::new(),
                status: "error".to_string(),
                error_message: Some(format!("Invalid GitHub response: {e}")),
            },
        },
        Err(ureq::Error::Status(code, _)) => GitHubSnapshot {
            username: trimmed.to_string(),
            has_token,
            events: Vec::new(),
            ci_runs: Vec::new(),
            status: "error".to_string(),
            error_message: Some(format!("GitHub API HTTP {code} (rate limit or user not found)")),
        },
        Err(e) => GitHubSnapshot {
            username: trimmed.to_string(),
            has_token,
            events: Vec::new(),
            ci_runs: Vec::new(),
            status: "error".to_string(),
            error_message: Some(format!("Network error: {e}")),
        },
    }
}

#[derive(Deserialize)]
struct RawWorkflowRunsResp {
    workflow_runs: Vec<RawWorkflowRun>,
}

#[derive(Deserialize)]
struct RawWorkflowRun {
    id: u64,
    name: Option<String>,
    status: Option<String>,
    conclusion: Option<String>,
    html_url: String,
}

fn fetch_repo_ci_runs(
    agent: &ureq::Agent,
    repo_name: &str,
    token: Option<&str>,
) -> Vec<GitHubWorkflowRun> {
    if !is_valid_github_repo(repo_name) {
        return Vec::new();
    }
    let url = format!("https://api.github.com/repos/{repo_name}/actions/runs?per_page=4");
    let mut req = agent
        .get(&url)
        .set("User-Agent", "veliq/0.2")
        .set("Accept", "application/vnd.github+json");
    if let Some(pat) = token.filter(|t| !t.is_empty()) {
        req = req.set("Authorization", &format!("Bearer {pat}"));
    }
    let Ok(resp) = req.call() else {
        return Vec::new();
    };
    let Ok(parsed) = resp.into_json::<RawWorkflowRunsResp>() else {
        return Vec::new();
    };
    parsed
        .workflow_runs
        .into_iter()
        .take(4)
        .map(|r| GitHubWorkflowRun {
            id: r.id,
            repo_name: repo_name.to_string(),
            name: r.name.unwrap_or_else(|| "Workflow".to_string()),
            status: r.status.unwrap_or_else(|| "unknown".to_string()),
            conclusion: r.conclusion,
            html_url: r.html_url,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_github_identifiers() {
        assert!(is_valid_github_username("octocat"));
        assert!(is_valid_github_username("ffalcon3098-droid"));
        assert!(!is_valid_github_username("bad/user?foo=1"));
        assert!(!is_valid_github_username("-leading-dash"));
        assert!(is_valid_github_repo("ffalcon3098-droid/veliq"));
        assert!(!is_valid_github_repo("evil/repo/extra"));
    }
}
