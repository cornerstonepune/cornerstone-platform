"use client";

import { useActionState, useState } from "react";
import { DataTable } from "@/components/data-table";
import Link from "@/components/link";
import { Notice } from "@/components/parts";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip, type State } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { rupees } from "@/lib/money-format";
import type { Column } from "@/lib/ux-rules";
import { checkFile, savePayments } from "./actions";
import type { Checked, Kind } from "./rows";

const CHIP: Record<Kind, State> = { ready: "ready", pick: "pickFamily", already: "alreadyRecorded", no: "cantSave" };
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
const cents = (rows: Checked[]) => rows.reduce((s, r) => s + Math.round(Number(r.amount) * 100), 0) / 100;
const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;

export function UploadForm() {
  const [checked, check, checking] = useActionState(checkFile, null);
  const [saved, save, saving] = useActionState(savePayments, null);
  if (saved?.saved)
    return (
      <p role="status">
        {saved.saved.k === 1 ? "1 payment saved" : `${saved.saved.k} payments saved`}, {saved.saved.total}. <Link href="/fees">Back to fees</Link>
      </p>
    );
  return (
    <>
      <form action={check} className="mb-4 flex flex-wrap items-end gap-2">
        <label className="grid gap-1">
          Payments file (.csv)
          <input type="file" name="file" accept=".csv" className="b-field" />
        </label>
        <Button type="submit" variant="outline" icon="upload" disabled={checking}>
          Check the file
        </Button>
      </form>
      {checked?.notice ? <Notice tone="terracotta" alert>{checked.notice}</Notice> : null}
      {saved?.notice ? <Notice tone="terracotta" alert>{saved.notice}</Notice> : null}
      {checked?.rows ? <Preview key={checked.id} rows={checked.rows} save={save} saving={saving} /> : null}
    </>
  );
}

function Preview({ rows, save, saving }: { rows: Checked[]; save: (form: FormData) => void; saving: boolean }) {
  const [pick, setPick] = useState<Record<number, string>>({});
  const [again, setAgain] = useState<Record<number, boolean>>({});
  const kind = (k: Kind) => rows.filter((r) => r.kind === k);
  const go = rows.filter((r) => r.kind === "ready" || (r.kind === "pick" && pick[r.row]) || (r.kind === "already" && again[r.row]));
  const k = go.length;
  const sendable = JSON.stringify(go.map((r) => ({ ...r.cells, row: r.row, to: r.kind === "pick" ? pick[r.row] : r.options[0].id, again: r.kind === "already" })));
  const ready = kind("ready");
  const asked = kind("pick").length + kind("already").length;
  const no = kind("no");
  const sentence = `${ready.length} of ${rows.length} rows are ready, ${rupees(cents(ready))}.${asked ? ` ${asked} need your choice.` : ""}${no.length ? ` ${no.length} can't be saved.` : ""}`;
  const failed = `family,amount,paid_on,child,mode,reference,bank,why\n${no.map((r) => [r.cells.family, r.cells.amount, r.cells.paid_on, r.cells.child, r.cells.mode, r.cells.reference, r.cells.bank, r.why].map((c) => quote(c ?? "")).join(",")).join("\n")}\n`;

  const columns: Column<Checked>[] = [
    { key: "row", label: "Row", keep: true, num: true, value: (r) => r.row },
    { key: "file", label: "In the file", keep: true, value: (r) => [r.cells.family, r.cells.child].filter(Boolean).join(" · ") },
    { key: "amount", label: "Amount", keep: true, value: (r) => r.cells.amount },
    { key: "on", label: "Paid on", keep: true, value: (r) => r.cells.paid_on },
    { key: "mode", label: "Mode · reference", keep: true, value: (r) => [r.cells.mode, r.cells.reference].filter(Boolean).join(" · ") },
    {
      key: "check",
      label: "Check",
      keep: true,
      value: (r) => r.kind,
      cell: (r) => (
        <>
          <StatusChip state={CHIP[r.kind]} />
          {r.why ? <span className={`block ${MUTED}`}>{r.why}</span> : null}
          {r.kind === "already" ? (
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={again[r.row] ?? false} onChange={(e) => setAgain({ ...again, [r.row]: e.target.checked })} />
              Save anyway
            </label>
          ) : null}
        </>
      ),
    },
    {
      key: "goes",
      label: "Goes to",
      keep: true,
      value: (r) => r.goes,
      cell: (r) =>
        r.kind === "pick" ? (
          <select aria-label={`Pick the family for row ${r.row}`} value={pick[r.row] ?? ""} onChange={(e) => setPick({ ...pick, [r.row]: e.target.value })} className="b-field">
            <option value="">Pick the family…</option>
            {r.options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        ) : (
          r.goes
        ),
    },
  ];

  return (
    <form action={save}>
      <input type="hidden" name="rows" value={sendable} />
      <p className="mb-2">
        <strong>{sentence}</strong>
      </p>
      <StatTiles
        label="The file at a glance"
        stats={[
          { n: rows.length, line: "Rows in the file", icon: "table" },
          { n: ready.length, line: "Ready to save", tone: "ok", value: rupees(cents(ready)) },
          { n: asked, line: "Need your choice", tone: "wait" },
          { n: no.length, line: "Can't be saved", tone: "act" },
        ]}
      />
      {no.length ? (
        <p className={`${MUTED} my-2`}>
          <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(failed)}`} download="rows-not-saved.csv">
            Rows that can&apos;t be saved: download them as .csv
          </a>
        </p>
      ) : null}
      <section aria-label="Rows in the file" className="my-4">
        <DataTable label="Rows" columns={columns} rows={rows} rowKey={(r) => String(r.row)} limit={Math.max(1, rows.length)} more={{ page: 1, href: () => "/fees/upload" }} />
      </section>
      <Button type="submit" icon="confirm" disabled={k === 0 || saving}>
        {`Save ${k} ${k === 1 ? "payment" : "payments"} · ${rupees(cents(go))}`}
      </Button>
    </form>
  );
}
