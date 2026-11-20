use serde::Serialize;
use std::collections::HashSet;
use std::net::UdpSocket;
use std::path::Path;
use windows::Win32::Foundation::{CloseHandle, ERROR_INSUFFICIENT_BUFFER, HANDLE, NO_ERROR};
use windows::Win32::NetworkManagement::IpHelper::{
    GetExtendedTcpTable, MIB_TCP6ROW_OWNER_PID, MIB_TCP6TABLE_OWNER_PID, MIB_TCPROW_OWNER_PID,
    MIB_TCPTABLE_OWNER_PID, TCP_TABLE_OWNER_PID_LISTENER,
};
use windows::Win32::Networking::WinSock::{AF_INET, AF_INET6};
use windows::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, TerminateProcess, PROCESS_NAME_WIN32,
    PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DevPortEntry {
    pub port: u16,
    pub pid: u32,
    pub process_name: String,
    pub exe_path: Option<String>,
    pub local_url: String,
    pub lan_url: Option<String>,
    pub killable: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortsSnapshot {
    pub ports: Vec<DevPortEntry>,
    pub lan_ip: Option<String>,
}

const KILLABLE_DEV_PROCESSES: &[&str] = &[
    "node.exe",
    "bun.exe",
    "deno.exe",
    "python.exe",
    "pythonw.exe",
    "uvicorn.exe",
    "ruby.exe",
    "php.exe",
    "go.exe",
    "cargo.exe",
    "dotnet.exe",
    "java.exe",
    "caddy.exe",
    "nginx.exe",
    "vite.exe",
    "esbuild.exe",
    "trunk.exe",
];

pub fn is_killable_dev_process(process_name: &str) -> bool {
    let lower = process_name.to_ascii_lowercase();
    KILLABLE_DEV_PROCESSES.iter().any(|allowed| *allowed == lower)
}

pub fn is_interesting_dev_port(port: u16, process_name: &str) -> bool {
    // Always surface classic web/API/Tauri dev ports; otherwise include non-system ephemeral ports >= 1024.
    if (3000..=9999).contains(&port) || matches!(port, 1420 | 4000 | 4173 | 4200 | 5000 | 5173 | 5500 | 8000 | 8080 | 8888 | 9000) {
        return true;
    }
    port >= 1024 && is_killable_dev_process(process_name)
}

pub fn detect_lan_ipv4() -> Option<String> {
    let sock = UdpSocket::bind("0.0.0.0:0").ok()?;
    sock.connect("8.8.8.8:80").ok()?;
    let addr = sock.local_addr().ok()?.ip();
    if addr.is_ipv4() && !addr.is_loopback() {
        Some(addr.to_string())
    } else {
        None
    }
}

fn query_process_image_from_handle(handle: HANDLE, pid: u32) -> (String, Option<String>) {
    let mut buf = [0u16; 520];
    let mut len = buf.len() as u32;
    // SAFETY: Queries read-only process image path for an already-opened process `HANDLE`.
    let ok = unsafe {
        QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_WIN32,
            windows::core::PWSTR(buf.as_mut_ptr()),
            &mut len,
        )
        .is_ok()
    };
    if !ok || len == 0 {
        return (format!("pid:{pid}"), None);
    }
    let path_str = String::from_utf16_lossy(&buf[..len as usize]);
    let name = Path::new(&path_str)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| format!("pid:{pid}"));
    (name, Some(path_str))
}

fn process_image_for_pid(pid: u32) -> (String, Option<String>) {
    if pid == 0 {
        return ("System".to_string(), None);
    }
    // SAFETY: Opens read-only query handle and closes it immediately.
    unsafe {
        let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
            return (format!("pid:{pid}"), None);
        };
        let info = query_process_image_from_handle(handle, pid);
        let _ = CloseHandle(handle);
        info
    }
}

pub fn max_table_rows(buf_len: usize, header_offset: usize, row_size: usize) -> usize {
    if row_size == 0 || buf_len <= header_offset {
        return 0;
    }
    (buf_len - header_offset) / row_size
}

fn collect_tcp_listeners_for_family(
    address_family: u16,
    exclude_pid: u32,
    lan_ip: Option<&str>,
    seen_ports: &mut HashSet<u16>,
    entries: &mut Vec<DevPortEntry>,
) {
    let mut size: u32 = 0;
    // SAFETY: First call queries required buffer size; second fills a heap buffer and clamps count.
    unsafe {
        let first = GetExtendedTcpTable(
            None,
            &mut size,
            true,
            address_family as u32,
            TCP_TABLE_OWNER_PID_LISTENER,
            0,
        );
        if first != ERROR_INSUFFICIENT_BUFFER.0 && first != NO_ERROR.0 {
            return;
        }
        if size < std::mem::size_of::<u32>() as u32 {
            return;
        }

        let mut buf: Vec<u32> = Vec::new();
        let mut success = false;
        for _ in 0..3 {
            let word_len = (size as usize).div_ceil(std::mem::size_of::<u32>()).max(1);
            buf.resize(word_len, 0);
            let res = GetExtendedTcpTable(
                Some(buf.as_mut_ptr().cast()),
                &mut size,
                true,
                address_family as u32,
                TCP_TABLE_OWNER_PID_LISTENER,
                0,
            );
            if res == NO_ERROR.0 {
                success = true;
                break;
            }
            if res != ERROR_INSUFFICIENT_BUFFER.0 {
                return;
            }
        }
        if !success || buf.is_empty() {
            return;
        }

        let buf_bytes = buf.len() * std::mem::size_of::<u32>();
        let dw_num_entries = buf[0] as usize;

        let mut push_entry = |raw_port: u32, pid: u32| {
            let port = u16::from_be((raw_port & 0xFFFF) as u16);
            if port == 0 || pid == exclude_pid || !seen_ports.insert(port) {
                return;
            }
            let (process_name, exe_path) = process_image_for_pid(pid);
            if !is_interesting_dev_port(port, &process_name) {
                return;
            }
            let killable = is_killable_dev_process(&process_name);
            let lan_url = lan_ip.map(|ip| format!("http://{ip}:{port}"));
            entries.push(DevPortEntry {
                port,
                pid,
                process_name,
                exe_path,
                local_url: format!("http://localhost:{port}"),
                lan_url,
                killable,
            });
        };

        if address_family == AF_INET.0 {
            let header_offset = std::mem::offset_of!(MIB_TCPTABLE_OWNER_PID, table);
            let safe_max = max_table_rows(
                buf_bytes,
                header_offset,
                std::mem::size_of::<MIB_TCPROW_OWNER_PID>(),
            );
            let num = dw_num_entries.min(safe_max);
            if num > 0 {
                let row_ptr = buf
                    .as_ptr()
                    .cast::<u8>()
                    .add(header_offset)
                    .cast::<MIB_TCPROW_OWNER_PID>();
                let rows = std::slice::from_raw_parts(row_ptr, num);
                for row in rows {
                    push_entry(row.dwLocalPort, row.dwOwningPid);
                }
            }
        } else if address_family == AF_INET6.0 {
            let header_offset = std::mem::offset_of!(MIB_TCP6TABLE_OWNER_PID, table);
            let safe_max = max_table_rows(
                buf_bytes,
                header_offset,
                std::mem::size_of::<MIB_TCP6ROW_OWNER_PID>(),
            );
            let num = dw_num_entries.min(safe_max);
            if num > 0 {
                let row_ptr = buf
                    .as_ptr()
                    .cast::<u8>()
                    .add(header_offset)
                    .cast::<MIB_TCP6ROW_OWNER_PID>();
                let rows = std::slice::from_raw_parts(row_ptr, num);
                for row in rows {
                    push_entry(row.dwLocalPort, row.dwOwningPid);
                }
            }
        }
    }
}

/// Queries live IPv4 + IPv6 TCP `LISTEN` sockets using Win32 `GetExtendedTcpTable` (zero subprocess spawns).
pub fn scan_listening_dev_ports(exclude_pid: u32) -> PortsSnapshot {
    let lan_ip = detect_lan_ipv4();
    let mut seen_ports: HashSet<u16> = HashSet::new();
    let mut entries: Vec<DevPortEntry> = Vec::new();

    collect_tcp_listeners_for_family(
        AF_INET.0,
        exclude_pid,
        lan_ip.as_deref(),
        &mut seen_ports,
        &mut entries,
    );
    collect_tcp_listeners_for_family(
        AF_INET6.0,
        exclude_pid,
        lan_ip.as_deref(),
        &mut seen_ports,
        &mut entries,
    );

    entries.sort_by_key(|e| e.port);
    PortsSnapshot {
        ports: entries,
        lan_ip,
    }
}

/// Safely terminates only user-launched dev runtime processes (single-handle check avoids PID reuse races).
pub fn kill_dev_process(pid: u32, exclude_pid: u32) -> Result<String, String> {
    if pid == 0 || pid == exclude_pid {
        return Err("Refusing to terminate protected PID".into());
    }
    // SAFETY: Opens a single handle to inspect process identity and terminate atomically without PID reuse races.
    unsafe {
        let handle = OpenProcess(
            PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE,
            false,
            pid,
        )
        .map_err(|e| format!("Failed to open PID {pid}: {e}"))?;
        let (proc_name, _) = query_process_image_from_handle(handle, pid);
        if !is_killable_dev_process(&proc_name) {
            let _ = CloseHandle(handle);
            return Err(format!(
                "Refusing to terminate non-dev process `{proc_name}`"
            ));
        }
        let res = TerminateProcess(handle, 1);
        let _ = CloseHandle(handle);
        res.map_err(|e| format!("Failed to terminate {proc_name} ({pid}): {e}"))?;
        Ok(format!("Stopped {proc_name} (PID {pid})"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn port_and_process_guards_work() {
        assert!(is_killable_dev_process("node.exe"));
        assert!(is_killable_dev_process("PYTHON.EXE"));
        assert!(!is_killable_dev_process("explorer.exe"));
        assert!(!is_killable_dev_process("svchost.exe"));

        assert!(is_interesting_dev_port(5173, "veliq.exe"));
        assert!(is_interesting_dev_port(1420, "node.exe"));
        assert!(!is_interesting_dev_port(445, "System"));

        assert_eq!(max_table_rows(4, 4, 24), 0);
        assert_eq!(max_table_rows(52, 4, 24), 2);
    }

    #[test]
    fn live_tcp_port_scan_runs_without_crashing() {
        let snap = scan_listening_dev_ports(std::process::id());
        // Ensures Win32 GetExtendedTcpTable returns cleanly without errors
        for p in snap.ports {
            assert!(p.port > 0);
        }
    }
}
