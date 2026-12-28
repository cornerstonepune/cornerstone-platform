# Handoff: the everyday-jobs check knows a school holiday (28 Dec 2026)

- "walk as everyone" (ADR 0294) said NO to an educator's "say how a lesson went today" on three pull requests in a row (#1841, #1842, #1843). All three ran on
  25 December, a holiday on the made-up school's calendar: nobody had taught, so there was nothing to press. Weekends and early mornings were already left out.
  It only warned; once it blocks (`NAV_BLOCK=1`) it would have stopped every merge on a holiday.
- `bin/ci-walk` now asks the school's calendar (`school_day`) and passes the answer on as `NAV_HOLIDAY`. It asks the calendar, not My day: a teaching day
  whose lessons went missing must still read NO.
- Seen, not changed: My day on a holiday says "No lesson is planned for this day." and not which holiday. `blankWords` in `lib/educator/period.ts` has the
  words ("Holiday: Christmas.") and nothing uses it.
