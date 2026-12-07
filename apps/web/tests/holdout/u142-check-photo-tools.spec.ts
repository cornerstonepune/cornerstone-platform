/**
 * U142 hidden — the photo's toolbar at its edges (ADR 0138 "Ticket design" C): a one-page paper has no page tabs but the same one line of
 * tools; when the page in view was not found (no picture drawn), the page tabs still show so the educator can go to the other page; the
 * zoom buttons in the bar still zoom and Fit still fits; and a phone's ↻ is a full tap target and turns the page. Its own papers (class U142-HID).
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aClass, aWorksheet } from "../rows";
import { SUMS, SUM_ITEMS, aCopy, open, right, seen, wrong, type Made } from "../check-page";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1280, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());

let uday: Made, vani: Made;

test.beforeAll(async ({ browser }) => {
  const kids = await aClass(sql, "U142-HID", "G2", ["Uday", "Vani"]);
  const w = await aWorksheet(sql, { code: "U142-H1", title: "U142 hidden paper", date: "2026-12-01", band: "G2", week: "U142-HWEEK", items: SUM_ITEMS });
  // Uday: one page, one wrong waiting
  uday = await aCopy(sql, browser, { qr: "CSU142H1", child: kids.Uday, on: w, questions: SUMS, wrote: ["84", "73", "95", "83", "82", "44"], reads: [right, wrong("73", 2), seen(3), seen(4), seen(5), seen(6)] });
  // Vani: questions 5 and 6 on page 2 of a file that holds one page, and the only answer waiting is on page 2, so the page in view is not found
  vani = await aCopy(sql, browser, {
    qr: "CSU142H2", child: kids.Vani, on: w, questions: SUMS, wrote: ["84", "85", "95", "83", "70", "44"],
    reads: [seen(1), seen(2), seen(3), seen(4), wrong("70", 5), seen(6)],
    // the engine's own word for a page it found no photograph of (`reading.py`: page_found false); the page fingerprints that once told it are taken as a file is read, which a made copy never is
    more: { 4: { page: 2, file_page: 2, page_found: false }, 5: { page: 2, file_page: 2, page_found: false } },
  });
});

const tools = (page: Page) => page.locator("[data-part=photo-tools]");

test("a one-page paper: no page tabs, and the five tools still on one line", async ({ page }) => {
  await open(page, uday);
  await expect(tools(page)).toHaveCount(1);
  await expect(tools(page).getByRole("group", { name: "Pages of this paper" })).toHaveCount(0);
  const tops = await tools(page).locator("button:visible, a:visible").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
  expect(tops.length).toBe(5);
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(4);
});

test("the page in view was not found: its tabs still show, and Page 1 brings back the picture and all its tools", async ({ page }) => {
  await open(page, vani);
  await expect(page.locator("[data-page-not-found]")).toBeVisible();
  const tabs = page.getByRole("group", { name: "Pages of this paper" });
  await expect(tabs).toHaveCount(1);
  await expect(tabs.getByRole("button", { name: "Page 2" })).toHaveAttribute("aria-pressed", "true");
  await tabs.getByRole("button", { name: "Page 1" }).click();
  await expect(page.locator("[data-page-not-found]")).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Pages of this paper" })).toHaveCount(1);
  await expect(tools(page)).toHaveCount(1);
  await expect(tools(page).getByRole("button", { name: "Turn the page a quarter" })).toBeVisible();
});

test("the zoom buttons in the bar still zoom, say the percent, and Fit fits", async ({ page }) => {
  await open(page, uday);
  const bar = tools(page);
  await bar.getByRole("button", { name: "Fit the picture" }).click();
  await expect(bar.locator("output")).toHaveText("100%");
  await bar.getByRole("button", { name: "Zoom in" }).click();
  await expect(bar.locator("output")).toHaveText("140%");
  await expect(page.locator("[data-zoom]")).toHaveAttribute("data-zoom", "1.40");
  await bar.getByRole("button", { name: "Fit the picture" }).click();
  await expect(bar.locator("output")).toHaveText("100%");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("↻ and ⤢ are full tap targets, and ↻ turns the page", async ({ page }) => {
    await open(page, uday);
    const turnBtn = tools(page).getByRole("button", { name: "Turn the page a quarter" });
    const tap = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--tap")));
    for (const l of [turnBtn, tools(page).getByRole("link", { name: "Open full size" })]) {
      const b = (await l.boundingBox())!;
      expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(tap - 1);
    }
    const turn = Number(await page.locator("[data-zoom]").getAttribute("data-turn"));
    await turnBtn.click();
    await expect(page.locator("[data-zoom]")).toHaveAttribute("data-turn", String((turn + 90) % 360));
  });
});
