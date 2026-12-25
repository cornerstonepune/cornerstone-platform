/**
 * U302: "Check" opens the very paper that waits, never another child's (found on live, 25 Dec 2026).
 *
 * A child sat a class's paper and has since moved to another class, where their roll number is one a child of the first class has too. A
 * paper's address was the assessment and the roll number, so both papers had one address, and "Check 17 answers" opened the other child's
 * paper, already signed off. The papers are the test's own (tests/rows.ts).
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { paperScreenOf, paperScreensOf } from "../lib/queries-assessment-extras";
import { answerHref } from "../lib/assessment-ui";
import { aClass, aReadPaper, aWorksheet } from "./rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());

const COORDINATOR = { role: "coordinator", classes: [], subjects: [], id: undefined };
const [STAYED, MOVED, OTHER] = ["CS30200A", "CS30200B", "CS30200C"];
const made: Record<string, { sheet: string; capture: string; results: string[] }> = {};

test.beforeAll(async () => {
  const here = await aClass(sql, "U302-HERE", "G3", ["Kavin", "Omkar"]);
  const there = await aClass(sql, "U302-THERE", "G4", ["Rishaan"]);
  const w = await aWorksheet(sql, {
    code: "U302-A", title: "U302 paper", date: "2026-10-29", band: "G3", week: "U302-WEEK",
    items: ["4 + 3", "5 + 2"].map((expr, i) => ({ n: i + 1, page: 1, expr, question: expr })),
  });
  const right = ["7", "7"].map((read) => ({ status: "correct", read, checkedBy: "rows.ts" }));
  const unsure = { status: "unreadable", why: "not sure of the digits", guess: "7" };
  const paper = async (qr: string, child: string, reads: Parameters<typeof aReadPaper>[1]["reads"]) => {
    made[qr] = await aReadPaper(sql, { qr, child, template: w.template, items: w.items, reads });
    // the class the paper was given to stays on the paper when its child moves
    await sql`update sheet_instance set section = 'U302-HERE' where id = ${made[qr].sheet}`;
  };
  await paper(STAYED, here.Kavin, right);
  await paper(MOVED, there.Rishaan, [unsure, unsure]);
  await paper(OTHER, here.Omkar, right);
  await sql`select confirm_results(${here.Kavin}::uuid, 'rows.ts', ${made[STAYED].capture}::uuid)`;
});

const onPaper = async (page: Page, child: string) => {
  await expect(page.getByRole("heading", { name: "Check the answers" })).toBeVisible();
  await expect(page.locator('[data-part="who"]')).toContainText(child);
};

for (const width of [1440, 390])
  test(`the list's Check and the copy's own Check open the paper that waits, at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/children/assessments?class=U302-HERE&view=table");
    const check = page.locator("[data-assessment-next]").filter({ hasText: "2 answers" });
    await expect(check).toHaveCount(1);
    await check.click();
    await onPaper(page, "Rishaan");
    await expect(page.locator('[data-part="who"]')).toContainText("Not signed off");

    // from the assessment: each child's own row opens that child's paper
    await page.locator('[data-part="leads"]').getByRole("link", { name: "The assessment" }).click();
    await page.getByRole("table", { name: "Answers to judge" }).locator("[data-check-paper]").click();
    await onPaper(page, "Rishaan");
  });

test("each of the two papers is reached from the other, and from its own child", async ({ page }) => {
  const [stayed, moved, other] = await Promise.all([STAYED, MOVED, OTHER].map(async (qr) => (await paperScreenOf({ qr }, COORDINATOR))!.href));
  expect(moved).toMatch(new RegExp(`/1\\?copy=${MOVED}$`));
  expect(stayed).toMatch(new RegExp(`/1\\?copy=${STAYED}$`));
  // a roll number on one paper alone keeps its short address
  expect(other).toMatch(/\/2$/);
  const every = await paperScreensOf(Object.values(made).map((m) => m.sheet), COORDINATOR);
  expect([...every.values()].sort()).toEqual([stayed, moved, other].sort());

  await page.goto(stayed);
  await onPaper(page, "Kavin");
  await page.locator("[data-next-back]").click();
  await onPaper(page, "Rishaan");
  await page.locator("[data-prev-back]").click();
  await onPaper(page, "Kavin");
  // an answer named on My day opens its own paper
  await page.goto(answerHref(moved, made[MOVED].results[0]));
  await onPaper(page, "Rishaan");
});
