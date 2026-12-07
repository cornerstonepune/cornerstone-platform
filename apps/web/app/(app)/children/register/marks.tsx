"use client";

// The Here / Away / Late choices of one class (SO-register): a fieldset a child, three radios in the `.seg` look, and the save
// bar's live count. Each child starts as the page says (their mark, else Away when a parent told us, else Here).
import { useState } from "react";
import { Card } from "@/components/cards";
import { Button } from "@/components/ui/button";
import type { Mark } from "./data";

const CHOICES: [Mark, string][] = [["here", "Here"], ["away", "Away"], ["late", "Late"]];
export type Row = { id: string; name: string; start: Mark; words: string | null };

export function Marks({ rows, action, classId, on }: { rows: Row[]; action: (form: FormData) => Promise<void>; classId: string; on: string }) {
  const [marks, setMarks] = useState<Record<string, Mark>>(() => Object.fromEntries(rows.map((r) => [r.id, r.start])));
  const n = (m: Mark) => Object.values(marks).filter((x) => x === m).length;
  const late = n("late");
  return (
    <form action={action} className="grid gap-[var(--space-2)]">
      <input type="hidden" name="class" value={classId} />
      <input type="hidden" name="on" value={on} />
      {rows.map((r) => (
        <Card key={r.id} compact>
        <fieldset className="m-0 flex flex-wrap items-center justify-between gap-[var(--space-2)] border-0 p-0">
          <legend className="sr-only">{r.name}</legend>
          <span className="grid min-w-0">
            <b aria-hidden="true">{r.name}</b>
            {r.words ? <small className="text-[length:var(--text-label)] text-[color:var(--ink-muted)]">Parent told us: {r.words}</small> : null}
          </span>
          <span className="inline-flex gap-[var(--space-0)] rounded-[var(--radius-control)] bg-[var(--surface)] p-[var(--space-0)]">
            {CHOICES.map(([m, label]) => (
              <label key={m} className="inline-flex">
                <input type="radio" className="peer sr-only" name={`mark-${r.id}`} value={m} checked={marks[r.id] === m} onChange={() => setMarks({ ...marks, [r.id]: m })} />
                <span className="inline-flex min-h-[var(--tap)] min-w-[var(--tap)] cursor-pointer items-center justify-center rounded-[var(--radius-control)] px-[var(--space-2)] text-[length:var(--text-secondary)] text-[color:var(--ink-muted)] peer-checked:bg-[var(--action)] peer-checked:text-[color:var(--action-ink)] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-[var(--focus)]">{label}</span>
              </label>
            ))}
          </span>
        </fieldset>
        </Card>
      ))}
      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-[var(--space-2)] bg-[var(--bar)] p-[var(--space-2)]">
        <span>{`${n("here")} here · ${n("away")} away${late ? ` · ${late} late` : ""}`}</span>
        <Button type="submit">Save register</Button>
      </div>
    </form>
  );
}
