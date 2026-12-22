import { Screen } from "@/components/app-frame";
import { CueRow } from "@/components/cue";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { Section } from "@/components/section";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip } from "@/components/status-chip";
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { rs } from "@/lib/money-format";
import { financeSetup, mayFinance } from "../data";
import { BUSINESSES, MONTH, shiftMonth, type Business } from "../words";
import { books, campuses, linesOf, type BookRow, type Line } from "./data";
import { MoveLine } from "./move";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/setup/finance/books";
const PAGE = 50;

// School setup › Finance › Money by business (SO-finance-books, ADR 0282): a month's fees due, money received and staff claims by business, campus and
// legal entity; a business opens its lines, and a founder moves a line that sits in the wrong one. Every figure is the database's own.
export default async function BooksPage({ searchParams }: Props) {
  await requireStaff();
  if (!(await requireRight("finance")) || !(await mayFinance())) return <NotYours what="Money by business" right />;
  const q = await searchParams;
  const { month, rows } = await books(q.month && /^20\d{2}-(0[1-9]|1[0-2])$/.test(q.month) ? q.month : null);
  const one = q.business && Object.hasOwn(BUSINESSES, q.business) ? (q.business as Business) : null;
  const [lines, places, setup] = await Promise.all([linesOf(month, one), campuses(), financeSetup()]);
  const href = (m: string, b: Business | null, page?: number) => `${HERE}?month=${m}${b ? `&business=${b}` : ""}${page && page > 1 ? `&page=${page}` : ""}`;
  const sum = (k: "due" | "received" | "claimed") => rs(rows.reduce((t, r) => t + r[k], 0));
  const waiting = rows.filter((r) => r.business === null).reduce((t, r) => t + r.received, 0);
  const unsaid = <StatusChip state="waiting" words="choose one" compact />;

  const cols: Column<BookRow>[] = [
    { key: "business", label: "Business", width: "16rem", keep: true, line: true, value: (r) => (r.business ? BUSINESSES[r.business].name : "Not matched yet"), cell: (r) => (r.business ? <CueRow cue={BUSINESSES[r.business].cue} title={<Link href={href(month, r.business)}>{BUSINESSES[r.business].name}</Link>} /> : <CueRow cue="fees" title="Not matched yet" />) },
    { key: "campus", label: "Campus", width: "11rem", keep: true, value: (r) => r.campus ?? "" },
    { key: "entity", label: "Legal entity", keep: true, line: true, value: (r) => r.entity ?? "", cell: (r) => r.entity ?? (r.business ? unsaid : null) },
    { key: "due", label: "Fees due", width: "9rem", keep: true, num: true, value: (r) => rs(r.due) },
    { key: "received", label: "Received", width: "9rem", keep: true, num: true, lead: true, value: (r) => rs(r.received) },
    { key: "claimed", label: "Staff claims", width: "9rem", keep: true, num: true, value: (r) => rs(r.claimed) },
  ];
  const lineCols: Column<Line>[] = [
    { key: "day", label: "Date", width: "8rem", keep: true, value: (l) => l.day, cell: (l) => <span className="whitespace-nowrap">{DAY(l.day)}</span> },
    { key: "words", label: "What", keep: true, line: true, value: (l) => l.words, cell: (l) => (l.family_id ? <Link href={`/fees/${l.family_id}`}>{l.words}</Link> : l.words) },
    { key: "business", label: "Business", width: "8rem", keep: true, value: (l) => BUSINESSES[l.business].name },
    { key: "campus", label: "Campus", width: "8rem", value: (l) => l.campus ?? "" },
    { key: "entity", label: "Legal entity", width: "15rem", keep: true, line: true, value: (l) => l.entity ?? "", cell: (l) => l.entity ?? unsaid },
    { key: "amount", label: "Amount", width: "8rem", keep: true, num: true, value: (l) => rs(l.amount) },
    { key: "paid", label: "Paid", width: "8rem", keep: true, num: true, value: (l) => rs(l.paid) },
    { key: "move", label: "", width: "7rem", keep: true, value: () => "", cell: (l) => <MoveLine line={l} campuses={places} entities={setup.entities} businesses={setup.businesses} /> },
  ];

  return (
    <Screen
      stage="School setup"
      title={`Money by business · ${MONTH(month)}`}
      purpose="Founders only. What fell due, what came in and what staff claimed, by business. Fees sit in the month they fall due; money in the month it came."
    >
      <nav aria-label="Month" className="flex items-center gap-[var(--space-3)]">
        <Link href={href(shiftMonth(month, -1), one)}>Previous month</Link>
        <strong aria-current="page">{MONTH(month)}</strong>
        <Link href={href(shiftMonth(month, 1), one)}>Next month</Link>
      </nav>
      <StatTiles
        label="The month"
        stats={[
          { id: "due", line: "Fees due", value: sum("due"), icon: "receipts", tone: "quiet" },
          { id: "received", line: "Received", value: sum("received"), icon: "money", tone: "quiet" },
          { id: "claimed", line: "Staff claims", value: sum("claimed"), icon: "claims", tone: "quiet" },
          { id: "waiting", line: "Not matched to a fee yet", value: rs(waiting), icon: "to-confirm", tone: waiting > 0 ? "wait" : "quiet" },
        ]}
      />
      <Section title="By business" label="By business">
        {rows.length ? <DataTable label="Money by business" columns={cols} rows={rows} rowKey={(r) => `${r.business}:${r.campus}:${r.entity}`} limit={rows.length} wide /> : <EmptyState>Nothing fell due, came in or was claimed in {MONTH(month)}.</EmptyState>}
      </Section>
      <Section title={one ? BUSINESSES[one].name : "Every line"} count={lines.length === 500 ? "500, the newest" : lines.length} label="Lines" aside={one ? <Link href={href(month, null)}>Every business</Link> : undefined}>
        {lines.length ? <DataTable label="Fees and claims of the month" columns={lineCols} rows={lines} rowKey={(l) => l.id} limit={PAGE} more={{ page: Number(q.page) || 1, href: (p: number) => href(month, one, p) }} wide /> : <EmptyState>No fee or claim in {MONTH(month)}.</EmptyState>}
      </Section>
    </Screen>
  );
}
const DAY = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).replace("Sept", "Sep");
