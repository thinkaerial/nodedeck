//! Regression tests against a throwaway local `sshd` (key auth, high port,
//! runs as the current user) so SSH/SFTP behaviour is exercised for real.
#![cfg(unix)]

use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::Duration;

use app_lib::core::ssh::{self, ConnectionParams};
use app_lib::core::ssh_pool::SshPool;
use app_lib::core::{discovery, nettools, sftp};

struct Sshd {
    child: Child,
    dir: PathBuf,
    port: u16,
}

impl Drop for Sshd {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

fn keygen(path: &Path) {
    let ok = Command::new("ssh-keygen")
        .args(["-q", "-t", "ed25519", "-N", "", "-f"])
        .arg(path)
        .status()
        .unwrap()
        .success();
    assert!(ok, "ssh-keygen failed");
}

fn free_port() -> u16 {
    std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port()
}

async fn start_sshd() -> Sshd {
    let dir = std::env::temp_dir().join(format!("nodedeck_sshd_{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    keygen(&dir.join("host_key"));
    keygen(&dir.join("client_key"));
    std::fs::copy(dir.join("client_key.pub"), dir.join("authorized_keys")).unwrap();
    let port = free_port();
    let d = dir.display();
    std::fs::write(
        dir.join("sshd_config"),
        format!(
            "Port {port}\nListenAddress 127.0.0.1\nHostKey {d}/host_key\nAuthorizedKeysFile {d}/authorized_keys\n\
             PidFile {d}/sshd.pid\nStrictModes no\nUsePAM no\nPasswordAuthentication no\nSubsystem sftp internal-sftp\n"
        ),
    )
    .unwrap();
    let child = Command::new("/usr/sbin/sshd")
        .args(["-D", "-e", "-f"])
        .arg(dir.join("sshd_config"))
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    std::env::set_var("NODEDECK_CONFIG_DIR", &dir);
    for _ in 0..50 {
        if std::net::TcpStream::connect(("127.0.0.1", port)).is_ok() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    Sshd { child, dir, port }
}

fn params(s: &Sshd) -> ConnectionParams {
    ConnectionParams {
        host: "127.0.0.1".into(),
        port: s.port,
        username: std::env::var("USER").unwrap(),
        password: String::new(),
        private_key_path: Some(s.dir.join("client_key").display().to_string()),
        private_key_passphrase: None,
    }
}

#[tokio::test]
async fn idle_session_survives_longer_than_fifteen_seconds() {
    let server = start_sshd().await;
    let session = ssh::connect(&params(&server)).await.unwrap();
    tokio::time::sleep(Duration::from_secs(20)).await;
    assert!(!session.is_closed(), "idle SSH session was dropped");
}

#[tokio::test]
async fn sftp_round_trip_and_failed_download_keeps_existing_file() {
    let server = start_sshd().await;
    let pool = SshPool::default();
    let p = params(&server);
    let src = server.dir.join("src.bin");
    let remote = server.dir.join("remote.bin");
    let back = server.dir.join("back.bin");
    let data: Vec<u8> = (0..400_000u32).map(|i| (i % 251) as u8).collect();
    std::fs::write(&src, &data).unwrap();

    sftp::upload_file(&pool, &p, src.to_str().unwrap(), remote.to_str().unwrap(), |_, _| {}).await.unwrap();
    sftp::download_file(&pool, &p, remote.to_str().unwrap(), back.to_str().unwrap(), |_, _| {}).await.unwrap();
    assert_eq!(std::fs::read(&back).unwrap(), data);

    let linked = server.dir.join("listing");
    std::fs::create_dir_all(linked.join("real")).unwrap();
    std::os::unix::fs::symlink(linked.join("real"), linked.join("link")).unwrap();
    let entries = sftp::list_dir(&pool, &p, linked.to_str().unwrap()).await.unwrap();
    assert!(entries.iter().any(|e| e.name == "link" && e.is_dir), "symlinked folder not shown as folder");

    // A directory can be stat'ed but not read as a file, so this fails midway.
    let dir_as_file = server.dir.to_str().unwrap();
    assert!(sftp::download_file(&pool, &p, dir_as_file, back.to_str().unwrap(), |_, _| {}).await.is_err());
    assert_eq!(std::fs::read(&back).unwrap(), data, "failed download clobbered the existing file");
}

#[tokio::test]
async fn network_tools_return_their_output() {
    let ping = nettools::ping("127.0.0.1").await.unwrap();
    assert!(ping.stdout.contains("127.0.0.1"), "ping output not captured");
}

#[tokio::test]
async fn network_tools_reject_option_injection() {
    assert!(nettools::ping("-f").await.is_err());
}

#[tokio::test]
async fn a_refused_port_is_not_reported_as_open() {
    let closed = free_port();
    assert!(!discovery::port_open("127.0.0.1".parse().unwrap(), closed).await);
}

#[tokio::test]
async fn share_asks_for_password_keeps_filename_and_enforces_limit() {
    use app_lib::core::{share_server, sharing};
    let dir = std::env::temp_dir().join(format!("nodedeck_share_{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let file = dir.join("flight log.txt");
    std::fs::write(&file, b"hello").unwrap();

    let registry = sharing::new_registry();
    let record = sharing::create_share(&registry, "alice".into(), file.display().to_string(), Some("pw".into()), None, Some(1))
        .await
        .unwrap();
    assert!(sharing::list_shares(&registry, "bob").await.is_empty());

    let port = free_port();
    tokio::spawn(share_server::run(registry.clone(), port));
    tokio::time::sleep(Duration::from_millis(300)).await;
    let url = format!("http://127.0.0.1:{port}/s/{}", record.token);
    let client = reqwest::Client::new();

    let prompt = client.get(&url).send().await.unwrap();
    assert_eq!(prompt.status(), 401);
    assert!(prompt.text().await.unwrap().contains("<form method=post>"));

    let ok = client
        .post(&url)
        .header("content-type", "application/x-www-form-urlencoded")
        .body("password=pw")
        .send()
        .await
        .unwrap();
    assert_eq!(ok.status(), 200);
    let disposition = ok.headers()["content-disposition"].to_str().unwrap().to_string();
    assert!(disposition.contains("flight log.txt"), "{disposition}");
    assert_eq!(ok.text().await.unwrap(), "hello");

    assert_eq!(client.get(format!("{url}?password=pw")).send().await.unwrap().status(), 410);
    std::fs::remove_dir_all(&dir).ok();
}
