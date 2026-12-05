# ShunyaDB

A fast, lightweight Windows desktop client for **PostgreSQL** and **MongoDB**, built with **Tauri 2 (Rust)** and **React + TypeScript + Tailwind + shadcn/ui**.

## Highlights
- **Native speed & low footprint:** Tauri 2 + WebView2, paginated/streamed results, virtualized grids.
- **Engine-native models:** Relational rows for PostgreSQL (`tokio-postgres`) and native BSON/JSON documents for MongoDB (`mongodb`)—no fake row flattening.
- **Production safety first:** `prod`-tagged connections default to read-only enforced in Rust, with per-session write unlock, statement classification, and local audit logging.
- **OS-native secrets:** Credentials stored exclusively in Windows Credential Manager via `keyring`.

## Quick Start
See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for Windows prerequisites and setup.

```powershell
cp .env.example .env
pnpm install
just db-up
just dev
```

## Documentation
- [AGENTS.md](AGENTS.md) — Engineering rules and quality gates
- [docs/ROADMAP.md](docs/ROADMAP.md) — Phased delivery roadmap
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Crate layout, driver trait, IPC, error model
- [docs/SECURITY.md](docs/SECURITY.md) — Threat model and production safety
- [docs/DESIGN.md](docs/DESIGN.md) — Visual tokens, typography, environment cues
- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) — Windows setup and troubleshooting log
