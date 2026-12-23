# nodedeck Changelog

Last updated: 2026-12-23 13:09 IST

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
