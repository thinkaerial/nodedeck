use tauri::State;

use crate::core::discovery;
use crate::core::sharing::{self, ShareRecord, ShareRegistry};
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

/// Best-effort LAN URL base (http://<local-ip>:<port>) for constructing share links.
/// This is LAN-reachable only — recipients outside the local network need a
/// tunnel/relay, which is not implemented (see SUGGESTIONS.md / spec section 7).
#[tauri::command]
pub fn share_lan_base_url() -> Option<String> {
    discovery::local_ipv4().map(|ip| format!("http://{ip}:{}", SHARE_SERVER_PORT))
}
