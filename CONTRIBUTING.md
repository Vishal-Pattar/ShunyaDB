# Contributing to ShunyaDB

Thank you for your interest in contributing to ShunyaDB!

## Prerequisites

See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for full Windows setup instructions:
- Rust MSVC toolchain (`rustup`, VS Build Tools C++ workload)
- WebView2 Runtime
- Node.js 24 (`nvm use`) and `pnpm`
- Docker Desktop (for local PostgreSQL, MySQL, and MongoDB integration testing)

## Local Setup

```powershell
cp .env.example .env
pnpm install
just db-up
just dev
```

## Quality Gates

Before opening a pull request, run all checks:

```powershell
just check
```

This verifies:
- `cargo fmt --all -- --check` & `pnpm lint` (Biome)
- `cargo clippy --workspace --all-targets -- -D warnings`
- `cargo test --workspace` (also regenerates `src/bindings.ts` via `tauri-specta`)
- `pnpm typecheck` & `pnpm test`
- `cargo deny check` & `cargo audit` (if installed)

## Guidelines

- Follow [AGENTS.md](AGENTS.md) architecture and security rules (no secrets outside Windows Credential Manager, read-only & safety checks enforced in Rust, thin Tauri commands).
- Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `chore:`).
- Keep pull requests focused on a single concern and include unit/integration tests for new behavior.
