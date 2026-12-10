/**
 * U1430 — a paper takes as many topics as the educator adds. Nimish, 2026-12-10: "by default 3 topic sections, and just
 * add one more button of add more topics. So if they want to choose like 6 topics in an assessment, they can just do
 * that." Make papers starts with three lines; "Add another topic" adds one more each time, an added one can be removed,
 * and the papers hold every line, past the old three.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aClass } from "./rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const CLASS = "U1430-G3";
test.afterAll(async () => {
  await sql.end();
});

const LINES: [string, string, string][] = [
  ["MUL", "MUL.2D2D", "Medium"],
  ["FACTORS", "MD.MULTIPLES", "Hard"],
  ["ADDSUB", "ADD.2D1D", "Easy"],
  ["MUL", "MUL.2D2D", "Easy"],
  ["FACTORS", "MD.MULTIPLES", "Medium"],
];

test("five topics on one paper: three lines to start, two added, an extra one removed", async ({ page }) => {
  await aClass(sql, CLASS, "G3", ["Ira", "Jai"]);
  const names = Object.fromEntries(
    (await sql<{ code: string; name: string }[]>`select code, name from skill where code = any(${LINES.map(([, s]) => s)})`).map((r) => [r.code, r.name]),
  );
  await page.goto(`/children/assessments?make=class&class=${CLASS}&kind=assessment&way=same`);
  const form = page.getByRole("form", { name: "Choose the papers" });
  await expect(form.getByLabel("Topic 3")).toBeVisible();
  await expect(form.getByLabel("Topic 4"), "three lines to start").toHaveCount(0);
  await expect(form.getByRole("button", { name: /^Remove topic/ }), "the first three always stay").toHaveCount(0);

  const add = form.getByRole("button", { name: "Add another topic" });
  await add.click();
  await add.click();
  await add.click();
  await expect(form.getByLabel("Topic 6")).toBeVisible();
  await form.getByRole("button", { name: "Remove topic 6" }).click();
  await expect(form.getByLabel("Topic 6")).toHaveCount(0);

  for (const [i, [topic, skill, level]] of LINES.entries()) {
    await form.getByLabel(`Topic ${i + 1}`).selectOption(topic);
    await form.getByLabel(`Skill ${i + 1}`).selectOption(skill);
    await form.getByLabel(`Level ${i + 1}`).selectOption(level);
    await form.getByLabel(`Questions ${i + 1}`).fill("2");
  }
  await form.getByRole("button", { name: "See the papers" }).click();

  const papers = page.getByRole("region", { name: "The papers" });
  for (const [, skill, level] of LINES) {
    await expect(papers.getByRole("list", { name: `${names[skill]} · ${level}` }).getByRole("listitem"), `${skill} ${level}`).toHaveCount(2);
  }
  await expect(papers.getByRole("button", { name: "Make 2 class assessment papers" })).toBeEnabled();
  // the five lines come back as chosen, past the three the form starts with
  await expect(form.getByLabel("Topic 5")).toHaveValue("FACTORS");
  await expect(form.getByLabel("Level 5")).toHaveValue("Medium");
  await expect(form.getByRole("button", { name: "Remove topic 5" })).toBeVisible();
});
