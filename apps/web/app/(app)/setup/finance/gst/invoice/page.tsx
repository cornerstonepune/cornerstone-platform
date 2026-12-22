import { notFound } from "next/navigation";
import { Screen } from "@/components/app-frame";
import { NotYours } from "@/components/not-yours";
import { PrintButton } from "@/components/print-button";
import { TaxInvoice } from "@/components/tax-invoice";
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import { mayFinance } from "../../data";
import { DAY, MONTH, aMonth } from "../../words";
import { gstOf } from "../data";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

// One tax invoice or credit note (SO-finance-gst, ADR 0287), alone, as it prints or saves as a PDF. A founder hands it over; nothing is sent from here.
export default async function InvoicePage({ searchParams }: Props) {
  await requireStaff();
  if (!(await requireRight("finance")) || !(await mayFinance())) return <NotYours what="An invoice" right />;
  const q = await searchParams;
  const month = aMonth(q.month);
  const i = month ? (await gstOf(month)).invoices.find((x) => x.id === q.id) : undefined;
  if (!i) notFound();
  return (
    <Screen stage="School setup" title={`${i.kind === "credit" ? "Credit note" : "Tax invoice"} · ${i.number}`} purpose="Founders only. Print it, or save it as a PDF." action={<PrintButton />}>
      <TaxInvoice
        i={{
          credit: i.kind === "credit", number: i.number, date: DAY(i.issued_on), entity: i.entity_name, address: i.entity_address, gstin: i.gstin, billTo: i.bill_to, child: i.child_name,
          what: i.what, month: MONTH(i.for_month), sac: i.sac, rate: i.rate, taxable: i.taxable, cgst: i.cgst, sgst: i.sgst, total: i.total,
          against: i.against ? `${i.against.number} of ${DAY(i.against.issued_on)}` : null, why: i.why, undone: i.undone,
        }}
      />
    </Screen>
  );
}
