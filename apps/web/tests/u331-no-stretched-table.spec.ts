import { expect, test } from "@playwright/test";
import { createElement } from "react";
import { sized } from "../lib/column-width";
import type { Column } from "../lib/ux-rules";

// U331: a table is as wide as what it holds (Nimish, 29 Dec 2026: "the fee column is so big ... so much empty space"). A page may ask for the whole
// width (`wide`), but a table whose columns can all be measured never takes it (components/data-table.tsx): this holds the measuring it stands on.
type Row = { name: string; pct: string; words: string };
const rows: Row[] = [{ name: "Grade 1 Gurukul", pct: "92.3%", words: "Reads numbers to twenty, and writes them with help from a friend" }];

test("every column of words says how wide it is, so no table of them is stretched", () => {
  const cols: Column<Row>[] = [
    { key: "name", label: "Class", value: (r) => r.name },
    { key: "pct", label: "This term", num: true, width: "5.5rem", value: (r) => r.pct },
    { key: "words", label: "What they do", value: (r) => r.words },
  ];
  for (const c of sized(cols, rows)) expect(c.width ?? c.fit, c.label).toBeTruthy();
});

test("a column nobody can measure says nothing, and may take the page", () => {
  const [picture] = sized([{ key: "p", label: "Picture", value: () => null }] as Column<Row>[], rows);
  expect(picture.width ?? picture.fit).toBeUndefined();
});

test("a column that draws more than can be read is a guess, and its table keeps the page", () => {
  const Drawn = () => null;
  const [half] = sized([{ key: "q", label: "Question", value: (r: Row) => r.words, cell: () => createElement("div", null, createElement(Drawn), "Numbers") }] as Column<Row>[], rows);
  expect(half.guessed).toBe(true);
});
