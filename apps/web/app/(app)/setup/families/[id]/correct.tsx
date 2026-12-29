"use client";

import { startTransition, useActionState, useState } from "react";
import { Notice } from "@/components/parts";
import { correctNextYear } from "./actions";

type Choices = { grades: { code: string; name: string }[]; campuses: { id: string; name: string }[] };

/** Correct: a button that opens the form under the row. The site's words come back above the form; a saved correction closes it. */
export function Correct({ child, gradeCode, campusId, daycare, options }: { child: string; gradeCode: string | null; campusId: string | null; daycare: boolean; options: Choices }) {
  const [open, setOpen] = useState(false);
  const [said, act, busy] = useActionState(async (before: Parameters<typeof correctNextYear>[0], form: FormData) => {
    const got = await correctNextYear(before, form);
    if (got?.ok) setOpen(false);
    return got;
  }, null);
  return (
    <div>
      <button type="button" className="b-act b-act-sm" aria-expanded={open} onClick={() => setOpen(!open)}>
        Correct
      </button>
      {said?.ok ? <Notice tone="neem">{said.said}</Notice> : null}
      {open ? (
        <form
          aria-label="Correct next year's programme"
          className="mt-3 grid gap-3 text-[length:var(--text-label)]"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            startTransition(() => act(data));
          }}
        >
          {said && !said.ok ? (
            <Notice tone="terracotta" alert>
              {said.said}
            </Notice>
          ) : null}
          <input type="hidden" name="child" value={child} />
          <label className="grid gap-1">
            Grade
            <select name="grade" className="input" defaultValue={gradeCode ?? undefined}>
              {options.grades.map((g) => (
                <option key={g.code} value={g.code}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            Campus
            <select name="campus" className="input" defaultValue={campusId ?? undefined}>
              {options.campuses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="daycare" defaultChecked={daycare} /> daycare
          </label>
          <label className="grid gap-1">
            Why
            <input name="why" className="input" required />
          </label>
          <div className="flex gap-2">
            <button type="submit" className="b-btn b-btn-main" disabled={busy}>
              Save
            </button>
            <button type="button" className="b-btn" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
