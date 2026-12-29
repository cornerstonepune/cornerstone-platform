import { ColumnName } from "@/components/column-name";
import { Crumbs } from "@/components/crumbs";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import type { Column } from "@/lib/ux-rules";
import { UploadForm } from "./form";
import { needRight } from "@/lib/rights";

const COLUMN_HELP: [string, string, string][] = [
  ["family", "Yes", "The family's number (F12), a parent's last name or full name, or a child's full name"],
  ["amount", "Yes", "25,000 (₹ and commas are fine)"],
  ["paid_on", "Yes", "DD-MM-YYYY, DD/MM/YYYY or YYYY-MM-DD; not after today"],
  ["child", "No", "A child's first name, when a family name matches two families"],
  ["mode", "No", "transfer, cheque or cash; blank is transfer"],
  ["reference", "Yes", "The transfer's number (UTR), the cheque's or the cash receipt's"],
  ["bank", "No", "The bank, for a transfer or cheque"],
];
// the help is one line a row: the column's name and whether it is needed are short and fixed, the words take the rest of the width
const WIDTH = [undefined, "5.5rem", undefined];
const columns: Column<string[]>[] = ["Column", "Must fill", "What goes in it"].map((label, i) => ({ key: String(i), width: WIDTH[i], label, keep: true, status: i === 1, value: (r: string[]) => r[i], ...(i === 0 ? { cell: (r: string[]) => <ColumnName code={r[0]} /> } : {}) }));

// Bulk payments (SO-fee-upload): a CSV of payments, every row checked, then the chosen rows saved. Office only.
export default async function UploadPage() {
  await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Fees" />;
  // the staff reach refuses first, in its own words (its tests name them); then the line's right (ADR 0198)
  await needRight("fees");
  return (
    <Screen stage="" title="Upload payments" purpose="Upload a CSV of payments, see every row checked, then save the ones you choose." trail={<Crumbs parts={[{ label: "Fees", href: "/fees" }]} here="Upload payments" />}>
      <UploadForm
        help={
          <section aria-label="Step 1: the template" className="b-filestep-help">
            <h2>What the file holds</h2>
            <p>
              <Link href="/fees/upload/template">Download template (.csv)</Link>: one row a payment. Excel: Save As, then CSV.
            </p>
            <DataTable label="Columns of the template" columns={columns} rows={COLUMN_HELP} rowKey={(r) => r[0]} more={{ page: 1, href: () => "/fees/upload" }} />
          </section>
        }
      />
    </Screen>
  );
}
