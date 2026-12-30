// The figures several pages show (ADR 0330). docs/figures.md says what each means and the one place it is worked out; this names them
// for the pages. A page that shows one spreads `figure(...)` on the element that shows it, and the walk of every page (docs/ux/layout-sweep.mjs)
// fails when one figure is shown with two values. packages/engine/tests/test_figures.py holds this list and the map together.
export const FIGURES = [
  "roll.children",
  "roll.families",
  "roll.in-class",
  "roll.joining",
  "roll.daycare-only",
  "fees.children",
  "fees.families",
  "fees.past-due",
  "day.waiting",
  "day.notes",
  "day.jobs",
  "attendance.child-year",
  "skills.needs-help",
  "answers.signed",
  "objectives.taught",
] as const;
export type FigureId = (typeof FIGURES)[number];

/** The marks a page puts on the element that shows a figure. `of` says whose it is where there is one a year, a child or a grade
 *  (never a name). Put it only on the whole figure, never on one a filter has narrowed. */
export const figure = (id: FigureId, value: number | string, of?: string) => ({ "data-figure": of ? `${id}:${of}` : id, "data-figure-value": String(value) });
export type FigureMarks = ReturnType<typeof figure>;
