import { expect, test } from "@playwright/test";
import { GradeChip } from "../components/grade-chip";
import { classSaid } from "../lib/grade-said";
import { wordsOf } from "../lib/column-width";

// U329: a child with a grade and no class yet never takes a page down (Reports, 30 Dec 2026): the database gives no name where the types promise one
test("a missing class name is no words, and its chip says so", () => {
  expect(classSaid(null)).toBe("");
  expect(classSaid(undefined)).toBe("");
  expect(classSaid("G1 Gurukul")).toBe("Grade 1 Gurukul");
  expect(wordsOf(GradeChip({ grade: "G1", label: null }))).toBe("No class yet");
});
