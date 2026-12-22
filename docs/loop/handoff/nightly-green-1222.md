# Handoff: nightly-green-1222 (22 Dec 2026)

Screens: SO-nightly-green

- What: the 22 Dec nightly (run 50940512601, started by hand: the schedule skipped it) was red on 9 tests in 8 files and
  one engine check. All came from merges of 21 Dec that changed a page without updating its test, plus one real bug.
- Real bug: /fees/transport listed a child once per school year covering the month (CI had 4 rows). The grade join is now
  one lateral pick of the newest year covering the month (`fees/transport/data.ts`).
- Tests brought up to the pages:
  - u230: the curriculum page has a "How lessons went" tab (ADR 0274).
  - u184: a file dropped twice now says "already being read" (PR 1761).
  - m1-04: the "How did it go?" microphone (ADR 0274) is not a lesson recording; the check skips `[data-how-it-went]`.
  - u264: owner.ts, u228, u229 named staff `Owner <random tag>`; the assistant masks every word of a staff name, so a tag
    like U229ON5 masked "on" in other answers. They now use FAKE_STAFF names.
  - u213:185: the overdue mark is cached 60 s per person (overdueKept); the test reloads until it shows (90 s cap).
  - u99:115: the tester held a coordinator grant only when an earlier spec in its shard gave one; it now gives and ends
    its own (`granted_by = 'u99 test'`).
  - engine test_data_register: `pii.parent_request.type_code` (ADR 0273) is described.
- u2-children:175 (child page statement timeout): same shard ran u184:142 just before, which failed for a minute twice;
  the log shows pool waits of 1.5 s on trivial queries. Expected to clear with u184 fixed; not proven until the full run.
- Still waits on Nimish: the live shapes_live refill (21 widened levels, 32 prerequisite links).
