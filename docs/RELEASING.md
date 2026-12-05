# Releasing Updates & Bug Fixes

ShunyaDB follows [Semantic Versioning](https://semver.org/): `MAJOR.MINOR.PATCH` (e.g. `0.1.0` -> `0.1.1` for bug fixes, `0.2.0` for new features).

## 1. Shipping a Bug Fix or Update (`v0.1.x` / `v0.x.0`)

1. **Fix & Test**
   - Implement the fix on `main` (or via a PR branch) and add a regression test.
   - Run all quality gates:
     ```powershell
     just check
     just build
     ```
2. **Bump Version**
   Update `version` in all three files to match:
   - `Cargo.toml` (`[workspace.package]`)
   - `package.json`
   - `src-tauri/tauri.conf.json`
3. **Update `CHANGELOG.md`**
   - Move items from `## [Unreleased]` into a new `## [X.Y.Z] - YYYY-MM-DD` section.
   - Record the NSIS installer size if relevant.
4. **Tag & Push**
   ```powershell
   git add -A
   git commit -m "chore(release): vX.Y.Z"
   git tag -a vX.Y.Z -m "ShunyaDB vX.Y.Z"
   git push origin main --tags
   ```
5. **Automated GitHub Release**
   - Pushing a `v*` tag triggers [`.github/workflows/release.yml`](../.github/workflows/release.yml), which runs all checks, builds the Windows NSIS installer (`ShunyaDB_X.Y.Z_x64-setup.exe`), and publishes a GitHub Release with the installer attached.
   - Users on older versions can download and run the new installer to upgrade in place.

## 2. Enabling In-App Auto-Updates (Planned for `v0.2.0`)

When you are ready for ShunyaDB to notify users and update automatically inside the app:

1. Generate a Tauri updater signing keypair (keep the private key secret, never commit it):
   ```powershell
   pnpm tauri signer generate -w $HOME\.tauri\shunyadb.key
   ```
2. Add the public key to `src-tauri/tauri.conf.json` (`plugins.updater.pubkey`) and add `TAURI_SIGNING_PRIVATE_KEY` + `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` as GitHub Actions repository secrets.
3. Add `tauri-plugin-updater` and `tauri-plugin-process` to `src-tauri/Cargo.toml`, `package.json`, and `src-tauri/capabilities/default.json`.
4. Point `plugins.updater.endpoints` to:
   `https://github.com/Vishal-Pattar/ShunyaDB/releases/latest/download/latest.json`
5. Set `includeUpdaterJson: true` in `.github/workflows/release.yml` so `tauri-action` uploads `latest.json` and `.sig` files automatically on every tag release.
