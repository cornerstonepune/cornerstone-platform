/**
 * The daycare rows for SO-care's parent tests (ticket #1135; ADR 0159): the parent desk's made-up families
 * (tests/parent-desk-rows.ts), a fee plan over this month and next (a `copied` plan, as the engine's care tests make one,
 * when none covers them), Riya's birthday (over 3 in next month: ₹2,000 a month per daily hour), and the booking window held
 * open for next month whatever today's date (`closes_on_day` 31, as tests/holdout/test_care_money_hidden.py does), put back
 * by `forgetCare`. Bookings and charges are append-only: they stay, on children that leave the school.
 */
import type postgres from "postgres";
import { aDesk, forgetDesk, type DeskRows } from "./parent-desk-rows";

type Sql = postgres.Sql;

export type CareRows = DeskRows & {
  /** "YYYY-MM-01" of the school's today's month and of the month after */
  thisMonth: string;
  nextMonth: string;
  neev: string;
  gurukul: string;
  /** the window's config value before the test held it open */
  window: unknown;
};

/** "2027-01-01" → "2027-01", the address's month. */
export const ym = (month: string) => month.slice(0, 7);
/** "2027-01-01" → "January" / "January 2027", as the page names a month (en-GB). */
export const monthName = (month: string, year = false) =>
  new Date(`${month}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });

export async function aCare(sql: Sql, tag: string): Promise<CareRows> {
  const d = await aDesk(sql, tag);
  const [{ thisMonth, nextMonth }] = await sql<{ thisMonth: string; nextMonth: string }[]>`
    select date_trunc('month', internal.school_day(${d.tenant}, now()))::date::text as "thisMonth",
           (date_trunc('month', internal.school_day(${d.tenant}, now())) + interval '1 month')::date::text as "nextMonth"`;
  for (const m of [thisMonth, nextMonth]) {
    await sql`
      insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent, pay_in_full_percent, benefit_cap,
                            late_fee_per_day, referral_amount, switching_months, match_days, rules)
      select ${d.tenant}, ${`care test ${m}`}, ${m}::date, (${m}::date + interval '1 year' - interval '1 day')::date, 0, 0, 0, 0, 0, 0, 0, 'copied'
      where not exists (select 1 from fee_plan where tenant_id = ${d.tenant} and ${m}::date between starts_on and ends_on)
      on conflict do nothing`;
  }
  await sql`update pii.child set birthday = (${nextMonth}::date - interval '5 years')::date where child_id = ${d.riya}`;
  const campus = async (name: string) => (await sql<{ id: string }[]>`select id from campus where tenant_id = ${d.tenant} and name = ${name}`)[0].id;
  const [{ value }] = await sql<{ value: unknown }[]>`select value from config where tenant_id = ${d.tenant} and key = 'care.booking_window'`;
  await holdWindow(sql, d.tenant, 31);
  return { ...d, thisMonth, nextMonth, neev: await campus("Neev"), gurukul: await campus("Gurukul"), window: value };
}

/** Sets the window's `closes_on_day`: 31 holds next month's window open all this month (and this month's closed); 0 closes
 *  next month's too (it then closed on the last day of last month). */
export async function holdWindow(sql: Sql, tenant: string, closesOnDay: number): Promise<void> {
  await sql`
    update config set value = jsonb_set(value, '{closes_on_day}', ${sql.json(closesOnDay)})
    where tenant_id = ${tenant} and key = 'care.booking_window'`;
}

/** The office books a month for a child (`care_book` with p_office: any month, window or not) → the version's id. */
export async function officeBooks(
  sql: Sql,
  d: CareRows,
  child: string,
  campus: string,
  month: string,
  slots: { weekday: number; starts_at: string; ends_at: string }[],
): Promise<string> {
  const [{ id }] = await sql<{ id: string }[]>`
    select care_book(${d.tenant}, ${child}, ${campus}, ${month}::date, ${sql.json(slots)}, 'a browser test', true) as id`;
  return id;
}

/** The live booking of a child's month as the database holds it, or null. */
export async function liveBooking(sql: Sql, child: string, month: string) {
  const rows = await sql<{ status: string; fee: string | null; campus_id: string; by_office: boolean }[]>`
    select status, fee::text, campus_id, by_office from care_booking k
    where child_id = ${child} and month = ${month}::date and not exists (select 1 from care_booking n where n.supersedes = k.id)`;
  return rows[0] ?? null;
}

export async function forgetCare(sql: Sql, d: CareRows): Promise<void> {
  await sql`update config set value = ${sql.json(d.window as postgres.JSONValue)} where tenant_id = ${d.tenant} and key = 'care.booking_window'`;
  await forgetDesk(sql, d);
}
