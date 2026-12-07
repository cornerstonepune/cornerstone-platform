import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { StatusChip, type State } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { requireStaff } from "@/lib/auth";
import { Icon } from "@/lib/icons";
import { namesMayShow } from "@/lib/queries-coordinator";
import type { Column } from "@/lib/ux-rules";
import { feeFamilies, feeLines, feeSummary, needCheck, newestPlan, planYears, dmy, recorded, rs, todayText, type FeeLine, type Status } from "./data";
import { FeeDrawer } from "./drawer";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/fees";
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
const STATUSES = ["overdue", "soon", "ok", "full"] as const;
const person = (first: string | null, last: string | null) => [first, last].filter(Boolean).join(" ");
const families = (n: number) => `${n} ${n === 1 ? "family" : "families"}`;
/** ₹ 1.83 cr, ₹ 4.50 L, ₹ 12,345: the stat tile's short money. */
const short = (v: string) => {
  const n = Number(v);
  return n >= 1e7 ? `₹ ${(n / 1e7).toFixed(2)} cr` : n >= 1e5 ? `₹ ${(n / 1e5).toFixed(2)} L` : `₹ ${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
};
const href = (p: Record<string, string | undefined>) => {
  const s = new URLSearchParams(Object.entries(p).flatMap(([k, v]) => (v ? [[k, v]] : [])));
  return s.size ? `${HERE}?${s}` : HERE;
};

// Fee desk v2 (SO-fee-desk, ADR 0151): every family's fees for a year with a red / amber / green status, filtered by it, and a payment recorded from the family's drawer. Office only.
export default async function FeesPage({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Fees" />;
  const q = await searchParams;
  const [plan, years] = await Promise.all([newestPlan(q.year), planYears()]);
  if (!plan) return <Screen stage="Fees" title="Fees" purpose="Every family's fees, overdue first."><EmptyState>No fee plan is set up yet.</EmptyState></Screen>;
  const status = STATUSES.find((s) => s === q.status);
  const year = q.year && q.year !== years[0] ? plan.label : undefined;
  const drawer = q.drawer === "new" || /^[0-9a-f-]{36}$/i.test(q.drawer ?? "") ? q.drawer : undefined;
  const [all, found, fams, day, done, checks] = await Promise.all([
    feeSummary(plan),
    feeLines(plan, q.q ?? "", me.email),
    drawer ? feeFamilies(plan) : [],
    todayText(),
    q.done && /^[0-9a-f-]{36}$/i.test(q.done) ? recorded(q.done) : null,
    needCheck(),
  ]);
  const count = (s: Status) => found.filter((r) => r.status === s).length;
  const list = status ? found.filter((r) => r.status === status) : found;
  const page = Math.max(1, Number(q.page) || 1);
  const rows = list.slice((page - 1) * 10, page * 10);

  const verdict = all.late
    ? `${families(all.late)} ${all.late === 1 ? "is" : "are"} overdue: ${rs(all.lateSum)} past its date.`
    : all.soon && all.soonOn
      ? `No family is overdue. ${families(all.soon)} owe${all.soon === 1 ? "s" : ""} ${rs(all.soonSum)} by ${dmy(all.soonOn)}.`
      : "No family is overdue.";
  const keep = { q: q.q, status, year };
  const open = (id: string) => href({ ...keep, drawer: id });

  const columns: Column<FeeLine>[] = [
    {
      key: "family", width: "14rem", label: "Family", keep: true, value: (f) => person(f.first, f.last),
      cell: (f) => (
        <Link href={open(f.id)}>
          {f.last ?? "Unnamed"} family
          <span className={`${MUTED} block`}>{person(f.first, f.last)}</span>
        </Link>
      ),
    },
    { key: "kids", width: "13rem", label: "Children", keep: true, value: (f) => f.kids.join(", ") },
    {
      key: "status", width: "9.5rem", label: "Status", keep: true, value: (f) => f.status,
      cell: (f) => {
        const [state, words]: [State, string | undefined] =
          f.status === "overdue" ? ["feeOverdue", undefined]
          : f.status === "soon" ? ["feeSoon", f.days ? `Due in ${f.days} day${f.days === 1 ? "" : "s"}` : "Due today"]
          : f.status === "full" ? ["feePaid", undefined]
          : ["feeUpToDate", undefined];
        return <StatusChip state={state} words={words} />;
      },
    },
    {
      key: "next", width: "13rem", label: "Next due", keep: true, value: (f) => f.nextOn,
      cell: (f) =>
        f.nextOn ? (
          <>
            {f.nextLabel ?? "Instalment"} · {dmy(f.nextOn)}
            <span className={`${MUTED} block num`}>{rs(f.nextAmt ?? "0")}</span>
          </>
        ) : (
          <span className={MUTED}>Nothing due</span>
        ),
    },
    { key: "owed", width: "7.5rem", label: "Owed", keep: true, num: true, value: (f) => f.owed, cell: (f) => rs(f.owed) },
    { key: "paid", width: "7.5rem", label: "Paid", keep: true, num: true, value: (f) => f.paid, cell: (f) => rs(f.paid) },
    { key: "balance", width: "7.5rem", label: "Balance", keep: true, num: true, value: (f) => f.balance, cell: (f) => rs(f.balance) },
  ];

  return (
    <Screen
      stage={`Fees ${plan.label}`}
      trail={<></>}
      title={`Fees ${plan.label}`}
      purpose={verdict}
      panel={drawer ? <FeeDrawer id={drawer} plan={plan} families={fams} actor={me.email} keep={keep} closeHref={href(keep)} day={day} refused={q.refused} done={done} /> : undefined}
      action={
        <>
          <Button asChild variant="outline"><Link href="/fees/bank">Bank tally</Link></Button>
          <Button asChild variant="outline"><Link href="/fees/upload">Upload payments</Link></Button>
          <Button asChild><Link href={open("new")}><Icon name="money" size={16} />Record a payment</Link></Button>
          {years.length > 1 ? (
            <nav aria-label="Year" className={`${MUTED} ml-auto flex items-center gap-[var(--space-2)]`}>
              {years.map((y) => (y === plan.label ? <strong key={y} aria-current="page" className="text-[var(--ink)]">{y}</strong> : <Link key={y} href={href({ ...keep, year: y, status: undefined, drawer: undefined })}>{y}</Link>))}
            </nav>
          ) : null}
        </>
      }
    >
      <ul aria-label="Fees summary" data-block="StatTiles" className="card b-stats">
        {([
          { id: "owed", line: `Owed for the year · ${families(all.families)}`, value: all.owed, icon: "money", tone: undefined, to: undefined },
          { id: "paid", line: `Collected · ${families(all.payers)}`, value: all.paid, icon: "done", tone: "ok", to: undefined },
          { id: "late", line: `Past due · ${families(all.late)}`, value: all.lateSum, icon: "late", tone: all.late ? "late" : undefined, to: href({ ...keep, status: "overdue", drawer: undefined }) },
          { id: "soon", line: `Due in the next ${plan.soon} days · ${families(all.soon)}`, value: all.soonSum, icon: "to-confirm", tone: all.soon ? "wait" : undefined, to: href({ ...keep, status: "soon", drawer: undefined }) },
        ] as const).map((t) => {
          const body = (
            <>
              <span className="b-stat-i" aria-hidden="true"><Icon name={t.icon} size={16} /></span>
              <span className="b-stat-t">
                <span className="b-stat-l">{t.line}</span>
                <b className="b-stat-n">{short(t.value)}</b>
              </span>
            </>
          );
          const attrs = { "data-stat": t.id, "data-state": t.tone, className: "b-stat" };
          return <li key={t.id}>{t.to ? <Link href={t.to} data-block="StatTile" {...attrs}>{body}</Link> : <div data-block="StatTile" {...attrs}>{body}</div>}</li>;
        })}
      </ul>
      {checks.length ? (
        <section aria-label="Needs check">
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
      <section aria-label="All families">
        <FilterBar
          action={HERE}
          filters={[]}
          keep={{ year }}
          search={{ name: "q", value: q.q, placeholder: "Find a parent or child" }}
          segments={{
            name: "status",
            label: "Status",
            value: status,
            all: { value: "all", label: "All", count: found.length },
            options: [
              { value: "overdue", label: "Overdue", count: count("overdue"), state: "act" },
              { value: "soon", label: `Due in ${plan.soon} days`, count: count("soon"), state: "wait" },
              { value: "ok", label: "Up to date", count: count("ok"), state: "ok" },
              { value: "full", label: "Paid in full", count: count("full"), state: "ok" },
            ],
          }}
        />
        {list.length ? (
          <>
            <DataTable
              label="All families"
              columns={columns}
              rows={rows}
              rowKey={(f) => f.id}
              more={{ page, of: list.length, href: (p: number) => href({ ...keep, page: p > 1 ? String(p) : undefined }) }}
              selected={(f) => f.id === drawer}
              actions={(f) => (
                <Button asChild variant="ghost" size="icon">
                  <Link href={open(f.id)} aria-label="Record payment"><Icon name="money" size={16} /></Link>
                </Button>
              )}
            />
            <p className={`${MUTED} mt-[var(--space-1)]`}>{(page - 1) * 10 + 1}–{(page - 1) * 10 + rows.length} of {list.length}</p>
          </>
        ) : (
          <EmptyState>Nobody matches this search.</EmptyState>
        )}
      </section>
    </Screen>
  );
}
