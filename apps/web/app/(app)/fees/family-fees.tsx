import { Fragment } from "react";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import { Notice } from "@/components/parts";
import { PressWindow } from "@/components/press-window";
import { Section } from "@/components/section";
import { StatusChip, type State } from "@/components/status-chip";
import { SwitchView } from "@/components/switch-view";
import { sql } from "@/lib/db";
import { SERVICE_WORDS, type FeeService } from "@/lib/fee-services";
import { requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { agreeFee, correctCharge, reverseCharge } from "./[family]/actions";
import { ReverseLine } from "./[family]/confirm";
import { agreements, oneAccount, type Account, type Agreement, type Line } from "./[family]/data";
import { AgreeFee } from "./agree-fee";
import { ChangeLine } from "./change-line";
import { dmy, planYears, rs } from "./data";
import { PAY_REFUSED, PayForm } from "./pay-form";
import { ChildMoney } from "./transport/child-money";

// One family's fees on its own page (ADR 0334): a line a fee, this year or next, and every change to a fee made in the window its line opens.
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
const cents = (n: number) => Math.round(n * 100) / 100;
const sum = (ns: readonly number[]) => cents(ns.reduce((t, n) => t + n, 0));
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
/** Where a form on the family's page answers: the same page, on the same year. */
export const familyAt = (family: string, year?: string) => `/setup/families/${family}?year=${encodeURIComponent(year ?? "")}`;

/** Record a payment, on the family's own page: the same form as Money's, answered here. A refusal that is not the payment form's is said by the page. */
export async function RecordHere({ id, name, day, refused, next }: { id: string; name: string; day: string; refused?: string; /** the next step of an open thing: its card's main button */ next?: boolean }) {
  const said = refused ? PAY_REFUSED[refused] : undefined;
  return (
    <PressWindow key={said ?? ""} press="Record a payment" kind="pay" primary={next} title={`Payment from the ${name}`} open={Boolean(said)}>
      {said ? <Notice tone="terracotta" alert>{said} Nothing was recorded.</Notice> : null}
      <PayForm family={id} families={[]} years={await planYears()} day={day} to="family" twin={refused === "twin"} refused={Boolean(said)} />
    </PressWindow>
  );
}

export type FamilyMoney = { /** every fee year, oldest first, charged or not */ years: Account[]; /** what is left of each charge that stands */ left: Map<string, number>; terms: { year: string; computed: boolean; list: Agreement[] }[] };
/** One family's money, read once for the whole page: each year's account, what is left of each line, and each year's agreed fees. */
export async function familyMoney(id: string, actor: string, labels: readonly string[]): Promise<FamilyMoney> {
  const years = [...labels].sort();
  const [accounts, left, terms] = await Promise.all([
    Promise.all(years.map((y) => oneAccount(id, actor, y))),
    sql<{ id: string; left: number }[]>`select charge_id::text as id, left_to_pay::float8 as left from fee_lines_left('infinity', ${id}::uuid)`,
    Promise.all(years.map(async (year) => ({ year, ...(await agreements(id, year)) }))),
  ]);
  return { years: accounts.filter((a) => a !== null), left: new Map(left.map((l) => [l.id, l.left])), terms };
}
const charged = (a: Account) => a.charges.length > 0 || a.steps.some((s) => s.amount || s.paid);
const stands = (l: Line) => !l.reverses && !l.reversedBy;

/** What is late now, across the years: the sum, since when, and what it is for. */
export type Late = { amount: number; since: string; parts: { service: FeeService; amount: number }[] };
export function lateNow(money: FamilyMoney): Late | null {
  const parts = money.years.flatMap((a) => a.services.filter((s) => s.overdue > 0).map((s) => ({ service: s.service, amount: s.overdue })));
  const since = money.years.flatMap((a) => (a.since ? [a.since] : [])).sort()[0];
  if (!parts.length || !since) return null;
  return { amount: sum(parts.map((p) => p.amount)), since, parts: [...Map.groupBy(parts, (p) => p.service)].map(([service, of]) => ({ service, amount: sum(of.map((p) => p.amount)) })) };
}

/** A charge with something left to pay, due or not, oldest first: what an invoice can ask for. */
export type Owing = { id: string; service: FeeService; child: string; label: string; due: string; left: number };
export const owingOf = (money: FamilyMoney): Owing[] =>
  money.years
    .flatMap((a) => a.charges.filter(stands).map((l) => ({ id: l.id, service: l.service, child: l.child, label: l.label, due: l.dueOn, left: money.left.get(l.id) ?? 0 })))
    .filter((l) => l.left > 0)
    .sort((x, y) => x.due.localeCompare(y.due) || x.label.localeCompare(y.label, "en", { numeric: true }));

/** One fee of one child: everything a year charges for one thing. */
type Fee = { key: string; service: FeeService; childId: string | null; child: string; amount: number; left: number; paid: number; next: { amount: number; on: string; late: boolean } | null; lines: Line[] };
function feesOf(a: Account, left: FamilyMoney["left"]): Fee[] {
  const live = a.charges.filter(stands);
  const groups = [...Map.groupBy(live, (l) => `${l.service}|${l.childId ?? ""}`)];
  const order = a.services.map((s) => s.service);
  return groups
    .map(([key, lines]): Fee => {
      const amount = sum(lines.map((l) => l.amount));
      const owing = lines.filter((l) => (left.get(l.id) ?? 0) > 0).sort((x, y) => x.dueOn.localeCompare(y.dueOn));
      const rest = sum(owing.map((l) => left.get(l.id) ?? 0));
      const late = owing.filter((l) => l.dueOn <= a.today);
      const next = late.length ? late : owing.filter((l) => l.dueOn === owing[0].dueOn);
      return {
        key, service: lines[0].service, childId: lines[0].childId, child: lines[0].child, amount, left: rest, paid: cents(amount - rest), lines,
        next: next.length ? { amount: sum(next.map((l) => left.get(l.id) ?? 0)), on: next[0].dueOn, late: late.length > 0 } : null,
      };
    })
    .sort((x, y) => order.indexOf(x.service) - order.indexOf(y.service) || x.child.localeCompare(y.child));
}
/** Where a fee stands, from its next date: paid, how many days late, how soon it is due. */
function where(next: Fee["next"], today: string, soon: number): { state: State; words: string } {
  if (!next) return { state: "feePaid", words: "Paid" };
  const n = days(today, next.on);
  if (n <= 0) return { state: "feeOverdue", words: n === 0 ? "Due today" : `${-n} ${n === -1 ? "day" : "days"} late` };
  return n <= soon ? { state: "feeSoon", words: `Due in ${n} ${n === 1 ? "day" : "days"}` } : { state: "notYet", words: "Not yet due" };
}

/** One fee's window: its lines as they stand, each changed or taken off in its row; for school fees, the child's agreed fee and who set it. */
function FeeLines({ fee, a, left, soon, family, terms, desk, may }: { fee: Fee; a: Account; left: FamilyMoney["left"]; soon: number; family: string; terms?: FamilyMoney["terms"][number]; /** holds `fees`: may reverse a line */ desk: boolean; /** holds `fee_terms` too: may change an amount */ may: boolean }) {
  const from = familyAt(family, a.year);
  const lines = [...fee.lines].sort((x, y) => x.dueOn.localeCompare(y.dueOn));
  const rest = (l: Line) => left.get(l.id) ?? 0;
  const columns: Column<Line>[] = [
    { key: "line", label: "For", keep: true, value: (l) => l.label },
    { key: "due", label: "Due on", keep: true, width: "8rem", value: (l) => dmy(l.dueOn) },
    { key: "amount", label: "Amount", keep: true, num: true, width: "7rem", value: (l) => rs(l.amount) },
    { key: "left", label: "Left", keep: true, num: true, width: "7rem", value: (l) => (l.amount > 0 ? rs(rest(l)) : null) },
    { key: "state", label: "Status", keep: true, status: true, width: "9rem", value: (l) => l.kind, cell: (l) => (l.amount > 0 ? <StatusChip {...where(rest(l) > 0 ? { amount: rest(l), on: l.dueOn, late: false } : null, a.today, soon)} compact /> : <StatusChip state="approved" words="Money off" compact />) },
    ...(desk ? [{
      key: "act", label: "If it is wrong", keep: true, width: "12rem", value: () => "Reverse",
      cell: (l: Line) => (
        <span className="flex flex-wrap gap-[var(--space-1)]">
          {may && l.kind !== "benefit" && l.kind !== "one_time" ? <ChangeLine id={l.id} family={family} from={from} amount={l.amount} owed={a.balance} label={l.label} action={correctCharge} /> : null}
          <ReverseLine id={l.id} family={family} from={from} label={l.label} amount={l.amount} owed={a.balance} action={reverseCharge} />
        </span>
      ),
    }] : []),
  ];
  const mine = desk && fee.service === "school" ? (terms?.list ?? []).filter((t) => t.childId === fee.childId) : [];
  const plan = lines.filter((l) => l.kind === "instalment");
  const now = sum(plan.map((l) => l.amount));
  const school = mine[0]?.schoolFee ?? now;
  const line = (l: Line) => ({ label: l.label, dueOn: l.dueOn, amount: l.amount });
  return (
    <div className="grid gap-[var(--space-3)]">
      {mine.length ? (
        <p className="m-0 flex flex-wrap gap-x-[var(--space-3)]">
          <span>School&apos;s fee <span className="num line-through">{rs(school)}</span></span>
          <span>Agreed fee <strong className="num">{rs(mine[0].agreedFee)}</strong></span>
          {school > mine[0].agreedFee ? <span className="text-[var(--state-ok)]">Concession <strong className="num">{rs(cents(school - mine[0].agreedFee))}</strong></span> : null}
        </p>
      ) : null}
      <DataTable label={`${SERVICE_WORDS[fee.service]} line by line`} columns={columns} rows={lines} rowKey={(l) => l.id} limit={lines.length} more={{ page: 1, href: () => "" }} />
      {may && terms?.computed && fee.childId && plan.length ? (
        <AgreeFee family={family} child={fee.childId} name={fee.child} year={a.year} from={from} schoolFee={school} current={now}
          due={plan.filter((l) => l.dueOn <= a.today).map(line)} future={plan.filter((l) => l.dueOn > a.today).map(line)}
          oneTime={lines.filter((l) => l.kind === "one_time").map(line)} overdue={a.overdue > 0} today={a.today} action={agreeFee} />
      ) : null}
      {desk ? <p className={`${MUTED} m-0`}>Nothing is deleted: a changed line stays in What happened, with who changed it and why.</p> : null}
    </div>
  );
}

/** The family's fees (Nimish, 29 Dec: "fees of this year or next year, then the components of the fees"): a line a fee with what it comes to, what is
 *  paid, what is left and what to pay next, its instalments one press away, and the year's total. `open`: the year the address names. */
export async function FamilyFees({ id, actor, money, soon, next, open, may: desk }: { id: string; actor: string; money: FamilyMoney; soon: number; /** the year still to come */ next?: string; open?: string; /** holds `fees`: may change what is charged */ may: boolean }) {
  const may = desk && (await requireRight("fee_terms"));
  // next year shows once something is charged for it, or to whoever may charge the first thing
  const shown = money.years.filter((a) => desk || charged(a) || a.year !== next);
  // a family charged only for next year (a child still to join) opens on it
  const first = shown.find(charged) ?? shown[0];
  const several = new Set(money.years.flatMap((a) => a.charges.filter(stands).map((l) => l.childId))).size > 1;
  type Row = Fee | { key: "total"; amount: number; paid: number; left: number };
  const isFee = (r: Row): r is Fee => r.key !== "total";
  const body = (a: Account) => {
    const fees = feesOf(a, money.left);
    const columns: Column<Row>[] = [
      { key: "fee", label: "Fee", keep: true, value: (r) => (isFee(r) ? SERVICE_WORDS[r.service] : "Total"), cell: (r) => (isFee(r) ? SERVICE_WORDS[r.service] : <strong>Total</strong>) },
      ...(several ? [{ key: "child", label: "Child", keep: true, width: "10rem", value: (r: Row) => (isFee(r) ? r.child : null), cell: (r: Row) => (isFee(r) && r.childId ? <EntityLink kind="child" id={r.childId}>{r.child}</EntityLink> : null) }] : []),
      { key: "amount", label: "For the year", keep: true, num: true, width: "8rem", value: (r) => rs(r.amount), cell: (r) => (isFee(r) ? rs(r.amount) : <strong>{rs(r.amount)}</strong>) },
      { key: "paid", label: "Paid", keep: true, num: true, width: "8rem", value: (r) => rs(r.paid), cell: (r) => (isFee(r) ? rs(r.paid) : <strong>{rs(r.paid)}</strong>) },
      { key: "left", label: "Left", keep: true, num: true, width: "8rem", value: (r) => rs(r.left), cell: (r) => (isFee(r) ? rs(r.left) : <strong>{rs(r.left)}</strong>) },
      { key: "next", label: "To pay next", keep: true, num: true, width: "8rem", value: (r) => (isFee(r) && r.next ? rs(r.next.amount) : null), cell: (r) => (isFee(r) && r.next ? rs(r.next.amount) : null) },
      { key: "by", label: "By", keep: true, width: "8rem", value: (r) => (isFee(r) && r.next ? dmy(r.next.on) : null), cell: (r) => (isFee(r) && r.next ? dmy(r.next.on) : null) },
      { key: "state", label: "Status", keep: true, status: true, width: "9rem", value: (r) => (isFee(r) ? where(r.next, a.today, soon).words : null), cell: (r) => (isFee(r) ? <StatusChip {...where(r.next, a.today, soon)} compact /> : null) },
      {
        key: "change", label: may ? "Change" : "Instalments", keep: true, width: "8rem", value: (r) => (isFee(r) ? "Change" : null),
        cell: (r) => (isFee(r) ? (
          <PressWindow press={may ? "Change" : "Instalments"} small wide title={[SERVICE_WORDS[r.service], r.child, a.year].filter(Boolean).join(", ")}>
            <FeeLines fee={r} a={a} left={money.left} soon={soon} family={id} terms={money.terms.find((t) => t.year === a.year)} desk={desk} may={may} />
          </PressWindow>
        ) : null),
      },
    ];
    const total: Row = { key: "total", amount: sum(fees.map((f) => f.amount)), paid: sum(fees.map((f) => f.paid)), left: sum(fees.map((f) => f.left)) };
    return (
      <div key={a.year} className="grid gap-[var(--space-2)]">
        {fees.length ? <DataTable label={`Fees ${a.year}`} columns={columns} wide rows={[...fees, total]} rowKey={(r) => r.key} /> : <EmptyState>Nothing is charged to this family for {a.year}.</EmptyState>}
        {a.balance < 0 ? <p className="m-0">This family has paid <strong className="num">{rs(-a.balance)}</strong> ahead.</p> : null}
        {desk ? <div>
          <PressWindow press="Add a fee" small wide title={`Add a fee or transport, ${a.year}`}>
            <ChildMoney family={id} year={a.year} actor={actor} today={a.today} from={familyAt(id, a.year)} />
          </PressWindow>
        </div> : null}
      </div>
    );
  };
  return (
    <Section title="Fees" label="Fees">
      {shown.length ? (
        <SwitchView label="Fee year" param="year" initial={shown.some((a) => a.year === open) ? open : first.year} options={shown.map((a) => ({ key: a.year, label: `${a.year === next ? "Next year" : "This year"}, ${a.year}` }))}>
          {shown.map((a) => <Fragment key={a.year}>{body(a)}</Fragment>)}
        </SwitchView>
      ) : <EmptyState>No fee year is set up yet.</EmptyState>}
    </Section>
  );
}
