# ShunyaDB Architecture

## Overview
ShunyaDB is a local-first Windows desktop client built on **Tauri 2** (Rust backend) and **React + TypeScript + Vite** (WebView2 frontend).

```text
+-------------------------------------------------------------------+
|  React UI (Vite + Tailwind + shadcn/ui + TanStack Table/Virtual)  |
|  - State: TanStack Query (server/IPC), Zustand (UI)               |
|  - Generated IPC client: src/bindings.ts (via tauri-specta)       |
+---------------------------------+---------------------------------+
                                  | Tauri IPC (typed commands + events)
+---------------------------------v---------------------------------+
|  src-tauri (shunyadb-app)                                         |
|  - Thin Tauri commands: validate input, call services, map errors |
|  - Production safety guard, statement classifier, audit logger    |
|  - Local SQLite metadata & Windows Credential Manager (keyring)   |
+----------------+---------------------------------+----------------+
                 |                                 |
+----------------v----------------+ +--------------v----------------+
|  crates/driver-postgres         | |  crates/driver-mongo          |
|  - tokio-postgres               | |  - official mongodb crate     |
|  - Relational row/column model  | |  - Native BSON/document model |
+----------------+----------------+ +--------------+----------------+
                 |                                 |
                 +----------------+----------------+
                                  |
                 +----------------v----------------+
                 |  crates/core                    |
                 |  - DatabaseDriver trait         |
                 |  - DriverCapabilities           |
                 |  - AppError / ErrorPayload      |
                 |  - Shared domain & safety types |
                 +---------------------------------+
```

## Crate Layout
| Crate | Path | Responsibility |
|---|---|---|
| `shunyadb-core` | `crates/core` | Domain types, `DatabaseDriver` trait, `DriverCapabilities`, `AppError` / `ErrorPayload`, statement classification |
| `shunyadb-driver-postgres` | `crates/driver-postgres` | PostgreSQL driver using `tokio-postgres` |
| `shunyadb-driver-mongo` | `crates/driver-mongo` | MongoDB driver using the official `mongodb` crate |
| `shunyadb-app` | `src-tauri` | Tauri 2 binary, thin IPC commands, `tauri-specta` bindings export, SQLite & `keyring` integration |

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
