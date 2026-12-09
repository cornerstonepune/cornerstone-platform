import { notFound } from "next/navigation";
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
import { correctCharge, markCheque, reverseCharge, reversePayment, settleCheck } from "./actions";
import { ROUTE } from "../data";
import { oneAccount, type Line, type Pay } from "./data";
import { needRight } from "@/lib/rights";

type Props = { params: Promise<{ family: string }>; searchParams: Promise<Record<string, string | undefined>> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
// a negative line is "−" and the rupees of its size: rupees() of a negative prints "₹-6,500.00". u148 states this page's money with paise, so it keeps rupees().
const money = (n: number) => (n < 0 ? `−${rupees(-n)}` : rupees(n));
function Reverse({ id, family, action }: { id: string; family: string; action: (form: FormData) => Promise<void> }) {
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="family" value={family} />
      <div className="b-field"><input name="note" aria-label="Note" placeholder="Note" /></div>
      <button type="submit" className="b-btn">
        Reverse
      </button>
    </form>
  );
}

function Correct({ id, family }: { id: string; family: string }) {
  return (
    <form action={correctCharge} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="family" value={family} />
      <div className="b-field"><input name="amount" aria-label="New amount" placeholder="New amount" inputMode="decimal" /></div>
      <div className="b-field"><input name="note" aria-label="Comment" placeholder="Comment" /></div>
      <button type="submit" className="b-btn">
        Correct
      </button>
    </form>
  );
}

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
    : q.refused === "gone" ? <Notice tone="terracotta" alert>That line was not found: nothing was changed.</Notice>
    : q.done === "bounced" ? <Notice tone="neem">Cheque bounced{Number.isFinite(Number(q.amount)) && q.amount ? `: ${money(Number(q.amount))} back on the balance.` : "."}</Notice>
    : q.done === "reversed" ? <Notice tone="neem">Reversed.</Notice>
    : q.done === "corrected" ? <Notice tone="neem">Corrected.</Notice>
    : q.done === "checked" ? <Notice tone="neem">Checked.</Notice>
    : q.done === "cleared" ? <Notice tone="neem">Cheque cleared.</Notice>
    : null;

  const chargeChip = (l: Line) => {
    if (l.reverses) return <StatusChip state="notDone" words={`reversed: ${l.note ?? ""}`} compact wrap />;
    if (l.reversedBy) return <StatusChip state="notDone" words={`reversed: ${l.reversedNote ?? ""}`} compact wrap />;
    if (l.kind === "benefit") return <StatusChip state="approved" words={l.benefit === "sibling" ? "benefit · younger child" : l.benefit === "pay_in_full" ? "benefit · paid in full" : `benefit · ${l.benefit}`} compact />;
    if (a.overdue > 0 && l.dueOn < a.today) return <StatusChip state="overdue" compact />;
    return null;
  };
  const correctable = (l: Line) => !l.reverses && !l.reversedBy && l.kind !== "benefit" && l.kind !== "one_time";
  const owedColumns: Column<Line>[] = [
    { key: "child", width: "10rem", label: "Child", keep: true, value: (l) => [l.child, l.grade].filter(Boolean).join(" · "),
      cell: (l) => (<>{l.child ? <EntityLink kind="child" id={l.childId}>{l.child}</EntityLink> : null}{l.child && l.grade ? " · " : null}{l.grade}</>) },
    { key: "line", width: "11rem", label: "Line", keep: true, value: (l) => l.label },
    { key: "due", width: "8rem", label: "Due", keep: true, value: (l) => dateWords(l.dueOn) },
    { key: "amount", width: "8rem", label: "Amount", keep: true, num: true, value: (l) => money(l.amount) },
    { key: "state", width: "11rem", label: "State", status: true, value: (l) => (l.reverses || l.reversedBy || l.kind === "benefit" || (a.overdue > 0 && l.dueOn < a.today) ? "chip" : ""), cell: chargeChip },
    { key: "act", label: "What to do", keep: true, value: (l) => (l.reverses || l.reversedBy ? "" : "Reverse"),
      cell: (l) =>
        l.reverses || l.reversedBy ? null : (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {correctable(l) ? <Correct id={l.id} family={family} /> : null}
            <Reverse id={l.id} family={family} action={reverseCharge} />
          </div>
        ),
    },
  ];

  const standing = (p: Pay) => !p.reverses && !p.reversedBy;
  const payChip = (p: Pay) => {
    if (p.reverses || p.reversedBy) return <StatusChip state="notDone" words={`reversed: ${(p.reverses ? p.note : p.reversedNote) ?? ""}`} compact wrap />;
    if (p.event === "cleared") return <StatusChip state="done" words="cleared" compact />;
    if (p.event === "bounced") return <StatusChip state="fixThis" words="bounced" compact />;
    if (p.route === "cheque") return <StatusChip state="waiting" words="waiting to clear" compact />;
    return null;
  };
  const payColumns: Column<Pay>[] = [
    { key: "date", label: "Date", keep: true, value: (p) => dateWords(p.paidOn) },
    { key: "route", label: "Route", keep: true, value: (p) => `${ROUTE[p.route] ?? p.route}${p.route === "cheque" && p.bank ? ` · ${p.bank}` : ""}` },
    { key: "ref", label: "Reference", keep: true, value: (p) => p.reference },
    { key: "amount", width: "8rem", label: "Amount", keep: true, num: true, value: (p) => money(p.amount) },
    { key: "state", width: "11rem", label: "State", status: true, value: (p) => (p.reverses || p.reversedBy || p.event || p.route === "cheque" ? "chip" : ""), cell: payChip },
    {
      key: "act",
      label: "What to do",
      keep: true,
      value: (p) => (standing(p) ? "Reverse" : ""),
      cell: (p) =>
        !standing(p) ? null : (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {p.route === "cheque" && !p.event ? (
              <form action={markCheque} className="flex flex-wrap gap-2">
                <input type="hidden" name="id" value={p.id} />
                <input type="hidden" name="family" value={family} />
                <button type="submit" name="event" value="cleared" className="b-btn">
                  Cleared
                </button>
                <button type="submit" name="event" value="bounced" className="b-btn">
                  Bounced
                </button>
              </form>
            ) : null}
            <Reverse id={p.id} family={family} action={reversePayment} />
          </div>
        ),
    },
  ];

  return (
    <Screen
      stage="Fees"
      title={`${a.last} family · fees ${a.year}`}
      heading={<><EntityLink kind="family" id={family}>{a.last} family</EntityLink> · fees {a.year}</>}
      purpose="What the family owes, what it has paid, and the balance."
      trail={<Crumbs parts={[{ label: "Fees", href: "/fees" }]} here={<EntityLink kind="family" id={family}>{a.last}</EntityLink>} />}
    >
      {notice}
      <p className="mb-1">
        <strong>{takeaway}</strong>
      </p>
      <p className={`${MUTED} mb-4`}>
        Owed {money(a.owed)} · paid {money(a.paid)} · <Link href={`/setup/families/${family}`}>the family&rsquo;s record</Link>
      </p>
      {a.plans.length > 1 ? (
        <p className={`${MUTED} mb-4`}>
          Year:{" "}
          {a.plans.map((y) => (
            <span key={y} className="mr-2">
              {y === a.year ? <strong>{y}</strong> : <Link href={`/fees/${family}?year=${encodeURIComponent(y)}`}>{y}</Link>}
            </span>
          ))}
        </p>
      ) : null}
      {a.checks.length ? (
        <section aria-label="Needs check" className="mb-6">
          <h2 className="mb-2 text-body">Needs check</h2>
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
                  <button type="submit" className="b-btn">
                    Mark checked
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section aria-label="What is owed" className="mb-6">
        <h2 className="mb-2 text-body">What is owed</h2>
        <DataTable label="What is owed" columns={owedColumns} rows={a.charges} rowKey={(l) => l.id} limit={Math.max(1, a.charges.length)} more={{ page: 1, href: () => "" }} />
      </section>
      <section aria-label="What is paid">
        <h2 className="mb-2 text-body">What is paid</h2>
        <DataTable label="What is paid" columns={payColumns} rows={a.payments} rowKey={(p) => p.id} limit={Math.max(1, a.payments.length)} more={{ page: 1, href: () => "" }} />
      </section>
    </Screen>
  );
}
