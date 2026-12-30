import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { classSaid } from "../lib/grade-said";
import { classWords } from "../lib/needs-you";
import { classWords as lessonClass } from "../lib/voice-types";
import { DAY_MONTH, dashed, dateWords } from "../lib/week";

// U324: a date and a class are said one way on every staff page (Nimish, 29 Dec 2026: "systematically - not as band aids"). The page check found three
// forms of a date and five of a class, each made in its own file. This reads the code, so a new page that makes its own form fails here. A page as it
// is drawn is read by docs/ux/polish-check.js on the pull request walk.
const ROOT = path.join(__dirname, "..");
const files = (dir: string): string[] =>
  readdirSync(path.join(ROOT, dir)).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(path.join(ROOT, p)).isDirectory() ? (/^(node_modules|parent)$/.test(n) ? [] : files(p)) : /\.tsx?$/.test(n) ? [p] : [];
  });
const code = ["app", "components", "lib"].flatMap(files).map((f) => ({ f, text: readFileSync(path.join(ROOT, f), "utf8") }));

test("a date is written 08-Jan-2027, or 8-Jan inside a year, and one helper writes it", () => {
  expect(dateWords("2027-01-08")).toBe("08-Jan-2027");
  expect(["8 Jan", "13 Sept 2026", "Wed, 25 Nov, 2026"].map((d) => d.replace(DAY_MONTH, dashed))).toEqual(["8-Jan", "13-Sep-2026", "Wed, 25-Nov-2026"]);
  // a day beside a short month, made by hand, and not turned into the school's form: by the helper, or put together from its parts with a hyphen
  const own = code
    .filter(({ f }) => !/^lib.parent/.test(f)) // what a parent reads keeps its own words
    .flatMap(({ f, text }) => [...text.matchAll(/\{[^{}]*\bday: "[^{}]*\bmonth: "short"[^{}]*\}/g)].filter((m) => !/dashed|formatToParts|replace\(" ", "-"\)|replace\(\/ \/g, "-"\)/.test(text.slice(m.index, m.index + m[0].length + 260))).map(() => f));
  expect(own, "use .replace(DAY_MONTH, dashed) from lib/week.ts").toEqual([]);
  const inSql = code.filter(({ text }) => /to_char\([^\n]*'(?:FM)?DD (?:FM)?Mon/.test(text)).map(({ f }) => f);
  expect(inSql, "write 'DD-Mon-YYYY' or 'FMDD-Mon' in to_char").toEqual([]);
});

test("a class is said by its grade's name, once", () => {
  expect(["G1 Gurukul", "N Neev", "K1 Neev", "PG Neev", "G2-C"].map(classSaid)).toEqual(["Grade 1 Gurukul", "Nursery Neev", "K1 Neev", "PG Neev", "G2-C"]);
  const g = { name: (c: string) => ({ G1: "Grade 1", K1: "K1" })[c] ?? c } as Parameters<typeof classWords>[0];
  expect(classWords(g, "G1", "G1 Gurukul")).toBe("Grade 1 Gurukul");
  expect(classWords(g, "K1", "K1 Neev")).toBe("K1 Neev");
  expect(classWords(g, "G1", "1A")).toBe("Grade 1 · 1A");
  // a lesson's page and My day say it the same way (the walk of 30 Dec found "G3 Gurukul" on a lesson)
  expect(lessonClass({ grade: "G3", section: "G3 Gurukul", gradeName: "Grade 3" })).toBe("Grade 3 Gurukul");
  expect(lessonClass({ grade: "G3", section: "A" })).toBe("Grade 3 A");
});
