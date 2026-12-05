# Changelog

All notable changes to ShunyaDB will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-12-05

Initial public release of ShunyaDB for Windows (`ShunyaDB_0.1.0_x64-setup.exe`, **4.59 MiB**).

### Added
- **Multi-engine support:** Native drivers for **PostgreSQL** (`tokio-postgres`), **MongoDB** (`mongodb`), and **SQLite** (`rusqlite`) with typed `tauri-specta` IPC.
- **Connection manager & secrets:** Local SQLite profile store, Windows Credential Manager (`keyring`) secret storage, URL parsing, server-level database listing, DB color strips, and one-click connection testing.
- **Production safety & audit log:** Rust-enforced read-only default for `prod` connections, per-session write unlock, statement classification (`read`, `write`, `destructive`), destructive confirmation modals, and local audit log.
- **Schema & object management:** Virtualized schema/collection explorer, table structure viewer, and create, rename, drop, and column alteration support (with read-only and confirmation guards).
- **Data grid & JSON inspector:** Virtualized TanStack Table grid with SQL column header sorting, inline cell editing, JSONB inspector, and Compass-style MongoDB document editing.
- **Query workbench:** Lazy-loaded CodeMirror 6 editor with engine-aware defaults, MongoDB collection combobox, query history, saved queries, cancellation, and CSV/JSON export.
- **UI & shortcuts:** Official `shadcn/ui` components, light/dark themes, `Ctrl+K` Command Palette, keyboard shortcuts, and Windows NSIS installer packaging.
