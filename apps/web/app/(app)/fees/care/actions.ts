"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { namesMayShow, school } from "@/lib/queries-coordinator";
import { ZONE } from "./data";

// SO-care, the office's writes (ticket #1137). Each one: `requireStaff()` then `namesMayShow()` in its own body, then
// one call of the database's own function, never a write of `fee_payment` or `fee_charge` here.
const HERE = "/fees/care";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONEY = /^\d+(\.\d{1,2})?$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const WHOLE = /^\d+$/;
const text = (form: FormData, k: string) => String(form.get(k) ?? "").trim();
const go = (to: string, p: Record<string, string>): never => redirect(`${to}?${new URLSearchParams(p)}`);
const codeOf = (e: unknown) => (e as { code?: string })?.code ?? "";
const wordsOf = (e: unknown) => String((e as { message?: string })?.message ?? "");

/** Accept (records the amount that reached the bank) or reject (with a reason the parent reads) one claim:
 *  `payment_claim_decide(school, claim, accept, amount, reason, me.email)`. */
export async function decideClaim(form: FormData): Promise<void> {
  const me = await requireStaff();
  if (!(await namesMayShow())) redirect(HERE);
  const id = text(form, "claim");
  const keep = { claim: id };
  if (!UUID.test(id)) go(HERE, { refused: "gone" });
  const accept = text(form, "accept") === "1";
  const [row] = await sql<{ status: string; amount: string }[]>`
    select status, amount::text from pii.payment_claim where id = ${id} and tenant_id = ${school()}`;
  if (!row) go(HERE, { refused: "gone", ...keep });
  if (row.status !== "submitted") go(HERE, { refused: "done", ...keep });
  const amount = text(form, "amount") || row.amount;
  const reason = text(form, "reason");
  if (accept && !(MONEY.test(amount) && Number(amount) > 0)) go(HERE, { refused: "amount", ...keep });
  if (!accept && (reason.length < 1 || reason.length > 300)) go(HERE, { refused: "note", ...keep });
  try {
    await sql`select payment_claim_decide(${school()}, ${id}, ${accept}, ${accept ? amount : null}, ${accept ? null : reason}, ${me.email})`;
  } catch (e) {
    if (/decided once/.test(wordsOf(e))) go(HERE, { refused: "done", ...keep });
    if (/no such claim/.test(wordsOf(e))) go(HERE, { refused: "gone", ...keep });
    throw e;
  }
  revalidatePath(HERE);
  go(HERE, { said: accept ? "accepted" : "rejected", ...keep });
}

/** Change or cancel (no slots) a child's booking after the window: `care_book(school, child, campus, month, slots, me.email, true)`. */
export async function changeBooking(form: FormData): Promise<void> {
  const me = await requireStaff();
  if (!(await namesMayShow())) redirect(HERE);
  const month = text(form, "month");
  const back = { show: "bookings", month };
  if (!MONTH.test(month)) go(HERE, { refused: "A month is YYYY-MM. Nothing was changed.", show: "bookings" });
  const cancel = text(form, "cancel") === "1";
  const child = text(form, "child");
  const [campus] = UUID.test(child)
    ? await sql<{ id: string }[]>`select id::text from campus where tenant_id = ${school()} and (id::text = ${text(form, "campus")} or name = ${text(form, "campus")}) limit 1`
    : [];
  if (!campus) go(HERE, { refused: "That child or campus was not found. Nothing was changed.", ...back });
  const days = [...new Set(form.getAll("days").map(String).filter((d) => /^[1-5]$/.test(d)))].map(Number).sort();
  const [from, to] = [text(form, "starts_at"), text(form, "ends_at")];
  if (!cancel && (!days.length || !CLOCK.test(from) || !CLOCK.test(to) || to <= from)) go(HERE, { refused: "Choose the days and a start before the end. Nothing was changed.", ...back });
  const slots = cancel ? [] : days.map((weekday) => ({ weekday, starts_at: from, ends_at: to }));
  try {
    await sql`select care_book(${school()}, ${child}, ${campus.id}, ${`${month}-01`}::date, ${sql.json(slots)}, ${me.email}, true)`;
  } catch (e) {
    if (codeOf(e) !== "P0001") throw e;
    const words = wordsOf(e).trim().replace(/[.\s]*$/, "");
    go(HERE, { refused: `${words.charAt(0).toUpperCase()}${words.slice(1)}. Nothing was changed.`, ...back });
  }
  revalidatePath(HERE);
  go(HERE, { said: cancel ? "cancelled" : "booked", ...back });
}

/** A new rate row from a month (an old row is never edited), or the booking window's new value. */
export async function saveRates(form: FormData): Promise<void> {
  const me = await requireStaff();
  if (!(await namesMayShow())) redirect(HERE);
  const bad = (what: string): never => go(HERE, { refused: `${what} Nothing was changed.`, show: "rates" });
  if (text(form, "what") === "window") {
    const [a, b] = [text(form, "opens_on_day"), text(form, "closes_on_day")];
    const win = { opens_on_day: Number(a), closes_on_day: Number(b), opens_at: text(form, "opens_at"), closes_at: text(form, "closes_at"), step_minutes: Number(text(form, "step_minutes")) };
    if (![a, b].every((n) => WHOLE.test(n) && Number(n) >= 1 && Number(n) <= 28) || win.opens_on_day > win.closes_on_day) bad("The window opens and closes on days 1 to 28, opening first.");
    if (!CLOCK.test(win.opens_at) || !CLOCK.test(win.closes_at) || win.opens_at >= win.closes_at) bad("Opening hours must start before they end.");
    if (![5, 10, 15, 30, 60].includes(win.step_minutes)) bad("A time is booked in 5, 10, 15, 30 or 60 minutes.");
    await sql`update config set value = ${sql.json(win)}, updated_at = now() where tenant_id = ${school()} and key = 'care.booking_window'`;
    revalidatePath(HERE);
    go(HERE, { said: "window", show: "rates" });
  }
  const [from, to, rupees, month] = [text(form, "from_months"), text(form, "to_months"), text(form, "rupees"), text(form, "from")];
  if (!WHOLE.test(from) || (to !== "" && !(WHOLE.test(to) && Number(to) > Number(from)))) bad("Ages are whole months, the upper one above the lower.");
  if (!MONEY.test(rupees) || Number(rupees) <= 0) bad("The rate must be a number above 0.");
  const [next] = await sql<{ ok: boolean }[]>`select (${MONTH.test(month) ? `${month}-01` : null}::date > date_trunc('month', now() at time zone ${ZONE()})::date) as ok`;
  if (!next?.ok) bad("A new rate starts from a month after this one.");
  try {
    await sql`
      insert into care_rate (tenant_id, from_months, to_months, rupees_per_daily_hour, effective_from, recorded_by)
      values (${school()}, ${Number(from)}, ${to === "" ? null : Number(to)}, ${rupees}, ${`${month}-01`}::date, ${me.email})`;
  } catch (e) {
    if (codeOf(e) !== "23505") throw e;
    go(HERE, { refused: "done", show: "rates" });
  }
  revalidatePath(HERE);
  go(HERE, { said: "rate", show: "rates" });
}
