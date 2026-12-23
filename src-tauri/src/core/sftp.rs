use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::io::SeekFrom;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use anyhow::{bail, Result};
use russh_sftp::client::SftpSession;
use russh_sftp::protocol::OpenFlags;
use serde::Serialize;
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};

use super::ssh::ConnectionParams;
use super::ssh_pool::SshPool;
use super::transfers::CANCELLED;

#[derive(Debug, Clone, Serialize)]
pub struct SftpEntry {
    pub name: String,
    pub is_dir: bool,
    pub size: Option<u64>,
}

async fn open_sftp(pool: &SshPool, params: &ConnectionParams) -> Result<SftpSession> {
    let channel = pool.open_channel(params).await?;
    channel.request_subsystem(true, "sftp").await?;
    Ok(SftpSession::new(channel.into_stream()).await?)
}

/// Lists a remote directory over SFTP, reusing the device's pooled SSH
/// connection (opens a fresh channel + sftp subsystem, not a fresh TCP+SSH
/// handshake).
pub async fn list_dir(pool: &SshPool, params: &ConnectionParams, path: &str) -> Result<Vec<SftpEntry>> {
    let sftp = open_sftp(pool, params).await?;

    let mut entries = Vec::new();
    for entry in sftp.read_dir(path).await? {
        let name = entry.file_name();
        let mut meta = entry.metadata();
        // Follow symlinks so a linked folder opens as a folder.
        if entry.file_type().is_symlink() {
            if let Ok(target) = sftp.metadata(format!("{}/{name}", path.trim_end_matches('/'))).await {
                meta = target;
            }
        }
        entries.push(SftpEntry { name, is_dir: meta.is_dir(), size: meta.size });
    }

    sftp.close().await.ok();
    Ok(entries)
}

const COPY_CHUNK: usize = 128 * 1024;

/// Resume and cancel controls for one transfer.
#[derive(Default, Clone)]
pub struct TransferControl {
    pub resume: bool,
    pub cancel: Arc<AtomicBool>,
}

impl TransferControl {
    fn check(&self) -> Result<()> {
        if self.cancel.load(Ordering::Relaxed) {
            bail!(CANCELLED);
        }
        Ok(())
    }
}

/// Streams a local file to a remote path in fixed-size chunks, so a multi-GB
/// transfer costs COPY_CHUNK bytes of memory. `on_progress(sent, total)` is
/// called after each chunk. With `resume`, continues from the size already on
/// the device.
pub async fn upload_resumable(
    pool: &SshPool,
    params: &ConnectionParams,
    local_path: &str,
    remote_path: &str,
    control: &TransferControl,
    mut on_progress: impl FnMut(u64, u64) + Send,
) -> Result<()> {
    let sftp = open_sftp(pool, params).await?;

    let mut local = tokio::fs::File::open(local_path).await?;
    let total = local.metadata().await?.len();
    let existing = if control.resume {
        sftp.metadata(remote_path).await.ok().and_then(|m| m.size).filter(|n| *n <= total)
    } else {
        None
    };
    let (mut remote, mut sent) = match existing {
        Some(offset) => {
            let mut remote = sftp.open_with_flags(remote_path, OpenFlags::WRITE).await?;
            remote.seek(SeekFrom::Start(offset)).await?;
            local.seek(SeekFrom::Start(offset)).await?;
            (remote, offset)
        }
        None => (sftp.create(remote_path).await?, 0),
    };

    let mut buf = vec![0u8; COPY_CHUNK];
    loop {
        control.check()?;
        let n = local.read(&mut buf).await?;
        if n == 0 {
            break;
        }
        remote.write_all(&buf[..n]).await?;
        sent += n as u64;
        on_progress(sent, total);
    }
    remote.flush().await?;
    remote.shutdown().await?;
    sftp.close().await.ok();
    Ok(())
}

/// Named after the source, so a resume never splices in a different file.
fn partial_path(local_path: &str, remote_path: &str, total: u64) -> String {
    let mut hasher = DefaultHasher::new();
    (remote_path, total).hash(&mut hasher);
    format!("{local_path}.{:08x}.nodedeck-part", hasher.finish() as u32)
}

/// Streams a remote file to a local path. Data goes to a partial file beside the
/// target and is renamed when complete, so an existing file is never truncated
/// by a failed transfer. The partial file is kept for `resume`.
pub async fn download_resumable(
    pool: &SshPool,
    params: &ConnectionParams,
    remote_path: &str,
    local_path: &str,
    control: &TransferControl,
    mut on_progress: impl FnMut(u64, u64) + Send,
) -> Result<()> {
    let sftp = open_sftp(pool, params).await?;

    let total = sftp.metadata(remote_path).await?.size.unwrap_or(0);
    let mut remote = sftp.open(remote_path).await?;
    let partial = partial_path(local_path, remote_path, total);
    let offset = if control.resume {
        tokio::fs::metadata(&partial).await.map(|m| m.len()).ok().filter(|n| *n <= total).unwrap_or(0)
    } else {
        0
    };
    remote.seek(SeekFrom::Start(offset)).await?;

    let copied: Result<()> = async {
        let mut local = tokio::fs::OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(offset == 0)
            .open(&partial)
            .await?;
        local.seek(SeekFrom::Start(offset)).await?;
        let mut buf = vec![0u8; COPY_CHUNK];
        let mut received = offset;
        loop {
            control.check()?;
            let n = remote.read(&mut buf).await?;
            if n == 0 {
                break;
            }
            local.write_all(&buf[..n]).await?;
            received += n as u64;
            on_progress(received, total);
        }
        local.flush().await?;
        Ok(())
    }
    .await;
    sftp.close().await.ok();

    if let Err(e) = copied {
        // Nothing worth resuming from an empty partial file.
        if tokio::fs::metadata(&partial).await.is_ok_and(|m| m.len() == 0) {
            let _ = tokio::fs::remove_file(&partial).await;
        }
        return Err(e);
    }
    tokio::fs::rename(&partial, local_path).await?;
    Ok(())
}

pub async fn upload_file(
    pool: &SshPool,
    params: &ConnectionParams,
    local_path: &str,
    remote_path: &str,
    on_progress: impl FnMut(u64, u64) + Send,
) -> Result<()> {
    upload_resumable(pool, params, local_path, remote_path, &TransferControl::default(), on_progress).await
}

pub async fn download_file(
    pool: &SshPool,
    params: &ConnectionParams,
    remote_path: &str,
    local_path: &str,
    on_progress: impl FnMut(u64, u64) + Send,
) -> Result<()> {
    download_resumable(pool, params, remote_path, local_path, &TransferControl::default(), on_progress).await
}
