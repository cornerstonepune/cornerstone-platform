import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import type { Column } from "@/lib/ux-rules";
import { UploadForm } from "./form";
import { COLUMNS } from "./rows";
import { needRight } from "@/lib/rights";

const COLUMN_HELP: [string, string, string][] = [
  ["family", "Yes", "A parent's last name or full name, or a child's full name"],
  ["amount", "Yes", "25,000 (₹ and commas are fine)"],
  ["paid_on", "Yes", "DD-MM-YYYY, DD/MM/YYYY or YYYY-MM-DD; not after today"],
  ["child", "No", "A child's first name, when a family name matches two families"],
  ["mode", "No", "transfer, cheque or cash; blank is transfer"],
  ["reference", "No", "The transfer number; a cheque's or a cash receipt's number is needed"],
  ["bank", "No", "The bank, for a transfer or cheque"],
];
const columns: Column<string[]>[] = ["Column", "Needed", "What goes in it"].map((label, i) => ({ key: String(i), label, keep: true, value: (r: string[]) => r[i] }));

// Bulk payments (SO-fee-upload): a CSV of payments, every row checked, then the chosen rows saved. Office only.
export default async function UploadPage() {
  await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Fees" />;
  // the staff reach refuses first, in its own words (its tests name them); then the line's right (ADR 0198)
  await needRight("fees");
  return (
    <Screen stage="Fees" title="Upload payments" purpose="Upload a CSV of payments, see every row checked, then save the ones you choose.">
      <p className="mb-4">
        <Link href="/fees">← Fees 2027-28</Link>
      </p>
      <section aria-label="Step 1: the template" className="mb-6">
        <h2 className="mb-2 text-body">1. Get the template</h2>
        <p className="mb-2">
          <Link href="/fees/upload/template">Download template (.csv)</Link>: {COLUMNS.join(", ")}.
        </p>
        <DataTable label="Columns of the template" columns={columns} rows={COLUMN_HELP} rowKey={(r) => r[0]} more={{ page: 1, href: () => "/fees/upload" }} />
      </section>
      <section aria-label="Step 2: the file" className="mb-6">
        <h2 className="mb-2 text-body">2. Upload and check the file</h2>
        <UploadForm />
      </section>
    </Screen>
  );
}
