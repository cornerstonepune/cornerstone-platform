"use client";

// Setup › Staff › "Load WhatsApp numbers" (ADR 0262): paste two columns (name, number) from a spreadsheet. A dry run shows each line matched
// to a person, the number as it would be kept, or why the line is refused; one Save then applies only the clean lines. Nothing is saved before Save.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Dialog } from "@/components/dialog";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/ui/action";
import { DataTable } from "@/components/data-table";
import type { Column } from "@/lib/ux-rules";
import type { Planned } from "@/lib/work-reach";
import { planNumbers, saveNumbers } from "./actions";

const AREA = "min-h-32 w-full rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] p-[var(--space-2)] text-[var(--ink)]";

export function LoadNumbers() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [lines, setLines] = useState<Planned[] | null>(null);
  const [replace, setReplace] = useState<string[]>([]);
  const [said, setSaid] = useState<{ ok: boolean; said: string } | null>(null);
  const [busy, go] = useTransition();
  const clean = (lines ?? []).filter((l) => l.status === "new" || (l.status === "change" && l.staff_id && replace.includes(l.staff_id))).length;

  const check = () =>
    go(async () => {
      const r = await planNumbers(text);
      setLines(r.ok ? r.lines : null);
      setReplace([]);
      setSaid(r.ok ? null : r);
    });
  const save = () =>
    go(async () => {
      const r = await saveNumbers(text, replace);
      setSaid(r);
      if (r.ok) {
        setLines(null);
        setText("");
        router.refresh();
      }
    });
  const cols: Column<Planned>[] = [
    { key: "sheet", label: "Sheet", keep: true, value: (l) => l.name || "(no name)" },
    { key: "person", label: "Staff member", value: (l) => (l.staff_name ? `${l.staff_name}${l.how === "close" ? " (close match)" : ""}` : null) },
    { key: "number", label: "Number", value: (l) => l.phone ?? l.raw },
    {
      key: "what",
      label: "What happens",
      keep: true,
      value: (l) => l.status,
      cell: (l) => {
        if (l.status === "new") return <span data-status="new">Will be saved</span>;
        if (l.status === "same") return <span data-status="same">Already saved</span>;
        if (l.status === "change" && l.staff_id) {
          const id = l.staff_id;
          return (
            <label data-status="change" className="flex min-h-[var(--tap)] items-center gap-[var(--space-1)]">
              <input type="checkbox" checked={replace.includes(id)} onChange={(e) => setReplace(e.target.checked ? [...replace, id] : replace.filter((x) => x !== id))} />
              Change from {l.current_phone}
            </label>
          );
        }
        return <span data-status={l.status}>Left out: {l.why}</span>;
      },
    },
  ];
  return (
    <>
      <ActionButton kind="upload" type="button" onClick={() => (setSaid(null), setOpen(true))} data-load-numbers>
        Load WhatsApp numbers
      </ActionButton>
      <Dialog open={open} onClose={() => setOpen(false)} title="Load WhatsApp numbers" wide>
        <div className="grid gap-[var(--space-3)]">
          <label className="grid gap-[var(--space-1)] text-[length:var(--text-label)] text-[var(--ink-muted)]">
            Paste two columns from your sheet: name, then number
            <textarea className={AREA} value={text} onChange={(e) => (setText(e.target.value), setLines(null))} placeholder={"Asha Almond\t98765 43210"} />
          </label>
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <Button type="button" variant="outline" disabled={busy || !text.trim()} onClick={check} data-numbers-check>
              Check the sheet
            </Button>
          </div>
          {said ? <p role="status" data-said={said.ok ? "ok" : "no"}>{said.said}</p> : null}
          {lines ? (
            <>
              <div data-numbers-plan>
                <DataTable label="Numbers on the sheet" columns={cols} rows={lines} rowKey={(l) => String(l.ord)} limit={lines.length} more={{ page: 1, href: () => "/setup/staff" }} wide />
              </div>
              <div className="flex flex-wrap gap-[var(--space-2)]">
                <ActionButton kind="make" primary type="button" disabled={busy || !clean} onClick={save} data-numbers-save>
                  Save {clean} {clean === 1 ? "number" : "numbers"}
                </ActionButton>
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                  Close
                </Button>
              </div>
            </>
          ) : null}
        </div>
      </Dialog>
    </>
  );
}
