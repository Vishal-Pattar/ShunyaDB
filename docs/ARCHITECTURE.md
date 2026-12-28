# ShunyaDB Architecture

## Overview
ShunyaDB is a local-first Windows desktop client built on **Tauri 2** (Rust backend) and **React + TypeScript + Vite** (WebView2 frontend).

```mermaid
flowchart TB
  UI["React UI (TanStack Query, Zustand, Table + Virtual, CodeMirror 6)"]
  IPC["Tauri IPC (src/bindings.ts via tauri-specta)"]
  App["src-tauri (shunyadb-app: thin commands, safety guard, audit log, SQLite, keyring)"]
  SQLite["src-tauri/src/sqlite_driver.rs (rusqlite, bundled sample DB)"]
  SSH["crates/ssh-tunnel (loopback port forwarding)"]
  PG["crates/driver-postgres (tokio-postgres)"]
  MY["crates/driver-mysql (MySQL / MariaDB)"]
  MG["crates/driver-mongo (official mongodb crate)"]
  Core["crates/core (DatabaseDriver trait, DriverCapabilities, AppError, safety)"]

  UI <--> IPC <--> App
  App --> SQLite
  App --> SSH
  SSH --> PG
  SSH --> MY
  SSH --> MG
  App --> PG
  App --> MY
  App --> MG
  PG --> Core
  MY --> Core
  MG --> Core
```

## Crate Layout
| Crate | Path | Responsibility |
|---|---|---|
| `shunyadb-core` | `crates/core` | Domain types, `DatabaseDriver` trait, `DriverCapabilities`, `AppError` / `ErrorPayload`, diagnostics, statement classification |
| `shunyadb-driver-postgres` | `crates/driver-postgres` | PostgreSQL driver using `tokio-postgres` |
| `shunyadb-driver-mysql` | `crates/driver-mysql` | MySQL / MariaDB driver |
| `shunyadb-driver-mongo` | `crates/driver-mongo` | MongoDB driver using the official `mongodb` crate |
| `shunyadb-ssh-tunnel` | `crates/ssh-tunnel` | Shared SSH tunnel forwarder (password and private-key auth) for TCP database connections |
| `shunyadb-app` | `src-tauri` | Tauri 2 binary, thin IPC commands, SQLite driver (`sqlite_driver.rs`), `tauri-specta` bindings export, local SQLite metadata & `keyring` integration |

## Driver Trait & Capability Flags
- Each database engine implements `DatabaseDriver` in `crates/core` while preserving its own native query and result model (relational tables/rows vs. BSON/JSON documents). Documents are **never** flattened into fake SQL rows.
- `DriverCapabilities` declares what an engine supports (e.g., `sql_queries`, `document_queries`, `schemas`, `transactions`, `explain_plan`) so the UI adapts without engine-specific hacks.

## IPC & Streaming Flow
- All IPC types are generated from Rust via `tauri-specta` into `src/bindings.ts`. Duplicate hand-written TypeScript types for Rust structs are forbidden.
- Every query runs on the Tokio runtime with a configurable timeout and a `CancellationToken`.
- Large result sets are paginated or streamed over bounded channels; full result sets are never buffered unboundedly in memory or sent in one massive IPC payload.

## Error Model
- Each crate defines typed errors with `thiserror`.
- At the Tauri command boundary, errors map to `ErrorPayload { code: ErrorCode, message: String, retryable: bool }`.
- Raw driver errors, stack traces, and connection secrets are logged internally with `tracing` (redacted) and **never** forwarded to the UI.
