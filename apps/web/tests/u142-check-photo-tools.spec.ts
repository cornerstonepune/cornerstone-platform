/**
 * U142 — section 2 of the Check page, the page as photographed (ADR 0138 "Ticket design" C): a heading "2 · The page as photographed" on
 * every width and the photo's tools on one line: the pages as one segmented control, then − % + Fit, ↻ and ⤢. A phone keeps the pages, ↻
 * and ⤢ but no zoom buttons (it pinches and drags), and its photo is not sticky. Its own papers (class U142-CHK), so it runs alone.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aClass, aWorksheet } from "./rows";
import { SUMS, SUM_ITEMS, aCopy, blank, open, right, seen, wrong, type Made } from "./check-page";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1280, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());

let tara: Made;

test.beforeAll(async ({ browser }) => {
  const kids = await aClass(sql, "U142-CHK", "G2", ["Tara"]);
  const w = await aWorksheet(sql, { code: "U142-A", title: "U142 paper", date: "2026-12-01", band: "G2", week: "U142-WEEK", items: SUM_ITEMS });
  // Tara: a two-page paper (questions 5 and 6 on page 2), a wrong and a blank waiting on page 1
  tara = await aCopy(sql, browser, {
    qr: "CSU142T1", child: kids.Tara, on: w, questions: SUMS, wrote: ["84", "73", "", "83", "82", "44"],
    reads: [right, wrong("73", 2), blank(3), seen(4), seen(5), seen(6)],
    more: { 4: { page: 2, file_page: 2 }, 5: { page: 2, file_page: 2 } },
  });
});

const tools = (page: Page) => page.locator("[data-part=photo-tools]");
const heading = (page: Page) => page.getByRole("heading", { level: 2, name: "2 · The page as photographed" });

test("section 2 is a heading and one toolbar: pages, then − % + Fit, ↻, ⤢", async ({ page }) => {
  await open(page, tara);
  await expect(heading(page)).toBeVisible();
  await expect(tools(page)).toHaveCount(1);
  const bar = tools(page);
  const pages = bar.getByRole("group", { name: "Pages of this paper" });
  await expect(pages.getByRole("button")).toHaveCount(2);
  await expect(pages.getByRole("button", { name: "Page 1" })).toHaveAttribute("aria-pressed", "true");
  await expect(pages.getByRole("button", { name: "Page 2" })).toHaveAttribute("aria-pressed", "false");
  for (const name of ["Zoom out", "Zoom in", "Fit the picture", "Turn the page a quarter"]) await expect(bar.getByRole("button", { name, exact: true })).toBeVisible();
  await expect(bar.getByRole("link", { name: "Open full size", exact: true })).toHaveAttribute("href", /^\/api\/scan\/[0-9a-f-]{36}\/1$/);
  await expect(bar.locator("[data-page-open]")).toHaveCount(1);
  await expect(bar.locator("output")).toHaveText(/^\d+%$/); // the picture follows the row in focus, so it need not open at 100%
  // in this order, left to right
  const xs = await Promise.all(
    [pages.getByRole("button", { name: "Page 2" }), bar.getByRole("button", { name: "Zoom out" }), bar.getByRole("button", { name: "Fit the picture" }),
      bar.getByRole("button", { name: "Turn the page a quarter" }), bar.getByRole("link", { name: "Open full size" })].map(async (l) => (await l.boundingBox())!.x),
  );
  expect(xs).toEqual([...xs].sort((a, b) => a - b));
});

test("at 1280 every tool sits on one line, inside the photo's column", async ({ page }) => {
  await open(page, tara);
  const boxes = await tools(page).locator("button:visible, a:visible").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ top: r.top, right: r.right })));
  expect(boxes.length).toBe(7); // Page 1, Page 2, −, +, Fit, ↻, ⤢
  const tops = boxes.map((b) => b.top);
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(4);
  const column = (await page.locator("[data-view=paper]").boundingBox())!;
  expect(Math.max(...boxes.map((b) => b.right))).toBeLessThanOrEqual(column.x + column.width + 1);
});

test("a page button turns the picture to that page", async ({ page }) => {
  await open(page, tara);
  const pages = tools(page).getByRole("group", { name: "Pages of this paper" });
  await pages.getByRole("button", { name: "Page 2" }).click();
  await expect(pages.getByRole("button", { name: "Page 2" })).toHaveAttribute("aria-pressed", "true");
  await expect(tools(page).getByRole("link", { name: "Open full size" })).toHaveAttribute("href", /^\/api\/scan\/[0-9a-f-]{36}\/2$/);
});

test("↻ turns the page a quarter; the word Rotate and the old small heading are gone", async ({ page }) => {
  await open(page, tara);
  const turn = Number(await page.locator("[data-zoom]").getAttribute("data-turn"));
  await tools(page).getByRole("button", { name: "Turn the page a quarter" }).click();
  await expect(page.locator("[data-zoom]")).toHaveAttribute("data-turn", String((turn + 90) % 360));
  await expect(page.getByRole("button", { name: /Rotate/ })).toHaveCount(0);
  await expect(page.locator("h3", { hasText: "The page as photographed" })).toHaveCount(0);
});

test("on a laptop the photo stays sticky beside the answers", async ({ page }) => {
  await open(page, tara);
  expect(await page.locator("[data-view=paper]").evaluate((e) => getComputedStyle(e).position)).toBe("sticky");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the heading, the pages, ↻ and ⤢ show; no zoom buttons; the photo is not sticky", async ({ page }) => {
    await open(page, tara);
    await expect(heading(page)).toBeVisible();
    const bar = tools(page);
    await expect(bar.getByRole("group", { name: "Pages of this paper" }).getByRole("button", { name: "Page 1" })).toBeVisible();
    await expect(bar.getByRole("button", { name: "Turn the page a quarter" })).toBeVisible();
    await expect(bar.getByRole("link", { name: "Open full size" })).toBeVisible();
    for (const name of ["Zoom out", "Zoom in", "Fit the picture"]) await expect(bar.getByRole("button", { name, exact: true })).toBeHidden();
    expect(await page.locator("[data-view=paper]").evaluate((e) => getComputedStyle(e).position)).not.toBe("sticky");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});
