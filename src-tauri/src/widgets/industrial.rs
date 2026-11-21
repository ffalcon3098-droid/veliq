use crate::settings::IndustrialTargetDevice;
use serde::Serialize;
use std::ffi::OsString;
use std::net::{Ipv4Addr, SocketAddr, TcpStream, ToSocketAddrs};
use std::os::windows::ffi::OsStringExt;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use windows::Win32::Foundation::{ERROR_BUFFER_OVERFLOW, ERROR_SUCCESS};
use windows::Win32::NetworkManagement::IpHelper::{
    GetAdaptersAddresses, IcmpCloseHandle, IcmpCreateFile, IcmpSendEcho,
    GAA_FLAG_SKIP_ANYCAST, GAA_FLAG_SKIP_DNS_SERVER, GAA_FLAG_SKIP_MULTICAST,
    ICMP_ECHO_REPLY, IP_ADAPTER_ADDRESSES_LH,
};
use windows::Win32::Networking::WinSock::{AF_INET, SOCKADDR_IN};
use windows::Win32::System::Registry::{
    RegCloseKey, RegEnumValueW, RegOpenKeyExW, HKEY, HKEY_LOCAL_MACHINE, KEY_READ,
};
use windows::core::PCWSTR;

const IF_TYPE_ETHERNET: u32 = 6;
const IF_TYPE_LOOPBACK: u32 = 24;
const IF_TYPE_TUNNEL: u32 = 131;
const IF_OPER_STATUS_UP: i32 = 1;
const MAX_CONCURRENT_PROBES: usize = 4;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkAdapterInfo {
    pub name: String,
    pub description: String,
    pub ipv4: String,
    pub prefix_len: u8,
    pub is_ethernet: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SerialPortInfo {
    pub port: String,
    pub device_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndustrialDeviceStatus {
    pub id: String,
    pub label: String,
    pub host: String,
    pub port: Option<u16>,
    pub protocol: String,
    pub online: bool,
    pub latency_ms: Option<u32>,
    pub detail: String,
    pub subnet_mismatch: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndustrialNetworkSnapshot {
    pub adapters: Vec<NetworkAdapterInfo>,
    pub serial_ports: Vec<SerialPortInfo>,
    pub devices: Vec<IndustrialDeviceStatus>,
    pub online_count: usize,
    pub total_count: usize,
    pub checked_at_ms: u64,
}

pub fn is_same_ipv4_subnet(a: Ipv4Addr, b: Ipv4Addr, prefix_len: u8) -> bool {
    if prefix_len == 0 {
        return true;
    }
    let mask = if prefix_len >= 32 {
        u32::MAX
    } else {
        u32::MAX.checked_shl(32 - prefix_len as u32).unwrap_or(0)
    };
    (u32::from(a) & mask) == (u32::from(b) & mask)
}

fn is_private_or_link_local(ip: Ipv4Addr) -> bool {
    ip.is_private() || ip.is_link_local()
}

/// Lists active Windows COM / USB-RS485 serial ports passively via `HKLM\HARDWARE\DEVICEMAP\SERIALCOMM`.
pub fn list_serial_ports() -> Vec<SerialPortInfo> {
    let subkey: Vec<u16> = "HARDWARE\\DEVICEMAP\\SERIALCOMM\0".encode_utf16().collect();
    let mut ports = Vec::new();
    // SAFETY: Standard read-only Win32 registry enumeration of Windows SERIALCOMM map.
    unsafe {
        let mut hkey = HKEY::default();
        if RegOpenKeyExW(
            HKEY_LOCAL_MACHINE,
            PCWSTR(subkey.as_ptr()),
            0,
            KEY_READ,
            &mut hkey,
        )
        .is_err()
        {
            return ports;
        }
        let mut index = 0u32;
        loop {
            let mut name_buf = [0u16; 256];
            let mut name_len = name_buf.len() as u32;
            let mut data_buf = [0u8; 256];
            let mut data_len = data_buf.len() as u32;
            let mut value_type = 0u32;
            let status = RegEnumValueW(
                hkey,
                index,
                windows::core::PWSTR(name_buf.as_mut_ptr()),
                &mut name_len,
                None,
                Some(&mut value_type),
                Some(data_buf.as_mut_ptr()),
                Some(&mut data_len),
            );
            if status.is_err() {
                break;
            }
            let dev_path = String::from_utf16_lossy(&name_buf[..name_len as usize])
                .trim_end_matches('\0')
                .to_string();
            let u16_len = (data_len as usize) / 2;
            let mut u16_vals = Vec::with_capacity(u16_len);
            for chunk in data_buf[..u16_len * 2].chunks_exact(2) {
                u16_vals.push(u16::from_le_bytes([chunk[0], chunk[1]]));
            }
            let port_name = String::from_utf16_lossy(&u16_vals)
                .trim_end_matches('\0')
                .trim()
                .to_string();
            if !port_name.is_empty() {
                ports.push(SerialPortInfo {
                    port: port_name,
                    device_path: dev_path,
                });
            }
            index += 1;
            if index > 64 {
                break;
            }
        }
        let _ = RegCloseKey(hkey);
    }
    ports.sort_by_key(|p| {
        p.port
            .trim_start_matches("COM")
            .parse::<u32>()
            .unwrap_or(u32::MAX)
    });
    ports
}

pub fn default_port_for_protocol(protocol: &str) -> Option<u16> {
    match protocol {
        "modbus" => Some(502),
        "s7" => Some(102),
        "opcua" => Some(4840),
        "eip" => Some(44818),
        "mqtt" => Some(1883),
        _ => None,
    }
}

unsafe fn pwstr_to_string(ptr: *const u16) -> String {
    if ptr.is_null() {
        return String::new();
    }
    let mut len = 0usize;
    while len < 512 && *ptr.add(len) != 0 {
        len += 1;
    }
    OsString::from_wide(std::slice::from_raw_parts(ptr, len))
        .to_string_lossy()
        .trim()
        .to_string()
}

/// Lists active non-loopback IPv4 adapters (physical Ethernet sorted first).
pub fn list_active_ipv4_adapters() -> Vec<NetworkAdapterInfo> {
    let flags = GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER;
    let mut size: u32 = 16 * 1024;
    let mut buf: Vec<u8> = vec![0u8; size as usize];

    // SAFETY: Standard Win32 two-step buffer sizing for `GetAdaptersAddresses`.
    let code = unsafe {
        let first = GetAdaptersAddresses(
            AF_INET.0 as u32,
            flags,
            None,
            Some(buf.as_mut_ptr() as *mut IP_ADAPTER_ADDRESSES_LH),
            &mut size,
        );
        if first == ERROR_BUFFER_OVERFLOW.0 {
            buf.resize(size as usize, 0u8);
            GetAdaptersAddresses(
                AF_INET.0 as u32,
                flags,
                None,
                Some(buf.as_mut_ptr() as *mut IP_ADAPTER_ADDRESSES_LH),
                &mut size,
            )
        } else {
            first
        }
    };

    if code != ERROR_SUCCESS.0 {
        return Vec::new();
    }

    let mut out = Vec::new();
    // SAFETY: `buf` contains valid linked `IP_ADAPTER_ADDRESSES_LH` nodes written by Windows.
    unsafe {
        let mut node = buf.as_ptr() as *const IP_ADAPTER_ADDRESSES_LH;
        while !node.is_null() {
            let ad = &*node;
            if ad.OperStatus.0 == IF_OPER_STATUS_UP
                && ad.IfType != IF_TYPE_LOOPBACK
                && ad.IfType != IF_TYPE_TUNNEL
            {
                let name = pwstr_to_string(ad.FriendlyName.0);
                let description = pwstr_to_string(ad.Description.0);
                let is_ethernet = ad.IfType == IF_TYPE_ETHERNET;

                let mut uni = ad.FirstUnicastAddress;
                while !uni.is_null() {
                    let ua = &*uni;
                    if !ua.Address.lpSockaddr.is_null()
                        && (*ua.Address.lpSockaddr).sa_family == AF_INET
                    {
                        let sin = &*(ua.Address.lpSockaddr as *const SOCKADDR_IN);
                        let octets = sin.sin_addr.S_un.S_addr.to_ne_bytes();
                        let ip = Ipv4Addr::from(octets);
                        if !ip.is_loopback() && !ip.is_unspecified() {
                            out.push(NetworkAdapterInfo {
                                name: if name.is_empty() {
                                    "Adapter".to_string()
                                } else {
                                    name.clone()
                                },
                                description: description.clone(),
                                ipv4: ip.to_string(),
                                prefix_len: ua.OnLinkPrefixLength,
                                is_ethernet,
                            });
                        }
                    }
                    uni = ua.Next;
                }
            }
            node = ad.Next;
        }
    }

    out.sort_by(|a, b| b.is_ethernet.cmp(&a.is_ethernet).then(a.name.cmp(&b.name)));
    out
}

pub(crate) fn resolve_ipv4(host: &str) -> Option<Ipv4Addr> {
    if let Ok(ip) = host.parse::<Ipv4Addr>() {
        return Some(ip);
    }
    (host, 0)
        .to_socket_addrs()
        .ok()?
        .find_map(|addr| match addr {
            SocketAddr::V4(v4) => Some(*v4.ip()),
            SocketAddr::V6(_) => None,
        })
}

pub(crate) fn icmp_ping_ipv4(ip: Ipv4Addr, timeout_ms: u32) -> Result<u32, String> {
    // SAFETY: Uses Win32 IP Helper ICMP API (`IcmpCreateFile` / `IcmpSendEcho` / `IcmpCloseHandle`).
    unsafe {
        let handle = IcmpCreateFile().map_err(|e| format!("ICMP init failed: {e}"))?;
        let payload = b"veliq-ping";
        let mut reply_buf = vec![0u8; std::mem::size_of::<ICMP_ECHO_REPLY>() + payload.len() + 32];
        let dest = u32::from_ne_bytes(ip.octets());
        let count = IcmpSendEcho(
            handle,
            dest,
            payload.as_ptr() as *const _,
            payload.len() as u16,
            None,
            reply_buf.as_mut_ptr() as *mut _,
            reply_buf.len() as u32,
            timeout_ms,
        );
        let _ = IcmpCloseHandle(handle);
        if count == 0 {
            return Err("No ICMP reply".into());
        }
        let reply = &*(reply_buf.as_ptr() as *const ICMP_ECHO_REPLY);
        if reply.Status == 0 {
            Ok(reply.RoundTripTime)
        } else {
            Err(format!("ICMP status {}", reply.Status))
        }
    }
}

pub fn probe_single_device(
    target: &IndustrialTargetDevice,
    adapters: &[NetworkAdapterInfo],
) -> IndustrialDeviceStatus {
    let protocol = target.protocol.as_str();
    let effective_port = target.port.or_else(|| default_port_for_protocol(protocol));
    let target_ip = target.host.parse::<Ipv4Addr>().ok();
    let subnet_mismatch = match target_ip {
        Some(ip) if is_private_or_link_local(ip) && !adapters.is_empty() => !adapters.iter().any(|ad| {
            ad.ipv4
                .parse::<Ipv4Addr>()
                .map(|ad_ip| is_same_ipv4_subnet(ad_ip, ip, ad.prefix_len))
                .unwrap_or(false)
        }),
        _ => false,
    };

    if protocol == "ping" || effective_port.is_none() {
        let Some(ip) = resolve_ipv4(&target.host) else {
            return IndustrialDeviceStatus {
                id: target.id.clone(),
                label: target.label.clone(),
                host: target.host.clone(),
                port: None,
                protocol: "ping".to_string(),
                online: false,
                latency_ms: None,
                detail: "Unresolved host".to_string(),
                subnet_mismatch,
            };
        };
        match icmp_ping_ipv4(ip, 500) {
            Ok(rtt) => IndustrialDeviceStatus {
                id: target.id.clone(),
                label: target.label.clone(),
                host: target.host.clone(),
                port: None,
                protocol: "ping".to_string(),
                online: true,
                latency_ms: Some(rtt),
                detail: format!("{rtt}ms ICMP"),
                subnet_mismatch: false,
            },
            Err(err) => IndustrialDeviceStatus {
                id: target.id.clone(),
                label: target.label.clone(),
                host: target.host.clone(),
                port: None,
                protocol: "ping".to_string(),
                online: false,
                latency_ms: None,
                detail: if subnet_mismatch {
                    "Subnet mismatch (check NIC IP)".to_string()
                } else {
                    err
                },
                subnet_mismatch,
            },
        }
    } else {
        let port = effective_port.unwrap_or(502);
        let addr_opt = (target.host.as_str(), port)
            .to_socket_addrs()
            .ok()
            .and_then(|mut iter| iter.next());
        let Some(addr) = addr_opt else {
            return IndustrialDeviceStatus {
                id: target.id.clone(),
                label: target.label.clone(),
                host: target.host.clone(),
                port: Some(port),
                protocol: protocol.to_string(),
                online: false,
                latency_ms: None,
                detail: "Unresolved host".to_string(),
                subnet_mismatch,
            };
        };
        let started = Instant::now();
        match TcpStream::connect_timeout(&addr, Duration::from_millis(350)) {
            Ok(stream) => {
                drop(stream);
                let ms = started.elapsed().as_millis().min(u32::MAX as u128) as u32;
                IndustrialDeviceStatus {
                    id: target.id.clone(),
                    label: target.label.clone(),
                    host: target.host.clone(),
                    port: Some(port),
                    protocol: protocol.to_string(),
                    online: true,
                    latency_ms: Some(ms),
                    detail: format!("TCP :{port} ({ms}ms)"),
                    subnet_mismatch: false,
                }
            }
            Err(_) => IndustrialDeviceStatus {
                id: target.id.clone(),
                label: target.label.clone(),
                host: target.host.clone(),
                port: Some(port),
                protocol: protocol.to_string(),
                online: false,
                latency_ms: None,
                detail: if subnet_mismatch {
                    format!("TCP :{port} · Subnet mismatch")
                } else {
                    format!("TCP :{port} offline")
                },
                subnet_mismatch,
            },
        }
    }
}

/// Probes only user-configured targets with bounded concurrency (`<= 4` sockets at a time).
pub fn probe_industrial_network(targets: &[IndustrialTargetDevice]) -> IndustrialNetworkSnapshot {
    let adapters = list_active_ipv4_adapters();
    let serial_ports = list_serial_ports();
    let mut devices = Vec::with_capacity(targets.len());

    for chunk in targets.chunks(MAX_CONCURRENT_PROBES) {
        let adapters_ref = &adapters;
        let chunk_results: Vec<IndustrialDeviceStatus> = std::thread::scope(|s| {
            let handles: Vec<_> = chunk
                .iter()
                .map(|target| s.spawn(move || probe_single_device(target, adapters_ref)))
                .collect();
            handles
                .into_iter()
                .filter_map(|h| h.join().ok())
                .collect()
        });
        devices.extend(chunk_results);
    }

    let online_count = devices.iter().filter(|d| d.online).count();
    let total_count = devices.len();
    let checked_at_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    IndustrialNetworkSnapshot {
        adapters,
        serial_ports,
        devices,
        online_count,
        total_count,
        checked_at_ms,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_standard_industrial_ports() {
        assert_eq!(default_port_for_protocol("modbus"), Some(502));
        assert_eq!(default_port_for_protocol("s7"), Some(102));
        assert_eq!(default_port_for_protocol("opcua"), Some(4840));
        assert_eq!(default_port_for_protocol("eip"), Some(44818));
        assert_eq!(default_port_for_protocol("mqtt"), Some(1883));
        assert_eq!(default_port_for_protocol("ping"), None);
    }

    #[test]
    fn lists_live_ipv4_adapters_without_crashing() {
        let adapters = list_active_ipv4_adapters();
        for ad in &adapters {
            assert!(!ad.ipv4.is_empty());
            assert!(ad.prefix_len <= 32);
        }
    }

    #[test]
    fn probes_configured_targets_with_bounded_concurrency() {
        let targets = vec![IndustrialTargetDevice {
            id: "loopback".into(),
            label: "Localhost".into(),
            host: "127.0.0.1".into(),
            port: None,
            protocol: "ping".into(),
        }];
        let snap = probe_industrial_network(&targets);
        assert_eq!(snap.total_count, 1);
        assert_eq!(snap.devices.len(), 1);
        assert_eq!(snap.devices[0].protocol, "ping");
    }

    #[test]
    fn detects_ipv4_subnet_matches_and_mismatches() {
        assert!(is_same_ipv4_subnet(
            Ipv4Addr::new(192, 168, 1, 50),
            Ipv4Addr::new(192, 168, 1, 10),
            24
        ));
        assert!(!is_same_ipv4_subnet(
            Ipv4Addr::new(192, 168, 1, 50),
            Ipv4Addr::new(192, 168, 0, 10),
            24
        ));
        assert!(is_same_ipv4_subnet(
            Ipv4Addr::new(10, 10, 5, 1),
            Ipv4Addr::new(10, 10, 99, 200),
            16
        ));
    }

    #[test]
    fn lists_serial_ports_without_crashing() {
        let ports = list_serial_ports();
        for p in &ports {
            assert!(!p.port.is_empty());
        }
    }
}
