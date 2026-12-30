import { Avatar } from "@/components/avatar";
import { DataTable } from "@/components/data-table";
import type { Column } from "@/lib/ux-rules";
import { EntityLink } from "@/components/entity-link";
import { GradeChip } from "@/components/grade-chip";
import Link from "@/components/link";
import { DetailPanel } from "@/components/detail-panel";
import { Notice } from "@/components/parts";
import { PaidSplit } from "@/components/share-bar";
import { StatusChip, type State } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { ActionLink } from "@/components/ui/action";
import { refusedWords, saidWords } from "./answers";
import { PayForm } from "./pay-form";
import { Saved, sameRef, sendLinks } from "./saved";
import { agreeFee, correctCharge, correctPayment, reversePayment, settleCheck } from "./[family]/actions";
import { ROUTE, dmy, reminder, rs, waHref, type Option, type Recorded, type Year } from "./data";
import { agreements, oneAccount, wholeOf, type Agreement, type Line } from "./[family]/data";
import { SERVICE_WORDS, forWords, type FeeService } from "@/lib/fee-services";
import { AgreeFee } from "./agree-fee";
import { requireRight } from "@/lib/rights";
import { FixPayment } from "./fix-payment";
import { ChangeLine } from "./change-line";
import { one } from "./receipts/data";
import { ReceiptView } from "./receipts/view";
import { ReceiptSend } from "./receipts/send-icons";
import { ChildMoney } from "./transport/child-money";

const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
const ROW = "flex flex-wrap items-baseline justify-between gap-[var(--space-2)]";
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const cents = (n: number) => Math.round(n * 100) / 100;

type Keep = { q?: string; status?: string; year?: string; page?: string; grade?: string; class?: string; age?: string; service?: string };

/** The family's drawer (SO-fee-desk v2): what is open to check, the year's exact calculation (each child's lines, owed, each payment, paid, balance, due now), the instalments, then the payment form. `id` is a family, or "new" to choose one. `here` is this drawer's address, where a correction or a check comes back to. */
export async function FeeDrawer({ id, early, plan, families, years, actor, keep, closeHref, here, day, refused, said, done, tab, receipt }: {
  /** a receipt of this family opened in place (Nimish 18 Dec: no page of its own): its tab comes first and opens */
  receipt?: { r: NonNullable<Awaited<ReturnType<typeof one>>>; said?: string; check?: Parameters<typeof ReceiptView>[0]["check"] };
  id: string; early?: Promise<readonly [Awaited<ReturnType<typeof oneAccount>>, Awaited<ReturnType<typeof reminder>>]>; tab?: string; plan: Year; families: Option[]; years: string[]; actor: string; keep: Keep; closeHref: string; here: string; day: string; refused?: string; said?: string; done: Recorded | null;
}) {
  // the account, the parents' reminder (the engine) and the right to agree a fee are read together (17 Dec: one after another made a cold open slow)
  const [a, wa, mayAgree] = id === "new" ? [null, null, false] : await Promise.all([early ?? Promise.all([oneAccount(id, actor, plan.label), reminder(id, actor)]), requireRight("fee_terms")]).then(([[acc, rem], may]) => [acc, rem, may] as const);
  if (id !== "new" && !a) return null;
  // agreed fees (ADR 0228): the year's agreements (each child's history, newest first)
  const terms = a ? await agreements(id, a.year) : { computed: false, list: [] as Agreement[] };
  const name = families.find((f) => f.id === id)?.name ?? "";
  const byChild = a ? [...Map.groupBy(a.charges, (c) => c.child)] : [];
  const sum = (ls: Line[]) => cents(ls.reduce((t, c) => t + c.amount, 0));
  const other = a ? cents(a.owed - sum(a.charges)) : 0;
  // anyone with the fees right may change a line (ADR 0185); a reversal, a sibling benefit, a one-time fee and a line already reversed are not changed here
  const fixable = (p: { reverses: string | null; reversedBy: string | null; route: string }) => !p.reverses && !p.reversedBy && p.route !== "brought_forward";
  const correctable = (l: Line) => !l.reverses && !l.reversedBy && l.kind !== "benefit" && l.kind !== "one_time";
  // each service's instalments on their own (ADR 0296), paid or late by that service's own money
  const several = (a?.services.length ?? 0) > 1;
  const steps = a
    ? [...Map.groupBy([...a.charges].sort((x, y) => x.dueOn.localeCompare(y.dueOn)), (c) => `${c.service} ${c.dueOn}`).values()].map((g) => {
        const { service, dueOn: on } = g[0];
        const left = days(a.today, on);
        const step = a.steps.find((s) => s.service === service && s.on === on);
        const state: [State, string] = !step || step.amount <= step.paid ? ["feePaid", "Paid"] : left <= 0 ? ["feeOverdue", "Overdue"] : left <= plan.soon ? ["feeSoon", `Due in ${left} day${left === 1 ? "" : "s"}`] : ["notYet", "Not yet due"];
        return { service, on, label: [...new Set((g.some((c) => !c.reverses) ? g.filter((c) => !c.reverses) : g).map((c) => c.label))].join(", "), amount: sum(g), state };
      })
    : [];
  const [hereBase, hereQuery] = here.split("?");
  const inYear = (y: string) => { const u = new URLSearchParams(hereQuery); u.delete("page"); u.delete("status"); u.set("year", y); return `${hereBase}?${u}`; };
  const elsewhere = a ? cents(a.elsewhere.filter((e) => e.balance > 0).reduce((t, e) => t + e.balance, 0)) : 0;
  const cleared = a ? cents(a.payments.reduce((t, p) => t + p.amount, 0) - a.paid) : 0;
  const hidden = (k: string, v: string) => <input type="hidden" name={k} value={v} />;
  const notices = (
    <>
      {refused ? <Notice tone="terracotta" alert>{refusedWords(refused)}</Notice> : null}
      {done ? <Saved done={done} /> : null}
      {said && saidWords(said) ? <Notice tone="neem">{saidWords(said)}</Notice> : null}
    </>
  );
  const check = a?.checks.length ? (
    <section aria-label="Needs check" className="mb-[var(--space-3)] grid gap-[var(--space-2)]">
      <h3><strong>Needs check</strong></h3>
      {a.checks.map((c) => (
        <form key={c.id} action={settleCheck} className="grid gap-[var(--space-1)]">
          {hidden("id", c.id)}{hidden("family", id)}{hidden("from", here)}
          <span><strong><EntityLink kind="child" id={c.childId}>{c.child}</EntityLink></strong> · {c.year} · {c.reason}</span>
          <div className="b-field"><input name="note" aria-label="Comment" placeholder="Comment" /></div>
          <div><Button type="submit" variant="outline" icon="confirm">Mark checked</Button></div>
        </form>
      ))}
    </section>
  ) : null;
  // the Due now row's own action (Nimish 14 Dec): one WhatsApp per parent with a phone; while the pay-link switch is on the click puts the family's pay link in the message
  const sending = wa && !("down" in wa) && wa.state === "due" ? (
    <span className="inline-flex flex-wrap justify-center gap-[var(--space-1)]">
      {wa.reminders.map((r, i) => (
        <ActionLink key={r.wa_link} kind="send" small className="whitespace-nowrap" href={waHref(id, i, wa, r.wa_link)} target="_blank" rel="noopener" aria-label={`WhatsApp ${r.parent_first_name}`}>
          {"pay_links" in wa && wa.pay_links ? "Pay link" : "WhatsApp"} · <EntityLink kind="family" id={id} inside>{r.parent_first_name}</EntityLink>
        </ActionLink>
      ))}
    </span>
  ) : null;
  type Sum = { key: string; label: React.ReactNode; on: string; amount: number; tone?: "ok" | "late"; strong?: boolean; state?: React.ReactNode };
  const stepRow = (s: (typeof steps)[number]): Sum => ({ key: `${s.service} ${s.on}`, label: s.label, on: dmy(s.on), amount: s.amount, tone: s.state[0] === "feePaid" ? "ok" : s.state[0] === "feeOverdue" ? "late" : undefined, state: <StatusChip state={s.state[0]} words={s.state[1]} /> });
  const left = (n: number, late: number) => (n > 0 ? <>{rs(n)} left{late > 0 ? <span className="text-[var(--state-late)]">, {rs(late)} overdue</span> : null}</> : n < 0 ? `${rs(-n)} in credit` : "paid up");
  // a heading for each service with what it comes to and what is left, its instalments under it, then the year's totals
  const folds = a && several
    ? [
        ...a.services.map((s) => ({
          key: s.service as string, open: true,
          head: <span><strong>{SERVICE_WORDS[s.service]}</strong> <span className={MUTED}>{rs(s.owed)} · {left(s.balance, s.overdue)}</span></span>,
          rows: steps.filter((x) => x.service === s.service).map(stepRow),
        })),
      ]
    : [];
  const sumRows: Sum[] = a
    ? [
        ...(several ? [] : steps.map((s) => stepRow(s))),
        { key: "owed", label: <strong>Owed</strong>, on: "", amount: a.owed, strong: true },
        // the Due now row carries its own action: WhatsApp to each parent, with the pay link while the switch is on
        { key: "due", label: "Due now", on: a.overdue > 0 && a.since ? dmy(a.since) : "", amount: a.overdue, tone: a.overdue > 0 ? "late" : undefined,
          state: sending ?? (a.overdue > 0 ? <StatusChip state="feeOverdue" /> : <StatusChip state={a.balance <= 0 ? "feePaid" : "feeUpToDate"} />) },
        ...(other ? [{ key: "other", label: "Other years", on: "", amount: other }] : []),
        ...(cleared > 0 ? [{ key: "cleared", label: "Cleared to other years", on: "", amount: cleared }] : []),
        ...(elsewhere
          ? [{ key: "elsewhere", label: "Balance in other years", on: "", amount: elsewhere,
               state: <>{a.elsewhere.filter((e) => e.balance > 0).map((e) => <Link key={e.year} href={inYear(e.year)} className="mx-[var(--space-1)]">Open {e.year}</Link>)}</> }]
          : []),
      ]
    : [];
  const toneText = (t?: "ok" | "late") => (t === "ok" ? "text-[var(--state-ok)]" : t === "late" ? "text-[var(--state-late)]" : "");
  const sumCols: Column<Sum>[] = [
    { key: "item", label: "Instalment", width: "9.5rem", value: (r) => r.key, cell: (r) => r.label },
    { key: "on", label: "Due on", width: "7.5rem", value: (r) => r.on || null, cell: (r) => <span className="whitespace-nowrap">{r.on}</span> },
    { key: "amount", label: "Amount", width: "7rem", num: true, keep: true, value: (r) => rs(r.amount), cell: (r) => (r.strong ? <strong>{rs(r.amount)}</strong> : <span className={toneText(r.tone)}>{rs(r.amount)}</span>) },
    { key: "state", label: "Status", width: "11.5rem", status: true, value: (r) => (r.state ? "state" : null), cell: (r) => r.state ?? null },
  ];
  const overview = a ? (
    <section aria-label="The calculation" className="grid gap-[var(--space-3)]">
      <PaidSplit
        band
        paid={rs(a.paid)}
        remaining={rs(Math.max(0, a.balance))}
        credit={a.balance < 0 ? rs(-a.balance) : undefined}
        share={a.owed > 0 ? (a.paid / a.owed) * 100 : 100}
        rest={a.overdue > 0 ? "act" : steps.some((s) => s.state[0] === "feeSoon") ? "wait" : "quiet"}
        remainingWords={a.balance < 0 ? "Paid ahead" : a.overdue > 0 ? `Remaining · ${rs(a.overdue)} overdue` : "Remaining"}
      />
      {/* one table (Nimish 14 Dec): each instalment, then the year's totals; every amount in one right-aligned column, every state in one */}
      <DataTable label="Instalments and balance" columns={sumCols} rows={several ? [] : sumRows} rowKey={(r) => r.key}
        folds={several ? [...folds, { key: "all", open: true, head: <strong>Everything together</strong>, rows: sumRows }] : undefined} />
    </section>
  ) : null;
  // a child's agreed fee (ADR 0228): the school's fee, the agreed fee and the concession, each change with why, who and when; and, for
  // someone holding `fee_terms` on a year the school works out, Set agreed fee
  const agreed = (childId: string, child: string, ls: Line[]) => {
    if (!a) return null;
    const mine = terms.list.filter((t) => t.childId === childId);
    const live = ls.filter((l) => l.kind === "instalment" && !l.reverses && !l.reversedBy).sort((x, y) => x.dueOn.localeCompare(y.dueOn));
    const now = cents(live.reduce((t, l) => t + l.amount, 0));
    const school = mine[0]?.schoolFee ?? now;
    const may = mayAgree && terms.computed && live.length > 0;
    if (!mine.length && !may) return null;
    const asLine = (l: Line) => ({ label: l.label, dueOn: l.dueOn, amount: l.amount });
    return (
      <section aria-label={`${child}'s agreed fee`} className="grid gap-[var(--space-1)]">
        {mine.length ? (
          <p className="flex flex-wrap gap-x-[var(--space-3)]">
            <span>School&apos;s fee <span className="num line-through">{rs(school)}</span></span>
            <span>Agreed fee <strong className="num">{rs(mine[0].agreedFee)}</strong></span>
            {school > mine[0].agreedFee ? <span className="text-[var(--state-ok)]">Concession <strong className="num">{rs(cents(school - mine[0].agreedFee))}</strong></span> : null}
          </p>
        ) : null}
        {may ? (
          <AgreeFee family={id} child={childId} name={child} year={a.year} from={`${here}&tab=fee`} schoolFee={school} current={now}
            due={live.filter((l) => l.dueOn <= a.today).map(asLine)} future={live.filter((l) => l.dueOn > a.today).map(asLine)}
            oneTime={ls.filter((l) => l.kind === "one_time" && !l.reverses && !l.reversedBy).map(asLine)} overdue={a.overdue > 0} today={a.today} action={agreeFee} />
        ) : null}
        {mine.length ? (
          // who set it and why, one line each, the rest on hover (Nimish 16 Dec: the reason never fills the plan's view)
          <ul aria-label={`${child}'s agreed fee history`} className="grid gap-[var(--space-1)]">
            {mine.map((t) => (
              <li key={t.id} className={`${MUTED} truncate`} title={t.reason}>
                <span className="num">{dmy(t.at.slice(0, 10))}</span> · {t.setBy} set {rs(t.schoolFee)} → <span className="num">{rs(t.agreedFee)}</span>: “{t.reason}”{t.current ? "" : " (replaced)"}
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    );
  };
  // each child's lines, each one changed in place (ADR 0185 item 11): one table, every amount in one column, Change a small row action (Nimish 14 Dec)
  type FeeRow = Line | { id: string; total: string; amount: number; strong?: boolean };
  const isLine = (r: FeeRow): r is Line => !("total" in r);
  const lineCols: Column<FeeRow>[] = [
    { key: "line", label: "Line", value: (r) => (isLine(r) ? r.label : r.total),
      cell: (r) => isLine(r) ? (
        <>
          {r.label}
          {/* only in History: a cancelled line or its reversal, with why (Nimish 16 Dec: never a reason inside the current plan's rows) */}
          {r.reverses || r.reversedBy ? <span className={`${MUTED} block`}>{[r.reverses ? "Reversal" : "Cancelled", r.note ?? ""].filter(Boolean).join(" · ")}</span> : null}
        </>
      ) : r.strong ? <strong>{r.total}</strong> : <span className={MUTED}>{r.total}</span> },
    { key: "on", label: "Due on", width: "8rem", value: (r) => (isLine(r) ? dmy(r.dueOn) : null), cell: (r) => (isLine(r) ? <span className="whitespace-nowrap">{dmy(r.dueOn)}</span> : null) },
    { key: "amount", label: "Amount", width: "7rem", num: true, keep: true, value: (r) => rs(r.amount), cell: (r) => (!isLine(r) && r.strong ? <strong>{rs(r.amount)}</strong> : rs(r.amount)) },
    { key: "change", label: "Change", width: "6.5rem", keep: true, value: (r) => (mayAgree && isLine(r) && correctable(r) ? "Change" : null),
      cell: (r) => (mayAgree && isLine(r) && correctable(r) && a ? <ChangeLine id={r.id} family={id} from={`${here}&tab=fee`} amount={r.amount} owed={a.balance} label={r.label} action={correctCharge} /> : null) },
  ];
  const kinds = (ls: Line[]): FeeService[] => (a?.services ?? []).map((s) => s.service).filter((k) => ls.some((l) => l.service === k && !l.reverses && !l.reversedBy));
  const current = (ls: Line[]) => ls.filter((l) => !l.reverses && !l.reversedBy).sort((x, y) => x.dueOn.localeCompare(y.dueOn));
  const changed = byChild.flatMap(([, ls]) => ls.filter((l) => l.reverses || l.reversedBy)).sort((x, y) => x.dueOn.localeCompare(y.dueOn));
  // each child's lines under a heading row (with the agreed fee), the child's subtotal last ("Subtotal": the heading row names, and links, the child); then the year's total; each line changed in place (ADR 0185 item 11)
  const lines = a ? (
    <DataTable
      label="Fee and instalments"
      columns={mayAgree ? lineCols : lineCols.filter((c) => c.key !== "change")}
      rows={[]}
      rowKey={(r) => r.id}
      folds={[
        ...byChild.map(([child, ls]) => ({
          key: child || "family",
          open: true,
          head: (
            <span className="grid w-full gap-[var(--space-1)]">
              <span className="flex items-center gap-[var(--space-2)]">
                <Avatar name={child || a.last} grade={ls[0].code ?? undefined} />
                <strong>{child ? <EntityLink kind="child" id={ls[0].childId}>{child}</EntityLink> : "The family"}</strong>
                {ls[0].code && ls[0].grade ? <GradeChip grade={ls[0].code} label={ls[0].grade} /> : null}
              </span>
              {ls[0].childId ? agreed(ls[0].childId, child, ls) : null}
            </span>
          ),
          // the plan as it stands: cancelled lines and their reversals net to nothing and go to History below
          // each service's lines together with their own subtotal, when the child has more than one
          rows: [
            ...(kinds(ls).length > 1
              ? kinds(ls).flatMap((k) => { const of = ls.filter((l) => l.service === k); return [...current(of), { id: `${child}|${k}`, total: SERVICE_WORDS[k], amount: sum(of) }]; })
              : current(ls)),
            { id: `${child}|subtotal`, total: "Subtotal", amount: sum(ls) },
          ] as FeeRow[],
        })),
        ...(changed.length
          ? [{ key: "history", open: false, head: <span className={MUTED}>History · {changed.length} cancelled or reversed lines</span>, rows: changed as FeeRow[] }]
          : []),
        {
          key: "year",
          open: true,
          head: <strong>{a.year}</strong>,
          rows: [...(other ? [{ id: "other", total: "Other years", amount: other }] : []), { id: "owed", total: "Owed", amount: a.owed, strong: true }] as FeeRow[],
        },
      ]}
    />
  ) : null;
  // each payment, its receipt linked where it has one
  const paid = a ? (
    <div className="grid gap-[var(--space-2)]">
      {a.payments.length ? (
        <ul aria-label="Payments" className="grid gap-[var(--space-2)]">
          {a.payments.map((p) => (
            <li key={p.id} className="grid gap-[var(--space-1)]">
              <span className={ROW}>
              <span>
                {dmy(p.paidOn)} · {ROUTE[p.route] ?? p.route}{p.reference ? ` · ${p.reference}` : ""}
                {p.services.length ? <strong className="block">{forWords(p.services)}</strong> : null}
                <span className={`${MUTED} block`}>
                  {p.receipt ? <Link href={`/fees/receipts?r=${encodeURIComponent(p.receipt)}`}>{p.receipt}</Link> : p.route === "brought_forward" ? "Brought forward, no receipt" : "No receipt"}
                </span>
                {p.receipt ? (
                  <span className={`${MUTED} flex flex-wrap items-center gap-[var(--space-2)]`}>
                    <Link href={`/fees/receipts/print?r=${encodeURIComponent(p.receipt)}`}>Print</Link>
                    {/* a fee-sheet receipt has no date of its own: its WhatsApp words come from the receipt (ADR 0252), through the route */}
                    {p.route === "brought_forward" ? null : sendLinks(id, a.send, p.receipt, p.amount, p.paidOn, p.services.length === 1 ? p.services[0] : null)}
                    <ReceiptSend no={p.receipt} wa={p.route === "brought_forward" ? a.send.parents : []} email={a.send.emailable} back={`${here}&tab=payments`} />
                  </span>
                ) : null}
              </span>
              <span className="num">{rs(p.amount)}</span>
              </span>
              {p.reverses || p.reversedBy ? <span className={MUTED}>{p.reverses ? "Reversal" : "Reversed"}{(p.reverses ? p.note : p.reversedNote) ? ` · ${p.reverses ? p.note : p.reversedNote}` : ""}</span> : null}
              {p.twin ? <span role="note" className="text-[length:var(--text-label)] text-[var(--state-late)]">{sameRef(p.twin)}</span> : null}
              {fixable(p) && p.part ? <span className={MUTED}>Part of {rs(p.whole)}: Fix is on its first line.</span> : null}
              {fixable(p) && !p.part ? <FixPayment p={wholeOf(p)} family={id} from={`${here}&tab=payments`} families={families} years={years} reverse={reversePayment} correct={correctPayment} /> : null}
            </li>
          ))}
        </ul>
      ) : <p className={MUTED}>No payment yet.</p>}
      <p className={ROW}><strong>Paid</strong><strong className={`num ${a.paid > 0 ? "text-[var(--state-ok)]" : ""}`}>{rs(a.paid)}</strong></p>
    </div>
  ) : null;
  const remind = wa && ("down" in wa || wa.state !== "due") ? (
    <section aria-label="Remind on WhatsApp" className="mb-[var(--space-3)] grid gap-[var(--space-2)]">
      <h3 className={MUTED}>Remind on WhatsApp</h3>
      {"down" in wa ? (
        <Notice tone="terracotta" alert>{wa.down}</Notice>
      ) : (
        <p className={MUTED}>
          {wa.state === "held" ? "Reminder held: this family needs a check first." : wa.state === "no phone" ? "No parent's phone on record." : "Nothing is due now."}
        </p>
      )}
    </section>
  ) : null;
  const form = (
    <section aria-label="Record a payment">
      <PayForm family={id} families={families} years={years} day={day} keep={keep} twin={refused === "twin"} refused={Boolean(refused)} />
    </section>
  );
  return (
    <DetailPanel
      modal
      summary={{ title: "", stats: [] }}
      open={{
        key: `family:${id}`,
        kind: "child",
        title: a ? `${a.last || "Unnamed"} family` : "Record a payment",
        heading: a && a.last ? <><EntityLink kind="family" id={id}>{a.last}</EntityLink> family</> : undefined,
        line: a ? <>{name ? <><EntityLink kind="family" id={id}>{name}</EntityLink> · </> : null}{a.year}</> : undefined,
        closeHref,
        lead: a ? notices : <>{notices}{form}</>,
        actions: a ? <Link href={`/fees/${id}?year=${encodeURIComponent(a.year)}`}>Open the full account</Link> : undefined,
        tab: receipt ? (tab && tab !== "receipt" ? tab : "receipt") : (tab ?? undefined),
        tabs: a
          ? [
              ...(receipt ? [{ key: "receipt", label: `Receipt ${receipt.r.no.split("/").pop()}`, body: <ReceiptView r={receipt.r} said={receipt.said} check={receipt.check} back={`${here}&tab=payments`} /> }] : []),
              { key: "overview", label: "Overview", body: <div className="b-pair"><div className="grid gap-[var(--space-3)]">{check}{overview}{remind}</div>{form}</div> },
              // each child's grade this year, transport, Add a charge and Place in the year come first (ADR 0272), then the lines
              { key: "fee", label: "Fee and instalments", body: <>{await ChildMoney({ family: id, year: a.year, actor, today: a.today, from: `${here}&tab=fee` })}{lines}</> },
              { key: "payments", label: "Payments", body: paid },
            ]
          : [],
      }}
    />
  );
}
