import { Screen } from "@/components/app-frame";
import { CueRow } from "@/components/cue";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { Fold } from "@/components/fold";
import { NotYours } from "@/components/not-yours";
import { Section } from "@/components/section";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip } from "@/components/status-chip";
import { ActionLink } from "@/components/ui/action";
import { requireStaff } from "@/lib/auth";
import { rs } from "@/lib/money-format";
import { requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { campuses } from "../books/data";
import { financeSetup, mayFinance } from "../data";
import { MonthNav } from "../month-nav";
import { shortNames } from "../profit/sheet-data";
import { BUSINESSES, DAY, MONTH, aMonth } from "../words";
import { SheetUpload } from "../upload";
import { billsOf, vendorsOf, type Bill, type Vendor } from "./data";
import { AddBill, CancelBill, EditVendor, PayBill } from "./editors";
import { uploadBills } from "./upload";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const GET = "inline-flex min-h-[var(--tap)] items-center text-[var(--action-soft-ink)]";
const STATE = { late: ["overdue", "Overdue"], unpaid: ["waiting", "To pay"], paid: ["done", "Paid"], cancelled: ["stopped", "Cancelled"] } as const;

// School setup › Finance › Bills and rent (SO-finance-bills, ADR 0285): what the school owes vendors and landlords: a month's bills with every unpaid
// one, each with the business and legal entity that bears it.
export default async function BillsPage({ searchParams }: Props) {
  await requireStaff();
  if (!(await requireRight("finance")) || !(await mayFinance())) return <NotYours what="Bills and rent" right />;
  const q = await searchParams;
  const { month, today, kinds, tds, bills } = await billsOf(aMonth(q.month));
  const [places, setup, vendors] = await Promise.all([campuses(), financeSetup(), vendorsOf()]);
  if (q.upload)
    return (
      <Screen stage="" title="Upload expenses" purpose="Founders only. Many bills at once, paid or still to pay. Leave out what staff paid and claimed: it is counted already.">
        <p className="m-0"><a href="/setup/finance/bills/template" download className={GET}>Download the template (.xlsx)</a> or use your own sheet: it needs a Vendor and an Amount column, and a date.</p>
        <SheetUpload
          action={uploadBills}
          heads={[{ label: "Vendor" }, { label: "What for", width: "13rem" }, { label: "Cost of, and paid", width: "13rem" }, { label: "Company", width: "12rem" }]}
          says={[
            { name: "business", label: "Business, where the file does not say", options: Object.entries(BUSINESSES).map(([id, b]) => ({ id, name: b.name })) },
            { name: "entity", label: "Company, where neither the file nor the business says", none: "Choose one", options: setup.entities },
          ]}
          asks={{ question: "What are these?", options: kinds.map((k) => ({ id: k, name: k })) }}
          noun={["bill", "bills"]}
          back={{ href: `/setup/finance/bills?month=${month}`, label: "Back to bills" }}
        />
      </Screen>
    );
  const choices = { month, today, kinds, campuses: places, entities: setup.entities, businesses: setup.businesses };
  const companies = shortNames(setup.entities);
  const live = bills.filter((b) => b.state !== "cancelled");
  const sum = (rows: Bill[]) => rs(rows.reduce((t, b) => t + b.amount, 0));
  const open = live.filter((b) => b.state !== "paid");
  const late = open.filter((b) => b.state === "late");

  const cols: Column<Bill>[] = [
    { key: "vendor", label: "Vendor", keep: true, line: true, value: (b) => b.vendor, cell: (b) => <CueRow cue={BUSINESSES[b.business].cue} title={b.vendor}>{[b.kind, b.bill_no, b.note].filter(Boolean).join(" · ")}</CueRow> },
    { key: "month", label: "Cost of", width: "6.5rem", value: (b) => b.for_month, cell: (b) => <span className="whitespace-nowrap">{MONTH(b.for_month)}</span> },
    { key: "entity", label: "Legal entity", width: "9.5rem", line: true, value: (b) => companies.find((e) => e.id === b.entity_id)?.name ?? b.entity },
    { key: "due", label: "Pay by", width: "7.5rem", keep: true, value: (b) => b.due_on, cell: (b) => <span className="whitespace-nowrap">{DAY(b.due_on)}</span> },
    { key: "amount", label: "Amount", width: "8rem", keep: true, num: true, lead: true, value: (b) => rs(b.amount) },
    { key: "state", label: "State", width: "7.5rem", keep: true, value: (b) => b.state, cell: (b) => <StatusChip state={STATE[b.state][0]} words={STATE[b.state][1]} compact /> },
    {
      key: "act", label: "", width: "19rem", keep: true, value: () => "",
      cell: (b) => (
        <div className="flex flex-wrap gap-[var(--space-2)]" data-bill={b.id}>
          {b.state === "late" || b.state === "unpaid" ? <PayBill bill={b} today={today} tds={tds.includes(b.entity_id)} /> : null}
          {b.state === "cancelled" ? b.cancelled_why : <AddBill like={b} {...choices} />}
          {b.state === "late" || b.state === "unpaid" ? <CancelBill bill={b} /> : null}
          {b.state === "paid" && b.paid_on ? `${DAY(b.paid_on)} · ${b.paid_ref}` : null}
        </div>
      ),
    },
  ];
  const vendorCols: Column<Vendor>[] = [
    { key: "no", label: "No.", width: "5rem", keep: true, value: (v) => `V${v.no}` },
    { key: "name", label: "Vendor", keep: true, line: true, lead: true, value: (v) => v.name },
    { key: "pan", label: "PAN", width: "9rem", value: (v) => v.pan ?? "" },
    { key: "gstin", label: "GSTIN", width: "13rem", value: (v) => v.gstin ?? "" },
    { key: "kind", label: "Usually for", width: "13rem", line: true, value: (v) => v.kind ?? "" },
    { key: "billed", label: "Billed this year", width: "10rem", num: true, keep: true, value: (v) => rs(v.billed) },
    { key: "tds", label: "TDS kept back", width: "9rem", num: true, value: (v) => (v.tds ? rs(v.tds) : "") },
    { key: "act", label: "", width: "7rem", keep: true, value: () => "", cell: (v) => <EditVendor vendor={v} kinds={kinds} /> },
  ];
  return (
    <Screen stage="" title={`Bills and rent · ${MONTH(month)}`} purpose="Founders only. What the school owes vendors and landlords. Unpaid bills stay here whichever month you open.">
      <MonthNav month={month} href={(m) => `/setup/finance/bills?month=${m}`}>
        <AddBill {...choices} vendors={vendors} /> <ActionLink kind="upload" href={`/setup/finance/bills?month=${month}&upload=1`}>Upload an Excel</ActionLink>
      </MonthNav>
      <StatTiles
        label="Bills"
        stats={[
          { id: "month", line: `Cost of ${MONTH(month)}`, value: sum(live.filter((b) => b.for_month === month)), icon: "receipts", tone: "quiet" },
          { id: "open", line: "To pay", value: sum(open), icon: "money", tone: open.length ? "wait" : "quiet" },
          { id: "late", line: "Past its day", value: sum(late), icon: "late", tone: late.length ? "act" : "quiet" },
        ]}
      />
      <Section title="Bills" count={bills.length} label="Bills">
        {bills.length ? <DataTable label="Bills and rent" columns={cols} rows={bills} rowKey={(b) => b.id} limit={bills.length} wide /> : <EmptyState>No bill for {MONTH(month)}, and none unpaid. Add the first one.</EmptyState>}
      </Section>
      {vendors.length ? (
        <Fold summary={`Vendors (${vendors.length})`}>
          <p className="mb-2 mt-0">A vendor is added by its first bill. The year is April to March, by the bill&apos;s date.</p>
          <DataTable label="Vendors" columns={vendorCols} rows={vendors} rowKey={(v) => v.id} limit={vendors.length} wide />
        </Fold>
      ) : null}
    </Screen>
  );
}
