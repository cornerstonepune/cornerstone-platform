# ADR 0219: an admitted child arrives from the admissions portal, by the children file's rules

Date: 2026-12-12 · Status: accepted (Nimish, 12 Dec 04:47 UTC: "Handoff now, merge later")

Goal: none — a handover Nimish chose on a decision card, proved by `packages/engine/tests/test_admissions_admit.py`.

## Context
Admissions runs as its own app with its own Supabase project (cornerstone-admissions). When the admissions team marks a
child Admitted, the office had to type the family into the console again. Nimish (12 Dec): an admitted child's account
should be made automatically, with all required details, so the parent gets access through the family record. He first
asked to merge the two databases (one Supabase project, saving one Micro compute, about $10 a month); he chose to do the
handover now and look at the merge again in a month, so the console database takes no extra load today.

## Decision
1. **One route, its own key.** `POST /admissions/admit` (engine/api/routes/admissions.py). The portal sends
   `X-Admissions-Key`; `ADMISSIONS_KEY` opens this route and nothing else. The portal never holds `ENGINE_KEY`. Unset key
   refuses every call. Not in the website's contract (`include_in_schema=False`, as the Chatwoot hook).
2. **Once per lead.** The portal's lead id is the idempotency key (`flow_run`, flow `admissions_admit`); a retry returns
   the first answer and writes nothing. The stored request holds the lead id only, never a name or phone.
3. **The children file's rules, not new ones** (ADR 0143, engine/family/importer.py, reused by engine/family/admit.py):
   any parent's mobile already on record joins that family (brothers and sisters link); a child is matched by name and
   birthday (active children) and never made twice; two matches, or a child already in another family, go on the
   exceptions list; a household mobile held by another person is not given twice.
3a. **An existing family gets no parent from the portal** (independent security review, 12 Dec). When the family was
   found by a number already on record, the portal's parents are never added, and no phone or email is written: a form
   naming a family's number with a stranger's email would otherwise give the stranger a parent's sign-in. A parent the
   family already holds is left as it is; anyone else goes on the exceptions list as `parent_to_confirm` (migration
   `20270409090000`, Families page words "Parent to confirm") and the office adds them on the family page. A new
   family gets its parents as the import makes them.
3b. One admission at a time (a transaction lock per school), so two leads for one child never make it twice. A database
   refusal is kept in `flow_run.error` by its code only: its own words can hold a phone or a name.
4. **Placed for the year joined.** The form names the school year (this or the next), grade and campus.
   - Next year: one `year_programme` row, intake `new`.
   - This year: this year's row (`new`) and next year's by the one-grade-up rule.
   - `set_by` is `office` with the note "Admitted in the admissions portal": admitting is the office's act.
   - Daycare only (no grade): made as `engine family tidy` makes one (ADR 0194), Neev unless a campus is named.
   - A grade run at two campuses (Nursery, K1) needs the campus; a year, grade or campus that is not the school's is
     refused with 422 and its reason before anything is written, so the portal shows it and does not retry.
5. **No money and no message.** Fees are raised as for any child (`engine fees raise`, idempotent); nothing is sent to a
   parent. Parent access follows from the family record as for every family (ADR 0145).
6. **The secret reaches the server** as the parent desk's do: repository secret `ADMISSIONS_KEY` → deploy-engine writes
   it into the server's `.env`.

## Consequences
- The portal keeps its own database; the merge is looked at again around 12 Jan 2027.
- A child admitted for 2027-28 is active now with no programme this year: they show with no grade in this year's lists
  until April (as daycare-only children did before ADR 0194). Class enrolment for a this-year joiner is still the office's
  (or `engine family tidy`).
- `tests/test_layout.py` allows routes/admissions.py to open the family record. Tests: tests/test_admissions_admit.py.

## Amended by ADR 0230 (14 Dec 2026)
Item 5: the handover now raises the family's fee for each computed year the child is placed in, as `engine fees raise` would. Still nothing is sent.
