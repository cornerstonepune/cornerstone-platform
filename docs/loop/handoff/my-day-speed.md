# Handoff: my-day-speed (22 Dec 2026)

Screens: SO-nightly-green

Why: the last red in the nightly was u65 "My day opens in under a second" (0.76-1.3 s on CI, other pages ~0.45 s). CI's web pool has
3 connections (lib/db.ts; Vercel 8) and My day made ~78 reads, each 4 round trips, several of them one after another.

- lib/db.ts `asking()`: BEGIN and the settings (timeouts, app.staff_id) go in one simple-protocol message: 3 round trips per read, not 4.
  The staff id is written into the SQL text, so it is checked against the UUID pattern right there (identity() already checks it).
  One independent review: PASS (injection, one transaction, anonymous path, rollback/release). Not proven: the live transaction pooler
  (:6543) with a multi-statement simple query; pgbouncer/Supavisor support it, and live sign-in after the merge is the proof.
- my-day/page.tsx: myRights, schoolToday and schoolVersion are read together; finishedIn, subjectLabels and the Notes check start
  beside the main Promise.all instead of after it.
- lib/queries-people.ts `untaughtTopics`: `k` is materialized, so class_band runs once per class, not once per topic row
  (local: 110 ms -> 7 ms; it sat on My day's critical path through tasksFor).
- Local (PG16, CI's seed): My day body 150-234 ms -> 120-171 ms; u65 7/7 pass, My day 439 ms. The 1 s bar is unchanged.

Open: measure My day on live after deploy.

Full suite on the branch (run 51077380150): everything green except u78:298 (also flaky on main's nightly 51064552731). Cause: Devi's
copy left two right answers to the reader, so whether they waited for a spot-check depended on the run-wide reader record (the same trap
as Chitra's copy, fixed earlier); on CI one waited and the copy had no "Sign it off". Her answers now carry a person's check. u65 on CI:
My day 432 ms (was 0.76-1.3 s), other pages 411-426 ms.
