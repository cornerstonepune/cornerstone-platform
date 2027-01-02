import type { ReactNode } from "react";
import { correctPayment, reversePayment } from "@/app/(app)/fees/[family]/actions";
import { ReverseLine } from "@/app/(app)/fees/[family]/confirm";
import { wholeOf } from "@/app/(app)/fees/[family]/data";
import { familyAt, type FamilyMoney } from "@/app/(app)/fees/family-fees";
import { ROUTE, feeFamilies, newestPlan, planYears, rs } from "@/app/(app)/fees/data";
import { FixPayment } from "@/app/(app)/fees/fix-payment";
import { ReceiptSend } from "@/app/(app)/fees/receipts/send-icons";
import { monthWords } from "@/app/(app)/fees/transport/words";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { PressWindow } from "@/components/press-window";
import { Section } from "@/components/section";
import { StatusChip, type State } from "@/components/status-chip";
import { SwitchView } from "@/components/switch-view";
import { forWords } from "@/lib/fee-services";
import type { FormStatus } from "@/lib/joining-form";
import type { Column } from "@/lib/ux-rules";
import { dateWords } from "@/lib/week";
import type { Asked, Child, Parent } from "../data";
import type { Booked, Club, Told } from "./story";

// What happened (ADR 0334): everything with this family in one list, newest first: money in and put right, fees changed, daycare and clubs, what they
// asked and what was sent, each with who did it. A payment keeps its receipt and its Fix here.
type Tag = "money" | "daycare" | "messages";
type Done = { key: string; /** the day it is of */ at: string; /** when it was written down, for the order within a day */ made?: string; tags: Tag[]; what: string; more?: ReactNode; chip?: { state: State; words: string }; amount?: number; who: string; act?: ReactNode };
const TAGS: readonly { key: string; label: string }[] = [{ key: "all", label: "Everything" }, { key: "money", label: "Money" }, { key: "daycare", label: "Daycare" }, { key: "messages", label: "Messages" }];
const SENT: Record<string, { state: State; words: string }> = { failed: { state: "overdue", words: "Not sent" }, queued: { state: "waiting", words: "Waiting to go" }, stopped: { state: "stopped", words: "Stopped" } };

export async function Happened({ family, money, parents, kids, told, booked, clubs, asked, sent, forms, by, rights, raised, year }: {
  family: string; money: FamilyMoney | null; parents: readonly Parent[]; kids: readonly Child[]; told: readonly Told[]; booked: readonly Booked[]; clubs: readonly Club[];
  asked: readonly Asked[]; sent: readonly { id: string; title: string; channel: string; state: string; sent_at: string | null }[]; forms: ReadonlyMap<string, FormStatus>; by: (who: string | null | undefined) => string;
  rights: { receipts: boolean }; raised?: string; /** the fee year the page shows */ year?: string;
}) {
  const kid = (id: string | null) => kids.find((k) => k.id === id)?.first ?? "a child";
  const parent = (id: string) => parents.find((p) => p.id === id)?.first ?? "a parent";
  const rows: Done[] = [];
  const from = familyAt(family, year);
  const pays = money?.years[0]?.payments ?? [];
  if (pays.length) {
    const [years, plan] = await Promise.all([planYears(), newestPlan()]);
    const families = plan ? await feeFamilies(plan) : [];
    const send = money!.years[0].send;
    for (const p of pays) {
      const gone = Boolean(p.reverses || p.reversedBy);
      const before = p.route === "brought_forward";
      const ahead = p.paidOn > p.madeOn.slice(0, 10); // a cheque dated later than the day it was written down here
      rows.push({
        key: p.id, at: p.reverses || ahead ? p.madeOn : p.paidOn, made: p.madeOn, tags: p.services.some((s) => s !== "school" && s !== "transport") ? ["money", "daycare"] : ["money"], amount: p.amount, who: before ? "The school" : by(p.by),
        what: p.reverses ? "Payment taken back" : before ? "Paid before this record began" : `Paid by ${(ROUTE[p.route] ?? p.route).toLowerCase()}`,
        more: [forWords(p.services), p.reference && !before ? `reference ${p.reference}` : "", ahead && !p.reverses ? `dated ${dateWords(p.paidOn)}` : "", p.receipt ? `receipt ${p.receipt}` : "", p.reverses ? p.note : p.reversedNote].filter(Boolean).join(", "),
        chip: p.reversedBy ? { state: "notDone", words: "Reversed" } : p.event === "bounced" ? { state: "fixThis", words: "Bounced" } : p.event === "cleared" ? { state: "done", words: "Cleared" } : p.twin ? { state: "toCheck", words: "Same reference on another payment" } : undefined,
        act: gone ? null : (
          <span className="flex flex-wrap items-center gap-[var(--space-1)]">
            {p.receipt && rights.receipts ? (
              <PressWindow press="Receipt" small title={`Receipt ${p.receipt}`}>
                <div className="grid gap-[var(--space-3)]">
                  <p className="m-0">{rs(p.amount)}, paid on {dateWords(p.paidOn)}. <Link href={`/fees/receipts?r=${encodeURIComponent(p.receipt)}`} className="text-[var(--link)] underline">See the receipt</Link></p>
                  <ReceiptSend no={p.receipt} wa={send.parents} email={send.emailable} back="" />
                </div>
              </PressWindow>
            ) : null}
            {before ? <ReverseLine id={p.id} family={family} from={from} label={`Brought forward ${dateWords(p.paidOn)}`} amount={-p.amount} owed={money!.years[0].balance} action={reversePayment} /> : p.part ? <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]">Part of {rs(p.whole)}, fixed on its first line</span> : <FixPayment p={wholeOf(p)} family={family} from={from} families={families} years={years} reverse={reversePayment} correct={correctPayment} />}
          </span>
        ),
      });
    }
  }
  for (const a of money?.years ?? [])
    for (const l of a.charges) {
      const care = l.service === "daycare" || l.service === "clubs";
      const name = [l.label.replace(/^Reversal: /, ""), l.child].filter(Boolean).join(", ");
      // a year's own plan is the Fees table's; here, what somebody took off or added, and why
      if (l.reverses) rows.push({ key: l.id, at: l.on, tags: care ? ["money", "daycare"] : ["money"], what: `Fee taken off: ${name}`, more: [a.year, l.note].filter(Boolean).join(", "), amount: l.amount, who: by(l.by) });
      else if (l.note || l.kind === "one_time") rows.push({ key: l.id, at: l.on, tags: care ? ["money", "daycare"] : ["money"], what: `${l.amount < 0 ? "Money off" : "Fee added"}: ${name}`, more: [a.year, l.note].filter(Boolean).join(", "), amount: l.amount, who: by(l.by), chip: l.reversedBy ? { state: "notDone", words: "Reversed" } : undefined });
    }
  for (const t of money?.terms ?? [])
    for (const g of t.list) rows.push({ key: g.id, at: g.at.slice(0, 10), tags: ["money"], what: `Fee agreed for ${kid(g.childId)}, ${t.year}`, more: `The school's fee is ${rs(g.schoolFee)}. ${g.reason}`, amount: g.agreedFee, who: by(g.setBy), chip: g.current ? undefined : { state: "notDone", words: "Replaced" } });
  for (const b of booked) rows.push({ key: b.id, at: b.at, tags: ["daycare"], what: `Daycare ${b.status === "booked" ? "booked" : "cancelled"} for ${monthWords(b.month)}, ${kid(b.child)}`, more: b.status === "booked" ? `${b.hours} hours a day` : "", amount: money && b.status === "booked" ? b.fee : undefined, who: b.office ? by(b.by) : "A parent" });
  for (const c of clubs) rows.push({ key: c.id, at: c.at, tags: ["daycare"], what: `${kid(c.child)} joined ${c.club} from ${monthWords(c.from)}`, more: c.until ? `Until ${monthWords(c.until)}` : "", who: by(c.by) });
  for (const a of asked) rows.push({ key: a.id, at: a.at, tags: ["messages"], what: `${a.type ?? "Question"} from ${a.who}`, more: <>{a.body}{a.answer ? <span className="block">Answer: {a.answer}</span> : null}</>, who: a.office ? "The office" : a.who, chip: a.answered || a.state === "resolved" ? { state: "answered", words: a.answered ? `Answered ${dateWords(a.answered)}` : "Closed" } : { state: "waiting", words: "Waiting for a reply" } });
  for (const m of sent) rows.push({ key: `${m.id}-${m.channel}-${m.sent_at}`, at: m.sent_at ?? "", tags: ["messages"], what: m.title, more: m.channel === "email" ? "By email" : "On WhatsApp", who: "The school", chip: SENT[m.state] });
  for (const x of told) {
    const way = x.way === "email" ? "emailed to" : "opened on WhatsApp for";
    rows.push({ key: `told-${x.id}`, at: x.at, tags: x.kind === "link" ? ["messages"] : ["messages", "money"], what: `${x.kind === "pay" ? "Invoice" : x.kind === "receipt" ? `Receipt ${x.receipt}` : "Their own link"} ${way} ${parent(x.parent)}`, who: by(x.by) });
  }
  for (const k of kids) {
    const j = forms.get(k.id);
    if (j?.signed_at) rows.push({ key: `form-${k.id}`, at: j.signed_at, tags: ["messages"], what: `${k.first}'s onboarding form signed`, who: "A parent" });
  }
  const made = (r: Done) => (r.made ?? r.at).replace("T", " ");
  rows.sort((a, b) => b.at.slice(0, 10).localeCompare(a.at.slice(0, 10)) || made(b).localeCompare(made(a)));

  const columns: Column<Done>[] = [
    { key: "day", label: "Day", keep: true, width: "8rem", value: (r) => (r.at ? dateWords(r.at.slice(0, 10)) : null) },
    { key: "what", label: "What", keep: true, value: (r) => r.what, cell: (r) => <><strong>{r.what}</strong>{r.chip ? <> <StatusChip {...r.chip} compact /></> : null}{r.more ? <span className="fam-words block text-[var(--ink-muted)]">{r.more}</span> : null}</> },
    { key: "amount", label: "Amount", keep: true, num: true, width: "8rem", value: (r) => (r.amount === undefined ? null : r.amount < 0 ? `−${rs(-r.amount)}` : rs(r.amount)) },
    { key: "who", label: "Who", keep: true, width: "10rem", value: (r) => r.who },
    ...(rows.some((r) => r.act) ? [{ key: "act", label: "Receipt, or fix it", keep: true, width: "11rem", value: (r: Done) => (r.act ? "Fix" : null), cell: (r: Done) => r.act ?? null }] : []),
  ];
  const n = (key: string) => (key === "all" ? rows.length : rows.filter((r) => r.tags.includes(key as Tag)).length);
  const tags = TAGS.map((t) => ({ ...t, n: n(t.key) })).filter((t) => t.n);
  return (
    <Section title="What happened" label="What happened">
      {rows.length ? (
        <SwitchView rows label="Show" className="fam-story" options={tags.length > 2 ? tags : []}>
          <DataTable label="What happened" columns={columns} rows={rows} rowKey={(r) => r.key} wide limit={rows.length} more={{ page: 1, href: () => "" }} extras={{ attrs: (r) => ({ "data-tags": r.tags.join(" ") }) }} selected={(r) => r.key === raised} />
        </SwitchView>
      ) : <EmptyState>Nothing has happened with this family yet.</EmptyState>}
    </Section>
  );
}
