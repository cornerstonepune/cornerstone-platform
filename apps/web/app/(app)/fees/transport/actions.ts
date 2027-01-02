"use server";

import { mustHold } from "@/lib/rights";
import { feeHome } from "../answers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { namesMayShow, school } from "@/lib/queries-coordinator";

// The bus and the fees added to a child (ADR 0272), pressed on the family's page, and the bus routes, kept with the prices in School setup (ADR 0338). Each one: `requireStaff()`, the right, `namesMayShow()`,
// then one call of the database's own function (or, for a route, one row the office keeps). Money is never written here.
const HERE = "/setup/care";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONEY = /^\d{1,8}(\.\d{1,2})?$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TYPES = ["registration", "admission", "seat", "annual_fee", "late_fee", "referral", "switching", "other"] as const;
const text = (form: FormData, k: string) => String(form.get(k) ?? "").trim();
const money = (form: FormData, k: string) => text(form, k).replace(/[,\s₹]/g, "");
const with_ = (to: string, said: string) => `${to}${to.includes("?") ? "&" : "?"}${said}`;
/** The page a form came from: the daycare and bus prices, or the family's own page. Anything else goes to the prices. */
const back = (form: FormData) => {
  const from = text(form, "from");
  return feeHome(from) ?? HERE;
};
/** A database refusal → the short code the page words (its hint); anything else is thrown. */
const hintOf = (e: unknown): string | null => {
  const err = e as { code?: string; hint?: string };
  if (err?.code === "42501") return "child";
  if (err?.code === "23505") return "route_name";
  if (typeof err?.code === "string" && /^(P0|22|23)/.test(err.code)) return err.hint || "charge_other";
  return null;
};
async function run(to: string, call: () => Promise<unknown>, said: string): Promise<never> {
  try {
    await call();
  } catch (e) {
    const h = hintOf(e);
    if (!h) throw e;
    redirect(with_(to, `refused=${h}`));
  }
  revalidatePath("/fees", "layout");
  revalidatePath(HERE);
  return redirect(with_(to, `done=${said}`));
}
/** Names may show here (each action asks `requireStaff` and its right itself first). */
async function namesOrBack() {
  if (!(await namesMayShow())) redirect("/fees");
}

/** Add a route, or change one's name, stops, fee or whether it runs. A new fee applies to months charged after it. */
export async function saveRoute(form: FormData): Promise<void> {
  const me = await requireStaff();
  await mustHold("fees");
  await namesOrBack();
  const to = back(form);
  const id = text(form, "id");
  const name = text(form, "name");
  const stops = text(form, "stops");
  const fee = money(form, "fee");
  const active = text(form, "active") !== "0";
  if (!name || name.length > 80) redirect(with_(to, "refused=route_words"));
  if (!MONEY.test(fee) || Number(fee) <= 0) redirect(with_(to, "refused=charge_amount"));
  await run(
    to,
    () =>
      UUID.test(id)
        ? sql`update transport_route set name = ${name}, stops = ${stops}, monthly_fee = ${fee}, active = ${active}, updated_at = now()
              where id = ${id} and tenant_id = ${school()}`
        : sql`insert into transport_route (tenant_id, name, stops, monthly_fee, recorded_by) values (${school()}, ${name}, ${stops}, ${fee}, ${me.email})`,
    UUID.test(id) ? "route_saved" : "route_added",
  );
}

/** Put a child on a route from a month (a child on another route moves), or stop their transport from a month. */
export async function setTransport(form: FormData): Promise<void> {
  const me = await requireStaff();
  await mustHold("fees");
  await namesOrBack();
  const to = back(form);
  const child = text(form, "child");
  const route = text(form, "route");
  const month = text(form, "month");
  const join = text(form, "join") !== "0";
  if (!UUID.test(child) || (join && !UUID.test(route))) redirect(with_(to, "refused=child"));
  if (!MONTH.test(month)) redirect(with_(to, "refused=transport_bad_month"));
  await run(
    to,
    () => sql`select transport_place_set(${school()}, ${child}, ${join ? route : null}::uuid, ${`${month}-01`}::date, ${join}, ${text(form, "stop")}, ${me.email})`,
    join ? "on_route" : "stopped",
  );
}

/** One line of the fee document added to a child's year. A benefit (money off) is a fee away from the plan's: the founders' right. */
export async function addCharge(form: FormData): Promise<void> {
  const type = text(form, "type") as (typeof TYPES)[number];
  const me = await requireStaff();
  await mustHold("fees");
  await namesOrBack();
  if (type === "referral" || type === "switching") await mustHold("fee_terms");
  const to = back(form);
  const child = text(form, "child");
  const amount = money(form, "amount");
  const due = text(form, "due_on");
  if (!UUID.test(child)) redirect(with_(to, "refused=child"));
  if (!TYPES.includes(type)) redirect(with_(to, "refused=charge_type"));
  if (!MONEY.test(amount) || Number(amount) <= 0) redirect(with_(to, "refused=charge_amount"));
  if (!DAY.test(due)) redirect(with_(to, "refused=charge_due"));
  if (type === "other" && !text(form, "label")) redirect(with_(to, "refused=charge_label"));
  await run(
    // added while raising an invoice: the window opens again with it on the list
    text(form, "invoice") ? with_(to, `invoice=${due}`) : to,
    () => sql`select fee_add_charge(${school()}, ${child}, ${text(form, "year")}, ${type}, ${amount}, ${due}::date, ${text(form, "label") || null}, ${text(form, "note") || null}, ${me.email})`,
    "charge_added",
  );
}

/** A child placed in the office's year (2026-27): grade, campus, joining date and why. The year's lines are then added one by one. */
export async function placeInYear(form: FormData): Promise<void> {
  const me = await requireStaff();
  await mustHold("fees");
  await namesOrBack();
  const to = back(form);
  const child = text(form, "child");
  const campus = text(form, "campus");
  const joined = text(form, "joined_on");
  if (!UUID.test(child) || !UUID.test(campus)) redirect(with_(to, "refused=child"));
  if (!DAY.test(joined)) redirect(with_(to, "refused=place_date"));
  await run(
    to,
    () => sql`select year_place(${school()}, ${child}, ${text(form, "year")}, ${text(form, "grade")}, ${campus}::uuid, ${joined}::date, ${text(form, "note")}, ${me.email})`,
    "placed",
  );
}
