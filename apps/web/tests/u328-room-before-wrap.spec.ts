import { expect, test } from "@playwright/test";
import { createElement as h } from "react";
import { linesOf, sized } from "../lib/column-width";
import type { Column } from "../lib/ux-rules";

// U328: a table takes the room beside it before its words wrap (lib/column-width.ts; Nimish, 29 Dec 2026, on a family's fees page).
// On the drawn pages the walk checks it: docs/ux/polish-check.js, rule 4b
type Row = { fee: string; note: string };
const rows: Row[] = [{ fee: "Seat confirmation", note: "A long sentence the office wrote about this payment, and why it was moved to the other month" }];
const col = (key: keyof Row, more: Partial<Column<Row>> = {}): Column<Row> => ({ key, label: key, value: (r) => r[key], ...more });

test("a page's own width is the least a column takes: longer words ask for their longest line, and the table grows to it before they wrap", () => {
  const [child, note] = sized([col("fee", { width: "10rem" }), col("note")], [{ ...rows[0], fee: "Aarav Deshpande · Grade 3, 2027-28" }]);
  expect(child.width).toBeUndefined();
  expect(child.least).toBe("min(10rem, 14rem)");
  expect(parseFloat(child.fit!)).toBeGreaterThan(15);
  expect(note.fit).toBe("43.4rem");
});

test("a cell the page itself breaks into lines is as wide as the longest of them", () => {
  expect(linesOf(h("span", null, "Aarav Deshpande", h("span", { className: "block" }, "Grade 3"), h("p", null, "since June")))).toEqual(["Aarav Deshpande", "Grade 3", "since June"]);
});
