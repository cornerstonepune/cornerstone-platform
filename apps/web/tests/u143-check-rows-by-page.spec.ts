/**
 * U143 — the answers' rows grouped by page when nothing waits (ADR 0138 "Ticket design" E): a paper with nothing left for the educator
 * shows every row, under one open heading a page ("Page 1 · questions 1–4"), with nothing to press to see them. A paper with rows that
 * wait keeps today's two groups: what needs the educator's eye, then what the system read and marked. Its own papers (class U143-CHK).
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aClass, aWorksheet } from "./rows";
import { SUMS, SUM_ITEMS, aCopy, open, row, seen, wrong, type Made } from "./check-page";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1280, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());

let uma: Made, vir: Made;

test.beforeAll(async ({ browser }) => {
  const kids = await aClass(sql, "U143-CHK", "G2", ["Uma", "Vir"]);
  const w = await aWorksheet(sql, { code: "U143-A", title: "U143 paper", date: "2026-12-01", band: "G2", week: "U143-WEEK", items: SUM_ITEMS });
  const two = { 4: { page: 2, file_page: 2 }, 5: { page: 2, file_page: 2 } }; // questions 5 and 6 on page 2
  // Uma: every answer looked at by a person, so nothing waits
  uma = await aCopy(sql, browser, { qr: "CSU143U1", child: kids.Uma, on: w, questions: SUMS, wrote: ["84", "85", "95", "83", "82", "44"], reads: SUMS.map((_, i) => seen(i + 1)), more: two });
  // Vir: 73 read where 84 is right, so one waits
  vir = await aCopy(sql, browser, { qr: "CSU143V2", child: kids.Vir, on: w, questions: SUMS, wrote: ["73", "85", "95", "83", "82", "44"], reads: [wrong("73", 1), seen(2), seen(3), seen(4), seen(5), seen(6)], more: two });
});

const heads = (page: Page) => page.locator("[data-block=PaperChecker] table tr[data-fold]");

test("nothing waits: one open heading a page, every row shown, nothing to press to see them", async ({ page }) => {
  await open(page, uma);
  await expect(heads(page)).toHaveCount(2);
  await expect(heads(page).nth(0)).toHaveText("Page 1 · questions 1–4");
  await expect(heads(page).nth(1)).toHaveText("Page 2 · questions 5–6");
  for (const h of await heads(page).all()) await expect(h).toHaveAttribute("data-fold", "open");
  for (const id of uma.results) await expect(row(page, id)).toBeVisible();
  await expect(page.getByRole("button", { name: "Show them" })).toHaveCount(0);
  await expect(page.locator("[data-block=PaperChecker] table")).not.toContainText("read and marked by the system");
});

test("something waits: the two groups stay, what waits first, and no page headings", async ({ page }) => {
  await open(page, vir);
  await expect(heads(page)).toHaveCount(2);
  await expect(heads(page).nth(0)).toContainText("1 need your eye");
  await expect(heads(page).nth(1)).toContainText("5 read and marked by the system");
  await expect(heads(page).filter({ hasText: /^Page \d/ })).toHaveCount(0);
  await expect(row(page, vir.results[0])).toBeVisible();
});
