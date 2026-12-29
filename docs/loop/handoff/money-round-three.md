# Handoff: the Fee register names families; Reports opens with a child who has no class yet

Branch `plan/money-round-three`, after the second Money round (#1883).

## Done
- Page check 34: while no business has its legal entity, the Fee register asks for it once, beside "By business", and leaves the column out. With the first entity chosen the column is back, and only the lines still without one say "Choose one".
- Each line of the register names its family, which opens the family's fees. Before, thirty lines all said "Seat confirmation".
- `/children/reports` stopped for everyone when one child had a grade and no class (the class's name was read as if always there). The query now says "No class yet" (`NO_CLASS`), last in the list and in the filter. Live had no such child on 30 Dec. All 99 staff pages were opened with one in a made-up school: Reports was the only page that broke.
- `tests/u327-grade-before-class.spec.ts` keeps it.

## Tests changed, and why
- `u74-staff-grants`: the grant line says "since 30-Dec-2026" since #1881; the test still asked for the old form.

## Next
Nothing open here. Page check 27 (My claims lights no menu line) is a decided rule, held by `u171-rail`.
