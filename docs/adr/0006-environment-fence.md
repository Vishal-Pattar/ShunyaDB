# 0006: AWS-style account-color bar instead of a safety banner

- **Status:** Accepted
- **Date:** 2026-12-09

## Context
A persistent banner strip above the workbench was repeatedly judged too tall and too loud for a dense, keyboard-first tool: it consumed vertical space on every session, repeated the same message in icon + label + badge, and — like all persistent banners — suffered banner blindness. A slimmer AWS-style strip (32px) reduced the height but kept the same "extra bar" pattern. The security requirement is unchanged: prod state must be perceivable at all times, and unlocking writes must be deliberate. Rust-side enforcement is unaffected either way.

## Decision
Replace the banner with a three-layer signal in the AWS Console idiom:

1. **Account-color line (ambient):** a constant thin (3px) line across the very top of the window, colored like the AWS account-color indicator and using the *same* state colors as the corner segment. Colors encode access state with traffic-light semantics: emerald whenever read-only (the safe/locked default — calm, not alarming), red with a glow when prod writes are unlocked (the one genuinely dangerous state), amber for staging read/write, neutral chrome for dev read/write. Constant height means no layout shift when switching connections; it cross-fades over 300ms on change. (An earlier iteration drew a full perimeter ring around the workbench; the top line tested clearer and matches the familiar AWS pattern. An even earlier color scheme painted read-only red, which was backwards — the safe state looked like the dangerous one — and was corrected to emerald.)
2. **Gate lock (control):** a flush top-right corner segment (`SafetyPill`) at the end of the tab bar, after a thin divider following New Query / Import / Export — inspired by the AWS account-color segment, but displaying the access state itself rather than an account identity, and with no connection name. It mimics the AWS account-color segment's size and curve: one slim flat hanging tag flush with the top of the window (extending over the top line, no gap), spanning ~24px below the line (~half the header zone), with elliptical continuous bottom corners (10px × 6px, C2-style), filled with the same flat color as the top line (emerald + the words "Read-only" when locked; prod writes unlocked turns the block red, relabeled "Writes on"). Clicking toggles: read-only opens the existing confirmation dialog, unlocked re-locks immediately. Staging shows a static amber block; dev read/write shows nothing.
3. **Hot Run button (point of danger):** in the query workbench, the Run button gains a red ring only while prod writes are unlocked — the warning sits at the exact control about to execute.

Loudness now tracks privilege, not just environment: the safe default is quiet, the dangerous state is unmissable.

## Consequences
- Reclaims 32–52px of vertical space permanently; no layout shift when switching connections.
- Signal is never color-only: pill carries icon + text + `aria-label`, and the unlock flow still requires confirmation.
- The top bar is window-level (visible over Settings/Audit too), matching AWS account color: it always names the connection environment you are carrying, whatever view is open.
- AGENTS.md's "persistent color banner" wording is superseded in form; the intent (persistent, non-dismissible color signaling) is preserved. Update AGENTS.md at next revision.
- Table/schema views rely on the top bar + pill for identity and the existing error-alert unlock path; only the query view gets the hot Run button.
