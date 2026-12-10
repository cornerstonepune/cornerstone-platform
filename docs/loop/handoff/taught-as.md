# Handoff — "Taught as" old topic names (ADR 0203)

Date: 2026-12-10. Branch claude/taught-as.

Done
- `lib/taught-as.ts`: SQL fragment, an objective's old names = skill names of its live question links (not equal to the title).
- `components/taught-as.tsx`: kit part, objective words + caption "Taught as: …".
- Child map (SO-child-map) objective column; sign-off page (SO-curriculum-signoff) "Our words" in Cambridge links and question kinds.
- Assessment report item → objective join and sign-off example questions now take legacy questions by their rung's skill (ADR 0201).

Verified
- Typecheck clean except the pre-existing `LayoutProps` (Next generated types). The taught-as SQL runs on a local DB.

Unverified
- No browser run against live rows; the names appear only where live links exist (after the legacy kinds are signed).

Next
- Other objective lists (curriculum pages, lesson panel) can take `TaughtAs` the same way if educators ask.
