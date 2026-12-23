//! Device passwords and key passphrases are encrypted at rest with AES-256-GCM.
//! One random master key lives in the OS keychain (macOS Keychain / Windows
//! Credential Manager), so there is a single access prompt however many devices
//! are saved. Where no keychain is available, values stay as plain text and the
//! UI says so.

use std::sync::Mutex;

use aes_gcm::aead::{Aead, AeadCore, KeyInit, OsRng};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use anyhow::{anyhow, Result};
use base64::{engine::general_purpose::STANDARD as B64, Engine};

const PREFIX: &str = "enc:v1:";

static KEY: Mutex<Option<[u8; 32]>> = Mutex::new(None);

pub fn is_encrypted(value: &str) -> bool {
    value.starts_with(PREFIX)
}

#[cfg(not(test))]
fn load_or_create() -> Result<[u8; 32]> {
    let entry = keyring::Entry::new("com.thinkaerial.nodedeck", "master-key")?;
    match entry.get_password() {
        Ok(stored) => decode_key(&stored),
        Err(keyring::Error::NoEntry) => {
            let key = Aes256Gcm::generate_key(OsRng);
            entry.set_password(&B64.encode(key))?;
            // Read it back: never encrypt with a key that did not persist.
            decode_key(&entry.get_password()?)
        }
        Err(e) => Err(anyhow!("keychain unavailable: {e}")),
    }
}

/// Unit tests must never touch the real keychain.
#[cfg(test)]
fn load_or_create() -> Result<[u8; 32]> {
    decode_key(&B64.encode([7u8; 32]))
}

fn decode_key(stored: &str) -> Result<[u8; 32]> {
    B64.decode(stored)?
        .try_into()
        .map_err(|_| anyhow!("the saved encryption key is damaged"))
}

/// Failures are not cached, so denying the keychain prompt can be retried.
pub fn master_key() -> Result<[u8; 32]> {
    let mut cached = KEY.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(key) = *cached {
        return Ok(key);
    }
    let key = load_or_create()?;
    *cached = Some(key);
    Ok(key)
}

pub fn encrypt(key: &[u8; 32], plain: &str) -> Result<String> {
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key));
    let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
    let mut out = nonce.to_vec();
    out.extend(
        cipher
            .encrypt(&nonce, plain.as_bytes())
            .map_err(|_| anyhow!("encryption failed"))?,
    );
    Ok(format!("{PREFIX}{}", B64.encode(out)))
}

/// Plain (legacy) values pass through unchanged. A value that cannot be
/// decrypted (the keychain entry was deleted or replaced) reads as empty, so the
/// device still lists and the password can simply be typed in again.
pub fn decrypt(key: &[u8; 32], value: &str) -> String {
    let Some(encoded) = value.strip_prefix(PREFIX) else {
        return value.to_string();
    };
    let open = || -> Option<String> {
        let bytes = B64.decode(encoded).ok()?;
        if bytes.len() < 12 {
            return None;
        }
        let (nonce, body) = bytes.split_at(12);
        let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key));
        String::from_utf8(cipher.decrypt(Nonce::from_slice(nonce), body).ok()?).ok()
    };
    open().unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_and_leaves_legacy_plain_text_alone() {
        let key = [1u8; 32];
        let sealed = encrypt(&key, "hunter2").unwrap();
        assert!(is_encrypted(&sealed) && !sealed.contains("hunter2"));
        assert_eq!(decrypt(&key, &sealed), "hunter2");
        assert_eq!(decrypt(&key, "legacy"), "legacy");
        assert_eq!(decrypt(&[2u8; 32], &sealed), "");
    }
}
