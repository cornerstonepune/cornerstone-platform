/**
 * The rows for SO-care's Pay page tests (ticket #1136; ADR 0159 item 6, ADR 0169): two made-up families (tests/family-rows.ts),
 * each with its mother, and lines dated from the school's today so the page's numbers never depend on the calendar:
 *   - this family: Arjun's "Seat confirmation" ₹25,000 due 10 days ago, Riya's ₹25,000 due 5 days ago, Riya's "1st instalment"
 *     ₹52,500 due in 30 days (not due now), and one transfer of ₹10,000. Due now ₹40,000: Arjun ₹15,000 (the payment covers
 *     the oldest line first), Riya ₹25,000.
 *   - the other family (tag `X<tag>`): Arjun's ₹30,000 due 4 days ago and the mother's claim of it, reference `OTHER<tag>`.
 * Money and claims are never deleted (append-only); `forgetPay` takes the made-up children out of the school.
 */
import type postgres from "postgres";
import { aFamily, type FamilyRows } from "./family-rows";

type Sql = postgres.Sql;

export type PayRows = FamilyRows & {
  tenant: string;
  today: string;
  mother: string;
  other: FamilyRows;
  otherMother: string;
  otherReference: string;
};

const mother = async (sql: Sql, f: FamilyRows): Promise<string> =>
  (
    await sql<{ id: string }[]>`
      select p.id from parent p join pii.parent pp on pp.parent_id = p.id
      where p.family_id = ${f.family} and pp.first_name = ${`Priya${f.tag}`}`
  )[0].id;

/** "YYYY-MM-DD", `days` from the school's today. */
export const dayFrom = async (sql: Sql, tenant: string, days: number): Promise<string> =>
  (await sql<{ d: string }[]>`select (internal.school_day(${tenant}, now()) + ${days}::int)::text as d`)[0].d;

export async function aPay(sql: Sql, tag: string): Promise<PayRows> {
  // a spec run alone on a fresh copy has no school year yet (as tests/parent-desk-rows.ts makes it)
  await sql`
    insert into academic_year (tenant_id, label, starts_on, ends_on)
    select t.id, '2031-32', '2026-01-01', '2032-03-31' from tenant t
    where not exists (
      select 1 from academic_year y where y.tenant_id = t.id and internal.school_day(t.id, now()) between y.starts_on and y.ends_on)
    on conflict (tenant_id, label) do nothing`;
  const f = await aFamily(sql, tag);
  const other = await aFamily(sql, `X${tag}`);
  const [{ tenant, plan }] = await sql<{ tenant: string; plan: string }[]>`
    select f.tenant_id as tenant, p.id as plan from family f join fee_plan p on p.tenant_id = f.tenant_id and p.year_label = '2027-28'
    where f.id = ${f.family}`;
  const line = async (family: string, child: string, label: string, seq: number, amount: number, days: number) => sql`
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, label, amount, due_on, recorded_by)
    values (${tenant}, ${plan}, ${family}, ${child}, 'instalment', ${seq}, ${label}, ${amount}, ${await dayFrom(sql, tenant, days)}::date,
            'a browser test')`;
  await line(f.family, f.arjun, "Seat confirmation", 1, 25000, -10);
  await line(f.family, f.riya, "Seat confirmation", 1, 25000, -5);
  await line(f.family, f.riya, "1st instalment", 2, 52500, 30);
  await sql`
    insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, recorded_by)
    values (${tenant}, ${f.family}, 10000, ${await dayFrom(sql, tenant, -2)}::date, 'transfer', ${`UTR${tag}`}, 'a browser test')`;
  await line(other.family, other.arjun, "Seat confirmation", 1, 30000, -4);
  const otherMother = await mother(sql, other);
  const otherReference = `OTHER${tag}`;
  await sql`
    select pii.parent_claim_payment(${otherMother}, 30000, ${await dayFrom(sql, tenant, -1)}::date, ${otherReference}, gen_random_uuid())`;
  return { ...f, tenant, today: await dayFrom(sql, tenant, 0), mother: await mother(sql, f), other, otherMother, otherReference };
}

/** The family's claims as the database holds them, newest first. */
export async function claimsOf(sql: Sql, family: string) {
  return sql<{ id: string; parent_id: string; amount: string; reference: string; status: string; screenshot_id: string }[]>`
    select id, parent_id, amount::text, reference, status, screenshot_id::text from pii.payment_claim
    where family_id = ${family} order by created_at desc, id`;
}

/** A tiny real PNG (1 × 1, white): what a phone's screenshot is, as far as the page and the store can tell. */
export const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==",
  "base64",
);

export async function forgetPay(sql: Sql, d: PayRows): Promise<void> {
  // both families hold money or a claim, which are never deleted: their children leave the school (as tests/fee-rows.ts does)
  await sql`update child set active = false where id in ${sql([d.riya, d.arjun, d.other.riya, d.other.arjun])}`;
}
