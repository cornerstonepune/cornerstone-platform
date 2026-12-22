"use server";

import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { requireParent } from "@/lib/parent-session";
import { parentCare } from "../../../data";

// SO-care frame 4's one action (ticket #1135; ADR 0159 items 3, 7): the parent books, changes or cancels one child's daycare
// for one month. It writes only through `pii.parent_book_care` (own child, inside the window, the fee and the version are the
// database's); never an insert into `care_booking` or `fee_charge`.

/** A refusal travels as one of these codes in `?refused=`, never as words or a name. The page says each as:
 *  closed  → "<Month> bookings have closed. To add or change days, message the school on WhatsApp."
 *  order   → "A time ends before it starts."
 *  hours   → "Daycare is open <opens_at> to <closes_at>."
 *  steps   → "Times are in <step>-minute steps."
 *  overlap → "Two times on one day overlap."
 *  empty   → "Pick at least one time, or press Cancel to stop daycare for <Month>."
 *  office  → "This month's booking was set up by the office. To change it, message the school on WhatsApp."
 *  failed  → "That could not be booked. Message the school on WhatsApp."  (not this family's child, no birthday or rate,
 *             no fee plan for the month, anything else the database refuses) */
export type Refusal = "closed" | "order" | "hours" | "steps" | "overlap" | "empty" | "office" | "failed";

/** form: `month` ("YYYY-MM"), `child` (the child's id), `campus` (a campus id), and the week: for weekday d = 1..5 (Monday..
 *  Friday) and range n = 1.. (as many as posted), `from-<d>-<n>` and `to-<d>-<n>` ("HH:MM"; a range with both empty is left out; one of the two
 *  empty → "order"). `cancel` present → the empty week (a cancellation).
 *  Calls `select pii.parent_book_care(<requireParent().id>, child, campus, <month>-01, <slots>::jsonb)` with slots
 *  [{"weekday": d, "starts_at": "13:30", "ends_at": "17:30"}, ...] (no `from_on`: a parent books from the 1st). The
 *  database's refusal → its code by its message ("closed" / "open on" → closed, "ends after it starts" → order,
 *  "daycare is open" → hours, "minute steps" → steps, "overlap" → overlap) or by sqlstate 42501 → failed; anything else
 *  that is a database refusal (sqlstate P0001, 22P02, 23514) → failed; an outage is rethrown. Never logs the form.
 *  Then `redirect` (outside the `try`) to `/parent/care/<month>/<child>?done=booked|cancelled` or `?refused=<code>`. */
export async function bookCare(form: FormData): Promise<void> {
  const me = await requireParent();
  const text = (name: string) => String(form.get(name) ?? "").trim();
  const month = text("month");
  const child = text("child");
  const back = (q: string): never => redirect(`/parent/care/${month}/${child}?${q}`);
  const refuse = (code: Refusal): never => back(`refused=${code}`);
  const cancel = form.has("cancel");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) refuse("failed");

  const slots: { weekday: number; starts_at: string; ends_at: string }[] = [];
  for (let d = 1; d <= 5 && !cancel; d++) {
    for (let n = 1; form.has(`from-${d}-${n}`) || form.has(`to-${d}-${n}`); n++) {
      const from = text(`from-${d}-${n}`);
      const to = text(`to-${d}-${n}`);
      if (!from && !to) continue;
      if (!from || !to || to <= from) refuse("order");
      slots.push({ weekday: d, starts_at: from, ends_at: to });
    }
  }

  if (!cancel && slots.length === 0) refuse("empty");

  // an office booking that starts after the 1st would be rebooked from the 1st at full fee: only the office changes it
  const now = (await parentCare(me.id, `${month}-01`)).find((r) => r.child_id === child);
  if (now?.slots.some((s) => s.from_on > `${month}-01`)) refuse("office");

  let refused: Refusal | null = null;
  try {
    await sql`select pii.parent_book_care(${me.id}, ${child}, ${text("campus") || null}, ${`${month}-01`}::date, ${sql.json(slots)})`;
  } catch (e) {
    const err = e as { code?: string; message?: string };
    const says = (err.message ?? "").toLowerCase();
    if (err.code === "42501" || err.code === "23505" || err.code === "22007" || err.code === "22008") refused = "failed";
    else if (says.includes("closed") || says.includes("open on")) refused = "closed";
    else if (says.includes("ends after it starts")) refused = "order";
    else if (says.includes("daycare is open")) refused = "hours";
    else if (says.includes("minute steps")) refused = "steps";
    else if (says.includes("overlap")) refused = "overlap";
    else if (err.code === "P0001" || err.code === "22P02" || err.code === "23514") refused = "failed";
    else throw e;
  }
  if (refused) refuse(refused);
  back(`done=${cancel ? "cancelled" : "booked"}`);
}

/** "Not continuing in <Month>" (ADR 0174 item 3): the parent's reply that the child stops daycare. form: `month`,
 *  `child`, `campus` (last month's). The database's own cancel with no slots through `pii.parent_book_care` (own child, inside the
 *  window; the cancelled version is the reply the office sees). Then `redirect` to the page, or `?refused=failed|office|closed`. */
export async function notContinuing(form: FormData): Promise<void> {
  const me = await requireParent();
  const text = (name: string) => String(form.get(name) ?? "").trim();
  const month = text("month");
  const child = text("child");
  const back = (q: string): never => redirect(`/parent/care/${month}/${child}${q ? `?${q}` : ""}`);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) back("refused=failed");
  // the precondition, checked here as `bookCare` checks its own: nothing booked this month (a cancelled one is already the
  // answer: go back quietly), and last month's booking stands or its week waits here to be confirmed (ADR 0282)
  const now = (await parentCare(me.id, `${month}-01`)).find((r) => r.child_id === child);
  if (!now) return back("refused=failed");
  if (now.status === "cancelled") return back("");
  if (now.status === "booked") return back("refused=office");
  const [py, pm] = month.split("-").map(Number);
  const prev = `${pm === 1 ? py - 1 : py}-${String(pm === 1 ? 12 : pm - 1).padStart(2, "0")}-01`;
  const before = (await parentCare(me.id, prev)).find((r) => r.child_id === child);
  if (now.status !== "proposed" && before?.status !== "booked") return back("refused=failed");
  let refused: Refusal | null = null;
  try {
    await sql`select pii.parent_book_care(${me.id}, ${child}, ${text("campus") || null}, ${`${month}-01`}::date, ${sql.json([])})`;
  } catch (e) {
    const err = e as { code?: string; message?: string };
    const says = (err.message ?? "").toLowerCase();
    if (says.includes("closed") || says.includes("open on")) refused = "closed";
    else if (["42501", "23505", "23514", "22P02", "P0001"].includes(err.code ?? "")) refused = "failed";
    else throw e;
  }
  back(refused ? `refused=${refused}` : "");
}
