/**
 * U137 — a tick on every row that waits, and the sign-off always in view. Nimish, 4 Dec 2026, on a real paper of 18 answers: "i am unable
 * to do anything here; shouldnt there be an actionable here ? just a drop down stating or a checkmark validating the action required on
 * the question". Confirming a reading was Enter in its box, which nothing on the row said; the sign-off bar was below 18 rows.
 *
 * The paper is the test's own (tests/check-page.ts): one child's copy of 18 sums. The reader was unsure of most, read one wrong, and did
 * not find one.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aClass, aWorksheet } from "./rows";
import { ME, aCopy, at, chip, lost, open, reading, row, shoot, signOff, stored, wrong, type Made } from "./check-page";

// Not @core: the browser core is at its budget of 120. The nightly suite runs it.
test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1280, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());
const db = stored(sql);

const N = 18;
const sums = Array.from({ length: N }, (_, i) => `${20 + i} + ${11 + i}`);
const answer = (i: number) => String(31 + 2 * i);
let paper: Made;

test.beforeAll(async ({ browser }) => {
  const kids = await aClass(sql, "U137-TICK", "G2", ["Tara"]);
  const w = await aWorksheet(sql, { code: "U137-A", title: "U137 paper", date: "2026-12-04", band: "G2", week: "U137-WEEK", items: sums.map((expr, i) => ({ n: i + 1, page: 1, expr, question: expr })) });
  const box = (n: number) => ({ box: at(n, N), boxes: 1 });
  paper = await aCopy(sql, browser, {
    qr: "CSU137T1", child: kids.Tara, on: w, questions: sums, wrote: sums.map((_, i) => (i === 2 ? "" : answer(i))),
    // question 2 read wrong (the reader stands behind it), question 3 not found, the rest the reader was unsure of
    reads: sums.map((_, i) => (i === 1 ? wrong("99", 2) : i === 2 ? lost : { status: "unreadable", why: "under the confidence floor", guess: answer(i), ...box(i + 1) })),
  });
});

const tick = (page: Page, id: string) => row(page, id).locator("[data-tick]");
const count = (page: Page) => page.locator("[data-part=sign-off] [data-left]");

test("a tick on a row the reader only guessed at says yes in the person's name, the count drops, and the next row has the keyboard", async ({ page }) => {
  await open(page, paper);
  const [one, two] = paper.results;
  await expect(page.locator("[data-how]")).toHaveText("Tick ✓ if the reading matches the child's writing. If not, type what they wrote.");
  await expect(count(page)).toHaveText("18 rows still need a tick");
  await expect(tick(page, one)).toHaveText("✓ Yes");
  await expect(tick(page, one)).toHaveAccessibleName(`Yes, the child wrote ${answer(0)}`);
  await shoot(page, "j-tick-laptop", false);
  await tick(page, one).click();
  // said as it stood, by this person; the row says Done in place of the tick; the bar counts one fewer; the keyboard is in the next row
  await expect(row(page, one).locator("[data-done]")).toHaveText("✓ Done");
  await expect(tick(page, one)).toHaveCount(0);
  await expect(chip(page, one)).toHaveText("Right");
  await expect(count(page)).toHaveText("17 rows still need a tick");
  await expect(reading(page, two)).toBeFocused();
  expect(await db.said(one)).toEqual([{ human_read: answer(0), by: ME, judged: null }]);
  expect(await db.answer(one)).toMatchObject({ status: "correct", state: "candidate" });
  // a row done stays editable: typed over, the tick is back for the new reading
  await reading(page, one).fill("7");
  await expect(tick(page, one)).toHaveAccessibleName("Yes, the child wrote 7");
});

test("a tick on a reading the reader stands behind confirms that row", async ({ page }) => {
  await open(page, paper);
  const two = paper.results[1];
  await expect(row(page, two)).toContainText("read as wrong");
  await expect(tick(page, two)).toHaveAccessibleName("Yes, the child wrote 99");
  await tick(page, two).click();
  await expect(row(page, two).locator("[data-done]")).toHaveText("✓ Done");
  await expect(chip(page, two)).toHaveText("Wrong");
  expect(await db.said(two)).toEqual([{ human_read: "99", by: ME, judged: null }]);
  expect(await db.answer(two)).toMatchObject({ status: "wrong", state: "candidate" });
});

test("a row with no reading has its tick off, and says why, until something is typed", async ({ page }) => {
  await open(page, paper);
  const three = paper.results[2];
  await expect(tick(page, three)).toBeDisabled();
  await expect(row(page, three)).toContainText("Type what the child wrote, or press Blank");
  expect(await db.said(three)).toEqual([]);
  await reading(page, three).fill(answer(2));
  await expect(tick(page, three)).toBeEnabled();
  await expect(tick(page, three)).toHaveAccessibleName(`Yes, the child wrote ${answer(2)}`);
  await tick(page, three).click();
  await expect(row(page, three).locator("[data-done]")).toHaveText("✓ Done");
  expect(await db.said(three)).toEqual([{ human_read: answer(2), by: ME, judged: null }]);
});

for (const [name, size] of [["a laptop", { width: 1280, height: 900 }], ["a phone", { width: 390, height: 844 }]] as const) {
  test(`on ${name} the sign-off is in view on a paper of 18 rows without scrolling, and its count jumps to the first row still waiting`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page, paper);
    await expect(signOff(page)).toBeInViewport({ ratio: 1 });
    await expect(count(page)).toBeInViewport({ ratio: 1 });
    await expect(count(page)).toHaveText(/^\d+ rows still need a tick$/);
    if (size.width < 500) await shoot(page, "k-tick-phone", false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    // the count is pressed: the first row still waiting has the keyboard, in view, and the bar does not lie over it
    await count(page).click();
    const first = page.locator("tbody:not([hidden]) > tr[data-q]:has([data-tick])").first();
    await expect(first.locator("input[data-reading]")).toBeFocused();
    await expect(first.locator("input[data-reading]")).toBeInViewport({ ratio: 1 });
    const [box, bar] = [await first.locator("input[data-reading]").boundingBox(), await page.locator("[data-part=sign-off]").boundingBox()];
    expect(box!.y + box!.height).toBeLessThanOrEqual(bar!.y);
  });
}
