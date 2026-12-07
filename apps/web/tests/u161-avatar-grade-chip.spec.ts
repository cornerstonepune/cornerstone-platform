/**
 * #1144 (DESIGN.md §0 rules 3a and 11, ADR 0153): the kit's Avatar and GradeChip. A grade wears its stage (tokens.json
 * meanings.stage.grades), never a constant in code; its words are the grade row's name, passed in (test_grades.py: no grade
 * name in code); a child's avatar wears its grade's stage, an adult's is neutral.
 * Static: rendered to markup, no browser, no database.
 */
import { test, expect } from "@playwright/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readTokens } from "./tokens-file";
import { GradeChip } from "../components/grade-chip";
import { Avatar } from "../components/avatar";

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const T = readTokens();

test("a grade chip shows the grade row's name and wears its stage from tokens.json", { tag: "@core" }, () => {
  for (const [grade, stage, label] of [["PG", "early", "PG"], ["N", "early", "Nursery"], ["K2", "kg", "K2"], ["G3", "primary", "Grade 3"], ["G10", "primary", "Grade 10"]] as const) {
    const h = html(createElement(GradeChip, { grade, label }));
    expect(h, grade).toContain('data-block="GradeChip"');
    expect(h, grade).toContain(`data-stage="${stage}"`);
    expect(h, grade).toContain(`>${label}<`);
    expect(`--stage-${stage}` in T && `--stage-${stage}-bg` in T, `${stage} has its two tokens`).toBe(true);
  }
});

test("a grade the map does not know is a neutral chip with its name, and claims no stage", { tag: "@core" }, () => {
  const h = html(createElement(GradeChip, { grade: "X9", label: "X9" }));
  expect(h).toContain(">X9<");
  expect(h).not.toContain("data-stage");
});

test("an avatar is the person's initials, hidden from a screen reader (the name is beside it)", { tag: "@core" }, () => {
  const h = html(createElement(Avatar, { name: "riya  anand shah" }));
  expect(h).toContain('data-block="Avatar"');
  expect(h).toContain('aria-hidden="true"');
  expect(h).toContain(">RS<");
  expect(html(createElement(Avatar, { name: "Karthik" }))).toContain(">K<");
});

test("a child's avatar wears its grade's stage; an adult's is neutral", { tag: "@core" }, () => {
  expect(html(createElement(Avatar, { name: "Riya Shah", grade: "K1" }))).toContain('data-stage="kg"');
  expect(html(createElement(Avatar, { name: "Priya Shah" }))).not.toContain("data-stage");
});
