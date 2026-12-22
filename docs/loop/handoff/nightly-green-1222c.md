# Handoff: nightly-green-1222c (22 Dec 2026)

Screens: SO-nightly-green

Nightly 50996670379 on main (47f4c13, after PR 1797): engine all green; browser red on 2 tests, both from other merges since.
- u99:115: the tester already held Coordinator from an earlier spec, so the spec's own grant hit `already_holds`. It now adds its grant only when she holds none (same test as the database's trigger).
- u13:104: `/setup/finance` (ADR 0281, PR 1799) is drawn on Setup only for a person with the finance right (an owner); the walk's tester is not one. Listed in NOT_BY_CLICK, like /money/pay; u281 opens it.
- m4-the-maker:76 failed once, passed on retry: left alone.
