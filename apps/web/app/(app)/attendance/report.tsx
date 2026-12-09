"use client";

// "Load attendance report" (ADR 0190 item 3): opens a form that takes the school's .xlsx export. "Check the file" is a dry run: what a load would
// do, the rows it would not load by number and reason (never a name), and nothing written. "Load N rows" then loads exactly that, from the file
// that was checked, kept by the page (React resets the form after a check, so the box is empty by then).
import { startTransition, useActionState, useState } from "react";
import { DataTable } from "@/components/data-table";
import { Notice } from "@/components/parts";
import { Button } from "@/components/ui/button";
import type { Column } from "@/lib/ux-rules";
import { checkReport, loadReport, type DryRun } from "./import-actions";

type Skipped = DryRun["skipped"][number];
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;
const SKIPPED: Column<Skipped>[] = [
  { key: "row", label: "Row", keep: true, value: (r) => `Row ${r.row}` },
  { key: "program", label: "Program", value: (r) => r.program },
  { key: "why", label: "Why not", keep: true, value: (r) => r.why },
];

export function LoadReport() {
  const [open, setOpen] = useState(false);
  const [checked, check, checking] = useActionState(checkReport, null);
  const [loaded, load, loading] = useActionState(loadReport, null);
  const [changedAt, setChangedAt] = useState<typeof checked>(null);
  const [kept, setKept] = useState<File | null>(null);
  if (!open)
    return (
      <Button type="button" variant="outline" icon="upload" onClick={() => setOpen(true)}>
        Load attendance report
      </Button>
    );
  // A new file chosen after a check voids that check: "Load N rows" only ever loads the file that was checked.
  const dry = checked && checked !== changedAt ? checked.result : undefined;
  const sendKept = () => {
    if (!kept) return;
    const data = new FormData();
    data.set("file", kept);
    startTransition(() => load(data));
  };
  const done = loaded?.result && loaded.id !== checked?.id ? loaded.result : null;
  return (
    <form action={check} className="grid w-full gap-[var(--space-2)]" aria-label="Load attendance report">
      <div className="flex flex-wrap items-end gap-[var(--space-2)]">
        <label className="grid gap-[var(--space-0)]">
          The school&apos;s attendance export (.xlsx)
          <input type="file" name="file" accept=".xlsx" className="input" onChange={(e) => {
              setChangedAt(checked);
              setKept(e.currentTarget.files?.[0] ?? null);
            }}
          />
        </label>
        {kept ? <span>Checked: {kept.name}</span> : null}
        <Button type="submit" variant="outline" disabled={checking || loading}>
          {checking ? "Checking…" : "Check the file"}
        </Button>
        <Button type="button" variant="outline" onClick={() => setOpen(false)}>
          Close
        </Button>
      </div>
      {checked?.notice ? (
        <Notice tone="terracotta" alert>
          {checked.notice}
        </Notice>
      ) : null}
      {dry ? (
        <section aria-label="What this file would load" className="grid gap-[var(--space-2)]">
          <h2>What this file would load</h2>
          <p>
            <strong>{plural(dry.rows, "row", "rows")}</strong> in the file: {dry.loaded.toLocaleString("en-IN")} would load, for {plural(dry.children, "child", "children")}
            {dry.first_day ? `, from ${dry.first_day} to ${dry.last_day}` : ""}. {dry.care_rows ? `${plural(dry.care_rows, "row is", "rows are")} daycare, kept apart from the class days. ` : ""}
            {dry.not_loaded ? `${plural(dry.not_loaded, "row is", "rows are")} not loaded.` : "Every row would load."}
          </p>
          <p>{Object.entries(dry.programs).map(([p, n]) => `${p} ${n.toLocaleString("en-IN")}`).join(" · ")}</p>
          {dry.skipped.length ? <DataTable label="Rows not loaded" columns={SKIPPED} rows={dry.skipped} rowKey={(r) => String(r.row)} limit={dry.skipped.length} more={{ page: 1, href: () => "#" }} /> : null}
          {done ? null : (
            <p>
              <Button type="button" onClick={sendKept} disabled={loading || !dry.loaded || !kept}>
                {loading ? "Loading…" : `Load ${dry.loaded.toLocaleString("en-IN")} ${dry.loaded === 1 ? "row" : "rows"}`}
              </Button>
            </p>
          )}
          {loaded?.notice ? (
            <Notice tone="terracotta" alert>
              {loaded.notice}
            </Notice>
          ) : null}
          {done ? <Notice tone="neem">{`Loaded ${plural(done.loaded, "row", "rows")} for ${plural(done.children, "child", "children")}. ${done.not_loaded ? `${plural(done.not_loaded, "row was", "rows were")} not loaded.` : ""}`}</Notice> : null}
        </section>
      ) : null}
    </form>
  );
}
