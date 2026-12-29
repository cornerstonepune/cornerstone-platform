/**
 * The rows for SO-care's office desk tests (/fees/care, frames 8–9; ticket #1137; ADR 0159). Two made-up families
 * (tests/family-rows.ts), lines dated from the school's today so the numbers never depend on the calendar:
 *   - this family (`tag`): Arjun's "Seat confirmation" ₹25,000 due 10 days ago, Riya's ₹15,000 due 5 days ago, and one
 *     transfer of ₹10,000 two days ago. Owed now ₹30,000. The mother (Priya<tag> Testfamily) claims ₹25,000 paid
 *     yesterday, reference `UTRC<tag>` (₹5,000 short), and ₹1,000, reference `UTRD<tag>`.
 *   - the booked family (`B<tag>`): Riya, born 15 Jan 2023 (over 3 years: ₹2,000 a daily hour), booked by the office at
 *     Neev for June 2027, Monday to Friday 13:30–17:30: 4 hours a day, ₹8,000, not paid.
 * Money, claims and bookings are never deleted; `forgetCareDesk` takes the made-up children out of the school.
 */
import { DAY_MONTH, dashed } from "../lib/week";
import type postgres from "postgres";
import { aFamily, type FamilyRows } from "./family-rows";

type Sql = postgres.Sql;

export type CareDeskRows = FamilyRows & {
  tenant: string;
  mother: string;
  claim: string; // ₹25,000, UTRC<tag>
  second: string; // ₹1,000, UTRD<tag>
  paidOn: string; // ISO, both claims
  booked: FamilyRows;
};

export const MONTH = "2027-06";

/** "YYYY-MM-DD", `days` from the school's today. */
export const dayFrom = async (sql: Sql, tenant: string, days: number): Promise<string> =>
  (await sql<{ d: string }[]>`select (internal.school_day(${tenant}, now()) + ${days}::int)::text as d`)[0].d;

/** A date as the desk writes it: "20-Dec-2026" (lib/money-claims.ts dayWords). */
export const dayWords = (iso: string): string =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).replace(DAY_MONTH, dashed);

export async function aCareDesk(sql: Sql, tag: string): Promise<CareDeskRows> {
  // a spec run alone on a fresh copy has no school year yet (as tests/parent-desk-rows.ts makes it)
  await sql`
    insert into academic_year (tenant_id, label, starts_on, ends_on)
    select t.id, '2031-32', '2026-01-01', '2032-03-31' from tenant t
    where not exists (
      select 1 from academic_year y where y.tenant_id = t.id and internal.school_day(t.id, now()) between y.starts_on and y.ends_on)
    on conflict (tenant_id, label) do nothing`;
  const f = await aFamily(sql, tag);
  const booked = await aFamily(sql, `B${tag}`);
  const [{ tenant, plan, neev }] = await sql<{ tenant: string; plan: string; neev: string }[]>`
    select f.tenant_id as tenant, p.id as plan, c.id as neev from family f
    join fee_plan p on p.tenant_id = f.tenant_id and p.year_label = '2027-28'
    join campus c on c.tenant_id = f.tenant_id and c.name = 'Neev'
    where f.id = ${f.family}`;
  const line = async (child: string, amount: number, days: number) => sql`
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, label, amount, due_on, recorded_by)
    values (${tenant}, ${plan}, ${f.family}, ${child}, 'instalment', 1, 'Seat confirmation', ${amount},
            ${await dayFrom(sql, tenant, days)}::date, 'a browser test')`;
  await line(f.arjun, 25000, -10);
  await line(f.riya, 15000, -5);
  await sql`
    insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, recorded_by)
    values (${tenant}, ${f.family}, 10000, ${await dayFrom(sql, tenant, -2)}::date, 'transfer', ${`UTR${tag}`}, 'a browser test')`;
  const [{ id: mother }] = await sql<{ id: string }[]>`
    select p.id from parent p join pii.parent pp on pp.parent_id = p.id where p.family_id = ${f.family} and pp.first_name = ${`Priya${tag}`}`;
  const paidOn = await dayFrom(sql, tenant, -1);
  const claimOf = async (amount: number, reference: string) =>
    (await sql<{ id: string }[]>`
      select pii.parent_claim_payment(${mother}, ${amount}, ${paidOn}::date, ${reference}, gen_random_uuid())::text as id`)[0].id;
  const claim = await claimOf(25000, `UTRC${tag}`);
  const second = await claimOf(1000, `UTRD${tag}`);

  await sql`update pii.child set birthday = '2023-01-15' where child_id = ${booked.riya}`;
  const week = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, starts_at: "13:30", ends_at: "17:30" }));
  await sql`select care_book(${tenant}, ${booked.riya}, ${neev}, ${`${MONTH}-01`}::date, ${sql.json(week)}, 'a browser test', true)`;
  return { ...f, tenant, mother, claim, second, paidOn, booked };
}

/** The family's balance as the fee account holds it (charges minus payments). */
export const balanceOf = async (sql: Sql, family: string): Promise<number> =>
  Number((await sql<{ b: string }[]>`select balance::text as b from fee_account where family_id = ${family}`)[0].b);

export async function forgetCareDesk(sql: Sql, d: CareDeskRows): Promise<void> {
  // money, claims and bookings are never deleted: the made-up children leave the school (as tests/fee-rows.ts does)
  await sql`update child set active = false where id in ${sql([d.riya, d.arjun, d.booked.riya, d.booked.arjun])}`;
}
