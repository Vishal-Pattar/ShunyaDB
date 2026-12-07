<div align="center">
  <img src="src-tauri/icons/icon.png" alt="ShunyaDB Logo" width="96" height="96" />
  <h1>ShunyaDB</h1>
  <p><strong>A fast, lightweight Windows desktop client for PostgreSQL, MongoDB, and SQLite.</strong></p>
  <p>Built with Tauri 2 (Rust), React, TypeScript, Tailwind CSS, and shadcn/ui.</p>

  <p>
    <a href="https://github.com/Vishal-Pattar/ShunyaDB/releases"><img src="https://img.shields.io/badge/version-0.2.0-f59e0b" alt="Version 0.2.0" /></a>
    <img src="https://img.shields.io/badge/platform-Windows-0078D6" alt="Windows" />
    <img src="https://img.shields.io/badge/license-MIT-green" alt="MIT License" />
  </p>
</div>

---

## Features

- **Native Speed & Low Footprint:** Tauri 2 + WebView2 with paginated/streamed queries and virtualized data grids (`@tanstack/react-table` + `@tanstack/react-virtual`).
- **Engine-Native Data Models:** Relational rows and typed cells for **PostgreSQL** (`tokio-postgres`) and **SQLite** (`rusqlite`), plus native BSON/JSON documents for **MongoDB** (`mongodb`)—never flattened into fake SQL rows.
- **Production Safety First:**
  - `prod`-tagged connections default to **read-only**, enforced in the Rust backend.
  - Persistent environment color banner + explicit per-session write unlock flow.
  - Pre-execution statement classification (`read`, `write`, `destructive`) with confirmation dialogs for `DROP`, `TRUNCATE`, `DELETE`/`UPDATE` without `WHERE`, and MongoDB `deleteMany`/`drop`.
  - Local SQLite audit log of executed statements (never storing secrets or result data).
- **OS-Native Secret Storage:** Passwords and connection URIs are stored exclusively in **Windows Credential Manager** via `keyring`.
- **Interactive Workbench:**
  - Server-level database discovery, DB color strips, and one-click connection testing.
  - SQL column header sorting, inline cell editing, and JSON/JSONB inspector.
  - Compass-style MongoDB JSON document inspector (add, rename, retype, remove fields) and searchable collection combobox.
  - Create, rename, drop, and alter tables, collections, and columns.
  - Lazy-loaded CodeMirror 6 editor, query history, saved queries, CSV/JSON export, and `Ctrl+K` Command Palette.

## Download & Install (Windows)

1. Download the latest `ShunyaDB_<version>_x64-setup.exe` installer from the [Releases](https://github.com/Vishal-Pattar/ShunyaDB/releases) page.
2. Run the installer and launch **ShunyaDB**.
3. Requires Windows 10/11 with Microsoft Edge WebView2 Runtime (pre-installed on modern Windows).

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+K` | Open Command Palette |
| `Ctrl+Enter` | Execute query / operation |
| `Ctrl+N` | New query tab |
| `Ctrl+Shift+L` | Toggle Audit Log |
| `Ctrl+Shift+T` | Toggle Light / Dark theme |
| `Ctrl+,` | Open Settings |

## Build From Source

See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for Windows prerequisites (Rust MSVC, VS Build Tools C++, Node 24, `pnpm`, Docker Desktop).

```powershell
cp .env.example .env
pnpm install
just db-up
just dev
```

To run all quality gates or build the release installer locally:

```powershell
just check
just build
```

## Documentation

- [AGENTS.md](AGENTS.md) — Engineering rules and quality gates
- [CONTRIBUTING.md](CONTRIBUTING.md) — Contributor workflow and PR checklist
- [CHANGELOG.md](CHANGELOG.md) — Release history
- [docs/RELEASING.md](docs/RELEASING.md) — Versioning, hotfixes, and shipping updates
- [docs/ROADMAP.md](docs/ROADMAP.md) — Phased delivery roadmap
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Crate layout, driver trait, IPC, error model
- [docs/SECURITY.md](docs/SECURITY.md) — Threat model and production safety
- [docs/DESIGN.md](docs/DESIGN.md) — Visual tokens, typography, environment cues
- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) — Windows setup and troubleshooting log

## License

[MIT](LICENSE)
