# ShunyaDB Roadmap

> **Rule:** Work on one unchecked phase at a time. Do not build ahead of the active phase. Every phase must pass all quality gates in `AGENTS.md` before its exit criteria are marked complete.

## Phase 0 — Skeleton, Tooling & Local Dev Environment
- [x] Workspace layout: `crates/core`, `crates/driver-postgres`, `crates/driver-mongo`, `src-tauri` (app), and React + TypeScript + Vite + Tailwind + shadcn/ui frontend
- [x] Documentation & ADRs (`ROADMAP.md`, `ARCHITECTURE.md`, `SECURITY.md`, `DESIGN.md`, `DEVELOPMENT.md`, `docs/adr/0000`–`0004`)
- [x] Quality & repo tooling: `Cargo.toml` workspace lints, `rustfmt.toml`, `deny.toml`, `biome.json`, `tsconfig.json`, `justfile`, `lefthook.yml`, `.gitattributes` (LF), `.github/workflows/ci.yml` (`windows-latest`)
- [x] Local Docker Compose (`docker-compose.dev.yml`) with PostgreSQL and MongoDB seed scripts created (optional until Postgres/Mongo driver testing; SQLite used locally for Phase 0/1)
- [x] One typed `tauri-specta` command (`get_app_info`) working end-to-end from Rust to React with unit tests

**Exit criteria:** `just check` passes cleanly, CI workflow is green, and `pnpm tauri dev` opens the window and displays typed `get_app_info` data with zero console or Rust log errors. (`just db-up` is optional until you are ready to test against Docker Postgres/MongoDB.)

---

## Phase 1 — Connections, Secrets & Production Safety
- [x] Local SQLite store (`rusqlite`) for connection profiles (no secrets) and local audit log
- [x] Windows Credential Manager integration via `keyring` for passwords/URIs
- [x] Connection manager UI (create, edit, test connection, delete, environment tag: `dev` / `staging` / `prod`, supporting `SQLite`, `PostgreSQL`, and `MongoDB`)
- [x] **Production safety**:
  - [x] `prod`-tagged connections default to read-only (enforced in Rust, not just UI)
  - [x] Persistent environment signal in UI when connected to `prod` (AWS-inspired top account-color line + top-right read-only corner segment, ADR 0006)
  - [x] Explicit per-session write unlock flow with confirmation
  - [x] Statement classifier (`read`, `write`, `destructive`) in Rust before execution
  - [x] Local audit log recording every executed statement (never secrets or result data)

**Exit criteria:** Users can save, test, and connect to both Docker Postgres and Docker MongoDB; secrets are stored only in Windows Credential Manager; `prod` connections block writes at the Rust layer until explicitly unlocked; audit log records all executed statements.

---

## Phase 2 — Schema Explorer & Driver Read Queries
- [x] `DatabaseDriver` trait & `DriverCapabilities` implemented for SQLite (`rusqlite`), PostgreSQL (`tokio-postgres`), and MongoDB (`mongodb`)
- [x] Virtualized schema/database/table/collection explorer
- [x] Query execution with timeout, cancellation token, and paginated/streamed results
- [x] Distinct result models: relational rows/columns for SQLite & Postgres, BSON/JSON documents for MongoDB

**Exit criteria:** Explorer lists schemas/tables/collections cleanly; queries against 1M+ row Postgres table and nested MongoDB collections paginate/stream without freezing UI and support mid-flight cancellation.

---

## Phase 3 — Data Grid, Document Viewer & Safe Writes
- [x] Virtualized data grid (TanStack Table + TanStack Virtual) handling 100k+ rows smoothly
- [x] Structured JSON/BSON document & JSONB inspector
- [x] Destructive statement confirmation modal (`DROP`, `TRUNCATE`, `DELETE`/`UPDATE` without `WHERE`, Mongo `deleteMany`/`drop`)
- [x] Safe inline cell/document editing (respecting read-only & `prod` unlock state)

**Exit criteria:** Scrolling 100k+ rows stays smooth; destructive statements require explicit confirmation; read-only connections reject writes in Rust.

---

## Phase 4 — Query Editor, History & Export
- [x] Lazy-loaded CodeMirror 6 editor with SQL and MongoDB query modes
- [x] Query history & saved queries stored in local SQLite
- [x] Streaming CSV / JSON export via Tauri dialog plugin

**Exit criteria:** Startup remains under ~1.5 s (editor lazy-loaded); users can author, run, save, and export queries for both engines.

---

## Phase 5 — Polish, Shortcuts, Command Palette & Packaging
- [x] Global command palette (`Ctrl+K`) and full keyboard-first navigation (`Ctrl+N`, `Ctrl+Shift+L`, `Ctrl+Enter`)
- [x] Official `shadcn/ui` component migration, preset `b6FSSY544` with `#333E48` dark background, responsive `Sheet` sidebar, and accessibility polish
- [x] Release profile (`LTO`, `codegen-units = 1`, stripped) and Windows NSIS installer bundling enabled in `tauri.conf.json`

**Exit criteria:** Cold start < 1.5 s, all shortcuts and command palette entries work, release installer builds cleanly on Windows with zero warnings.
