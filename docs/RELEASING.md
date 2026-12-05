# Releasing Updates & Bug Fixes

ShunyaDB follows [Semantic Versioning](https://semver.org/): `MAJOR.MINOR.PATCH` (e.g. `0.1.0` -> `0.1.1` for bug fixes, `0.2.0` for new features).

All checks and Windows installer builds are run locally before pushing to GitHub.

## 1. Shipping a Release or Bug Fix (`v0.1.x` / `v0.x.0`)

1. **Fix & Test Locally**
   - Implement the fix or feature on `main` and add a regression test.
   - Run all local quality gates and build the Windows NSIS installer:
     ```powershell
     just check
     just build
     ```
   - The installer is output to `target\release\bundle\nsis\ShunyaDB_<version>_x64-setup.exe`.
2. **Bump Version**
   Update `version` in all three files to match:
   - `Cargo.toml` (`[workspace.package]`)
   - `package.json`
   - `src-tauri/tauri.conf.json`
3. **Update `CHANGELOG.md`**
   - Move items from `## [Unreleased]` into a new `## [X.Y.Z] - YYYY-MM-DD` section and note the installer size.
4. **Commit, Tag & Push**
   ```powershell
   git add -A
   git commit -m "chore(release): vX.Y.Z"
   git tag -a vX.Y.Z -m "ShunyaDB vX.Y.Z"
   git push origin main --tags
   ```
5. **Upload the Installer to GitHub Releases**
   - Go to **GitHub → Releases → Draft a new release**.
   - Select tag `vX.Y.Z`, enter title `ShunyaDB vX.Y.Z`, and paste the changelog notes.
   - Drag and drop `target\release\bundle\nsis\ShunyaDB_X.Y.Z_x64-setup.exe` into the **Attach binaries** section and click **Publish release**.
   - Users can download and run the `.exe` installer to install or upgrade ShunyaDB in place.
