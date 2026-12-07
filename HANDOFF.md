# HANDOFF
**Updated:** 2026-12-07 · **By:** loop 0.9 session (context full) · **Branch:** plan/loop-0-9
_Overwritten at the end of every session. Keep under 30 lines. Facts only._

## State
- loop 0.9.0 merged (nimishshah1989/loop PR 13, CI 37 tests OK). Installed for this repo's project scope only; user scope and ~/.local/bin/loop still 0.8.7.
- `loop board --live`: 0 of 15 live. family-record 5 BROKEN, fee-account 10 BROKEN (NotImplementedError in the check commands).
- Labels on GitHub: slice:family-record, slice:fee-account, slice:parent-desk; `checks` on #1025 #1049 #1050 #1051 #1062.
- This branch: .loop.json plan_check=bin/check, live_env=~/cornerstone/private/live.env. No PR yet.

## Tests
- loop repo: 13 new gate tests fail on 0.8.7, pass on 0.9.0. Nothing in this repo was tested by this session.

## Next step (full list: side-session note loop-0.9-handover.md)
1. `claude plugin update loop@loop --scope user`; copy the installed scripts/loop to ~/.local/bin/loop; run its self-tests.
2. `launchctl load ~/Library/LaunchAgents/com.loop.board.plist`; open ~/cornerstone/private/board.html in its own window; prove one refresh.
3. Plan PR from this branch: re-run /loop:init, ADR for loop 0.9 adoption, merge when green. Then fold this into plan/handoff (PR 1058).

## Blocked
- Live read-only not enforced: the Supabase pooler ignores PGOPTIONS. Needs a read-only DB user or read-only connections in the checks.

## Don't repeat
- Every seed made before 0.9 is unproven: `loop build` refuses it until `loop prove <N>` passes.
- Do not merge PR 1068 (parent desk, written before Nimish's decisions).
