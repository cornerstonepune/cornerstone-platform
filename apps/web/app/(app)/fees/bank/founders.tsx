import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { Fold } from "@/components/fold";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import { rs } from "@/lib/money-format";
import type { Column } from "@/lib/ux-rules";
import { campuses } from "../../setup/finance/books/data";
import { DAY } from "../../setup/finance/words";
import { Explain, NameIt, Undo } from "./explain";
import type { Bank, Done, Line, Standing } from "./founder";

const DAYS = (d: string) => <span className="whitespace-nowrap">{DAY(d)}</span>;

/** The founders' part of the bank page (ADR 0310): does the console hold every line, and what was each payment that no one entered. */
export async function Founders({ bank }: { bank: Bank }) {
  if (!bank.accounts.length)
    return (
      <Section title="Money paid out" label="Money paid out">
        <EmptyState>Only money in is read so far. Add the school&apos;s bank accounts in <a href="/setup/finance#banks">Finance setup</a>, and a statement is read both ways.</EmptyState>
      </Section>
    );
  const places = await campuses();
  const accountCols: Column<Standing>[] = [
    { key: "name", label: "Account", keep: true, line: true, value: (a) => `${a.name} · ${a.last4}` },
    { key: "to", label: "Statements", width: "15rem", value: (a) => (a.from && a.to ? `${DAY(a.from)} to ${DAY(a.to)}` : "None yet") },
    { key: "in", label: "In", width: "9rem", num: true, value: (a) => rs(a.came_in) },
    { key: "out", label: "Out", width: "9rem", num: true, value: (a) => rs(a.went_out) },
    { key: "closes", label: "Bank balance", width: "9rem", num: true, keep: true, value: (a) => (a.closes === null ? "" : rs(a.closes)) },
    {
      key: "holds", label: "Every line here?", width: "16rem", keep: true, value: (a) => String(a.missing ?? ""),
      cell: (a) => a.missing === null ? <StatusChip state="waiting" words="upload a statement" compact /> : a.missing === 0 ? <StatusChip state="done" words="Yes, to the paisa" compact /> : <StatusChip state="overdue" words={`${rs(Math.abs(a.missing))} not here: some days are missing`} compact />,
    },
  ];
  const line = (act: (l: Line) => React.ReactNode, more?: Column<Line>): Column<Line>[] => [
    { key: "on", label: "Bank date", width: "8rem", keep: true, value: (l) => l.line_on, cell: (l) => DAYS(l.line_on) },
    { key: "amount", label: "Amount", width: "8rem", keep: true, num: true, lead: true, value: (l) => rs(l.amount) },
    { key: "says", label: "Bank says", keep: true, line: true, value: (l) => l.narration },
    more ?? { key: "account", label: "Account", width: "12rem", value: (l) => l.account ?? "" },
    { key: "act", label: "", width: "12rem", keep: true, value: () => "", cell: act },
  ];
  const doneCols: Column<Done>[] = [
    { key: "on", label: "Bank date", width: "8rem", keep: true, value: (d) => d.line_on, cell: (d) => DAYS(d.line_on) },
    { key: "amount", label: "Amount", width: "9rem", keep: true, num: true, value: (d) => `${d.way === "out" ? "−" : ""}${rs(d.amount)}` },
    { key: "was", label: "What it was", keep: true, line: true, value: (d) => d.was },
    { key: "says", label: "Bank says", line: true, value: (d) => d.narration },
    { key: "who", label: "Said by", width: "10rem", value: (d) => d.who ?? "" },
    { key: "act", label: "", width: "7rem", keep: true, value: () => "", cell: (d) => <Undo done={d} /> },
  ];
  return (
    <>
      <Section title="Accounts" label="Accounts" why="Founders only. What the bank had, plus what came in, less what went out, must be what the bank has now.">
        <DataTable label="Bank accounts" columns={accountCols} rows={bank.accounts} rowKey={(a) => a.id} limit={bank.accounts.length} wide />
      </Section>
      <Section title="Paid out: say what it was" label="Paid out" count={bank.out.length}>
        {bank.out.length ? <DataTable label="Payments out to explain" columns={line((l) => <Explain line={l} bills={bank.bills} pay={bank.pay} kinds={bank.kinds} heads={bank.heads} campuses={places} />)} rows={bank.out} rowKey={(l) => l.id} limit={bank.out.length} wide /> : <EmptyState>Every payment out is explained.</EmptyState>}
      </Section>
      {bank.in.length ? (
        <Section title="Money in that is not a fee: say what it was" label="Money in that is not a fee" count={bank.in.length}>
          <DataTable label="Money in to explain" columns={line((l) => <NameIt line={l} kinds={bank.kinds} />, { key: "note", label: "Office's note", width: "14rem", line: true, value: (l) => l.note ?? "" })} rows={bank.in} rowKey={(l) => l.id} limit={bank.in.length} wide />
        </Section>
      ) : null}
      {bank.done_n ? (
        <Fold summary={`Explained by founders (${bank.done_n})`}>
          {bank.done_n > bank.done.length ? <p className="mb-2 mt-0">Showing the newest {bank.done.length} of {bank.done_n}.</p> : null}
          <DataTable label="Explained bank lines" columns={doneCols} rows={bank.done} rowKey={(d) => d.id} limit={bank.done.length} wide />
        </Fold>
      ) : null}
    </>
  );
}
