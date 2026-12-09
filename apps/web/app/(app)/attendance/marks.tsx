"use client";

// The Here / Away / Late choices of one class (SO-register): a fieldset a child, three radios in the `.seg` look, and the save
// bar's live count. Each child starts as the page says (their mark, else Away when a parent told us, else Here).
import { useState } from "react";
import { EntityLink } from "@/components/entity-link";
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
      <Card compact className="divide-y divide-[var(--line)]">
        {rows.map((r) => (
          <fieldset key={r.id} className="m-0 flex items-center justify-between gap-[var(--space-2)] border-0 py-[var(--space-1)] first:pt-0 last:pb-0 px-0">
            <legend className="sr-only"><EntityLink kind="child" id={r.id} inside>{r.name}</EntityLink></legend>
            <span className="grid min-w-0">
              <b aria-hidden="true"><EntityLink kind="child" id={r.id}>{r.name}</EntityLink></b>
              {r.words ? <small className="text-[length:var(--text-label)] text-[color:var(--ink-muted)]"><span className="font-semibold">parent told us</span>: {r.words}</small> : null}
            </span>
            <span className="b-seg shrink-0">
              {CHOICES.map(([m, label]) => (
                <label key={m} className="inline-flex">
                  <input type="radio" className="peer sr-only" name={`mark-${r.id}`} value={m} checked={marks[r.id] === m} onChange={() => setMarks({ ...marks, [r.id]: m })} />
                  <span className="inline-flex min-h-[var(--tap)] min-w-[var(--tap)] cursor-pointer items-center justify-center rounded-[var(--radius-control)] px-[var(--space-2)] text-[length:var(--text-secondary)] text-[color:var(--ink-muted)] peer-checked:bg-[var(--panel)] peer-checked:font-semibold peer-checked:text-[color:var(--ink)] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-[var(--focus)]">{label}</span>
                </label>
              ))}
            </span>
          </fieldset>
        ))}
      </Card>
      <Card tone="quiet" className="b-selbar flex flex-wrap items-center justify-between" role="group" aria-label="Save the register">
        <span>{`${n("here")} here · ${n("away")} away${late ? ` · ${late} late` : ""}`}</span>
        <Button type="submit">Save register</Button>
      </Card>
    </form>
  );
}
