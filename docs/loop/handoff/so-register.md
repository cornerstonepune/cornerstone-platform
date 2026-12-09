# Handoff: SO-register plan (the morning register)

Date: 2026-12-07 (night). Plan only: drawing, ADR 0166, one additive migration, hidden tests. Nothing on live changes
for people until the page is built.

## Done
- design/wireframes/SO-register.html (educator phone before/after; office laptop: away-not-told first, classes, child's
  month; empty and refused). Artifact: https://claude.ai/artifact/DXcNu4ViwTKASEAjSS7iPC
- supabase/migrations/20270308100000_register_mark.sql: register_mark, register_save, pii.register_day.
- tests/holdout/test_register_hidden.py: 9 red before, 9 green on a fresh schema. data_register (attendance entry),
  table-budget (+1 table, +2 functions), rules.json, test_roles WEB_CALLS.

## Next (tickets, after `loop approve SO-register` on plan/so-register)
1. Engine read for the office: the day's counts (here, away told, away not told, not taken) per class.
2. Educator page on /children/register (phone): their class, marks, save; past-day lock.
3. Office view on the same route (laptop): away-not-told list with wa.me button, classes table, child's month panel.

## Blocked
- ADR 0166 open questions 1-5 (times, daycare, report vs register, holidays, who checks).
