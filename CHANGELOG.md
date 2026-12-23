# nodedeck Changelog

Last updated: 2026-12-24 00:50 IST

## 2026-12-24 00:50 IST: Pi reachability check, changelog pushed

- Checked the local network for the Pi on 2026-12-23: only the router accepted SSH. The real-device test is still not done.
- Fixed a heading broken by the previous changelog edit.
- Committed and pushed the changelog (owner asked); CI skipped as no code changed.

## 2026-12-23 21:47 IST: cleanup

- Moved the two pre-upgrade backup folders in the home folder to the Trash (owner asked). They contain plain-text device passwords until the Trash is emptied.

## 2026-12-23 21:31 IST: macOS CI job rerun

- CI run 51291985088: Windows passed; the macOS job was cancelled because GitHub assigned no runner (third time; annotation cites macOS arm64 capacity). No code was run on macOS in CI.
- Reran the failed job. Result pending.
- 2026-12-23 21:40 IST: rerun succeeded. CI run 51291985088 (commit 39072c0) is green on macOS and Windows.

## 2026-12-23 14:26 IST: v0.2.0 released on GitHub

- Published https://github.com/thinkaerial/nodedeck/releases/tag/v0.2.0 from commit 04863e2 (owner asked).
- macOS .dmg built locally (ad-hoc signed, local paths stripped) because the CI macOS runner was never assigned (twice); Windows .exe/.msi from CI run 51281621949, which passed.
- Not done before release: hands-on test with a real Pi, serial device or Touch ID. The released .dmg was not install-tested from a download.

## 2026-12-23 13:29 IST: v0.2.0, remaining features

### Added
- Device passwords and key passphrases encrypted (AES-256-GCM, one master key in the OS keychain); existing rows migrate on first load. Plain-text fallback when no keychain exists. Export files remain plain text.
- Change password, delete account. Shares persist across restarts (share passwords now stored as Argon2 hashes). Share a file that lives on a device.
- Pause/resume/retry transfers, drag and drop between Files panes. SSH agent authentication (macOS/Linux). Task targeting by group or tag. Service enabled-at-boot state. Check for updates.
- Frontend tests (Vitest); frontend and Rust tests in CI.

### Changed / Removed
- Layout fits the 1024x680 minimum window. `npm audit fix` cleared 4 findings. Unused plaintext keychain commands removed. Native drag-drop disabled so HTML5 drag and drop works.

### Tests
- Rust 36 unit + 9 integration (sshd, ssh-agent, resume, persisted shares), frontend 21: all passed. Build and lint clean; 4 clippy style warnings.
- Installed app launches. Main process about 113 MB and 0.1% CPU idle over 90 s (WebKit helpers about 50 MB more).
- The app exited once during a resource sample, no crash report, cause unknown; relaunched and stayed up.

### Open
- Not verified by hand: native UI, keychain prompt, drag and drop, Touch ID, serial, real Pi. Windows only via CI. Needs owner: code-signing certificates, relay for sharing outside the LAN, GitHub release.

## 2026-12-23 13:09 IST: v0.2.0, bug-fix and completion pass, installed on the owner's Mac

### Fixed
- SSH sessions (terminal, long commands) were dropped after 15 s of silence; now keepalives.
- Ping, DNS, ARP and traceroute showed blank output (output not captured); targets starting with "-" are rejected.
- Scanner reported a refused port 22 as "SSH open"; results sorted numerically.
- Failed or interrupted downloads truncated the existing local file; upload errors were swallowed.
- Terminal/serial corrupted multi-byte characters split between reads.
- Public shares: filename lost, password shares unusable (now a password form), download limit race, visible to other accounts.
- Device saves could silently fail across accounts; restart-service task allowed shell syntax; task downloads from several devices overwrote one file; interrupted task runs stayed "running".
- Symlinked folders (local and remote) listed as files.
- UI: folder navigation in Files, terminal sessions survive tab switches, rename applying to the wrong device, reboot reporting false success, and other items from the frontend review.

### Added
- Full device editing (alias, type, group, tags, host, port, auth), group assign/delete, delete task, delete share, Serial in the sidebar, Kill/Start/Restart/Stop for processes and services, command-palette keys, persisted theme.

### Changed / Removed
- Locking now hides the app instead of unmounting it: SSH sessions and polling continue while locked.
- Removed controls that did nothing (some Settings cards, Split, role card, device Share button).
- App renamed "NodeDeck" in /Applications; version 0.2.0; data folder permissions 0700.

### Files
- `src/`, `src-tauri/src/`, `src-tauri/tests/regressions.rs` (new), examples, Tauri config and permissions.

### Tests
- `cargo test`: 32 unit + 6 integration (local sshd, share server) passed. `npm run build`, `npm run lint` clean. 2 minor clippy style warnings.
- Mock-backend smoke test in Chrome: 18 routes render without errors; remove confirmation and ping-on-Enter work.
- Installed app launches and its share server answers. Native window not clicked through; nothing tested against a real Pi, serial device or Touch ID.

### Open
- Not committed. Device passwords still plaintext in SQLite; shares not persisted across restarts; no change-password/delete-account; no frontend tests; Windows unverified.
- Backup of previous app and data: `~/nodedeck-backup-20261223-1247`.

## 2026-11-20 23:49 IST: Email routing rule documented

- 2026-11-20 23:49 IST: Email routing rule (support@, sales@, rohit@) documented in this project's docs. Docs only, no code change.
