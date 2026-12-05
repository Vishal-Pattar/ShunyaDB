---
name: add-driver-feature
description: >-
  Checklist for adding a capability or operation to PostgreSQL and MongoDB drivers
  in ShunyaDB while preserving native result models and safety guarantees.
---

# Add Driver Feature

1. **Check `docs/ROADMAP.md`**: Confirm the feature belongs to the active phase.
2. **Update `crates/core`**:
   - Add capability flags to `DriverCapabilities` and methods to `DatabaseDriver` if needed.
   - Keep relational (`RowPage`) and document (`DocumentPage`) result models distinct.
   - Ensure timeouts and `CancellationToken` are accepted on every async operation.
3. **Implement in `crates/driver-postgres` and `crates/driver-mongo`**:
   - Enforce read-only / statement classification guards in Rust before execution.
   - Map driver-specific errors to `AppError` without leaking credentials.
4. **Test against Docker DBs**:
   - Add unit tests in the driver crate and integration tests against `docker-compose.dev.yml`.
   - Run `just check`.
