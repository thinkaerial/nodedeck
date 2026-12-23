use std::collections::HashMap;
use std::net::{Ipv4Addr, SocketAddr, UdpSocket};
use std::time::Duration;

use anyhow::{bail, Result};
use futures::stream::{self, StreamExt};
use serde::Serialize;
use tokio::net::TcpStream;
use tokio::process::Command;

#[derive(Debug, Clone, Serialize)]
pub struct DiscoveredDevice {
    pub ip: String,
    pub mac: Option<String>,
    pub vendor: Option<String>,
    pub ssh_open: bool,
    pub latency_ms: Option<u64>,
}

/// Best-effort local primary IPv4, used to pre-fill a sensible default CIDR.
/// Opens a UDP "connection" (no packets sent for a plain connect+local_addr)
/// to a public address purely to ask the OS which local interface would be used.
pub fn local_ipv4() -> Option<Ipv4Addr> {
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("8.8.8.8:80").ok()?;
    match socket.local_addr().ok()?.ip() {
        std::net::IpAddr::V4(v4) => Some(v4),
        _ => None,
    }
}

pub fn default_cidr() -> Option<String> {
    let ip = local_ipv4()?;
    let octets = ip.octets();
    Some(format!("{}.{}.{}.0/24", octets[0], octets[1], octets[2]))
}

fn parse_cidr(cidr: &str) -> Result<(u32, u8)> {
    let (base, prefix) = cidr.split_once('/').unwrap_or((cidr, "24"));
    let base: Ipv4Addr = base.parse()?;
    let prefix: u8 = prefix.parse()?;
    if prefix > 32 {
        bail!("invalid CIDR prefix /{prefix}");
    }
    if prefix < 22 {
        bail!("CIDR range too large — use /22 or smaller (max ~1000 hosts)");
    }
    Ok((u32::from(base), prefix))
}

/// Very small OUI prefix table for vendors relevant to this product
/// (companion computers), not a full IEEE OUI database.
fn vendor_for_mac(mac: &str) -> Option<&'static str> {
    let prefix = mac.to_lowercase().get(0..8)?.to_string();
    let table: &[(&str, &str)] = &[
        ("b8:27:eb", "Raspberry Pi Foundation"),
        ("dc:a6:32", "Raspberry Pi Trading Ltd"),
        ("e4:5f:01", "Raspberry Pi Trading Ltd"),
        ("28:cd:c1", "Raspberry Pi Trading Ltd"),
        ("d8:3a:dd", "Raspberry Pi Trading Ltd"),
        ("00:04:4b", "NVIDIA"),
        ("48:b0:2d", "NVIDIA"),
    ];
    table
        .iter()
        .find(|(p, _)| *p == prefix)
        .map(|(_, vendor)| *vendor)
}

/// macOS `arp -a` drops leading zeros from each octet ("d4:43:e:66:39:4f");
/// pad them back so vendor prefix matching works.
fn normalize_mac(mac: &str) -> String {
    mac.split(':')
        .map(|o| format!("{:0>2}", o))
        .collect::<Vec<_>>()
        .join(":")
}

async fn read_arp_table() -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Ok(output) = Command::new("arp").arg("-a").output().await else {
        return map;
    };
    let text = String::from_utf8_lossy(&output.stdout);
    for line in text.lines() {
        // macOS/Linux format: "? (192.168.1.1) at aa:bb:cc:dd:ee:ff on en0 ..."
        if let (Some(ip_start), Some(ip_end)) = (line.find('('), line.find(')')) {
            let ip = line[ip_start + 1..ip_end].to_string();
            if let Some(at_pos) = line.find(" at ") {
                let rest = &line[at_pos + 4..];
                if let Some(mac) = rest.split_whitespace().next() {
                    if mac.contains(':') {
                        map.insert(ip, normalize_mac(mac));
                    }
                }
            }
        }
    }
    map
}

pub async fn scan(cidr: &str) -> Result<Vec<DiscoveredDevice>> {
    let (base, prefix) = parse_cidr(cidr)?;
    let host_bits = 32 - prefix as u32;
    let count = 1u32 << host_bits;
    let network = base & (!0u32 << host_bits);

    let ips: Vec<Ipv4Addr> = (1..count.saturating_sub(1))
        .map(|i| Ipv4Addr::from(network + i))
        .collect();

    log::info!(
        "discovery::scan cidr={cidr} network={} host_count={}",
        Ipv4Addr::from(network),
        ips.len()
    );

    let probes = stream::iter(ips.into_iter().map(|ip| async move {
        let start = std::time::Instant::now();
        let ssh_probe = port_open(ip, 22);
        let ssh_alive = tcp_probe(ip, 22);
        let alive_probe = any_port_reachable(ip);
        let (ssh_open, ssh_answered, alive) = tokio::join!(ssh_probe, ssh_alive, alive_probe);
        (ip, ssh_open, ssh_answered || alive, start.elapsed().as_millis() as u64)
    }))
    .buffer_unordered(256)
    .collect::<Vec<_>>()
    .await;

    let reachable_count = probes.iter().filter(|(_, ssh, alive, _)| *ssh || *alive).count();
    log::info!("discovery::scan complete: {reachable_count}/{} hosts reachable", probes.len());

    let arp = read_arp_table().await;
    if arp.is_empty() && reachable_count > 0 {
        bail!(
            "Hosts answered but the ARP table is unreadable — macOS is blocking this app's \
             local network access. Allow NodeDeck in System Settings → Privacy & Security → \
             Local Network, then scan again."
        );
    }

    // A resolved MAC is required, not just optional metadata: some networks
    // (this one included — campus/managed networks with a security
    // appliance on the gateway) auto-accept TCP connects to addresses
    // nobody's using, which made every unassigned IP falsely show up as
    // "reachable". A real device on the LAN always has an ARP reply; `arp -a`
    // marks unanswered addresses "(incomplete)", which read_arp_table
    // already excludes — so no MAC here means no real device answered,
    // regardless of what the TCP probe claimed.
    let mut devices: Vec<DiscoveredDevice> = probes
        .into_iter()
        .filter(|(_, ssh_open, alive, _)| *ssh_open || *alive)
        .filter_map(|(ip, ssh_open, _, latency)| {
            let ip_str = ip.to_string();
            let mac = arp.get(&ip_str).cloned()?;
            let vendor = vendor_for_mac(&mac).map(|s| s.to_string());
            Some(DiscoveredDevice {
                ip: ip_str,
                mac: Some(mac),
                vendor,
                ssh_open,
                latency_ms: Some(latency),
            })
        })
        .collect();

    devices.sort_by_key(|d| d.ip.parse::<Ipv4Addr>().ok());
    Ok(devices)
}

async fn tcp_probe(ip: Ipv4Addr, port: u16) -> bool {
    let addr = SocketAddr::from((ip, port));
    // A refused connection (fast RST) still proves the host is up and
    // answering on the wire — only a real timeout means "no response".
    tokio::time::timeout(Duration::from_millis(800), TcpStream::connect(addr))
        .await
        .is_ok()
}

/// General liveness check (any device, not just SSH) — races TCP connect
/// attempts against several ports common enough that most live hosts will
/// answer (open or actively refused) on at least one of them. Deliberately
/// not ICMP ping: spawning a `ping` subprocess per host is the dominant
/// cost of a full /24 sweep, and plenty of OSes (Windows, by default) drop
/// ICMP echo anyway, which would make ping-based liveness unreliable too.
async fn any_port_reachable(ip: Ipv4Addr) -> bool {
    const PORTS: [u16; 6] = [80, 443, 445, 139, 62078, 7000];
    let mut probes = futures::stream::iter(PORTS.into_iter().map(move |port| async move { tcp_probe(ip, port).await }))
        .buffer_unordered(PORTS.len());
    while let Some(reachable) = probes.next().await {
        if reachable {
            return true;
        }
    }
    false
}

/// True only when the port actually accepts a connection.
pub async fn port_open(ip: Ipv4Addr, port: u16) -> bool {
    let addr = SocketAddr::from((ip, port));
    matches!(
        tokio::time::timeout(Duration::from_millis(800), TcpStream::connect(addr)).await,
        Ok(Ok(_))
    )
}
