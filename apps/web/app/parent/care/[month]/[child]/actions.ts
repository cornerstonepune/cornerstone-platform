"use server";

import { requireParent } from "@/lib/parent-session";

// SO-care frame 4's one action (ticket #1135; ADR 0159 items 3, 7): the parent books, changes or cancels one child's daycare
// for one month. It writes only through `pii.parent_book_care` (own child, inside the window, the fee and the version are the
// database's); never an insert into `care_booking` or `fee_charge`.

/** A refusal travels as one of these codes in `?refused=`, never as words or a name. The page says each as:
 *  closed  → "<Month> bookings have closed. To add or change days, message the school on WhatsApp."
 *  order   → "A time ends before it starts."
 *  hours   → "Daycare is open <opens_at> to <closes_at>."
 *  steps   → "Times are in <step>-minute steps."
 *  overlap → "Two times on one day overlap."
 *  failed  → "That could not be booked. Message the school on WhatsApp."  (not this family's child, no birthday or rate,
 *             no fee plan for the month, anything else the database refuses) */
export type Refusal = "closed" | "order" | "hours" | "steps" | "overlap" | "failed";

/** form: `month` ("YYYY-MM"), `child` (the child's id), `campus` (a campus id), and the week: for weekday d = 1..5 (Monday..
 *  Friday) and range n = 1..2, `from-<d>-<n>` and `to-<d>-<n>` ("HH:MM"; a range with both empty is left out; one of the two
 *  empty → "order"). `cancel` present → the empty week (a cancellation).
 *  Calls `select pii.parent_book_care(<requireParent().id>, child, campus, <month>-01, <slots>::jsonb)` with slots
 *  [{"weekday": d, "starts_at": "13:30", "ends_at": "17:30"}, ...] (no `from_on`: a parent books from the 1st). The
 *  database's refusal → its code by its message ("closed" / "open on" → closed, "ends after it starts" → order,
 *  "daycare is open" → hours, "minute steps" → steps, "overlap" → overlap) or by sqlstate 42501 → failed; anything else
 *  that is a database refusal (sqlstate P0001, 22P02, 23514) → failed; an outage is rethrown. Never logs the form.
 *  Then `redirect` (outside the `try`) to `/parent/care/<month>/<child>?done=booked|cancelled` or `?refused=<code>`. */
export async function bookCare(form: FormData): Promise<void> {
  const me = await requireParent();
  void me;
  void form;
  throw new Error("not implemented");
}
