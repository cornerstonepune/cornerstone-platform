import { requireRight } from "@/lib/rights";
import { Screen } from "@/components/app-frame";
import { Avatar } from "@/components/avatar";
import { DataTable } from "@/components/data-table";
import { EntityLink } from "@/components/entity-link";
import { EmptyState } from "@/components/empty-state";
import { GradeChip } from "@/components/grade-chip";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { Notice } from "@/components/parts";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip } from "@/components/status-chip";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import type { Column } from "@/lib/ux-rules";
import { rs } from "../data";
import { saveRoute, setTransport } from "./actions";
import { riders, routes, thisMonth, yearlyOnly, type Rider, type Route } from "./data";
import { RouteDialog, StopTransport } from "./dialogs";
import { monthWords, REFUSED, SAID } from "./words";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/fees/transport";
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const shift = (m: string, by: number) => {
  const n = Number(m.slice(0, 4)) * 12 + Number(m.slice(5)) - 1 + by;
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
};

// Fees › Transport (ADR 0272): the school's routes with a fee a month, and the children on them in a month with that month's
// charge. A child is put on a route from the family's fee window (Fee and instalments › Transport); every number here is the
// database's. The office (right `fees`) keeps it.
export default async function TransportPage({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Transport" />;
  if (!(await requireRight("fees"))) return <NotYours what="Transport" right />;
  const q = await searchParams;
  const month = q.month && MONTH.test(q.month) ? q.month : await thisMonth();
  const here = `${HERE}?month=${month}`;
  const [list, on, yearly] = await Promise.all([routes(month), riders(month, me.email), yearlyOnly(month)]);
  const charged = on.reduce((t, r) => t + (r.charged ?? 0), 0);

  const routeCols: Column<Route>[] = [
    { key: "name", label: "Route", keep: true, value: (r) => r.name, cell: (r) => <strong>{r.name}</strong> },
    { key: "stops", label: "Stops", value: (r) => r.stops || null, cell: (r) => r.stops || <span className={MUTED}>none named</span> },
    { key: "fee", width: "8rem", label: "Price a month", keep: true, num: true, lead: true, value: (r) => rs(r.fee), cell: (r) => rs(r.fee) },
    { key: "riders", width: "7rem", label: "Children", num: true, keep: true, value: (r) => String(r.riders), cell: (r) => r.riders },
    { key: "state", width: "8rem", label: "Status", status: true, keep: true, value: (r) => (r.active ? "runs" : "stopped"), cell: (r) => <StatusChip state={r.active ? "inUse" : "stopped"} words={r.active ? "runs" : "not running"} compact /> },
  ];
  const riderCols: Column<Rider>[] = [
    {
      key: "child", width: "14rem", label: "Child", keep: true, value: (r) => r.name,
      cell: (r) => (
        <span className="flex items-center gap-[var(--space-2)]">
          <Avatar name={r.name} grade={r.grade ?? undefined} />
          <EntityLink kind="child" id={r.childId}>{r.name}</EntityLink>
        </span>
      ),
    },
    { key: "grade", label: "Grade", value: (r) => r.gradeName, cell: (r) => (r.grade && r.gradeName ? <GradeChip grade={r.grade} label={r.gradeName} /> : null) },
    { key: "route", label: "Route", keep: true, value: (r) => r.route, cell: (r) => r.route },
    { key: "stop", label: "Pickup", value: (r) => r.stop || null, cell: (r) => r.stop },
    { key: "from", label: "From", value: (r) => r.from, cell: (r) => <span className="whitespace-nowrap">{monthWords(r.from)}</span> },
    { key: "until", label: "Until", value: (r) => r.until ?? "until stopped", cell: (r) => <span className="whitespace-nowrap">{r.until ? `after ${monthWords(r.until)}` : "until stopped"}</span> },
    { key: "charged", width: "7rem", label: monthWords(month).split(" ")[0], keep: true, num: true, value: (r) => (r.charged === null ? null : rs(r.charged)), cell: (r) => (r.charged === null ? <span className={MUTED}>not yet</span> : rs(r.charged)) },
    {
      key: "paid", width: "9rem", label: "Payment", status: true, keep: true, value: (r) => (r.charged === null ? "not charged" : r.paid ? "paid" : "due"),
      cell: (r) => (r.charged === null ? <StatusChip state="notYet" words="charged on the 1st" compact /> : <StatusChip state={r.paid ? "feePaid" : "feeSoon"} words={r.paid ? "Paid" : "Due"} compact />),
    },
  ];

  return (
    <Screen
      trail={false}
      stage=""
      title={`Transport · ${monthWords(month)}`}
      purpose="Bus routes, their fee a month, and the children on them. Put a child on a route from the family's fee window."
    >
      {q.done && SAID[q.done] ? <Notice tone="neem">{SAID[q.done]}</Notice> : null}
      {q.refused ? <Notice tone="terracotta" alert>{REFUSED[q.refused] ?? REFUSED.charge_other} Nothing was changed.</Notice> : null}
      <StatTiles
        label="Transport summary"
        stats={[
          { id: "routes", line: "Routes running", n: list.filter((r) => r.active).length, icon: "service-school", tone: "quiet" },
          { id: "riders", line: `Children in ${monthWords(month).split(" ")[0]}`, n: on.length, icon: "child", tone: "quiet" },
          { id: "charged", line: "Charged this month", value: rs(charged), icon: "money", tone: "quiet" },
          { id: "unpaid", line: "Not paid", n: on.filter((r) => r.charged !== null && !r.paid).length, icon: "late", tone: on.some((r) => r.charged !== null && !r.paid) ? "wait" : "quiet" },
        ]}
      />

      <section aria-label="Routes" className="my-[var(--space-4)] grid gap-[var(--space-2)]">
        <div className="flex flex-wrap items-center justify-between gap-[var(--space-2)]">
          <h2 className="text-body"><strong>Routes</strong></h2>
          <RouteDialog from={here} action={saveRoute} />
        </div>
        {list.length ? (
          <DataTable label="Routes" columns={routeCols} rows={list} rowKey={(r) => r.id} actionsWidth="7rem" tableClass="words" actions={(r) => <RouteDialog route={r} from={here} action={saveRoute} />} />
        ) : (
          <EmptyState>No route yet. Add each route the school runs with its fee a month; then put children on it from their family&apos;s fee window.</EmptyState>
        )}
      </section>

      <section aria-label="Children on transport" className="mb-[var(--space-4)] grid gap-[var(--space-2)]">
        <nav aria-label="Month" className={`${MUTED} flex items-center gap-[var(--space-3)]`}>
          <Link href={`${HERE}?month=${shift(month, -1)}`}>Previous month</Link>
          <strong aria-current="page" className="text-[var(--ink)]">{monthWords(month)}</strong>
          <Link href={`${HERE}?month=${shift(month, 1)}`}>Next month</Link>
        </nav>
        {on.length ? (
          <DataTable
            label="Children on transport"
            columns={riderCols}
            rows={on}
            rowKey={(r) => r.placeId}
            actionsWidth="6rem"
            tableClass="words"
            actions={(r) => (r.until ? null : <StopTransport child={r.childId} name={r.name} route={r.route} month={shift(month, 1)} from={here} action={setTransport} />)}
          />
        ) : (
          <EmptyState>No child is on transport in {monthWords(month)}.</EmptyState>
        )}
        {yearly ? (
          <p className="m-0">
            {yearly.children === 1 ? "1 child has" : `${yearly.children} children have`} a transport fee for {yearly.year} with no month ({rs(yearly.sum)}) and {yearly.children === 1 ? "is" : "are"} on no route.{" "}
            <Link href={`/fees?year=${encodeURIComponent(yearly.year)}&service=transport`}>See them in Fees</Link>
          </p>
        ) : null}
        <p className={MUTED}>Each month is charged on the 1st of the month before, due on its last day; a child put on a route is charged their first month at once.</p>
      </section>
    </Screen>
  );
}
