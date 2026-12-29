// Every bulk upload (SO-bulk-upload, ADR 0220): the file, checked and saved, beside the template and what each column holds (18 Dec: side by side). Each
// upload's page draws its Screen, checks the right of its address first and hands its own server actions in; the columns are lib/bulk-kinds.ts.
import { BulkUpload } from "@/components/bulk-upload";
import { ColumnName } from "@/components/column-name";
import { DataTable } from "@/components/data-table";
import Link from "@/components/link";
import type { BulkSpec, Help } from "@/lib/bulk-kinds";
import type { CheckState, SaveState } from "@/lib/bulk-send";
import type { Column } from "@/lib/ux-rules";

type Act<S> = (prev: S, form: FormData) => Promise<S>;
const EACH: Record<BulkSpec["kind"], string> = { stock: "item counted", catalogue: "item", expenses: "thing paid for", objectives: "objective", activities: "activity" };

// one line a column: its name and whether it must be filled are short and fixed, the words take the rest of the width
const HELP: Column<Help>[] = [
  { key: "column", width: "8rem", label: "Column", keep: true, value: (h) => h.column, cell: (h) => <ColumnName code={h.column} /> },
  { key: "needed", width: "5.5rem", label: "Must fill", keep: true, status: true, value: (h) => (h.needed ? "Yes" : "No"), cell: (h) => <>{h.needed ? "Yes" : "No"}<span className="md:hidden">{h.needed ? ", must fill" : ", may be blank"}</span></> },
  { key: "words", label: "What goes in it", keep: true, line: true, bare: true, value: (h) => h.words },
];

export function BulkSteps({ spec, here, check, save }: { spec: BulkSpec; here: string; check: Act<CheckState>; save: Act<SaveState> }) {
  return (
    <BulkUpload
      spec={spec}
      check={check}
      save={save}
      help={
        <section aria-label="Step 1: the template" className="b-filestep-help">
          <h2>What the file holds</h2>
          <p>
            <Link href={`${here}/template`}>Download template (.csv)</Link>: two made-up rows to copy the shape from. One row for each {EACH[spec.kind]}.
          </p>
          <DataTable label="Columns of the template" columns={HELP} rows={spec.help} rowKey={(h) => h.column} more={{ page: 1, href: () => here }} />
        </section>
      }
    />
  );
}
