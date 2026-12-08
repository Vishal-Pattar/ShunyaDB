# ShunyaDB Design System

## Visual Direction
ShunyaDB is a **fast, compact, keyboard-first desktop workbench** inspired by modern developer tools. It avoids marketing fluff and prioritizes data density, legibility, and clear environment signaling.

## Typography
- **UI Sans**: `Inter` (system fallback: `-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`)
- **Code & Data Grid Mono**: `JetBrains Mono` / `Geist Mono` (`ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`) with `tabular-nums` enabled for numeric columns, row counts, and timings.

## Color & Theme Tokens
- Built on **shadcn/ui** CSS variables (`--background`, `--foreground`, `--card`, `--border`, `--muted`, `--accent`, `--destructive`) with **light and dark mode** supported from day one.
- Avoid one-off inline hex colors; customize through semantic tokens in `src/index.css`.

## Environment Color-Coding
| Environment | Visual Signal | Behavior |
|---|---|---|
| `dev` | Subtle emerald/neutral badge | Standard read/write |
| `staging` | Amber badge & subtle top border | Standard read/write with caution cue |
| `prod` | AWS-inspired account-color line (ADR 0006): thin strip across the top of the window — emerald when read-only (safe/locked), glowing red only when writes are unlocked — plus a flush top-right corner tag labeled "Read-only" (same emerald, no gap at the top, rounded bottom corners) as the gate lock. No connection name in the corner. | Read-only by default; explicit per-session unlock required |

## Density & Layout
- Compact desktop spacing (`4px` base grid, `28px`–`32px` row height in data grids, `36px` toolbar height).
- Resizable split panes (sidebar explorer, editor, results grid/document viewer).
- Every async view must handle **loading**, **empty**, **error**, and **cancelled** states explicitly.

## Keyboard-First & Accessibility
- Visible focus rings (`focus-visible:ring-2`) on all interactive controls.
- Full keyboard navigation across sidebar, tabs, grids, and dialogs.
- Important actions receive keyboard shortcuts and Command Palette entries (Phase 5).
