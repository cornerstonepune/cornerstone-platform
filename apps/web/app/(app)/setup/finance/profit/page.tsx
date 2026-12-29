import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { Section } from "@/components/section";
import { StatTiles } from "@/components/stat-tile";
import { requireStaff } from "@/lib/auth";
import { rs } from "@/lib/money-format";
import { requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { financeSetup, mayFinance } from "../data";
import { MonthNav } from "../month-nav";
import { Entries } from "./entries";
import { levels, linesOf, type Row } from "./levels";
import { Sheet } from "./sheet";
import { sheetOf } from "./sheet-data";
import { BUSINESSES, MONTH, aMonth, monthsOf, shiftMonth, type Business } from "../words";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/setup/finance/profit";
const shareOf = (n: number, of: number) => (of > 0 && n ? `${n < 0 ? "−" : ""}${Math.abs(Math.round((n / of) * 1000) / 10)}%` : "");

/** The two readings of the same books, and both as one Excel file. */
function Views({ month, span, sheet }: { month: string; span?: string; sheet?: true }) {
  return (
    <nav aria-label="Which report" className="flex flex-wrap items-center gap-[var(--space-3)]">
      {sheet ? <Link href={`${HERE}?month=${month}`}>Profit and loss</Link> : <strong aria-current="true">Profit and loss</strong>}
      {sheet ? <strong aria-current="true">Balance sheet</strong> : <Link href={`${HERE}?view=sheet&month=${month}`}>Balance sheet</Link>}
      <a href={`${HERE}/file?month=${month}${span && span !== "month" ? `&span=${span}` : ""}`} download className="inline-flex min-h-[var(--tap)] items-center text-[var(--action-soft-ink)]">Download both (Excel)</a>
    </nav>
  );
}

// School setup › Finance › Profit and loss (SO-finance-profit, ADRs 0285 and 0306): what each business earned and cost in a month, a quarter or an accounting
// year (April to March), step by step from income to profit after tax. Tuition is earned across the school year's months, not on the day it falls due.
// `?view=sheet` is the balance sheet on the month's last day (ADR 0311).
export default async function ProfitPage({ searchParams }: Props) {
  await requireStaff();
  if (!(await requireRight("finance")) || !(await mayFinance())) return <NotYours what="Profit and loss" right />;
  const q = await searchParams;
  const setup = await financeSetup();
  const month = aMonth(q.month) ?? setup.month;
  const span = q.span === "year" || q.span === "quarter" ? q.span : "month";
  const entity = setup.entities.find((e) => e.id === q.entity) ?? null;
  const [from, to] = monthsOf(month, span);
  if (q.view === "sheet") {
    return (
      <Screen stage="Money" title={`Balance sheet · ${MONTH(month)}`} purpose="Founders only. What each company owns, what it owes, and the owners' money, on the last day of the month.">
        <Views month={month} sheet />
        <MonthNav month={month} href={(m) => `${HERE}?view=sheet&month=${m}`} />
        <Sheet g={await sheetOf(month)} month={month} now={setup.month} />
      </Screen>
    );
  }
  const lines = await linesOf(month, span, entity?.id ?? null);
  const href = (to: { month?: string; span?: string; entity?: string | null; head?: string | null }) => {
    const e = to.entity === undefined ? entity?.id : to.entity;
    const h = to.head === undefined ? q.head : to.head;
    return `${HERE}?month=${to.month ?? month}${(to.span ?? span) === "month" ? "" : `&span=${to.span ?? span}`}${e ? `&entity=${e}` : ""}${h ? `&head=${encodeURIComponent(h)}` : ""}`;
  };
  const cols = (Object.keys(BUSINESSES) as Business[]).filter((b) => lines.some((l) => l.business === b));
  const { rows, income, left, kept } = levels(lines);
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
      <Views month={month} span={span} />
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
