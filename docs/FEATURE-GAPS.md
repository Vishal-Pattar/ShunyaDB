# Feature Gap Audit — ShunyaDB vs. Modern DB Clients

_Audited 2026-12-16 against the codebase (35 Tauri commands, drivers, frontend) and
DBeaver / Beekeeper Studio / TablePlus / DataGrip / MongoDB Compass feature sets._

## Already present (baseline strengths)

- Connections: URL import, SSL modes, environment tags + DB colors, test/diagnose dialogs
- Production safety in Rust: prod read-only default, statement classifier, audit log, keyring secrets
- Virtualized schema explorer + data grid, inline cell editing, JSON/BSON inspector
- Query workbench: history + saved queries tabs, import/export query *files*, cancellation, timeouts
- Object management: create/rename/drop/truncate (with dependency inspection), column add/rename/drop
- MongoDB Compass parity: list/E-JSON/table views, filter builder + MQL, bulk update/delete,
  insert modes, schema analysis, aggregation builder, explain summary, index CRUD
- Command palette, keyboard shortcuts, light/dark themes, settings persistence

## P0 — Table-stakes gaps (Phase 7)

1. **MySQL/MariaDB engine** — *implemented (`crates/driver-mysql` + Docker service; live Docker verification pending).*
2. **SSH tunneling** — *implemented (`crates/ssh-tunnel`, password & private-key auth; known-hosts verification follow-up).*
3. **Data import** — CSV/JSON/XLSX → table/collection with column mapping (only query-file import exists).
4. **Full-result streamed export** — `export_query_result` currently writes only the current
   page; formats limited to CSV/JSON (add XLSX, SQL dump, Markdown, copy-as-INSERT/TSV).
5. **SQL table filter/sort UI** — `TableDataView` is paging-only; Mongo has a builder, SQL doesn't.
6. **Grid row operations** — add/delete rows, multi-row select/copy/delete; grid edits existing cells only.
7. **Honest sorting + column controls** — grid sort is client-side on the current page only;
   no column filter/hide/reorder/resize/pin; no clickable foreign keys.
8. **Staged edits** — cell edits save immediately; competitors stage changes for review before applying.
9. **Persistent sessions** — drivers open a new connection per query, so transactions, temp
   tables, `SET` variables, and prepared statements are impossible. Architectural prerequisite.
10. **Multi-statement scripts** — PG driver uses the extended protocol (single statement) over the
    whole editor buffer; no run-selection / run-current-statement.
11. **Schema-aware autocomplete** — CodeMirror keyword completion only (`@codemirror/lint` unused);
    no live table/column suggestions.
12. **SQL formatter** — none in the editor workbench.
13. **ER diagram** — no schema visualization from foreign keys (read-only view first).
14. **SQL EXPLAIN ANALYZE viewer** — only Mongo has an Explain tab; PG plans are manual typing.
15. **Complete table structure view** — no indexes/constraints/FKs tabs, no DDL preview, no
    column type/default/nullability editing (alter = add/rename/drop only), no table stats.
16. **Backup/restore** — pg_dump/mongodump/SQLite file copy (Beekeeper/DBeaver baseline).
17. **Session restore** — settings persist, but open tabs/queries are lost on restart.

## P1 — Professional parity (Phase 8)

- Schema compare + sync (diff → DDL) and data compare; data transfer between connections
- Global metadata search + full-text data search across tables
- Result charts and grid pivot/group-by
- Visual query builder for SQL; aggregation stage snippets/autocomplete + export-to-language
- Mongo leftovers: shell-syntax filter/insert parsing, `skip` query option, import file,
  export-full-collection, schema histograms, explain plan tree, virtualized document list
- Connection folders/groups, duplicate connection, pinned/recent connections and objects
- Query history search/filter/clear and per-connection scoping
- SQL deep-paging fix: push `LIMIT/OFFSET` into SQL (driver currently streams and discards
  skipped rows) and surface total row counts for SQL results
- SQL index management UI (create/drop), view/FK management

## P2 — Differentiators (Phase 9)

- AI SQL assistant / MCP server over the typed command surface
- Mock data generation
- Alternative grid views: JSON/tree/form per row, chart view, GIS map view
- Saved-query folders + git sync; team/cloud workspaces with encrypted sync
- Task scheduler for recurring exports/backups
- Plugins (formatters/linters via CodeMirror ecosystem), SQLite extension loading, editor vim mode
- More engines/cloud discovery: Redis, SQL Server, DuckDB, Atlas/RDS browsing
- Platforms: macOS/Linux builds, auto-updater, code signing (currently Windows NSIS only)
- Editor comfort: font-size setting, system-theme follow

## Correctness flags found during audit

- Grid sorting is page-local and can mislead (not database order)
- Export is page-scoped despite roadmap wording about streaming export
- New-connection-per-query adds latency to every execution and blocks transactions
