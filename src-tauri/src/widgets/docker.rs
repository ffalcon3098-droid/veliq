use serde::{Deserialize, Serialize};
use std::os::windows::process::CommandExt;
use std::process::Command;

const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DockerContainerItem {
    pub id: String,
    pub name: String,
    pub image: String,
    pub state: String,
    pub status: String,
    pub running: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DockerSnapshot {
    pub available: bool,
    pub running_count: usize,
    pub total_count: usize,
    pub containers: Vec<DockerContainerItem>,
}

#[derive(Deserialize)]
struct RawDockerPsRow {
    #[serde(rename = "ID")]
    id: String,
    #[serde(rename = "Names")]
    names: String,
    #[serde(rename = "Image")]
    image: String,
    #[serde(rename = "State")]
    state: String,
    #[serde(rename = "Status")]
    status: String,
}

pub fn parse_docker_ps_json_lines(stdout: &str) -> Vec<DockerContainerItem> {
    stdout
        .lines()
        .filter(|l| !l.trim().is_empty())
        .filter_map(|line| serde_json::from_str::<RawDockerPsRow>(line).ok())
        .map(|row| {
            let running = row.state.eq_ignore_ascii_case("running");
            DockerContainerItem {
                id: row.id,
                name: row.names,
                image: row.image,
                state: row.state,
                status: row.status,
                running,
            }
        })
        .collect()
}

pub fn scan_docker_containers() -> DockerSnapshot {
    let Ok(out) = Command::new("docker")
        .args(["ps", "-a", "--format", "{{json .}}"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    else {
        return DockerSnapshot::default();
    };

    if !out.status.success() {
        return DockerSnapshot::default();
    }

    let stdout = String::from_utf8_lossy(&out.stdout);
    let containers = parse_docker_ps_json_lines(&stdout);
    let running_count = containers.iter().filter(|c| c.running).count();
    let total_count = containers.len();
    DockerSnapshot {
        available: true,
        running_count,
        total_count,
        containers,
    }
}

pub fn control_docker_container(container_id: &str, action: &str) -> Result<String, String> {
    if !matches!(action, "start" | "stop" | "restart") {
        return Err(format!("Unsupported docker action: {action}"));
    }
    let id = container_id.trim();
    if id.is_empty()
        || id.len() > 128
        || !id
            .chars()
            .next()
            .map(|c| c.is_ascii_alphanumeric())
            .unwrap_or(false)
        || !id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'))
    {
        return Err("Invalid container ID".into());
    }
    let out = Command::new("docker")
        .args([action, "--", id])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to invoke docker: {e}"))?;

    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    Ok(format!("Container {action} succeeded"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_docker_json_lines() {
        let sample = r#"{"ID":"abc123","Names":"veliq-pg","Image":"postgres:16","State":"running","Status":"Up 2 hours"}
{"ID":"def456","Names":"veliq-redis","Image":"redis:7","State":"exited","Status":"Exited (0)"}"#;
        let items = parse_docker_ps_json_lines(sample);
        assert_eq!(items.len(), 2);
        assert!(items[0].running);
        assert!(!items[1].running);
        assert_eq!(items[0].name, "veliq-pg");
    }
}
