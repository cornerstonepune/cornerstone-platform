import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { Section } from "@/components/section";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip } from "@/components/status-chip";
import { rs } from "@/lib/money-format";
import type { Column } from "@/lib/ux-rules";
import { DAY, MONTH } from "../words";
import type { Row } from "./levels";
import { TotalName, totals } from "./timed";
import { sheetRows, shortNames, type AdjEntry, type BalanceSheet, type Company } from "./sheet-data";
import { EntryAdder, EntryUndo, OpeningEditor } from "./sheet-editors";

const WAITS = (w: Company["waits"][number], month: string) =>
  ({
    bank: <Link href="/setup/finance/tally">Say whose bank account takes the fees</Link>,
    unsaid: <Link href={`/setup/finance/books?month=${month}`}>Some fees or claims have no company</Link>,
    pay: <Link href={`/setup/finance/pay?month=${month}`}>A month&apos;s pay is not closed</Link>,
  })[w];

/** The balance sheet on the last day of a month (ADR 0311): a column a company and one for all of them; then what still stands between it and the truth. */
export function Sheet({ g, month, now }: { g: BalanceSheet; month: string; now: string }) {
  const open = g.entities.filter((e) => e.from && e.from.slice(0, 7) <= month || g.lines.some((l) => l.entity === e.id));
  const rows = sheetRows(g.lines);
  const of = (id: string, who = "all") => rows.find((r) => r.id === id)?.by[who] ?? 0;
  const columns: Column<Row>[] = [
    { key: "what", label: "", keep: true, line: true, value: (r) => r.what, cell: (r) => (r.total ? <TotalName r={r} /> : r.what) },
    ...[...shortNames(open), ...(open.length > 1 ? [{ id: "all", name: "Together" }] : [])].map((e): Column<Row> => ({
      key: e.id, label: e.name, width: "13rem", keep: true, num: true, lead: e.id === "all",
      value: (r) => rs(r.by[e.id] ?? 0), cell: (r) => (r.total ? <strong>{rs(r.by[e.id] ?? 0)}</strong> : r.by[e.id] ? rs(r.by[e.id]) : ""),
    })),
  ];
  const companies: Column<Company>[] = [
    { key: "name", label: "Company", keep: true, line: true, value: (e) => e.name },
    { key: "from", label: "Books start", width: "9rem", keep: true, value: (e) => (e.from ? DAY(e.from) : ""), cell: (e) => (e.from ? <span className="whitespace-nowrap">{DAY(e.from)}</span> : <StatusChip state="waiting" words="not said" compact />) },
    { key: "books", label: "Bank by these books", width: "10rem", num: true, value: (e) => (e.from ? rs(e.bank.books) : "") },
    {
      key: "says", label: "Bank by its statement", width: "11rem", keep: true, num: true, value: (e) => (e.bank.says === null ? "" : rs(e.bank.says)),
      cell: (e) => (e.bank.says === null || e.bank.unsaid ? <Link href="/fees/bank">No statement yet</Link> : <>{rs(e.bank.says)}<span className="block whitespace-nowrap">on {DAY(e.bank.on!)}</span></>),
    },
    {
      key: "todo", label: "Still to do", width: "18rem", keep: true, line: true, value: (e) => e.waits.join(", "),
      cell: (e) => {
        // compared only when every account's statement reaches the month's last day
        const off = e.from && e.bank.says !== null && !e.bank.short ? Math.round((e.bank.says - e.bank.books) * 100) / 100 : 0;
        const fees = e.from && e.opening ? (e.opening.fees ?? 0) : e.fees_then;
        const list = [...(e.from ? [] : [<>Type its opening balances</>]), ...e.waits.map((w) => WAITS(w, month)), ...(e.bank.open ? [<Link key="open" href="/fees/bank">{e.bank.open} bank {e.bank.open === 1 ? "line" : "lines"} to explain</Link>] : []), ...(off ? [<>The bank says {rs(Math.abs(off))} {off > 0 ? "more" : "less"} than these books</>] : []), ...(fees !== e.fees_then ? [<>Families owed {rs(e.fees_then)} on the day before the books start, by the fee desk; its opening balances say {rs(fees)}</>] : [])];
        return list.length ? <ul className="m-0 list-none p-0">{list.map((x, i) => <li key={i}>{x}</li>)}</ul> : <StatusChip state="done" words="nothing" compact />;
      },
    },
    { key: "edit", label: "", width: "11rem", keep: true, value: () => "", cell: (e) => <OpeningEditor company={{ id: e.id, name: e.name, from: e.from, opening: e.opening }} spec={g.spec} now={now} /> },
  ];
  const entries: Column<AdjEntry>[] = [
    { key: "dated", label: "Date", width: "9rem", keep: true, value: (e) => e.dated, cell: (e) => <span className="whitespace-nowrap">{DAY(e.dated)}</span> },
    { key: "what", label: "Entry", width: "11rem", keep: true, value: (e) => e.what },
    { key: "entity", label: "Company", keep: true, line: true, value: (e) => e.entity },
    { key: "note", label: "Note", line: true, value: (e) => [e.note, e.who].filter(Boolean).join(" · ") },
    { key: "amount", label: "Amount", width: "9rem", keep: true, num: true, lead: true, value: (e) => rs(e.amount) },
    { key: "undo", label: "", width: "9rem", keep: true, value: () => "", cell: (e) => <EntryUndo entry={{ id: e.id, words: `${e.what}, ${rs(e.amount)}, ${e.entity}` }} /> },
  ];
  const started = g.entities.filter((e) => e.from);
  return (
    <>
      {open.length ? (
        <>
          <StatTiles
            label={`On ${DAY(g.day)}`}
            stats={[
              { id: "own", line: "What we own", value: rs(of("own")), icon: "money", tone: "quiet" },
              { id: "owe", line: "What we owe", value: rs(of("owe")), icon: "money", tone: "quiet" },
              { id: "owners", line: "Owners' money", value: rs(of("owners")), icon: "money", tone: "quiet" },
              { id: "bank", line: "In the bank, by these books", value: rs(open.reduce((t, e) => t + e.bank.books, 0)), icon: "receipts", tone: "quiet" },
            ]}
          />
          <Section title={`On ${DAY(g.day)}`} label="Balance sheet" why="Built from the same entries as the accountant's Tally file, so what is owned always equals what is owed and the owners' money. Provisional until the accountant's tax and depreciation.">
            <DataTable label="Balance sheet by company" columns={columns} rows={rows} rowKey={(r) => r.id} limit={rows.length} extras={totals} wide />
          </Section>
        </>
      ) : (
        <EmptyState>
          {started.length ? `The books start on ${DAY(started[0].from!)}, after ${MONTH(month)}.` : "A balance sheet starts from what each company owned and owed on the day before its books begin. Your accountant has these figures: type them once, below."}
        </EmptyState>
      )}
      <Section title="Companies" count={g.entities.length} label="Companies" why="What still stands between this sheet and the truth, a company a row.">
        <DataTable label="Companies and what is still to do" columns={companies} rows={g.entities} rowKey={(e) => e.id} limit={g.entities.length} wide />
      </Section>
      {started.length ? (
        <Section title="Accountant's entries" count={g.entries.length} label="Accountant's entries" why="Depreciation and income tax, which only the accountant can work out. They count in the profit and loss too, and are left out of the Tally file because Tally has them." aside={<EntryAdder companies={started.map((e) => ({ id: e.id, name: e.name }))} kinds={g.kinds} month={month} />}>
          {g.entries.length ? <DataTable label="Accountant's entries" columns={entries} rows={g.entries} rowKey={(e) => e.id} limit={g.entries.length} wide /> : <EmptyState>None yet. Until there are, profit after tax is before depreciation and tax.</EmptyState>}
        </Section>
      ) : null}
    </>
  );
}
