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

---

## Phase 6 — MongoDB Compass Parity
- [x] Compass-style collection view with sub-tabs: **Documents / Indexes / Schema / Aggregation / Explain Plan**
- [x] Documents tab: filter builder (field/operator/value rows) + raw MQL mode, sort/projection/limit options, document count, pagination, Table ⇄ JSON views, inspect/edit/clone/delete documents (delete confirmed)
- [x] Collection header stats (document count, storage size, index count) via `collStats`
- [x] Indexes tab: list with keys/unique/size/accesses, create index, drop index (confirmation)
- [x] Schema tab: sampled field analysis (presence %, type distribution, min/max, nested paths)
- [x] Aggregation tab: stage builder ($match/$group/$sort/$project/$limit/$skip/$count/$unwind/$addFields) + raw pipeline mode, read-only output
- [x] Explain tab: `executionStats` plan viewer for find + sort/projection
- [x] Driver operations parity: `find` with sort/projection, `findOne`, `aggregate`, `countDocuments`, `distinct`, `insertMany`, `updateOne`, `updateMany` (envelope payloads); query workbench operation selector + payload hints
- [x] Compass CrudToolbar anatomy: query bar (MQL default, Reset, outdated-results warning), Add data / Bulk update / Bulk delete / Export menus, documents-per-page + `start–end of total` + refresh + prev/next, Output Options (expand/collapse all documents), List/E-JSON/Table view switcher (List default), top collection tabs, hover-only document actions, per-field right-click menu (copy value, copy field & value, add/remove from query, open URL), shell-syntax copying
- [x] Insert document modes: JSON/EJSON (object or array) + field-by-field editor; schema analysis with type-distribution bars, sample values and refresh; multi-key index creation; Explain summary cards (winning plan, index used, docs/keys examined)
- [x] Create database (with first collection, capped options) + drop database (type-name confirmation); capped options on create collection

**Exit criteria:** All of the above work against Docker MongoDB with read-only/prod enforcement in Rust (destructive ops confirmed), frontend gates pass, and Rust unit tests cover the new payload parsers.

---

## Phase 7 — Daily-Driver Essentials

_Sourced from `docs/FEATURE-GAPS.md` (full audit). Items are implemented in the order listed._

- [x] MySQL/MariaDB driver (new `driver-mysql` crate: schema browse, describe, execute with pagination, cell update, create/rename/drop/truncate tables, column alter) + Docker service — implemented; live Docker verification pending (`just db-up`, connect `127.0.0.1:3306` db `shunyadb_dev`)
- [x] SSH tunneling for TCP connections (Postgres/MySQL/Mongo) with key/password auth — shared `ssh-tunnel` crate, per-operation loopback forwards, secrets in Credential Manager; host-key verification is accept-and-log in v1 (known-hosts follow-up). Live verification pending an SSH jump host (Docker not available in the dev environment used)
- [ ] Persistent per-connection sessions (pooling) so transactions/temp objects work
- [ ] Multi-statement script execution + run selection/current statement in the editor
- [ ] Server-side sort/filter for SQL table view; grid add/delete rows, multi-row copy/delete, copy cell/row
- [ ] Streamed full-result export (CSV/JSON/XLSX/SQL) instead of current-page export
- [ ] Data import wizard (CSV/JSON → table/collection with column mapping)
- [ ] Session restore: reopen previous tabs/queries on startup
- [x] Bundled sample SQLite database (users/products/orders/order_items/support_tickets + view) auto-seeded on first run with a ready-made connection profile, plus a "Load sample database" action in the empty state

**Exit criteria:** MySQL works end-to-end against Docker (browse/query/edit), tunnels connect to a jump-hosted server, scripts with multiple statements run, exports stream full results, all quality gates pass.

---

## Phase 8 — Schema & Query Tooling

- [ ] ER diagram (read-only, from foreign keys, PNG/SVG export)
- [ ] SQL indexes/constraints/FKs in structure view + column type/default editing + DDL preview + table stats
- [ ] PostgreSQL EXPLAIN ANALYZE viewer (plan tree + summary cards, like Mongo Explain)
- [ ] Schema-aware autocomplete (live table/column names) + SQL formatter button
- [ ] Schema compare/sync and data transfer between connections
- [ ] Global metadata + data search
- [ ] Result charts / pivot in grid; Mongo leftovers (shell-syntax parsing, skip option, import, export-to-language, histograms)

**Exit criteria:** Schema design and comparison workflows match DBeaver Community baseline; gates pass.

---

## Phase 9 — Differentiators

- [ ] AI SQL assistant / MCP server over the typed command surface
- [ ] Mock data generation; GIS map view; JSON/tree/form grid views
- [ ] Task scheduler for recurring exports/backups
- [ ] Saved-query folders + git sync; encrypted cloud workspace sync
- [ ] More engines (DuckDB, Redis, SQL Server) and cloud discovery (Atlas/RDS)
- [ ] macOS/Linux builds, auto-update, code signing
- [ ] Editor comfort: font-size setting, system theme, vim mode

**Exit criteria:** Differentiators shipped behind settings; gates pass per feature.
