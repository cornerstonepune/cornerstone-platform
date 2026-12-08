import { notFound } from "next/navigation";
import { Screen } from "@/components/app-frame";
import { NotYours } from "@/components/not-yours";
import { Receipt } from "@/components/receipt";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import { one } from "../data";
import { PrintButton } from "./print-button";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

// The one receipt, alone, for printing: on paper everything but the receipt is hidden, on A5 portrait.
export default async function PrintReceipt({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Receipts" />;
  const { r } = await searchParams;
  const rec = r ? await one(r, me.email) : null;
  if (!rec) notFound();
  return (
    <Screen stage="Fees" title="Print a receipt" purpose="The receipt alone, as it prints on A5." action={<PrintButton />} next={null}>
      <style>{"@page { size: A5 portrait; margin: 10mm; } @media print { body * { visibility: hidden; } [data-receipt], [data-receipt] * { visibility: visible; } [data-receipt] { position: absolute; inset: 0 auto auto 0; width: 148mm; box-shadow: none; } }"}</style>
      <div className="mx-auto w-full max-w-xl">
        <Receipt r={rec} />
      </div>
    </Screen>
  );
}
