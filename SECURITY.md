# Security Policy

## Reporting a Vulnerability

Please do **not** report security vulnerabilities through public GitHub issues.

Instead, report them privately via **GitHub Security Advisories** (**Security** tab -> **Report a vulnerability**) on this repository. Include:

- Affected ShunyaDB version and Windows version
- Steps to reproduce or a proof of concept (with secrets and credentials removed)
- Potential impact (e.g. credential exposure, read-only bypass, destructive execution)

You should receive an acknowledgment within a few days, followed by status updates as the issue is triaged and fixed.

## Supported Versions

Security fixes are released on the latest minor version line (`0.2.x`). Older releases are not backported.

## Security Architecture

For details on ShunyaDB's threat model, Windows Credential Manager storage, Rust-enforced read-only and production safety guards, Content Security Policy, and audit logging, see [docs/SECURITY.md](docs/SECURITY.md).
