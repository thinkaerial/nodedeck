use std::collections::HashMap;
use std::ops::{Deref, DerefMut};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use tokio::sync::Mutex;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShareAccessEntry {
    pub at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShareRecord {
    pub id: String,
    #[serde(skip)]
    pub owner: String,
    pub file_name: String,
    #[serde(skip)]
    pub source_path: PathBuf,
    pub token: String,
    /// Argon2 hash; the share password itself is never stored.
    #[serde(skip)]
    pub password_hash: Option<String>,
    pub password_protected: bool,
    pub expires_at: Option<u64>,
    pub download_limit: Option<u32>,
    pub download_count: u32,
    pub revoked: bool,
    pub created_at: u64,
    pub access_log: Vec<ShareAccessEntry>,
}

/// On-disk form, which keeps the fields the UI is never sent.
#[derive(Serialize, Deserialize)]
struct Stored {
    owner: String,
    source_path: PathBuf,
    password_hash: Option<String>,
    record: ShareRecord,
}

#[derive(Default)]
pub struct Shares {
    map: HashMap<String, ShareRecord>,
    /// `None` keeps the registry in memory only (tests and examples).
    file: Option<PathBuf>,
}

impl Deref for Shares {
    type Target = HashMap<String, ShareRecord>;
    fn deref(&self) -> &Self::Target {
        &self.map
    }
}

impl DerefMut for Shares {
    fn deref_mut(&mut self) -> &mut Self::Target {
        &mut self.map
    }
}

impl Shares {
    pub fn save(&self) {
        let Some(file) = &self.file else { return };
        let stored: Vec<Stored> = self
            .map
            .values()
            .map(|r| Stored {
                owner: r.owner.clone(),
                source_path: r.source_path.clone(),
                password_hash: r.password_hash.clone(),
                record: r.clone(),
            })
            .collect();
        let result = serde_json::to_vec(&stored)
            .map_err(std::io::Error::other)
            .and_then(|bytes| {
                let temp = file.with_extension("tmp");
                std::fs::write(&temp, bytes)?;
                std::fs::rename(&temp, file)
            });
        if let Err(e) = result {
            log::warn!("could not save shares: {e}");
        }
    }
}

pub type ShareRegistry = Arc<Mutex<Shares>>;

pub fn new_registry() -> ShareRegistry {
    Arc::new(Mutex::new(Shares::default()))
}

/// A registry backed by `file`, restoring whatever it already holds.
pub fn load_registry(file: PathBuf) -> ShareRegistry {
    let map = std::fs::read(&file)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Vec<Stored>>(&bytes).ok())
        .unwrap_or_default()
        .into_iter()
        .map(|s| {
            let record = ShareRecord {
                owner: s.owner,
                source_path: s.source_path,
                password_hash: s.password_hash,
                ..s.record
            };
            (record.token.clone(), record)
        })
        .collect();
    Arc::new(Mutex::new(Shares { map, file: Some(file) }))
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs()
}

/// Copies of device files made for sharing live here and are removed with the share.
pub fn staging_dir() -> Result<PathBuf> {
    let base = match std::env::var("NODEDECK_CONFIG_DIR") {
        Ok(dir) => PathBuf::from(dir),
        Err(_) => dirs::config_dir().context("no config directory")?.join("nodedeck"),
    };
    Ok(base.join("shared"))
}

fn discard_staged(record: &ShareRecord) {
    let Ok(staging) = staging_dir() else { return };
    if record.source_path.starts_with(&staging) {
        let _ = std::fs::remove_file(&record.source_path);
        if let Some(parent) = record.source_path.parent() {
            let _ = std::fs::remove_dir(parent);
        }
    }
}

pub async fn create_share(
    registry: &ShareRegistry,
    owner: String,
    source_path: String,
    password: Option<String>,
    expires_in_secs: Option<u64>,
    download_limit: Option<u32>,
) -> Result<ShareRecord> {
    let path = PathBuf::from(super::ssh::expand_tilde(&source_path));
    // An empty box means "no password", not a share protected by "".
    let password_hash = password
        .filter(|p| !p.is_empty())
        .map(|p| super::auth::hash_password(&p))
        .transpose()?;
    let metadata = std::fs::metadata(&path)?;
    if !metadata.is_file() {
        bail!("not a file: {source_path}");
    }
    let file_name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| source_path.clone());

    let record = ShareRecord {
        id: Uuid::new_v4().to_string(),
        owner,
        file_name,
        source_path: path,
        token: Uuid::new_v4().simple().to_string(),
        password_protected: password_hash.is_some(),
        password_hash,
        expires_at: expires_in_secs.map(|s| now() + s),
        download_limit,
        download_count: 0,
        revoked: false,
        created_at: now(),
        access_log: Vec::new(),
    };

    let mut guard = registry.lock().await;
    guard.insert(record.token.clone(), record.clone());
    guard.save();
    Ok(record)
}

pub async fn list_shares(registry: &ShareRegistry, owner: &str) -> Vec<ShareRecord> {
    let mut list: Vec<ShareRecord> =
        registry.lock().await.values().filter(|r| r.owner == owner).cloned().collect();
    list.sort_by_key(|r| std::cmp::Reverse(r.created_at));
    list
}

pub async fn revoke_share(registry: &ShareRegistry, owner: &str, id: &str) -> Result<()> {
    let mut guard = registry.lock().await;
    let Some(record) = guard.values_mut().find(|r| r.id == id && r.owner == owner) else {
        bail!("share not found");
    };
    record.revoked = true;
    discard_staged(record);
    guard.save();
    Ok(())
}

async fn remove_where(registry: &ShareRegistry, doomed: impl Fn(&ShareRecord) -> bool) {
    let mut guard = registry.lock().await;
    guard.retain(|_, r| {
        let remove = doomed(r);
        if remove {
            discard_staged(r);
        }
        !remove
    });
    guard.save();
}

pub async fn delete_share(registry: &ShareRegistry, owner: &str, id: &str) {
    remove_where(registry, |r| r.id == id && r.owner == owner).await;
}

pub async fn delete_owner(registry: &ShareRegistry, owner: &str) {
    remove_where(registry, |r| r.owner == owner).await;
}
