# ShunyaDB Development Guide (Windows)

## Prerequisites
1. **Minimal C++ Build Tools (`link.exe` + Windows SDK, no full VS IDE needed)**:
   ```powershell
   winget install Microsoft.VisualStudio.2022.BuildTools --override "--quiet --wait --norestart --nocache --add Microsoft.VisualStudio.Component.VC.Tools.x86.x64 --add Microsoft.VisualStudio.Component.Windows11SDK.22621"
   ```
2. **WebView2 Runtime** (pre-installed on Windows 10/11).
3. **Rust toolchain** (managed via `rust-toolchain.toml`, MSVC target `x86_64-pc-windows-msvc`).
4. **Node.js 24 LTS** and **pnpm 12+** (see `.nvmrc` and `package.json`).
5. **Docker Desktop** *(optional for Phase 0/1; SQLite is used for local app data and dev testing until Postgres/MongoDB integration tests are needed)*.
6. **Task runner & hooks**: `just` and `lefthook` (+ `gitleaks` for secret scanning).
7. **Cargo quality tools**:
   ```powershell
   cargo install cargo-nextest cargo-deny cargo-audit cargo-machete
   ```

## Daily Commands
Use `just` recipes rather than ad-hoc commands:
- `just dev` — Start Tauri + Vite dev server
- `just check` — Run all quality gates (fmt, clippy, tests, deny, audit, frontend typecheck/lint/test)
- `just test` — Run Rust and frontend unit tests
- `just db-up` — Start Docker Postgres + MongoDB and run seed scripts
- `just db-reset` — Recreate Docker volumes and re-seed databases
- `just build` — Build the release Tauri bundle

## Environment Setup
1. Copy `.env.example` to `.env` (contains dummy local Docker credentials only).
2. Install JS dependencies: `pnpm install`.
3. Install git hooks: `lefthook install`.
4. Start dev databases: `just db-up`.
5. Launch app: `just dev`.

## Troubleshooting Log
> Append every solved environment, build, or runtime error here (Symptom -> Root Cause -> Fix).

- **Phase 0 (`link.exe` not found):** `cargo test --workspace` failed with `error: linker 'link.exe' not found` (`vswhere.exe` confirmed no MSVC C++ Build Tools installed). **Fix:** Install Visual Studio Build Tools 2022+ with the **Desktop development with C++** workload and run `rustup default stable-x86_64-pc-windows-msvc`.
- **Phase 0 (`pnpm install` build script error):** pnpm 12 blocked `esbuild` postinstall (`ERR_PNPM_IGNORED_BUILDS`). **Fix:** Added `allowBuilds: { esbuild: true }` in `pnpm-workspace.yaml`.
- **Phase 0 (Biome 2.6 CSS `@theme` / `@custom-variant` parse error):** Biome rejected Tailwind v4 directives. **Fix:** Enabled `css.parser.tailwindDirectives: true` in `biome.json`.
- **Phase 0 (Vite `EBUSY` watching `target/`):** `just dev` failed with `EBUSY: resource busy or locked, watch 'K:\ShunyaDB\target\...'`. **Fix:** Added `"**/target/**"` to `server.watch.ignored` in `vite.config.ts`.
- **Phase 5 (`rustls` `CryptoProvider::install_default()` panic):** Both `ring` (`mongodb`) and `aws-lc-rs` (`rustls-platform-verifier`) features were active on `rustls 0.23`. **Fix:** Enabled `ring` on `rustls` in `Cargo.toml` and called `rustls::crypto::ring::default_provider().install_default()` at startup in `src-tauri/src/lib.rs`.
- **Connection refused (10061) on local MongoDB:** App showed "Database server refused the connection"; `just db-up` could not help because Docker is not installed on this machine. **Root cause:** Nothing was listening on 27017 — the natively installed MongoDB 8.2 Windows service (`C:\Program Files\MongoDB\Server\8.2`) was Stopped (PostgreSQL 18 native service on 5432 was already running; `psql`/`mongod` are not on PATH). **Fix:** Skip Docker (lighter weight): start the native services instead — `Start-Service MongoDB` from an elevated PowerShell (UAC required; an unprivileged shell gets "Cannot open MongoDB service"). Verified: service Running, `mongod.log` shows "Waiting for connections" on 27017, and 5432/27017 both accept TCP.
