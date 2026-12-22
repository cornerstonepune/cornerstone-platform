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
import { rs, rupees } from "@/lib/money-format";
import { requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { mayFinance } from "../data";
import { MonthNav } from "../month-nav";
import { BUSINESSES, DAY, MONTH, aMonth } from "../words";
import { gstOf, type GstBusiness, type GstEntity, type Invoice, type Problem, type Waiting } from "./data";
import { BusinessRate, EntityInvoice, IssueInvoices, UndoInvoice } from "./editors";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const PROBLEM: Record<Problem, string> = { rate: "No rate yet", entity: "No address yet", discount: "Discount: ask CA", address: "Over ₹50,000: ask CA", early: "GST not started" };

// School setup › Finance › GST invoices (SO-finance-gst, ADR 0287): what waits for a tax invoice, what a month issued, and what an invoice says. While
// GST is off for every entity nothing waits. Nothing is sent to a parent from here.
export default async function GstPage({ searchParams }: Props) {
  await requireStaff();
  if (!(await requireRight("finance")) || !(await mayFinance())) return <NotYours what="GST invoices" right />;
  const { month, entities, businesses, waiting, left_out: leftOut, invoices } = await gstOf(aMonth((await searchParams).month));
  const net = (k: "taxable" | "cgst" | "sgst") => rupees(Math.round(invoices.reduce((t, i) => t + (i.kind === "invoice" ? i[k] : -i[k]), 0) * 100) / 100);
  const off = entities.every((e) => !e.gstin);
  const taxed = businesses.filter((b) => b.taxable);

  const waitCols: Column<Waiting>[] = [
    { key: "what", label: "Fee", keep: true, line: true, value: (r) => r.what, cell: (r) => <CueRow cue={BUSINESSES[r.business].cue} title={r.what}>{r.kind === "credit" ? "Credit note: the fee was reversed" : MONTH(r.for_month)}</CueRow> },
    { key: "family", label: "Family", width: "7rem", value: () => "", cell: (r) => <Link href={`/fees/${r.family_id}`}>Open<span className="sr-only"> the family&apos;s fees</span></Link> },
    { key: "total", label: "Amount", width: "8rem", keep: true, num: true, value: (r) => rs(r.total) },
    { key: "tax", label: "GST in it", width: "8rem", keep: true, num: true, value: (r) => (r.tax === null ? "" : rupees(r.tax)) },
    { key: "state", label: "State", width: "15rem", keep: true, value: (r) => r.problem ?? "ready", cell: (r) => <StatusChip state={r.problem ? "waiting" : "done"} words={r.problem ? PROBLEM[r.problem] : "Ready"} compact /> },
  ];
  const cols: Column<Invoice>[] = [
    { key: "number", label: "Number", width: "11rem", keep: true, value: (i) => i.number, cell: (i) => <Link href={`/setup/finance/gst/invoice?month=${month}&id=${i.id}`} className="whitespace-nowrap">{i.number}</Link> },
    { key: "date", label: "Date", width: "8rem", value: (i) => i.issued_on, cell: (i) => <span className="whitespace-nowrap">{DAY(i.issued_on)}</span> },
    { key: "to", label: "For", keep: true, line: true, value: (i) => i.what, cell: (i) => <CueRow cue={BUSINESSES[i.business].cue} title={i.what}>{[i.child_name ?? i.bill_to, MONTH(i.for_month)].join(" · ")}</CueRow> },
    { key: "entity", label: "Legal entity", width: "13rem", line: true, value: (i) => i.entity_name },
    { key: "tax", label: "GST", width: "7rem", keep: true, num: true, value: (i) => rupees(i.cgst + i.sgst) },
    { key: "total", label: "Total", width: "8rem", keep: true, num: true, lead: true, value: (i) => rupees(i.total) },
    {
      key: "act", label: "", width: "9rem", keep: true, value: () => "",
      cell: (i) => (i.kind === "credit" ? <StatusChip state="stopped" words="Credit note" compact /> : i.undone ? <StatusChip state="stopped" words="Undone" compact /> : <UndoInvoice invoice={i} />),
    },
  ];
  const entityCols: Column<GstEntity>[] = [
    { key: "name", label: "Legal entity", keep: true, line: true, value: (e) => e.name, cell: (e) => <CueRow cue="entity" title={e.name}>{e.address}</CueRow> },
    { key: "gst", label: "GST", width: "16rem", keep: true, value: (e) => e.gstin ?? "off", cell: (e) => <span className="inline-flex flex-wrap items-center gap-[var(--space-2)]"><StatusChip state={e.gstin ? "switchOn" : "switchOff"} compact />{e.gstin}</span> },
    { key: "prefix", label: "Numbers begin", width: "9rem", value: (e) => e.prefix ?? "" },
    { key: "edit", label: "", width: "7rem", keep: true, value: () => "", cell: (e) => <EntityInvoice entity={e} /> },
  ];
  const businessCols: Column<GstBusiness>[] = [
    { key: "name", label: "Business", keep: true, line: true, value: (b) => BUSINESSES[b.code].name, cell: (b) => <CueRow cue={BUSINESSES[b.code].cue} title={BUSINESSES[b.code].name} /> },
    { key: "sac", label: "Service code (SAC)", width: "12rem", keep: true, value: (b) => b.sac ?? "", cell: (b) => b.sac ?? <StatusChip state="waiting" words="not said yet" compact /> },
    { key: "rate", label: "Rate", width: "7rem", keep: true, num: true, value: (b) => (b.rate === null ? "" : `${b.rate}%`) },
    { key: "edit", label: "", width: "7rem", keep: true, value: () => "", cell: (b) => <BusinessRate row={b} /> },
  ];

  return (
    <Screen stage="School setup" title={`GST invoices · ${MONTH(month)}`} purpose="Founders only. Tax invoices for fees with GST in them. The tax is inside the fee, so parents pay the same.">
      <MonthNav month={month} href={(m) => `/setup/finance/gst?month=${m}`} />
      <StatTiles
        label="The month's invoices"
        stats={[
          { id: "waiting", line: "Waiting for an invoice", n: waiting.length, icon: "to-confirm", tone: waiting.length ? "wait" : "quiet" },
          ...(leftOut ? [{ id: "left", line: "Taxable, but their entity has no GST", n: leftOut, icon: "late" as const, tone: "act" as const }] : []),
          { id: "taxable", line: "Issued, before tax", value: net("taxable"), icon: "receipts", tone: "quiet" },
          { id: "cgst", line: "CGST", value: net("cgst"), icon: "money", tone: "quiet" },
          { id: "sgst", line: "SGST", value: net("sgst"), icon: "money", tone: "quiet" },
        ]}
      />
      {entities.map((e) => {
        const mine = waiting.filter((r) => r.entity_id === e.id);
        const ready = mine.filter((r) => !r.problem);
        return mine.length ? (
          <Section key={e.id} title={`Waiting · ${e.name}`} count={mine.length} label={`Waiting for ${e.name}`} why={`Fees up to ${MONTH(month)}. The rule is an invoice within 30 days of the service.`} aside={ready.length ? <IssueInvoices entity={e} month={month} ready={ready} /> : undefined}>
            <DataTable label={`Waiting for ${e.name}`} columns={waitCols} rows={mine} rowKey={(r) => `${r.kind}:${r.charge_id}`} limit={mine.length} wide />
          </Section>
        ) : null;
      })}
      <Section title="Issued" count={invoices.length} label="Issued">
        {invoices.length ? (
          <DataTable label="Invoices and credit notes" columns={cols} rows={invoices} rowKey={(i) => i.id} limit={invoices.length} wide />
        ) : (
          <EmptyState>{off ? <>GST is off for every legal entity, so no fee needs an invoice. <Link href="/setup/finance">Finance setup</Link> turns it on.</> : `No invoice was issued in ${MONTH(month)}.`}</EmptyState>
        )}
      </Section>
      <Section title="On each invoice" count={entities.length} label="On each invoice">
        <DataTable label="What each entity's invoice says" columns={entityCols} rows={entities} rowKey={(e) => e.id} limit={entities.length} wide />
      </Section>
      <Section title="Codes and rates" count={taxed.length} why="As your accountant gives them." label="Codes and rates">
        {taxed.length ? <DataTable label="GST code and rate of each business" columns={businessCols} rows={taxed} rowKey={(b) => b.code} limit={taxed.length} wide /> : <EmptyState>No business is marked taxable. <Link href="/setup/finance">Finance setup</Link> says which are.</EmptyState>}
      </Section>
    </Screen>
  );
}
