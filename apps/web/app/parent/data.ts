import type { Covers, FeeService } from "@/lib/fee-services";
import { cache } from "react";
import { accountsChecking, lessChecking } from "@/lib/parent-due";
import { sql } from "@/lib/db";
import { school } from "@/lib/queries-coordinator";
import { engineGet, EngineDown } from "@/lib/engine";

// What SO-parent-home reads (ADR 0145 item 3, ADR 0147): only through the `pii` doors that take the signed-in parent's
// id and work the family out themselves. Never a select from `pii.parent`, `pii.child`, `parent`, `family_child` or
// `fee_*` (the site is `app_web`: those come back empty or refused for a parent).

export type ParentChild = { child_id: string; first_name: string; last_name: string };
/** `pii.parent_account(parent)`: money as strings with two decimals; dates as "YYYY-MM-DD". Null when the family has no account. */
export type ParentAccount = { owed: string; paid: string; balance: string; due_now: string; next_due: string | null; next_amount: string | null };
/** One row of `pii.parent_requests(parent)` that the page shows, with the school's answer when there is one. */
export type SentRequest = {
  id: string;
  kind: "absence" | "concern" | "grievance";
  /** What it is about, as the school files it (`ticket_type`, ADR 0263); the kind when it has no ticket. */
  type: string;
  child_first_name: string | null;
  body: string;
  absent_from: string | null;
  absent_to: string | null;
  created_at: string;
  answer: string | null;
  answered_at: string | null;
};
export type ParentHome = { children: ParentChild[]; sent: SentRequest[]; family: string | null };

/** The family's name as the school's console says it (ADR 0271, `pii.parent_family_name`): the children's surname, else the
 *  first parent's. Null when the family has none on file. */
export const parentFamilyName = cache(async (parent: string): Promise<string | null> => {
  const [r] = await sql<{ name: string | null }[]>`select nullif(pii.parent_family_name(${parent}), '') as name`;
  return r?.name ?? null;
});

/** `pii.parent_children(parent)` alone: the frame's child chips, on every parent page. */
export const parentChildren = cache(async (parent: string): Promise<ParentChild[]> => {
  return [...(await sql<ParentChild[]>`select child_id, first_name, last_name from pii.parent_children(${parent})`)];
});

/** `pii.parent_account(parent)` alone: the Pay page's paid split. Null when the family has no account. */
async function parentAccount(parent: string): Promise<ParentAccount | null> {
  const [row] = await sql<ParentAccount[]>`select owed::text, paid::text, balance::text, due_now::text, next_due::text, next_amount::text from pii.parent_account(${parent})`;
  return row ?? null;
}

/** One account of the parent's family (ADR 0296): one thing one fee year charges (school fees, transport, daycare or clubs), its share of
 *  the family's payments, what is left, what of it is due by today and its next payment. Oldest year first, school fees first in a year. */
export type ParentFees = { year_label: string; service: FeeService; owed: number; paid: number; balance: number; due_now: number; next_due: string | null; next_amount: number; /** of `due_now`, what waits on the office's check */ checking: number };

/** The family's accounts, through `pii.parent_fee_accounts(parent)`. The Fees page and Home show each on its own: two years are never
 *  added up (live review, 17-18 Dec), nor are school fees, transport, daycare and clubs (Nimish 24 Dec). */
async function parentFees(parent: string): Promise<Omit<ParentFees, "checking">[]> {
  const rows = await sql<Omit<ParentFees, "balance" | "checking">[]>`
    select year_label, service, owed::float8 as owed, paid::float8 as paid, due_now::float8 as due_now, next_due::text, coalesce(next_amount, 0)::float8 as next_amount
    from pii.parent_fee_accounts(${parent})`;
  return rows.map((r) => ({ ...r, balance: Math.round((r.owed - r.paid) * 100) / 100 }));
}

/** The parent's page side by side: `pii.parent_children` and `pii.parent_requests`
 *  (newest first, as the door returns them), each passed `parent` = `requireParent()`'s id. */
export async function parentHome(parent: string): Promise<ParentHome> {
  const [children, sent, family] = await Promise.all([
    sql<ParentChild[]>`select child_id, first_name, last_name from pii.parent_children(${parent})`,
    sql<SentRequest[]>`select id, kind, child_first_name, body, absent_from::text, absent_to::text, created_at::text, answer, answered_at::text from pii.parent_requests(${parent})`,
    parentFamilyName(parent),
  ]);
  const typed = sent.length ? await sql<{ id: string; type: string }[]>`select request_id as id, type_code as type from ticket where request_id = any(${sent.map((r) => r.id)}::uuid[])` : [];
  const typeOf = new Map(typed.map((t) => [t.id, t.type]));
  return { children: [...children], sent: sent.map((r) => ({ ...r, type: typeOf.get(r.id) ?? r.kind })), family };
}

/** One line of what is due now on SO-care frame 6 (`pii.parent_pay`): what is still to pay on it after the family's
 *  payments cover the oldest charges first. Money as a JSON number; dates "YYYY-MM-DD". */
export type DueLine = {
  charge_id: string;
  service: "school" | "daycare" | "after_school" | "transport";
  label: string;
  child_first_name: string | null;
  account: FeeService;
  covers: Covers; // a payment can be for this alone (ADR 0296)
  due_on: string;
  amount: number;
  /** of `amount`: sent by the parent and not checked by the office yet, and what is left to pay (lib/parent-due.ts) */
  checking: number;
  left: number;
  state: "checking" | "not_paid";
};
/** One of the family's payment claims, newest first. No screenshot id: the page never needs where the file sits (ADR 0169). */
export type PayClaim = {
  id: string;
  amount: number;
  paid_on: string;
  reference: string;
  status: "submitted" | "accepted" | "rejected";
  covers: Covers | null;
  reason: string | null;
  created_at: string;
};
/** config `fees.pay_to`, as the office keeps it. */
export type PayTo = { upi: string; account_name: string; account_number: string; ifsc: string };
export type ParentPay = { pay_to: PayTo | null; family_ref: string; lines: DueLine[]; coming: DueLine[]; claims: PayClaim[] };

/** What an invoice's link asks for: the lines due by `upto`, of one of the three alone when `covers` says so (ADR 0335). */
export type Asks = { upto: string | null; covers: Covers | null };

/** The Pay page's one read: `pii.parent_pay(parent)`, passed `parent` = `requireParent()`'s id. Null only for an id that
 *  names no parent. */
export async function parentPay(parent: string, asks?: Asks): Promise<ParentPay | null> {
  const [row] = await sql<{ pay: ParentPay | null }[]>`select pii.parent_pay(${parent}, ${asks?.upto ?? null}::date, ${asks?.covers ?? null}) as pay`;
  const pay = row?.pay;
  if (!pay) return null;
  // one run over what is due and what is coming, so a payment larger than what is due counts towards the next
  const lines = lessChecking([...pay.lines, ...pay.coming], pay.claims);
  return { ...pay, lines: lines.slice(0, pay.lines.length), coming: lines.slice(pay.lines.length) };
}

/** The family's money as every parent page says it: the one read behind Home, Fees and the pay link, so what is being checked is out of
 *  the amount to pay on all of them. `toPay`: due now and not sent yet; `checking`: due now and sent. */
export type ParentMoney = { pay: ParentPay | null; account: ParentAccount | null; fees: ParentFees[]; toPay: number; checking: number };
export async function parentMoney(parent: string, asks?: Asks): Promise<ParentMoney> {
  const [pay, account, fees] = await Promise.all([parentPay(parent, asks), parentAccount(parent), parentFees(parent)]);
  const checking = Math.round((pay?.lines ?? []).reduce((sum, l) => sum + l.checking * 100, 0)) / 100;
  return { pay, account, fees: accountsChecking(fees, pay?.lines ?? []), checking, toPay: Math.max(0, Math.round((Number(account?.due_now ?? 0) - checking) * 100) / 100) };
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
  status: "booked" | "cancelled" | "proposed" | null; // proposed: last month's week, waiting for the parent to book (ADR 0284)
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

/** The one campus daycare and clubs run at (config `care.campus`, ADR 0280) and the month it starts from ("YYYY-MM-01"); null for a
 *  school that runs them at any campus. */
export type CareCampus = { id: string; name: string; from: string };
export async function careCampus(): Promise<CareCampus | null> {
  const [row] = await sql<CareCampus[]>`
    select c.id::text, c.name, g.value ->> 'from' as "from" from config g join campus c on c.id = (g.value ->> 'campus_id')::uuid
    where g.tenant_id = ${school()} and g.key = 'care.campus'`;
  return row ?? null;
}

/** What the parent's daycare and clubs pages say about it: from a month still to come, or as it is now. */
export function careCampusWords(at: CareCampus, today: string): string {
  if (today >= at.from) return `Daycare and clubs run only at our ${at.name} campus.`;
  const month = new Date(`${at.from}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
  return `From ${month}, daycare and clubs will run only at our ${at.name} campus.`;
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
  status: "booked" | "cancelled" | "proposed" | null; // proposed: last month's week, waiting for the parent to book (ADR 0284)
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

/** One WhatsApp chat of the parent's own number, as the engine's `GET /desk/parent-chats` gives it (ADR 0191): staff notes never in it. */
export type ParentChat = {
  conversation: number;
  state: "waiting" | "answered" | "closed";
  updated: number;
  older: boolean;
  messages: { at: number; from: "you" | "school"; name?: string; text: string }[];
};

/** The parent's WhatsApp chats, newest first; null when the engine or the school's desk cannot answer (the page says so calmly).
 *  `phone` is the signed-in parent's own, never an address's. */
export async function parentChats(phone: string): Promise<ParentChat[] | null> {
  try {
    const res = await engineGet(`/desk/parent-chats?phone=${phone.replace(/\D/g, "").slice(-10)}`);
    return res.ok ? ((await res.json()) as ParentChat[]) : null;
  } catch (e) {
    if (e instanceof EngineDown) return null;
    throw e;
  }
}

/** One lesson of `pii.parent_week(parent, child, day)` (supabase/migrations/20270311090000_parent_week_and_progress.sql): the child's
 *  class's Monday-to-Friday as the live timetable shows it. Dates "YYYY-MM-DD", times "HH:MM"; `label` is plain words (a subject, or
 *  Circle time / Lunch); `subject` is the code the school's colour scheme reads; `kind` "fixed" for a fixed part of the day.
 *  No rows: not the parent's child, no timetable switched on, or none placed for that week. */
export type WeekLesson = { on_date: string; weekday: number; starts_at: string; ends_at: string | null; label: string; subject: string | null; kind: "fixed" | "subject" | "specialist" };
export async function parentWeek(parent: string, child: string, day: string): Promise<WeekLesson[]> {
  return [...(await sql<WeekLesson[]>`
    select on_date::text, weekday, to_char(starts_at, 'HH24:MI') as starts_at, to_char(ends_at, 'HH24:MI') as ends_at, label, subject, kind
    from pii.parent_week(${parent}, ${child}, ${day}::date)`)];
}

/** One day of `pii.parent_days(parent, child, from, to)`: the child's mark that day (the newest register mark, else the attendance
 *  report), and whether a parent's absence notice covered it. Oldest first; no rows for a child that is not the parent's. */
export type DayMark = { on_date: string; mark: "here" | "late" | "away"; told: boolean; from_day: string };
/** `from` null: the start of the school's academic year that holds `to` (`from_day` on each row says which day that was). */
export async function parentDays(parent: string, child: string, from: string | null, to: string): Promise<DayMark[]> {
  return [...(await sql<DayMark[]>`select on_date::text, mark, told, from_day::text from pii.parent_days(${parent}, ${child}, ${from}::date, ${to}::date)`)];
}

/** One sent note of `pii.parent_notes(parent, child)`: the words of its lines, newest week first. Only what the school approved and sent. */
export type LearningNote = { week: string; sent_at: string; words: string[] };
export async function parentNotes(parent: string, child: string): Promise<LearningNote[]> {
  return [...(await sql<LearningNote[]>`select week::text, sent_at::text, words from pii.parent_notes(${parent}, ${child})`)];
}

/** One signed assessment note of `pii.parent_assessment_notes(parent, child)` (ADR 0196): the newest signed note of each assessment, only with the
 *  child's consent on record; its words in three parts, [child] where the name goes. Never a draft, never the facts behind it. */
export type SignedNote = { assessment_key: string; week: string; signed_at: string; words: { where_now: string[]; effort_next: string[]; at_home: string[] } };
export async function parentAssessmentNotes(parent: string, child: string): Promise<SignedNote[]> {
  return [...(await sql<SignedNote[]>`select assessment_key, week::text, signed_at::text, words from pii.parent_assessment_notes(${parent}, ${child})`)];
}

/** The share of days the school hopes a child is in, as a percent (config `attendance.hoped_share`, 0 to 1; 90 when the school has none). */
export async function hopedPercent(): Promise<number> {
  const [r] = await sql<{ v: string | null }[]>`select value #>> '{}' as v from config where key = 'attendance.hoped_share'`;
  const n = Number(r?.v);
  return r?.v != null && n >= 0 && n <= 1 ? Math.round(n * 100) : 90;
}

/** One notice of `pii.parent_notices(parent)`: the school's words for this family, events first by day, then news newest first. */
export type ParentNotice = { id: string; title: string; body: string; on_date: string | null; until_date: string; grades: string[] | null; file_name?: string | null };
/** With the file a notice's message carried, if any (ADR 0257): its name only; /parent/notices/<id>/file serves it. */
export async function parentNotices(parent: string): Promise<ParentNotice[]> {
  return [
    ...(await sql<ParentNotice[]>`
      select n.id::text, n.title, n.body, n.on_date::text, n.until_date::text, n.grades,
             (select m.file_name from parent_message m where m.notice_id = n.id and m.file_name is not null limit 1) as file_name
      from pii.parent_notices(${parent}) n`),
  ];
}

/** One child's year with an agreed fee (ADR 0228; Nimish 14 Dec 2026: the parent sees the school's fee, the concession and the agreed
 *  fee): `pii.parent_fee_terms(parent)`, never the reason or who set it. Money as numbers; dates "YYYY-MM-DD". */
export type FeeTerms = { child_first_name: string | null; year_label: string; school_fee: number; agreed_fee: number; lines: { label: string; due_on: string; amount: number }[] };
export async function parentFeeTerms(parent: string): Promise<FeeTerms[]> {
  const rows = await sql<FeeTerms[]>`select child_first_name, year_label, school_fee::float8 as school_fee, agreed_fee::float8 as agreed_fee, lines from pii.parent_fee_terms(${parent})`;
  return [...rows];
}
