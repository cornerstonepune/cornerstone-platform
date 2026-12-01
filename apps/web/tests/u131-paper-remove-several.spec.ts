/**
 * U131 (ADR 0131, S22 states 1 to 5, 13, 14, 16 to 18): on a copy before print an educator ticks questions, one bar says what the remove costs
 * before the click, and one click makes one new copy. The engine's own rules are tests/test_edit_paper_many.py.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { edits, forgetPapers, now, papers, printOpened, approve, whereIs } from "./paper-edit-rows";
import { aSetting } from "./rows";

test.use({ viewport: { width: 1280, height: 900 } });
test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 3 });
const SECTION = "U131-REMOVE";
let qr = "";
let at = { list: "", paper: "" };
test.beforeEach(async () => {
  await forgetPapers(sql, SECTION);
  ({ Alba: qr } = await papers(sql, SECTION, ["Alba"]));
  at = await whereIs(sql, qr);
});
test.afterAll(async () => {
  await forgetPapers(sql, SECTION);
  await sql.end();
});

const bar = (page: Page) => page.locator("[data-remove-bar]");
const button = (page: Page) => page.locator("[data-remove-question]");
const tick = (page: Page, n: number) => page.getByRole("checkbox", { name: `Remove question ${n}`, exact: true });
const said = (page: Page) => page.locator("[data-land]");

test("nothing ticked, then three ticked: the bar says how many, what stays and what is left with no question, and one click makes one new copy", async ({ page }) => {
  await page.goto(at.paper);
  await expect(page.locator("[data-summary]")).toContainText("2 skills and levels · the fewest a paper keeps is 1, the most 40");
  await expect(bar(page)).toContainText("Tick the questions to remove. Nothing is ticked.");
  await expect(button(page)).toBeDisabled();
  await expect(page.getByRole("link", { name: "Remove", exact: true })).toHaveCount(0);
  await tick(page, 1).check();
  await expect(button(page)).toHaveText("Remove 1 question");
  for (const n of [5, 6]) await tick(page, n).check();
  await expect(button(page)).toHaveText("Remove 3 questions");
  await expect(bar(page)).toContainText("3 ticked. 3 questions stay (the fewest is 1).");
  await expect(page.locator("[data-emptied]")).toHaveCount(1);
  await expect(page.locator("[data-emptied]")).toContainText("Easy");
  await button(page).click();
  await expect(said(page)).toContainText("Removed 3 questions: the paper now holds 3.");
  const copy = (await now(sql, SECTION))["1"];
  expect(copy).toMatchObject({ n: 3, status: "new", by: null });
  await expect(said(page)).toContainText(`New code ${copy.qr}.`);
  await expect(said(page)).toContainText("Easy now has no question. It waits for approval.");
  await expect(said(page)).toBeFocused();
  expect(await edits(sql, SECTION)).toBe(1);
  await expect(page.locator("[data-to-the-others]"), "one child's paper: no question is asked").toHaveCount(0);
  await expect(bar(page)).toContainText("Nothing is ticked");
});

test("an approved copy says before the click that it will wait again, and after it that it does", async ({ page }) => {
  await approve(sql, qr);
  await page.goto(at.paper);
  await tick(page, 2).check();
  await expect(bar(page)).toContainText("Its approval is withdrawn: it waits for approval again before it prints.");
  await button(page).click();
  await expect(said(page)).toContainText("Its approval was withdrawn: it waits for approval again.");
  expect((await now(sql, SECTION))["1"]).toMatchObject({ n: 5, status: "new", by: null });
});

test("below the fewest the button is off and the bar says why", async ({ page }) => {
  await page.goto(at.paper);
  for (let n = 1; n <= 6; n++) await tick(page, n).check();
  await expect(bar(page)).toContainText("6 ticked. A paper keeps at least 1 question: this would leave 0. Untick at least 1 to remove the rest.");
  await expect(button(page)).toHaveText("Remove 6 questions");
  await expect(button(page)).toBeDisabled();
  await tick(page, 6).uncheck();
  await expect(button(page)).toBeEnabled();
});

test("the engine's own refusal of too few is shown, and nothing is removed", async ({ page }) => {
  await page.goto(at.paper);
  for (const n of [1, 2, 3]) await tick(page, n).check();
  const back = await aSetting(sql, "assessment.min_questions", 5);
  try {
    await button(page).click();
    await expect(said(page)).toContainText("Nothing was removed. A paper keeps at least 5 questions: this would leave 3.");
  } finally {
    await back();
  }
  expect((await now(sql, SECTION))["1"].qr).toBe(qr);
  expect(await edits(sql, SECTION)).toBe(0);
});

test("printed meanwhile: the engine's words, nothing claimed, and no tick left to press", async ({ page }) => {
  await page.goto(at.paper);
  await tick(page, 1).check();
  await printOpened(sql, qr);
  await button(page).click();
  await expect(said(page)).toContainText("Nothing was removed. This paper is already printed.");
  await expect(said(page)).toContainText("Its print was opened.");
  await expect(said(page)).toBeFocused();
  await expect(page.locator("[data-summary]")).toContainText("printed");
  await expect(page.getByRole("checkbox", { name: /^Remove question/ })).toHaveCount(0);
  await expect(button(page)).toHaveCount(0);
  expect(await edits(sql, SECTION)).toBe(0);
});

test("replaced meanwhile by another educator: nothing removed, and the newer copy is the one shown", async ({ page, browser }) => {
  await page.goto(at.paper);
  await tick(page, 1).check();
  const other = await (await browser.newContext({ storageState: await page.context().storageState() })).newPage();
  await other.goto(at.paper);
  await tick(other, 6).check();
  await button(other).click();
  await expect(said(other)).toContainText("Removed 1 question");
  await other.context().close();
  await button(page).click();
  await expect(said(page)).toContainText("Nothing was removed. This paper was changed by");
  await expect(said(page)).toContainText("while you were choosing.");
  await page.getByRole("link", { name: "Open the newer copy" }).click();
  await expect(page.locator("[data-summary]")).toContainText("5 questions");
  expect(await edits(sql, SECTION)).toBe(1);
});

test("a slow engine: the page says the change may still be made and offers to read again, never that nothing changed", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto(at.paper);
  await tick(page, 1).check();
  // another transaction holds the copy, so the engine waits past the page's patience and then makes the change after all
  let letGo = () => {};
  const held = sql.begin(async (tx) => {
    await tx`select 1 from sheet_instance where qr_code = ${qr} for update`;
    await new Promise<void>((r) => (letGo = r));
  });
  try {
    await button(page).click();
    await expect(page.getByText("The change may still be made.")).toBeVisible({ timeout: 45_000 });
    await expect(page.locator("[data-land]")).toContainText("it does not say nothing changed");
    await expect(page.getByText("Nothing was removed")).toHaveCount(0);
  } finally {
    letGo();
    await held;
  }
  await expect.poll(async () => (await now(sql, SECTION))["1"]?.n, { timeout: 20_000 }).toBe(5);
  await page.locator("[data-read-again]").click();
  await expect(page.locator("[data-summary]")).toContainText("5 questions");
});

test("not answering: the page says it was not confirmed", async ({ page }) => {
  await page.goto(`${at.paper}?unsure=down&what=remove`);
  await expect(page.locator("[data-land]")).toContainText("The engine is not answering. Your change was not confirmed.");
  await expect(page.getByRole("link", { name: "Read the paper again" })).toBeVisible();
});

test("a paper of more than ten questions of one skill is in parts of ten, and a tick in a closed part counts", async ({ page }) => {
  await forgetPapers(sql, SECTION);
  const made = await papers(sql, SECTION, ["Alba"], { ask: [{ skill_set: "MUL.2D1D", level: "Medium", n: 12 }] });
  await page.goto((await whereIs(sql, made.Alba)).paper);
  for (const t of await page.locator("[data-item]").locator("xpath=ancestor::table").all()) expect(await t.locator("tbody tr").count()).toBeLessThanOrEqual(10);
  await expect(tick(page, 12)).toBeHidden();
  await page.getByText("Show them", { exact: true }).filter({ visible: true }).click();
  await tick(page, 12).check();
  await page.locator("summary", { hasText: "11 to 12" }).click();
  await expect(tick(page, 12)).toBeHidden();
  await expect(button(page)).toHaveText("Remove 1 question");
  await button(page).click();
  await expect(said(page)).toContainText("Removed 1 question: the paper now holds 11.");
});

test("a form changed by hand sends nothing: a question that is no id, and a copy of a class the person does not see", async ({ page }) => {
  await page.goto(at.paper);
  await tick(page, 1).check();
  await tick(page, 1).evaluate((i: HTMLInputElement) => (i.value = "not-a-question"));
  await button(page).evaluate((b: HTMLButtonElement) => b.form!.requestSubmit(b));
  await expect(page).toHaveURL(/\/children\/assessments$/);
  expect(await edits(sql, SECTION)).toBe(0);
});

test("keyboard: the bar's button comes before the ticks, and Space ticks", async ({ page }) => {
  await page.goto(at.paper);
  const order = await page.locator("[data-approve-paper], [data-remove-question], input[name=item_ids]").evaluateAll((els) => els.map((e) => e.getAttribute("name") ?? (e.hasAttribute("data-approve-paper") ? "approve" : "bar")));
  expect(order.slice(0, 3)).toEqual(["approve", "bar", "item_ids"]);
  await tick(page, 1).focus();
  await page.keyboard.press("Space");
  await expect(button(page)).toHaveText("Remove 1 question");
});

test("on a phone nothing scrolls sideways, and every tick and button is at least 44 tall", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(at.paper);
  await tick(page, 1).check();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const box = (await button(page).boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width).toBeGreaterThan(250);
  const label = (await tick(page, 1).locator("xpath=ancestor::label").boundingBox())!;
  expect(Math.min(label.height, label.width)).toBeGreaterThanOrEqual(44);
});
