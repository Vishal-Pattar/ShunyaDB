---
name: add-tauri-command
description: >-
  Checklist for adding a new typed Tauri 2 IPC command in ShunyaDB using tauri-specta.
  Use when exposing a new Rust command to the React frontend.
---

# Add Tauri Command

1. **Define types in `crates/core`** (or the relevant service crate):
   - Derive `Serialize`, `Deserialize`, and `specta::Type`.
   - Use `#[serde(rename_all = "camelCase")]` so Rust snake_case matches JS conventions.
2. **Keep the command handler thin (`src-tauri/src/`)**:
   - Annotate with `#[tauri::command]` and `#[specta::specta]`.
   - Validate input, delegate business logic to a service/driver, and map errors to `ErrorPayload`.
   - Never return raw driver errors or secrets.
3. **Register in `tauri_specta::Builder`**:
   - Add the command to `collect_commands![...]` in `src-tauri/src/lib.rs`.
4. **Regenerate bindings & test**:
   - Run `cargo test --workspace` (or `just dev` / debug build) so `src/bindings.ts` updates.
   - Never hand-edit `src/bindings.ts`.
   - Add a Rust unit test and a Vitest test mocking `@/bindings`.
   - Run `just check`.
