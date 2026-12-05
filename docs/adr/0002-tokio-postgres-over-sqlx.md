# 0002: tokio-postgres over sqlx

- **Status:** Accepted
- **Date:** 2026-12-05

## Context
ShunyaDB is a dynamic database client that connects to arbitrary user-specified PostgreSQL servers and runs ad-hoc user queries, rather than an application querying its own fixed compile-time schema.

## Decision
Use **`tokio-postgres`** directly for the PostgreSQL driver rather than `sqlx`.
- `sqlx` shines for compile-time checked queries against a known schema, which does not apply to a DB GUI running dynamic SQL.
- `tokio-postgres` gives direct control over streaming (`RowStream`), cancellation (`CancelToken`), dynamic type inspection (`pg_catalog` / `Type`), and minimal dependency overhead.

## Consequences
- We implement our own typed column-value decoding and streaming pagination in `crates/driver-postgres`.
- Local app metadata (connection profiles, audit log) still uses `rusqlite` separately.
