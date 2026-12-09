import { Screen } from "@/components/app-frame";
import { EntityLink } from "@/components/entity-link";
import { Crumbs } from "@/components/crumbs";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { Fold } from "@/components/fold";
import { NotYours } from "@/components/not-yours";
import { Notice } from "@/components/parts";
import { StatusChip } from "@/components/status-chip";
import { requireStaff } from "@/lib/auth";
import { rupees } from "@/lib/money-format";
import { dayWords } from "@/lib/money-claims";
import { namesMayShow } from "@/lib/queries-coordinator";
import type { Column } from "@/lib/ux-rules";
import { confirmMatch, setAside, uploadStatement } from "./actions";
import { matched, matchedCount, noPayment, notInBank, proposed, tally, type Matched, type NoPayment, type NotInBank, type Proposed } from "./data";
import { needRight } from "@/lib/rights";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
const day = (iso: string) => dayWords(iso);
const TABLES = ["prop", "none", "notin", "done"] as const;

// Bank tally (docs/loop/notes/school-os.md §3, SO-bank-tally): the bank's lines against the recorded transfers. Office only: the 'everything' group.
export default async function BankTallyPage({ searchParams }: Props) {
  await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Bank tally" />;
  // the staff reach refuses first, in its own words (its tests name them); then the line's right (ADR 0198)
  await needRight("fees");
  const q = await searchParams;
  const [t, prop, none, notIn, done, doneN] = await Promise.all([tally(), proposed(), noPayment(), notInBank(), matched(), matchedCount()]);
  const waiting = t.proposed + t.noPayment;
  const takeaway = waiting
    ? `${waiting} bank lines wait for a person: ${t.proposed} proposed to confirm, ${t.noPayment} with no payment. ${t.transfers} recorded transfers have no bank line.`
    : t.transfers
      ? `Every bank line is matched or set aside. ${t.transfers} recorded transfers have no bank line.`
      : "Every bank line is matched or set aside.";
  const pct = t.lines ? Math.round((t.matched / t.lines) * 100) : 0;
  // Each table pages on its own search parameter; a link carries the other three as they are (1 is left out) and no notice.
  const at = (k: string) => Math.max(1, Math.floor(Number(q[k])) || 1);
  const more = (own: (typeof TABLES)[number]) => ({
    page: at(own),
    href: (n: number) => `/fees/bank?${TABLES.map((k) => [k, k === own ? n : at(k)] as const).filter(([, v]) => v > 1).map(([k, v]) => `${k}=${v}`).join("&")}`.replace(/\?$/, ""),
  });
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
    { key: "chip", label: "State", keep: true, value: () => "no payment recorded", cell: () => <StatusChip state="toCheck" words="no payment recorded" /> },
    {
      key: "act",
      label: "What to do",
      keep: true,
      value: () => "Set aside",
      cell: (r) => (
        <form action={setAside} className="flex flex-wrap gap-2">
          <input type="hidden" name="line" value={r.id} />
          <div className="b-field"><input name="note" aria-label="Note" placeholder="Note" /></div>
          <button type="submit" className="b-btn">
            Set aside
          </button>
        </form>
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
    { key: "says", label: "Bank says", keep: true, value: (r) => r.narration },
    { key: "family", label: "Family", keep: true, value: (r) => (r.aside ? `Set aside: ${r.note ?? ""}` : (r.last ?? "Family")), cell: (r) => (r.aside ? `Set aside: ${r.note ?? ""}` : <EntityLink kind="family" id={r.familyId}>{r.last ?? "Family"}</EntityLink>) },
    { key: "by", label: "Confirmed by", keep: true, value: (r) => r.by },
  ];

  const table = <T,>(own: (typeof TABLES)[number], label: string, columns: Column<T>[], rows: T[], key: (r: T) => string, empty: string) =>
    rows.length ? <DataTable label={label} columns={columns} rows={rows} rowKey={key} more={more(own)} /> : <EmptyState>{empty}</EmptyState>;

  return (
    <Screen trail={<Crumbs parts={[{ label: "Fees", href: "/fees" }]} here="Bank tally" />} stage="Bank tally" title="Bank tally" purpose="The bank's lines against the transfers the office recorded.">
      {read && read.length === 4 ? <Notice tone="neem">Statement read: {read[0]} money-in lines, {read[1]} new ({read[2]} were already here), {read[3]} proposed.</Notice> : null}
      {q.said ? <Notice tone="terracotta" alert>{q.said}</Notice> : null}
      {q.refused === "note" ? <Notice tone="terracotta" alert>Say why: nothing was changed.</Notice> : null}
      {q.refused === "match" ? <Notice tone="terracotta" alert>The database refused that match: nothing was changed.</Notice> : null}
      {q.refused === "done" ? <Notice tone="terracotta" alert>That was already done: nothing was changed.</Notice> : null}
      <p className="mb-1">
        <strong>{takeaway}</strong>
      </p>
      <p className={`${MUTED} mb-4`}>
        {t.latest ? `Statements up to ${day(t.latest)}` : "No statement yet"} · {t.lines} lines · {t.matched} matched ({pct}%) · {t.aside} set aside
      </p>
      <form action={uploadStatement} className="mb-6 flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1">
          Bank statement (CSV)
          <div className="b-field"><input type="file" name="statement" accept=".csv,text/csv" /></div>
        </label>
        <button type="submit" className="b-btn">
          Upload statement
        </button>
      </form>
      <section aria-label="Proposed: confirm" className="mb-6">
        <h2 className="mb-2 text-body">Proposed: confirm ({prop.length}, oldest first)</h2>
        {table("prop", "Proposed: confirm", proposedColumns, prop, (r) => r.id, "Nothing proposed.")}
      </section>
      <section aria-label="Bank lines with no payment" className="mb-6">
        <h2 className="mb-2 text-body">Bank lines with no payment ({none.length})</h2>
        {table("none", "Bank lines with no payment", noneColumns, none, (r) => r.id, "Every bank line has a payment or is set aside.")}
      </section>
      <section aria-label="Recorded transfers with no bank line" className="mb-6">
        <h2 className="mb-2 text-body">Recorded transfers with no bank line ({notIn.length})</h2>
        {table("notin", "Recorded transfers with no bank line", notInColumns, notIn, (r) => r.id, "Every recorded transfer is in the bank.")}
      </section>
      <Fold summary={`Matched (${doneN})`} open={at("done") > 1}>
        {doneN > done.length ? <p className={`${MUTED} mb-2`}>Showing the newest {done.length} of {doneN}.</p> : null}
        {table("done", "Matched", matchedColumns, done, (r) => r.id, "Nothing matched yet.")}
      </Fold>
    </Screen>
  );
}
