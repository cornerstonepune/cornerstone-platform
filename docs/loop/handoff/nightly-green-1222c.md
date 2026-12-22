# Handoff: nightly-green-1222c (22 Dec 2026)

Screens: SO-nightly-green

Nightly 50996670379 on main (47f4c13, after PR 1797): engine all green; browser red on 2 tests, both from other merges since.
- u99:115: the tester already held Coordinator from an earlier spec, so the spec's own grant hit `already_holds`. It now adds its grant only when she holds none (same test as the database's trigger).
- u13:104: `/setup/finance` (ADR 0281) and its tab `/setup/finance/books` (ADR 0282) show only for an owner; the walk's tester is one only when an earlier spec made her one, so which of them the walk reaches varies by shard. Both listed in NOT_BY_CLICK, like /money/pay; u281/u282 open them.
- m4-the-maker:76 failed once, passed on retry: left alone.
