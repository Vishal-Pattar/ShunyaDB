# ShunyaDB Security & Threat Model

## Core Principles
1. **Least privilege by default**: No shell execution, no arbitrary filesystem access, and no remote scripts or external network content in the WebView.
2. **Defense in depth**: Read-only mode and production safety are enforced in the **Rust layer**, never solely in the React UI.
3. **Zero secret leakage**: Credentials never touch SQLite, config files, logs, IPC payloads, or crash output.

## Production Connection Safety
- Connections tagged `prod` default to **read-only** when opened.
- The Rust execution layer rejects `write` and `destructive` statements on read-only connections before any query reaches a driver.
- Switching a `prod` connection to writable requires an explicit **per-session unlock** with user confirmation. The UI keeps a persistent, non-dismissible signal: an AWS-inspired account-color line across the top of the window (emerald = read-only/safe, glowing red only when prod writes are unlocked) plus a flush top-right corner tag in the same color labeled with the access state (ADR 0006).
- Destructive statements (`DROP`, `TRUNCATE`, `DELETE` or `UPDATE` without `WHERE`, Mongo `deleteMany` or `drop`) always require explicit confirmation.
- **Recommended DB practice**: When connecting to production databases, prefer a dedicated **read-only database user** at the database server level in addition to ShunyaDB's client-side guardrails.

## Credential Storage
- Passwords, connection URIs with embedded credentials, and tokens are stored exclusively in **Windows Credential Manager** via the `keyring` crate.
- SQLite stores only non-sensitive metadata (connection name, host, port, database name, environment tag, SSL mode).

## Tauri Capabilities & CSP
- `src-tauri/capabilities/default.json` grants only the minimum required core permissions. Any new plugin or permission requires a written justification.
- `tauri.conf.json` enforces a strict Content Security Policy (`default-src 'self'`, no remote scripts, no `eval`).
- File exports and imports use the Tauri dialog plugin only (user-selected paths).

## Logging & Audit Trail
- Application logs use `tracing` and must scrub passwords, tokens, and query result payloads.
- Every executed statement is recorded in a local SQLite audit log (`timestamp`, `connection_id`, `environment`, `classification`, `statement_preview`, `status`) — **never** secrets and **never** result data.
