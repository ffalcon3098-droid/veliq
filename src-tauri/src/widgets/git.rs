use crate::agents::model::now_iso_utc;
use serde::Serialize;
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::Command;

const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitWorkspaceStatus {
    pub workspace_path: String,
    pub repo_name: String,
    pub branch: String,
    pub dirty_count: usize,
    pub ahead: usize,
    pub behind: usize,
    pub last_commit: Option<String>,
    pub is_git_repo: bool,
}

fn run_git(repo_path: &str, args: &[&str]) -> Result<String, String> {
    let trimmed = repo_path.trim();
    if trimmed.is_empty() || trimmed.starts_with(r"\\") || trimmed.starts_with("//") {
        return Err("Invalid repository path".into());
    }
    let out = Command::new("git")
        .args(["-c", "core.fsmonitor=false", "-c", "core.hooksPath="])
        .arg("-C")
        .arg(trimmed)
        .args(args)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to invoke git: {e}"))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if err.is_empty() {
            "git command failed".to_string()
        } else {
            err
        });
    }
    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}

pub fn parse_branch_line(line: &str) -> (String, usize, usize) {
    let body = line.trim_start_matches("## ").trim();
    let branch_part = body.split("...").next().unwrap_or(body).trim();
    let branch = branch_part
        .strip_prefix("No commits yet on ")
        .unwrap_or(branch_part)
        .to_string();

    let mut ahead = 0usize;
    let mut behind = 0usize;
    if let Some(bracket_start) = body.find('[') {
        if let Some(bracket_end) = body[bracket_start..].find(']') {
            let meta = &body[bracket_start + 1..bracket_start + bracket_end];
            for part in meta.split(',') {
                let p = part.trim();
                if let Some(val) = p.strip_prefix("ahead ") {
                    ahead = val.trim().parse().unwrap_or(0);
                } else if let Some(val) = p.strip_prefix("behind ") {
                    behind = val.trim().parse().unwrap_or(0);
                }
            }
        }
    }
    (branch, ahead, behind)
}

pub fn probe_git_workspace(workspace_path: &str) -> GitWorkspaceStatus {
    let trimmed = workspace_path.trim();
    let repo_name = Path::new(trimmed)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| trimmed.to_string());

    if trimmed.is_empty() || !Path::new(trimmed).exists() {
        return GitWorkspaceStatus {
            workspace_path: trimmed.to_string(),
            repo_name,
            is_git_repo: false,
            ..GitWorkspaceStatus::default()
        };
    }

    let Ok(status_out) = run_git(trimmed, &["status", "--porcelain=v1", "-b"]) else {
        return GitWorkspaceStatus {
            workspace_path: trimmed.to_string(),
            repo_name,
            is_git_repo: false,
            ..GitWorkspaceStatus::default()
        };
    };

    let mut lines = status_out.lines();
    let (branch, ahead, behind) = match lines.next() {
        Some(l) if l.starts_with("## ") => parse_branch_line(l),
        _ => ("HEAD".to_string(), 0, 0),
    };
    let dirty_count = lines.filter(|l| !l.trim().is_empty()).count();
    let last_commit = run_git(trimmed, &["log", "-1", "--pretty=%h · %s"])
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    GitWorkspaceStatus {
        workspace_path: trimmed.to_string(),
        repo_name,
        branch,
        dirty_count,
        ahead,
        behind,
        last_commit,
        is_git_repo: true,
    }
}

/// Creates a reversible WIP safety checkpoint (`stash` or local `commit`) before an AI agent edits files.
pub fn git_wip_checkpoint(workspace_path: &str, mode: &str) -> Result<String, String> {
    let status = probe_git_workspace(workspace_path);
    if !status.is_git_repo {
        return Err("Selected folder is not a Git repository".into());
    }
    if status.dirty_count == 0 {
        return Ok("Working tree already clean; nothing to checkpoint".into());
    }
    let ts = now_iso_utc();
    match mode {
        "commit" => {
            run_git(workspace_path, &["add", "-A"])?;
            run_git(
                workspace_path,
                &["commit", "--no-verify", "-m", &format!("wip: veliq checkpoint {ts}")],
            )?;
            Ok(format!(
                "Committed WIP checkpoint ({} files)",
                status.dirty_count
            ))
        }
        _ => {
            run_git(
                workspace_path,
                &["stash", "push", "-u", "-m", &format!("veliq-wip {ts}")],
            )?;
            Ok(format!(
                "Stashed WIP checkpoint ({} files)",
                status.dirty_count
            ))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn branch_parser_and_wip_stash_checkpoint_work() {
        let (br, ahead, behind) = parse_branch_line("## main...origin/main [ahead 2, behind 1]");
        assert_eq!(br, "main");
        assert_eq!(ahead, 2);
        assert_eq!(behind, 1);

        let dir = std::env::temp_dir().join(format!("veliq-git-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let path_str = dir.to_string_lossy().to_string();

        run_git(&path_str, &["init", "-b", "main"]).unwrap();
        run_git(&path_str, &["config", "user.name", "Test"]).unwrap();
        run_git(&path_str, &["config", "user.email", "test@example.com"]).unwrap();
        fs::write(dir.join("README.md"), "hello").unwrap();
        run_git(&path_str, &["add", "-A"]).unwrap();
        run_git(&path_str, &["commit", "-m", "init"]).unwrap();

        fs::write(dir.join("README.md"), "dirty edit").unwrap();
        let st = probe_git_workspace(&path_str);
        assert!(st.is_git_repo);
        assert_eq!(st.branch, "main");
        assert_eq!(st.dirty_count, 1);

        let msg = git_wip_checkpoint(&path_str, "stash").unwrap();
        assert!(msg.contains("Stashed WIP"));
        assert_eq!(probe_git_workspace(&path_str).dirty_count, 0);

        let _ = fs::remove_dir_all(&dir);
    }
}
