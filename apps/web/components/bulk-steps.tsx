// The two steps of every bulk upload (SO-bulk-upload, ADR 0220): 1. the template and what each column holds, 2. the file, checked and saved. Each
// upload's page draws its Screen, checks the right of its address first and hands its own server actions in; the columns are lib/bulk-kinds.ts.
import { BulkUpload } from "@/components/bulk-upload";
import { DataTable } from "@/components/data-table";
import Link from "@/components/link";
import { Section } from "@/components/section";
import type { BulkSpec, Help } from "@/lib/bulk-kinds";
import type { CheckState, SaveState } from "@/lib/bulk-send";
import type { Column } from "@/lib/ux-rules";

type Act<S> = (prev: S, form: FormData) => Promise<S>;
const EACH: Record<BulkSpec["kind"], string> = { stock: "item counted", catalogue: "item", expenses: "thing paid for", objectives: "objective", activities: "activity" };

// one line a column: its name and whether it must be filled are short and fixed, the words take the rest of the width
const HELP: Column<Help>[] = [
  { key: "column", width: "9rem", label: "Column", keep: true, value: (h) => h.column },
  { key: "needed", width: "7rem", label: "Must fill", keep: true, status: true, value: (h) => (h.needed ? "Yes" : "No") },
  { key: "words", label: "What goes in it", keep: true, value: (h) => h.words },
];

export function BulkSteps({ spec, here, check, save }: { spec: BulkSpec; here: string; check: Act<CheckState>; save: Act<SaveState> }) {
  return (
    <>
      <Section label="Step 1: the template" title="1. Get the template">
        <p className="mb-2">
          <Link href={`${here}/template`}>Download template (.csv)</Link>: two made-up rows to copy the shape from. One row for each {EACH[spec.kind]}.
        </p>
        <DataTable label="Columns of the template" columns={HELP} rows={spec.help} rowKey={(h) => h.column} wide more={{ page: 1, href: () => here }} />
      </Section>
      <Section label="Step 2: the file" title="2. Choose the file, check it, then save">
        <BulkUpload spec={spec} check={check} save={save} />
      </Section>
    </>
  );
}
