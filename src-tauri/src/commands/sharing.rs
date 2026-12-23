use tauri::State;

use crate::core::discovery;
use crate::core::sharing::{self, ShareRecord, ShareRegistry};
use crate::core::sftp;
use crate::core::ssh::ConnectionParams;
use crate::core::ssh_pool::SshPool;
use crate::state::AppSession;

pub const SHARE_SERVER_PORT: u16 = 47821;

#[tauri::command]
pub async fn share_create(
    session: State<'_, AppSession>,
    registry: State<'_, ShareRegistry>,
    source_path: String,
    password: Option<String>,
    expires_in_secs: Option<u64>,
    download_limit: Option<u32>,
) -> Result<ShareRecord, String> {
    let owner = session.current_user()?;
    sharing::create_share(&registry, owner, source_path, password, expires_in_secs, download_limit)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn share_list(
    session: State<'_, AppSession>,
    registry: State<'_, ShareRegistry>,
) -> Result<Vec<ShareRecord>, String> {
    Ok(sharing::list_shares(&registry, &session.current_user()?).await)
}

#[tauri::command]
pub async fn share_revoke(
    session: State<'_, AppSession>,
    registry: State<'_, ShareRegistry>,
    id: String,
) -> Result<(), String> {
    let owner = session.current_user()?;
    sharing::revoke_share(&registry, &owner, &id).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn share_delete(
    session: State<'_, AppSession>,
    registry: State<'_, ShareRegistry>,
    id: String,
) -> Result<(), String> {
    sharing::delete_share(&registry, &session.current_user()?, &id).await;
    Ok(())
}

/// Shares a file that lives on a device: copies it here first, so the link keeps
/// working when the device is off. The copy is deleted with the share.
#[tauri::command]
pub async fn share_create_from_device(
    session: State<'_, AppSession>,
    registry: State<'_, ShareRegistry>,
    pool: State<'_, SshPool>,
    params: ConnectionParams,
    remote_path: String,
    password: Option<String>,
    expires_in_secs: Option<u64>,
    download_limit: Option<u32>,
) -> Result<ShareRecord, String> {
    let owner = session.current_user()?;
    let name = std::path::Path::new(&remote_path)
        .file_name()
        .ok_or_else(|| "not a file".to_string())?
        .to_os_string();
    let dir = sharing::staging_dir()
        .map_err(|e| e.to_string())?
        .join(uuid::Uuid::new_v4().to_string());
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let local = dir.join(name);
    let local_path = local.to_string_lossy().into_owned();
    let shared = async {
        sftp::download_file(&pool, &params, &remote_path, &local_path, |_, _| {}).await?;
        sharing::create_share(&registry, owner, local_path.clone(), password, expires_in_secs, download_limit).await
    }
    .await;
    shared.map_err(|e| {
        let _ = std::fs::remove_dir_all(&dir);
        e.to_string()
    })
}

/// Best-effort LAN URL base (http://<local-ip>:<port>) for constructing share links.
/// This is LAN-reachable only — recipients outside the local network need a
/// tunnel/relay, which is not implemented (see SUGGESTIONS.md / spec section 7).
#[tauri::command]
pub fn share_lan_base_url() -> Option<String> {
    discovery::local_ipv4().map(|ip| format!("http://{ip}:{}", SHARE_SERVER_PORT))
}
