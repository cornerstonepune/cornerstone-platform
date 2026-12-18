"use client";

// The upload form every bulk upload shares (SO-bulk-upload, ADR 0220): choose the file, see every row checked, then save the rows that are ready
// and the ones the person chose. The engine judges each row (lib/bulk-send.ts); this only shows the verdicts and sends back what was kept.
import { useActionState, useState, type ReactNode } from "react";
import { FileDrop } from "@/components/drop-zone";
import { CategoryPick, pickOf, type Pick } from "@/components/bulk-category";
import { DataTable } from "@/components/data-table";
import Link from "@/components/link";
import { Notice } from "@/components/parts";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip, type State } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/ui/action";
import type { BulkSpec } from "@/lib/bulk-kinds";
import type { CheckState, RowKind, SaveState, Verdict } from "@/lib/bulk-send";
import { toCsv } from "@/lib/csv";
import type { Column } from "@/lib/ux-rules";

type Act<S> = (prev: S, form: FormData) => Promise<S>;
const CHIP: Record<RowKind, State> = { ready: "ready", choice: "pickFamily", already: "alreadyRecorded", no: "cantSave" };
const CHIP_WORDS: Partial<Record<RowKind, string>> = { choice: "Pick one" };
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
const n = (k: number, [one, many]: [string, string]) => `${k} ${k === 1 ? one : many}`;

export function BulkUpload({ spec, check, save, help }: { spec: BulkSpec; check: Act<CheckState>; save: Act<SaveState>; help?: ReactNode }) {
  const [checked, checkAct, checking] = useActionState(check, null);
  // a save notice belongs to the check it was made for: a new check clears it
  const [saved, saveAct, saving] = useActionState(async (prev: (SaveState & { of?: string }) | null, form: FormData) => ({ ...(await save(prev, form)), of: String(form.get("check")) }), null);
  if (saved?.saved)
    return (
      <p role="status">
        Saved: {n(saved.saved, spec.done)}. <Link href={spec.back.href}>Back to {spec.back.label}</Link>
      </p>
    );
  return (
    <>
      <div className="b-filestep">
        <section aria-label="Step 2: the file" className="b-filestep-help">
          <h2>Choose the file, check it, then save</h2>
          <form action={checkAct}>
            <FileDrop name="file" label={spec.file} hint="Excel: Save As, then CSV. Up to 500 rows.">
              <ActionButton kind="check" primary disabled={checking}>
                Check the file
              </ActionButton>
            </FileDrop>
          </form>
        </section>
        {help}
      </div>
      {checked?.notice ? (
        <Notice tone="terracotta" alert>
          {checked.notice}
        </Notice>
      ) : null}
      {saved?.notice && saved.of === checked?.id ? (
        <Notice tone="terracotta" alert>
          {saved.notice}
        </Notice>
      ) : null}
      {checked?.rows ? <Preview key={checked.id} id={checked.id} spec={spec} rows={checked.rows} save={saveAct} saving={saving} /> : null}
    </>
  );
}

function Preview({ id, spec, rows, save, saving }: { id: string; spec: BulkSpec; rows: Verdict[]; save: (form: FormData) => void; saving: boolean }) {
  const [anyway, setAnyway] = useState<Record<number, boolean>>({});
  const [picks, setPicks] = useState<Record<number, Pick>>({});
  const [show, setShow] = useState<"all" | "ready" | "asked" | "no">("all");
  const ready = rows.filter((r) => r.kind === "ready");
  const asked = rows.filter((r) => r.kind === "choice" || r.kind === "already");
  const no = rows.filter((r) => r.kind === "no");
  // a row that offers categories (expenses) goes only with one chosen, and always sends it: the save never guesses again
  const picked = (r: Verdict) => !r.options || Boolean(pickOf(r, picks).category);
  const go = rows.filter((r) => picked(r) && (r.kind === "ready" || (r.kind === "choice" && Boolean(r.options)) || (r.kind === "already" && anyway[r.row])));
  const choiceOf = (r: Verdict) => ({ ...(r.options ? pickOf(r, picks) : {}), ...(r.kind === "already" ? { anyway: true } : {}) });
  const sendable = JSON.stringify(go.map((r) => ({ row: r.row, cells: r.cells, choice: choiceOf(r) })));
  const sorts = rows.some((r) => r.options);
  const columns = spec.help.map((h) => h.column);
  const failed = toCsv([...columns, "why"], no.map((r) => ({ ...r.cells, why: r.why ?? "" })));
  const sentence = `${ready.length} of ${rows.length} rows are ready.${asked.length ? ` ${asked.length} need your choice.` : ""}${no.length ? ` ${no.length} can't be saved.` : ""}`;
  const shown = rows.filter((r) => show === "all" || (show === "asked" ? asked.includes(r) : r.kind === show));
  const table: Column<Verdict>[] = [
    { key: "row", width: "4rem", label: "Row", keep: true, num: true, value: (r) => r.row },
    { key: "file", width: "18rem", label: "In the file", keep: true, value: (r) => columns.map((c) => r.cells[c]).filter(Boolean).join(" · ") },
    {
      key: "check",
      width: "18rem",
      label: "Check",
      keep: true,
      value: (r) => r.kind,
      cell: (r) => (
        <>
          <StatusChip state={CHIP[r.kind]} words={CHIP_WORDS[r.kind]} />
          {r.why ? <span className={`block ${MUTED}`}>{r.why}</span> : null}
          {r.kind === "already" ? (
            <label className="flex items-center gap-1">
              <input type="checkbox" className="h-[var(--space-5)] w-[var(--space-5)]" checked={anyway[r.row] ?? false} onChange={(e) => setAnyway({ ...anyway, [r.row]: e.target.checked })} />
              Load anyway
            </label>
          ) : null}
        </>
      ),
    },
    { key: "goes", label: "What it will do", keep: true, value: (r) => r.goes ?? "" },
  ];
  if (sorts)
    table.splice(3, 0, {
      key: "category",
      width: "16rem",
      label: "Category",
      keep: true,
      value: (r) => pickOf(r, picks).category,
      cell: (r) => (r.options && r.kind !== "no" ? <CategoryPick r={r} pick={pickOf(r, picks)} set={(p) => setPicks({ ...picks, [r.row]: p })} /> : null),
    });
  return (
    <form action={save}>
      <input type="hidden" name="rows" value={sendable} />
      <input type="hidden" name="check" value={id} />
      <p className="mb-2">
        <strong>{sentence}</strong>
      </p>
      <StatTiles
        label="The file at a glance"
        stats={[
          { n: rows.length, line: "Rows in the file", icon: "table" },
          { n: ready.length, line: "Ready to save", tone: "ok" },
          { n: asked.length, line: "Need your choice", tone: "wait" },
          { n: no.length, line: "Can't be saved", tone: "act" },
        ]}
      />
      <div role="group" aria-label="Show rows" className="my-2 flex flex-wrap gap-2">
        {(
          [
            ["all", "All rows", rows.length],
            ["ready", "Ready to save", ready.length],
            ["asked", "Need your choice", asked.length],
            ["no", "Can't be saved", no.length],
          ] as const
        ).map(([key, name, k]) => (
          <Button key={key} type="button" size="sm" variant={show === key ? "default" : "outline"} aria-pressed={show === key} onClick={() => setShow(key)}>
            {`${name} (${k})`}
          </Button>
        ))}
      </div>
      {no.length ? (
        <p className={`${MUTED} my-2`}>
          Rows that can&apos;t be saved stay out.{" "}
          <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(failed)}`} download="rows-not-saved.csv">
            Download them as .csv
          </a>{" "}
          to fix and upload again.
        </p>
      ) : null}
      <section aria-label="Rows in the file" className="my-4">
        <DataTable label="Rows" columns={table} rows={shown} rowKey={(r) => String(r.row)} limit={Math.max(1, shown.length)} more={{ page: 1, href: () => spec.back.href }} />
      </section>
      <p className={`${MUTED} mb-2`}>Nothing is saved until you press Save.</p>
      <ActionButton kind="upload" primary disabled={go.length === 0 || saving}>
        {`Save ${go.length} ${go.length === 1 ? "row" : "rows"}`}
      </ActionButton>
    </form>
  );
}
