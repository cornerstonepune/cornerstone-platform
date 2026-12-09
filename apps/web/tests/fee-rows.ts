/**
 * The fee account's rows for the School-OS F2 screens' browser tests (SO-fee-desk, SO-fees, SO-bank-tally; ADR 0144): F1's
 * made-up family (tests/family-rows.ts: Riya, next year K2, and Arjun, next year Grade 3) charged for 2027-28 as the fee
 * sheet says (Arjun 25,000 + 70,000 + 70,000; Riya 25,000 + 52,500 + 52,500 and a sibling benefit of −6,500), one transfer
 * of 25,000 and one cheque of 52,500 waiting to clear. Owed 2,88,500, paid 77,500, balance 2,11,000.
 * Money is never deleted (the tables are append-only): `forgetFees` only takes the made-up children out of the school, so
 * the rows stay as a tagged family nobody else's spec reads.
 */
import type postgres from "postgres";
import { aFamily, type FamilyRows } from "./family-rows";

type Sql = postgres.Sql;

export type FeeRows = FamilyRows & {
  tenant: string;
  plan: string;
  transfer: string;
  cheque: string;
  owed: number;
  paid: number;
  balance: number;
};

const one = async (q: Promise<{ id: string }[]>) => (await q)[0].id;

/** One payment of the made-up family, as the desk records it. */
export async function aPayment(
  sql: Sql,
  f: FeeRows,
  amount: number,
  route: "transfer" | "cheque" | "cash",
  reference: string,
  paidOn: string,
  bank: string | null = null,
): Promise<string> {
  return one(sql`
    insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, bank, recorded_by)
    values (${f.tenant}, ${f.family}, ${amount}, ${paidOn}, ${route}, ${reference}, ${bank}, 'a browser test') returning id`);
}

export async function aFeeAccount(sql: Sql, tag: string): Promise<FeeRows> {
  const family = await aFamily(sql, tag);
  const [{ tenant, plan }] = await sql<{ tenant: string; plan: string }[]>`
    select f.tenant_id as tenant, p.id as plan from family f join fee_plan p on p.tenant_id = f.tenant_id and p.year_label = '2027-28'
    where f.id = ${family.family}`;
  const line = (
    child: string,
    label: string,
    seq: number,
    amount: number,
    due: string,
  ) => sql`
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, label, amount, due_on, recorded_by)
    values (${tenant}, ${plan}, ${family.family}, ${child}, 'instalment', ${seq}, ${label}, ${amount}, ${due}, 'a browser test')`;
  for (const [child, half] of [
    [family.arjun, 70000],
    [family.riya, 52500],
  ] as const) {
    await line(child, "Seat confirmation", 1, 25000, "2026-12-15");
    await line(child, "1st instalment", 2, half, "2027-03-20");
    await line(child, "2nd instalment", 3, half, "2027-11-20");
  }
  await sql`
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, benefit, label, amount, due_on, recorded_by)
    values (${tenant}, ${plan}, ${family.family}, ${family.riya}, 'benefit', 'sibling', 'Sibling benefit', -6500, '2027-11-20', 'a browser test')`;
  const f: FeeRows = {
    ...family,
    tenant,
    plan,
    transfer: "",
    cheque: "",
    owed: 288500,
    paid: 77500,
    balance: 211000,
  };
  f.transfer = await aPayment(
    sql,
    f,
    25000,
    "transfer",
    `UTR${tag}`,
    "2026-12-10",
  );
  f.cheque = await aPayment(
    sql,
    f,
    52500,
    "cheque",
    `C${tag}`,
    "2027-03-12",
    "HDFC",
  );
  return f;
}

export async function forgetFees(sql: Sql, f: FeeRows): Promise<void> {
  // a child is never deleted, and money never is: the made-up children leave the school instead
  await sql`update child set active = false where id in ${sql([f.riya, f.arjun])}`;
}

/**
 * ADR 0151 (SO-fee-desk v2): a made-up family with one charge of `amount` due `days` from the school's today (negative = already
 * past), and `paid` recorded as one transfer, so the desk's status tag can be proved without depending on the calendar.
 */
export async function aFamilyDue(sql: Sql, tag: string, days: number, amount: number, paid: number): Promise<FeeRows> {
  const family = await aFamily(sql, tag);
  const [{ tenant, plan }] = await sql<{ tenant: string; plan: string }[]>`
    select f.tenant_id as tenant, p.id as plan from family f join fee_plan p on p.tenant_id = f.tenant_id and p.year_label = '2027-28'
    where f.id = ${family.family}`;
  const [{ today, due }] = await sql<{ today: string; due: string }[]>`
    with d as (select (now() at time zone (select value #>> '{}' from config where key = 'school.time_zone'))::date as d)
    select d::text as today, (d + ${days}::int)::text as due from d`;
  await sql`
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, label, amount, due_on, recorded_by)
    values (${tenant}, ${plan}, ${family.family}, ${family.arjun}, 'instalment', 1, 'Seat confirmation', ${amount}, ${due}, 'a browser test')`;
  const f: FeeRows = { ...family, tenant, plan, transfer: "", cheque: "", owed: amount, paid, balance: amount - paid };
  if (paid > 0) f.transfer = await aPayment(sql, f, paid, "transfer", `UTR${tag}`, today);
  return f;
}
