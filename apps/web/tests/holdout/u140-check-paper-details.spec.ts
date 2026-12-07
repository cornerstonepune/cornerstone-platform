/**
 * U140 hidden — section 1, Paper details, at its edges (ADR 0138 "Ticket design" A): the first paper back has no way back, the child's later
 * paper walks back to the earlier one, the count is the paper's own assessment's, the section comes before the signed-off notice, and the
 * scan's facts keep their words. Its own papers (class U140-HID), so it runs alone.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aClass, aWorksheet } from "../rows";
import { SUMS, SUM_ITEMS, aCopy, open, right, seen, type Made } from "../check-page";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1280, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());

let dev: Made, esha: Made, devLater: Made;

test.beforeAll(async ({ browser }) => {
  const kids = await aClass(sql, "U140-HID", "G2", ["Dev", "Esha"]);
  const w = await aWorksheet(sql, { code: "U140-H1", title: "U140 hidden paper", date: "2026-12-01", band: "G2", week: "U140-HWEEK", items: SUM_ITEMS });
  const later = await aWorksheet(sql, { code: "U140-H2", title: "U140 hidden later paper", date: "2026-12-02", band: "G2", week: "U140-HWEEK", items: SUM_ITEMS });
  const wrote = ["84", "85", "95", "83", "82", "44"];
  const copy = (on: typeof w, qr: string, child: string) => aCopy(sql, browser, { qr, child, on, questions: SUMS, wrote, reads: SUMS.map((_, i) => (i ? right : seen(1))) });
  dev = await copy(w, "CSU140H1", kids.Dev);
  esha = await copy(w, "CSU140H2", kids.Esha);
  await sql`select confirm_results(${kids.Esha}::uuid, 'rows.ts', ${esha.capture}::uuid)`;
  devLater = await copy(later, "CSU140H3", kids.Dev);
});

const details = (page: Page) => page.getByRole("region", { name: "Paper details" });
const dd = (page: Page, term: string) => details(page).locator("dt", { hasText: new RegExp(`^${term}$`) }).locator("xpath=following-sibling::dd[1]");
const walk = (page: Page) => page.getByLabel("This child's papers");

test("the first paper back has no way back, and the way on lands on the next", async ({ page }) => {
  await open(page, dev);
  await expect(details(page)).toContainText("Paper 1 of 2 back");
  await expect(details(page).locator("[data-prev-back]")).toHaveCount(0);
  await details(page).locator("[data-next-back]").click();
  await expect(dd(page, "Sheet")).toHaveText("CSU140H2");
});

test("the child's later paper walks back to the earlier one, by its own place", async ({ page }) => {
  await open(page, devLater);
  await expect(walk(page)).toContainText("This child's other papers: 2 in all");
  await expect(walk(page).getByRole("link", { name: /next \(/ })).toHaveCount(0);
  await walk(page).getByRole("link", { name: "← previous (1 of 2)" }).click();
  await expect(dd(page, "Sheet")).toHaveText("CSU140H1");
});

test("the count is the paper's own assessment's papers back, never another's", async ({ page }) => {
  await open(page, devLater);
  await expect(dd(page, "Signed off in this assessment")).toHaveText("0 of 1 papers back");
  await expect(details(page)).toContainText("Paper 1 of 1 back");
  await expect(details(page).locator("[data-prev-back], [data-next-back]")).toHaveCount(0);
});

test("on a signed-off paper the section still comes first, before the notice of the papers back", async ({ page }) => {
  await open(page, esha);
  await expect(page.locator("[data-part=this-paper] > :first-child")).toHaveAttribute("data-section", "details");
  await expect(dd(page, "This paper")).toHaveText("Signed off");
  await expect(dd(page, "Signed off in this assessment")).toHaveText("1 of 2 papers back");
  await expect(dd(page, "QR")).toHaveText("read, and it belongs to this assessment");
  // the old scan region is gone: its facts live in section 1 only
  await expect(page.getByRole("region", { name: "This scan" })).toHaveCount(0);
});

// a child with two copies of one assessment back (an earlier paper done twice): both share the child's address, so the way through the papers
// back skips the twin and never leads to the page already open (review of PR 1013)
test("a twin copy at the same Sr. No. is never the way on or back", async ({ browser, page }) => {
  const kids = await aClass(sql, "U140-TWN", "G2", ["Fay", "Gus"]);
  const w = await aWorksheet(sql, { code: "U140-T1", title: "U140 twin paper", date: "2026-12-01", band: "G2", week: "U140-TWEEK", items: SUM_ITEMS });
  const copy = (qr: string, child: string) => aCopy(sql, browser, { qr, child, on: w, questions: SUMS, wrote: ["84", "85", "95", "83", "82", "44"], reads: SUMS.map((_, i) => (i ? right : seen(1))) });
  const fay = await copy("CSU140T1", kids.Fay);
  await copy("CSU140T2", kids.Fay);
  const gus = await copy("CSU140T3", kids.Gus);
  await open(page, fay);
  await expect(details(page)).toContainText(/Paper \d of 3 back/);
  await expect(details(page).locator("[data-prev-back]")).toHaveCount(0);
  await details(page).locator("[data-next-back]").click();
  await expect(dd(page, "Sheet")).toHaveText("CSU140T3");
  await open(page, gus);
  await details(page).locator("[data-prev-back]").click();
  await expect(dd(page, "Child")).toContainText("Roll 1"); // the roll is a chip beside the name (S22 R7, ADR 0155)
});
