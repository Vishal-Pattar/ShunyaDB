# Changelog

All notable changes to ShunyaDB will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Phase 0 repository skeleton, documentation, ADRs, tooling, CI workflow, and typed `tauri-specta` IPC.
- Phase 1 connection manager, Windows Credential Manager (`keyring`) secrets, local `SQLite` store, and Rust-enforced production safety & audit log.
- Phase 2 schema/collection explorer and paginated, cancellable drivers for `SQLite`, `PostgreSQL`, and `MongoDB`.
- Phase 3 virtualized TanStack Table data grid, structured JSON/BSON inspector, safe inline cell editing, and destructive statement confirmation modal.
- Phase 4 lazy-loaded CodeMirror 6 editor, query history & saved queries, and CSV/JSON export via Tauri dialog.
- Phase 5 official `shadcn/ui` components + `b6FSSY544` theme (`#333E48` dark background), `Ctrl+K` Command Palette, keyboard shortcuts, responsive `Sheet` sidebar, and Windows NSIS bundling.
