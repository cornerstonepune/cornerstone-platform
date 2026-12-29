/**
 * U184 — an assessment's class report and each child's report (ADR 0181, issue #1242, drawing SO-assess-report). Only signed-off papers
 * count; a mark is right, wrong with working shown, wrong, blank or left out; children by Sr. No., never by score; who needs a skill again
 * is grouped by the mistake a person named; printed, never exported.
 *
 * A class of the spec's own (U184-REPORT, Grade 2), children named from tests/fake-names.ts, one class assessment of one library
 * worksheet, three questions read on each copy:
 *   Sr. No. 1 — right, right, right (signed off)
 *   Sr. No. 2 — right, wrong "5" with working shown and the mistake M, blank (signed off)
 *   Sr. No. 3 — right, wrong "9" with the mistake M, right (signed off)
 *   Sr. No. 4 — right, one answer waiting for a person (not signed off)
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { FAKE_FIRST_NAMES } from "./fake-names";
import { EDUCATOR, signedInAs } from "./inventory-fixtures";
import { aClass, aPerson, aReadPaper, type Read } from "./rows";
import { isoWeek } from "../lib/week";

test.use({ viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SECTION = "U184-REPORT";
const BOARD = `/children/assessments?class=${SECTION}`;
const [ANU, BEN, CIA, DEV] = FAKE_FIRST_NAMES;
const QR = { 1: "CS184A01", 2: "CS184A02", 3: "CS184A03", 4: "CS184A04" } as const;
let mistake = ""; // the named mistake's name, as the school's list words it

test.beforeAll(async () => {
  const kids = await aClass(sql, SECTION, "G2", [ANU, BEN, CIA, DEV]);
  const [{ tenant }] = await sql<{ tenant: string }[]>`select tenant_id as tenant from child_now where id = ${kids[ANU]}`;
  const [ws] = await sql<{ id: string; item_ids: string[] }[]>`
    select id, item_ids from sheet_template
    where source = 'library' and retired_at is null and band = 'G2' and array_length(item_ids, 1) >= 3 order by code limit 1`;
  if (!ws) throw new Error("needs a library worksheet of Grade 2 with three questions");
  const [m] = await sql<{ code: string; name: string }[]>`select code, name from misconception order by code limit 1`;
  mistake = m.name;
  const items = ws.item_ids.slice(0, 3);
  const by = "e2e@cornerstone.test";
  const copies: [keyof typeof QR, string, Read[], boolean][] = [
    [1, kids[ANU], [{ status: "correct", key: true }, { status: "correct", key: true }, { status: "correct", key: true }], true],
    [2, kids[BEN], [{ status: "correct", key: true }, { status: "wrong", read: "5", checkedBy: by }, { status: "blank", checkedBy: by }], true],
    [3, kids[CIA], [{ status: "correct", key: true }, { status: "wrong", read: "9", checkedBy: by }, { status: "correct", key: true }], true],
    [4, kids[DEV], [{ status: "correct", key: true }, { status: "needs_teacher", read: "7", why: "under the confidence floor" }], false],
  ];
  for (const [roll, child, reads, signOff] of copies) {
    const qr = QR[roll];
    await sql`
      insert into sheet_instance (tenant_id, qr_code, sheet_template_id, child_id, week, section, kind, print_status, approved_by, approved_at)
      select ${tenant}, ${qr}, ${ws.id}, ${child}, to_date(${isoWeek()}, 'IYYY-"W"IW'), ${SECTION}, 'assessment', 'printed', 'u184', now()
      where not exists (select 1 from sheet_instance where qr_code = ${qr})`;
    // signed off once: evidence is append-only, so a second run reads the first run's papers
    const [done] = await sql`select 1 from sheet_instance si join capture c on c.sheet_instance_id = si.id and c.superseded_by is null
                             join item_result r on r.capture_id = c.id and r.state = 'confirmed' where si.qr_code = ${qr} limit 1`;
    if (done) continue;
    const p = await aReadPaper(sql, { qr, child, template: ws.id, items, reads });
    if (roll === 2) await sql`update item_result set working_shown = 'full', misconception_codes = ${[m.code]} where id = ${p.results[1]}`;
    if (roll === 3) await sql`update item_result set misconception_codes = ${[m.code]} where id = ${p.results[1]}`;
    if (signOff) await sql`select confirm_results(${child}::uuid, ${by}, ${p.capture}::uuid)`;
  }
});
test.afterAll(async () => {
  await sql.end();
});

/** The assessment's full page, as the board's panel links it. */
async function assessmentPage(page: Page): Promise<string> {
  await page.goto(BOARD);
  // the paper's name in the one table opens its own page (ADR 0213 batch B2)
  const href = (await page.locator("a[data-assessment-row]").first().getAttribute("href"))!;
  expect(href).toMatch(/^\/children\/assessments\/assessment~U184-REPORT~/);
  return href;
}
const marksOf = (page: Page, roll: string) => page.locator(`[data-report-grid] [data-row="${roll}"] [data-mark]`);

test("1. the class report opens from the Results tab and counts only the signed-off papers", async ({ page }) => {
  const href = await assessmentPage(page);
  await page.goto(`${href}?tab=results`);
  await page.locator("[data-class-report]").first().click();
  await expect(page).toHaveURL(new RegExp(`${href.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/report$`));
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator('[data-stat="settled"]')).toContainText("3 of 4");
  await expect(page.locator('[data-stat="right"]')).toContainText("6 of 9");
  await expect(page.locator('[data-stat="working"]')).toContainText("1");
  await expect(page.locator('[data-stat="blank"]')).toContainText("1");
  // the paper not signed off is named, with the way to check it, and is in no number
  await expect(page.locator("[data-report-waiting]")).toContainText("Sr. No. 4");
  await expect(page.locator("[data-report-waiting] a").first()).toHaveAttribute("href", `${href}/4`);
});

test("1b. question by question: each question's right answers and its commonest named mistake", async ({ page }) => {
  await page.goto(`${await assessmentPage(page)}/report`);
  const tiles = page.locator("[data-question]");
  await expect(tiles).toHaveCount(3);
  await expect(tiles.nth(0).locator("[data-q-right]")).toHaveText("3 of 3 right");
  await expect(tiles.nth(1).locator("[data-q-right]")).toHaveText("1 of 3 right");
  await expect(tiles.nth(1).locator("[data-q-mistake]")).toContainText(`${mistake} · 2`);
  await expect(tiles.nth(2).locator("[data-q-right]")).toHaveText("2 of 3 right");
});

test("1c. children x questions: a row a signed-off child, by Sr. No. never by score, each mark one of five", async ({ page }) => {
  await page.goto(`${await assessmentPage(page)}/report`);
  // Sr. No. order although Sr. No. 1 scored highest and Sr. No. 2 lowest: no rank
  await expect(page.locator("[data-report-grid] [data-row]")).toHaveCount(3);
  expect(await page.locator("[data-report-grid] [data-row]").evaluateAll((rs) => rs.map((r) => r.getAttribute("data-row")))).toEqual(["1", "2", "3"]);
  expect(await marksOf(page, "1").evaluateAll((cs) => cs.map((c) => c.getAttribute("data-mark")))).toEqual(["right", "right", "right"]);
  expect(await marksOf(page, "2").evaluateAll((cs) => cs.map((c) => c.getAttribute("data-mark")))).toEqual(["right", "working", "blank"]);
  expect(await marksOf(page, "3").evaluateAll((cs) => cs.map((c) => c.getAttribute("data-mark")))).toEqual(["right", "wrong", "right"]);
  await expect(page.locator('[data-report-grid] [data-row="2"]')).toContainText("1/3");
  await expect(page.locator('[data-report-grid] [data-row="2"]')).toContainText(BEN);
});

test("1d. by skill: who needs it again, grouped by the mistake a person named", async ({ page }) => {
  await page.goto(`${await assessmentPage(page)}/report`);
  const again = page.locator("[data-skill] [data-again]");
  await expect(again.filter({ hasText: mistake })).toContainText(/Sr\. No\. 2( \S+)?, 3/);
  // Sr. No. 1 got everything right: never in a "needs it again" line
  await expect(again.filter({ hasText: "Sr. No. 1" })).toHaveCount(0);
});

test("2. a child's report: every question with what they wrote, the right answer, the mark and the mistake", async ({ page }) => {
  const href = await assessmentPage(page);
  await page.goto(`${href}/report`);
  await page.locator('[data-report-grid] [data-row="2"] a').first().click();
  await expect(page).toHaveURL(new RegExp(`/report/2$`));
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator('[data-stat="right"]')).toContainText("1 of 3");
  const answers = page.locator("[data-answer]");
  await expect(answers).toHaveCount(3);
  expect(await answers.locator("[data-mark]").evaluateAll((cs) => cs.map((c) => c.getAttribute("data-mark")))).toEqual(["right", "working", "blank"]);
  await expect(answers.nth(1)).toContainText("5");
  await expect(answers.nth(1)).toContainText(mistake);
  await expect(answers.nth(1)).toContainText("wrong, working shown");
});

test("2b. a copy not signed off has no report yet: it says so and leads to its check", async ({ page }) => {
  const href = await assessmentPage(page);
  await page.goto(`${href}/report/4`);
  await expect(page.locator("[data-not-settled]")).toContainText("Not signed off yet");
  await expect(page.locator("[data-not-settled] a").first()).toHaveAttribute("href", `${href}/4`);
  await expect(page.locator("[data-answer]")).toHaveCount(0);
  await expect(page.locator('[data-stat="right"]')).toHaveCount(0);
});

test("3. print every child: one report a signed-off child, in Sr. No. order", async ({ page }) => {
  const href = await assessmentPage(page);
  await page.goto(`${href}/report`);
  await expect(page.getByRole("button", { name: /Print/ }).first()).toBeVisible();
  await page.goto(`${href}/report/print`);
  expect(await page.locator("[data-child-report]").evaluateAll((rs) => rs.map((r) => r.getAttribute("data-child-report")))).toEqual(["1", "2", "3"]);
});

test("4. refused: an educator who does not teach the class cannot open its report", async ({ browser, page }) => {
  const href = await assessmentPage(page);
  await aPerson(sql, EDUCATOR); // the inventory's educator, who teaches another class (U70), not this one
  const context = await signedInAs(browser, "educator", { width: 1280, height: 900 });
  const other = await context.newPage();
  for (const url of [`${href}/report`, `${href}/report/2`, `${href}/report/print`]) {
    await other.goto(url);
    await expect(other.getByText("This page could not be found."), url).toBeVisible();
    await expect(other.locator("[data-report-grid], [data-answer], [data-child-report]"), url).toHaveCount(0);
  }
  await context.close();
});
