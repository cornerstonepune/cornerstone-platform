import { notFound } from "next/navigation";
import { Screen } from "@/components/app-frame";
import { NotYours } from "@/components/not-yours";
import { Receipt } from "@/components/receipt";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import { one } from "../data";
import { PrintButton } from "./print-button";
import { needRight } from "@/lib/rights";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

// The one receipt, alone, for printing: on paper everything but the receipt is hidden, on A5 portrait.
export default async function PrintReceipt({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Receipts" />;
  // the staff reach refuses first, in its own words (its tests name them); then the line's right (ADR 0198)
  await needRight("receipts");
  const q = await searchParams;
  const r = Array.isArray(q.r) ? q.r[0] : q.r;
  const rec = r ? await one(r, me.email) : null;
  if (!rec) notFound();
  return (
    <Screen stage="Fees" title="Print a receipt" purpose="The receipt alone, as it prints on A5." action={<PrintButton />} next={null}>
      <div className="mx-auto w-full max-w-xl">
        <Receipt r={{ ...rec, link: undefined }} />
      </div>
    </Screen>
  );
}
