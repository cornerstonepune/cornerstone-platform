import { Fragment } from "react";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import Link from "@/components/link";
import { Notice } from "@/components/parts";
import { Section } from "@/components/section";
import type { Stat } from "@/components/stat-tile";
import { StatusChip, type State } from "@/components/status-chip";
import { requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { correctCharge, correctPayment, reversePayment } from "./[family]/actions";
import { oneAccount, wholeOf, type Account, type Line } from "./[family]/data";
import { SERVICE_WORDS, forWords, type FeeService } from "@/lib/fee-services";
import { ChangeLine } from "./change-line";
import { ROUTE, dmy, familyPayments, feeFamilies, newestPlan, planYears, rs, type FamilyPayment } from "./data";
import { FixPayment } from "./fix-payment";
import { PAY_REFUSED, PayForm } from "./pay-form";
import { PayWindow } from "./pay-window";
import { sendTo } from "./receipts/data";
import { ReceiptSend } from "./receipts/send-icons";
import { ChildMoney } from "./transport/child-money";

const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
/** Where a fee form sent from the family's own page answers. */
const here = (family: string) => `/setup/families/${family}?tab=fees`;

/** Record a payment on the family's own page: the same form as the Fees page, answered here. A refusal that is not the payment form's is said by the page. */
export async function RecordHere({ id, name, day, refused }: { id: string; name: string; day: string; refused?: string }) {
  const said = refused ? PAY_REFUSED[refused] : undefined;
  return (
    <PayWindow key={said ?? ""} title={`Payment from the ${name}`} open={Boolean(said)}>
      {said ? <Notice tone="terracotta" alert>{said} Nothing was recorded.</Notice> : null}
      <PayForm family={id} families={[]} years={await planYears()} day={day} to="family" twin={refused === "twin"} refused={Boolean(said)} />
    </PayWindow>
  );
}

/** One family's accounts for the years it is charged in, oldest first: read once for the page's figures, its tables and what is charged. */
export async function familyAccounts(id: string, actor: string, years: readonly string[]): Promise<Account[]> {
  return (await Promise.all(years.map((y) => oneAccount(id, actor, y)))).filter((a) => a !== null).filter((a) => a.charges.length || a.steps.some((s) => s.amount || s.paid));
}

type Kid = { id: string; first: string };
/** One line of a year's table: what is charged on one day for one thing, and how much of it is paid. */
type Due = { key: string; label: string; service: FeeService; children: Kid[]; on: string; amount: number; paid: number };
const cents = (n: number) => Math.round(n * 100) / 100;
const left = (d: Pick<Due, "amount" | "paid">) => Math.max(0, cents(d.amount - d.paid));
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

function dues(a: Account): Due[] {
  return a.steps
    .filter((s) => s.amount !== 0 || s.paid !== 0)
    .map((s) => {
      const of = a.charges.filter((c) => c.service === s.service && c.dueOn === s.on && !c.reverses && !c.reversedBy);
      const named = of.filter((c) => c.kind !== "benefit");
      return {
        key: `${s.service} ${s.on}`, service: s.service, on: s.on, amount: s.amount, paid: s.paid,
        label: [...new Set((named.length ? named : of).map((c) => c.label))].sort((x, y) => x.localeCompare(y, "en", { numeric: true })).join(", ") || SERVICE_WORDS[s.service],
        children: [...new Map(of.flatMap((c) => (c.childId ? [[c.childId, { id: c.childId, first: c.child }] as const] : []))).values()].sort((x, y) => x.first.localeCompare(y.first)),
      };
    });
}

/** Where a line stands, from its own money and date: paid, how many days late, how soon it is due. */
function stands(d: Due, today: string, soon: number): { state: State; words: string } {
  if (left(d) <= 0) return { state: "feePaid", words: "Paid" };
  const n = days(today, d.on);
  if (n <= 0) return { state: "feeOverdue", words: n === 0 ? "Due today" : `${-n} ${n === -1 ? "day" : "days"} late` };
  return n <= soon ? { state: "feeSoon", words: `Due in ${n} ${n === 1 ? "day" : "days"}` } : { state: "notYet", words: "Not yet due" };
}

/** The family's money in three figures: late now, what falls due next, and what this year has brought. */
export function feeFigures(accounts: readonly Account[], today: string): Stat[] {
  const all = accounts.flatMap((a) => dues(a)).filter((d) => left(d) > 0);
  const late = cents(all.filter((d) => d.on <= today).reduce((t, d) => t + left(d), 0));
  const next = all.filter((d) => d.on > today).map((d) => d.on).sort()[0];
  const then = cents(all.filter((d) => d.on === next).reduce((t, d) => t + left(d), 0));
  return [
    { id: "late", line: "Late now", value: rs(late), tone: late > 0 ? "act" : "ok" },
    ...(next ? [{ id: "next", line: `Due by ${dmy(next)}`, value: rs(then), tone: "wait" as const }] : []),
    ...(accounts[0] ? [{ id: "paid", line: `Paid for ${accounts[0].year}`, value: rs(accounts[0].paid), tone: "ok" as const }] : []),
  ];
}

/** The children a fee is for, each a link to their own page. */
const Kids = ({ of }: { of: readonly Kid[] }) => of.map((k, i) => <Fragment key={k.id}>{i ? " and " : ""}<EntityLink kind="child" id={k.id}>{k.first}</EntityLink></Fragment>);

/** A table a year (Nimish, 29 Dec: "fees of this year or next year, then the components of the fees"): each fee, when it is due, how much, how much is
 *  paid, what is left and where it stands, with the year's total under it. `next`: the label of the year still to come; `soon`: how many days ahead a due date is said to be near. */
export function FamilyYears({ accounts, next, today, soon }: { accounts: readonly Account[]; next?: string; today: string; soon: number }) {
  // whose a fee is and what it is for are columns only where the lines differ; said once over the table where they do not (Nimish, 29 Dec: the same two
  // names and "School fees" on every line)
  const every = accounts.flatMap((a) => dues(a));
  const whose = (d: Due) => d.children.map((k) => k.first).join(" and ");
  const several = new Set(every.map(whose)).size > 1;
  const mixed = new Set(every.map((d) => d.service)).size > 1;
  type Row = Due | { key: "total"; amount: number; paid: number; balance: number };
  const isDue = (r: Row): r is Due => r.key !== "total";
  const nil = <span className="text-[var(--ink-faint)]">{rs(0)}</span>;
  const columns: Column<Row>[] = [
    { key: "fee", label: "Fee", keep: true, value: (r) => (isDue(r) ? r.label : "Total"), cell: (r) => (isDue(r) ? r.label : <strong>Total</strong>) },
    ...(several ? [{ key: "child", label: "Child", keep: true, width: "14rem", value: (r: Row) => (isDue(r) ? whose(r) : null), cell: (r: Row) => (isDue(r) ? <Kids of={r.children} /> : null) }] : []),
    ...(mixed ? [{ key: "for", label: "For", keep: true, width: "7.5rem", value: (r: Row) => (isDue(r) ? SERVICE_WORDS[r.service] : null) }] : []),
    { key: "due", label: "Due on", keep: true, width: "8rem", value: (r) => (isDue(r) ? dmy(r.on) : null), cell: (r) => (isDue(r) ? <span className="num whitespace-nowrap">{dmy(r.on)}</span> : null) },
    { key: "amount", label: "Amount", keep: true, num: true, width: "7rem", value: (r) => rs(r.amount), cell: (r) => (isDue(r) ? rs(r.amount) : <strong>{rs(r.amount)}</strong>) },
    { key: "paid", label: "Paid", keep: true, num: true, width: "7rem", value: (r) => rs(r.paid), cell: (r) => (isDue(r) ? (r.paid ? rs(r.paid) : nil) : <strong>{rs(r.paid)}</strong>) },
    { key: "left", label: "Left", keep: true, num: true, width: "7rem", value: (r) => rs(isDue(r) ? left(r) : Math.max(0, r.balance)), cell: (r) => (isDue(r) ? (left(r) ? rs(left(r)) : nil) : <strong>{rs(Math.max(0, r.balance))}</strong>) },
    { key: "state", label: "Status", keep: true, status: true, width: "9rem", value: (r) => (isDue(r) ? stands(r, today, soon).words : null), cell: (r) => (isDue(r) ? <StatusChip {...stands(r, today, soon)} compact /> : null) },
  ];
  if (!accounts.length) return <EmptyState>No fee is charged to this family.</EmptyState>;
  return accounts.map((a) => {
    const rows = dues(a);
    const title = `${a.year === next ? "Next year" : "This year"}, ${a.year}`;
    return (
      <Section key={a.year} title={title} label={`Fees ${a.year}`}>
        {rows.length && (!several || !mixed) ? (
          <p className="b-muted mb-[var(--space-2)]">
            {mixed ? "Every fee here is" : SERVICE_WORDS[rows[0].service]}{!several && rows[0].children.length ? <> for <Kids of={rows[0].children} /></> : null}
          </p>
        ) : null}
        <DataTable label={title} columns={columns} wide like={every} rows={[...rows, { key: "total", amount: cents(rows.reduce((t, r) => t + r.amount, 0)), paid: cents(rows.reduce((t, r) => t + r.paid, 0)), balance: cents(rows.reduce((t, r) => t + left(r), 0)) }]} rowKey={(r) => r.key} />
      </Section>
    );
  });
}

/** Every payment of one family, newest first, each with its receipt, the buttons that send it, and Fix. */
export async function FamilyPayments({ id }: { id: string }) {
  const [rows, send, years, plan] = await Promise.all([familyPayments(id), sendTo(id), planYears(), newestPlan()]);
  const families = plan ? await feeFamilies(plan) : [];
  const columns: Column<FamilyPayment>[] = [
    { key: "on", label: "Paid on", keep: true, width: "8rem", value: (p) => dmy(p.paidOn) },
    { key: "amount", label: "Amount", keep: true, num: true, width: "8rem", value: (p) => rs(p.amount) },
    { key: "for", label: "For", keep: true, width: "10rem", value: (p) => forWords(p.services) || null },
    { key: "how", label: "How", width: "12rem", value: (p) => [ROUTE[p.route] ?? p.route, p.reference].filter(Boolean).join(" · ") },
    {
      key: "receipt", label: "Receipt", keep: true, width: "10rem", value: (p) => p.receipt ?? (p.reversed ? "reversed" : "no receipt"),
      cell: (p) => (p.receipt ? <Link href={`/fees/receipts?r=${encodeURIComponent(p.receipt)}`}>{p.receipt}</Link> : <span className="text-[var(--ink-muted)]">{p.reversed ? "reversed" : "no receipt"}</span>),
    },
    {
      key: "send", label: "Send the receipt", keep: true, value: (p) => (p.receipt ? "Send" : null),
      cell: (p) => (p.receipt ? <ReceiptSend no={p.receipt} wa={p.route === "brought_forward" ? [] : send.parents} email={send.emailable} back={`/fees?drawer=${id}&tab=payments`} /> : null),
    },
    {
      key: "fix", label: "If it is wrong", keep: true, value: (p) => (p.reversed || p.route === "brought_forward" ? null : "Fix"),
      cell: (p) => (p.reversed || p.route === "brought_forward" ? null : p.part ? <span className={MUTED}>Part of {rs(p.whole)}, fixed on its first line</span> : <FixPayment p={wholeOf(p)} family={id} from={here(id)} families={families} years={years} reverse={reversePayment} correct={correctPayment} />),
    },
  ];
  return (
    <Section title="Payments received" count={rows.length} label="Payments" why="Every payment from this family, newest first. One transfer for school fees and transport is a line, and a receipt, for each. WhatsApp opens the chat with the receipt's words filled in; email shows you the email before it goes. Fix puts a wrong payment right and keeps the old line.">
      {rows.length ? <DataTable label="Payments" columns={columns} rows={rows} rowKey={(p) => p.id} limit={rows.length} more={{ page: 1, href: () => "" }} /> : <EmptyState>No payment yet.</EmptyState>}
    </Section>
  );
}

/** What the family is charged, a fold a year with this year open, and Change on a line for whoever may change a fee; under it, each child's charges and transport. */
export async function FamilyCharges({ id, actor, accounts: got, today }: { id: string; actor: string; accounts: readonly Account[]; today: string }) {
  const [plan, may] = await Promise.all([newestPlan(), requireRight("fee_terms")]);
  type Row = Line & { owed: number };
  const columns: Column<Row>[] = [
    { key: "child", label: "Child", keep: true, width: "10rem", value: (l) => l.child || "The family", cell: (l) => (l.child ? <EntityLink kind="child" id={l.childId}>{l.child}</EntityLink> : "The family") },
    { key: "line", label: "For", keep: true, value: (l) => l.label },
    { key: "due", label: "Due on", keep: true, width: "8rem", value: (l) => dmy(l.dueOn), cell: (l) => <span className="whitespace-nowrap">{dmy(l.dueOn)}</span> },
    { key: "amount", label: "Amount", keep: true, num: true, width: "8rem", value: (l) => rs(l.amount) },
    { key: "state", label: "Status", status: true, width: "9rem", value: (l) => (l.late ? "late" : null), cell: (l) => (l.late ? <StatusChip state="feeOverdue" compact /> : null) },
    ...(may
      ? [{ key: "change", label: "Change", keep: true, width: "7rem", value: (l: Row) => (l.kind === "benefit" || l.kind === "one_time" ? null : "Change"),
           cell: (l: Row) => (l.kind === "benefit" || l.kind === "one_time" ? null : <ChangeLine id={l.id} family={id} from={here(id)} amount={l.amount} owed={l.owed} label={l.label} action={correctCharge} />) }]
      : []),
  ];
  return (
    <>
      {got.length ? (
        <Section title="What is charged" label="What is charged" why="Every fee line as it stands now, school fees, transport, daycare and clubs each on their own. A changed or cancelled line is kept in the fee account's history." aside={<Link href={`/fees/${id}`}>Open the fee account</Link>}>
          <DataTable
            label="What is charged"
            columns={columns}
            rows={[]}
            rowKey={(l) => l.id}
            // a fold for each service of each year (ADR 0296): what is late in one never colours another
            folds={got.flatMap((a) => a.services.map((s) => ({
              key: `${a.year} ${s.service}`,
              open: got.length === 1 || a.year === plan?.label,
              head: <span><strong>{SERVICE_WORDS[s.service]} {a.year}</strong> <span className={MUTED}>{rs(s.owed)} charged, {s.balance > 0 ? `${rs(s.balance)} left` : "paid up"}</span></span>,
              rows: a.charges.filter((l) => l.service === s.service && !l.reverses && !l.reversedBy).map((l) => ({ ...l, owed: a.balance })),
            })))}
          />
        </Section>
      ) : null}
      {plan ? (
        <Section title="Add a charge or transport" label="Add a charge or transport" why={`A late fee, a one-time fee or a transport place, for ${plan.label}.`}>
          <ChildMoney family={id} year={plan.label} actor={actor} today={today} from={here(id)} />
        </Section>
      ) : null}
    </>
  );
}
