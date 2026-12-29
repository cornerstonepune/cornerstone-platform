"use client";

// The upload of an expense or a salary sheet (ADR 0309): choose the file, see every row as it will be saved, say what an unknown word means, then save.
import { useActionState, useState } from "react";
import { DataTable } from "@/components/data-table";
import { FileDrop } from "@/components/drop-zone";
import { FIELD, LABEL } from "@/components/edit-window";
import Link from "@/components/link";
import { Notice } from "@/components/parts";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip } from "@/components/status-chip";
import { ActionButton } from "@/components/ui/action";
import { rs } from "@/lib/money-format";
import type { Column } from "@/lib/ux-rules";
import type { Judged, Option, Say, UploadAction, UploadState } from "./upload-types";

const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
type Props = {
  action: UploadAction;
  /** the columns of the preview, in the order of a row's `shows`; the amount is its own */
  heads: { label: string; width?: string }[];
  says: Say[];
  /** what an unknown word is asked as, and what it may be */
  asks: { question: string; options: Option[] };
  /** what one row is saved as: "bill", "bills" */
  noun: [string, string];
  back: { href: string; label: string };
};

export function SheetUpload({ action, heads, says, asks, noun, back }: Props) {
  const [state, send, busy] = useActionState(action, null);
  if (state?.saved) return <Saved state={state} noun={noun} back={back} heads={heads} />;
  const rows = state?.rows ?? null;
  return (
    <>
      <form action={send} className="flex flex-col gap-[var(--space-3)]">
        <div className="flex flex-wrap gap-[var(--space-3)]">
          {says.map((s) => (
            <label key={s.name} className={LABEL}>
              {s.label}
              <select name={s.name} defaultValue={state?.said?.[s.name] ?? (s.none ? "" : s.options[0]?.id)} className={FIELD}>
                {s.none ? <option value="">{s.none}</option> : null}
                {s.options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <FileDrop name="file" label="Your Excel file (.xlsx or .csv)" accept=".xlsx,.csv" hint="Every row is checked first. Nothing is saved until you press Save.">
          <ActionButton kind="check" primary={!rows} disabled={busy}>
            Check the file
          </ActionButton>
        </FileDrop>
      </form>
      {state?.notice ? <Notice tone="terracotta" alert>{state.notice}</Notice> : null}
      {rows ? <Preview key={state!.id} state={state!} send={send} busy={busy} heads={heads} asks={asks} noun={noun} /> : null}
    </>
  );
}

const columnsOf = (heads: Props["heads"]): Column<Judged>[] => [
  { key: "row", label: "Row", width: "4rem", keep: true, num: true, value: (r) => r.row },
  ...heads.map((h, i): Column<Judged> => ({ key: `c${i}`, label: h.label, width: h.width, keep: true, line: true, value: (r) => r.shows[i] ?? "" })),
  { key: "amount", label: "Amount", width: "8rem", keep: true, num: true, lead: true, value: (r) => rs(r.amount) },
  { key: "check", label: "Check", width: "14rem", keep: true, line: true, value: (r) => r.why ?? r.ask ?? "", cell: (r) => (r.why ? <><StatusChip state="cantSave" compact /><span className={`block ${MUTED}`}>{r.why}</span></> : r.ask !== undefined ? <StatusChip state="waiting" words="say what it is" compact /> : <StatusChip state="ready" compact />) },
];

function Preview({ state, send, busy, heads, asks, noun }: { state: NonNullable<UploadState>; send: (f: FormData) => void; busy: boolean } & Pick<Props, "heads" | "asks" | "noun">) {
  const rows = state.rows!;
  const [picked, setPicked] = useState<Record<string, string>>(state.picked ?? {});
  const words = [...new Set(rows.flatMap((r) => (r.ask === undefined ? [] : [r.ask])))];
  const ready = rows.filter((r) => !r.why && r.ask === undefined);
  const sum = (of: Judged[]) => of.reduce((t, r) => t + r.amount, 0);
  const wrong = rows.filter((r) => r.why);
  // what is wrong is seen first
  const order = [...wrong, ...rows.filter((r) => !r.why && r.ask !== undefined), ...ready];
  const kept = (
    <>
      <input type="hidden" name="read" value={JSON.stringify(state.read)} />
      {Object.entries(state.said ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
    </>
  );
  return (
    <>
      <StatTiles
        label="The file at a glance"
        stats={[
          { id: "ready", line: `Ready to save · ${ready.length} of ${rows.length}`, value: rs(sum(ready)), icon: "money", tone: "ok" },
          { id: "ask", n: rows.length - ready.length - wrong.length, line: "Need your answer", tone: "wait" },
          { id: "no", n: wrong.length, line: "Can't be saved", tone: wrong.length ? "act" : "quiet" },
        ]}
      />
      {words.length ? (
        <form action={send} className="flex flex-col gap-[var(--space-3)]" aria-label={asks.question}>
          {kept}
          <input type="hidden" name="picked" value={JSON.stringify(picked)} />
          <h2>{asks.question}</h2>
          <div className="flex flex-wrap items-end gap-[var(--space-3)]">
            {words.map((w) => (
              <label key={w} className={LABEL}>
                {w || "Nothing written"} · {rows.filter((r) => r.ask === w).length} {rows.filter((r) => r.ask === w).length === 1 ? "row" : "rows"}
                <select value={picked[w] ?? ""} onChange={(e) => setPicked({ ...picked, [w]: e.target.value })} className={FIELD}>
                  <option value="">Choose one</option>
                  {asks.options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <ActionButton kind="check" primary disabled={busy || !words.some((w) => picked[w])}>
              Check again
            </ActionButton>
          </div>
        </form>
      ) : null}
      <DataTable label="Rows of the file" columns={columnsOf(heads)} rows={order} rowKey={(r) => String(r.row)} limit={order.length} wide />
      <form action={send}>
        {kept}
        <input type="hidden" name="picked" value={JSON.stringify(state.picked ?? {})} />
        <input type="hidden" name="save" value={JSON.stringify(ready.map((r) => r.row))} />
        <ActionButton kind="pay" primary={!words.length} disabled={busy || !ready.length}>
          {`Save ${ready.length} ${ready.length === 1 ? noun[0] : noun[1]} · ${rs(sum(ready))}`}
        </ActionButton>
      </form>
    </>
  );
}

function Saved({ state, noun, back, heads }: { state: NonNullable<UploadState>; noun: [string, string]; back: Props["back"]; heads: Props["heads"] }) {
  const left = state.rows ?? [];
  const { rows, amount } = state.saved!;
  return (
    <>
      <p role="status">
        <strong>
          {rows} {rows === 1 ? noun[0] : noun[1]} saved, {rs(amount)}.
        </strong>{" "}
        {left.length ? `${left.length} ${left.length === 1 ? "row was" : "rows were"} not saved: put ${left.length === 1 ? "it" : "them"} right in your file and upload it again; what is saved already is refused as a repeat. ` : ""}
        <Link href={back.href}>{back.label}</Link>
      </p>
      {left.length ? <DataTable label="Rows not saved" columns={columnsOf(heads)} rows={left} rowKey={(r) => String(r.row)} limit={left.length} wide /> : null}
    </>
  );
}
