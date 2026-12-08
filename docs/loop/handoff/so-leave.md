# Handoff: SO-leave plan (leave requests and cover)

Date: 2026-12-07 (night). Plan only: drawing, ADR 0167, one additive migration, hidden tests.

## Done
- design/wireframes/SO-leave.html (educator asks and gets the answer on a phone; coordinator decides and covers on a
  laptop; empty and refused). Artifact: https://claude.ai/artifact/TeC9nUhPwqnXtZ6aYSs2Eb
- supabase/migrations/20270308110000_leave_request.sql: leave_request, leave_ask, leave_decide, leave_gaps, cover_name.
- tests/holdout/test_leave_cover_hidden.py: 7 red before, 7 green on a fresh schema. table-budget (+1 table,
  +4 functions), rules.json, test_roles WEB_CALLS.

## Next (tickets, after `loop approve SO-leave` on plan/so-leave)
1. Person's side of /staff/leave (phone): ask, my requests and answers, withdraw while waiting.
2. Coordinator's side (laptop): requests to decide with the panel (approve / decline with reason), the gaps strip for
   the next 7 days, cover picker offering only people not on leave and with no lesson in that class's day.
3. Engine read for the cover picker's "free" list if the page cannot do it in one query.

## Blocked
- ADR 0167 open questions 1-5.
