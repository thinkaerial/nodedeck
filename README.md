# NodeDeck

[![Build](https://github.com/thinkaerial/nodedeck/actions/workflows/build.yml/badge.svg)](https://github.com/thinkaerial/nodedeck/actions/workflows/build.yml)
[![Latest release](https://img.shields.io/github/v/release/thinkaerial/nodedeck)](https://github.com/thinkaerial/nodedeck/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

A cross-platform desktop app for managing fleets of Raspberry Pi–class **companion computers** — the onboard Linux boards on drones and robots that run your flight/vision/telemetry stack alongside the flight controller. Built with [Tauri](https://tauri.app/) (Rust) + React/TypeScript.

**Who it's for**: drone and robotics builders, research labs, and hobbyists who are managing more than a couple of Raspberry Pi–class boards over SSH and are tired of juggling a terminal window, WinSCP/Cyberduck, and a spreadsheet of IPs for each one. If you SSH into a companion computer more than once a week, this is for you.

Discover devices on your network, connect over SSH, browse and transfer files, watch live system stats, tail logs, run fleet-wide tasks, and manage USB-serial consoles — all from one app, with everything stored locally on your machine.

The network scanner, SSH terminal, and SFTP file transfer aren't drone-specific either — they work against any SSH-reachable Linux box on your LAN, so NodeDeck is equally usable as a general-purpose network device finder / SSH client / file-transfer tool even if you've never touched a drone.

**New here?** [USER_GUIDE.md](USER_GUIDE.md) walks through installing and using NodeDeck step by step, no prior experience assumed.

![NodeDeck demo](docs/screenshots/demo.gif)

## Screenshots

| | |
|---|---|
| ![Dashboard](docs/screenshots/01-dashboard.png) | ![Devices](docs/screenshots/02-devices.png) |
| Dashboard — fleet health at a glance | Devices — inventory, status, tags |
| ![Device overview](docs/screenshots/03-device-overview.png) | ![Terminal](docs/screenshots/04-terminal.png) |
| Live CPU/RAM/temp for a device | Real interactive SSH terminal |
| ![Network scanner](docs/screenshots/05-network-scanner.png) | ![Security](docs/screenshots/07-security.png) |
| Network scanner — find real devices on your LAN | Credentials & Security — host-key trust, saved logins |

## Features

- **Network discovery** — scans your LAN for real devices (TCP probe + ARP cross-reference, not just a ping sweep), auto-detects your current CIDR
- **SSH terminal** — real interactive PTY sessions with quick-command shortcuts
- **SFTP file browser** — browse and transfer files between your machine and a device, with progress
- **Live system monitor** — CPU load, RAM, disk, temperature, uptime, polled continuously
- **Processes & services** — inspect and manage what's running on a device
- **Log tailing** — live `journalctl`/`dmesg` streaming over SSH
- **USB serial console** — talk to a board over serial with configurable baud/parity/flow control
- **Fleet task engine** — run a typed operation (run command, restart service, collect diagnostics, etc.) across many devices at once, with per-device status and retry
- **Device groups, bulk import/export, audit log**
- **Multi-user accounts** — separate local accounts, each with its own fully isolated device list and history
- **SSH host-key verification** (trust-on-first-use, like OpenSSH), and Touch ID unlock on macOS

Everything is local — no server, no account, no sync. Device inventory lives in an embedded SQLite database in your OS's app-data directory, with passwords encrypted using a key from your system keychain; nothing leaves your machine except the SSH/SFTP traffic you initiate to your own devices.

## Status

This is an early-stage project, actively being built out. Not everything is finished or hardened yet — known gaps include Windows being largely untested by hand, no code signing yet, and share links working only on your local network. Contributions and bug reports very welcome.

## Getting started

**Just want to run it?** Grab the latest installer for your platform from [Releases](https://github.com/thinkaerial/nodedeck/releases/latest) — no build tools needed. See [USER_GUIDE.md](USER_GUIDE.md) for install/first-use steps.

**Building from source:**

Requirements: [Node.js](https://nodejs.org/) 20+, [Rust](https://rustup.rs/) (stable), and the platform prerequisites for [Tauri](https://tauri.app/start/prerequisites/).

```bash
npm install
npm run tauri dev     # run in development mode
npm run tauri build   # produce a release build for your platform
```

Windows and macOS builds are also produced by CI on push to `main` — see `.github/workflows/build.yml`.

## Tech stack

- **Frontend**: React, TypeScript, Tailwind CSS, Zustand
- **Backend**: Rust, Tauri 2, [`russh`](https://github.com/Eugeny/russh) (SSH/SFTP), `rusqlite` (embedded SQLite), `serialport`, `mdns-sd`

## Contributing

Issues and pull requests are welcome. The codebase is a fairly standard Tauri app — React/TypeScript in `src/`, Rust in `src-tauri/src/` (`core/` for the actual logic, `commands/` for the thin Tauri IPC layer). See [USER_GUIDE.md](USER_GUIDE.md#modifying-the-app) for how to make and test a change.

## License

MIT — see [LICENSE](LICENSE).
