/**
 * U137 — three buttons on every row, and the sign-off always in view. Nimish, 4 Dec 2026, on a real paper of 18 answers: "i am unable
 * to do anything here; shouldnt there be an actionable here ? just a drop down stating or a checkmark validating the action required on
 * the question". Confirming a reading was Enter in its box, which nothing on the row said; the sign-off bar was below 18 rows.
 *
 * Every row not signed off has Right (green), Wrong (red) and Blank (grey), always coloured, the row's mark filled. What a press saves:
 * of a number, Right is the right answer said as what the child wrote and Wrong keeps the child's own number (both marked by the engine);
 * where there is no such word to say, the press is the person's judgement. No mark is worked out in the browser.
 *
 * The papers are the test's own (tests/check-page.ts): one child's copy of 18 sums, and one of six sums and a sentence.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aClass, aWorksheet } from "./rows";
import { ME, SUMS, SUM_ITEMS, aCopy, at, blank, bar, box, chip, lost, mark, note, open, reading, right, row, shoot, signOff, stored, unsure, wrong, type Made } from "./check-page";

// Not @core: the browser core is at its budget of 120. The nightly suite runs it.
test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1280, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());
const db = stored(sql);
const working = async (id: string) => (await sql<{ working_shown: string }[]>`select working_shown from item_result where id = ${id}`)[0].working_shown;

const N = 18;
const sums = Array.from({ length: N }, (_, i) => `${20 + i} + ${11 + i}`);
const answer = (i: number) => String(31 + 2 * i);
const WORDS = "Which place did you exchange in?";
let paper: Made, words: Made;

test.beforeAll(async ({ browser }) => {
  const kids = await aClass(sql, "U137-TICK", "G2", ["Tara", "Uma"]);
  const w = await aWorksheet(sql, { code: "U137-A", title: "U137 paper", date: "2026-12-04", band: "G2", week: "U137-WEEK", items: sums.map((expr, i) => ({ n: i + 1, page: 1, expr, question: expr })) });
  const b = (n: number) => ({ box: at(n, N), boxes: 1 });
  const guess = (g: string, n: number) => ({ ...unsure(g, n), ...b(n) });
  // 1 a guess that is the right answer · 2 read wrong · 3 not found · 4 a guess that is not the right answer · 5 read blank · 6 read wrong,
  // with working · 7 a guess that is the right answer, with working · 8 and 9 guesses · the rest settled right
  const reads = [guess(answer(0), 1), { ...wrong("99", 2), ...b(2) }, lost, guess("5", 4), { ...blank(5), ...b(5) }, { ...wrong("98", 6), ...b(6) }, guess(answer(6), 7), guess(answer(7), 8), guess("7", 9)];
  paper = await aCopy(sql, browser, {
    qr: "CSU137T1", child: kids.Tara, on: w, questions: sums, wrote: sums.map((_, i) => (i === 2 || i === 4 ? "" : i === 1 ? "99" : i === 3 ? "5" : i === 5 ? "98" : i === 8 ? "7" : answer(i))),
    reads: sums.map((_, i) => reads[i] ?? right), more: { 5: { working_shown: "partial" }, 6: { working_shown: "partial" } },
  });
  // the reader saw working on 6 and 7: the engine keeps it beside the answer as it reads the page
  await sql`update item_result set working_shown = 'partial' where id = any(${[paper.results[5], paper.results[6]]})`;
  const m = await aWorksheet(sql, { code: "U137-M", title: "U137 mixed paper", date: "2026-12-04", band: "G2", week: "U137-WEEK", items: [...SUM_ITEMS, { n: 7, page: 1, kind: "text", rung: "X1", question: WORDS }] });
  words = await aCopy(sql, browser, {
    qr: "CSU137U2", child: kids.Uma, on: m, questions: [...SUMS, WORDS], wrote: ["84", "85", "95", "83", "82", "44", "the tens"], states: { 6: "for_a_person" },
    reads: [right, right, right, right, right, right, { status: "needs_teacher", why: "a tick or a sentence is a person's to read", ...box(7) }],
  });
});

const count = (page: Page) => page.locator("[data-part=sign-off] [data-left]");
const filled = (page: Page, id: string) => row(page, id).locator("button[data-mark-btn][aria-pressed=true]");

for (const [name, size, shot] of [["a laptop", { width: 1280, height: 900 }, "l-buttons-laptop"], ["a phone", { width: 390, height: 844 }, "m-buttons-phone"]] as const) {
  test(`on ${name} the sign-off is in view on a paper of 18 rows without scrolling, and its count goes to the first row that needs a click`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page, paper);
    await expect(signOff(page)).toBeInViewport({ ratio: 1 });
    await expect(count(page)).toBeInViewport({ ratio: 1 });
    await expect(count(page)).toHaveText("6 rows still need a click");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    // a phone's bar is one line: the count and the button, no caption of keys
    if (size.width < 500) {
      expect((await bar(page).boundingBox())!.height).toBeLessThanOrEqual(72);
      await expect(bar(page).getByText("Keys:")).toBeHidden();
    }
    // the count is pressed: the first row that needs a click is in view, the keyboard on its first button, and the bar does not lie over it
    await count(page).click();
    const first = mark(page, paper.results[0], "right");
    await expect(first).toBeFocused();
    await expect(first).toBeInViewport({ ratio: 1 });
    const [btn, foot] = [await first.boundingBox(), await bar(page).boundingBox()];
    expect(btn!.y + btn!.height).toBeLessThanOrEqual(foot!.y);
    // every button is big enough for a thumb, and each is its colour whether or not it is the row's mark
    for (const m of ["right", "wrong", "blank"] as const) expect((await mark(page, paper.results[0], m).boundingBox())!.height).toBeGreaterThanOrEqual(size.width < 500 ? 44 : 24);
    const tint = (m: "right" | "wrong" | "blank") => mark(page, paper.results[1], m).evaluate((el) => getComputedStyle(el).borderTopColor);
    expect(new Set([await tint("right"), await tint("wrong"), await tint("blank")]).size).toBe(3);
    await shoot(page, shot, false);
  });
}

test("every row not signed off has the three buttons; what the system read is filled, and a row the reader only guessed at has none filled", async ({ page }) => {
  await open(page, paper);
  const [one, two, three, , five] = paper.results;
  await expect(page.locator("[data-how]")).toHaveText("Press Right, Wrong or Blank on each row. A button already filled is what the system read: change it only where it is not so.");
  for (const id of [one, two, three, five]) {
    await expect(mark(page, id, "right")).toHaveText(/Right/);
    await expect(mark(page, id, "wrong")).toHaveText(/Wrong/);
    await expect(mark(page, id, "blank")).toHaveText(/Blank/);
    // wrong with working is a person's to say only where code cannot mark
    await expect(mark(page, id, "working")).toHaveCount(0);
  }
  await expect(mark(page, one, "right")).toHaveAccessibleName("Right for question 1");
  // a guess and a question not found: nothing filled, and the one button waits for them
  await expect(filled(page, one)).toHaveCount(0);
  await expect(filled(page, three)).toHaveCount(0);
  await expect(chip(page, one)).toHaveText("no mark yet");
  // read as wrong, read as blank: filled from the engine's own mark, and nothing is written by showing it
  await expect(filled(page, two)).toHaveAttribute("data-mark-btn", "wrong");
  await expect(filled(page, five)).toHaveAttribute("data-mark-btn", "blank");
  // a settled answer shows its mark filled too
  await page.locator("tr[data-fold]").filter({ hasText: "read and marked by the system" }).click();
  const spot = await db.spotOf(paper);
  const settled = paper.results.slice(9).find((id) => id !== spot)!;
  await expect(filled(page, settled)).toHaveAttribute("data-mark-btn", "right");
  await expect(signOff(page)).toBeDisabled();
  await expect(bar(page)).toContainText("Questions 1, 3, 4, 7, 8, 9 still need a click from you: Right, Wrong or Blank.");
  expect(await db.said(two)).toEqual([]);
});

test("Right on a number says the right answer as what the child wrote, in the person's name, and the count drops", async ({ page }) => {
  await open(page, paper);
  const [one, , , , five, , , , nine] = paper.results;
  await mark(page, one, "right").click();
  await expect(filled(page, one)).toHaveAttribute("data-mark-btn", "right");
  await expect(chip(page, one)).toHaveText("Right");
  await expect(count(page)).toHaveText("5 rows still need a click");
  expect(await db.said(one)).toEqual([{ human_read: answer(0), by: ME, judged: null }]);
  expect(await db.answer(one)).toMatchObject({ status: "correct", state: "candidate" });
  // on a guess that was not the right answer the box now holds the right answer, and the row says what changed
  await mark(page, nine, "right").click();
  await expect(filled(page, nine)).toHaveAttribute("data-mark-btn", "right");
  await expect(reading(page, nine)).toHaveValue(answer(8));
  await expect(note(page, nine)).toHaveText(`you changed 7 to ${answer(8)}`);
  expect(await db.said(nine)).toEqual([{ human_read: answer(8), by: ME, judged: null }]);
  expect(await db.answer(nine)).toMatchObject({ status: "correct", state: "candidate" });
  // on an answer read as blank it is the same word
  await mark(page, five, "right").click();
  await expect(filled(page, five)).toHaveAttribute("data-mark-btn", "right");
  expect(await db.said(five)).toEqual([{ human_read: answer(4), by: ME, judged: null }]);
  expect(await db.answer(five)).toMatchObject({ status: "correct", state: "candidate" });
});

test("Wrong on a number keeps the child's own number where there is one; where the reading is the right answer, or there is none, it is the person's judgement", async ({ page }) => {
  await open(page, paper);
  const [, two, three, four] = paper.results;
  // read as wrong (99): the reading is confirmed as it stands, and the engine marks it
  await mark(page, two, "wrong").click();
  await expect(note(page, two)).toHaveText("you confirmed 99");
  await expect(filled(page, two)).toHaveAttribute("data-mark-btn", "wrong");
  expect(await db.said(two)).toEqual([{ human_read: "99", by: ME, judged: null }]);
  expect(await db.answer(two)).toMatchObject({ status: "wrong", state: "candidate" });
  // a guess that is not the right answer (5): kept as what the child wrote
  await mark(page, four, "wrong").click();
  await expect(filled(page, four)).toHaveAttribute("data-mark-btn", "wrong");
  expect(await db.said(four)).toEqual([{ human_read: "5", by: ME, judged: null }]);
  expect(await db.answer(four)).toMatchObject({ status: "wrong", state: "candidate" });
  // not found, nothing in the box: a judgement in the person's name, with no word of the child's made up
  await mark(page, three, "wrong").click();
  await expect(filled(page, three)).toHaveAttribute("data-mark-btn", "wrong");
  await expect(chip(page, three)).toHaveText("Wrong");
  expect(await db.said(three)).toEqual([{ human_read: "", by: ME, judged: "wrong" }]);
  expect(await db.answer(three)).toMatchObject({ status: "wrong", state: "candidate" });
  // a settled right answer said wrong: the same, and pressed twice it is written once
  await page.locator("tr[data-fold]").filter({ hasText: "read and marked by the system" }).click();
  const spot = await db.spotOf(paper);
  const settled = paper.results.slice(9).find((id) => id !== spot)!;
  await mark(page, settled, "wrong").dblclick();
  await expect(filled(page, settled)).toHaveAttribute("data-mark-btn", "wrong");
  await page.waitForLoadState("networkidle");
  expect((await db.said(settled)).map(({ by, judged }) => ({ by, judged }))).toEqual([{ by: ME, judged: "wrong" }]);
  expect(await db.answer(settled)).toMatchObject({ status: "wrong", state: "candidate" });
  // changed back: Right is the right answer as the child's word, and the engine marks it
  await mark(page, settled, "right").click();
  await expect(filled(page, settled)).toHaveAttribute("data-mark-btn", "right");
  expect(await db.answer(settled)).toMatchObject({ status: "correct", state: "candidate" });
});

test("Wrong never drops the working the reader saw: blank, wrong and wrong with working stay three signals", async ({ page }) => {
  await open(page, paper);
  const [, , , , , six, seven, eight] = paper.results;
  // read wrong with working: confirmed through the engine, which keeps the working
  await mark(page, six, "wrong").click();
  await expect(chip(page, six)).toHaveText("Wrong, with working");
  await expect(filled(page, six)).toHaveAttribute("data-mark-btn", "working");
  expect(await db.said(six)).toEqual([{ human_read: "98", by: ME, judged: null }]);
  expect([(await db.answer(six)).status, await working(six)]).toEqual(["wrong", "partial"]);
  // a guess that is the right answer, with working, said wrong: the person's judgement, and the working stays
  await mark(page, seven, "wrong").click();
  await expect(chip(page, seven)).toHaveText("Wrong, with working");
  expect((await db.said(seven)).map(({ by, judged }) => ({ by, judged }))).toEqual([{ by: ME, judged: "wrong" }]);
  expect([(await db.answer(seven)).status, await working(seven)]).toEqual(["wrong", "partial"]);
  // Blank is the child wrote nothing: blank, never wrong
  await mark(page, eight, "blank").click();
  await expect(filled(page, eight)).toHaveAttribute("data-mark-btn", "blank");
  await expect(reading(page, eight)).toHaveValue("");
  expect(await db.said(eight)).toEqual([{ human_read: "", by: ME, judged: null }]);
  expect([(await db.answer(eight)).status, await working(eight)]).toEqual(["blank", "none"]);
  // every row has had its press: the bar says so, and the one button may be pressed
  await expect(count(page)).toHaveText("All checked");
  await expect(signOff(page)).toBeEnabled();
});

test("a sentence has the same three and Wrong with working, each the person's judgement", async ({ page }) => {
  await open(page, words);
  const id = words.results[6];
  await expect(filled(page, id)).toHaveCount(0);
  await expect(mark(page, id, "working")).toHaveAccessibleName("Wrong, with working for question 7");
  await expect(signOff(page)).toBeDisabled();
  await mark(page, id, "working").click();
  await expect(filled(page, id)).toHaveAttribute("data-mark-btn", "working");
  await expect(chip(page, id)).toHaveText("Wrong, with working");
  expect((await db.said(id)).map(({ by, judged }) => ({ by, judged }))).toEqual([{ by: ME, judged: "wrong" }]);
  expect([(await db.answer(id)).status, await working(id)]).toEqual(["wrong", "partial"]);
  await expect(signOff(page)).toBeEnabled();
  // changed to plain Wrong, then Right: each press is one more judgement, and the working goes with the first
  await mark(page, id, "wrong").click();
  await expect(filled(page, id)).toHaveAttribute("data-mark-btn", "wrong");
  expect([(await db.answer(id)).status, await working(id)]).toEqual(["wrong", "none"]);
  await mark(page, id, "right").click();
  await expect(filled(page, id)).toHaveAttribute("data-mark-btn", "right");
  expect((await db.said(id)).map(({ judged }) => judged)).toEqual(["wrong", "wrong", "correct"]);
  expect(await db.answer(id)).toMatchObject({ status: "correct", state: "candidate" });
  // Blank is the child wrote nothing, said through the engine
  await mark(page, id, "blank").click();
  await expect(filled(page, id)).toHaveAttribute("data-mark-btn", "blank");
  expect((await db.said(id)).at(-1)).toEqual({ human_read: "", by: ME, judged: null });
  expect(await db.answer(id)).toMatchObject({ status: "blank", state: "candidate" });
});
