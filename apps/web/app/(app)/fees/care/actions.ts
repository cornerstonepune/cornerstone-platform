"use server";

import { mustHold } from "@/lib/rights";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { namesMayShow, school } from "@/lib/queries-coordinator";
import { feeHome } from "../answers";
import { takenElsewhere } from "../reference";
import { refusalOf, ZONE } from "./data";

// SO-care, the office's writes (ticket #1137). Each one: `requireStaff()` then `namesMayShow()` in its own body, then
// one call of the database's own function, never a write of `fee_payment` or `fee_charge` here.
const HERE = "/fees/care";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONEY = /^\d+(\.\d{1,2})?$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const WHOLE = /^\d+$/;
const text = (form: FormData, k: string) => String(form.get(k) ?? "").trim();
/** Where a form answers: the family's own page it was pressed on (ADR 0334), which reads `care_said` and `care_refused`; else this desk, on the tab it came from. */
type Go = (p: Record<string, string>) => never;
const answers = (form: FormData): Go => {
  const home = feeHome(text(form, "from"));
  return (p: Record<string, string>): never => {
    if (!home) return redirect(`${HERE}?${new URLSearchParams(p)}`);
    const said = Object.entries(p).flatMap(([k, v]) => (k === "done" ? [[k, v]] : ["said", "refused", "charged", "claim"].includes(k) ? [[`care_${k}`, v]] : []));
    return redirect(`${home}&${new URLSearchParams(said)}`);
  };
};
const wordsOf = (e: unknown) => String((e as { message?: string })?.message ?? "");

/** Accept (records the amount that reached the bank) or reject (with a reason the parent reads) one claim:
 *  `payment_claim_decide(school, claim, accept, amount, reason, me.email)`. */
export async function decideClaim(form: FormData): Promise<void> {
  const go: Go = answers(form);
  const me = await requireStaff();
  await mustHold("care");
  if (!(await namesMayShow())) redirect(HERE);
  const id = text(form, "claim");
  const keep = { claim: id };
  if (!UUID.test(id)) go({ refused: "gone" });
  const accept = text(form, "accept") === "1";
  const [row] = await sql<{ status: string; amount: string }[]>`
    select status, amount::text from pii.payment_claim where id = ${id} and tenant_id = ${school()}`;
  if (!row) go({ refused: "gone", ...keep });
  if (row.status !== "submitted") go({ refused: "done", ...keep });
  const amount = text(form, "amount") || row.amount;
  const reason = text(form, "reason");
  if (accept && !(MONEY.test(amount) && Number(amount) > 0)) go({ refused: "amount", ...keep });
  if (accept && !form.get("shared")) {
    // one bank reference is one transfer (ADR 0304)
    const claim = await sql<{ family: string; reference: string }[]>`select family_id::text as family, reference from pii.payment_claim where id = ${id} and tenant_id = ${school()}`;
    if ((await takenElsewhere([...claim])).length) go({ refused: "twin", ...keep });
  }
  if (!accept && (reason.length < 1 || reason.length > 300)) go({ refused: "note", ...keep });
  try {
    await sql`select payment_claim_decide(${school()}, ${id}, ${accept}, ${accept ? amount : null}, ${accept ? null : reason}, ${me.email})`;
  } catch (e) {
    if (/decided once/.test(wordsOf(e))) go({ refused: "done", ...keep });
    if (/no such claim/.test(wordsOf(e))) go({ refused: "gone", ...keep });
    const refused = refusalOf(e);
    if (!refused) throw e;
    go({ refused, ...keep });
  }
  revalidatePath(HERE);
  // the payment just recorded, so its receipt is the next thing the page offers
  const [paid] = accept ? await sql<{ id: string | null }[]>`select fee_payment_id::text as id from pii.payment_claim where id = ${id} and tenant_id = ${school()}` : [];
  go({ said: accept ? "accepted" : "rejected", ...keep, ...(paid?.id && feeHome(text(form, "from")) ? { done: paid.id } : {}) });
}

/** Change or cancel (no slots) a child's booking after the window: `care_book(school, child, campus, month, slots, me.email, true)`. */
export async function changeBooking(form: FormData): Promise<void> {
  const go: Go = answers(form);
  const me = await requireStaff();
  await mustHold("care");
  if (!(await namesMayShow())) redirect(HERE);
  const month = text(form, "month");
  const back = { show: "bookings", month };
  if (!MONTH.test(month)) go({ refused: "month", show: "bookings" });
  const cancel = text(form, "cancel") === "1";
  const child = text(form, "child");
  const [campus] = UUID.test(child)
    ? await sql<{ id: string }[]>`select id::text from campus where tenant_id = ${school()} and (id::text = ${text(form, "campus")} or name = ${text(form, "campus")}) limit 1`
    : [];
  if (!campus) go({ refused: "child", ...back });
  // a booking that began part-way through the month keeps its start date (and so its slabs)
  const fromOn = text(form, "from_on");
  const start = /^\d{4}-\d{2}-\d{2}$/.test(fromOn) && fromOn.startsWith(month) ? { from_on: fromOn } : {};
  // each day's own ranges, exactly as the form shows them (`start<weekday>` beside `end<weekday>`); an empty pair is no range
  const slots = cancel ? [] : [1, 2, 3, 4, 5].flatMap((weekday) => {
    const ends = form.getAll(`end${weekday}`).map(String);
    return form.getAll(`start${weekday}`).map(String).flatMap((starts_at, i) => (starts_at || ends[i] ? [{ weekday, starts_at, ends_at: ends[i] ?? "", ...start }] : []));
  });
  if (!cancel && (!slots.length || slots.some((s) => !CLOCK.test(s.starts_at) || !CLOCK.test(s.ends_at) || s.ends_at <= s.starts_at))) go({ refused: "choose", ...back });
  try {
    await sql`select care_book(${school()}, ${child}, ${campus.id}, ${`${month}-01`}::date, ${sql.json(slots)}, ${me.email}, true)`;
  } catch (e) {
    const refused = refusalOf(e, true);
    if (!refused) throw e;
    go({ refused, ...back });
  }
  revalidatePath(HERE);
  go({ said: cancel ? "cancelled" : "booked", ...back });
}

/** Joins a club for a child whose parent said yes to the office, any day of the window: `club_place_set(school, child, club, month, true, me.email, true)`. */
export async function joinClub(form: FormData): Promise<void> {
  const go: Go = answers(form);
  const me = await requireStaff();
  await mustHold("care");
  if (!(await namesMayShow())) redirect(HERE);
  const [month, child, club] = [text(form, "month"), text(form, "child"), text(form, "club")];
  const back = { show: "clubs", month };
  if (!MONTH.test(month)) go({ refused: "month", show: "clubs" });
  if (!UUID.test(child) || !UUID.test(club)) go({ refused: "child", ...back });
  try {
    await sql`select club_place_set(${school()}, ${child}, ${club}, ${`${month}-01`}::date, true, ${me.email}, true)`;
  } catch (e) {
    const refused = refusalOf(e, true);
    if (!refused) throw e;
    go({ refused, ...back });
  }
  revalidatePath(HERE);
  go({ said: "joined", ...back });
}

/** The late fee, one press (ADR 0174 item 1): `care_late_fee(school, booking, today, me.email)` charges what the database says is
 *  due, once; nothing due charges nothing. The page shows the same number beforehand (the engine's `care_late_fee_due`). */
export async function chargeLateFee(form: FormData): Promise<void> {
  const go: Go = answers(form);
  await mustHold("care");
  const me = await requireStaff();
  if (!(await namesMayShow())) redirect(HERE);
  const month = text(form, "month");
  const booking = text(form, "booking");
  const back = { show: "bookings", month };
  if (!MONTH.test(month)) go({ refused: "month", show: "bookings" });
  if (!UUID.test(booking)) go({ refused: "gone", ...back });
  let charged = 0;
  try {
    const [r] = await sql<{ n: string }[]>`select care_late_fee(${school()}, ${booking}, (now() at time zone ${ZONE()})::date, ${me.email})::text as n`;
    charged = Number(r?.n ?? 0);
  } catch (e) {
    if (/late fee is for the booking that stands|not a booking of this school/.test(wordsOf(e))) go({ refused: "late", ...back });
    const refused = refusalOf(e);
    if (!refused) throw e;
    go({ refused, ...back });
  }
  revalidatePath(HERE);
  go(charged > 0 ? { said: "late", charged: String(charged), ...back } : { said: "nolate", ...back });
}

/** A new rate row from a month (an old row is never edited), or the booking window's new value. */
export async function saveRates(form: FormData): Promise<void> {
  const go: Go = answers(form);
  const me = await requireStaff();
  await mustHold("care");
  if (!(await namesMayShow())) redirect(HERE);
  const bad = (refused: string): never => go({ refused, show: "rates" });
  if (text(form, "what") === "window") {
    const [a, b] = [text(form, "opens_on_day"), text(form, "closes_on_day")];
    const win = { opens_on_day: Number(a), closes_on_day: Number(b), opens_at: text(form, "opens_at"), closes_at: text(form, "closes_at"), step_minutes: Number(text(form, "step_minutes")) };
    if (![a, b].every((n) => WHOLE.test(n) && Number(n) >= 1 && Number(n) <= 28) || win.opens_on_day > win.closes_on_day) bad("window");
    if (!CLOCK.test(win.opens_at) || !CLOCK.test(win.closes_at) || win.opens_at >= win.closes_at) bad("opening");
    if (![5, 10, 15, 30, 60].includes(win.step_minutes)) bad("step");
    await sql`update config set value = ${sql.json(win)}, updated_at = now() where tenant_id = ${school()} and key = 'care.booking_window'`;
    revalidatePath(HERE);
    go({ said: "window", show: "rates" });
  }
  const [from, to, rupees, month] = [text(form, "from_months"), text(form, "to_months"), text(form, "rupees"), text(form, "from")];
  if (!WHOLE.test(from) || (to !== "" && !(WHOLE.test(to) && Number(to) > Number(from)))) bad("ages");
  if (!MONEY.test(rupees) || Number(rupees) <= 0) bad("rate");
  const [next] = await sql<{ ok: boolean }[]>`select (${MONTH.test(month) ? `${month}-01` : null}::date > date_trunc('month', now() at time zone ${ZONE()})::date) as ok`;
  if (!next?.ok) bad("later");
  try {
    await sql`
      insert into care_rate (tenant_id, from_months, to_months, rupees_per_daily_hour, effective_from, recorded_by)
      values (${school()}, ${Number(from)}, ${to === "" ? null : Number(to)}, ${rupees}, ${`${month}-01`}::date, ${me.email})`;
  } catch (e) {
    const refused = refusalOf(e);
    if (!refused) throw e;
    go({ refused, show: "rates" });
  }
  revalidatePath(HERE);
  go({ said: "rate", show: "rates" });
}
