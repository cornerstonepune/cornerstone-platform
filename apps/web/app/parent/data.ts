import { sql } from "@/lib/db";

// What SO-parent-home reads (ADR 0145 item 3, ADR 0147): only through the `pii` doors that take the signed-in parent's
// id and work the family out themselves. Never a select from `pii.parent`, `pii.child`, `parent`, `family_child` or
// `fee_*` (the site is `app_web`: those come back empty or refused for a parent).

export type ParentChild = { child_id: string; first_name: string; last_name: string };
/** `pii.parent_account(parent)`: money as strings with two decimals; dates as "YYYY-MM-DD". Null when the family has no account. */
export type ParentAccount = { owed: string; paid: string; balance: string; due_now: string; next_due: string | null; next_amount: string | null };
/** One row of `pii.parent_requests(parent)` that the page shows (no answer: the school answers in WhatsApp, ADR 0147 item 4). */
export type SentRequest = {
  id: string;
  kind: "absence" | "concern" | "grievance";
  child_first_name: string | null;
  body: string;
  absent_from: string | null;
  absent_to: string | null;
  created_at: string;
};
export type ParentHome = { children: ParentChild[]; account: ParentAccount | null; sent: SentRequest[] };

/** `pii.parent_account(parent)` alone: the Pay page's paid split. Null when the family has no account. */
export async function parentAccount(parent: string): Promise<ParentAccount | null> {
  const [row] = await sql<ParentAccount[]>`select owed::text, paid::text, balance::text, due_now::text, next_due::text, next_amount::text from pii.parent_account(${parent})`;
  return row ?? null;
}

/** The parent's page in three reads, side by side: `pii.parent_children`, `pii.parent_account`, `pii.parent_requests`
 *  (newest first, as the door returns them), each passed `parent` = `requireParent()`'s id. */
export async function parentHome(parent: string): Promise<ParentHome> {
  const [children, accounts, sent] = await Promise.all([
    sql<ParentChild[]>`select child_id, first_name, last_name from pii.parent_children(${parent})`,
    sql<ParentAccount[]>`select owed::text, paid::text, balance::text, due_now::text, next_due::text, next_amount::text from pii.parent_account(${parent})`,
    sql<SentRequest[]>`select id, kind, child_first_name, body, absent_from::text, absent_to::text, created_at::text from pii.parent_requests(${parent})`,
  ]);
  return { children: [...children], account: accounts[0] ?? null, sent: [...sent] };
}

/** One line of what is due now on SO-care frame 6 (`pii.parent_pay`): what is still to pay on it after the family's
 *  payments cover the oldest charges first. Money as a JSON number; dates "YYYY-MM-DD". */
export type DueLine = {
  charge_id: string;
  service: "school" | "daycare" | "after_school" | "transport";
  label: string;
  child_first_name: string | null;
  due_on: string;
  amount: number;
  state: "checking" | "not_paid";
};
/** One of the family's payment claims, newest first. No screenshot id: the page never needs where the file sits (ADR 0169). */
export type PayClaim = {
  id: string;
  amount: number;
  paid_on: string;
  reference: string;
  status: "submitted" | "accepted" | "rejected";
  reason: string | null;
  created_at: string;
};
/** config `fees.pay_to`, as the office keeps it. */
export type PayTo = { upi: string; account_name: string; account_number: string; ifsc: string };
export type ParentPay = { pay_to: PayTo | null; lines: DueLine[]; claims: PayClaim[] };

/** The Pay page's one read: `pii.parent_pay(parent)`, passed `parent` = `requireParent()`'s id. Null only for an id that
 *  names no parent. */
export async function parentPay(parent: string): Promise<ParentPay | null> {
  const [row] = await sql<{ pay: ParentPay | null }[]>`select pii.parent_pay(${parent}) as pay`;
  return row?.pay ?? null;
}

/** One row of `pii.parent_care(parent, month)` (supabase/migrations/20270305090000_parent_care.sql), one per active child
 *  of the parent's own family: the month's booking window, the rate row for the child's age that month (null without a
 *  birthday), the live booking (nulls when none) with its week, and its daycare line's state, worked out, never stored.
 *  Dates "YYYY-MM-DD", times "HH:MM", money strings with two decimals. */
export type CareSlot = { weekday: number; starts_at: string; ends_at: string; from_on: string };
export type CareMonth = {
  child_id: string;
  opens_on: string;
  closes_on: string;
  open: boolean;
  opens_at: string;
  closes_at: string;
  step_minutes: number;
  rate: string | null;
  rate_from_months: number | null;
  rate_to_months: number | null;
  booking_id: string | null;
  status: "booked" | "cancelled" | null;
  campus_id: string | null;
  hours_a_day: string | null;
  fee: string | null;
  slots: CareSlot[];
  paid: "paid" | "checking" | "not_paid" | null;
};

/** `pii.parent_care(parent, <month>)` for `month` = "YYYY-MM-01", passed `parent` = `requireParent()`'s id. The home page
 *  reads next month's (the "Book <Month>" / "Change <Month>" link while `open`); the booking page this month's and the
 *  one before ("Same as <Month>"). */
export async function parentCare(parent: string, month: string): Promise<CareMonth[]> {
  const rows = await sql<CareMonth[]>`
    select child_id, opens_on::text, closes_on::text, open, to_char(opens_at, 'HH24:MI') as opens_at,
           to_char(closes_at, 'HH24:MI') as closes_at, step_minutes, rate::text, rate_from_months, rate_to_months,
           booking_id, status, campus_id, hours_a_day::text, fee::text, slots, paid
    from pii.parent_care(${parent}, ${month}::date)`;
  return [...rows];
}

/** One row of `pii.parent_care_status(parent, month)` (supabase/migrations/20270306110000_parent_care_status.sql), one per
 *  active child of the parent's own family: the child's grade name (null for a daycare-only child, who has no band), the
 *  month's window (`open`, `closes_on` "YYYY-MM-DD"), the live booking (nulls when none: campus by name, hours a day and
 *  fee as strings with their decimals) and its daycare line's state. It reads no birthday and logs nothing: the home
 *  page's door, never `parentCare`. */
export type CareStatus = {
  child_id: string;
  grade: string | null;
  open: boolean;
  closes_on: string;
  status: "booked" | "cancelled" | null;
  campus: string | null;
  hours_a_day: string | null;
  fee: string | null;
  paid: "paid" | "checking" | "not_paid" | null;
};

/** `pii.parent_care_status(parent, <month>)` for `month` = "YYYY-MM-01", passed `parent` = `requireParent()`'s id. The
 *  home page reads this month's and next month's. */
export async function parentCareStatus(parent: string, month: string): Promise<CareStatus[]> {
  const rows = await sql<CareStatus[]>`
    select child_id, grade, open, closes_on::text, status, campus, hours_a_day::text, fee::text, paid
    from pii.parent_care_status(${parent}, ${month}::date)`;
  return [...rows];
}

/** `pii.parent_care_days(parent, <month>)`, month = "YYYY-MM-01": per child with a live booking, its weekdays (1 = Monday), for
 *  the home page's week strip. A door of its own: the slot table is the office's, and `parentCare` would log a birthday read. */
export async function parentCareDays(parent: string, month: string): Promise<Map<string, number[]>> {
  const rows = await sql<{ child_id: string; days: number[] }[]>`select child_id, days from pii.parent_care_days(${parent}, ${month}::date)`;
  return new Map(rows.map((r) => [r.child_id, r.days]));
}
