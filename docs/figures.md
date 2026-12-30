# Every figure, and the one place it is worked out (ADR 0330)

A figure that more than one page shows has one meaning and one home. Pages and the engine read the home; none of them works the figure out
again. When two pages differ, look the figure up here: the page that does not read the home is the one that is wrong.

## The figures

| Figure | What it means | Its one home | Shown on |
|---|---|---|---|
| `roll.children` | active children in a family | `apps/web/lib/roll.ts` | Children, Families, Fees |
| `roll.families` | families of those children | `apps/web/lib/roll.ts` | Children, Families, Fees |
| `roll.in-class` | of those children, the ones in a class this year | `apps/web/lib/roll.ts` | Children, Families, Fees |
| `roll.joining` | no class now, placed in a later year | `apps/web/lib/roll.ts` | Children, Families, Fees |
| `roll.daycare-only` | no class; this year's programme is daycare alone | `apps/web/lib/roll.ts` | Children, Families, Fees |
| `fees.children` | children with a standing fee line in a fee year; a line taken back does not count | `apps/web/lib/roll.ts` | Families, Fees |
| `fees.families` | families of those children; a family whose every fee was taken back, with nothing paid, is not in the year | `apps/web/lib/roll.ts`; the list and tiles of Fees by the same rule in `apps/web/app/(app)/fees/data.ts` | Families, Fees |
| `fees.past-due` | rupees past their date and unpaid in one fee year | `fee_due_step`, through `feeSummary` in `apps/web/app/(app)/fees/data.ts` | Fees of that year, and the tile on every other year's Fees |
| `day.waiting` | cards that wait on the person, with no filter on | `apps/web/lib/day-counts.ts` | My day, Notes |
| `day.notes` | notes that wait for the person's yes | `apps/web/lib/day-counts.ts` | My day, Notes, the menu |
| `day.jobs` | the person's own jobs late or due today | `waitingOnMe` in `apps/web/app/(app)/my-day/on-me.tsx` | My day, Notes |
| `attendance.child-year` | days here out of the days marked this school year, one decimal | `child_attendance` | the child's page and its Attendance tab |
| `skills.needs-help` | skill sets taught in the child's class where the child stands red | `child_set_state` | the child's page, the report card |
| `answers.signed` | a child's answers a person signed off, on papers not replaced; a question left out of the marks does not count | `coverage` in `apps/web/lib/queries-report.ts` | the report card's line and its bar |
| `objectives.taught` | objectives taught in a subject and grade; events and retired ones left out | `taught_objective` | the curriculum Map |

Homes that many figures stand on, in the database (`supabase/migrations/20270628090000_one_home_for_each_figure.sql`):

- `child_day`: one mark a child a day. The register's newest mark, else the attendance report's class row. Daycare is not a school day.
- `attendance_pct(present, marked)`: the share present, to one decimal. Unmarked days are never absences.
- `school_open_on(tenant, day)`: whether the school is open. Registers, check-in and the Timetable ask this.
- `child_set_state`: where a child stands on a skill. A skill is one skill set, at its weakest part.
- `fee_year_account`, `fee_due_step`, `fee_service_step`: a family's year, by date and by service.

## Rows only their home may read

`packages/engine/tests/test_figures.py` fails when another file reads these. A new reader is added here on purpose, with its reason, or reads the home.

| Rows | Files that may read them |
|---|---|
| `attendance`, `register_mark` | `apps/web/app/(app)/attendance/data.ts` (the gate's in and out times), `packages/engine/engine/core/attendance_view.py` (the register's own marks) |
| `not_units` | `packages/engine/engine/curriculum/units.py` (makes the units) |

## What catches a mismatch

1. **Before a merge.** Each role's walk of every page (`docs/ux/layout-sweep.mjs`) reads every figure marked with `figure(...)` and fails when one figure
   has two values. `test_figures.py` holds the homes, this map and the code together.
2. **Every night, on the live school.** `bin/prod-bar` line 17 (`bin/prod-bar-figures.sql`): the same figure reached two ways must be equal. The live sweep reads the marks too.

## Adding a figure

Work it out in one place. Add its line above and its name in `apps/web/lib/figures.ts`. Spread `figure("its.name", value, whose)` on the element that shows it, on every page that does, and only where no filter narrows it.
