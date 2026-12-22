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
- Live shapes refill: done, see the second pass below.

## Second pass (first full run on the branch, run 50947980561)
- u2-children:175 failed again with u184 passing, so the first guess was wrong. Both failures were in the shard that runs
  m1-09 first, which leaves the tester reaching papers one by one. `childTopicPapers` now materializes the child's answers
  before the reach rule (`staff_sees_sheet`) is asked, so it is asked of this child's papers only, not every paper.
- owner.ts used FAKE_STAFF[6] (Gopal Ginger), which u187 expects inside a link on every page, and u258 expected
  `Owner <tag>`. The invented owner is now `OWNER_NAME` ("Owner Quillon"); the subject educator is "Subject Quillon".
- u86:221 ran out of Tab presses a few stops short on CI (stops that appear only on focus, such as the search's own
  list, are not counted at load): the loop allows twice the count. u95:78 failed only because u86 failed before it in
  the shard and its serial tests were skipped (a G9 period at 13:34 was left, offered first, and refused).
- Live, done 22 Dec ~01:55 UTC with Nimish's go (01:14 UTC "fix all per recommendation"): backup in
  /mnt/project-files/nightly-green/live-backup-2026-12-22.json; 21 levels' min_items set to the seed's; 32 prerequisite
  links added (282 -> 314); curriculum run shapes_live (50948284516) filled the 21 levels (e.g. GEO.ANG.COMPARE
  Advance 3 -> 89).
- u264:89 failed again in the first branch run: some other spec's invented staff name carries a tag like U264xxON.
  Real fix in the engine (work/ask.py `Names._split`): a word with a digit in it is not a name word, so its letters
  ("on") no longer hide that word in every answer. test_work_ask's two local failures predate this (stale local data).
- u264:89 again in the second run: the "on" came from gate.spec's staff "Lands on Today" (every word of a staff name is
  hidden from the assistant's answers). Renamed to "Landa Tester"; u12's "Sign In Person" to "Signa Tester" for the same
  reason ("in"). The engine change above stays: a code is still not a name word.
- Third run: only u78:280. Chitra's older paper (CSB00003) was read right but unchecked, so whether its answers still
  waited for a spot-check depended on the reader's record across the whole shard (2 waited). The fixture now has a
  person settle them (`checkedBy`). Not proven locally: the local database lost rows in a crash (fsync off); CI is the proof.
