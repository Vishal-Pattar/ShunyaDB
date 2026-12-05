---
name: release-checklist
description: >-
  Checklist for preparing a ShunyaDB release: version bump, quality gates,
  release build, installer size check, and changelog update.
---

# Release Checklist

1. **Version & Changelog**:
   - Bump `version` in `Cargo.toml` (`[workspace.package]`), `package.json`, and `src-tauri/tauri.conf.json`.
   - Move `[Unreleased]` entries in `CHANGELOG.md` into the new version section with date.
2. **Quality Gates**:
   - Run `just check` (must pass with zero warnings).
   - Verify `just db-up` and smoke-test both Postgres and MongoDB connections.
3. **Release Build**:
   - Run `just build` (`pnpm tauri build`).
   - Record the installer size in `CHANGELOG.md` or release notes.
4. **Smoke Test**:
   - Launch the built binary, verify cold start (< 1.5 s), check Windows Event Viewer / logs for errors.
