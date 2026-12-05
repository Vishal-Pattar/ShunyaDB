# 0003: Windows Credential Manager via keyring for Secrets

- **Status:** Accepted
- **Date:** 2026-12-05

## Context
Database passwords, connection URIs, and auth tokens must never be stored in plaintext in SQLite, JSON config files, or logs.

## Decision
Store all secrets exclusively in the OS keychain (**Windows Credential Manager**) via the **`keyring`** crate, keyed by connection UUID. SQLite stores only non-sensitive connection metadata.

## Consequences
- Secrets are protected by the user's Windows login session and never appear in workspace files or local DB dumps.
- Automated headless tests that don't hit Windows Credential Manager will mock or stub the secret store trait in `crates/core`.
