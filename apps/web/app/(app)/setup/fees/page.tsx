import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { Notice } from "@/components/parts";
import { StatusChip } from "@/components/status-chip";
import { requireStaff } from "@/lib/auth";
import { dayWords } from "@/lib/money-claims";
import { rupees } from "@/lib/money-format";
import { namesMayShow } from "@/lib/queries-coordinator";
import type { Column } from "@/lib/ux-rules";
import { recordPayment } from "./actions";
import { feeFamilies, feeLines, feeSummary, needCheck, newestPlan, nextInstalment, recorded, todayText, type FeeLine } from "./data";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/setup/fees";
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
const WHY: Record<string, string> = {
  family: "Choose the family.",
  amount: "The amount must be more than 0.",
  date: "The date is not a date.",
  route: "Choose transfer, cheque or cash.",
  cheque: "A cheque is recorded with its number.",
  cash: "Cash is recorded with its receipt number.",
  other: "The payment could not be saved.",
};
const person = (first: string | null, last: string | null) => [first, last].filter(Boolean).join(" ");

// Fee desk (docs/loop/notes/school-os.md §3, SO-fee-desk): every family's fees for the year, overdue first, and a payment recorded. Office only.
export default async function FeesPage({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Fees" />;
  const q = await searchParams;
  const plan = await newestPlan();
  if (!plan) return <Screen stage="Fees" title="Fees" purpose="Every family's fees, overdue first."><EmptyState>No fee plan is set up yet.</EmptyState></Screen>;
  const [all, rows, families, next, day, done, checks] = await Promise.all([
    feeSummary(plan.id),
    feeLines(plan.id, q.q ?? "", me.email),
    feeFamilies(plan.id),
    nextInstalment(plan.id),
    todayText(),
    q.done && /^[0-9a-f-]{36}$/i.test(q.done) ? recorded(q.done) : null,
    needCheck(),
  ]);

  const takeaway = all.late
    ? `${all.late} families are overdue: ${rupees(all.lateSum)} past its date. The most is the ${all.worstLast ?? "unnamed"} family, ${rupees(all.worstAmt ?? "0")}.`
    : "No family is overdue.";
  const pct = Number(all.owed) ? Math.round((Number(all.paid) / Number(all.owed)) * 100) : 0;
  const nextDue = next.nextName && next.nextOn ? ` · next due: ${next.nextName}, ${dayWords(next.nextOn)}` : "";

  const columns: Column<FeeLine>[] = [
    { key: "family", label: "Family", keep: true, value: (f) => person(f.first, f.last), cell: (f) => <Link href={`${HERE}/${f.id}`}>{person(f.first, f.last) || "Family"}</Link> },
    { key: "kids", label: "Children", keep: true, value: (f) => f.kids.join(" "), cell: (f) => f.kids.join(", ") },
    { key: "owed", label: "Owed", keep: true, value: (f) => f.owed, cell: (f) => rupees(f.owed) },
    { key: "paid", label: "Paid", keep: true, value: (f) => f.paid, cell: (f) => rupees(f.paid) },
    { key: "balance", label: "Balance", keep: true, value: (f) => f.balance, cell: (f) => rupees(f.balance) },
    {
      key: "now",
      label: "Now",
      keep: true,
      value: (f) => (Number(f.overdue) > 0 ? `overdue ${f.overdue}` : Number(f.balance) > 0 ? `next ${f.nextOn}` : "paid up"),
      cell: (f) =>
        Number(f.overdue) > 0 ? (
          <StatusChip state="toCheck" words={`overdue since ${f.since ? dayWords(f.since) : ""} · ${rupees(f.overdue)}`} />
        ) : Number(f.balance) > 0 && f.nextOn ? (
          <StatusChip state="spot" words={`next ${rupees(f.nextAmt ?? "0")} on ${dayWords(f.nextOn)}`} />
        ) : (
          <StatusChip state="approved" words="paid up" />
        ),
    },
  ];

  return (
    <Screen stage="Fees" title={`Fees ${plan.label}`} purpose="Every family's fees, overdue first, and a payment recorded.">
      {q.refused ? <Notice tone="terracotta" alert>{WHY[q.refused] ?? WHY.other} Nothing was recorded.</Notice> : null}
      {done ? <Notice tone="neem">{rupees(done.amount)} recorded for the {done.last ?? "unnamed"} family. Balance now {rupees(done.balance)}.</Notice> : null}
      <p className="mb-1">
        <strong>{takeaway}</strong>
      </p>
      <p className={`${MUTED} mb-2`}>
        {all.families} families · owed {rupees(all.owed)} · paid {rupees(all.paid)} ({pct}% of owed) · balance {rupees(all.balance)}
        {nextDue}
      </p>
      {checks.length ? (
        <section aria-label="Needs check" className="mb-4">
          <p className="mb-1">
            <strong>{checks.length === 1 ? "1 family needs a check." : `${checks.length} families need a check.`}</strong>
          </p>
          <ul>
            {checks.map((c) => (
              <li key={c.id}>
                <Link href={`${HERE}/${c.id}`}>{c.name}</Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <p className="mb-4">
        <Link href={`${HERE}/bank`}>Bank tally</Link>
      </p>
      <section aria-label="Record a payment" className="mb-6">
        <h2 className="mb-2 text-body">Record a payment</h2>
        <form action={recordPayment} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="q" value={q.q ?? ""} />
          <label className="grid gap-1">
            Family
            <select name="family" aria-label="Family" required className="b-field">
              {families.map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            Amount
            <input name="amount" inputMode="decimal" required className="b-field" />
          </label>
          <label className="grid gap-1">
            Date
            <input name="paid_on" type="date" defaultValue={day} required className="b-field" />
          </label>
          <label className="grid gap-1">
            Route
            <select name="route" className="b-field">
              <option value="transfer">Transfer</option>
              <option value="cheque">Cheque</option>
              <option value="cash">Cash</option>
            </select>
          </label>
          <label className="grid gap-1">
            Reference
            <input name="reference" className="b-field" />
          </label>
          <label className="grid gap-1">
            Bank
            <input name="bank" className="b-field" />
          </label>
          <button type="submit" className="b-btn">
            Record payment
          </button>
        </form>
      </section>
      <section aria-label="All families">
        <h2 className="mb-2 text-body">All families</h2>
        <FilterBar action={HERE} filters={[]} search={{ name: "q", value: q.q, placeholder: "Find a parent or child" }} />
        {rows.length ? (
          <DataTable label="All families" columns={columns} rows={rows} rowKey={(f) => f.id} limit={Math.max(1, rows.length)} more={{ page: 1, href: () => HERE }} />
        ) : (
          <p className={`${MUTED} mt-2`}>Nobody matches this search.</p>
        )}
      </section>
    </Screen>
  );
}
