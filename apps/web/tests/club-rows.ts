/**
 * The club rows for SO-care frame 7's parent tests (ticket #1138; ADR 0159 items 12-13, ADR 0170): the parent desk's
 * made-up families (tests/parent-desk-rows.ts), a fee plan over next month (a `copied` plan, as the
 * engine's care tests make one, when none covers them), Riya four years and eleven months old next month (so "From age 5"
 * holds Chess shut), three made-up clubs named with the tag (Taekwondo ₹1,500 and Skating ₹1,500 from 3, Chess ₹1,800 from
 * 5), and the booking window held open for next month whatever today's date (`closes_on_day` 31), put back by
 * `forgetClubs`. Places and charges are append-only money: they stay, on children that leave the school; the clubs are
 * made inactive so no other test's parent sees them.
 */
import type postgres from "postgres";
import { aDesk, forgetDesk, type DeskRows } from "./parent-desk-rows";

type Sql = postgres.Sql;

export type ClubRows = DeskRows & {
  /** "YYYY-MM-01" of the month after the school's today */
  nextMonth: string;
  taekwondo: string;
  skating: string;
  chess: string;
  /** the window's config value before the test held it open */
  window: unknown;
};

/** "2027-01-01" → "January", as the page names a month (en-GB). */
export const monthName = (month: string) =>
  new Date(`${month}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });

export async function aClubs(sql: Sql, tag: string): Promise<ClubRows> {
  const d = await aDesk(sql, tag);
  const [{ nextMonth }] = await sql<{ nextMonth: string }[]>`
    select (date_trunc('month', internal.school_day(${d.tenant}, now())) + interval '1 month')::date::text as "nextMonth"`;
  await sql`
    insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent, pay_in_full_percent, benefit_cap,
                          late_fee_per_day, referral_amount, switching_months, match_days, rules)
    select ${d.tenant}, ${`club test ${nextMonth}`}, ${nextMonth}::date, (${nextMonth}::date + interval '1 year' - interval '1 day')::date, 0, 0, 0, 0, 0, 0, 0, 'copied'
    where not exists (select 1 from fee_plan where tenant_id = ${d.tenant} and ${nextMonth}::date between starts_on and ends_on)
    on conflict do nothing`;
  // 59 months on the day before next month's 1st: over 3, under 5
  await sql`update pii.child set birthday = (${nextMonth}::date - interval '5 years')::date where child_id = ${d.riya}`;
  await sql`update pii.child set birthday = '2019-03-04' where child_id = ${d.arjun}`;
  const [{ neev }] = await sql<{ neev: string }[]>`select id as neev from campus where tenant_id = ${d.tenant} and name = 'Neev'`;
  const club = async (name: string, fee: number, minMonths: number, days: number[], from: string, to: string) => {
    const [{ id }] = await sql<{ id: string }[]>`
      insert into club (tenant_id, campus_id, name, min_age_months, monthly_fee)
      values (${d.tenant}, ${neev}, ${`${name}${tag}`}, ${minMonths}, ${fee}) returning id`;
    for (const day of days) {
      await sql`insert into club_session (club_id, tenant_id, weekday, starts_at, ends_at) values (${id}, ${d.tenant}, ${day}, ${from}, ${to})`;
    }
    return id;
  };
  const [{ value }] = await sql<{ value: unknown }[]>`select value from config where tenant_id = ${d.tenant} and key = 'care.booking_window'`;
  await holdWindow(sql, d.tenant, 31);
  return {
    ...d,
    nextMonth,
    taekwondo: await club("Taekwondo", 1500, 36, [2, 4], "15:00", "16:00"),
    skating: await club("Skating", 1500, 36, [2, 4], "16:00", "17:00"),
    chess: await club("Chess", 1800, 60, [1, 5], "15:00", "16:00"),
    window: value,
  };
}

/** Sets the window's `closes_on_day`: 31 holds next month's window open all this month; 0 closes it (it then closed on
 *  the last day of last month). */
export async function holdWindow(sql: Sql, tenant: string, closesOnDay: number): Promise<void> {
  await sql`
    update config set value = jsonb_set(value, '{closes_on_day}', ${sql.json(closesOnDay)})
    where tenant_id = ${tenant} and key = 'care.booking_window'`;
}

/** The office puts a child in a club from a month (`club_place_set` with p_office: any month), charging it → the place. */
export async function officeJoins(sql: Sql, d: ClubRows, child: string, club: string, month: string): Promise<string> {
  const [{ id }] = await sql<{ id: string }[]>`
    select club_place_set(${d.tenant}, ${child}, ${club}, ${month}::date, true, 'a browser test', true) as id`;
  return id;
}

/** A child's open places and club lines as the database holds them. */
export async function clubMoney(sql: Sql, child: string, club: string) {
  const places = await sql<{ id: string; from_month: string }[]>`
    select id, from_month::text from club_place where child_id = ${child} and club_id = ${club} and to_month is null`;
  const lines = await sql<{ kind: string; service: string | null; amount: string; service_month: string }[]>`
    select f.kind, f.service, f.amount::text, f.service_month::text from fee_charge f join club_place p on p.id = f.club_place_id
    where p.child_id = ${child} and p.club_id = ${club} order by f.created_at`;
  return { places: [...places], lines: [...lines] };
}

export async function forgetClubs(sql: Sql, d: ClubRows): Promise<void> {
  await sql`update config set value = ${sql.json(d.window as postgres.JSONValue)} where tenant_id = ${d.tenant} and key = 'care.booking_window'`;
  await sql`update club set active = false where id in ${sql([d.taekwondo, d.skating, d.chess])}`;
  await forgetDesk(sql, d);
}
