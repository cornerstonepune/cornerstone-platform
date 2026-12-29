import { Screen } from "@/components/app-frame";
import { EntityLink } from "@/components/entity-link";
import { Section } from "@/components/section";
import { ActionButton } from "@/components/ui/action";
import { Crumbs } from "@/components/crumbs";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { Fold } from "@/components/fold";
import { NotYours } from "@/components/not-yours";
import { Notice } from "@/components/parts";
import { FileDrop } from "@/components/drop-zone";
import { StatTiles } from "@/components/stat-tile";
import { FIELD, LABEL } from "@/components/edit-window";
import { StatusChip } from "@/components/status-chip";
import { requireStaff } from "@/lib/auth";
import { rupees } from "@/lib/money-format";
import { dayWords } from "@/lib/money-claims";
import { namesMayShow } from "@/lib/queries-coordinator";
import type { Column } from "@/lib/ux-rules";
import { confirmMatch, setAside, uploadStatement } from "./actions";
import { matched, matchedCount, noPayment, notInBank, proposed, tally, type Matched, type NoPayment, type NotInBank, type Proposed } from "./data";
import { needRight } from "@/lib/rights";
import { mayFinance } from "../../setup/finance/data";
import { accountsOf, bankOf } from "./founder";
import { Founders } from "./founders";
import { NameIt } from "./explain";
import { Several } from "./several";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
const day = (iso: string) => dayWords(iso);

// Bank tally (docs/loop/notes/school-os.md §3, SO-bank-tally): the bank's lines against the recorded transfers. Office only: the 'everything' group.
export default async function BankTallyPage({ searchParams }: Props) {
  await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Bank statement" />;
  // the staff reach refuses first, in its own words (its tests name them); then the line's right (ADR 0198)
  await needRight("fees");
  const q = await searchParams;
  const [t, prop, none, notIn, done, doneN] = await Promise.all([tally(), proposed(), noPayment(), notInBank(), matched(), matchedCount()]);
  const [accounts, bank] = await Promise.all([accountsOf(), mayFinance().then((yes) => (yes ? bankOf() : null))]);
  const waiting = t.proposed + t.noPayment;
  const takeaway = waiting
    ? `${waiting} bank lines wait for a person: ${t.proposed} proposed to confirm, ${t.noPayment} with no payment. ${t.transfers} recorded transfers have no bank line.`
    : t.transfers
      ? `Every bank line is matched or set aside. ${t.transfers} recorded transfers have no bank line.`
      : "Every bank line is matched or set aside.";
  const pct = t.lines ? Math.round((t.matched / t.lines) * 100) : 0;
  const read = q.read?.split(",").map(Number);

  const proposedColumns: Column<Proposed>[] = [
    { key: "on", label: "Bank date", keep: true, value: (r) => r.lineOn, cell: (r) => day(r.lineOn) },
    { key: "amount", label: "Amount", keep: true, value: (r) => r.amount, cell: (r) => rupees(r.amount) },
    { key: "says", label: "Bank says", keep: true, value: (r) => r.narration },
    { key: "pay", label: "Recorded payment", keep: true, value: (r) => `${r.last ?? "Family"} · ${r.route} ${day(r.paidOn)} · ${r.reference ?? ""}`, cell: (r) => <><EntityLink kind="family" id={r.familyId}>{r.last ?? "Family"}</EntityLink>{` · ${r.route} ${day(r.paidOn)} · ${r.reference ?? ""}`}</> },
    {
      key: "act",
      label: "What to do",
      keep: true,
      value: () => "Confirm",
      cell: (r) => (
        <form action={confirmMatch}>
          <input type="hidden" name="line" value={r.id} />
          <button type="submit" className="b-btn">
            Confirm
          </button>
        </form>
      ),
    },
  ];
  const noneColumns: Column<NoPayment>[] = [
    { key: "on", label: "Bank date", keep: true, value: (r) => r.lineOn, cell: (r) => day(r.lineOn) },
    { key: "amount", label: "Amount", keep: true, value: (r) => r.amount, cell: (r) => rupees(r.amount) },
    { key: "says", label: "Bank says", keep: true, value: (r) => r.narration },
    { key: "chip", label: "State", keep: true, value: () => "no payment recorded", cell: (r) => <StatusChip state="toCheck" words={r.left === r.amount ? "no payment recorded" : `${rupees(r.left)} still to find`} /> },
    {
      key: "act",
      label: "What to do",
      keep: true,
      value: () => "Set aside",
      cell: (r) => bank?.accounts.length ? <div className="flex flex-wrap gap-2"><Several line={r} open={notIn} /><NameIt line={{ ...r, line_on: r.lineOn, amount: Number(r.amount) }} kinds={bank.kinds} /></div> : (
        <div className="flex flex-wrap gap-2"><Several line={r} open={notIn} />
        <form action={setAside} className="flex flex-wrap gap-2">
          <input type="hidden" name="line" value={r.id} />
          <div className="b-field"><input name="note" aria-label="Note" placeholder="Note" /></div>
          <button type="submit" className="b-btn">
            Set aside
          </button>
        </form></div>
      ),
    },
  ];
  const notInColumns: Column<NotInBank>[] = [
    { key: "family", label: "Family", keep: true, value: (r) => r.last, cell: (r) => <EntityLink kind="family" id={r.familyId}>{r.last ?? "Family"}</EntityLink> },
    { key: "on", label: "Date", keep: true, value: (r) => r.paidOn, cell: (r) => day(r.paidOn) },
    { key: "route", label: "Route", keep: true, value: (r) => r.route },
    { key: "ref", label: "Reference", keep: true, value: (r) => r.reference ?? "—" },
    { key: "amount", label: "Amount", keep: true, value: (r) => r.amount, cell: (r) => rupees(r.amount) },
    { key: "chip", label: "State", keep: true, value: () => "not in the bank", cell: () => <StatusChip state="toCheck" words="not in the bank" /> },
  ];
  const matchedColumns: Column<Matched>[] = [
    { key: "on", label: "Bank date", keep: true, value: (r) => r.lineOn, cell: (r) => day(r.lineOn) },
    { key: "amount", label: "Amount", keep: true, value: (r) => r.amount, cell: (r) => rupees(r.amount) },
    { key: "says", label: "Bank says", keep: true, value: (r) => (r.whole === r.amount ? r.narration : `${r.narration} · part of ${rupees(r.whole)}`) },
    { key: "family", label: "Family", keep: true, value: (r) => (r.aside ? `Set aside: ${r.note ?? ""}` : (r.last ?? "Family")), cell: (r) => (r.aside ? `Set aside: ${r.note ?? ""}` : <EntityLink kind="family" id={r.familyId}>{r.last ?? "Family"}</EntityLink>) },
    { key: "by", label: "Confirmed by", keep: true, value: (r) => r.by },
    // a line set aside can still turn out to be a fee (ADR 0312)
    { key: "act", label: "", keep: true, value: () => "", cell: (r) => (r.aside ? <Several line={{ ...r, id: r.lineId, left: r.amount }} aside open={notIn} /> : null) },
  ];

  // every row of a table shows; the page scrolls and never pages (ADR 0213 item 12)
  const table = <T,>(label: string, columns: Column<T>[], rows: T[], key: (r: T) => string, empty: string) =>
    rows.length ? <DataTable label={label} columns={columns} rows={rows} rowKey={key} limit={rows.length} more={{ page: 1, href: () => "/fees/bank" }} /> : <EmptyState>{empty}</EmptyState>;

  return (
    <Screen trail={<Crumbs parts={[{ label: "Fees", href: "/fees" }]} here="Bank statement" />} stage="Bank statement" title="Bank statement" purpose="The bank's lines against the transfers the office recorded.">
      {read && read.length >= 4 ? <Notice tone="neem">Statement read: {read[0]} money-in lines, {read[1]} new ({read[2]} were already here), {read[3]} proposed.{read.length === 6 ? ` ${read[4]} payments out, ${read[5]} new.` : ""}</Notice> : null}
      {q.said ? <Notice tone="terracotta" alert>{q.said}</Notice> : null}
      {q.refused === "note" ? <Notice tone="terracotta" alert>Say why: nothing was changed.</Notice> : null}
      {q.refused === "match" ? <Notice tone="terracotta" alert>The database refused that match: nothing was changed.</Notice> : null}
      {q.refused === "done" ? <Notice tone="terracotta" alert>That was already done: nothing was changed.</Notice> : null}
      <div className="b-filestep">
        <section aria-label="Upload a statement" className="b-filestep-help">
          <h2>Upload a statement</h2>
          <form action={uploadStatement}>
            {accounts.length ? (
              <label className={LABEL}>
                Account
                <select name="account" className={FIELD} defaultValue={accounts.length === 1 ? accounts[0].id : ""} required>
                  {accounts.length > 1 ? <option value="">Choose one</option> : null}
                  {accounts.map((a) => <option key={a.id} value={a.id}>{`${a.name} · ${a.last4}`}</option>)}
                </select>
              </label>
            ) : null}
            <FileDrop name="statement" label="Bank statement (CSV)" accept=".csv,text/csv,.xlsx" hint={accounts.length ? "CSV or .xlsx, as the bank gives it. Money in and out are read and checked against the bank's balance; lines already here are skipped." : "The money-in lines are read; lines already here are skipped."}>
              <ActionButton kind="upload" primary>Upload statement</ActionButton>
            </FileDrop>
          </form>
        </section>
        <section aria-label="Where the tally stands" className="b-filestep-help">
          <h2>Where the tally stands</h2>
          <p>
            <strong>{takeaway}</strong>
          </p>
          <StatTiles
            label="The tally at a glance"
            stats={[
              { n: t.lines, line: t.latest ? `Bank lines, up to ${day(t.latest)}` : "Bank lines · no statement yet", icon: "table" },
              { n: t.matched, line: `Matched · ${pct}%`, tone: t.lines && t.matched === t.lines ? "ok" : undefined },
              { n: t.proposed + t.noPayment, line: "Wait for a person", tone: t.proposed + t.noPayment ? "wait" : undefined },
              { n: t.aside, line: "Set aside" },
            ]}
          />
        </section>
      </div>
      {bank ? <Founders bank={bank} /> : null}
      {/* a list with lines takes the full width; the lists with nothing in them sit side by side, one short line each */}
      {(() => {
        const parts = [
          { n: prop.length, el: <Section key="p" label="Proposed: confirm" title="Proposed: confirm" count={prop.length} why={prop.length ? "Oldest first. Confirm each one, or set it aside with a reason." : undefined}>{table("Proposed: confirm", proposedColumns, prop, (r) => r.id, "Nothing proposed.")}</Section> },
          { n: none.length, el: <Section key="n" label="Bank lines with no payment" title="Bank lines with no payment" count={none.length}>{table("Bank lines with no payment", noneColumns, none, (r) => r.id, "Every bank line has a payment or is set aside.")}</Section> },
          { n: notIn.length, el: <Section key="t" label="Recorded transfers with no bank line" title="Recorded transfers with no bank line" count={notIn.length}>{table("Recorded transfers with no bank line", notInColumns, notIn, (r) => r.id, "Every recorded transfer is in the bank.")}</Section> },
        ];
        const empty = parts.filter((p) => !p.n);
        return (
          <>
            {parts.filter((p) => p.n).map((p) => p.el)}
            {empty.length ? <div className="b-empties">{empty.map((p) => p.el)}</div> : null}
          </>
        );
      })()}
      <Fold summary={`Matched (${doneN})`} open={false}>
        {doneN > done.length ? <p className={`${MUTED} mb-2`}>Showing the newest {done.length} of {doneN}.</p> : null}
        {table("Matched", matchedColumns, done, (r) => r.id, "Nothing matched yet.")}
      </Fold>
    </Screen>
  );
}
