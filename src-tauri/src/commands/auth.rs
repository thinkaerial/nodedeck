use tauri::State;

use crate::core::sharing::{self, ShareRegistry};
use crate::core::{auth, biometric, db};
use crate::core::ssh_pool::SshPool;
use crate::state::{AppSession, PtyInput, PtyRegistry, SerialInput, SerialRegistry};

#[tauri::command]
pub fn auth_account_exists() -> bool {
    auth::account_exists()
}

#[tauri::command]
pub fn auth_list_usernames() -> Vec<String> {
    auth::list_usernames()
}

#[tauri::command]
pub fn auth_create_account(
    session: State<'_, AppSession>,
    username: String,
    password: String,
) -> Result<(), String> {
    let username = username.trim().to_string();
    auth::create_account(&username, &password).map_err(|e| e.to_string())?;
    *session.0.lock().unwrap() = Some(username);
    Ok(())
}

#[tauri::command]
pub fn auth_verify_password(
    session: State<'_, AppSession>,
    username: String,
    password: String,
) -> Result<bool, String> {
    let username = username.trim().to_string();
    let ok = auth::verify_password(&username, &password).map_err(|e| e.to_string())?;
    if ok {
        *session.0.lock().unwrap() = Some(username);
    }
    Ok(ok)
}

#[tauri::command]
pub fn auth_current_user(session: State<'_, AppSession>) -> Option<String> {
    session.0.lock().unwrap().clone()
}

#[tauri::command]
pub async fn auth_logout(
    session: State<'_, AppSession>,
    pool: State<'_, SshPool>,
    ptys: State<'_, PtyRegistry>,
    serials: State<'_, SerialRegistry>,
) -> Result<(), String> {
    *session.0.lock().unwrap() = None;
    for (_, handle) in ptys.0.lock().unwrap().drain() {
        let _ = handle.input_tx.send(PtyInput::Close);
    }
    for (_, handle) in serials.0.lock().unwrap().drain() {
        let _ = handle.input_tx.send(SerialInput::Close);
    }
    pool.clear().await;
    Ok(())
}

#[tauri::command]
pub fn auth_biometric_available() -> bool {
    biometric::is_available()
}

/// Touch ID stands in for "you are this Mac's owner" rather than
/// differentiating between accounts biometrically — the frontend picks
/// which saved username to unlock as, Touch ID replaces typing that
/// username's password.
#[tauri::command]
pub async fn auth_biometric_unlock(
    session: State<'_, AppSession>,
    username: String,
    reason: String,
) -> Result<bool, String> {
    let ok = biometric::authenticate(reason).await.map_err(|e| e.to_string())?;
    if ok && auth::list_usernames().contains(&username) {
        *session.0.lock().unwrap() = Some(username);
        Ok(true)
    } else {
        Ok(false)
    }
}

#[tauri::command]
pub fn auth_change_password(
    session: State<'_, AppSession>,
    current_password: String,
    new_password: String,
) -> Result<(), String> {
    let user = session.current_user()?;
    auth::change_password(&user, &current_password, &new_password).map_err(|e| e.to_string())?;
    db::log_audit(&user, &user, "password_changed", None);
    Ok(())
}

#[tauri::command]
pub async fn auth_delete_account(
    session: State<'_, AppSession>,
    pool: State<'_, SshPool>,
    ptys: State<'_, PtyRegistry>,
    serials: State<'_, SerialRegistry>,
    shares: State<'_, ShareRegistry>,
    password: String,
) -> Result<(), String> {
    let user = session.current_user()?;
    if !auth::verify_password(&user, &password).map_err(|e| e.to_string())? {
        return Err("password is incorrect".to_string());
    }
    sharing::delete_owner(&shares, &user).await;
    db::delete_owner_data(&user).map_err(|e| e.to_string())?;
    auth::delete_account(&user).map_err(|e| e.to_string())?;
    auth_logout(session, pool, ptys, serials).await
}
