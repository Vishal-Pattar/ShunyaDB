# 0005: Query files use user-selected local files

- **Status:** Accepted
- **Date:** 2026-12-05

## Context
Saved query names in local app storage do not support a VS Code-style workflow with multiple open, independently editable query files.

## Decision
Use editor tabs backed by `.sql` files for SQL and `.json` files for MongoDB. Open and Save dialogs grant access only to the files selected by the user; the frontend uses Tauri's filesystem plugin for text reads and writes. Keep dirty tabs separate until explicitly saved.

## Consequences
Users can work with normal files and their existing editor tools. File access requires the dialog and scoped filesystem permissions; unsaved tab contents are not persisted across app restarts.
