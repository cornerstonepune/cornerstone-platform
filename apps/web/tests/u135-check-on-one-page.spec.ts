/**
 * U135 — checking a child's paper on one page (ADR 0137 points 4 and 5; S22 states C1 to C7, approved 4 Dec 2026; ADR 0160, S22 R8). Nimish:
 * "checking every question shouldnt take more than 2-3 seconds", "max 2 click process". The picture beside one table; the answers that wait
 * first, the settled ones folded; System read is shown, never typed in, and a fix typed in Fix reading is saved in place and marked by the
 * engine; a reading the reader only guessed at needs no press (sign-off stands behind it); only a box the system could not read holds the
 * sign-off; a signed-off answer is read-only. What the one button writes is u136.
 *
 * The papers are the test's own (tests/check-page.ts): Asha's, Bina's and Chitra's copies of one worksheet; and in a second class Gita's (a
 * guess), Hari's (signed off), Indu's (nothing waits) and Jaya's (marked by hand, then read again).
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aClass, aWorksheet } from "./rows";
import { FIXED, ME, NEEDS, READ_IT, SUMS, SUM_ITEMS, UNSURE, aCopy, bar, blank, chip, fix, heldPress, lost, open, outline, right, row, seen, sendPress, shoot, signOff, stored, systemRead, unsure, wrong, type Made } from "./check-page";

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

test("the answers that wait come first, each with why; the settled ones are one folded line that opens, still to fix", async ({ page }) => {
  await open(page, asha);
  const spot = await db.spotOf(asha);
  await expect(page.locator("[data-summary]")).toHaveText(/^6 read: .+ · 4 wait for the educator/);
  await expect(page.locator("[data-summary]")).not.toContainText("Reading correct");
  await expect(page.locator("[data-section=details]")).toContainText("Paper 1 of 3 back");
  // the three the reader did not settle, in page order, then the spot-check: each says why, and what code makes of the reader's own reading
  await expect(page.locator("tbody:not([hidden]) > tr[data-q]")).toHaveCount(4);
  await expect(row(page, asha.results[0])).toContainText("Unsure");
  await expect(row(page, asha.results[0])).toContainText(UNSURE);
  await expect(row(page, asha.results[1])).toContainText("Read as wrong");
  await expect(chip(page, asha.results[1])).toHaveText("Wrong");
  await expect(row(page, asha.results[2])).toContainText("Read as blank");
  await expect(chip(page, asha.results[2])).toHaveText("Blank");
  await expect(row(page, spot)).toContainText("Spot-check");
  // what the system read is shown, never typed in; Fix reading beside it is empty until someone says the system got it wrong
  await expect(systemRead(page, asha.results[0])).toHaveText("84");
  await expect(systemRead(page, asha.results[1])).toHaveText("73");
  await expect(systemRead(page, asha.results[2])).toHaveText("blank");
  await expect(row(page, asha.results[0]).locator("[data-system-read] input")).toHaveCount(0);
  await expect(page.locator("tbody:not([hidden]) > tr[data-q] input[data-fix]")).toHaveCount(4);
  for (const id of asha.results.slice(0, 3)) await expect(fix(page, id)).toHaveValue("");
  await expect(row(page, asha.results[0]).getByLabel("Fix the reading of question 1")).toBeVisible();
  // a number's row has no Reading correct and no Blank (ADR 0160), never Right or Wrong, and nothing in the table leads off the page
  await expect(page.getByRole("button", { name: /Reading correct/ })).toHaveCount(0);
  await expect(page.locator("tr[data-q] button[data-accept], tr[data-q] button[data-mark-btn]")).toHaveCount(0); // a number is never pressed right, wrong or blank
  await expect(page.locator("[data-block=PaperChecker] table").getByRole("link")).toHaveCount(0);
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
  await expect(fix(page, settled[0])).toBeEnabled(); // open: a misread is fixed straight away (ADR 0149, 0160)
  // B with a settled one's row in focus, not in its box, writes nothing and changes nothing
  const was = await fix(page, settled[0]).inputValue();
  await row(page, settled[0]).locator("td").first().click();
  await page.keyboard.press("b");
  await page.keyboard.press("Tab");
  await page.waitForLoadState("networkidle"); // a save, had one been sent, has come back
  await expect(fix(page, settled[0])).toHaveValue(was);
  await expect(chip(page, settled[0])).toHaveText("Right");
  expect(await db.said(settled[0])).toEqual([]);
  expect(await db.answer(settled[0])).toMatchObject({ status: "correct", state: "candidate" });
  await row(page, asha.results[1]).locator("td").first().click();
  await shoot(page, "c-settled-unfolded");
});

test("the row in focus is outlined on the picture, which moves to it; the arrow keys walk the rows, and Enter in an untouched box writes nothing and goes on", async ({ page }) => {
  await open(page, asha);
  const [one, two] = asha.results;
  // question 1, the first that waits, is in focus as the page opens: outlined, and the picture brought to it
  await expect(row(page, one)).toHaveAttribute("aria-current", "true");
  const first = await outline(page).getAttribute("style");
  await expect.poll(async () => Number(await page.locator("[data-zoom]").getAttribute("data-zoom"))).toBeGreaterThan(1);
  await expect(page.locator("figure[data-block=PageImage] figcaption")).toContainText("Brought to question 1");
  // down: the keyboard goes into the row in focus, then to question 2, whose box is the one outlined
  await page.keyboard.press("ArrowDown");
  await expect(fix(page, one)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(fix(page, two)).toBeFocused();
  await expect(row(page, two)).toHaveAttribute("aria-current", "true");
  await expect(row(page, one)).not.toHaveAttribute("aria-current", "true");
  await expect.poll(() => outline(page).getAttribute("style")).not.toBe(first);
  const [frame, ring] = [await page.locator("[data-zoom]").boundingBox(), await outline(page).boundingBox()];
  expect(ring!.y).toBeGreaterThanOrEqual(frame!.y - 1);
  expect(ring!.y + ring!.height).toBeLessThanOrEqual(frame!.y + frame!.height + 1);
  // the row in focus says why it waits, whole, as text on the page
  await expect(row(page, two).locator("[data-says]")).toHaveText("Question 2: The reader read 73, a wrong answer. Every wrong answer is checked by a person before it counts.");
  await shoot(page, "a-waiting-first-row-2-in-focus");
  // up; Enter in question 1's empty Fix reading goes on to question 2: the guess needs no press, nothing is written, nothing signed off
  await page.keyboard.press("ArrowUp");
  await expect(fix(page, one)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(fix(page, two)).toBeFocused();
  await page.waitForLoadState("networkidle"); // a save, had one been sent, has come back
  expect(await db.said(one)).toEqual([]);
  expect(await db.answer(one)).toMatchObject({ state: "candidate" });
  await expect(signOff(page)).toBeEnabled();
  // the keys, said under the bar, name Fix reading and never Reading correct
  await expect(bar(page)).toContainText("Fix reading");
  await expect(bar(page)).not.toContainText("Reading correct");
  // the pointer over a row brings that one into focus; nothing opened, nothing loaded
  await row(page, asha.results[2]).hover();
  await expect(row(page, asha.results[2])).toHaveAttribute("aria-current", "true");
  expect(page.url()).not.toContain("answer=");
});

test("a fix is saved in place, with no navigation, and the row shows the mark the engine gives it and what the system read", async ({ page }) => {
  await open(page, asha);
  const id = asha.results[1];
  const loads: string[] = [];
  page.on("framenavigated", (f) => f === page.mainFrame() && loads.push(f.url()));
  await page.evaluate(() => ((window as unknown as { stays: boolean }).stays = true));
  const here = page.url();
  await expect(chip(page, id)).toHaveText("Wrong");
  await fix(page, id).fill("85");
  await fix(page, id).press("Tab");
  // 57 + 28 is 85: the engine says right, and the row says, in full, what the system had read; no Misread tag
  await expect(chip(page, id)).toHaveText("Right");
  await expect(row(page, id)).toContainText(FIXED("73"));
  await expect(row(page, id)).not.toContainText("Misread");
  await expect(systemRead(page, id)).toHaveText("73");
  await expect(fix(page, id)).toHaveValue("85");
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
  // nothing holds the sign-off: the foot counts the fix and the readings left as the system read them
  await expect(bar(page)).toContainText("6 answers: 1 fixed by you, 5 as the system read them");
  await expect(signOff(page)).toBeEnabled();
});

test("the paper checked on one page fits a phone and its sign-off is in view", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, asha);
  await shoot(page, "e-phone-top-of-page", false);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await page.locator("tbody:not([hidden]) > tr[data-q]").last().scrollIntoViewIfNeeded(); // the sign-off bar is always in view now, so the last row is what is scrolled to
  await expect(signOff(page)).toBeVisible();
});

test("a fix that could not be saved says so on its row, and is saved when tried again", async ({ page }) => {
  await open(page, bina);
  const id = bina.results[0];
  await page.route("**/*", (route) => (route.request().method() === "POST" ? route.abort() : route.continue())); // the save never reaches the server
  await fix(page, id).fill("99");
  await fix(page, id).press("Tab");
  await expect(row(page, id).getByRole("alert")).toHaveText("Nothing was saved. Try again.");
  await expect(chip(page, id)).toHaveText("Not marked");
  expect(await db.said(id)).toEqual([]);
  // tried again with the server back: 46 + 38 is not 99, and the engine says so
  await page.unroute("**/*");
  await fix(page, id).press("Enter");
  await expect(chip(page, id)).toHaveText("Wrong");
  await expect(row(page, id).getByRole("alert")).toHaveCount(0);
  await expect(row(page, id)).toContainText(FIXED("84"));
  expect(await db.said(id)).toEqual([{ human_read: "99", by: ME, judged: null }]);
});

test("an answer not found on the photo could not be read: it holds the sign-off back until it is given a reading or B", async ({ page }) => {
  await open(page, chitra);
  const [q1, q2] = chitra.results;
  await expect(systemRead(page, q1)).toHaveText("could not read");
  await expect(row(page, q1)).toContainText("Needs a reading");
  await expect(row(page, q1)).toContainText(NEEDS);
  await expect(fix(page, q1)).toHaveValue("");
  await expect(fix(page, q1)).toHaveAttribute("placeholder", "type it");
  await expect(row(page, q1).locator("[data-cut]")).toHaveCount(0);
  await expect(page.locator("[data-sentence]").first()).toHaveText("Question 1: The reader could not find this question on the photograph.");
  await expect(signOff(page)).toBeDisabled();
  await expect(bar(page)).toContainText("2 answers need a reading (questions 1, 2)");
  await expect(outline(page)).toHaveCount(0); // the picture shows the whole page, nothing outlined
  // a reading for question 1 (46 + 38 is 84), by the keyboard: B in the box of question 2 says the child wrote nothing
  await fix(page, q1).fill("84");
  await fix(page, q1).press("Enter");
  await expect(chip(page, q1)).toHaveText("Right");
  await expect(row(page, q1)).toContainText(READ_IT);
  await expect(row(page, q1)).not.toContainText("Needs a reading");
  await expect(fix(page, q2)).toBeFocused();
  await expect(bar(page)).toContainText("1 answer needs a reading (question 2)");
  await page.keyboard.press("b");
  await expect(chip(page, q2)).toHaveText("Blank");
  await expect(row(page, q2)).not.toContainText("Needs a reading");
  await expect(signOff(page)).toBeEnabled();
  expect(await db.said(q2)).toEqual([{ human_read: "", by: ME, judged: null }]);
  expect(await db.answer(q2)).toMatchObject({ status: "blank", state: "candidate" });
});

test("nothing waits: the rows show under their page's heading, the whole page shows, and the button may be pressed", async ({ page }) => {
  await open(page, indu);
  await expect(page.locator("[data-summary]")).toHaveText("6 read: 6 right · nothing waits for the educator");
  await expect(page.locator("tbody:not([hidden]) > tr[data-q]")).toHaveCount(6);
  await expect(page.locator("tr[data-fold]")).toHaveText("Page 1 · questions 1–6");
  await expect(outline(page)).toHaveCount(0);
  await expect(signOff(page)).toBeEnabled();
  await expect(bar(page)).toContainText("6 answers: 0 fixed by you, 6 as the system read them");
  await shoot(page, "d-nothing-waits");
});

// A guess no longer takes a press of its own (ADR 0160, superseding ADR 0137's per-row press): the sign-off stands behind every reading left alone.
test("a second reader's guess needs no press of its own: the button is on, and signing off keeps the guess as the person's word", async ({ page }) => {
  const [guess, held] = gita.results;
  await open(page, gita);
  await expect(row(page, guess)).toContainText("Guess");
  await expect(systemRead(page, guess)).toHaveText("47");
  await expect(fix(page, guess)).toHaveValue("");
  // why it waits is said whole, as text under its row, and the row says to glance, not to press
  await expect(page.locator("[data-sentence]")).toHaveText(/^Question 1: The reader could not settle this \(3 numbers in the region for 1 answers\)\. A guess from the handwriting model, shown 3 of the child's own answers: 47\. Check the outlined box in the picture; if it is empty, choose Blank\.$/);
  await expect(row(page, guess)).toContainText(UNSURE);
  await expect(signOff(page)).toBeEnabled();
  await expect(bar(page)).toContainText("6 answers: 0 fixed by you, 6 as the system read them");
  await shoot(page, "g-a-guess-untouched-button-on");
  // a fix begun and put back with Esc writes nothing
  await fix(page, guess).fill("4");
  await fix(page, guess).press("Escape");
  await expect(fix(page, guess)).toHaveValue("");
  await page.waitForLoadState("networkidle"); // a save, had one been sent, has come back
  expect(await db.said(guess)).toEqual([]);
  expect((await Promise.all(gita.results.map(db.answer))).map((r) => r.state)).toEqual(Array(6).fill("candidate"));
  // the button takes the paper: the guess and the reading the reader stood behind, each as shown, in the person's name
  await signOff(page).click();
  await expect(page).not.toHaveURL(/\/1$/);
  expect(await db.said(guess)).toEqual([{ human_read: "47", by: ME, judged: null }]);
  expect(await db.said(held)).toEqual([{ human_read: "58", by: ME, judged: null }]);
  expect((await Promise.all(gita.results.map(db.answer))).map((r) => [r.state, r.confirmed_by])).toEqual(Array(6).fill(["confirmed", ME]));
});

test("a signed-off answer is read-only: the keys and the box write nothing, and correcting it is a press of its own", async ({ page }) => {
  await open(page, hari);
  const id = hari.results[0];
  await expect(fix(page, id)).toBeDisabled();
  await expect(systemRead(page, id)).toHaveText("84");
  await expect(row(page, id).locator("button[data-accept], button[data-mark-btn]")).toHaveCount(0); // shown, with nothing to press but its "⋯"
  await shoot(page, "i-signed-off-rows-locked");
  const before = { said: await db.said(id), evidence: await db.evidence(hari.results) };
  // B, typing and leaving the row: nothing is written
  await row(page, id).locator("td").first().click();
  await page.keyboard.press("b");
  await page.keyboard.type("48");
  await page.keyboard.press("Tab");
  await fix(page, id).blur();
  await expect(fix(page, id)).toHaveValue("");
  expect(await db.said(id)).toEqual(before.said);
  expect(await db.evidence(hari.results)).toEqual(before.evidence);
  // the deliberate path: Correct this answer opens that one row; the word saved is new evidence in this person's name, the old kept
  await row(page, id).locator("details[data-menu] > summary").click();
  await row(page, id).getByRole("button", { name: "Correct this answer (question 1)" }).click();
  await expect(fix(page, id)).toBeFocused();
  await expect(fix(page, hari.results[1])).toBeDisabled();
  await fix(page, id).fill("48");
  await fix(page, id).press("Enter");
  await expect(row(page, id)).toContainText(FIXED("84"));
  await expect(chip(page, id)).toHaveText("Wrong");
  await expect(fix(page, id)).toBeDisabled();
  await expect(fix(page, id)).toHaveValue("48");
  expect(await db.said(id)).toEqual([...before.said, { human_read: "48", by: ME, judged: null }]);
  expect(await db.answer(id)).toMatchObject({ status: "wrong", state: "confirmed" });
  const now = await db.evidence(hari.results);
  expect(now[0].n).toBe(before.evidence[0].n + 1); // exactly one more, which stands over the one before
  expect(now[0].by).toContain(ME);
  expect(now.slice(1)).toEqual(before.evidence.slice(1));
});

test("something typed of a number that code cannot mark leaves it needing a reading, never Right or Wrong, and a paper read again is drawn again", async ({ page }) => {
  const faults: string[] = [];
  page.on("pageerror", (e) => void faults.push(String(e)));
  await open(page, jaya);
  const id = jaya.results[0];
  const CANNOT = /^Code cannot mark that: type the number the child wrote/;
  const noPress = () => expect(row(page, id).locator("button[data-mark-btn], button[data-accept]")).toHaveCount(0);
  // "?" is nothing the engine can mark, and a number is no one's to press right, wrong or blank: the row needs a number, and the foot says so
  await fix(page, id).fill("?");
  await fix(page, id).press("Tab");
  await expect(chip(page, id)).toHaveText("Not marked");
  await expect(row(page, id).getByRole("alert")).toHaveText(CANNOT);
  await noPress();
  await expect(signOff(page)).toBeDisabled();
  await expect(bar(page)).toContainText("1 answer needs a reading (question 1)");
  // the page opened again: the answer still waits with the person's "?" in its Fix reading, and still for a number
  await open(page, jaya);
  await expect(fix(page, id)).toHaveValue("?");
  await expect(systemRead(page, id)).toHaveText("80");
  await noPress();
  await expect(signOff(page)).toBeDisabled();
  await expect(bar(page)).toContainText("1 answer needs a reading (question 1)");
  // said again as it stands, by the button's own request made by hand, it is not written a second time
  await open(page, indu);
  const press = await heldPress(page, indu.sheet, () => signOff(page).click());
  const byHand = [{ paper: jaya.sheet, rows: [{ result: id, wrote: "?", blank: false }], shown: Object.fromEntries(jaya.results.map((r) => [r, r === id ? `unreadable|none|?|${ME}` : "correct|none|\u2205|"])) }];
  expect(await (await sendPress(page, press, JSON.stringify(byHand))).text()).toContain("An answer still needs you");
  expect(await db.said(id)).toEqual([{ human_read: "?", by: ME, judged: null }]);
  // the number typed over it (80, the reader's own reading): the engine marks it, and no judgement is stored
  await open(page, jaya);
  await fix(page, id).fill("80");
  await fix(page, id).press("Enter");
  await expect(chip(page, id)).toHaveText("Wrong");
  await expect(signOff(page)).toBeEnabled();
  expect(await db.said(id)).toEqual([{ human_read: "?", by: ME, judged: null }, { human_read: "80", by: ME, judged: null }]);
  expect(await db.answer(id)).toMatchObject({ status: "wrong", state: "candidate" });
  // the scan is read a second time while the page is open: every answer has a new id
  const second = await again();
  expect(second.results[0]).not.toBe(id);
  await signOff(page).click();
  await expect(page.locator("[data-sign-error]")).toHaveText("This paper was read again since the page was opened: its answers are shown again.");
  // the rows are the new reading's, the old ones gone, and the page still answers
  await expect(row(page, second.results[0])).toBeVisible();
  await expect(row(page, id)).toHaveCount(0);
  await expect(systemRead(page, second.results[0])).toHaveText("80");
  await expect(fix(page, second.results[0])).toHaveValue("");
  await expect(chip(page, second.results[0])).toHaveText("Wrong");
  await expect(signOff(page)).toBeEnabled();
  expect(faults).toEqual([]);
  expect((await Promise.all(second.results.map(db.answer))).map((r) => r.state)).toEqual(Array(6).fill("candidate"));
});

// A page nobody could check is not a page that passed (second review, 4 Dec 2026): with the engine not answering whose page it is, no
// write goes through.
test("when the engine cannot say whose page it is, nothing is written: not the sign-off, not a row's word", async ({ page }) => {
  const [one, two] = kavi.results; // a judgement refused the same way: u137
  const CANNOT = "Could not check whose page this is: nothing was saved; try again.";
  const refuse = (on: boolean) => page.request.post("/api/test-hooks", { data: { match: on ? "/proof?page=" : "", fail: on } });
  await open(page, kavi);
  try {
    await refuse(true);
    await signOff(page).click();
    await expect(page.locator("[data-sign-error]")).toHaveText(CANNOT);
    await fix(page, two).fill("85");
    await fix(page, two).press("Tab");
    await expect(row(page, two).getByRole("alert")).toHaveText(CANNOT);
    expect(await db.said(one)).toEqual([]);
    expect(await db.said(two)).toEqual([]);
    expect((await Promise.all(kavi.results.map(db.answer))).map((r) => r.state)).toEqual(Array(6).fill("candidate"));
  } finally {
    await refuse(false);
  }
});
