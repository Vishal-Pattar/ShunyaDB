# 0004: Engine-Specific Result Models Behind a Shared Driver Trait

- **Status:** Accepted
- **Date:** 2026-12-05

## Context
ShunyaDB supports both relational (PostgreSQL) and document (MongoDB) databases. Flattening MongoDB BSON documents into fake SQL rows loses nested structure, mixed types, and arrays.

## Decision
Define a shared async `DatabaseDriver` trait and `DriverCapabilities` descriptor in `crates/core`, while keeping query inputs and result models engine-native (relational `RowPage` vs. `DocumentPage`).

## Consequences
- Connection lifecycle, timeouts, cancellation, read-only enforcement, and error mapping are shared across engines.
- The UI renders a virtualized table for relational results and a structured document/tree viewer for MongoDB results based on `DriverCapabilities`.
