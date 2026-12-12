"use client";

// The category of one uploaded expense (SO-bulk-upload, ADR 0220): the engine's suggestion from the note is chosen already and the person may change
// it; a row the note does not settle waits here for a pick. Only the school's own categories and the sub-categories each offers are listed.
import type { Verdict } from "@/lib/bulk-send";

export type Pick = { category: string; subcategory: string };

export const pickOf = (r: Verdict, picks: Record<number, Pick>): Pick =>
  picks[r.row] ?? { category: r.category ?? "", subcategory: r.subcategory ?? "" };

export function CategoryPick({ r, pick, set }: { r: Verdict; pick: Pick; set: (p: Pick) => void }) {
  const subs = (r.subs ?? {})[pick.category] ?? [];
  return (
    <span className="grid gap-1">
      <select aria-label={`Category for row ${r.row}`} className="b-field" value={pick.category} onChange={(e) => set({ category: e.target.value, subcategory: "" })}>
        <option value="">Pick a category</option>
        {(r.options ?? []).map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
      {subs.length ? (
        <select aria-label={`Sub-category for row ${r.row}`} className="b-field" value={pick.subcategory} onChange={(e) => set({ ...pick, subcategory: e.target.value })}>
          <option value="">No sub-category</option>
          {subs.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      ) : null}
    </span>
  );
}
