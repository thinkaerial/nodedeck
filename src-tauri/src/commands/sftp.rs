use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use crate::core::sftp::{self, SftpEntry, TransferControl};
use crate::core::transfers::TransferRegistry;
use crate::core::ssh::ConnectionParams;
use crate::core::ssh_pool::SshPool;

/// Read-only directory listing, reusing the device's pooled connection.
#[tauri::command]
pub async fn sftp_list_dir(
    pool: State<'_, SshPool>,
    params: ConnectionParams,
    path: String,
) -> Result<Vec<SftpEntry>, String> {
    sftp::list_dir(&pool, &params, &path).await.map_err(|e| e.to_string())
}

#[derive(Clone, Serialize)]
struct TransferProgressPayload<'a> {
    transfer_id: &'a str,
    sent: u64,
    total: u64,
}

#[tauri::command]
pub async fn sftp_upload(
    app: AppHandle,
    pool: State<'_, SshPool>,
    transfers: State<'_, TransferRegistry>,
    params: ConnectionParams,
    local_path: String,
    remote_path: String,
    transfer_id: String,
    resume: bool,
) -> Result<(), String> {
    let control = TransferControl { resume, cancel: transfers.start(&transfer_id) };
    let result = sftp::upload_resumable(&pool, &params, &local_path, &remote_path, &control, |sent, total| {
        let _ = app.emit(
            "transfer:progress",
            TransferProgressPayload { transfer_id: &transfer_id, sent, total },
        );
    })
    .await
    .map_err(|e| e.to_string());
    transfers.finish(&transfer_id);
    result
}

#[tauri::command]
pub async fn sftp_download(
    app: AppHandle,
    pool: State<'_, SshPool>,
    transfers: State<'_, TransferRegistry>,
    params: ConnectionParams,
    remote_path: String,
    local_path: String,
    transfer_id: String,
    resume: bool,
) -> Result<(), String> {
    let control = TransferControl { resume, cancel: transfers.start(&transfer_id) };
    let result = sftp::download_resumable(&pool, &params, &remote_path, &local_path, &control, |sent, total| {
        let _ = app.emit(
            "transfer:progress",
            TransferProgressPayload { transfer_id: &transfer_id, sent, total },
        );
    })
    .await
    .map_err(|e| e.to_string());
    transfers.finish(&transfer_id);
    result
}

#[tauri::command]
pub fn transfer_cancel(transfers: State<'_, TransferRegistry>, transfer_id: String) {
    transfers.cancel(&transfer_id);
}
