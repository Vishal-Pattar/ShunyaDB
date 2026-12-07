# Changelog

All notable changes to ShunyaDB will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.0] - 2026-12-08

Feature & safety release of ShunyaDB for Windows (`ShunyaDB_0.2.0_x64-setup.exe`, **4.63 MiB**).

### Added
- **Table & collection truncation:** Per-table (`...` → **Truncate**) and database-level batch truncation with checkbox selection, filterable search, live foreign-key dependency inspection (`pg_constraint` / `PRAGMA foreign_key_list`), optional `CASCADE` on PostgreSQL, and type-to-confirm safety.
- **Upfront access mode:** **Access mode** selector (`Read-only (Safe)` vs `Full privileges (Read & Write)`) in the Connection Dialog, enforced in Rust with a session `READ-ONLY` safety banner and explicit unlock flow.
- **Type-to-confirm destructive guards:** Require typing the target table, collection, column, or database name before confirming delete/drop/truncate operations.
- **Deep error diagnostics & Connection Doctor:** Full PostgreSQL `SQLSTATE` / `DETAIL` / `HINT` and MongoDB error extraction, clean `ErrorAlert` UI, and multi-step `diagnose_connection` health checks.
- **Collapsible schema folders:** PostgreSQL schemas (`public`, `pgmq`, etc.) grouped into collapsible virtualized folders with filled folder icons and tree guide lines.
- **Header DB switcher & persistent sidebar:** Switch databases from the connected sidebar header dropdown; resizable sidebar (`270px` min to `30%` max) persisted across restarts.
- **Consistent brand badges & refreshed app icon:** Shared `EngineBadge` colors for `MongoDB`, `PostgreSQL`, and `SQLite`, `Run Query` button label, and rounded-corners app icon.

### Fixed
- `test_connection` now verifies driver authentication and ping instead of raw TCP reachability alone.
- `schemaQuery` cache key now includes the active database so switching databases on the same profile immediately refreshes tables and records.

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
