/**
 * U141 hidden — section 3's line and the reason under each Result, at their edges (ADR 0138 "Ticket design" B): the tally counts blanks in
 * its own place and follows a press, the person's own words replace the tag under the Result, a row the reader only guessed at says its
 * sentence once (under its box), and the line never carries the "Paper x of y back" that section 1 holds. Its own papers (class U141-HID).
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aClass, aWorksheet } from "../rows";
import { SUMS, SUM_ITEMS, aCopy, blank, mark, note, open, reading, right, row, unsure, wrong, type Made } from "../check-page";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1280, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());

let uma: Made, veer: Made, wren: Made;

test.beforeAll(async ({ browser }) => {
  const kids = await aClass(sql, "U141-HID", "G2", ["Uma", "Veer", "Wren"]);
  const w = await aWorksheet(sql, { code: "U141-H1", title: "U141 hidden paper", date: "2026-12-01", band: "G2", week: "U141-HWEEK", items: SUM_ITEMS });
  const copy = (qr: string, child: string, wrote: string[], reads: Parameters<typeof aCopy>[2]["reads"], more?: Record<number, object>) =>
    aCopy(sql, browser, { qr, child, on: w, questions: SUMS, wrote, reads, more });
  // Uma: 73 read where 85 is right, two blanks the reader stands behind, three it settled (one of them the spot-check)
  uma = await copy("CSU141H1", kids.Uma, ["84", "73", "", "", "82", "44"], [right, wrong("73", 2), blank(3), blank(4), right, right]);
  // Veer: a reading the reader only guessed at (another reader's guess), the rest settled
  veer = await copy("CSU141H2", kids.Veer, ["84", "85", "95", "83", "82", "44"], [unsure("84", 1), right, right, right, right, right], { 0: { guess_by: "read_with_examples with 3 of the child's answers" } });
  // Wren: 73 read where 84 is right, and a blank; the rest settled. The test gives the first a "?", which code cannot mark
  wren = await copy("CSU141H3", kids.Wren, ["73", "", "95", "83", "82", "44"], [wrong("73", 1), blank(2), right, right, right, right]);
});

const summary = (page: Page) => page.locator("[data-summary]");

test("the tally names blanks in their own place, and follows a press", async ({ page }) => {
  await open(page, uma);
  await expect(summary(page)).toHaveText(/^6 read: 3 right · 1 wrong · 2 blank · [34] wait for the educator: Reading correct or Blank on each$/);
  const before = Number(((await summary(page).innerText()).match(/· (\d) wait/) ?? [])[1]);
  // the wrong reading said to be blank: one fewer waits, and the tally moves it from wrong to blank
  await row(page, uma.results[1]).locator("button[data-mark-btn=blank]").click();
  await expect(summary(page)).toHaveText(new RegExp(`^6 read: 3 right · 3 blank · ${before - 1} waits? for the educator: Reading correct or Blank on (it|each)$`));
  // what the person did replaces the tag in the line under the Result
  await expect(note(page, uma.results[1])).toBeVisible();
  await expect(row(page, uma.results[1]).locator("[data-reason] [data-note]")).toHaveCount(1);
  await expect(row(page, uma.results[1]).locator("[data-why]")).toHaveCount(0);
});

test("the line holds the paper's answers only: no place among the papers back, no word for 'you'", async ({ page }) => {
  await open(page, uma);
  await expect(summary(page)).not.toContainText("back");
  await expect(summary(page)).not.toContainText(/\byou\b/);
  await expect(summary(page)).toHaveCount(1);
});

test("a row the reader only guessed at says its sentence once, under its box, and not again under its Result", async ({ page }) => {
  await open(page, veer);
  const id = veer.results[0];
  await expect(row(page, id).locator("[data-reason] [data-why]")).toHaveText("Guess");
  await expect(row(page, id).locator("[data-sentence]")).toHaveCount(1);
  await expect(row(page, id).locator("[data-says]")).toHaveCount(0);
  await expect(summary(page)).toHaveText(/^6 read: .+ · \d waits? for the educator: Reading correct or Blank on (it|each)$/);
});

test("every row that waits and is not a guess carries its sentence; a row that does not wait carries none", async ({ page }) => {
  await open(page, uma);
  // results[1] was said blank by the first test (serial), so it no longer waits; the two blanks still do
  for (const id of [uma.results[2], uma.results[3]]) await expect(row(page, id).locator("[data-reason] [data-says]")).toHaveText(/^Question \d: .+/);
  await expect(page.locator("tr[data-q]:not(:has([data-why])) [data-says]")).toHaveCount(0);
});

test("a guessed row keeps its sentence under its box and never a second one under its Result, after a press too", async ({ page }) => {
  await open(page, veer);
  const id = veer.results[0];
  const sentence = row(page, id).locator("[data-sentence]");
  await expect(sentence).toHaveAttribute("id", `says-${id}`);
  await expect(sentence).toHaveText(/^Question 1: .+/);
  await expect(reading(page, id)).toHaveAttribute("aria-describedby", new RegExp(`\\bsays-${id}\\b`));
  await mark(page, id, "blank").click();
  await expect(note(page, id)).toBeVisible();
  await expect(sentence).toHaveCount(1);
  await expect(row(page, id).locator("[data-says]")).toHaveCount(0);
});

test("some rows wait for Reading correct and some for a number: the line says how many of each", async ({ page }) => {
  await open(page, wren);
  const id = wren.results[0];
  await reading(page, id).fill("?");
  await reading(page, id).press("Tab");
  await expect(row(page, id).locator("[data-mark-error]")).toBeVisible();
  // the blank, the "?" and perhaps the spot-check wait: every one but the "?" can take Reading correct
  const tail = /· ([23]) wait for the educator: Reading correct or Blank on ([12]), type the number or press Blank on 1$/;
  await expect(summary(page)).toHaveText(tail);
  const [, all, press] = (await summary(page).innerText()).match(tail)!;
  expect(Number(press)).toBe(Number(all) - 1);
  await expect(summary(page).locator("[data-waits]")).toHaveText(new RegExp(`^${all} wait for the educator: `));
  await open(page, wren);
  await expect(summary(page)).toHaveText(tail);
});
