set windows-shell := ["powershell.exe", "-NoLogo", "-Command"]

# Start the Tauri desktop app in development mode
dev:
    pnpm tauri dev

# Run all quality gates (Rust + Frontend)
check: fmt-check rust-check frontend-check audit

# Check formatting without modifying files
fmt-check:
    cargo fmt --all -- --check
    pnpm lint

# Format all Rust and frontend files
fmt:
    cargo fmt --all
    pnpm lint:fix

# Run Rust clippy and tests (also regenerates src/bindings.ts via tauri-specta)
rust-check:
    cargo clippy --workspace --all-targets -- -D warnings
    if (Get-Command cargo-nextest -ErrorAction SilentlyContinue) { cargo nextest run --workspace } else { cargo test --workspace }

# Run frontend typecheck, lint, and tests
frontend-check:
    pnpm typecheck
    pnpm lint
    pnpm test

# Run clippy (warnings denied) and TypeScript typecheck
lint:
    cargo clippy --workspace --all-targets -- -D warnings
    pnpm typecheck
    pnpm lint

# Run Rust and frontend tests
test:
    cargo test --workspace
    pnpm test

# Run dependency license and vulnerability audits if installed
audit:
    if (Get-Command cargo-deny -ErrorAction SilentlyContinue) { cargo deny check } else { Write-Host "Skipping cargo-deny (not installed)" }
    if (Get-Command cargo-audit -ErrorAction SilentlyContinue) { cargo audit } else { Write-Host "Skipping cargo-audit (not installed)" }

# Start local Postgres and MongoDB containers
db-up:
    docker compose -f docker-compose.dev.yml up -d --wait

# Reset local Postgres and MongoDB containers and volumes
db-reset:
    docker compose -f docker-compose.dev.yml down -v
    docker compose -f docker-compose.dev.yml up -d --wait

# Build release bundle
build:
    pnpm tauri build
