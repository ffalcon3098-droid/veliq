use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Security::Credentials::{
    CredDeleteW, CredFree, CredReadW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE,
    CRED_TYPE_GENERIC,
};

fn target_name(key: &str) -> Vec<u16> {
    format!("WindowsDock:{key}\0").encode_utf16().collect()
}

pub fn store_secret(key: &str, secret: &str) -> Result<(), String> {
    let mut target = target_name(key);
    let mut user: Vec<u16> = "WindowsDockUser\0".encode_utf16().collect();
    let secret_bytes = secret.as_bytes();

    let mut cred = CREDENTIALW::default();
    cred.Type = CRED_TYPE_GENERIC;
    cred.TargetName = PWSTR(target.as_mut_ptr());
    cred.CredentialBlobSize = secret_bytes.len() as u32;
    cred.CredentialBlob = secret_bytes.as_ptr() as *mut u8;
    cred.Persist = CRED_PERSIST_LOCAL_MACHINE;
    cred.UserName = PWSTR(user.as_mut_ptr());

    // SAFETY: `cred` points to valid stack-allocated buffers for the duration of `CredWriteW`.
    unsafe {
        CredWriteW(&cred, 0).map_err(|e| format!("Failed to store credential: {e}"))?;
    }
    Ok(())
}

pub fn read_secret(key: &str) -> Option<String> {
    let target = target_name(key);
    let mut pcred: *mut CREDENTIALW = std::ptr::null_mut();

    // SAFETY: `CredReadW` allocates `*mut CREDENTIALW`, which is freed via `CredFree`.
    unsafe {
        if CredReadW(PCWSTR(target.as_ptr()), CRED_TYPE_GENERIC, 0, &mut pcred).is_err() {
            return None;
        }
        if pcred.is_null() {
            return None;
        }
        let cred = &*pcred;
        let len = cred.CredentialBlobSize as usize;
        let result = if !cred.CredentialBlob.is_null() && len > 0 {
            let slice = std::slice::from_raw_parts(cred.CredentialBlob, len);
            String::from_utf8(slice.to_vec()).ok()
        } else {
            None
        };
        CredFree(pcred as *const _);
        result
    }
}

pub fn delete_secret(key: &str) -> Result<(), String> {
    let target = target_name(key);
    // SAFETY: `CredDeleteW` removes the named generic credential if present.
    unsafe {
        let _ = CredDeleteW(PCWSTR(target.as_ptr()), CRED_TYPE_GENERIC, 0);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn credential_roundtrip_works_on_windows() {
        let key = "test-unit-secret";
        store_secret(key, "tok_12345").expect("store_secret failed");
        let read_back = read_secret(key);
        assert_eq!(read_back.as_deref(), Some("tok_12345"));
        let _ = delete_secret(key);
        assert_eq!(read_secret(key), None);
    }
}
