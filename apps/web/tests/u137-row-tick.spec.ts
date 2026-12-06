/**
 * U137 — a person checks the reading, code gives the result (ADR 0137 as amended 4 Dec 2026), and the sign-off is always in view.
 * Nimish, on a live paper with Right and Wrong on every row: "What is right? Is the answer right? Or if what the system has read, if
 * that is right?" A press of Right on a number had saved the right answer (3504) as what the child wrote (6672).
 *
 * A number's row has the question, the correct answer, the child's writing, the system's reading in a box, the result (shown, never
 * pressed) and an action: Reading correct or Blank where it waits, a "⋯" menu where it does not. Only a tick or a sentence has Right,
 * Wrong and Wrong with working. No mark is worked out in the browser.
 *
 * The papers are the test's own (tests/check-page.ts): one child's copy of 18 sums, one of six sums and a sentence, one all right.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aClass, aWorksheet } from "./rows";
import { ME, SUMS, SUM_ITEMS, aCopy, at, blank, bar, box, chip, heldPress, lost, mark, note, open, reading, right, row, sendPress, shoot, signOff, stored, unsure, wrong, type Made, type Press } from "./check-page";

// Not @core: the browser core is at its budget of 120. The nightly suite runs it.
test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1280, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());
const db = stored(sql);
const working = async (id: string) => (await sql<{ working_shown: string }[]>`select working_shown from item_result where id = ${id}`)[0].working_shown;

const N = 18;
// question 2 is the live paper's: the right answer is 3504, and the child wrote 6672
const sums = Array.from({ length: N }, (_, i) => (i === 1 ? "1752 + 1752" : `${20 + i} + ${11 + i}`));
const answer = (i: number) => (i === 1 ? "3504" : String(31 + 2 * i));
const WORDS = "Which place did you exchange in?";
let paper: Made, words: Made, done: Made;

test.beforeAll(async ({ browser }) => {
  const kids = await aClass(sql, "U137-TICK", "G2", ["Tara", "Uma", "Vani"]);
  const w = await aWorksheet(sql, { code: "U137-A", title: "U137 paper", date: "2026-12-04", band: "G2", week: "U137-WEEK", items: sums.map((expr, i) => ({ n: i + 1, page: 1, expr, question: expr })) });
  const b = (n: number) => ({ box: at(n, N), boxes: 1 });
  const guess = (g: string, n: number) => ({ ...unsure(g, n), ...b(n) });
  // 1 a guess that is the right answer · 2 read wrong · 3 not found · 4 a guess that is not the right answer · 5 read blank · 6 read wrong,
  // with working · 7 a guess that is the right answer, with working · 8 and 9 guesses · the rest settled right
  const reads = [guess(answer(0), 1), { ...wrong("6672", 2), ...b(2) }, lost, guess("5", 4), { ...blank(5), ...b(5) }, { ...wrong("98", 6), ...b(6) }, guess(answer(6), 7), guess(answer(7), 8), guess("7", 9)];
  paper = await aCopy(sql, browser, {
    qr: "CSU137T1", child: kids.Tara, on: w, questions: sums, wrote: sums.map((_, i) => (i === 2 || i === 4 ? "" : i === 1 ? "6672" : i === 3 ? "5" : i === 5 ? "98" : i === 8 ? "7" : answer(i))),
    reads: sums.map((_, i) => reads[i] ?? right), more: { 5: { working_shown: "partial" }, 6: { working_shown: "partial" } },
  });
  // the reader saw working on 6 and 7: the engine keeps it beside the answer as it reads the page
  await sql`update item_result set working_shown = 'partial' where id = any(${[paper.results[5], paper.results[6]]})`;
  const m = await aWorksheet(sql, { code: "U137-M", title: "U137 mixed paper", date: "2026-12-04", band: "G2", week: "U137-WEEK", items: [...SUM_ITEMS, { n: 7, page: 1, kind: "text", rung: "X1", question: WORDS }] });
  words = await aCopy(sql, browser, {
    qr: "CSU137U2", child: kids.Uma, on: m, questions: [...SUMS, WORDS], wrote: ["84", "85", "95", "83", "82", "44", "the tens"], states: { 6: "for_a_person" },
    reads: [right, right, right, right, right, right, { status: "needs_teacher", why: "a tick or a sentence is a person's to read", ...box(7) }],
  });
  const d = await aWorksheet(sql, { code: "U137-D", title: "U137 settled paper", date: "2026-12-04", band: "G2", week: "U137-WEEK", items: SUM_ITEMS });
  done = await aCopy(sql, browser, { qr: "CSU137V3", child: kids.Vani, on: d, questions: SUMS, wrote: ["84", "85", "95", "83", "82", "44"], reads: [right, right, right, right, right, right] });
});

const count = (page: Page) => page.locator("[data-part=sign-off] [data-left]");
const filled = (page: Page, id: string) => row(page, id).locator("button[data-mark-btn][aria-pressed=true]");
const accept = (page: Page, id: string) => row(page, id).locator("button[data-accept]");
const menu = (page: Page, id: string) => row(page, id).locator("details[data-menu] > summary");
const settledOf = async (p: Made, from = 9) => {
  const spot = await db.spotOf(p);
  return p.results.slice(from).filter((id) => id !== spot);
};
const unfold = (page: Page) => page.locator("tr[data-fold]").filter({ hasText: "read and marked by the system" }).getByRole("button", { name: "Show them" }).click();

for (const [name, size, shot] of [["a laptop", { width: 1280, height: 900 }, "r2-laptop-1280"], ["a wide laptop", { width: 1440, height: 900 }, "r2-laptop-1440"], ["a phone", { width: 390, height: 844 }, "r2-phone"]] as const) {
  test(`on ${name} the sign-off is in view on a paper of 18 rows without scrolling, its count goes to the first row that needs a click, and a row is one line, with one line of reason under the Result of a row that waits`, async ({ page }) => {
    const phone = size.width < 500;
    await page.setViewportSize(size);
    await open(page, paper);
    const [one, two] = paper.results;
    await expect(signOff(page)).toBeInViewport({ ratio: 1 });
    await expect(count(page)).toBeInViewport({ ratio: 1 });
    await expect(count(page)).toHaveText("6 rows still need a click: Reading correct or Blank");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    // the bar is one line: the count and the button; the keys are a fold of their own on a laptop, and not there on a phone
    expect((await bar(page).boundingBox())!.height).toBeLessThanOrEqual(72);
    await expect(bar(page).locator("[data-keys]")).toBeVisible({ visible: !phone });
    // the count is pressed: the first row that needs a click is in view, the keyboard on its first button, and the bar does not lie over it
    await count(page).click();
    await expect(accept(page, one)).toBeFocused();
    await expect(accept(page, one)).toBeInViewport({ ratio: 1 });
    const [btn, foot] = [await accept(page, one).boundingBox(), await bar(page).boundingBox()];
    expect(btn!.y + btn!.height).toBeLessThanOrEqual(foot!.y);
    // every button is big enough for a thumb
    for (const b of [accept(page, one), mark(page, one, "blank")]) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(phone ? 44 : 24);
    // the live paper's row: the correct answer 3504, the child wrote 6672, and the result is Wrong, shown and not pressed
    await expect(row(page, two)).toContainText("3504");
    await expect(reading(page, two)).toHaveValue("6672");
    await expect(chip(page, two)).toHaveText("Wrong");
    await unfold(page);
    if (!phone) {
      // on a laptop the table fits its column (nothing to scroll sideways); a settled row is one line, a row that waits is that line and
      // one line of reason under its Result (S22 R1/R2; ADR 0138 "Ticket B, measured"), so each kind is one height, and nothing wraps;
      // in a row the box and the buttons are one height, side by side
      expect(await page.locator(".data-table").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      const rows = await page.locator("tr[data-q]").evaluateAll((trs) => trs.map((tr) => ({ waits: !!tr.querySelector("[data-why]"), h: Math.round(tr.getBoundingClientRect().height) })));
      expect(rows).toHaveLength(18);
      for (const kind of [true, false]) {
        const heights = rows.filter((r) => r.waits === kind).map((r) => r.h);
        expect(heights.length).toBeGreaterThan(0);
        expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
      }
      expect(Math.max(...rows.map((r) => r.h))).toBeLessThanOrEqual(60);
      const reasons = await page.locator("tr[data-q] [data-reason]:has([data-why])").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)));
      expect(Math.max(...reasons) - Math.min(...reasons)).toBeLessThanOrEqual(1);
      const [box, yes, no] = [await reading(page, one).boundingBox(), await accept(page, one).boundingBox(), await mark(page, one, "blank").boundingBox()];
      expect([Math.round(yes!.height), Math.round(no!.height)]).toEqual([Math.round(box!.height), Math.round(box!.height)]);
      expect(Math.abs(yes!.y - no!.y)).toBeLessThanOrEqual(1);
    }
    // a look at it: rows that wait (one not found), the fold, and settled rows with their "⋯"
    await row(page, paper.results[phone ? 1 : 6]).evaluate((el) => el.scrollIntoView({ block: "center" }));
    await shoot(page, shot, false);
  });
}

test("a number's row has the question, the correct answer, the reading, the result and an action: never Right or Wrong", async ({ page }) => {
  await open(page, paper);
  const [one, two, three, , five] = paper.results;
  await expect(page.locator("[data-block=PaperChecker] table thead")).toContainText(/Q\s*Question\s*Correct\s+answer\s*Child\s+wrote\s*System\s+read\s*Result\s*Action/);
  await expect(page.locator("[data-block=PaperChecker] table thead")).not.toContainText("Why");
  // no number on the paper has a Right or a Wrong to press, folded rows too
  await unfold(page);
  await expect(page.locator("tr[data-q]")).toHaveCount(18);
  await expect(page.locator("tr[data-q] button[data-mark-btn=right], tr[data-q] button[data-mark-btn=wrong], tr[data-q] button[data-mark-btn=working]")).toHaveCount(0);
  // a row that waits: Reading correct and Blank; the result is the engine's mark, a dash where it has given none
  for (const id of [one, two, five]) {
    await expect(accept(page, id)).toHaveText(/Reading correct/);
    await expect(mark(page, id, "blank")).toHaveText(/Blank/);
  }
  await expect(accept(page, one)).toHaveAccessibleName("Reading correct for question 1");
  await expect(chip(page, one)).toHaveText("Not marked");
  await expect(chip(page, two)).toHaveText("Wrong");
  await expect(chip(page, five)).toHaveText("Blank");
  // nothing was read for question 3: there is no reading to call correct, and the row says what to do
  await expect(accept(page, three)).toBeDisabled();
  await expect(row(page, three)).toContainText("Type what the child wrote, or press Blank");
  // a settled row: its box is shut, and a "⋯" opens what may be done to it
  const [settled] = await settledOf(paper);
  await expect(chip(page, settled)).toHaveText("Right");
  await expect(reading(page, settled)).toBeDisabled();
  await expect(accept(page, settled)).toHaveCount(0);
  await expect(menu(page, settled)).toHaveAccessibleName(`Change question ${paper.results.indexOf(settled) + 1}`);
  await expect(signOff(page)).toBeDisabled();
  await expect(bar(page)).toContainText("Questions 1, 3, 4, 7, 8, 9 still need a click from you: Reading correct or Blank.");
  expect(await db.said(two)).toEqual([]);
});

test("Reading correct keeps the child's own number as what was written, in the person's name, and the result is the engine's", async ({ page }) => {
  await open(page, paper);
  const [one, two, , , five] = paper.results;
  // the live case: the child wrote 6672 and the right answer is 3504. The reading is correct; the answer is wrong; 3504 is never saved
  await accept(page, two).click();
  await expect(note(page, two)).toHaveText("you confirmed 6672");
  await expect(reading(page, two)).toHaveValue("6672");
  await expect(chip(page, two)).toHaveText("Wrong");
  expect(await db.said(two)).toEqual([{ human_read: "6672", by: ME, judged: null }]);
  expect(await db.answer(two)).toMatchObject({ status: "wrong", state: "candidate" });
  // a guess that is the right answer: the row's one act, and the count drops
  await accept(page, one).click();
  await expect(chip(page, one)).toHaveText("Right");
  await expect(accept(page, one)).toHaveAttribute("aria-pressed", "true");
  await expect(count(page)).toHaveText("5 rows still need a click: Reading correct or Blank");
  expect(await db.said(one)).toEqual([{ human_read: answer(0), by: ME, judged: null }]);
  expect(await db.answer(one)).toMatchObject({ status: "correct", state: "candidate" });
  // read as blank: the reading, nothing written, is correct
  await accept(page, five).click();
  await expect(note(page, five)).toHaveText("you confirmed blank");
  await expect(chip(page, five)).toHaveText("Blank");
  expect(await db.said(five)).toEqual([{ human_read: "", by: ME, judged: null }]);
  expect(await db.answer(five)).toMatchObject({ status: "blank", state: "candidate" });
});

test("a different number typed over the reading is saved and marked again; Blank is the child wrote nothing; the working the reader saw stays", async ({ page }) => {
  await open(page, paper);
  const [, , three, four, , six, , eight] = paper.results;
  // a guess of 5 where the child wrote the right answer: typed over, the engine marks it right
  await reading(page, four).fill(answer(3));
  await reading(page, four).press("Enter");
  await expect(note(page, four)).toHaveText(`you changed 5 to ${answer(3)}`);
  await expect(chip(page, four)).toHaveText("Right");
  expect(await db.said(four)).toEqual([{ human_read: answer(3), by: ME, judged: null }]);
  expect(await db.answer(four)).toMatchObject({ status: "correct", state: "candidate" });
  // not found: a wrong number typed, then Reading correct
  await reading(page, three).fill("12");
  await expect(accept(page, three)).toBeEnabled();
  await accept(page, three).click();
  await expect(chip(page, three)).toHaveText("Wrong");
  await page.waitForLoadState("networkidle");
  expect(await db.said(three)).toEqual([{ human_read: "12", by: ME, judged: null }]);
  expect(await db.answer(three)).toMatchObject({ status: "wrong", state: "candidate" });
  // Blank: blank, never wrong
  await mark(page, eight, "blank").click();
  await expect(chip(page, eight)).toHaveText("Blank");
  await expect(reading(page, eight)).toHaveValue("");
  expect(await db.said(eight)).toEqual([{ human_read: "", by: ME, judged: null }]);
  expect([(await db.answer(eight)).status, await working(eight)]).toEqual(["blank", "none"]);
  // read wrong with working: the reading confirmed, the engine keeps the working (blank, wrong and wrong with working stay three)
  await accept(page, six).click();
  await expect(chip(page, six)).toHaveText("Wrong, with working");
  expect(await db.said(six)).toEqual([{ human_read: "98", by: ME, judged: null }]);
  expect([(await db.answer(six)).status, await working(six)]).toEqual(["wrong", "partial"]);
});

test("a row the system settled is changed from its ⋯: the reading, or Blank; and the box shows the newest thing said of a number", async ({ page }) => {
  const [first, second, third] = await settledOf(paper);
  // before this page: someone pressed Right (saving the key as the child's word) and then Wrong on a reading of 99, as the three buttons allowed
  const OTHER = "another.educator@cornerstone.test";
  for (const [human, judged] of [[answer(paper.results.indexOf(third)), null], ["99", "wrong"]] as const)
    await sql`insert into read_correction (tenant_id, child_id, capture_id, item_result_id, model_read, human_read, by, judged, created_at)
              select r.tenant_id, si.child_id, c.id, r.id, '99', ${human}, ${OTHER}, ${judged}, clock_timestamp()
              from item_result r join capture c on c.id = r.capture_id join sheet_instance si on si.id = c.sheet_instance_id where r.id = ${third}`;
  await sql`update item_result set status = 'wrong' where id = ${third}`;
  await open(page, paper);
  await unfold(page);
  // the judgement was made of 99, after the key was said: 99 is what the box shows, not the stale key
  await expect(reading(page, third)).toHaveValue("99");
  await expect(chip(page, third)).toHaveText("Wrong");
  // Change the reading opens the box, with the keyboard in it; the new number is saved and marked, and the box shuts again
  await menu(page, first).click();
  await row(page, first).getByRole("button", { name: /^Change the reading/ }).click();
  await expect(reading(page, first)).toBeFocused();
  await reading(page, first).fill("1");
  await reading(page, first).press("Enter");
  await expect(chip(page, first)).toHaveText("Wrong");
  await expect(reading(page, first)).toBeDisabled();
  expect(await db.said(first)).toEqual([{ human_read: "1", by: ME, judged: null }]);
  expect(await db.answer(first)).toMatchObject({ status: "wrong", state: "candidate" });
  // Blank from the menu
  await menu(page, second).click();
  await mark(page, second, "blank").click();
  await expect(chip(page, second)).toHaveText("Blank");
  expect(await db.said(second)).toEqual([{ human_read: "", by: ME, judged: null }]);
  expect(await db.answer(second)).toMatchObject({ status: "blank", state: "candidate" });
});

let pressed: Press; // a judgement as the page sends it, kept to be sent again by hand for a number
test("a sentence keeps Right, Wrong and Wrong with working; a judgement carries the words in the box; a stale page, or an engine that cannot say whose page it is, judges nothing", async ({ page }) => {
  await open(page, words);
  const id = words.results[6];
  await expect(filled(page, id)).toHaveCount(0);
  await expect(accept(page, id)).toHaveCount(0);
  await expect(mark(page, id, "working")).toHaveAccessibleName("Wrong, with working for question 7");
  await expect(signOff(page)).toBeDisabled();
  await expect(bar(page)).toContainText("Question 7 still needs a click from you: Right or Wrong.");
  // the child's words, typed: code cannot mark them
  await reading(page, id).fill("the tens");
  await reading(page, id).press("Tab");
  await expect(row(page, id).getByRole("alert")).toHaveText("Code cannot mark these words: say Right or Wrong.");
  pressed = await heldPress(page, id, () => mark(page, id, "wrong").click());
  await open(page, words);
  await mark(page, id, "wrong").click();
  await expect(filled(page, id)).toHaveAttribute("data-mark-btn", "wrong");
  await expect(chip(page, id)).toHaveText("Wrong");
  // the judgement's row carries what the box showed when it was pressed, the person's words, not the reader's own reading
  expect(await db.said(id)).toEqual([{ human_read: "the tens", by: ME, judged: null }, { human_read: "the tens", by: ME, judged: "wrong" }]);
  expect([(await db.answer(id)).status, await working(id)]).toEqual(["wrong", "none"]);
  await expect(signOff(page)).toBeEnabled();
  // so the page opened again still shows them in the box
  await open(page, words);
  await unfold(page);
  await expect(reading(page, id)).toHaveValue("the tens");
  // another person has since said the working shows: Right pressed on this page, which shows plain Wrong, is refused and nothing is judged
  await sql`update item_result set working_shown = 'partial' where id = ${id}`;
  await mark(page, id, "right").click();
  await expect(note(page, id)).toHaveText("changed since you opened this page: look again");
  await expect(chip(page, id)).toHaveText("Wrong, with working");
  expect([(await db.answer(id)).status, await working(id)]).toEqual(["wrong", "partial"]);
  expect(await db.said(id)).toHaveLength(2);
  // looked at again, the press is taken: each press is one more judgement
  await mark(page, id, "right").click();
  await expect(filled(page, id)).toHaveAttribute("data-mark-btn", "right");
  expect((await db.said(id)).map(({ human_read, judged }) => [human_read, judged])).toEqual([["the tens", null], ["the tens", "wrong"], ["the tens", "correct"]]);
  expect(await db.answer(id)).toMatchObject({ status: "correct", state: "candidate" });
  // with the engine not answering whose page it is, a judgement is not written
  const refuse = (on: boolean) => page.request.post("/api/test-hooks", { data: { match: on ? "/proof?page=" : "", fail: on } });
  try {
    await refuse(true);
    await mark(page, id, "wrong").click();
    await expect(row(page, id).getByRole("alert")).toHaveText("Could not check whose page this is: nothing was saved; try again.");
    expect(await db.said(id)).toHaveLength(3);
    expect(await db.answer(id)).toMatchObject({ status: "correct", state: "candidate" });
  } finally {
    await refuse(false);
  }
});

test("a number is never marked by a press: not a settled one, and not one of which something code cannot mark was typed", async ({ page }) => {
  const send = async (result: string, shown: string) => (await sendPress(page, pressed, JSON.stringify([{ ...(JSON.parse(pressed.body) as object[])[0], result, shown }]))).text();
  await open(page, words);
  await unfold(page);
  // two numbers the system settled (each has its "⋯"; the paper's spot-check waits, and has none)
  const [digit, other] = await page.locator("tr[data-q]:has(details[data-menu])").evaluateAll((trs) => trs.map((tr) => (tr as HTMLElement).dataset.q!));
  const key = ["84", "85", "95", "83", "82", "44"][words.results.indexOf(digit)];
  // a "?" typed of a number: the engine cannot mark it, the row waits for a number, and there is no Right or Wrong to press
  await menu(page, digit).click();
  await row(page, digit).getByRole("button", { name: /^Change the reading/ }).click();
  await reading(page, digit).fill("?");
  await reading(page, digit).press("Enter");
  await expect(row(page, digit).getByRole("alert")).toHaveText("Code cannot mark that: type the number the child wrote, or press Blank.");
  await expect(chip(page, digit)).toHaveText("Not marked");
  await expect(row(page, digit).locator("button[data-mark-btn=right], button[data-mark-btn=wrong], button[data-mark-btn=working]")).toHaveCount(0);
  await expect(accept(page, digit)).toBeDisabled();
  await expect(signOff(page)).toBeDisabled();
  expect(await db.said(digit)).toEqual([{ human_read: "?", by: ME, judged: null }]);
  expect(await db.answer(digit)).toMatchObject({ status: "unreadable", state: "candidate" });
  // a judgement sent for it by hand, as the page would send one, is refused by the server: nothing is judged
  expect(await send(digit, `unreadable|none|?|${ME}`)).toContain("Code marks a number");
  expect(await db.said(digit)).toEqual([{ human_read: "?", by: ME, judged: null }]);
  expect(await db.answer(digit)).toMatchObject({ status: "unreadable", state: "candidate" });
  // the same for a settled right answer
  expect(await send(other, "correct|none|\u2205|")).toContain("Code marks a number");
  expect(await db.said(other)).toEqual([]);
  expect(await db.answer(other)).toMatchObject({ status: "correct", state: "candidate" });
  // the number typed: the engine marks it
  await reading(page, digit).fill(key);
  await reading(page, digit).press("Enter");
  await expect(chip(page, digit)).toHaveText("Right");
  expect(await db.said(digit)).toEqual([{ human_read: "?", by: ME, judged: null }, { human_read: key, by: ME, judged: null }]);
  expect(await db.answer(digit)).toMatchObject({ status: "correct", state: "candidate" });
});

test("a signed-off row is opened from its ⋯ by Correct this answer", async ({ page }) => {
  await open(page, done);
  await signOff(page).click();
  await expect.poll(async () => (await db.answer(done.results[0])).state).toBe("confirmed");
  await open(page, done);
  const id = done.results[0];
  await unfold(page);
  await expect(reading(page, id)).toBeDisabled();
  await expect(row(page, id).getByRole("button", { name: /^Correct this answer/ })).toBeHidden();
  await menu(page, id).click();
  await row(page, id).getByRole("button", { name: "Correct this answer (question 1)" }).click();
  await expect(reading(page, id)).toBeFocused();
  await expect(accept(page, id)).toBeVisible();
});

test("a signed-off sentence shows its mark and offers no correction that cannot be saved; a signed-off number beside it does", async ({ page }) => {
  const id = words.results[6];
  await open(page, words);
  await signOff(page).click();
  await expect.poll(async () => (await db.answer(id)).state).toBe("confirmed");
  await open(page, words);
  await unfold(page);
  // its mark is evidence, and no press here writes evidence again: the buttons are shown, off, and nothing opens them
  await expect(filled(page, id)).toHaveAttribute("data-mark-btn", "right");
  for (const m of ["right", "wrong", "blank", "working"] as const) await expect(mark(page, id, m)).toBeDisabled();
  await expect(reading(page, id)).toBeDisabled();
  await expect(row(page, id).locator("details[data-menu], button[data-correct]")).toHaveCount(0);
  // a number of the same paper is corrected as before
  await menu(page, words.results[0]).click();
  await expect(row(page, words.results[0]).getByRole("button", { name: "Correct this answer (question 1)" })).toBeVisible();
});
