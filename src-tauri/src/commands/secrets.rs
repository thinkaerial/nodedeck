use serde::Serialize;

use crate::core::secrets;

#[derive(Serialize)]
pub struct SecretsStatus {
    pub encrypted: bool,
    pub detail: String,
}

#[tauri::command]
pub fn secrets_status() -> SecretsStatus {
    match secrets::master_key() {
        Ok(_) => SecretsStatus {
            encrypted: true,
            detail: "Device passwords are encrypted (AES-256-GCM) with a key held in your system keychain.".into(),
        },
        Err(e) => SecretsStatus {
            encrypted: false,
            detail: format!("No system keychain available, so new passwords are stored as plain text ({e})."),
        },
    }
}
