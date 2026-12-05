# 0001: Tauri 2 over Electron and GPUI

- **Status:** Accepted
- **Date:** 2026-12-05

## Context
ShunyaDB targets Windows first as a fast, lightweight daily driver for PostgreSQL and MongoDB, with low idle memory, fast cold start (< 1.5 s), native OS credential integration, and a modern, accessible UI.

## Decision
Use **Tauri 2** (Rust backend + WebView2) with a **React + TypeScript + Tailwind + shadcn/ui** frontend, rather than Electron or GPUI.
- **Over Electron:** Avoids bundling Chromium + Node.js, keeping installer size small and idle memory low while still giving us Rust's async ecosystem (`tokio`) and OS keyring access.
- **Over GPUI:** GPUI is fast but has a smaller ecosystem for complex data grids, accessibility, CodeMirror 6, and shadcn/ui component velocity.

## Consequences
- Frontend runs in Windows WebView2; we must keep IPC payloads paginated/streamed and lazy-load heavy UI modules (CodeMirror 6).
- Strict CSP and least-privilege Tauri capabilities are required to keep the WebView surface minimal.
