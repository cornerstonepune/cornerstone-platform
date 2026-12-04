/**
 * U135 — checking a child's paper on one page (ADR 0137 points 4 and 5; S22 states C1 to C7, approved 4 Dec 2026). Nimish: "checking every
 * question shouldnt take more than 2-3 seconds", "max 2 click process". The picture beside one table; the answers that wait first, the settled
 * ones folded; a reading typed over is saved in place and marked by the engine; a reading the reader only guessed at takes one act of its own;
 * a signed-off answer is read-only. What the one button writes is u136.
 *
 * The papers are the test's own (tests/check-page.ts): Asha's, Bina's and Chitra's copies of one worksheet; and in a second class Gita's (a
 * guess), Hari's (signed off), Indu's (nothing waits) and Jaya's (marked by hand, then read again).
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aClass, aWorksheet } from "./rows";
import { ME, SUMS, SUM_ITEMS, aCopy, bar, blank, chip, heldPress, lost, mark, note, open, outline, reading, right, row, seen, sendPress, shoot, signOff, stored, unsure, wrong, type Made } from "./check-page";

// Not @core: the browser core is at its budget of 120. The nightly suite runs it.
test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1280, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());
const db = stored(sql);

let asha: Made, bina: Made, chitra: Made, gita: Made, hari: Made, indu: Made, jaya: Made, kavi: Made;
let again: () => Promise<Made>;
const GUESS = "read_with_examples with 3 of the child's answers";

test.beforeAll(async ({ browser }) => {
  const kids = await aClass(sql, "U135-CHK", "G2", ["Asha", "Bina", "Chitra"]);
  const w = await aWorksheet(sql, { code: "U135-A", title: "U135 paper", date: "2026-12-01", band: "G2", week: "U135-WEEK", items: SUM_ITEMS });
  const copy = (on: typeof w, qr: string, child: string, wrote: string[], reads: Parameters<typeof aCopy>[2]["reads"], more?: Record<number, object>) =>
    aCopy(sql, browser, { qr, child, on, questions: SUMS, wrote, reads, more });
  // Asha: the reader unsure of 84 (which is right), 73 read where the child wrote 85, a blank, and three it settled
  asha = await copy(w, "CSU135A1", kids.Asha, ["84", "85", "", "83", "82", "44"], [unsure("84", 1), wrong("73", 2), blank(3), right, right, right]);
  bina = await copy(w, "CSU135B2", kids.Bina, ["84", "85", "95", "83", "82", "44"], [unsure("84", 1), right, right, right, right, right]);
  // Chitra: questions 1 and 2 were not found on the photograph
  chitra = await copy(w, "CSU135C3", kids.Chitra, ["", "", "95", "83", "82", "44"], [lost, lost, right, right, right, right]);

  const more = await aClass(sql, "U135-MORE", "G2", ["Gita", "Hari", "Indu", "Jaya", "Kavi"]);
  const m = await aWorksheet(sql, { code: "U135-B", title: "U135 second paper", date: "2026-12-01", band: "G2", week: "U135-WEEK", items: SUM_ITEMS });
  // Gita: the first reader gave up on question 1 and the second reader, shown her own answers, guessed 47; 58 read where 85 is right
  gita = await copy(m, "CSU135G1", more.Gita, ["47", "58", "95", "83", "82", "44"], [{ ...unsure("47", 1), why: "3 numbers in the region for 1 answers" }, wrong("58", 2), right, right, right, right], { 0: { guess_by: GUESS } });
  // Hari: every answer looked at by a person and the paper signed off
  hari = await copy(m, "CSU135H2", more.Hari, ["84", "85", "95", "83", "82", "44"], SUMS.map((_, i) => seen(i + 1)));
  await sql`select confirm_results(${more.Hari}::uuid, 'rows.ts', ${hari.capture}::uuid)`;
  // Indu: every answer settled and looked at, not yet signed off: nothing waits, not even a spot-check
  indu = await copy(m, "CSU135I3", more.Indu, ["84", "85", "95", "83", "82", "44"], SUMS.map((_, i) => seen(i + 1)));
  // Jaya: 80 read where 84 is right; her paper is read a second time while its page is open
  again = () => copy(m, "CSU135J4", more.Jaya, ["80", "85", "95", "83", "82", "44"], [wrong("80", 1), right, right, right, right, right]);
  jaya = await again();
  // Kavi: two wrong answers the reader stands behind
  kavi = await copy(m, "CSU135K5", more.Kavi, ["80", "58", "95", "83", "82", "44"], [wrong("80", 1), wrong("58", 2), right, right, right, right]);
});

test("the answers that wait come first, each with why; the settled ones are one folded line that opens, still to type over", async ({ page }) => {
  await open(page, asha);
  const spot = await db.spotOf(asha);
  await expect(page.locator("[data-take]")).toHaveText("4 answers need your eye · 2 read and marked by the system");
  await expect(page.locator("[data-part=standing]")).toContainText("4 answers wait for you");
  await expect(page.locator("[data-part=standing]")).toContainText("Paper 1 of 3 back");
  // the three the reader did not settle, in page order, then the spot-check: each says why, and what code makes of the reader's own reading
  await expect(page.locator("tbody:not([hidden]) > tr[data-q]")).toHaveCount(4);
  await expect(row(page, asha.results[0])).toContainText("reader unsure");
  await expect(chip(page, asha.results[0])).toHaveText("no mark yet");
  await expect(row(page, asha.results[1])).toContainText("read as wrong");
  await expect(chip(page, asha.results[1])).toHaveText("Wrong");
  await expect(row(page, asha.results[2])).toContainText("read as blank");
  await expect(chip(page, asha.results[2])).toHaveText("Blank");
  await expect(row(page, spot)).toContainText("spot-check");
  await expect(reading(page, asha.results[0])).toHaveValue("84");
  await expect(reading(page, asha.results[2])).toHaveValue("");
  // every row that shows has Reading correct and Blank (ADR 0137 as amended 4 Dec 2026), and nothing in the table leads off the page
  for (const b of ["[data-accept]", "[data-mark-btn=blank]"]) await expect(page.locator(`tbody:not([hidden]) > tr[data-q] button${b}`)).toHaveCount(4);
  await expect(page.locator("tr[data-q] button[data-mark-btn=right], tr[data-q] button[data-mark-btn=wrong]")).toHaveCount(0); // a number is never pressed right or wrong
  await expect(page.locator("[data-block=PaperChecker] table").getByRole("link")).toHaveCount(0);
  await expect(row(page, asha.results[0]).getByRole("button", { name: "Blank for question 1" })).toBeVisible();
  // the child's writing is cut out of the page's own photograph: no second picture is asked for
  const cut = row(page, asha.results[1]).locator("[data-cut] img");
  await expect(cut).toHaveAttribute("src", new RegExp(`^/api/scan/${asha.capture}/1$`));
  await expect.poll(() => cut.evaluate((i: HTMLImageElement) => i.naturalWidth), { timeout: 15_000 }).toBeGreaterThan(0);
  // the two it settled are folded under one line, and open
  const fold = page.locator("tr[data-fold]").filter({ hasText: "2 read and marked by the system" });
  await expect(fold).toHaveAttribute("data-fold", "closed");
  await expect(fold).toContainText("2 right");
  const settled = asha.results.slice(3).filter((id) => id !== spot);
  await expect(row(page, settled[0])).toBeHidden();
  await fold.getByRole("button", { name: "Show them" }).click();
  await expect(chip(page, settled[0])).toHaveText("Right");
  await expect(reading(page, settled[0])).toBeDisabled(); // shut until it is opened from its "⋯"
  // B says blank only of an answer that waits: with a settled one's row in focus it writes nothing and changes nothing
  const was = await reading(page, settled[0]).inputValue();
  await row(page, settled[0]).locator("td").first().click();
  await page.keyboard.press("b");
  await page.keyboard.press("Tab");
  await page.waitForLoadState("networkidle"); // a save, had one been sent, has come back
  await expect(reading(page, settled[0])).toHaveValue(was);
  await expect(chip(page, settled[0])).toHaveText("Right");
  expect(await db.said(settled[0])).toEqual([]);
  expect(await db.answer(settled[0])).toMatchObject({ status: "correct", state: "candidate" });
  await row(page, asha.results[1]).locator("td").first().click();
  await shoot(page, "c-settled-unfolded");
});

test("the row in focus is outlined on the picture, which moves to it; the arrow keys walk the rows, and Enter confirms a row and goes on", async ({ page }) => {
  await open(page, asha);
  const [one, two] = asha.results;
  // question 1, the first that waits, is in focus as the page opens: outlined, and the picture brought to it
  await expect(row(page, one)).toHaveAttribute("aria-current", "true");
  const first = await outline(page).getAttribute("style");
  await expect.poll(async () => Number(await page.locator("[data-zoom]").getAttribute("data-zoom"))).toBeGreaterThan(1);
  await expect(page.locator("figure[data-block=PageImage] figcaption")).toContainText("Brought to question 1");
  // down: the keyboard goes into the row in focus, then to question 2, whose box is the one outlined
  await page.keyboard.press("ArrowDown");
  await expect(reading(page, one)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(reading(page, two)).toBeFocused();
  await expect(row(page, two)).toHaveAttribute("aria-current", "true");
  await expect(row(page, one)).not.toHaveAttribute("aria-current", "true");
  await expect.poll(() => outline(page).getAttribute("style")).not.toBe(first);
  const [frame, ring] = [await page.locator("[data-zoom]").boundingBox(), await outline(page).boundingBox()];
  expect(ring!.y).toBeGreaterThanOrEqual(frame!.y - 1);
  expect(ring!.y + ring!.height).toBeLessThanOrEqual(frame!.y + frame!.height + 1);
  // the row in focus says why it waits, whole, as text on the page
  await expect(page.locator("[data-says-focus]")).toHaveText("Question 2: The reader read 73, a wrong answer. Every wrong answer is checked by a person before it counts.");
  await shoot(page, "a-waiting-first-row-2-in-focus");
  // up; Enter says "84 is what is written" of question 1 and goes on to question 2: it does not sign the paper off
  await page.keyboard.press("ArrowUp");
  await expect(reading(page, one)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(note(page, one)).toHaveText("you confirmed 84");
  await expect(chip(page, one)).toHaveText("Right");
  await expect(reading(page, two)).toBeFocused();
  expect(await db.answer(one)).toMatchObject({ status: "correct", state: "candidate" });
  expect(await db.said(one)).toEqual([{ human_read: "84", by: ME, judged: null }]);
  await expect(bar(page)).toContainText("Keys: ↓ ↑ move between rows · Enter in a box keeps its reading and goes to the next row · B blank · to sign off, click the button, or press Enter or Space on it");
  // the pointer over a row brings that one into focus; nothing opened, nothing loaded
  await row(page, asha.results[2]).hover();
  await expect(row(page, asha.results[2])).toHaveAttribute("aria-current", "true");
  expect(page.url()).not.toContain("answer=");
});

test("a reading typed over is saved in place, with no navigation, and the row shows the mark the engine gives it", async ({ page }) => {
  await open(page, asha);
  const id = asha.results[1];
  const loads: string[] = [];
  page.on("framenavigated", (f) => f === page.mainFrame() && loads.push(f.url()));
  await page.evaluate(() => ((window as unknown as { stays: boolean }).stays = true));
  const here = page.url();
  await expect(chip(page, id)).toHaveText("Wrong");
  await reading(page, id).fill("85");
  await reading(page, id).press("Tab");
  // 57 + 28 is 85: the engine says right, and the row says what was changed
  await expect(chip(page, id)).toHaveText("Right");
  await expect(note(page, id)).toHaveText("you changed 73 to 85");
  await row(page, id).locator("td").first().click();
  await shoot(page, "b-reading-typed-over");
  // the same page: not loaded again, not moved, the row where it was
  expect(page.url()).toBe(here);
  expect(loads).toEqual([]);
  expect(await page.evaluate(() => (window as unknown as { stays?: boolean }).stays)).toBe(true);
  await expect(page.locator("tbody:not([hidden]) > tr[data-q]").first()).toHaveAttribute("data-q", id);
  // the person's word is a new row beside the reader's own reading, which stays; the answer is marked and not yet signed off
  expect(await db.said(id)).toEqual([{ human_read: "85", by: ME, judged: null }]);
  expect(await db.answer(id)).toMatchObject({ status: "correct", state: "candidate" });
  expect((await sql<{ read: string }[]>`select raw_read::jsonb ->> 'child_answer' as read from item_result where id = ${id}`)[0].read).toBe("73");
  await expect(page.locator("[data-part=standing]")).toContainText("2 answers wait for you");
});

test("the paper checked on one page fits a phone, the picture staying at the top", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, asha);
  await shoot(page, "e-phone-top-of-page", false);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await page.locator("tbody:not([hidden]) > tr[data-q]").last().scrollIntoViewIfNeeded(); // the sign-off bar is always in view now, so the last row is what is scrolled to
  expect(Math.abs((await page.locator("[data-view=paper]").boundingBox())!.y)).toBeLessThanOrEqual(1);
  await expect(signOff(page)).toBeVisible();
});

test("a reading that could not be saved says so on its row, and is saved when tried again", async ({ page }) => {
  await open(page, bina);
  const id = bina.results[0];
  await page.route("**/*", (route) => (route.request().method() === "POST" ? route.abort() : route.continue())); // the save never reaches the server
  await reading(page, id).fill("99");
  await reading(page, id).press("Tab");
  await expect(row(page, id).getByRole("alert")).toHaveText("Nothing was saved. Try again.");
  await expect(chip(page, id)).toHaveText("no mark yet");
  expect(await db.said(id)).toEqual([]);
  // tried again with the server back: 46 + 38 is not 99, and the engine says so
  await page.unroute("**/*");
  await reading(page, id).press("Enter");
  await expect(chip(page, id)).toHaveText("Wrong");
  await expect(row(page, id).getByRole("alert")).toHaveCount(0);
  await expect(note(page, id)).toHaveText("you changed 84 to 99");
  expect(await db.said(id)).toEqual([{ human_read: "99", by: ME, judged: null }]);
});

test("an answer not found on the photo holds the sign-off back until it is given a word or Blank", async ({ page }) => {
  await open(page, chitra);
  const [q1, q2] = chitra.results;
  await expect(row(page, q1)).toContainText("not found on the photo");
  await expect(chip(page, q1)).toHaveText("no mark yet");
  await expect(row(page, q1).locator("[data-cut]")).toHaveCount(0);
  await expect(page.locator("[data-sentence]").first()).toHaveText("Question 1: The reader could not find this question on the photograph.");
  await expect(signOff(page)).toBeDisabled();
  await expect(bar(page)).toContainText("Questions 1, 2 still need a click from you: Reading correct or Blank.");
  await expect(outline(page)).toHaveCount(0); // the picture shows the whole page, nothing outlined
  // a word for question 1 (46 + 38 is 84), by the keyboard: B in the box of question 2 says the child wrote nothing
  await reading(page, q1).fill("84");
  await reading(page, q1).press("Enter");
  await expect(chip(page, q1)).toHaveText("Right");
  await expect(reading(page, q2)).toBeFocused();
  await expect(bar(page)).toContainText("Question 2 still needs a click from you");
  await page.keyboard.press("b");
  await expect(chip(page, q2)).toHaveText("Blank");
  await expect(note(page, q2)).toHaveText("you confirmed blank");
  await expect(signOff(page)).toBeEnabled();
  expect(await db.said(q2)).toEqual([{ human_read: "", by: ME, judged: null }]);
  expect(await db.answer(q2)).toMatchObject({ status: "blank", state: "candidate" });
});

test("nothing waits: the table is one folded line, the whole page shows, and the button may be pressed", async ({ page }) => {
  await open(page, indu);
  await expect(page.locator("[data-take]")).toHaveText("The system read all 6 answers");
  await expect(page.locator("[data-part=standing]")).toContainText("nothing waits for you");
  await expect(page.locator("tbody:not([hidden]) > tr[data-q]")).toHaveCount(0);
  await expect(page.locator("tr[data-fold]")).toContainText("6 read and marked by the system");
  await expect(outline(page)).toHaveCount(0);
  await expect(signOff(page)).toBeEnabled();
  await shoot(page, "d-nothing-waits");
});

// A machine's guess never becomes the educator's word by the one button (review of 4 Dec 2026): it takes one act on its own row.
test("a second reader's guess is not written by the one button: the button is off and names the question until the row is confirmed", async ({ page }) => {
  const [guess, held] = gita.results;
  // the button's own request, made by hand to carry the guess (a press of Indu's page, named Gita's paper and her answers as stored): refused
  await open(page, indu);
  const press = await heldPress(page, indu.sheet, () => signOff(page).click());
  const now = await sql<{ id: string; status: string }[]>`select id, status from item_result where capture_id = ${gita.capture}`;
  const byHand = [{ paper: gita.sheet, rows: [{ result: guess, wrote: "47", blank: false }], shown: Object.fromEntries(now.map((r) => [r.id, `${r.status}|none|\u2205|`])) }];
  expect(JSON.parse(press.body)).toMatchObject([{ paper: indu.sheet }]);
  expect(await (await sendPress(page, press, JSON.stringify(byHand))).text()).toContain("needs a word from you on its own row first: the reader only guessed at it.");
  expect(await db.said(guess)).toEqual([]);
  await open(page, gita);
  await expect(row(page, guess)).toContainText("a guess");
  await expect(reading(page, guess)).toHaveValue("47");
  // why it waits is said whole, as text under its row
  await expect(page.locator("[data-sentence]")).toHaveText(/^Question 1: The reader could not settle this \(3 numbers in the region for 1 answers\)\. A guess from the handwriting model, shown 3 of the child's own answers: 47\. Check the outlined box in the picture; if it is empty, choose Blank\.$/);
  await expect(signOff(page)).toBeDisabled();
  await expect(bar(page)).toContainText("Question 1 still needs a click from you: Reading correct or Blank.");
  await shoot(page, "g-a-guess-untouched-button-off");
  await signOff(page).click({ force: true }); // pressed all the same: nothing happens
  expect(await db.said(guess)).toEqual([]);
  expect(await db.said(held)).toEqual([]);
  expect((await Promise.all(gita.results.map(db.answer))).map((r) => r.state)).toEqual(Array(6).fill("candidate"));
  // one act on the row: Enter keeps what is shown, and says so quietly; editing the box takes that back until it is saved again
  await reading(page, guess).press("Enter");
  await expect(note(page, guess)).toHaveText("you confirmed 47");
  await expect(chip(page, guess)).toHaveText("Wrong");
  await expect(signOff(page)).toBeEnabled();
  await shoot(page, "h-the-guess-confirmed-button-on");
  await reading(page, guess).fill("4");
  await expect(note(page, guess)).toHaveCount(0);
  await expect(chip(page, guess)).toHaveText("no mark yet");
  await reading(page, guess).fill("47");
  await reading(page, guess).press("Tab");
  await expect(chip(page, guess)).toHaveText("Wrong");
  // now the button takes the paper: the guess as the person confirmed it, the reading the reader stood behind as shown
  await signOff(page).click();
  await expect(page).not.toHaveURL(/\/1$/);
  expect(await db.said(guess)).toEqual([{ human_read: "47", by: ME, judged: null }]);
  expect(await db.said(held)).toEqual([{ human_read: "58", by: ME, judged: null }]);
  expect((await Promise.all(gita.results.map(db.answer))).map((r) => [r.state, r.confirmed_by])).toEqual(Array(6).fill(["confirmed", ME]));
});

test("a signed-off answer is read-only: the keys and the box write nothing, and correcting it is a press of its own", async ({ page }) => {
  await open(page, hari);
  const id = hari.results[0];
  await page.getByRole("button", { name: "Show them" }).click();
  await expect(reading(page, id)).toBeDisabled();
  await expect(row(page, id).locator("button[data-accept], button[data-mark-btn]")).toHaveCount(0); // shown, with nothing to press but its "⋯"
  await shoot(page, "i-signed-off-rows-locked");
  const before = { said: await db.said(id), evidence: await db.evidence(hari.results) };
  // B, typing and leaving the row: nothing is written
  await row(page, id).locator("td").first().click();
  await page.keyboard.press("b");
  await page.keyboard.type("48");
  await page.keyboard.press("Tab");
  await reading(page, id).evaluate((el: HTMLInputElement) => el.blur());
  await expect(reading(page, id)).toHaveValue("84");
  expect(await db.said(id)).toEqual(before.said);
  expect(await db.evidence(hari.results)).toEqual(before.evidence);
  // the deliberate path: Correct this answer opens that one row; the word saved is new evidence in this person's name, the old kept
  await row(page, id).locator("details[data-menu] > summary").click();
  await row(page, id).getByRole("button", { name: "Correct this answer (question 1)" }).click();
  await expect(reading(page, id)).toBeFocused();
  await expect(reading(page, hari.results[1])).toBeDisabled();
  await reading(page, id).fill("48");
  await reading(page, id).press("Enter");
  await expect(note(page, id)).toHaveText("corrected: 84 is now 48, as new evidence in your name");
  await expect(chip(page, id)).toHaveText("Wrong");
  await expect(reading(page, id)).toBeDisabled();
  expect(await db.said(id)).toEqual([...before.said, { human_read: "48", by: ME, judged: null }]);
  expect(await db.answer(id)).toMatchObject({ status: "wrong", state: "confirmed" });
  const now = await db.evidence(hari.results);
  expect(now[0].n).toBe(before.evidence[0].n + 1); // exactly one more, which stands over the one before
  expect(now[0].by).toContain(ME);
  expect(now.slice(1)).toEqual(before.evidence.slice(1));
});

test("an answer the engine cannot mark is the person's to mark in its row, and a paper read again is drawn again", async ({ page }) => {
  const faults: string[] = [];
  page.on("pageerror", (e) => void faults.push(String(e)));
  await open(page, jaya);
  const id = jaya.results[0];
  // "?" is nothing the engine can mark: the row offers Right or Wrong, and the button says what it waits for
  await reading(page, id).fill("?");
  await reading(page, id).press("Tab");
  await expect(chip(page, id)).toHaveText("no mark yet");
  await expect(row(page, id).getByRole("alert")).toHaveText("Code cannot mark these words: say Right or Wrong.");
  await expect(signOff(page)).toBeDisabled();
  await expect(bar(page)).toContainText("Question 1 still needs a click from you: Right or Wrong.");
  // the page opened again: the answer still waits with the person's "?" on it, so it is still theirs to mark, and the button still waits
  await open(page, jaya);
  await expect(row(page, id)).toContainText("yours to mark");
  await expect(mark(page, id, "wrong")).toBeVisible();
  await expect(signOff(page)).toBeDisabled();
  await expect(bar(page)).toContainText("Question 1 still needs a click from you: Right or Wrong.");
  // said again as it stands, by Enter in its box and by the button's own request made by hand, it is not written a second time
  await reading(page, id).press("Enter");
  await expect(row(page, id).getByRole("alert")).toHaveText("Code cannot mark these words: say Right or Wrong.");
  await open(page, indu);
  const press = await heldPress(page, indu.sheet, () => signOff(page).click());
  const byHand = [{ paper: jaya.sheet, rows: [{ result: id, wrote: "?", blank: false }], shown: Object.fromEntries(jaya.results.map((r) => [r, r === id ? `unreadable|none|?|${ME}` : "correct|none|\u2205|"])) }];
  expect(await (await sendPress(page, press, JSON.stringify(byHand))).text()).toContain("An answer still needs you");
  expect(await db.said(id)).toEqual([{ human_read: "?", by: ME, judged: null }]);
  await open(page, jaya);
  await mark(page, id, "wrong").click();
  await expect(chip(page, id)).toHaveText("Wrong");
  await expect(signOff(page)).toBeEnabled();
  // the words typed, then the judgement (a judgement's row keeps the reader's own reading, 80)
  expect(await db.said(id)).toEqual([{ human_read: "?", by: ME, judged: null }, { human_read: "80", by: ME, judged: "wrong" }]);
  expect(await db.answer(id)).toMatchObject({ status: "wrong", state: "candidate" });
  // the scan is read a second time while the page is open: every answer has a new id
  const second = await again();
  expect(second.results[0]).not.toBe(id);
  await signOff(page).click();
  await expect(page.locator("[data-sign-error]")).toHaveText("This paper was read again since the page was opened: its answers are shown again.");
  // the rows are the new reading's, the old ones gone, and the page still answers
  await expect(row(page, second.results[0])).toBeVisible();
  await expect(row(page, id)).toHaveCount(0);
  await expect(reading(page, second.results[0])).toHaveValue("80");
  await expect(chip(page, second.results[0])).toHaveText("Wrong");
  await reading(page, second.results[0]).press("Enter");
  await expect(note(page, second.results[0])).toHaveText("you confirmed 80");
  expect(faults).toEqual([]);
  expect((await Promise.all(second.results.map(db.answer))).map((r) => r.state)).toEqual(Array(6).fill("candidate"));
});

// A page nobody could check is not a page that passed (second review, 4 Dec 2026): with the engine not answering whose page it is, no
// write goes through.
test("when the engine cannot say whose page it is, nothing is written: not the sign-off, not a row's word, not a judgement", async ({ page }) => {
  const [one, two] = kavi.results;
  const CANNOT = "Could not check whose page this is: nothing was saved; try again.";
  const refuse = (on: boolean) => page.request.post("/api/test-hooks", { data: { match: on ? "/proof?page=" : "", fail: on } });
  await open(page, kavi);
  try {
    await refuse(true);
    await signOff(page).click();
    await expect(page.locator("[data-sign-error]")).toHaveText(CANNOT);
    await reading(page, two).fill("85");
    await reading(page, two).press("Tab");
    await expect(row(page, two).getByRole("alert")).toHaveText(CANNOT);
    expect(await db.said(one)).toEqual([]);
    expect(await db.said(two)).toEqual([]);
    expect((await Promise.all(kavi.results.map(db.answer))).map((r) => r.state)).toEqual(Array(6).fill("candidate"));
    // a judgement: the words first, with the engine answering; then Wrong, with it silent again
    await refuse(false);
    await reading(page, one).fill("?");
    await reading(page, one).press("Tab");
    await expect(row(page, one).getByRole("alert")).toHaveText("Code cannot mark these words: say Right or Wrong."); // the words are saved
    await refuse(true);
    await mark(page, one, "wrong").click();
    await expect(row(page, one).getByRole("alert")).toHaveText(CANNOT);
    expect(await db.said(one)).toEqual([{ human_read: "?", by: ME, judged: null }]);
    expect((await db.answer(one)).status).toBe("unreadable");
  } finally {
    await refuse(false);
  }
});
