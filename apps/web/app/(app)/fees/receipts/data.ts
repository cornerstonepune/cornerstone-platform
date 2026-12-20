import type { Receipt } from "@/components/receipt";
import { sql } from "@/lib/db";
import { rupees } from "@/lib/money-format";
import { school, today } from "@/lib/queries-coordinator";
import { dateWords } from "@/lib/week";
import { fill, template } from "@/lib/templates";
import { engineSend } from "@/lib/engine";

// The office's receipts (SO-receipt, ADR 0165). Every figure and word is read from the view `fee_receipt`, which the database
// wrote when the payment was recorded; nothing is worked out here and nothing is written. Names: parents from `pii.parent`,
// a child's first name only through `pii.read_child` (it logs who asked).
/** No pages (Nimish, 7 Dec; ADR 0213 item 12): the list scrolls. This is only a ceiling on one read, far above a year of receipts. */
export const MOST = 2000;
export type Row = { no: string; paidOn: string; family: string; amount: number; route: string; bank: string | null; status: string; familyId: string; basis: string | null; knownBy: string | null; sent: string | null };

// the first parent's last name (a family with none on file shows "—")
const lastName = (family: unknown) => sql`(select nullif(pp.last_name, '') from parent p join pii.parent pp on pp.parent_id = p.id where p.family_id = ${family as string} order by p.created_at, p.id limit 1)`;

/** Whether the `fees.receipts` setting exists (receipts are switched on). */
export async function receiptsOn(): Promise<boolean> {
  const [r] = await sql<{ on: boolean }[]>`select exists (select 1 from config where tenant_id = ${school()} and key = 'fees.receipts') as on`;
  return Boolean(r?.on);
}

/** This financial year's receipts still standing: what is received (issued only) and what sits in cheques not yet cleared. */
export async function yearTotals(): Promise<{ n: number; sum: number; waitingSum: number }> {
  const [r] = await sql<{ n: number; sum: number; waitingSum: number }[]>`
    select count(*)::int as n, coalesce(sum(amount) filter (where status = 'issued'), 0)::float8 as sum,
           coalesce(sum(amount) filter (where status = 'cheque_waiting'), 0)::float8 as "waitingSum" from fee_receipt
    where tenant_id = ${school()} and status <> 'cancelled'
      and receipt_fy = (select to_char(y % 100, 'FM00') || '-' || to_char((y + 1) % 100, 'FM00')
                        from (select extract(year from ${today()})::int - case when extract(month from ${today()}) < 4 then 1 else 0 end as y) s)`;
  return { n: r?.n ?? 0, sum: r?.sum ?? 0, waitingSum: r?.waitingSum ?? 0 };
}

/** This financial year's cancelled receipts and the cheques not yet cleared (the strip's other two figures). */
export async function yearOther(): Promise<{ cancelled: number; waiting: number }> {
  const [r] = await sql<{ cancelled: number; waiting: number }[]>`
    select count(*) filter (where status = 'cancelled')::int as cancelled, count(*) filter (where status = 'cheque_waiting')::int as waiting from fee_receipt
    where tenant_id = ${school()}
      and receipt_fy = (select to_char(y % 100, 'FM00') || '-' || to_char((y + 1) % 100, 'FM00')
                        from (select extract(year from ${today()})::int - case when extract(month from ${today()}) < 4 then 1 else 0 end as y) s)`;
  return { cancelled: r?.cancelled ?? 0, waiting: r?.waiting ?? 0 };
}

/** The list, newest first, up to MOST; `q` matches a receipt number or a parent's last name. `of`: how many match. */
export async function list(q: string): Promise<{ rows: Row[]; of: number }> {
  const match = q
    ? sql`and (strpos(lower(r.receipt_no), lower(${q})) > 0 or exists (
        select 1 from parent p join pii.parent pp on pp.parent_id = p.id where p.family_id = r.family_id and strpos(lower(pp.last_name), lower(${q})) > 0))`
    : sql``;
  const rows = await sql<Row[]>`
    select r.receipt_no as no, r.paid_on::text as "paidOn", coalesce(${lastName(sql`r.family_id`)}, '') as family, r.amount::float8 as amount, r.route, r.bank, r.status, r.family_id::text as "familyId",
           r.basis, r.known_by::text as "knownBy", ${sentWords(sql`r.payment_id`)} as sent
    from fee_receipt r where r.tenant_id = ${school()} ${match}
    order by r.issued_at desc, r.receipt_seq desc limit ${MOST}`;
  return { rows, of: rows.length };
}

/** A real Indian mobile as `91` + 10 digits (10 digits, or 12 starting 91; spaces, + and - ignored), else null. */
export function mobile(phone: string | null): string | null {
  const d = (phone ?? "").replace(/[\s+-]/g, "");
  return /^\d{10}$/.test(d) ? `91${d}` : /^91\d{10}$/.test(d) ? d : null;
}

/** The office's WhatsApp link: the words are the school's template `fee_receipt.whatsapp` (ADR 0258), filled in; the site sends
 *  nothing. Only for a phone `mobile` accepts. A receipt only the school's records hold says so, with what it paid (ADR 0252); WhatsApp
 *  carries no file, so the PDF goes by email. */
export function whatsapp(phone: string, first: string, r: Pick<Receipt, "no" | "amount" | "paidOn" | "applied"> & Pick<Partial<Receipt>, "basis" | "knownBy">, school: string, words: string): string {
  const to = mobile(phone) as string;
  const when = r.basis === "school_records" ? `received on or before ${dateWords(r.knownBy ?? r.paidOn)}, as per school records` : `received on ${dateWords(r.paidOn)}`;
  const paidFor = r.applied.length > 1 ? `\n${r.applied.map((a) => `- ${a.label}: ${rupees(a.amount)}`).join("\n")}\n` : r.applied.length ? ` (${r.applied[0].label})` : "";
  const text = fill(words, { first, school, receipt: r.no, amount: rupees(r.amount), when, paid_for: paidFor });
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}

/** The school's WhatsApp words for a receipt ("" when the template is gone, so the chat opens with nothing written). */
export async function receiptWords(): Promise<string> {
  return (await template("fee_receipt.whatsapp"))?.body ?? "";
}

/** "WhatsApp opened · email sent" style words for a receipt's sends so far, or null (one SQL expression). */
function sentWords(payment: unknown) {
  return sql`(select nullif(concat_ws(' · ',
      case when bool_or(s.channel = 'whatsapp') then 'WhatsApp opened' end,
      case when bool_or(s.channel = 'email' and s.state = 'sent') then 'emailed'
           when bool_or(s.channel = 'email' and s.state = 'queued') then 'email waiting'
           when bool_or(s.channel = 'email' and s.state = 'failed') then 'email failed' end), '')
    from fee_receipt_send s where s.payment_id = ${payment as string})`;
}

/** Who a family's receipt can be sent to (parents with a real mobile, first name and phone) and the school's name for the words. */
export async function sendTo(family: string): Promise<{ parents: { id: string; first: string; phone: string }[]; school: string; emailable: boolean; words: string }> {
  const rows = await sql<{ id: string; first: string; phone: string | null; email: boolean }[]>`
    select p.id::text, pp.first_name as first, pp.phone, nullif(btrim(pp.email), '') is not null as email from parent p join pii.parent pp on pp.parent_id = p.id
    where p.family_id = ${family} order by (p.relation = 'Mother') desc, p.created_at, p.id`;
  const [t] = await sql<{ name: string }[]>`select name from tenant where id = ${school()}`;
  return { parents: rows.filter((r) => mobile(r.phone)).map((r) => ({ id: r.id, first: r.first, phone: r.phone as string })), school: t?.name ?? "", emailable: rows.some((r) => r.email), words: await receiptWords() };
}

export type Parent = { id: string; first: string; phone: string | null; email: string | null };

/** One receipt by its number, with who it is from, the parents it can go to and what was sent; null when there is none. */
export async function one(no: string, actor: string): Promise<(Receipt & { paymentId: string; parents: Parent[]; sent: string | null; link: { family: string; kids: string[] }; waWords: string }) | null> {
  const [r] = await sql<(Omit<Receipt, "from" | "kids" | "school"> & { family: string; paymentId: string; sent: string | null })[]>`
    select r.receipt_no as no, r.paid_on::text as "paidOn", r.amount::float8 as amount, r.receipt_words as words, r.route, r.reference, r.bank,
           r.receipt_applied as applied, r.receipt_balance_after::float8 as "balanceAfter", r.status, r.cancelled_why as "why", r.cancelled_on::text as "on", r.family_id::text as family,
           r.basis, r.known_by::text as "knownBy", case when r.receipt_no like '%/E%' then r.issued_at::date::text end as "issuedOn",
           r.payment_id::text as "paymentId", ${sentWords(sql`r.payment_id`)} as sent
    from fee_receipt r where r.tenant_id = ${school()} and r.receipt_no = ${no}`;
  if (!r) return null;
  const parents = await sql<{ id: string; first: string; last: string; phone: string | null; email: string | null }[]>`
    select p.id::text, pp.first_name as first, pp.last_name as last, pp.phone, nullif(btrim(pp.email), '') as email
    from parent p join pii.parent pp on pp.parent_id = p.id
    where p.family_id = ${r.family} order by (lower(btrim(p.relation)) = 'mother') desc, p.created_at, p.id`;
  const kids = await sql<{ first: string; id: string }[]>`
    select n.first_name as first, fc.child_id::text as id from family_child fc cross join lateral pii.read_child(fc.child_id, ${actor}) n
    where fc.family_id = ${r.family} order by n.first_name`;
  const [t] = await sql<{ name: string }[]>`select name from tenant where id = ${school()}`;
  // the official receipt's letterhead and signature (Nimish 17 Dec; the same config the engine's PDF reads, ADR 0252)
  const [o] = await sql<{ lines: unknown; png: string | null; signatory: string | null }[]>`
    select (select value -> 'lines' from config where tenant_id = ${school()} and key = 'fees.receipt_header') as lines,
           (select value ->> 'png' from config where tenant_id = ${school()} and key = 'fees.receipt_signature') as png,
           (select value ->> 'name' from config where tenant_id = ${school()} and key = 'fees.receipt_signature') as signatory`;
  const letterhead = Array.isArray(o?.lines) ? o.lines.filter((x): x is string => typeof x === "string" && x.trim() !== "") : [];
  const signature = o?.png && /^[A-Za-z0-9+/=\s]+$/.test(o.png) ? { png: o.png.replace(/\s/g, ""), name: o.signatory ?? null } : null;
  const rest: Omit<typeof r, "family"> = { ...r };
  delete (rest as { family?: string }).family;
  // each line says its year and, where the family has more than one child, whose it is
  const name = new Map(kids.map((k) => [k.id, k.first]));
  const many = kids.length > 1;
  const applied = (r.applied as { label: string; amount: number; year?: string; child_id?: string }[]).map((a) => ({
    label: `${a.label}${a.year ? ` ${a.year}` : ""}${many && a.child_id && name.get(a.child_id) ? ` · ${name.get(a.child_id)}` : ""}`,
    amount: Number(a.amount),
  }));
  return {
    ...rest, applied, school: t?.name ?? "", letterhead, signature, from: parents.map((p) => `${p.first} ${p.last}`), kids: kids.map((k) => k.first),
    // the WhatsApp template's words, apart from `words` (the amount in words the receipt prints): one name for both printed the template on the receipt
    waWords: await receiptWords(), link: { family: r.family, kids: kids.map((k) => k.id) }, parents: parents.map(({ id, first, phone, email }) => ({ id, first, phone, email })),
  };
}

export async function emailOn(): Promise<boolean> {
  const [r] = await sql<{ on: boolean }[]>`
    select coalesce((select (value ->> 'on') = 'true' from config where tenant_id = ${school()} and key = 'fees.receipt_email'), false) as on`;
  return Boolean(r?.on);
}

/** A receipt email as it would go, before anything is queued (Nimish 18 Dec: never send unseen; show who, the subject, the
 *  words and the file): the words are the engine's own (`POST /fees/receipts/preview`, the very ones it sends). */
export type EmailPreview = { subject: string; text: string; attachment: string } | { error: string };
export async function emailWords(no: string, first: string): Promise<EmailPreview> {
  try {
    const res = await engineSend("/fees/receipts/preview", { receipt_no: no, first });
    if (!res.ok) return { error: res.status === 404 ? "No such receipt." : "The engine could not draw the email. Try again in a minute." };
    return (await res.json()) as { subject: string; text: string; attachment: string };
  } catch {
    return { error: "The engine did not answer. Try again in a minute." };
  }
}

/** Who a press of Send would email, receipt by receipt: each parent with an email who has not had it (queued or sent), for one
 *  receipt or every standing receipt of the chosen families; the same choice as the queue in ./actions. */
export type Waiting = { no: string; family: string; last: string | null; first: string; email: string };
export async function emailWaiting(no: string | null, families: string[] = []): Promise<Waiting[]> {
  return await sql<Waiting[]>`
    select r.receipt_no as no, r.family_id::text as family, ${lastName(sql`r.family_id`)} as last, pp.first_name as first, btrim(pp.email) as email
    from fee_receipt r
    join parent p on p.family_id = r.family_id
    join pii.parent pp on pp.parent_id = p.id and nullif(btrim(pp.email), '') is not null
    where r.tenant_id = ${school()} and r.status <> 'cancelled' and (${no}::text is null or r.receipt_no = ${no})
      and (${no}::text is not null or r.family_id::text = any(${families}::text[]))
      and not exists (select 1 from fee_receipt_send s where s.payment_id = r.payment_id and s.parent_id = p.id
                      and s.channel = 'email' and s.state in ('queued', 'sent'))
    order by 3, r.receipt_no, pp.first_name
    limit ${MOST}`;
}
