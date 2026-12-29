import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { StatTiles } from "@/components/stat-tile";
import { Icon } from "@/lib/icons";
import { requireStaff } from "@/lib/auth";
import { rs } from "@/lib/money-format";
import { requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { financeSetup, mayFinance } from "../data";
import { monthsBetween, periodOf, sayMonths, spanOf, type Period, type Span } from "../period";
import { PeriodBar } from "../period-bar";
import { BUSINESSES, DAY, aMonth, type Business } from "../words";
import { HeadPage } from "./head";
import { levels, linesByMonth, type Line, type Row } from "./levels";
import { Missing } from "./missing";
import { moved, overTime, readFrom } from "./over-time";
import { Sheet } from "./sheet";
import { sheetOf } from "./sheet-data";
import { Kept, TimedTable, TotalName, headHref, totals } from "./timed";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/setup/finance/profit";
const inRs = (n = 0) => rs(Math.round(n));
const shareOf = (n: number, of: number) => (of > 0 && n ? `${n < 0 ? "−" : ""}${Math.abs(Math.round((n / of) * 1000) / 10)}%` : "");

/** Both statements as one Excel file, for the months on the screen. */
const Download = ({ p }: { p: Period }) => (
  <a href={`${HERE}/file?month=${p.month}${p.span === "month" ? "" : `&span=${p.span}`}`} download aria-label="Download both (Excel)" className="b-btn">
    <Icon name="download" size={16} />
    Excel
  </a>
);

// Money › Profit and loss (SO-finance-profit, ADRs 0285, 0306, 0322): what the school earned and spent in a month, a quarter or an accounting year (April to
// March), step by step from income to profit after tax, beside the period before it. Tuition is earned across the school year's months, not on the day it falls
// due. `?view=business` sets the businesses side by side, `?view=sheet` is the balance sheet on the month's last day (ADR 0311), `?head=` one line on its own.
export default async function ProfitPage({ searchParams }: Props) {
  await requireStaff();
  if (!(await requireRight("finance")) || !(await mayFinance())) return <NotYours what="Profit and loss" right />;
  const q = await searchParams;
  const setup = await financeSetup();
  const month = aMonth(q.month) ?? setup.month;
  const entity = setup.entities.find((e) => e.id === q.entity) ?? null;
  const view = q.view === "sheet" || q.view === "business" ? q.view : null;
  const p = periodOf(month, view === "sheet" ? "month" : spanOf(q.span), setup.month);
  const href = (to: { month?: string; span?: Span; entity?: string | null }) => {
    const e = to.entity === undefined ? entity?.id : to.entity;
    const span = to.span ?? p.span;
    return `${HERE}?month=${to.month ?? month}${span === "month" ? "" : `&span=${span}`}${e ? `&entity=${e}` : ""}${view ? `&view=${view}` : ""}${q.head ? `&head=${encodeURIComponent(q.head)}` : ""}`;
  };
  if (view === "sheet") {
    const sheet = await sheetOf(month);
    return (
      <Screen stage="" title={`Balance sheet · ${DAY(sheet.day)}`} purpose="Founders only. What each company owns, what it owes, and the owners' money, on the last day of the month.">
        <PeriodBar p={p} now={setup.month} href={href} spans="month"><Download p={p} /></PeriodBar>
        <Sheet g={sheet} month={month} now={setup.month} />
      </Screen>
    );
  }
  const bar = <PeriodBar p={p} now={setup.month} href={href} entities={setup.entities} entity={entity?.id ?? null}>{q.head ? null : <Download p={p} />}</PeriodBar>;
  if (q.head) return <HeadPage head={q.head} p={p} now={setup.month} entity={entity?.id ?? null} bar={bar} chart={q.chart} page={Number(q.page) || 1} />;

  const months = await linesByMonth(readFrom(p), p.to, entity?.id ?? null);
  const g = overTime(months, p);
  const row = (id: string) => g.rows.find((r) => r.id === id)!;
  const bare = g.missing.pay.length === monthsBetween(p.from, p.to).length;
  // set beside the period before only when both have every month's salaries: a missing month is not a better one
  const fair = !g.missing.pay.length && monthsBetween(...p.was).every((m) => months.find((x) => x.month === m)?.lines.some((l) => l.what === "Salaries"));
  const tile = (id: string, line: string) => {
    const { now, was } = row(id);
    if (id !== "income" && !g.known.now) return { id, line, value: "Not known yet" };
    const by = id === "income" || fair ? moved(now, was) : "";
    const than = sayMonths(...p.was).replace(/ \d{4}$/, "").replace(" to ", "–");
    const change = by === "the same" ? `same as ${than}` : by ? `${by.replace(/^(\S+) (more|less)$/, (_, n, w) => `${w === "more" ? "+" : "-"}${n}`)} on ${than}` : id !== "income" && bare && !entity ? "without salaries" : undefined;
    return { id, line, value: rs(Math.round(now)), change };
  };
  const empty = g.lines.length ? null : <EmptyState>Nothing earned or spent in {sayMonths(p.from, p.to)}{entity ? ` under ${entity.name}. Choose each business's company in School setup, Finance setup` : ""}.</EmptyState>;
  return (
    <Screen stage="" title={`Profit and loss · ${sayMonths(p.from, p.to)}`} purpose="Founders only. Tuition is spread evenly over the school year. A month without its pay closed has no salaries in it.">
      {bar}
      <StatTiles
        label={sayMonths(p.from, p.to)}
        stats={[tile("income", "Income"), tile("cm1", "Gross profit (CM1)"), tile("ebitda", "EBITDA"), tile("pat", "PAT, provisional")]}
      />
      {entity ? null : <Missing g={g} p={p} />}
      {empty ?? (view === "business" ? <ByBusiness lines={g.lines} p={p} entity={entity} /> : (
        <section aria-label="Profit and loss">
          <TimedTable label="Profit and loss, month by month" rows={g.rows} p={p} entity={entity?.id ?? null} whole={row("income").now} share="% of income" known={g.known} />
        </section>
      ))}
      <Kept g={g} p={p} entity={entity?.id ?? null} />
    </Screen>
  );
}

/** The same steps with each business in its own column; costs of more than one stand under Shared until the founders say their shares (ADR 0307). */
function ByBusiness({ lines, p, entity }: { lines: Line[]; p: Period; entity: { id: string; name: string } | null }) {
  const cols = (Object.keys(BUSINESSES) as Business[]).filter((b) => lines.some((l) => l.business === b));
  const { rows, income } = levels([...lines].sort((a, b) => a.ord - b.ord));
  const known = lines.some((l) => l.side === "cost");
  const off = (r: Row) => !known && r.total && r.id !== "income";
  const columns: Column<Row>[] = [
    { key: "what", label: "", keep: true, line: true, value: (r) => r.what, cell: (r) => (r.total ? <TotalName r={r} /> : r.head ? <Link href={headHref({ head: r.head, cost: r.id.startsWith("-1:") }, p.month, p.span, entity?.id ?? null)}>{r.what}</Link> : r.what) },
    ...[...cols, "all"].map((b): Column<Row> => ({
      key: b, label: b === "all" ? "Total" : BUSINESSES[b as Business].name, width: "10rem", keep: true, num: true, lead: b === "all",
      value: (r) => inRs(r.by[b]), cell: (r) => (off(r) ? "" : r.total ? <strong>{inRs(r.by[b])}</strong> : r.by[b] ? inRs(r.by[b]) : ""),
    })),
    { key: "share", label: "% of income", width: "8rem", keep: true, num: true, value: (r) => (off(r) ? "" : shareOf(r.by.all ?? 0, income.all ?? 0)) },
  ];
  return (
    <section aria-label="Profit and loss">
      <DataTable label="Profit and loss by business" columns={columns} rows={rows} rowKey={(r) => r.id} limit={rows.length} extras={totals} wide />
    </section>
  );
}
