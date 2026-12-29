"use client";

import { useActionState, useState, type ReactNode } from "react";
import { FileDrop } from "@/components/drop-zone";
import { DataTable } from "@/components/data-table";
import Link from "@/components/link";
import { Notice } from "@/components/parts";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip, type State } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/ui/action";
import { rupees } from "@/lib/money-format";
import type { Column } from "@/lib/ux-rules";
import { checkFile, savePayments, type SaveState } from "./actions";
import { csvCell, keyOf, twins, type Checked, type Kind } from "./rows";

const CHIP: Record<Kind, State> = { ready: "ready", pick: "pickFamily", already: "alreadyRecorded", no: "cantSave" };
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
const cents = (rows: Checked[]) => rows.reduce((s, r) => s + Math.round(Number(r.amount) * 100), 0) / 100;

export function UploadForm({ help }: { help?: ReactNode }) {
  const [checked, check, checking] = useActionState(checkFile, null);
  // The save notice belongs to the check it was made for: a new check clears it.
  const [saved, save, saving] = useActionState(async (prev: (SaveState & { of?: string }) | null, form: FormData) => ({ ...(await savePayments(prev, form)), of: String(form.get("check")) }), null);
  if (saved?.saved)
    return (
      <p role="status">
        {saved.saved.k === 1 ? "1 payment saved" : `${saved.saved.k} payments saved`}, {saved.saved.total}. <Link href="/fees">Back to fees</Link>
      </p>
    );
  return (
    <>
      <div className="b-filestep">
        <section aria-label="Step 2: the file" className="b-filestep-help">
          <h2>Upload and check the file</h2>
          <form action={check}>
            <FileDrop name="file" label="Payments file (.csv)" hint="Every row is checked first; nothing is saved until you choose.">
              <ActionButton kind="check" primary disabled={checking}>
                Check the file
              </ActionButton>
            </FileDrop>
          </form>
        </section>
        {help}
      </div>
      {checked?.notice ? <Notice tone="terracotta" alert>{checked.notice}</Notice> : null}
      {saved?.notice && saved.of === checked?.id ? <Notice tone="terracotta" alert>{saved.notice}</Notice> : null}
      {checked?.rows ? <Preview key={checked.id} id={checked.id} rows={checked.rows} recorded={checked.recorded ?? []} taken={checked.taken ?? []} save={save} saving={saving} /> : null}
    </>
  );
}

function Preview({ id, rows, recorded, taken, save, saving }: { id: string; rows: Checked[]; recorded: string[]; taken: string[]; save: (form: FormData) => void; saving: boolean }) {
  const [pick, setPick] = useState<Record<number, string>>({});
  const [again, setAgain] = useState<Record<number, boolean>>({});
  const [show, setShow] = useState<"all" | Kind | "asked">("all");
  // A picked family gets the same repeat check as a one-family row: against the payments recorded and every earlier row.
  const old = new Set(recorded);
  const earlier = new Set<string>();
  const repeats = new Set<number>();
  for (const r of rows) {
    const to = r.kind === "pick" ? pick[r.row] : r.options.length === 1 ? r.options[0].id : "";
    if (!to || !r.amount) continue;
    const key = keyOf(to, { amount: r.amount, paidOn: r.paidOn!, reference: r.cells.reference });
    if ((r.kind === "pick" || r.kind === "ready") && (old.has(key) || earlier.has(key))) repeats.add(r.row);
    earlier.add(key);
  }
  const goesTo = (r: Checked) => (r.kind === "pick" ? pick[r.row] ?? "" : r.options[0]?.id ?? "");
  // a bank reference that is another family's asks too: one transfer may have paid both (ADR 0304)
  const twin = twins(rows.filter((r) => r.kind !== "no").map((r) => ({ row: r.row, to: goesTo(r), route: r.route, reference: r.cells.reference })), new Set(taken));
  for (const n of twin) repeats.add(n);
  const go = rows.filter((r) => ((r.kind === "ready" || (r.kind === "pick" && pick[r.row])) && (!repeats.has(r.row) || again[r.row])) || (r.kind === "already" && again[r.row]));
  const k = go.length;
  const sendable = JSON.stringify(go.map((r) => ({ ...r.cells, row: r.row, to: goesTo(r), again: r.kind === "already" || repeats.has(r.row) })));
  // A ready row that repeats an earlier picked row is saved only when ticked: it counts under "Need your choice", as the Save button does.
  const asks = (r: Checked) => r.kind === "pick" || r.kind === "already" || repeats.has(r.row);
  const ready = rows.filter((r) => r.kind === "ready" && !asks(r));
  const asked = rows.filter(asks).length;
  const no = rows.filter((r) => r.kind === "no");
  const sentence = `${ready.length} of ${rows.length} rows are ready, ${rupees(cents(ready))}.${asked ? ` ${asked} need your choice.` : ""}${no.length ? ` ${no.length} can't be saved.` : ""}`;
  const failed = `family,amount,paid_on,child,mode,reference,bank,why\n${no.map((r) => [r.cells.family, r.cells.amount, r.cells.paid_on, r.cells.child, r.cells.mode, r.cells.reference, r.cells.bank, r.why].map((c) => csvCell(c ?? "")).join(",")).join("\n")}\n`;

  const shown = rows.filter((r) => show === "all" || (show === "asked" ? asks(r) : show === "ready" ? ready.includes(r) : r.kind === show));

  const columns: Column<Checked>[] = [
    { key: "row", width: "4rem", label: "Row", keep: true, num: true, value: (r) => r.row },
    { key: "file", width: "14rem", label: "In the file", keep: true, value: (r) => [r.cells.family, r.cells.child].filter(Boolean).join(" · ") },
    { key: "amount", width: "7rem", label: "Amount", keep: true, num: true, value: (r) => r.cells.amount },
    { key: "on", width: "8rem", label: "Paid on", keep: true, value: (r) => r.cells.paid_on },
    { key: "mode", width: "14rem", label: "Mode · reference", keep: true, value: (r) => [r.cells.mode, r.cells.reference].filter(Boolean).join(" · ") },
    {
      key: "check",
      width: "16rem",
      label: "Check",
      keep: true,
      value: (r) => r.kind,
      cell: (r) => (
        <>
          <StatusChip state={repeats.has(r.row) ? "alreadyRecorded" : CHIP[r.kind]} />
          {r.why ? <span className={`block ${MUTED}`}>{r.why}</span> : null}
          {repeats.has(r.row) && r.kind !== "already" ? <span className={`block ${MUTED}`}>{twin.has(r.row) ? "This bank reference is already another family's. Save it only if one transfer paid both" : "Same amount, date and reference as a payment already recorded or an earlier row"}</span> : null}
          {r.kind === "already" || repeats.has(r.row) ? (
            <label className="flex items-center gap-1">
              <input type="checkbox" className="h-[var(--space-5)] w-[var(--space-5)]" checked={again[r.row] ?? false} onChange={(e) => setAgain({ ...again, [r.row]: e.target.checked })} />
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
      <input type="hidden" name="check" value={id} />
      <p className="mb-2">
        <strong>{sentence}</strong>
      </p>
      <StatTiles
        label="The file at a glance"
        stats={[
          { n: rows.length, line: "Rows in the file", icon: "table" },
          { line: `Ready to save · ${ready.length} ${ready.length === 1 ? "row" : "rows"}`, tone: "ok", value: rupees(cents(ready)) },
          { n: asked, line: "Need your choice", tone: "wait" },
          { n: no.length, line: "Can't be saved", tone: "act" },
        ]}
      />
      <div role="group" aria-label="Show rows" className="my-2 flex flex-wrap gap-2">
        {(
          [
            ["all", "All rows", rows.length],
            ["ready", "Ready to save", ready.length],
            ["asked", "Need your choice", asked],
            ["no", "Can't be saved", no.length],
          ] as const
        ).map(([key, name, n]) => (
          <Button key={key} type="button" size="sm" variant={show === key ? "default" : "outline"} aria-pressed={show === key} onClick={() => setShow(key)}>
            {`${name} (${n})`}
          </Button>
        ))}
      </div>
      {no.length ? (
        <p className={`${MUTED} my-2`}>
          <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(failed)}`} download="rows-not-saved.csv">
            Rows that can&apos;t be saved: download them as .csv
          </a>
        </p>
      ) : null}
      <section aria-label="Rows in the file" className="my-4">
        <DataTable label="Rows" columns={columns} rows={shown} rowKey={(r) => String(r.row)} limit={Math.max(1, shown.length)} more={{ page: 1, href: () => "/fees/upload" }} />
      </section>
      <ActionButton kind="pay" primary disabled={k === 0 || saving}>
        {`Save ${k} ${k === 1 ? "payment" : "payments"} · ${rupees(cents(go))}`}
      </ActionButton>
    </form>
  );
}
