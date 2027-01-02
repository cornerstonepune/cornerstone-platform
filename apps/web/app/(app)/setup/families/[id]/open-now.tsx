import type { ReactNode } from "react";
import { answerForm } from "@/app/(app)/children/parents/actions";
import { markCheque, settleCheck } from "@/app/(app)/fees/[family]/actions";
import { ChequeMark } from "@/app/(app)/fees/[family]/confirm";
import type { Check, Pay } from "@/app/(app)/fees/[family]/data";
import { RecordHere, familyAt, type Late, type Owing } from "@/app/(app)/fees/family-fees";
import { rs } from "@/app/(app)/fees/data";
import { invoiceHref } from "@/app/(app)/fees/invoice";
import { decideClaim, joinClub } from "@/app/(app)/fees/care/actions";
import { BookingForms } from "@/app/(app)/fees/care/booking-parts";
import type { Claim, Waiting } from "@/app/(app)/fees/care/data";
import { mobile, receiptAt } from "@/app/(app)/fees/receipts/data";
import { monthWords } from "@/app/(app)/fees/transport/words";
import { Card } from "@/components/cards";
import { EmptyState } from "@/components/empty-state";
import { Notice } from "@/components/parts";
import { PressWindow } from "@/components/press-window";
import { Section } from "@/components/section";
import type { State } from "@/components/status-chip";
import { Stepper } from "@/components/stepper";
import { ActionAnchor, ActionButton, ActionLink } from "@/components/ui/action";
import { COVERS_WORDS, SERVICE_WORDS, coversOf, type Covers } from "@/lib/fee-services";
import type { FormStatus } from "@/lib/joining-form";
import { dueWords } from "@/lib/tickets";
import { dateWords } from "@/lib/week";
import type { Asked, Child, Parent } from "../data";
import { cameBefore, formWaits, type Told, type Unsent } from "./story";

// Open now (ADR 0334): each thing that waits with this family is one card. It says what it is, where it stands on its own short way, and has ONE
// main button, the next step. Nothing is sent from here: a parent's WhatsApp opens with the words written and the office presses send there.

/** A step: what it is called once done, and while it is the one that waits. */
type Step = readonly [done: string, now: string];
const PAY: readonly Step[] = [["Invoice sent", "Invoice to send"], ["Paid", "Waiting for the payment"], ["Checked", "To check"], ["Receipt sent", "Receipt to send"]];
type Open = { key: string; title: ReactNode; said: ReactNode; steps: readonly Step[]; /** the step it stands at */ at: number; state?: State; next: ReactNode };
const way = (o: Open) => o.steps.map(([done, now], i) => (i < o.at ? { words: done, state: "done" as const } : i === o.at ? { words: now, state: o.state ?? "waiting" } : { words: done, state: "notYet" as const }));
const list = (names: readonly string[]) => names.join(", ").replace(/, ([^,]*)$/, " and $1");
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** A parent's own WhatsApp, in one press each: the first is the card's main button. */
function ToParents({ say, to, href, main = true }: { say: string; to: readonly { id: string; first: string }[]; href: (p: { id: string; first: string }, i: number) => string; main?: boolean }) {
  const words = (first: string) => (say === "Remind" ? `Remind ${first}` : `${say} to ${first}`);
  return to.map((p, i) => (
    <ActionAnchor key={p.id} kind="send" icon="whatsapp" small={i > 0 || !main} primary={main && i === 0} href={href(p, i)} target="_blank" rel="noopener" aria-label={words(p.first)}>{i === 0 ? words(p.first) : `To ${p.first}`}</ActionAnchor>
  ));
}

export type OpenThings = {
  family: string; name: string; year?: string; day: string; parents: readonly Parent[]; kids: readonly Child[]; told: readonly Told[];
  rights: { money: boolean; receipts: boolean; care: boolean; tickets: boolean };
  claims: readonly Claim[]; unsent: readonly Unsent[]; emailable: boolean; cheques: readonly Pay[]; checks: readonly Check[]; late: Late | null; /** every charge with something left to pay */ owing: readonly Owing[];
  booking: { month: string; opens: string; closes: string; step: number; waiting: readonly Waiting[] } | null;
  asked: readonly Asked[]; forms: ReadonlyMap<string, FormStatus>;
  /** a payment the office tried to accept whose bank reference is another family's: its window opens again, with the box that says one transfer paid both */
  twin?: string;
};

export function OpenNow(t: OpenThings) {
  const from = familyAt(t.family, t.year);
  const here = <input type="hidden" name="from" value={from} />;
  const first = (id: string) => t.parents.find((p) => p.id === id)?.first ?? "a parent";
  // the order the engine numbers a family's chats in: every parent with a number on record
  const numbered = t.parents.filter((p) => p.phone);
  const reach = t.parents.filter((p) => mobile(p.phone));
  const sentOn = (x: Told | undefined) => (x ? `Sent to ${first(x.parent)} on ${dateWords(x.at.slice(0, 10))}.` : "");
  const open: Open[] = [];

  for (const c of t.claims) {
    const what = c.covers && c.covers in COVERS_WORDS ? lower(COVERS_WORDS[c.covers as Covers]) : "what is owed";
    const gap = Number(c.gap);
    open.push({
      key: `claim-${c.id}`, title: `${rs(c.amount)} to check, for ${what}`, steps: PAY, at: 2,
      said: (
        <>
          {c.parent} says they paid on {dateWords(c.paidOn)}, reference <span className="num">{c.reference}</span>. {gap === 0 ? "It is what they owe for it." : gap > 0 ? `That is ${rs(gap)} less than they owe for it.` : `That is ${rs(-gap)} more than they owe for it.`}{" "}
          {c.usedBefore ? <strong className="text-[var(--state-late)]">This reference was used before.</strong> : null}{" "}
          <a className="text-[var(--link)] underline" href={`/fees/care/shot/${c.id}`} target="_blank" rel="noopener">See their screenshot</a>
        </>
      ),
      next: (
        <>
          <PressWindow press="Yes, it has come" kind="check" primary title={`${rs(c.amount)} has come`} open={t.twin === c.id}>
            <form action={decideClaim} className="grid gap-[var(--space-3)]">
              <input type="hidden" name="claim" value={c.id} /><input type="hidden" name="accept" value="1" />{here}
              {t.twin === c.id ? <Notice tone="terracotta" alert>This reference is already on another family&apos;s payment. Check it first. Nothing was recorded.</Notice> : null}
              <label className="b-field">Amount the bank shows (₹)<input name="amount" inputMode="decimal" defaultValue={c.amount} required /></label>
              {t.twin === c.id ? <label className="flex items-center gap-[var(--space-2)]"><input type="checkbox" name="shared" value="1" />One transfer paid both families</label> : null}
              <div><ActionButton kind="pay" primary>Record the payment</ActionButton></div>
            </form>
          </PressWindow>
          <PressWindow press="It is not there" small title="The payment has not come">
            <form action={decideClaim} className="grid gap-[var(--space-3)]">
              <input type="hidden" name="claim" value={c.id} /><input type="hidden" name="accept" value="0" />{here}
              <label className="b-field">What should {c.parent.split(" ")[0]} know?<textarea name="reason" rows={3} maxLength={300} required placeholder="They read this in their app" /></label>
              <div><ActionButton kind="check" primary>Say it has not come</ActionButton></div>
            </form>
          </PressWindow>
        </>
      ),
    });
  }

  for (const u of t.unsent) {
    const r = encodeURIComponent(u.receipt);
    const email = t.emailable ? <ActionLink kind="send" icon="email" primary={!reach.length} small={reach.length > 0} href={receiptAt(t.family, u.receipt, true)}>{reach.length ? "By email" : "Send receipt by email"}</ActionLink> : null;
    open.push({
      key: `receipt-${u.id}`, title: `Receipt to send, ${rs(u.amount)}`, steps: PAY.slice(1), at: 2,
      said: <>{u.covers && u.covers in COVERS_WORDS ? COVERS_WORDS[u.covers as Covers] : "Fees"}, paid on {dateWords(u.on)}. Receipt <span className="num">{u.receipt}</span> is ready.</>,
      next: (
        <>
          <ToParents say="Send receipt" to={reach} href={(p) => `/fees/receipts/whatsapp?r=${r}&parent=${p.id}`} />
          {email}
          {!reach.length && !email ? <ActionLink kind="print" primary href={`/fees/receipts/print?r=${r}`}>Print the receipt</ActionLink> : null}
        </>
      ),
    });
  }

  for (const p of t.cheques)
    open.push({
      key: `cheque-${p.id}`, title: `Cheque of ${rs(p.whole)}`, steps: [["Received", "Received"], ["Cleared", "Waiting for the bank"]], at: 1,
      said: <>Received on {dateWords(p.paidOn)}{p.bank ? `, ${p.bank}` : ""}, number <span className="num">{p.reference}</span>. Has the bank cleared it?</>,
      next: <ChequeMark id={p.id} family={t.family} amount={p.whole} from={from} action={markCheque} />,
    });

  for (const c of t.checks)
    open.push({
      key: `check-${c.id}`, title: `${c.child}'s fees for ${c.year} need a check`, steps: [["Raised", "Raised"], ["Checked", "To check"]], at: 1, said: `${c.reason} No reminder goes to this family until it is checked.`,
      next: (
        <PressWindow press="Mark checked" kind="check" primary title={`${c.child}'s fees, checked`}>
          <form action={settleCheck} className="grid gap-[var(--space-3)]">
            <input type="hidden" name="id" value={c.id} /><input type="hidden" name="family" value={t.family} />{here}
            <label className="b-field">What did you check?<input name="note" required maxLength={300} /></label>
            <div><ActionButton kind="check" primary>Mark checked</ActionButton></div>
          </form>
        </PressWindow>
      ),
    });

  if (t.late) {
    const { amount, since, parts } = t.late;
    const sent = t.told.find((x) => x.kind === "pay" && cameBefore({ on: x.at.slice(0, 10), covers: x.covers }, since, parts.map((p) => p.service)));
    const held = t.checks.length > 0;
    open.push({
      key: "late", title: `${rs(amount)} to pay${parts.length === 1 ? `, ${lower(SERVICE_WORDS[parts[0].service])}` : ""}`, steps: PAY, at: sent ? 1 : 0, state: since < t.day ? "overdue" : "waiting",
      said: <>{since < t.day ? `Late since ${dateWords(since)}.` : "Due today."} {parts.length > 1 ? `${list(parts.map((p) => `${SERVICE_WORDS[p.service]} ${rs(p.amount)}`))}.` : ""} {sentOn(sent)}{t.claims.length ? " A payment they made is still to check, above." : ""}{!numbered.length ? " No parent has a phone number on record." : ""}</>,
      next: (
        <>
          {/* once it is sent, what comes next is the money */}
          {held || sent ? <RecordHere id={t.family} name={t.name} day={t.day} next /> : null}
          {held ? null : <ToParents say={sent ? "Remind" : "Send invoice"} to={numbered} main={!sent} href={(_, i) => `/fees/${t.family}/whatsapp?parent=${i}`} />}
        </>
      ),
    });
  }

  // an invoice sent before its day (ADR 0335): what of it is still to come, until it is paid or falls due (then it is what is late)
  const invoice = t.told.find((x) => x.kind === "pay" && x.upto);
  const ahead = invoice ? t.owing.filter((l) => l.due > t.day && l.due <= invoice.upto! && (!invoice.covers || coversOf(l.service) === invoice.covers)) : [];
  if (invoice && ahead.length)
    open.push({
      key: "invoice", title: `${rs(Math.round(ahead.reduce((n, l) => n + l.left * 100, 0)) / 100)} asked for, ${ahead.length === 1 ? ahead[0].label : `${ahead.length} fees`}`, steps: PAY, at: 1,
      said: <>Due by {dateWords(ahead[ahead.length - 1].due)}. {sentOn(invoice)}</>,
      next: (
        <>
          <RecordHere id={t.family} name={t.name} day={t.day} next />
          {t.checks.length ? null : <ToParents say="Remind" to={numbered} main={false} href={(_, i) => invoiceHref(t.family, i, invoice.upto!, invoice.covers)} />}
        </>
      ),
    });

  if (t.booking)
    for (const w of t.booking.waiting) {
      const { month, opens, closes, step } = t.booking;
      const what = [...(w.slots.length ? ["Daycare"] : []), ...w.clubs.map((c) => c.name)];
      const sent = t.told.find((x) => x.kind === "link" && x.at.slice(0, 10) >= opens);
      const name = w.name.split(" ")[0];
      const canSend = t.day >= opens && t.day <= closes;
      open.push({
        key: `book-${w.childId}`, title: `${list(what)} for ${monthWords(month).split(" ")[0]}, ${name}`, steps: [["Asked", "To ask"], ["Booked", "Waiting for them to book"], ["Paid", "Paid"], ["Receipt sent", "Receipt sent"]], at: sent ? 1 : 0,
        said: <>{sent ? sentOn(sent) : "Not booked yet."} {t.day > closes ? `Parents could book until ${dateWords(closes)}.` : `Parents can book until ${dateWords(closes)}.`}</>,
        next: (
          <>
            {canSend ? <ToParents say={sent ? "Remind" : "Send booking link"} to={reach} href={(p) => `/fees/care/invite/${p.id}?month=${month}`} /> : null}
            <PressWindow press="Book it for them" small wide title={`${list(what)} for ${monthWords(month)}, ${name}`}>
              <div className="grid gap-[var(--space-4)]">
                {w.slots.length ? <BookingForms row={{ ...w, fromOn: null }} waits month={month} step={step} today={t.day} from={from} /> : null}
                {w.clubs.map((c) => (
                  <form key={c.id} action={joinClub} className="grid gap-[var(--space-2)]">
                    <input type="hidden" name="child" value={w.childId} /><input type="hidden" name="club" value={c.id} /><input type="hidden" name="month" value={month} />{here}
                    <p className="m-0">{name} was in {c.name} last month. Join only when the parent has said yes to you: it charges the month&apos;s fee.</p>
                    <div><ActionButton kind="sign">Join {c.name}</ActionButton></div>
                  </form>
                ))}
              </div>
            </PressWindow>
          </>
        ),
      });
    }

  const now = new Date(`${t.day}T12:00:00Z`).getTime();
  for (const a of t.asked) {
    if (a.answered || a.state === "resolved") continue;
    const due = a.ticket && a.state && a.due ? dueWords({ state: a.state, reply_due: a.due, replied_at: a.replied }, now) : null;
    open.push({
      key: `ask-${a.id}`, title: `${a.type ?? "Question"} from ${a.who}`, steps: [["Asked", "Asked"], ["Answered", "To answer"]], at: 1, state: due?.late ? "overdue" : "waiting",
      said: <><span className="fam-words">{a.body}</span> {dateWords(a.at.slice(0, 10))}{a.office ? ", written down by the office" : ""}{due ? `. Reply ${due.words}.` : "."}</>,
      next: a.ticket && t.rights.tickets ? (
        <>
          <PressWindow press="Answer" kind="send" primary title={`Answer ${a.who}`}>
            <form action={answerForm} className="grid gap-[var(--space-3)]">
              <input type="hidden" name="t" value={a.ticket} /><input type="hidden" name="ticket" value={a.ticket} />{here}
              <p className="m-0 whitespace-pre-wrap">{a.body}</p>
              <label className="b-field">Your answer<textarea name="answer" required rows={4} maxLength={2000} /></label>
              <p className="m-0 text-[length:var(--text-label)] text-[var(--ink-muted)]">{a.who} reads it in the parent app, and the ticket closes.</p>
              <div><ActionButton kind="send" primary>Answer {a.who} and close</ActionButton></div>
            </form>
          </PressWindow>
          <ActionLink kind="send" icon="tickets" small href={`/children/parents?t=${a.ticket}`}>Pass it on</ActionLink>
        </>
      ) : null,
    });
  }

  for (const k of t.kids) {
    const j = t.forms.get(k.id);
    if (!formWaits(j, k.intake)) continue;
    open.push({
      key: `form-${k.id}`, title: `${k.first}'s onboarding form`, steps: [["Sent", "To send"], ["Filled in", "Waiting for them to fill it in"]], at: j?.whatsapp_at ? 1 : 0,
      said: j ? `${j.parts_done} of ${j.parts_needed} parts are filled in.${j.whatsapp_at ? ` Last sent on ${dateWords(j.whatsapp_at.slice(0, 10))}.` : ""}` : "Health, contacts and home, filled in by the parent after admission.",
      next: <ActionAnchor kind="send" icon="whatsapp" primary href={`/setup/families/joining/${k.id}`} target="_blank" rel="noopener" aria-label={`${j?.whatsapp_at ? "Remind about" : "Send"} ${k.first}'s onboarding form`}>{j?.whatsapp_at ? "Remind" : "Send the form"}</ActionAnchor>,
    });
  }

  return (
    <Section title="Open now" count={open.length} label="Open now">
      {open.length ? (
        <div className="grid gap-[var(--space-2)]">
          {open.map((o) => (
            <Card as="article" key={o.key} compact className="fam-open" aria-label={typeof o.title === "string" ? o.title : undefined} data-open={o.key.split("-")[0]}>
              <div className="fam-open-said"><h3>{o.title}</h3><p>{o.said}</p></div>
              <Stepper label="Where it stands" steps={way(o)} />
              <div className="fam-open-next">{o.next}</div>
            </Card>
          ))}
        </div>
      ) : <EmptyState>Nothing waits with this family.</EmptyState>}
    </Section>
  );
}
