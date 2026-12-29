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

test("beside a sentence, a short column keeps no more than its own words use", () => {
  const long = "Reads an unfamiliar long word by splitting it into syllables or known parts, and uses the sentence to check it makes sense.";
  const two = [{ words: long }, { words: long }] as unknown as Row[];
  const cols = [
    { key: "subject", label: "Subject", width: "12rem", value: () => "English" },
    { key: "topic", label: "Topic", value: () => "Phonics and reading words" },
    { key: "skill", label: "Skill", value: () => long },
    { key: "day", label: "Day", width: "12rem", value: () => "29-Dec-2026" },
  ] as Column<Row>[];
  const [subject, topic, skill, day] = sized(cols, two);
  expect(parseFloat(subject.width!)).toBeLessThan(6);
  expect(parseFloat(topic.width!)).toBeLessThanOrEqual(11); // two lines, so the sentence is not on five
  expect(skill.width).toBeUndefined();
  expect(parseFloat(day.width!)).toBeLessThan(8);
});

test("of two sentences on a full page the longer has the room, and the other keeps its page's width", () => {
  const cols = [
    { key: "topic", label: "Topic", width: "12rem", value: () => "Multiples and factors, shapes and space, measures, money and time, fractions of a whole" },
    { key: "progress", label: "Progress", width: "12rem", value: () => "19 of 21 back, 17 checked, 17 signed off" },
    { key: "next", label: "Next", width: "20rem", value: () => null },
  ] as Column<Row>[];
  const [topic, progress] = sized(cols, rows);
  expect(topic.width).toBeUndefined();
  expect(progress.width).toBe("12rem");
});

test("a reason under some rows' tags is a sentence, though other rows hold a tag alone", () => {
  const Tag = () => null;
  const why = "Charged twice by mistake when the instalments were split again in June";
  const both = [{ words: "" }, { words: why }] as unknown as Row[];
  const [state] = sized([{ key: "state", label: "State", status: true, width: "11rem", value: () => "chip", cell: (r: Row) => createElement("div", null, createElement(Tag), r.words ? createElement("span", { className: "block" }, r.words) : null) }] as Column<Row>[], both);
  expect(state.width).toBeUndefined();
  expect(parseFloat(state.fit!)).toBeGreaterThan(30);
});

test("a table with a box to type in keeps its widths while a row says something new", () => {
  const Tag = () => null;
  const cols = [
    { key: "fix", label: "Fix reading", num: true, width: "7rem", value: () => "", cell: () => createElement("input", { type: "text" }) },
    { key: "result", label: "Result", status: true, width: "9.5rem", value: () => "chip", cell: (r: Row) => createElement("div", null, createElement(Tag), r.words ? createElement("span", { className: "block" }, r.words) : null) },
  ] as Column<Row>[];
  const at = (words: string) => sized(cols, [{ words }] as unknown as Row[]).map((c) => c.width);
  expect(at("Code cannot mark these words: say Right or Wrong, or leave it for later")).toEqual(at(""));
});
