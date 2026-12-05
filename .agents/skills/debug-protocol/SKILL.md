---
name: debug-protocol
description: >-
  Structured layer-by-layer debugging workflow for ShunyaDB (UI, IPC, Rust service,
  driver, or database). Use when diagnosing bugs, build errors, or runtime failures.
---

# ShunyaDB Debug Protocol

1. **Reproduce first**: Write down exact steps, expected result, and actual result.
2. **Locate the layer**: UI (`src/`), IPC boundary (`src/bindings.ts` / `src-tauri`), Rust service, driver (`crates/driver-*`), or database (Docker logs).
3. **Read the full error and backtrace**: Run with `RUST_BACKTRACE=1` and `RUST_LOG=debug`. Never fix from the first line alone.
4. **Form one hypothesis**: Test it and change one thing at a time.
5. **Fix the root cause**: Never silence errors, add blanket retries, `.unwrap()`, or catch-and-ignore.
6. **Add a regression test** and run `just check`.
7. **Log the solution**: Append `Symptom -> Root Cause -> Fix` to `docs/DEVELOPMENT.md`.
8. **Stop after two failed attempts**: Report what was tried and learned, then ask the user.
