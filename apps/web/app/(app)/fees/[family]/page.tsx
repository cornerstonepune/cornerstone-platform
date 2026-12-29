import { notFound } from "next/navigation";
import { Section } from "@/components/section";
import { ActionButton } from "@/components/ui/action";
import { Screen } from "@/components/app-frame";
import { Crumbs } from "@/components/crumbs";
import { EntityLink } from "@/components/entity-link";
import { DataTable } from "@/components/data-table";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { Notice } from "@/components/parts";
import { StatusChip } from "@/components/status-chip";
import { requireStaff } from "@/lib/auth";
import { rupees } from "@/lib/money-format";
import { namesMayShow } from "@/lib/queries-coordinator";
import type { Column } from "@/lib/ux-rules";
import { dateWords } from "@/lib/week";
import { correctCharge, correctPayment, markCheque, reverseCharge, reversePayment, settleCheck } from "./actions";
import { refusedWords } from "../answers";
import { ROUTE, feeFamilies, newestPlan, planYears } from "../data";
import { ChangeLine } from "../change-line";
import { FixPayment } from "../fix-payment";
import { ChequeMark, ReverseLine } from "./confirm";
import { oneAccount, wholeOf, type Line, type Pay } from "./data";
import { FEE_SERVICES, SERVICE_WORDS, forWords } from "@/lib/fee-services";
import { needRight, requireRight } from "@/lib/rights";

type Props = { params: Promise<{ family: string }>; searchParams: Promise<Record<string, string | undefined>> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
// a negative line is "−" and the rupees of its size: rupees() of a negative prints "₹-6,500.00". u148 states this page's money with paise, so it keeps rupees().
const money = (n: number) => (n < 0 ? `−${rupees(-n)}` : rupees(n));
// One family's fee account (docs/loop/notes/school-os.md §3, SO-fees): what is owed, what is paid, the balance. Office only: the 'everything' group.
export default async function FamilyFeesPage({ params, searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Fees" />;
  // the staff reach refuses first, in its own words (its tests name them); then the line's right (ADR 0198)
  await needRight("fees");
  const { family } = await params;
  const q = await searchParams;
  const a = UUID.test(family) ? await oneAccount(family, me.email, q.year) : null;
  if (!a) notFound();
  const mayChange = await requireRight("fee_terms"); // a fee away from the plan's is the founders' (ADR 0228 amendment)
  // a payment can be corrected onto another family or year (FixPayment, as in the Details window)
  const [plan, years] = await Promise.all([newestPlan(), planYears()]);
  const families = plan ? await feeFamilies(plan) : [];

  const takeaway =
    a.balance === 0
      ? "Paid up."
      : a.overdue > 0
        ? `Balance ${money(a.balance)}: ${money(a.overdue)} overdue since ${dateWords(a.since)}.`
        : `Balance ${money(a.balance)}: nothing overdue.`;
  const notice =
    q.refused === "note" ? <Notice tone="terracotta" alert>Say why: nothing was changed.</Notice>
    : q.refused === "done" ? <Notice tone="terracotta" alert>That was already done: nothing was changed.</Notice>
    : q.refused === "newamount" ? <Notice tone="terracotta" alert>The new amount must be a number above 0: nothing was changed.</Notice>
    : q.refused === "payment" ? <Notice tone="terracotta" alert>That payment is not complete: nothing was changed.</Notice>
    : q.refused === "fixtwin" ? <Notice tone="terracotta" alert>{refusedWords("fixtwin")}</Notice>
    : q.refused === "gone" ? <Notice tone="terracotta" alert>That line was not found: nothing was changed.</Notice>
    : q.done === "bounced" ? <Notice tone="neem">Cheque bounced{Number.isFinite(Number(q.amount)) && q.amount ? `: ${money(Number(q.amount))} back on the balance.` : "."}</Notice>
    : q.done === "reversed" ? <Notice tone="neem">Reversed.</Notice>
    : q.done === "corrected" ? <Notice tone="neem">Corrected.</Notice>
    : q.done === "checked" ? <Notice tone="neem">Checked.</Notice>
    : q.done === "cleared" ? <Notice tone="neem">Cheque cleared.</Notice>
    : null;

  // a service whose every line was reversed still shows them
  const accounts = FEE_SERVICES.flatMap((service) => a.services.find((s) => s.service === service) ?? (a.charges.some((l) => l.service === service) ? [{ service, owed: 0, paid: 0, balance: 0, overdue: 0 }] : []));
  const several = accounts.length > 1; // each of the four on its own (ADR 0296); a family with one keeps the plain list
  // the tag says the state in a word; why, in the office's own words, stands under it
  const undone = (why: string | null | undefined) => <><StatusChip state="notDone" words="reversed" compact />{why ? <span className="block b-label b-muted whitespace-normal">{why}</span> : null}</>;
  const chargeChip = (l: Line) => {
    if (l.reverses || l.reversedBy) return undone(l.reverses ? l.note : l.reversedNote);
    if (l.kind === "benefit") return <StatusChip state="approved" words={l.benefit === "sibling" ? "benefit · younger child" : l.benefit === "pay_in_full" ? "benefit · paid in full" : `benefit · ${l.benefit}`} compact />;
    if (l.late) return <StatusChip state="overdue" compact />;
    return null;
  };
  const correctable = (l: Line) => !l.reverses && !l.reversedBy && l.kind !== "benefit" && l.kind !== "one_time";
  const owedColumns: Column<Line>[] = [
    { key: "child", width: "10rem", label: "Child", keep: true, value: (l) => [l.child, l.grade].filter(Boolean).join(" · "),
      cell: (l) => (<>{l.child ? <EntityLink kind="child" id={l.childId}>{l.child}</EntityLink> : null}{l.child && l.grade ? " · " : null}{l.grade}</>) },
    { key: "line", width: "11rem", label: "Line", keep: true, value: (l) => l.label },
    { key: "due", width: "8rem", label: "Due", keep: true, value: (l) => dateWords(l.dueOn) },
    { key: "amount", width: "8rem", label: "Amount", keep: true, num: true, value: (l) => money(l.amount) },
    { key: "state", width: "11rem", label: "State", status: true, value: (l) => (l.reverses || l.reversedBy || l.kind === "benefit" || l.late ? "chip" : ""), cell: chargeChip },
    { key: "act", label: "What to do", width: "12rem", keep: true, value: (l) => (l.reverses || l.reversedBy ? "" : "Reverse"),
      cell: (l) =>
        l.reverses || l.reversedBy ? null : (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {mayChange && correctable(l) ? <ChangeLine id={l.id} family={family} from="" amount={l.amount} owed={a.balance} label={l.label} action={correctCharge} /> : null}
            <ReverseLine id={l.id} family={family} label={l.label} amount={l.amount} owed={a.balance} action={reverseCharge} />
          </div>
        ),
    },
  ];

  const standing = (p: Pay) => !p.reverses && !p.reversedBy;
  const payChip = (p: Pay) => {
    if (p.reverses || p.reversedBy) return undone(p.reverses ? p.note : p.reversedNote);
    if (p.event === "cleared") return <StatusChip state="done" words="cleared" compact />;
    if (p.event === "bounced") return <StatusChip state="fixThis" words="bounced" compact />;
    if (p.route === "cheque") return <StatusChip state="waiting" words="waiting to clear" compact />;
    return null;
  };
  const payColumns: Column<Pay>[] = [
    { key: "date", label: "Date", keep: true, value: (p) => dateWords(p.paidOn) },
    { key: "route", label: "Route", keep: true, value: (p) => `${ROUTE[p.route] ?? p.route}${p.route === "cheque" && p.bank ? ` · ${p.bank}` : ""}` },
    { key: "for", width: "10rem", label: "For", keep: true, value: (p) => forWords(p.services) || null },
    { key: "ref", label: "Reference", keep: true, value: (p) => p.reference },
    { key: "amount", width: "8rem", label: "Amount", keep: true, num: true, value: (p) => money(p.amount) },
    { key: "state", width: "11rem", label: "State", status: true, value: (p) => (p.reverses || p.reversedBy || p.event || p.route === "cheque" ? "chip" : ""), cell: payChip },
    {
      key: "act",
      label: "What to do",
      width: "12rem",
      keep: true,
      value: (p) => (standing(p) ? "Reverse" : ""),
      cell: (p) =>
        !standing(p) ? null : p.part ? <span className={MUTED}>Part of {money(p.whole)}, fixed on its first line</span> : (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {p.route === "cheque" && !p.event ? <ChequeMark id={p.id} family={family} amount={p.whole} action={markCheque} /> : null}
            {p.route !== "brought_forward" ? <FixPayment p={wholeOf(p)} family={family} from="" families={families} years={years} reverse={reversePayment} correct={correctPayment} />
              : <ReverseLine id={p.id} family={family} label={`Brought forward ${dateWords(p.paidOn)}`} amount={-p.amount} owed={a.balance} action={reversePayment} />}
          </div>
        ),
    },
  ];

  return (
    <Screen
      stage=""
      title={`${a.last} family · fees ${a.year}`}
      heading={<><EntityLink kind="family" id={family}>{a.last} family</EntityLink> · fees <span className="whitespace-nowrap">{a.year}</span></>}
      purpose="What the family owes, what it has paid, and the balance."
      trail={<Crumbs parts={[{ label: "Money", href: "/fees" }]} here={<EntityLink kind="family" id={family}>{a.last}</EntityLink>} />}
    >
      {notice}
      {a.plans.length > 1 ? (
        <div data-segments role="group" aria-label="Year" className="b-seg w-fit">
          {a.plans.map((y) => (
            <Link key={y} href={`/fees/${family}?year=${encodeURIComponent(y)}`} aria-current={y === a.year ? "page" : undefined}>{y}</Link>
          ))}
        </div>
      ) : null}
      <p className="m-0">
        <strong>{takeaway}</strong>
      </p>
      <p className={`${MUTED} m-0`}>
        Owed {money(a.owed)} · paid {money(a.paid)} · <Link href={`/setup/families/${family}`}>the family&rsquo;s record</Link>
      </p>
      {a.checks.length ? (
        <Section label="Needs check" title="Needs check" count={a.checks.length}>
          <ul className="grid gap-3">
            {a.checks.map((c) => (
              <li key={c.id} className="grid gap-2">
                <span>
                  <strong><EntityLink kind="child" id={c.childId}>{c.child}</EntityLink></strong> · {c.year} · {c.reason} <span className={MUTED}>raised {dateWords(c.raisedAt.slice(0, 10))}</span>
                </span>
                <form action={settleCheck} className="flex flex-wrap gap-2">
                  <input type="hidden" name="id" value={c.id} />
                  <input type="hidden" name="family" value={family} />
                  <div className="b-field"><input name="note" aria-label="Comment" placeholder="Comment" /></div>
                  <ActionButton kind="check" small>Mark checked</ActionButton>
                </form>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      <Section label="What is owed" title="What is owed" count={a.charges.length}>
        <DataTable label="What is owed" columns={owedColumns} rows={several ? [] : a.charges}
          folds={several ? accounts.map((s) => ({
            key: s.service,
            open: true,
            head: <span><strong>{SERVICE_WORDS[s.service]}</strong> <span className={MUTED}>{money(s.owed)} owed · {s.balance > 0 ? <>{money(s.balance)} left{s.overdue > 0 ? <span className="text-[var(--state-late)]">, {money(s.overdue)} overdue</span> : null}</> : "paid up"}</span></span>,
            rows: a.charges.filter((l) => l.service === s.service),
          })) : undefined}
          rowKey={(l) => l.id} limit={Math.max(1, a.charges.length)} more={{ page: 1, href: () => "" }} />
      </Section>
      <Section label="What is paid" title="What is paid" count={a.payments.length}>
        <DataTable label="What is paid" columns={payColumns} rows={a.payments} rowKey={(p) => p.id} limit={Math.max(1, a.payments.length)} more={{ page: 1, href: () => "" }} />
      </Section>
    </Screen>
  );
}
