import { isValidElement, type ReactNode } from "react";
import { wordsOf } from "@/lib/column-width";
import type { Column } from "@/lib/ux-rules";

// A column that says the same on every row tells the reader nothing row by row, and takes the room of one that does (page check 9: "Subject: English" and
// "To approve" down forty rows while the skill beside them wrapped). The table says it once, above its rows, and draws the columns that differ.

/** Fewer rows than this and the column stays: two or three rows alike is chance, and the table has the room. */
const MANY = 5;

/** Whether a cell holds something to press or to follow: such a column always stays. */
function acts(node: ReactNode): boolean {
  if (Array.isArray(node)) return node.some(acts);
  if (!isValidElement<Record<string, unknown>>(node)) return false;
  const p = node.props;
  if (typeof node.type === "string" && ["a", "button", "input", "select", "textarea", "form", "summary"].includes(node.type)) return true;
  if (["href", "action", "formAction", "onClick", "onChange"].some((k) => p[k]) || (p.kind && p.id)) return true;
  return acts(p.children as ReactNode);
}

/** The columns to draw, and what every row says alike. Never taken out: the first column (what the row is), a number (a total is read down), a heading that sorts,
 *  and a column its page marks `keep`. */
export function saidOnce<T>(cols: readonly Column<T>[], rows: readonly T[]): { cols: Column<T>[]; once: { label: string; words: string }[] } {
  if (rows.length < MANY) return { cols: [...cols], once: [] };
  const once: { label: string; words: string }[] = [];
  const left = cols.filter((c, i) => {
    if (i === 0 || c.num || c.sortable || c.keep || !c.label) return true;
    const v = c.value(rows[0]);
    if (v == null || v === "" || rows.some((r) => c.value(r) !== v)) return true;
    const drawn = c.cell ? rows.map(c.cell) : [String(v)];
    const words = wordsOf(drawn[0]).trim();
    if (!words || drawn.some((d) => acts(d) || wordsOf(d).trim() !== words)) return true;
    once.push({ label: c.label, words });
    return false;
  });
  return { cols: left, once };
}
