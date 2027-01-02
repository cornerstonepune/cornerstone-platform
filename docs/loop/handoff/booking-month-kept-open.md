# The office sends the month that is open (2 Jan 2027)
- Nimish, 2 Jan: helping one parent book January, the family's Message > Daycare booking sent February's invitation.
- Why: `nextMonth()` in `fees/care/data.ts` is always the month after today, and since 1 Jan a month can be kept open after it began (config `care.late_close`, #1905).
- Now `bookingMonth()`: this month while it is kept open, else the next. Used by the family's Message window, the invitation route and the daycare desk's opening month.
- Checked: `tests/u336-a-month-kept-open.spec.ts` test 3 (on the last day, and the day after), with u285 and u167.
- No migration, no stored row changed.
