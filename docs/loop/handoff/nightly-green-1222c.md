# Handoff: nightly-green-1222c (22 Dec 2026)

Screens: SO-nightly-green

Nightly 50996670379 on main (47f4c13, after PR 1797): engine all green; browser red on 2 tests, both from other merges since.
- u99:115: the tester already held Coordinator from an earlier spec, so the spec's own grant hit `already_holds`. It now adds its grant only when she holds none (same test as the database's trigger).
- u13:104: `/setup/finance` (ADR 0281) and its tab `/setup/finance/books` (ADR 0282) show only for an owner; the walk's tester is one only when an earlier spec made her one, so which of them the walk reaches varies by shard. Both listed in NOT_BY_CLICK, like /money/pay; u281/u282 open them.
- m4-the-maker:76 failed once, passed on retry: left alone.
- test_one_clock (engine): money functions from PRs 1800 and later (`internal.finance_settle`, `public.finance_bills_get`, `public.finance_bill_pay`) fell back to the server's `current_date` when the school's day was null, against the one-clock rule (CP-24). The fallback is removed in their migrations (fresh databases), and 20270611090000 redefines the three on databases that already ran them (live). Same behaviour whenever the school's time zone is set. Whoever writes money migrations next: use `internal.school_day(...)` alone.
- u65:77 (real gap): the school's "Two lessons at once, not accepted" card on My day › Waiting on you had no button: its door (`DOORS.moves`) had no page. It shows only while a clash falls in the window (u74's sports day, 23 Dec), so the test passed until today. The door now opens the timetable's fortnight on its Conflicts tab, where clashes are accepted. Unverified: that page opens the first class with lessons, not necessarily the clashing one (the card knows only a count).
- test_family_tidy (engine): finance PR's `pii.finance_invoice` (20270609090000) refers to `child`, and the engine's records tidy reads every foreign key to `child` as `app_engine`, which had no read on that table. Migration 20270612090000 grants `app_engine` select on its `child_id` column only, as 20270523100000 did for `pii.observation`.
