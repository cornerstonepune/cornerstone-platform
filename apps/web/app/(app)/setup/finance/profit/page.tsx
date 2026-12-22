import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { Section } from "@/components/section";
import { StatTiles } from "@/components/stat-tile";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { rs } from "@/lib/money-format";
import { requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { financeSetup, mayFinance } from "../data";
import { MonthNav } from "../month-nav";
import { BUSINESSES, MONTH, aMonth, shiftMonth, yearOf, type Business } from "../words";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
type Line = { side: "income" | "cost"; what: string; business: Business; amount: number; unsaid: number };
type Row = { id: string; what: string; total?: true; by: Record<string, number> };
const HERE = "/setup/finance/profit";

// School setup › Finance › Profit and loss (SO-finance-profit, ADR 0283): what each business earned and cost in a month or an accounting year (April to
// March), for the school or one legal entity. Tuition is earned across the school year's months, not on the day an instalment falls due.
export default async function ProfitPage({ searchParams }: Props) {
  await requireStaff();
  if (!(await requireRight("finance")) || !(await mayFinance())) return <NotYours what="Profit and loss" right />;
  const q = await searchParams;
  const setup = await financeSetup();
  const month = aMonth(q.month) ?? setup.month;
  const year = q.span === "year";
  const entity = setup.entities.find((e) => e.id === q.entity) ?? null;
  const [from, to] = year ? [yearOf(month), shiftMonth(yearOf(month), 11)] : [month, month];
  const [{ g: lines }] = await sql<{ g: Line[] }[]>`select public.finance_pnl_get(${`${from}-01`}::date, ${`${to}-01`}::date, ${entity?.id ?? null}::uuid) as g`;
  const href = (to: { month?: string; year?: boolean; entity?: string | null }) => {
    const e = to.entity === undefined ? entity?.id : to.entity;
    return `${HERE}?month=${to.month ?? month}${(to.year ?? year) ? "&span=year" : ""}${e ? `&entity=${e}` : ""}`;
  };
  const cols = (Object.keys(BUSINESSES) as Business[]).filter((b) => lines.some((l) => l.business === b));
  const add = (side: Line["side"] | null) => {
    const by: Record<string, number> = {};
    for (const l of lines) if (!side || l.side === side) for (const k of [l.business, "all"]) by[k] = (by[k] ?? 0) + (!side && l.side === "cost" ? -l.amount : l.amount);
    return by;
  };
  const part = (side: Line["side"]): Row[] =>
    [...new Set(lines.filter((l) => l.side === side).map((l) => l.what))].map((what) => {
      const mine = lines.filter((l) => l.side === side && l.what === what);
      return { id: `${side}:${what}`, what, by: { ...Object.fromEntries(mine.map((l) => [l.business, l.amount])), all: mine.reduce((t, l) => t + l.amount, 0) } };
    });
  const income = add("income");
  const cost = add("cost");
  const left = add(null);
  const rows: Row[] = [...part("income"), { id: "income", what: "Earned", total: true, by: income }, ...part("cost"), { id: "cost", what: "Spent", total: true, by: cost }, { id: "left", what: "Left over", total: true, by: left }];
  const unsaid = lines.reduce((t, l) => t + Math.abs(l.unsaid), 0);
  const table: Column<Row>[] = [
    { key: "what", label: "", keep: true, line: true, value: (r) => r.what, cell: (r) => (r.total ? <strong>{r.what}</strong> : r.what) },
    ...[...cols, "all"].map((b): Column<Row> => ({
      key: b, label: b === "all" ? "Total" : BUSINESSES[b as Business].name, width: "10rem", keep: true, num: true, lead: b === "all",
      value: (r) => rs(r.by[b] ?? 0), cell: (r) => (r.total ? <strong>{rs(r.by[b] ?? 0)}</strong> : r.by[b] ? rs(r.by[b]) : ""),
    })),
  ];
  // the console holds whole records only from the 2027-28 school year (ADR 0283, known limits)
  const partial = from < "2027-06";
  const when = year ? `${MONTH(from)} to ${MONTH(to)}` : MONTH(month);
  return (
    <Screen stage="School setup" title={`Profit and loss · ${when}`} purpose="Founders only. Tuition is spread evenly over the school year. Salaries are not in yet, so what is left over is too high.">
      {year ? (
        <nav aria-label="Year" className="flex items-center gap-[var(--space-3)]">
          <Link href={href({ month: shiftMonth(from, -12) })}>Previous year</Link>
          <strong aria-current="page">{when}</strong>
          <Link href={href({ month: shiftMonth(from, 12) })}>Next year</Link>
        </nav>
      ) : (
        <MonthNav month={month} href={(m) => href({ month: m })} />
      )}
      <nav aria-label="What is counted" className="flex flex-wrap items-center gap-[var(--space-3)]">
        <Link href={href({ year: !year })}>{year ? `Only ${MONTH(month)}` : "The whole year, April to March"}</Link>
        {[{ id: null, name: "Both entities" }, ...setup.entities].map((e) =>
          (entity?.id ?? null) === e.id ? (
            <strong key={e.name} aria-current="true">{e.name}</strong>
          ) : (
            <Link key={e.name} href={href({ entity: e.id })}>{e.name}</Link>
          ),
        )}
      </nav>
      <StatTiles
        label={when}
        stats={[
          { id: "earned", line: "Earned", value: rs(income.all ?? 0), icon: "receipts", tone: "quiet" },
          { id: "spent", line: "Spent, without salaries", value: rs(cost.all ?? 0), icon: "claims", tone: "quiet" },
          { id: "left", line: "Left over, before salaries", value: rs(left.all ?? 0), icon: "money", tone: "quiet" },
          ...(entity ? [] : [{ id: "unsaid", line: "On lines with no legal entity", value: rs(unsaid), icon: "to-confirm" as const, tone: unsaid ? ("wait" as const) : ("quiet" as const) }]),
        ]}
      />
      {partial ? <p className="m-0">Before June 2027 this is incomplete: some daycare, after-school and transport fees were never loaded, and there is no tuition before June 2026.</p> : null}
      <Section title={entity ? entity.name : "By business"} label="Profit and loss">
        {lines.length ? <DataTable label="Profit and loss by business" columns={table} rows={rows} rowKey={(r) => r.id} limit={rows.length} wide /> : <EmptyState>Nothing earned or spent in {when}{entity ? ` under ${entity.name}. Choose each business's entity in Setup` : ""}.</EmptyState>}
      </Section>
    </Screen>
  );
}
