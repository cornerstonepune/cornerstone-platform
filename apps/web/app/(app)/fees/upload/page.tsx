import { Crumbs } from "@/components/crumbs";
import { Section } from "@/components/section";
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
// the help is one line a row: the column's name and whether it is needed are short and fixed, the words take the rest of the width
const WIDTH = ["9rem", "6rem", undefined];
const columns: Column<string[]>[] = ["Column", "Needed", "What goes in it"].map((label, i) => ({ key: String(i), width: WIDTH[i], label, keep: true, status: i === 1, value: (r: string[]) => r[i] }));

// Bulk payments (SO-fee-upload): a CSV of payments, every row checked, then the chosen rows saved. Office only.
export default async function UploadPage() {
  await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Fees" />;
  // the staff reach refuses first, in its own words (its tests name them); then the line's right (ADR 0198)
  await needRight("fees");
  return (
    <Screen stage="Fees" title="Upload payments" purpose="Upload a CSV of payments, see every row checked, then save the ones you choose." trail={<Crumbs parts={[{ label: "Fees", href: "/fees" }]} here="Upload payments" />}>
      <Section label="Step 1: the template" title="1. Get the template">
        <p className="mb-2">
          <Link href="/fees/upload/template">Download template (.csv)</Link>: {COLUMNS.join(", ")}.
        </p>
        <DataTable label="Columns of the template" columns={columns} rows={COLUMN_HELP} rowKey={(r) => r[0]} wide more={{ page: 1, href: () => "/fees/upload" }} />
      </Section>
      <Section label="Step 2: the file" title="2. Upload and check the file">
        <UploadForm />
      </Section>
    </Screen>
  );
}
