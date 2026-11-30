# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-11-30 (navigation assessment; context full at start) · **By:** coordinator (Fable 5.1) · **Branch:** plan/science-resources (no PR)
**Milestone:** none. M7 (profile groups) UNCHANGED on plan/profile-tickets, PR #956 (its HANDOFF is in that branch, commit 5eb35440c).

## State
- Nimish reported: My Day lesson cards click dead / open to a flat list / no way to fill the rubric; Timetable periods likewise.
  Assessment from code is in docs/loop/notes/my-day-navigation-2026-11-30.md (4 causes, proposed shape, 4 draft tickets).
  Root cause in one line: My Day and Timetable rows open an in-place preview (`?open=lesson:`) that re-renders the whole page
  and draws nothing when the activity has no words; neither surface links to `/period/[id]`, the only page with the marking grid.
- NOT reproduced live: cornerstone-assessment.vercel.app now redirects to console.cornerstoneschool.in (sign-in). Not checked:
  whether every K1 Gurukul lesson in F.N 10/11 has an activity (cornerstone-cloud DB ruznbyngtfjsaymuylhm).
- Science-resources research (previous session) unchanged in docs/research/science-resources/; nothing decided, no ADR.

## Next step
1. Nimish says yes/no to the proposed shape in the note (rows are doors to /period/[id]; period page = Do → Mark → tabs).
2. On yes: ADR 0118 (lesson navigation: one door, one page), update CP-69 spec, redraw S2/S3/S6 wireframes, Nimish approves
   each, then loop-ticket T-a..T-d (the note has them). Reproduce live first with Nimish signed in, on a phone width too.
3. Science resources: Nimish answers design-v0.md's 4 open questions (separate thread). M7: CI green on #956 → merge → close #954.

## Needs Nimish
- Yes/no on the navigation shape. Sign-in to console.cornerstoneschool.in so the next session can reproduce.

## Don't repeat
- Don't re-run the science research threads; read the saved reports. Don't touch plan/k1-pilot-offers.
- Next free ADR: 0118. Use database pg_profile on 54329 for M7 tests. `prototypes/` is Nimish's untracked folder: leave it.
