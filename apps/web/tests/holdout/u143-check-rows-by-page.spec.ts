/**
 * U143 hidden — rows by page, at their edges (ADR 0138 "Ticket design" E): a page of one question says "question 6", each row sits under
 * its own page's heading, a signed-off paper shows its read-only rows by page with nothing to press, and rows that wait on two pages keep
 * the one "need your eye" group in page order, with no page headings. Its own papers (class U143-HID).
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aClass, aWorksheet } from "../rows";
import { SUMS, SUM_ITEMS, aCopy, blank, open, reading, row, seen, wrong, type Made } from "../check-page";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1280, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());

let wes: Made, xia: Made, yash: Made;

test.beforeAll(async ({ browser }) => {
  const kids = await aClass(sql, "U143-HID", "G2", ["Wes", "Xia", "Yash"]);
  const w = await aWorksheet(sql, { code: "U143-H1", title: "U143 hidden paper", date: "2026-12-01", band: "G2", week: "U143-HWEEK", items: SUM_ITEMS });
  const all = SUMS.map((_, i) => seen(i + 1));
  const wrote = ["84", "85", "95", "83", "82", "44"];
  // Wes: nothing waits; question 6 alone on page 2
  wes = await aCopy(sql, browser, { qr: "CSU143H1", child: kids.Wes, on: w, questions: SUMS, wrote, reads: all, more: { 5: { page: 2, file_page: 2 } } });
  // Xia: one page, every answer looked at, and the paper signed off
  xia = await aCopy(sql, browser, { qr: "CSU143H2", child: kids.Xia, on: w, questions: SUMS, wrote, reads: all });
  await sql`select confirm_results(${kids.Xia}::uuid, 'rows.ts', ${xia.capture}::uuid)`;
  // Yash: a wrong on page 1 and a blank on page 2 wait
  yash = await aCopy(sql, browser, {
    qr: "CSU143H3", child: kids.Yash, on: w, questions: SUMS, wrote: ["84", "73", "95", "83", "", "44"],
    reads: [seen(1), wrong("73", 2), seen(3), seen(4), blank(5), seen(6)], more: { 4: { page: 2, file_page: 2 }, 5: { page: 2, file_page: 2 } },
  });
});

const heads = (page: Page) => page.locator("[data-block=PaperChecker] table tr[data-fold]");
/** the heading row the given answer's row sits under */
const headOf = (page: Page, id: string) =>
  row(page, id).evaluate((tr) => tr.closest("tbody")!.previousElementSibling!.querySelector("tr[data-fold]")!.textContent!.trim());

test("a page of one question says 'question 6', and each row sits under its own page's heading", async ({ page }) => {
  await open(page, wes);
  await expect(heads(page)).toHaveCount(2);
  await expect(heads(page).nth(0)).toHaveText("Page 1 · questions 1–5");
  await expect(heads(page).nth(1)).toHaveText("Page 2 · question 6");
  for (const id of wes.results.slice(0, 5)) expect(await headOf(page, id)).toBe("Page 1 · questions 1–5");
  expect(await headOf(page, wes.results[5])).toBe("Page 2 · question 6");
});

test("a signed-off paper shows its rows by page, read-only, with nothing to press to see them", async ({ page }) => {
  await open(page, xia);
  await expect(heads(page)).toHaveCount(1);
  await expect(heads(page)).toHaveText("Page 1 · questions 1–6");
  await expect(heads(page)).toHaveAttribute("data-fold", "open");
  await expect(page.getByRole("button", { name: "Show them" })).toHaveCount(0);
  for (const id of xia.results) {
    await expect(row(page, id)).toBeVisible();
    await expect(reading(page, id)).toBeDisabled();
  }
});

test("rows that wait on two pages stay one group in page order, with no page headings", async ({ page }) => {
  await open(page, yash);
  await expect(heads(page).nth(0)).toContainText("2 need your eye");
  await expect(heads(page).filter({ hasText: /^Page \d/ })).toHaveCount(0);
  const [two, five] = [yash.results[1], yash.results[4]];
  expect(await headOf(page, two)).toMatch(/^2 need your eye/);
  expect(await headOf(page, five)).toMatch(/^2 need your eye/);
  const order = await page.locator("[data-block=PaperChecker] table tr[data-q]").evaluateAll((trs) => trs.map((t) => t.getAttribute("data-q")));
  expect(order.indexOf(two)).toBeLessThan(order.indexOf(five));
});
