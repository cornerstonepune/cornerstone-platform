import { Screen } from "@/components/app-frame";
import { CueRow } from "@/components/cue";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { PhoneList } from "@/components/phone-list";
import { Section } from "@/components/section";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip } from "@/components/status-chip";
import { familyNo } from "@/lib/numbers";
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { rs } from "@/lib/money-format";
import { financeSetup, mayFinance } from "../data";
import { Icon } from "@/lib/icons";
import { sayMonths } from "../period";
import { MonthNav } from "../month-nav";
import { ROUTE } from "../../../fees/data";
import { BUSINESSES, DAY, MONTH, aMonth, yearOf, type Business } from "../words";
import { books, campuses, linesOf, register, type BookRow, type Line, type Receipt, type Standing } from "./data";
import { MoveLine } from "./move";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/setup/finance/books";
const PAGE = 50;

// Money › Money in › Fee register (SO-finance-books, ADR 0282; its place ADR 0322): a month's fees due, money received and staff claims by business, campus and
// legal entity; a business opens its lines, and a founder moves a line that sits in the wrong one. Then every payment of the month with its receipt,
// where each family stands, and all of it as an Excel file (ADR 0303). Every figure is the database's own.
export default async function BooksPage({ searchParams }: Props) {
  await requireStaff();
  if (!(await requireRight("finance")) || !(await mayFinance())) return <NotYours what="Fee register" right />;
  const q = await searchParams;
  const { month, rows } = await books(aMonth(q.month));
  const one = q.business && Object.hasOwn(BUSINESSES, q.business) ? (q.business as Business) : null;
  const [lines, places, setup, reg] = await Promise.all([linesOf(month, one), campuses(), financeSetup(), register(month, month)]);
  const href = (m: string, b: Business | null, page?: number) => `${HERE}?month=${m}${b ? `&business=${b}` : ""}${page && page > 1 ? `&page=${page}` : ""}`;
  const turn = (key: string) => ({ page: Number(q[key]) || 1, href: (p: number) => `${href(month, one)}&${key}=${p}` });
  const file = (from: string) => `${HERE}/file?from=${from}&month=${month}`;
  const total = (k: "unpaid" | "ahead") => rs(reg.families.reduce((t, f) => t + f[k], 0));
  const standing = reg.families.filter((f) => f.unpaid > 0 || f.ahead > 0);
  const sum = (k: "due" | "received" | "claimed") => rs(rows.reduce((t, r) => t + r[k], 0));
  const waiting = rows.filter((r) => r.business === null).reduce((t, r) => t + r.received, 0);
  const unsaid = <StatusChip state="waiting" words="Choose one" compact />;
  // until one business has its legal entity the column would say "Choose one" on every line: it is asked once, beside the first table, and the column waits
  const anyEntity = setup.businesses.some((b) => b.entity_id) || rows.some((r) => r.entity) || lines.some((l) => l.entity);
  const entityCol = <T,>(c: Column<T>): Column<T>[] => (anyEntity ? [c] : []);

  const cols: Column<BookRow>[] = [
    { key: "business", label: "Business", width: "16rem", keep: true, line: true, value: (r) => (r.business ? BUSINESSES[r.business].name : "Not matched yet"), cell: (r) => (r.business ? <CueRow cue={BUSINESSES[r.business].cue} title={<Link href={href(month, r.business)}>{BUSINESSES[r.business].name}</Link>} /> : <CueRow cue="fees" title="Not matched yet" />) },
    { key: "campus", label: "Campus", width: "11rem", keep: true, value: (r) => r.campus ?? "" },
    ...entityCol<BookRow>({ key: "entity", label: "Legal entity", keep: true, line: true, value: (r) => r.entity ?? "", cell: (r) => r.entity ?? (r.business ? unsaid : null) }),
    { key: "due", label: "Fees due", width: "9rem", keep: true, num: true, value: (r) => rs(r.due) },
    { key: "received", label: "Received", width: "9rem", keep: true, num: true, lead: true, value: (r) => rs(r.received) },
    { key: "claimed", label: "Staff claims", width: "9rem", keep: true, num: true, value: (r) => rs(r.claimed) },
  ];
  const named = new Map(reg.families.map((f) => [f.id, f.family]));
  const lineCols: Column<Line>[] = [
    { key: "day", label: "Date", width: "7rem", keep: true, value: (l) => l.day, cell: (l) => <span className="whitespace-nowrap">{DAY(l.day)}</span> },
    { key: "words", label: "What", keep: true, line: true, value: (l) => l.words },
    // whose fee it is: thirty lines that all say "Seat confirmation" are told apart by the family alone
    { key: "family", label: "Family", width: "10rem", keep: true, line: true, value: (l) => named.get(l.family_id ?? "") ?? "", cell: (l) => (l.family_id ? <Link href={`/setup/families/${l.family_id}`}>{named.get(l.family_id) ?? "Unnamed"}</Link> : null) },
    { key: "business", label: "Business", width: "7rem", keep: true, value: (l) => BUSINESSES[l.business].name },
    { key: "campus", label: "Campus", width: "7rem", value: (l) => l.campus ?? "" },
    ...entityCol<Line>({ key: "entity", label: "Legal entity", width: "10rem", keep: true, line: true, value: (l) => l.entity ?? "", cell: (l) => l.entity ?? unsaid }),
    { key: "amount", label: "Amount", width: "7.5rem", keep: true, num: true, value: (l) => rs(l.amount) },
    { key: "paid", label: "Paid", width: "7.5rem", keep: true, num: true, value: (l) => rs(l.paid) },
  ];
  const moneyCols: Column<Receipt>[] = [
    { key: "day", label: "Date", width: "8rem", keep: true, value: (p) => p.day, cell: (p) => (p.route === "brought_forward" ? "Not known" : <span className="whitespace-nowrap">{DAY(p.day)}</span>) },
    { key: "receipt", label: "Receipt", width: "9rem", keep: true, value: (p) => p.receipt ?? "", cell: (p) => p.receipt ?? (p.state === "stands" ? "None" : <StatusChip state="waiting" words={p.state === "reversal" ? "Reversal" : "Reversed"} compact />) },
    { key: "family", label: "Family", width: "10rem", keep: true, value: (p) => p.family ?? "", cell: (p) => <Link href={`/setup/families/${p.family_id}`}>{p.family ?? "Unnamed"}</Link> },
    { key: "for", label: "For", keep: true, line: true, value: (p) => p.for ?? "", cell: (p) => p.for ?? "Not matched to a fee yet" },
    { key: "route", label: "How", width: "8rem", value: (p) => ROUTE[p.route] ?? p.route },
    { key: "reference", label: "Reference", width: "12rem", line: true, value: (p) => p.reference ?? "" },
    { key: "amount", label: "Amount", width: "8rem", keep: true, num: true, value: (p) => rs(p.amount) },
  ];
  const familyCols: Column<Standing>[] = [
    { key: "family", label: "Family", keep: true, line: true, value: (f) => f.family ?? "", cell: (f) => <Link href={`/setup/families/${f.id}`}>{f.family ?? "Unnamed"}</Link> },
    { key: "no", label: "No.", width: "6rem", value: (f) => familyNo(f.family_no) },
    { key: "due", label: "Fell due", width: "9rem", num: true, value: (f) => rs(f.due) },
    { key: "received", label: "Received", width: "9rem", num: true, value: (f) => rs(f.received) },
    { key: "unpaid", label: "Due and unpaid", width: "10rem", keep: true, num: true, value: (f) => (f.unpaid ? rs(f.unpaid) : "") },
    { key: "ahead", label: "Paid in advance", width: "10rem", keep: true, num: true, value: (f) => (f.ahead ? rs(f.ahead) : "") },
  ];

  return (
    <Screen
      stage=""
      title={`Fee register · ${MONTH(month)}`}
      purpose="Founders only. A month by business: fees in the month they fall due, money and staff claims in the month they came."
    >
      <MonthNav month={month} href={(m) => href(m, one)}>
        <a href={file(month)} download className="b-btn" aria-label="Download the month"><Icon name="download" size={16} />Excel, {MONTH(month)}</a>
        {yearOf(month) === month ? null : <a href={file(yearOf(month))} download className="b-btn"><Icon name="download" size={16} />Excel, {sayMonths(yearOf(month), month)}</a>}
      </MonthNav>
      <StatTiles
        label="The month"
        stats={[
          { id: "due", line: "Fees due", value: sum("due"), icon: "receipts", tone: "quiet" },
          { id: "received", line: "Received", value: sum("received"), icon: "money", tone: "quiet" },
          { id: "claimed", line: "Staff claims", value: sum("claimed"), icon: "claims", tone: "quiet" },
          { id: "waiting", line: "Not matched to a fee yet", value: rs(waiting), icon: "to-confirm", tone: waiting > 0 ? "wait" : "quiet" },
          { id: "unpaid", line: `Due and unpaid, ${DAY(reg.at)}`, value: total("unpaid"), icon: "receipts", tone: "quiet" },
          { id: "ahead", line: `Paid in advance, ${DAY(reg.at)}`, value: total("ahead"), icon: "money", tone: "quiet" },
        ]}
      />
      <Section title="By business" label="By business" aside={anyEntity ? undefined : <Link href="/setup/finance">Choose each business&apos;s legal entity</Link>}>
        {rows.length ? <DataTable label="Money by business" columns={cols} rows={rows} rowKey={(r) => `${r.business}:${r.campus}:${r.entity}`} limit={rows.length} wide /> : <EmptyState>Nothing fell due, came in or was claimed in {MONTH(month)}.</EmptyState>}
      </Section>
      <Section title={one ? BUSINESSES[one].name : "Every line"} count={lines.length === 500 ? "500, the newest" : lines.length} label="Lines" aside={one ? <Link href={href(month, null)}>Every business</Link> : undefined}>
        {lines.length ? <PhoneList rows={Math.min(lines.length, PAGE)}><DataTable label="Fees and claims of the month" columns={lineCols} rows={lines} rowKey={(l) => l.id} limit={PAGE} more={{ page: Number(q.page) || 1, href: (p: number) => href(month, one, p) }} actions={(l) => <MoveLine line={l} campuses={places} entities={setup.entities} businesses={setup.businesses} />} actionsWidth="7.5rem" tableClass="words" wide /></PhoneList> : <EmptyState>No fee or claim in {MONTH(month)}.</EmptyState>}
      </Section>
      <Section title="Money received" count={reg.payments.length} label="Money received">
        {reg.payments.length ? <PhoneList rows={Math.min(reg.payments.length, PAGE)}><DataTable label="Money received" columns={moneyCols} rows={reg.payments.toReversed()} rowKey={(p) => p.id} limit={PAGE} more={turn("got")} wide /></PhoneList> : <EmptyState>No money came in from parents in {MONTH(month)}.</EmptyState>}
      </Section>
      <Section title="Where families stand" count={standing.length} label="Where families stand" why={`As on ${DAY(reg.at)}. A fee that is late and another paid in advance are both shown, never set off against each other.`}>
        {standing.length ? <PhoneList rows={Math.min(standing.length, PAGE)}><DataTable label="Where families stand" columns={familyCols} rows={standing} rowKey={(f) => f.id} limit={PAGE} more={turn("families")} wide /></PhoneList> : <EmptyState>No family owes a fee or has paid ahead.</EmptyState>}
      </Section>
    </Screen>
  );
}
