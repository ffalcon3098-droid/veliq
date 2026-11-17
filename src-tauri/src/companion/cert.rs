use axum_server::tls_rustls::RustlsConfig;
use rcgen::{CertificateParams, DnType, KeyPair, SanType};
use sha2::{Digest, Sha256};
use std::fs;
use std::net::IpAddr;
use std::path::Path;
use std::sync::Once;

static CRYPTO_INIT: Once = Once::new();

#[allow(dead_code)]
pub struct CompanionTlsIdentity {
    pub rustls_config: RustlsConfig,
    pub fingerprint_sha256: String,
    pub cert_pem: String,
}

pub fn ensure_ring_crypto_provider() {
    CRYPTO_INIT.call_once(|| {
        let _ = rustls::crypto::ring::default_provider().install_default();
    });
}

/// Generates or reuses a host-local ECDSA TLS certificate with SANs covering `localhost`,
/// `127.0.0.1`, `veliq.local`, and the active LAN IPv4 address.
pub async fn load_or_create_tls_identity(
    app_data_dir: &Path,
    lan_ip: Option<&str>,
) -> Result<CompanionTlsIdentity, String> {
    ensure_ring_crypto_provider();

    let tls_dir = app_data_dir.join("companion_tls");
    fs::create_dir_all(&tls_dir).map_err(|e| format!("Failed to create TLS dir: {e}"))?;

    let cert_path = tls_dir.join("host_cert.pem");
    let key_path = tls_dir.join("host_key.pem");
    let meta_path = tls_dir.join("san_ip.txt");

    let expected_ip = lan_ip.unwrap_or("127.0.0.1");
    let cached_ip = fs::read_to_string(&meta_path).ok().map(|s| s.trim().to_string());
    let need_regen = !cert_path.exists()
        || !key_path.exists()
        || cached_ip.as_deref() != Some(expected_ip);

    let (cert_pem, key_pem, der_bytes) = if !need_regen {
        let cp = fs::read_to_string(&cert_path).map_err(|e| e.to_string())?;
        let kp = fs::read_to_string(&key_path).map_err(|e| e.to_string())?;
        let der = pem_cert_to_der(&cp)?;
        (cp, kp, der)
    } else {
        let mut sans = vec![
            "localhost".to_string(),
            "veliq.local".to_string(),
            "127.0.0.1".to_string(),
        ];
        if let Some(ip) = lan_ip {
            if !ip.is_empty() && !sans.iter().any(|s| s == ip) {
                sans.push(ip.to_string());
            }
        }
        let mut params =
            CertificateParams::new(sans).map_err(|e| format!("Certificate params error: {e}"))?;
        params
            .distinguished_name
            .push(DnType::CommonName, "veliq. Local Companion Host");
        params
            .distinguished_name
            .push(DnType::OrganizationName, "veliq");
        if let Some(ip) = lan_ip.and_then(|s| s.parse::<IpAddr>().ok()) {
            params.subject_alt_names.push(SanType::IpAddress(ip));
        }

        let key_pair = KeyPair::generate().map_err(|e| format!("KeyPair generate error: {e}"))?;
        let cert = params
            .self_signed(&key_pair)
            .map_err(|e| format!("Self-sign cert error: {e}"))?;

        let cp = cert.pem();
        let kp = key_pair.serialize_pem();
        let der = cert.der().to_vec();

        fs::write(&cert_path, &cp).map_err(|e| e.to_string())?;
        fs::write(&key_path, &kp).map_err(|e| e.to_string())?;
        let _ = fs::write(&meta_path, expected_ip);
        (cp, kp, der)
    };

    let fingerprint_sha256 = sha256_colon_hex(&der_bytes);
    let rustls_config =
        RustlsConfig::from_pem(cert_pem.as_bytes().to_vec(), key_pem.as_bytes().to_vec())
            .await
            .map_err(|e| format!("Failed to build RustlsConfig: {e}"))?;

    Ok(CompanionTlsIdentity {
        rustls_config,
        fingerprint_sha256,
        cert_pem,
    })
}

fn pem_cert_to_der(pem_text: &str) -> Result<Vec<u8>, String> {
    use base64::Engine as _;
    let b64: String = pem_text
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with("-----"))
        .collect();
    base64::engine::general_purpose::STANDARD
        .decode(b64)
        .map_err(|e| format!("Invalid cached PEM cert: {e}"))
}

pub fn sha256_colon_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    digest
        .iter()
        .map(|b| format!("{b:02X}"))
        .collect::<Vec<_>>()
        .join(":")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn generates_and_reuses_self_signed_tls_identity() {
        let dir = std::env::temp_dir().join(format!("veliq-tls-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let first = load_or_create_tls_identity(&dir, Some("192.168.1.50"))
            .await
            .unwrap();
        assert!(first.fingerprint_sha256.contains(':'));
        assert!(first.cert_pem.contains("BEGIN CERTIFICATE"));

        let second = load_or_create_tls_identity(&dir, Some("192.168.1.50"))
            .await
            .unwrap();
        assert_eq!(first.fingerprint_sha256, second.fingerprint_sha256);
        let _ = fs::remove_dir_all(&dir);
    }
}
