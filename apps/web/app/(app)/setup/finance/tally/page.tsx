import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { Section } from "@/components/section";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip } from "@/components/status-chip";
import { requireStaff } from "@/lib/auth";
import { rupees } from "@/lib/money-format";
import { requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { books } from "../books/data";
import { mayFinance } from "../data";
import { MonthNav } from "../month-nav";
import { DAY, MONTH, aMonth } from "../words";
import { debits, filesOf, sum, type EntityFile, type Wait } from "./data";
import { CloseMonth, FeesBank, LedgerName } from "./editors";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
type Row = { ledger: string; grp: string; debit: number; credit: number };

const waitsFor = (w: Exclude<Wait, "bank">, e: EntityFile, month: string) =>
  ({
    early: <>The books start in {MONTH(e.books_from)}. Until then this is a draft to look at.</>,
    running: <>{MONTH(month)} is not over yet.</>,
    order: <>An earlier month is still open. Close that one first.</>,
    unsaid: <>Some fees or claims have no legal entity. <Link href={`/setup/finance/books?month=${month}`}>Fee register</Link> shows them.</>,
    pay: <>The month&apos;s pay is not closed. <Link href={`/setup/finance/pay?month=${month}`}>Salaries and pay</Link> closes it.</>,
  })[w];
/** What stands before a company's month: whose bank account takes the fees is asked once for all of them, over the files. */
const before = (e: EntityFile) => e.waits.filter((w): w is Exclude<Wait, "bank"> => w !== "bank");

/** Each ledger's debits and credits in the month: what the accountant checks the import against. */
function ledgers(e: EntityFile): Row[] {
  return [...new Set(e.lines.map((l) => l.ledger))].sort((a, b) => a.localeCompare(b)).map((ledger) => {
    const mine = e.lines.filter((l) => l.ledger === ledger);
    return { ledger, grp: mine[0].grp, debit: debits(mine), credit: -sum(mine.filter((l) => l.amount < 0).map((l) => l.amount)) };
  });
}

// School setup › Finance › Tally files (SO-finance-tally, ADR 0288): one file per legal entity per month, in Tally's own Excel layout. A draft until a
// founder closes the month; closed, it never changes. Nothing is sent from here.
export default async function TallyPage({ searchParams }: Props) {
  await requireStaff();
  if (!(await requireRight("finance")) || !(await mayFinance())) return <NotYours what="Tally files" right />;
  const { month, now, entities } = await filesOf(aMonth((await searchParams).month));
  const bank = entities.find((e) => e.takes_fees) ?? null;
  // what belongs to no legal entity yet is in no file: said once, over them, or a month full of fees reads as an empty one (page check 195)
  const placeless = entities.length ? (await books(month)).rows.filter((r) => r.business && !r.entity) : [];
  const left = (k: "due" | "claimed") => placeless.reduce((t, r) => t + r[k], 0);
  const outside = [left("due") ? `${rupees(left("due"))} of fees` : "", left("claimed") ? `${rupees(left("claimed"))} of staff claims` : ""].filter(Boolean).join(" and ");
  const cols = (e: EntityFile): Column<Row>[] => [
    { key: "ledger", label: "Ledger", keep: true, line: true, value: (r) => r.ledger, cell: (r) => (e.names[r.ledger] ? <>{r.ledger} <span className="text-[var(--ink-muted)]">as {e.names[r.ledger]}</span></> : r.ledger) },
    { key: "grp", label: "Tally group", width: "14rem", line: true, value: (r) => r.grp },
    { key: "debit", label: "Debit", width: "10rem", keep: true, num: true, value: (r) => (r.debit ? rupees(r.debit) : "") },
    { key: "credit", label: "Credit", width: "10rem", keep: true, num: true, value: (r) => (r.credit ? rupees(r.credit) : "") },
  ];

  // asked once, over the files while nobody has said, and under them once it is settled
  const whose = (
    <Section title="Whose bank account takes the fees" label="Whose bank account takes the fees" aside={entities.some((e) => e.closed) ? undefined : <FeesBank entities={entities.map(({ id, name }) => ({ id, name }))} now={bank?.id ?? null} />}>
      <p className="m-0">{bank ? `${bank.name}. A fee the other entity earned is shown as owed to it.` : "Not chosen yet. Until it is, the files leave out the money parents paid."}</p>
    </Section>
  );

  return (
    <Screen stage="" title={`Tally files · ${MONTH(month)}`} purpose="Founders only. One Excel file a month for each legal entity, ready for your accountant to import into Tally.">
      <MonthNav month={month} last={now} href={(m) => `/setup/finance/tally?month=${m}`} />
      {bank ? null : whose}
      {outside ? (
        <Section title="In no file yet" label="In no file yet" aside={<Link href="/setup/finance">Choose each business&apos;s legal entity</Link>}>
          <p className="m-0">{outside} in {MONTH(month)} belong to no legal entity yet. The <Link href={`/setup/finance/books?month=${month}`}>Fee register</Link> has every line.</p>
        </Section>
      ) : null}
      <StatTiles
        label="The month's files"
        stats={[
          { id: "closed", line: `of ${entities.length} files closed`, n: entities.filter((e) => e.closed).length, icon: "done", tone: "quiet" },
          ...entities.map((e) => ({ id: e.id, line: `${e.name}, each side`, value: rupees(debits(e.lines)), icon: "money" as const, tone: "quiet" as const })),
        ]}
      />
      {entities.map((e) => (
        <Section
          key={e.id}
          title={e.name}
          count={new Set(e.lines.map((l) => l.key)).size}
          label={e.name}
          why="entries. In each, debits equal credits."
          aside={
            <span className="inline-flex flex-wrap items-center gap-[var(--space-3)]">
              <StatusChip state={e.closed ? "done" : "waiting"} words={e.closed ? `Closed ${DAY(e.closed.at)}` : "Draft"} compact />
              {e.lines.length ? <a href={`/setup/finance/tally/file?month=${month}&entity=${e.id}`} download className="inline-flex min-h-[var(--tap)] items-center text-[var(--action-soft-ink)]">{e.closed ? "Download for Tally" : "Download the draft"}<span className="sr-only">: {e.name}</span></a> : null}
              {!e.closed && !e.waits.length ? <CloseMonth entity={e} month={month} count={e.lines.length} total={debits(e.lines)} /> : null}
            </span>
          }
        >
          {e.lines.length && before(e).length ? (
            <ul aria-label={`Before ${MONTH(month)} can be closed`} className="m-0 mb-[var(--space-2)] grid list-none gap-[var(--space-1)] p-0">
              {before(e).map((w) => <li key={w}>{waitsFor(w, e, month)}</li>)}
            </ul>
          ) : null}
          {e.lines.length ? <DataTable label={`Ledgers of ${e.name}`} columns={cols(e)} rows={ledgers(e)} rowKey={(r) => r.ledger} limit={200} actions={(r) => <LedgerName entity={e} ledger={r.ledger} name={e.names[r.ledger] ?? null} />} actionsWidth="8rem" tableClass="words" wide /> : (
            <EmptyState>
              {outside ? `Nothing is under ${e.name} yet.` : `Nothing was earned, spent or paid under ${e.name} in ${MONTH(month)}.`}
            </EmptyState>
          )}
        </Section>
      ))}
      {bank ? whose : null}
    </Screen>
  );
}
