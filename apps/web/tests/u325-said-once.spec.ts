import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { createElement as h } from "react";
import { saidOnce } from "../lib/same-on-every";
import type { Column } from "../lib/ux-rules";

// U325: what every row says alike is said once, above the table (lib/same-on-every.ts; the page check, 30 Dec 2026)
type Row = { skill: string; subject: string; state: string; paid: string };
const rows: Row[] = ["Adds", "Takes away", "Shares", "Counts", "Measures"].map((skill) => ({ skill, subject: "Maths", state: "To approve", paid: "0" }));
const col = (key: keyof Row, more: Partial<Column<Row>> = {}): Column<Row> => ({ key, label: key, value: (r) => r[key], ...more });
const all = [col("skill"), col("subject"), col("state", { cell: (r) => h("span", null, r.state) }), col("paid", { num: true })];

test("a column alike on every row leaves the table and is said once; a number stays", () => {
  const { cols, once } = saidOnce(all, rows);
  expect(cols.map((c) => c.key)).toEqual(["skill", "paid"]);
  expect(once).toEqual([{ label: "subject", words: "Maths" }, { label: "state", words: "To approve" }]);
});

test("a short table, one row that differs, and a cell with something to press keep the column", () => {
  expect(saidOnce(all, rows.slice(0, 4)).once).toEqual([]);
  expect(saidOnce(all, [...rows, { ...rows[0], subject: "Hindi", state: "Approved" }]).once).toEqual([]);
  const button = col("state", { cell: (r) => h("form", null, h("button", null, r.state)) });
  expect(saidOnce([col("skill"), button, col("subject", { keep: true })], rows).once).toEqual([]);
});

test("no small heading is drawn in capitals: one way to head a thing on every page", () => {
  const files = ["app", "components", "lib"].flatMap((d) => readdirSync(d, { recursive: true }).map((f) => join(d, String(f)))).filter((f) => /\.(tsx?|css)$/.test(f));
  const loud = files.flatMap((f) => readFileSync(f, "utf8").split("\n").flatMap((l, i) => (/\buppercase\b/.test(l) && !l.includes("::first-letter") ? [`${f}:${i + 1}`] : [])));
  expect(loud).toEqual([]);
});
