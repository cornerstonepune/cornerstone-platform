import { expect, test } from "@playwright/test";
import { oneLine, sized, unbroken } from "../lib/column-width";
import type { Column } from "../lib/ux-rules";

// U323: a table's column takes its width from what its cells say (lib/column-width.ts; Nimish, 29 Dec 2026: "the fee column is so big ... the child column ... 4 lines")
type Row = { fee: string; note: string; n: string };
const rows: Row[] = [{ fee: "Seat confirmation", note: "A long sentence the office wrote about this payment, and why it was moved to the other month", n: "₹50,000" }];
const col = (key: keyof Row, more: Partial<Column<Row>> = {}): Column<Row> => ({ key, label: key, value: (r) => r[key], ...more });

test("short words ask for their own room, sentences take what is left, and a number keeps one line when the table is short of room", () => {
  const [fee, note, n] = sized([col("fee"), col("note"), col("n", { num: true, width: "7rem" })], rows);
  expect(fee.width).toMatch(/rem$/);
  expect(note.width).toBeUndefined();
  // beside a column of sentences a short one shrinks to its words, whatever the page asked for
  expect(n).toMatchObject({ width: "5.5rem", least: "min(min(7rem, 5rem), 5.5rem)" });
});

test("a few words that need more room than the page asked for get it, and give it back first when the table is short of room", () => {
  const [c] = sized([col("fee", { width: "7rem" })], [{ ...rows[0], fee: "Grade 1 Gurukul" }]);
  expect(c).toMatchObject({ width: "9.5rem", least: "7rem" });
});

test("a date and a phone number are kept on one line, and only an address may break inside a word", () => {
  expect(["01-Jun-2026", "8 Jan", "+91 98765 43210"].map(oneLine)).toEqual([true, true, true]);
  expect(["Seat confirmation", "2 of 3"].map(oneLine)).toEqual([false, false]);
  expect(unbroken("someone.with.a.long.name@example.test")).toBe(true);
  expect(unbroken("Seat confirmation, second instalment")).toBe(false);
});
