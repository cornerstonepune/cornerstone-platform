import { waitingForParents, claimsToCheck, bookingMonth } from "@/app/(app)/fees/care/data";
import { inviteCard } from "@/app/(app)/fees/care/tell";
import { needCheck, rs } from "@/app/(app)/fees/data";
import { invoiceHref } from "@/app/(app)/fees/invoice";
import { mobile } from "@/app/(app)/fees/receipts/data";
import { monthWords } from "@/app/(app)/fees/transport/words";
import type { ActionKind } from "@/components/ui/action";
import { sql } from "@/lib/db";
import { SERVICE_WORDS, type Covers } from "@/lib/fee-services";
import type { FormStatus } from "@/lib/joining-form";
import { school } from "@/lib/queries-coordinator";
import type { Tone } from "@/components/status-chip";
import type { Asking } from "./data";
import { cameBefore, formWaits, receiptsToSend } from "./[id]/story";

// What waits with every family, for the list (ADR 0336): the same things, in the same order, as Open now on the family's own page, each in a few
// words with its one next step. A parent's chat opens from the row; anything that needs looking at first (money a parent says they paid) opens the page.
export type Kind = "claim" | "receipt" | "cheque" | "check" | "late" | "invoice" | "book" | "ask" | "form";
/** `chat`: it opens a parent's WhatsApp with the words written; else it opens the family's page, where it is done. */
export type NextStep = { say: string; act: ActionKind; href: string; chat?: boolean };
/** `of`: an invoice sent before its day, for which of the three (null: all) and up to which day. `since`: the day money has been late from. `by`: the last day a booking can be made. */
export type Wait = { kind: Kind; words: string; next: NextStep; of?: { covers: Covers | null; upto: string }; since?: string; by?: string };
/** What waits with families, by tag, in the order a family's own page has it: the list of families is cut by these, and My day names each (ADR 0339), so the two never count differently. */
export const WAIT_TAGS: Record<"claims" | "late" | "receipts" | "book" | "tickets" | "joining", { kinds: readonly Kind[]; label: string; state: Tone }> = {
  claims: { kinds: ["claim", "cheque", "check"], label: "Payment to check", state: "act" },
  late: { kinds: ["late"], label: "Late", state: "act" },
  receipts: { kinds: ["receipt"], label: "Receipt to send", state: "wait" },
  book: { kinds: ["book"], label: "not booked", state: "wait" },
  tickets: { kinds: ["ask"], label: "Ticket open", state: "wait" },
  joining: { kinds: ["form"], label: "Form not back", state: "wait" },
};

type Sent = { family: string; kind: "pay" | "link"; covers: Covers | null; on: string };
type Asked = { family: string; upto: string; covers: Covers | null; left: number };
const list = (names: readonly string[]) => names.join(", ").replace(/, ([^,]*)$/, " and $1");

/** The open things of each of these families, for someone with these rights. */
export async function waitsOf(lines: readonly Asking[], { rights, today, forms }: { rights: readonly string[]; today: string; forms: ReadonlyMap<string, FormStatus> }): Promise<Map<string, Wait[]>> {
  const [fees, care, receipts] = ["fees", "care", "receipts"].map((r) => rights.includes(r));
  const month = care ? await bookingMonth() : null;
  const [claims, unsent, cheques, checks, sent, asked, card, waiting] = await Promise.all([
    care ? claimsToCheck() : [],
    receipts ? receiptsToSend() : [],
    fees ? sql<{ family: string }[]>`
      select p.family_id::text as family from fee_payment p
      where p.tenant_id = ${school()} and p.route = 'cheque' and p.reverses is null and p.part_of is null
        and not exists (select 1 from fee_payment r where r.reverses = p.id) and not exists (select 1 from fee_cheque_event e where e.payment_id = p.id)
      order by p.paid_on, p.created_at, p.id` : [],
    fees ? needCheck() : [],
    fees || care ? sql<Sent[]>`
      with z as (select value #>> '{}' as zone from config where tenant_id = ${school()} and key = 'school.time_zone')
      select p.family_id::text as family, 'pay' as kind, l.covers, max((l.created_at at time zone z.zone)::date)::text as on from z, parent_pay_link l join parent p on p.id = l.parent_id
      where p.tenant_id = ${school()} group by p.family_id, l.covers
      union all
      select p.family_id::text, 'link', null, max((coalesce(w.sent_at, w.created_at) at time zone z.zone)::date)::text from z, parent_wa_link w join parent p on p.id = w.parent_id
      where p.tenant_id = ${school()} and w.made_by is not null group by p.family_id` : [],
    // the newest invoice sent before its day, and what of it is still to come
    fees ? sql<Asked[]>`
      with newest as (
        select distinct on (p.family_id) p.family_id, l.upto, l.covers from parent_pay_link l join parent p on p.id = l.parent_id
        where p.tenant_id = ${school()} and l.upto is not null order by p.family_id, l.created_at desc
      )
      select n.family_id::text as family, n.upto::text, n.covers, sum(f.left_to_pay)::float8 as left
      from newest n cross join lateral fee_lines_left('infinity', n.family_id) f
      where n.upto > ${today}::date and f.left_to_pay > 0 and f.due_on > ${today}::date and f.due_on <= n.upto and (n.covers is null or fee_covers(f.service) = n.covers)
      group by n.family_id, n.upto, n.covers` : [],
    month ? inviteCard(month) : null,
    month ? waitingForParents(month, null) : [],
  ]);
  const by = <T>(rows: readonly T[], family: (r: T) => string) => Map.groupBy(rows, family);
  const [C, R, Q, K, S, A] = [by(claims, (r) => r.familyId), by(unsent, (r) => r.family), by(cheques, (r) => r.family), by(checks, (r) => r.id), by(sent, (r) => r.family), by(asked, (r) => r.family)];
  const B = new Map(waiting.map((w) => [w.childId, w]));
  const canBook = card && today >= card.opens && today <= card.closes;

  return new Map(lines.map((f) => {
    const out: Wait[] = [];
    const page = `/setup/families/${f.id}`;
    const put = (kind: Kind, words: string, say: string, act: ActionKind, chat?: string | false | null, more: Pick<Wait, "of" | "since" | "by"> = {}) => out.push({ kind, words, next: { say, act, href: chat || page, chat: Boolean(chat) }, ...more });
    const phone = f.parents.some((p) => p.phone);
    const to = f.parents.find((p) => mobile(p.phone))?.id;
    for (const c of C.get(f.id) ?? []) put("claim", `${rs(c.amount)} to check`, "Check payment", "check");
    for (const r of R.get(f.id) ?? []) put("receipt", "Receipt to send", "Send receipt", "send", to && `/fees/receipts/whatsapp?r=${encodeURIComponent(r.receipt)}&parent=${to}`);
    (Q.get(f.id) ?? []).forEach(() => put("cheque", "Cheque with the bank", "Check cheque", "check"));
    const held = K.has(f.id);
    if (held) put("check", "Fees need a check", "Check fees", "check");
    const late = f.services.filter((s) => s.late > 0);
    if (fees && late.length) {
      const since = late.flatMap((s) => (s.lateSince ? [s.lateSince] : [])).sort()[0] ?? today;
      const told = (S.get(f.id) ?? []).some((x) => x.kind === "pay" && cameBefore(x, since, late.map((s) => s.service)));
      put("late", `${list([...new Set(late.map((s) => s.service))].map((s, i) => (i ? SERVICE_WORDS[s].toLowerCase() : SERVICE_WORDS[s])))} ${since < today ? "late" : "due today"}`,
        held || !phone ? "Open" : told ? "Remind" : "Send invoice", held || !phone ? "pay" : "send", !held && phone && `/fees/${f.id}/whatsapp?parent=0`, { since });
    }
    for (const a of A.get(f.id) ?? []) put("invoice", "Invoice not paid yet", held || !phone ? "Open" : "Remind", held || !phone ? "pay" : "send", !held && phone && invoiceHref(f.id, 0, a.upto, a.covers), { of: { covers: a.covers, upto: a.upto } });
    for (const k of f.kids) {
      const w = B.get(k.id);
      if (!w || !card || !month) continue;
      const what = list([...(w.slots.length ? ["Daycare"] : []), ...(w.clubs.length ? [w.slots.length ? "club" : "Club"] : [])]);
      const told = (S.get(f.id) ?? []).some((x) => x.kind === "link" && x.on >= card.opens);
      const chat = canBook && to && `/fees/care/invite/${to}?month=${month}`;
      put("book", `${what} not booked`, chat ? (told ? "Remind" : "Send booking link") : "Book it", chat ? "send" : "sign", chat, { by: card.closes });
    }
    for (let n = Object.values(f.tickets).reduce((t, x) => t + x, 0); n > 0; n--) put("ask", "Ticket open", "Answer", "check");
    for (const k of f.kids) {
      const j = forms.get(k.id);
      if (formWaits(j, k.intake)) put("form", `Onboarding form ${j ? "not back" : "to send"}`, j?.whatsapp_at ? "Remind" : "Send the form", "send", phone && `/setup/families/joining/${k.id}`);
    }
    return [f.id, out];
  }));
}
/** The month whose daycare and clubs parents book now, as the list's tag says it. */
export const bookingWords = async () => monthWords(await bookingMonth()).split(" ")[0];
