use serde::Serialize;
use std::os::windows::process::CommandExt;
use std::process::Command;

const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FirewallStatus {
    pub rule_present: bool,
    pub port: u16,
    pub setup_hint: String,
}

/// Checks whether a Windows Firewall inbound rule exists for the `veliq.` Companion TCP port.
pub fn inspect_firewall_rule(port: u16) -> FirewallStatus {
    let hint = format!(
        "New-NetFirewallRule -DisplayName \"veliq Companion LAN\" -Direction Inbound -Protocol TCP -LocalPort {port} -Action Allow -Profile Private"
    );

    let rule_present = Command::new("netsh")
        .args(["advfirewall", "firewall", "show", "rule", "name=veliq Companion LAN"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map(|o| {
            let txt = String::from_utf8_lossy(&o.stdout);
            o.status.success() && txt.contains(&port.to_string())
        })
        .unwrap_or(false);

    FirewallStatus {
        rule_present,
        port,
        setup_hint: hint,
    }
}
