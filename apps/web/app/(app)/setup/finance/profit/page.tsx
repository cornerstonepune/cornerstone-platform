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
import { Entries } from "./entries";
import { BUSINESSES, MONTH, aMonth, quarterOf, shiftMonth, yearOf, type Business } from "../words";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
type Level = "income" | "children" | "teaching" | "campus" | "central" | "depreciation" | "interest" | "tax" | "asset" | "advance";
type Line = { side: "income" | "cost"; what: string; head: string; level: Level; business: Business; amount: number; unsaid: number };
type Row = { id: string; what: string; under?: string; head?: string; total?: true; by: Record<string, number> };
const HERE = "/setup/finance/profit";
const shareOf = (n: number, of: number) => (of > 0 && n ? `${n < 0 ? "−" : ""}${Math.abs(Math.round((n / of) * 1000) / 10)}%` : "");

// What comes off at each step (ADR 0306), and what is left once it has. The heads under each level are the school's setting `finance.heads`.
const STEPS: { off: Level[]; id: string; left: string; under?: string }[] = [
  { off: ["children", "teaching"], id: "cm1", left: "Gross profit (CM1)", under: "After teachers and what the children use" },
  { off: ["campus"], id: "cm2", left: "CM2", under: "After running the campuses" },
  { off: ["central"], id: "ebitda", left: "EBITDA", under: "After the office" },
  { off: ["depreciation", "interest"], id: "pbt", left: "Profit before tax", under: "After depreciation and interest" },
  { off: ["tax"], id: "pat", left: "Profit after tax (PAT)", under: "Provisional until the accountant's tax and depreciation" },
];

// School setup › Finance › Profit and loss (SO-finance-profit, ADRs 0285 and 0306): what each business earned and cost in a month, a quarter or an accounting
// year (April to March), step by step from income to profit after tax. Tuition is earned across the school year's months, not on the day it falls due.
export default async function ProfitPage({ searchParams }: Props) {
  await requireStaff();
  if (!(await requireRight("finance")) || !(await mayFinance())) return <NotYours what="Profit and loss" right />;
  const q = await searchParams;
  const setup = await financeSetup();
  const month = aMonth(q.month) ?? setup.month;
  const span = q.span === "year" || q.span === "quarter" ? q.span : "month";
  const entity = setup.entities.find((e) => e.id === q.entity) ?? null;
  const [from, to] = span === "year" ? [yearOf(month), shiftMonth(yearOf(month), 11)] : span === "quarter" ? [quarterOf(month), shiftMonth(quarterOf(month), 2)] : [month, month];
  const [{ g: lines }] = await sql<{ g: Line[] }[]>`select public.finance_pnl_get(${`${from}-01`}::date, ${`${to}-01`}::date, ${entity?.id ?? null}::uuid) as g`;
  const href = (to: { month?: string; span?: string; entity?: string | null; head?: string | null }) => {
    const e = to.entity === undefined ? entity?.id : to.entity;
    const h = to.head === undefined ? q.head : to.head;
    return `${HERE}?month=${to.month ?? month}${(to.span ?? span) === "month" ? "" : `&span=${to.span ?? span}`}${e ? `&entity=${e}` : ""}${h ? `&head=${encodeURIComponent(h)}` : ""}`;
  };
  const cols = (Object.keys(BUSINESSES) as Business[]).filter((b) => lines.some((l) => l.business === b));
  const sum = (ls: Line[]) => {
    const by: Record<string, number> = {};
    for (const l of ls) for (const k of [l.business, "all"]) by[k] = (by[k] ?? 0) + (l.side === "cost" ? -l.amount : l.amount);
    return by;
  };
  const byHead = (levels: Level[], sign: 1 | -1): Row[] => {
    const mine = lines.filter((l) => levels.includes(l.level));
    return [...new Set(mine.map((l) => l.head))].map((head) => ({ id: `${sign}:${head}`, what: head, head, by: Object.fromEntries(Object.entries(sum(mine.filter((l) => l.head === head))).map(([k, n]) => [k, n * sign])) }));
  };
  const income = sum(lines.filter((l) => l.side === "income"));
  const rows: Row[] = [...byHead(["income"], 1), { id: "income", what: "Income", total: true, by: income }];
  const left: Record<string, Record<string, number>> = {};
  STEPS.forEach((s, i) => {
    const off = STEPS.slice(0, i + 1).flatMap((x) => x.off);
    left[s.id] = sum(lines.filter((l) => l.side === "income" || off.includes(l.level)));
    rows.push(...byHead(s.off, -1), { id: s.id, what: s.left, under: s.under, total: true, by: left[s.id] });
  });
  const kept = byHead(["asset", "advance"], -1);
  const unsaid = lines.reduce((t, l) => t + Math.abs(l.unsaid), 0);
  const money = (short?: true): Column<Row>[] => [
    { key: "what", label: "", keep: true, line: true, value: (r) => r.what, cell: (r) => (r.total ? <><strong>{r.what}</strong>{r.under ? <span className="block">{r.under}</span> : null}</> : r.head ? <Link href={href({ head: r.head })}>{r.what}</Link> : r.what) },
    ...[...cols, "all"].map((b): Column<Row> => ({
      key: b, label: b === "all" ? "Total" : BUSINESSES[b as Business].name, width: "10rem", keep: true, num: true, lead: b === "all",
      value: (r) => rs(r.by[b] ?? 0), cell: (r) => (r.total ? <strong>{rs(r.by[b] ?? 0)}</strong> : r.by[b] ? rs(r.by[b]) : ""),
    })),
    ...(short ? [] : [{ key: "share", label: "% of income", width: "8rem", keep: true, num: true, value: (r: Row) => shareOf(r.by.all ?? 0, income.all ?? 0), cell: (r: Row) => (r.total ? <strong>{shareOf(r.by.all ?? 0, income.all ?? 0)}</strong> : shareOf(r.by.all ?? 0, income.all ?? 0)) }]),
  ];
  // the console holds whole records only from the 2027-28 school year (ADR 0285, known limits)
  const partial = from < "2027-06";
  const when = span === "month" ? MONTH(month) : `${MONTH(from)} to ${MONTH(to)}`;
  const step = span === "year" ? 12 : 3;
  return (
    <Screen stage="Money" title={`Profit and loss · ${when}`} purpose="Founders only. Tuition is spread evenly over the school year. A month without its pay closed has no salaries in it.">
      {span !== "month" ? (
        <nav aria-label={span === "year" ? "Year" : "Quarter"} className="flex items-center gap-[var(--space-3)]">
          <Link href={href({ month: shiftMonth(from, -step) })}>Previous {span}</Link>
          <strong aria-current="page">{when}</strong>
          <Link href={href({ month: shiftMonth(from, step) })}>Next {span}</Link>
        </nav>
      ) : (
        <MonthNav month={month} href={(m) => href({ month: m })} />
      )}
      <nav aria-label="What is counted" className="flex flex-wrap items-center gap-[var(--space-3)]">
        {[["month", "One month"], ["quarter", "A quarter"], ["year", "The year, April to March"]].map(([id, name]) =>
          span === id ? <strong key={id} aria-current="true">{name}</strong> : <Link key={id} href={href({ span: id })}>{name}</Link>,
        )}
        {[{ id: null, name: "Both entities" }, ...setup.entities].map((e) =>
          (entity?.id ?? null) === e.id ? (
            <strong key={e.name} aria-current="true">{e.name}</strong>
          ) : (
            <Link key={e.name} href={href({ entity: e.id })}>{e.name}</Link>
          ),
        )}
      </nav>
      {q.head ? (
        <Entries head={q.head} from={from} to={to} entity={entity?.id ?? null} when={when} back={href({ head: null })} page={Number(q.page) || 1} href={(p) => `${href({})}&page=${p}`} />
      ) : (
        <>
          <StatTiles
            label={when}
            stats={[
              { id: "earned", line: "Income", value: rs(income.all ?? 0), icon: "receipts", tone: "quiet" },
              { id: "cm1", line: "Gross profit (CM1)", value: rs(left.cm1.all ?? 0), icon: "money", tone: "quiet" },
              { id: "ebitda", line: "EBITDA", value: rs(left.ebitda.all ?? 0), icon: "money", tone: "quiet" },
              { id: "pat", line: "Profit after tax, provisional", value: rs(left.pat.all ?? 0), icon: "money", tone: "quiet" },
              ...(entity ? [] : [{ id: "unsaid", line: "On lines with no legal entity", value: rs(unsaid), icon: "to-confirm" as const, tone: unsaid ? ("wait" as const) : ("quiet" as const) }]),
            ]}
          />
          {partial ? <p className="m-0">Before June 2027 this is incomplete: some daycare, after-school and transport fees were never loaded, and there is no tuition before June 2026.</p> : null}
          <Section title={entity ? entity.name : "By business"} label="Profit and loss">
            {lines.length ? <DataTable label="Profit and loss by business" columns={money()} rows={rows} rowKey={(r) => r.id} limit={rows.length} wide /> : <EmptyState>Nothing earned or spent in {when}{entity ? ` under ${entity.name}. Choose each business's entity in Setup` : ""}.</EmptyState>}
          </Section>
          {kept.length ? (
            <Section title="Bought to keep, or to be paid back" label="Not a cost" why="Furniture, computers and equipment are owned, so they are not a cost of the month they were bought in. Money advanced to staff comes back.">
              <DataTable label="Bought to keep, or to be paid back" columns={money(true)} rows={kept} rowKey={(r) => r.id} limit={kept.length} wide />
            </Section>
          ) : null}
        </>
      )}
    </Screen>
  );
}
