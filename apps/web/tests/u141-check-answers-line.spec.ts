/**
 * U141 — section 3 of the Check page, the answers (ADR 0138 "Ticket design" B): a heading "3 · The answers" and one line straight on the
 * table that says how the paper stands and what waits for the educator. The three lines that stood above the table are gone, and so is the
 * Why column: why a row waits is a second line under its Result. Its own papers (class U141-CHK), so it runs alone.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aClass, aWorksheet } from "./rows";
import { SUMS, SUM_ITEMS, aCopy, blank, chip, open, reading, right, row, seen, unsure, wrong, type Made } from "./check-page";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1280, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());

let ravi: Made, sona: Made, tara: Made, uma: Made;

test.beforeAll(async ({ browser }) => {
  const kids = await aClass(sql, "U141-CHK", "G2", ["Ravi", "Sona", "Tara", "Uma"]);
  const w = await aWorksheet(sql, { code: "U141-A", title: "U141 paper", date: "2026-12-01", band: "G2", week: "U141-WEEK", items: SUM_ITEMS });
  const copy = (qr: string, child: string, wrote: string[], reads: Parameters<typeof aCopy>[2]["reads"]) =>
    aCopy(sql, browser, { qr, child, on: w, questions: SUMS, wrote, reads });
  // Ravi: the reader unsure of 84, 73 read where the child wrote 85, a blank, and three it settled (one of them the spot-check): 4 wait
  ravi = await copy("CSU141R1", kids.Ravi, ["84", "85", "", "83", "82", "44"], [unsure("84", 1), wrong("73", 2), blank(3), right, right, right]);
  // Sona: 73 read where 84 is right; the other five looked at by a person, so only that one waits
  sona = await copy("CSU141S2", kids.Sona, ["73", "85", "95", "83", "82", "44"], [wrong("73", 1), seen(2), seen(3), seen(4), seen(5), seen(6)]);
  // Tara: as Sona; the one that waits is given a "?" in the test, which code cannot mark
  tara = await copy("CSU141T3", kids.Tara, ["73", "85", "95", "83", "82", "44"], [wrong("73", 1), seen(2), seen(3), seen(4), seen(5), seen(6)]);
  // Uma: as Sona, kept for the tag test (the Sona test above brings hers to nothing, and the file runs in order)
  uma = await copy("CSU141U4", kids.Uma, ["73", "85", "95", "83", "82", "44"], [wrong("73", 1), seen(2), seen(3), seen(4), seen(5), seen(6)]);
});

const summary = (page: Page) => page.locator("[data-summary]");

test("section 3 is a heading and one line straight on the table; the lines that stood above it are gone", async ({ page }) => {
  await open(page, ravi);
  await expect(page.getByRole("heading", { level: 2, name: "3 · The answers" })).toBeVisible();
  await expect(summary(page)).toHaveText(/^6 read: .+ · 4 wait for the educator: Reading correct or Blank on each$/);
  await expect(page.locator("[data-part=standing], [data-take], [data-how], [data-says-focus]")).toHaveCount(0);
  // heading, then the line, then the table: nothing between the line and the table it speaks of
  const order = await page.evaluate(() => {
    const h = [...document.querySelectorAll("h2")].find((e) => e.textContent === "3 · The answers")!;
    const s = document.querySelector("[data-summary]")!;
    const t = document.querySelector("[data-block=PaperChecker] table")!;
    const before = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    return before(h, s) && before(s, t);
  });
  expect(order).toBe(true);
});

test("one answer waits: the line says it in the singular, and Reading correct brings it to nothing", async ({ page }) => {
  await open(page, sona);
  await expect(summary(page)).toHaveText("6 read: 5 right · 1 wrong · 1 waits for the educator: Reading correct or Blank on it");
  await row(page, sona.results[0]).locator("button[data-accept]").click();
  await expect(summary(page)).toHaveText("6 read: 5 right · 1 wrong · nothing waits for the educator");
});

test("no Why column: why a row waits is the second line under its Result", async ({ page }) => {
  await open(page, ravi);
  const head = page.locator("[data-block=PaperChecker] table thead");
  await expect(head).toContainText(/Q\s*Question\s*Correct\s+answer\s*Child\s+wrote\s*System\s+read\s*·\s*type\s+to\s+fix\s*Result\s*Action/);
  await expect(head).not.toContainText("Why");
  const id = ravi.results[1];
  // the reason sits in the same cell as the result's chip, under it, and keeps the id the box is described by
  const result = row(page, id).locator("td", { has: page.locator("[data-chip]") });
  await expect(result.locator("[data-reason]")).toHaveAttribute("id", `said-${id}`);
  await expect(result.locator("[data-reason] [data-why]")).toHaveText("Read as wrong");
  await expect(result.locator("[data-reason] [data-why]")).toHaveAttribute("title", /a wrong answer\. Every wrong answer is checked by a person before it counts\.$/);
  await expect(result.locator("[data-reason] [data-says]")).toHaveText("Question 2: The reader read 73, a wrong answer. Every wrong answer is checked by a person before it counts.");
  const [chipBox, reasonBox] = [await result.locator("[data-chip]").locator("..").boundingBox(), await result.locator("[data-reason]").boundingBox()];
  expect(reasonBox!.y).toBeGreaterThanOrEqual(chipBox!.y + chipBox!.height - 1);
});

test("in a 1280 window no column heading is cut, and the table fits (S22 R7: 'Correct answe' was cut on live)", async ({ page }) => {
  await open(page, ravi);
  const cut = await page.locator("[data-block=PaperChecker] table thead th").evaluateAll((ths) => ths.filter((th) => th.scrollWidth > th.clientWidth + 1).map((th) => th.textContent));
  expect(cut).toEqual([]);
  const fits = await page.locator("[data-block=PaperChecker] table").evaluate((t) => t.scrollWidth <= t.parentElement!.clientWidth + 1);
  expect(fits).toBe(true);
});

test("what waits is said in the waiting colour, as the drawing's tag; nothing waiting is said plainly", async ({ page }) => {
  await open(page, uma);
  // S22 R2: "◷ 16 wait for the educator: …" is a tag in the waiting tone; the tag is the kit's Tag of "wait"
  const waits = summary(page).locator("[data-waits]");
  await expect(waits).toHaveText("1 waits for the educator: Reading correct or Blank on it");
  await expect(waits.locator("> span")).toHaveClass(/var\(--state-wait-bg\)/);
  await row(page, uma.results[0]).locator("button[data-accept]").click();
  await expect(summary(page)).toHaveText("6 read: 5 right · 1 wrong · nothing waits for the educator");
  await expect(summary(page).locator("[data-waits]")).toHaveCount(0);
});

test("a row that waits for a number typed (its tag says Type a number) is not told to press Reading correct", async ({ page }) => {
  await open(page, tara);
  const id = tara.results[0];
  await reading(page, id).fill("?");
  await reading(page, id).press("Tab");
  await expect(chip(page, id)).toHaveText("Not marked");
  const line = "6 read: 5 right · 1 no mark yet · 1 waits for the educator: type the number or press Blank on it";
  await expect(summary(page)).toHaveText(line);
  // the page opened again says the same: the row's tag and the line agree
  await open(page, tara);
  await expect(row(page, id).locator("[data-why]")).toHaveText("Type a number");
  await expect(summary(page)).toHaveText(line);
});
