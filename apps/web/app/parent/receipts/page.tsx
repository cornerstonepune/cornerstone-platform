import { PrintButton } from "@/components/print-button";
import { ParentFrame, ParentHead } from "@/components/parent-frame";
import Link from "@/components/link";
import { Notice } from "@/components/parts";
import { Receipt } from "@/components/receipt";
import { sql } from "@/lib/db";
import { parentPage } from "@/lib/parent-session";
import { school } from "@/lib/queries-coordinator";
import { PaymentsTable, parentReceipts } from "./payments";
import { parentFamilyName } from "../data";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

// SO-receipt frame 3 (ADR 0165; one kit, ADR 0213 B4): the signed-in parent's own family's receipts, the list (the same table as the Fees
// tab's Payments) or one receipt to print or save. A number that is not theirs shows nothing of it.
export default async function ParentReceipts({ searchParams }: Props) {
  const me = await parentPage();
  const q = await searchParams;
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const no = first(q.r).trim().slice(0, 40);
  const [rows, children, familyName] = await Promise.all([
    parentReceipts(me.id, no || undefined),
    sql<{ first_name: string; last_name: string }[]>`select first_name, last_name from pii.parent_children(${me.id})`,
    parentFamilyName(me.id),
  ]);

  if (no) {
    const r = rows[0];
    if (!r) {
      return (
        <ParentFrame me={me} trail={[["Fees", "/parent/pay"], ["Receipts", "/parent/receipts"], ["Not found"]]}>
          <Notice tone="terracotta">This receipt is not one of yours.</Notice>
          <p className="mt-[var(--space-2)]">
            <Link href="/parent/receipts" className="underline">
              All receipts
            </Link>
          </p>
        </ParentFrame>
      );
    }
    const [t] = await sql<{ name: string }[]>`select name from tenant where id = ${school()}`;
    const family = familyName ? `the ${familyName} family` : "the family";
    return (
      <ParentFrame me={me} trail={[["Fees", "/parent/pay"], ["Receipts", "/parent/receipts"], [r.no]]}>
        <div className="mb-[var(--space-3)] flex flex-wrap items-center justify-end gap-[var(--space-2)]">
          <PrintButton label="Print or save" />
        </div>
        <Receipt r={{ ...r, school: t?.name ?? "", bank: null, from: [family], kids: children.map((c) => c.first_name) }} />
      </ParentFrame>
    );
  }

  return (
    <ParentFrame me={me} trail={[["Fees", "/parent/pay"], ["Receipts"]]}>
      <ParentHead title="Receipts" line="One receipt for each payment the school has recorded. Open one to print or save it." />
      {rows.length ? <PaymentsTable rows={rows} /> : <p className="text-[var(--ink-muted)]">No receipts yet. Each payment the school records gets one.</p>}
    </ParentFrame>
  );
}
