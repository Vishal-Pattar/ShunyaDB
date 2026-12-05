## Summary
<!-- Briefly describe what this PR changes and which Roadmap phase it belongs to. -->

## Checklist
- [ ] Stays within the active phase of `docs/ROADMAP.md`
- [ ] `just check` passes (`cargo fmt`, `clippy -D warnings`, `nextest`/`cargo test`, `deny`, `audit`, frontend typecheck/lint/tests)
- [ ] Integration tests added/updated for driver changes
- [ ] Security rules respected (no secrets in SQLite/logs, read-only & `prod` guards enforced in Rust)
- [ ] Manual smoke check run with zero console or Rust `tracing` errors
- [ ] ADR added in `docs/adr/` if a significant architectural decision was made
