<div align="center">
  <img src="src-tauri/icons/icon.png" alt="ShunyaDB" width="96" height="96" />
  <h1>ShunyaDB</h1>
  <p>A fast, lightweight desktop database client for PostgreSQL, MySQL, MongoDB, and SQLite with built-in production safety.</p>

  <p>
    <a href="https://github.com/Vishal-Pattar/ShunyaDB/releases"><img src="https://img.shields.io/github/v/release/Vishal-Pattar/ShunyaDB?style=flat-square&color=f59e0b" alt="Latest release" /></a>
    <img src="https://img.shields.io/badge/platform-Windows-0078D6?style=flat-square" alt="Windows" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2ea043?style=flat-square" alt="MIT License" /></a>
  </p>

  <p>
    <a href="#download--install">Download</a> &middot;
    <a href="#highlights">Highlights</a> &middot;
    <a href="#architecture">Architecture</a> &middot;
    <a href="#quick-start">Quick Start</a> &middot;
    <a href="#configuration">Configuration</a> &middot;
    <a href="#documentation">Docs</a>
  </p>
</div>

---

## Highlights

- **Engine-native data models:** Relational rows and typed cells for **PostgreSQL**, **MySQL / MariaDB**, and **SQLite**, alongside native BSON/JSON documents for **MongoDB** — documents are never flattened into synthetic SQL rows.
- **Backend-enforced production safety:** Connections tagged `prod` default to read-only in the Rust layer, display a persistent top state line and corner tag, and require an explicit per-session unlock for writes.
- **Pre-execution guardrails & audit trail:** Statements are classified as `read`, `write`, or `destructive` before execution. Destructive operations (`DROP`, `TRUNCATE`, `DELETE`/`UPDATE` without `WHERE`, MongoDB `deleteMany`/`drop`) require confirmation with type-to-confirm target guards. Every executed statement is written to a local audit log without secrets or result payloads.
- **OS-native credential storage:** Passwords, connection URIs, and SSH secrets are stored exclusively in **Windows Credential Manager** and never written to SQLite, config files, logs, or IPC responses.
- **SSH tunneling:** Built-in SSH tunnel support (password and private-key authentication) for TCP connections to PostgreSQL, MySQL, and MongoDB using loopback forwards.
- **High-density virtualized workbench:** Paginated queries with timeouts and cancellation, virtualized schema explorer and data grids, inline cell editing, table/collection truncation with foreign-key inspection, and deep error diagnostics with a Connection Doctor health check.
- **MongoDB collection workspace:** List, E-JSON, and Table views, filter builder and raw MQL bar, bulk updates/deletes, index CRUD, schema sampling, aggregation pipeline builder, and `executionStats` explain summary cards.
- **Ready out of the box:** Includes a bundled sample SQLite database (auto-seeded on first run) so you can explore queries and tables immediately.

## Architecture

```mermaid
flowchart TB
  UI["React Workbench (Virtualized Grids, Editor, Dialogs)"]
  IPC["Typed IPC Boundary (tauri-specta bindings)"]
  App["App Service Layer (Safety Guards, Audit Log, SQLite Store, Keyring)"]
  Tunnel["SSH Tunnel Forwarder"]
  PG["PostgreSQL Driver"]
  MY["MySQL / MariaDB Driver"]
  MG["MongoDB Driver"]
  SQ["SQLite Driver"]
  Core["Core Crate (DatabaseDriver Trait, Capabilities, Error Model)"]

  UI <--> IPC <--> App
  App --> Tunnel
  Tunnel --> PG
  Tunnel --> MY
  Tunnel --> MG
  App --> PG
  App --> MY
  App --> MG
  App --> SQ
  PG --> Core
  MY --> Core
  MG --> Core
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the crate breakdown, driver trait design, and error contract.

## Download & Install

1. Download the latest `ShunyaDB_<version>_x64-setup.exe` installer from the [Releases](https://github.com/Vishal-Pattar/ShunyaDB/releases) page.
2. Run the installer and launch **ShunyaDB**.
3. Requires Windows 10/11 with the Microsoft Edge WebView2 Runtime (pre-installed on modern Windows).

## Quick Start

See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for Windows build prerequisites (Rust MSVC toolchain, VS Build Tools C++ workload, Node.js 24, `pnpm`, and optional Docker Desktop).

```powershell
cp .env.example .env
pnpm install
just db-up
just dev
```

Run quality gates or build the Windows NSIS installer locally:

```powershell
just check
just build
```

## Configuration

Local development services in `docker-compose.dev.yml` read the variables below from `.env` (copy `.env.example` for safe local defaults):

| Variable | Default | Service |
| --- | --- | --- |
| `POSTGRES_USER` | `shunya` | PostgreSQL 17 username |
| `POSTGRES_PASSWORD` | `shunya_dev_password` | PostgreSQL 17 password |
| `POSTGRES_DB` | `shunyadb_dev` | PostgreSQL 17 database |
| `POSTGRES_PORT` | `5432` | PostgreSQL host port (`127.0.0.1`) |
| `MYSQL_ROOT_PASSWORD` | `shunya_dev_password` | MySQL 8.4 root password |
| `MYSQL_USER` | `shunya` | MySQL 8.4 application user |
| `MYSQL_PASSWORD` | `shunya_dev_password` | MySQL 8.4 application password |
| `MYSQL_DB` | `shunyadb_dev` | MySQL 8.4 database |
| `MYSQL_PORT` | `3306` | MySQL host port (`127.0.0.1`) |
| `MONGO_INITDB_ROOT_USERNAME` | `shunya` | MongoDB 8 root username |
| `MONGO_INITDB_ROOT_PASSWORD` | `shunya_dev_password` | MongoDB 8 root password |
| `MONGO_DB` | `shunyadb_dev` | MongoDB 8 database |
| `MONGO_PORT` | `27017` | MongoDB host port (`127.0.0.1`) |

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+K` | Open Command Palette |
| `Ctrl+Enter` | Execute query / operation |
| `Ctrl+N` | New query tab |
| `Ctrl+Shift+L` | Toggle Audit Log |
| `Ctrl+Shift+T` | Toggle Light / Dark theme |
| `Ctrl+,` | Open Settings |

<details>
<summary>Command Reference (<code>just</code> &amp; <code>pnpm</code>)</summary>

| Command | Purpose |
| --- | --- |
| `just dev` | Start desktop app in development mode |
| `just check` | Run all Rust and frontend quality gates |
| `just fmt` | Format Rust (`rustfmt`) and frontend (`biome`) files |
| `just fmt-check` | Check formatting without modifying files |
| `just rust-check` | Run `cargo clippy -D warnings` and Rust tests |
| `just frontend-check` | Run `typecheck`, `lint`, and `test` |
| `just lint` | Run Clippy, TypeScript check, and Biome |
| `just test` | Run Rust and frontend test suites |
| `just audit` | Run `cargo-deny` and `cargo-audit` if installed |
| `just db-up` | Start PostgreSQL, MySQL, and MongoDB dev containers |
| `just db-reset` | Wipe dev volumes, restart containers, and re-seed |
| `just build` | Build the release Windows NSIS installer |
| `pnpm typecheck` | Run `tsc --noEmit` |
| `pnpm lint` | Run `biome check .` |
| `pnpm test` | Run `vitest run` |

</details>

## Documentation

- [CONTRIBUTING.md](CONTRIBUTING.md) — Contributor setup, conventions, and PR checklist
- [SECURITY.md](SECURITY.md) — Vulnerability reporting policy and supported versions
- [CHANGELOG.md](CHANGELOG.md) — Release history and installer sizes
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Crate layout, driver trait, IPC, and error model
- [docs/SECURITY.md](docs/SECURITY.md) — Threat model, credential storage, and production safety
- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) — Windows setup and troubleshooting log
- [docs/DESIGN.md](docs/DESIGN.md) — Design tokens, typography, and environment signaling
- [docs/RELEASING.md](docs/RELEASING.md) — Versioning and local release process
- [docs/ROADMAP.md](docs/ROADMAP.md) — Phased delivery roadmap
- [docs/FEATURE-GAPS.md](docs/FEATURE-GAPS.md) — Feature gap audit against peer database clients
- [AGENTS.md](AGENTS.md) — Engineering guardrails and quality gates

## License

Released under the [MIT License](LICENSE).
