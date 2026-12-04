/**
 * U135 — checking a child's paper on one page (ADR 0137 points 4 and 5; S22 states C1 to C7, approved 4 Dec 2026). Nimish: "checking every
 * question shouldnt take more than 2-3 seconds", "max 2 click process". The picture beside one table; the answers that wait first, the settled
 * ones folded; a reading typed over is saved in place and marked by the engine; one button accepts the paper, signs it off and opens the next.
 *
 * The papers are the test's own (tests/rows.ts). A class of five on one worksheet: Asha's, Bina's and Chitra's copies are back, Dev's and
 * Esha's are not. A second class, for what the one button writes: Gita's copy with one of each kind of row, Hari's for a save that fails
 * midway, Indu's with nothing waiting. Each copy's scan is a page drawn here (no child's scan is in the repository): the questions down the
 * left, each answer written in its own box.
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import postgres from "postgres";
import { paperAt } from "./paper-screen";
import { aClass, aReadPaper, aWorksheet, type Read } from "./rows";
import { TEST_STAFF } from "./global-setup";

// Not @core: the browser core is at its budget of 120. The nightly suite runs it.
test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1280, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());

const ME = TEST_STAFF.email;
const SECTION = "U135-CHK";
const MIX = "U135-MIX";
const HELD = { wrong: "read as a wrong answer; a person checks every wrong answer before it counts", blank: "read as blank; a person checks every blank before it counts" };
const SUMS = ["46 + 38", "57 + 28", "68 + 27", "59 + 24", "35 + 47", "26 + 18"];
const WORDS = "Which place did you regroup?";
// each question's own printed box, down the page, as fractions of it
const at = (n: number) => [0.55, 0.1 * n, 0.9, 0.1 * n + 0.06];
const box = (n: number) => ({ box: at(n), boxes: 1 });
// an answer the reader settled alone (one of a paper's is its spot-check), and one a person has since looked at
const right: Read = { status: "correct", key: true };
const seen = (n: number): Read => ({ ...right, ...box(n), checkedBy: "rows.ts" });
const unsure = (guess: string, n: number): Read => ({ status: "unreadable", why: "under the confidence floor", guess, ...box(n) });

/** A copy as it was scanned: a page with each question printed and what the child wrote in its box (`wrote`, in question order). */
const SCANS = mkdtempSync(path.join(tmpdir(), "u135-"));
async function scan(browser: Browser, name: string, questions: string[], wrote: string[]): Promise<string> {
  const [W, H] = [1240, 1754];
  const shot = await browser.newPage({ viewport: { width: W, height: H } });
  const rows = questions
    .map((q, i) => {
      const [l, t, r, b] = at(i + 1);
      const edge = "border:thin solid black;display:flex;align-items:center;justify-content:center;font:italic 64px cursive";
      return `<div style="position:absolute;left:${W * 0.08}px;top:${H * t}px;font:44px sans-serif;line-height:${H * (b - t)}px">${i + 1}. ${q}${q.includes("?") ? "" : " ="}</div>
        <div style="position:absolute;box-sizing:border-box;left:${W * l}px;top:${H * t}px;width:${W * (r - l)}px;height:${H * (b - t)}px;${edge}">${wrote[i] ?? ""}</div>`;
    })
    .join("");
  await shot.setContent(`<body style="margin:0;background:white">${rows}</body>`, { waitUntil: "load" });
  // not before the page has laid out its fonts and painted (as u50 draws its own page)
  await shot.evaluate(() => document.fonts.ready.then(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))));
  const file = path.join(SCANS, `${name}.png`);
  writeFileSync(file, await shot.screenshot());
  await shot.close();
  return file;
}

type Made = { sheet: string; capture: string; results: string[] };
let asha: Made, bina: Made, chitra: Made, gita: Made, hari: Made, indu: Made;
const OUT = ["CSU135D4", "CSU135E5"];

test.beforeAll(async ({ browser }) => {
  const kids = await aClass(sql, SECTION, "G2", ["Asha", "Bina", "Chitra", "Dev", "Esha"]);
  const sums = SUMS.map((expr, i) => ({ n: i + 1, page: 1, expr, question: expr }));
  const w = await aWorksheet(sql, { code: "U135-A", title: "U135 paper", date: "2026-12-01", band: "G2", week: "U135-WEEK", items: sums });
  const state = (ids: string[], s: string) => sql`update item_result set raw_read = (raw_read::jsonb || ${sql.json({ answer_state: s })})::text where id = any(${ids})`;
  const paper = async (on: typeof w, questions: string[], qr: string, child: string, wrote: string[], reads: Read[]) =>
    aReadPaper(sql, { qr, child, template: on.template, items: on.items, reads, file: await scan(browser, qr, questions, wrote) });
  // Asha: the reader unsure of 84 (which is right), 73 read where the child wrote 85, a blank, and three it settled
  asha = await paper(w, SUMS, "CSU135A1", kids.Asha, ["84", "85", "", "83", "82", "44"], [unsure("84", 1), { status: "needs_teacher", read: "73", why: HELD.wrong, guess: "73", ...box(2) }, { status: "needs_teacher", why: HELD.blank, ...box(3) }, right, right, right]);
  bina = await paper(w, SUMS, "CSU135B2", kids.Bina, ["84", "85", "95", "83", "82", "44"], [unsure("84", 1), right, right, right, right, right]);
  // Chitra: the photograph ends above questions 1 and 2, which were not found on it
  const lost: Read = { status: "needs_teacher", why: "the question was not found on the photograph" };
  chitra = await paper(w, SUMS, "CSU135C3", kids.Chitra, ["", "", "95", "83", "82", "44"], [lost, lost, right, right, right, right]);
  // as the reader leaves them: writing it could not make out is illegible, a question it did not find is not found
  await state([asha.results[0], bina.results[0]], "illegible");
  await state(chitra.results.slice(0, 2), "not_found");
  // Dev and Esha: their copies were given out and are not back (and nobody has said they were away)
  const [{ tenant_id }] = await sql<{ tenant_id: string }[]>`select tenant_id from sheet_instance where id = ${asha.sheet}`;
  for (const [qr, child] of [[OUT[0], kids.Dev], [OUT[1], kids.Esha]]) {
    await sql`insert into sheet_instance (tenant_id, qr_code, sheet_template_id, child_id, print_status)
              select ${tenant_id}, ${qr}, ${w.template}, ${child}, 'with_teacher' where not exists (select 1 from sheet_instance where qr_code = ${qr})`;
  }
  await sql`delete from flow_run where flow = 'absent' and request ->> 'qr' = any(${OUT})`;

  // the second class: six sums and a sentence, which only a person can mark
  const more = await aClass(sql, MIX, "G2", ["Gita", "Hari", "Indu"]);
  const m = await aWorksheet(sql, { code: "U135-M", title: "U135 mixed paper", date: "2026-12-01", band: "G2", week: "U135-WEEK", items: [...sums, { n: 7, page: 1, kind: "text", rung: "X1", question: WORDS }] });
  const asked = [...SUMS, WORDS];
  // Gita: a wrong answer read (74), two readings the reader was unsure of, three it settled, and a sentence
  gita = await paper(m, asked, "CSU135G1", more.Gita, ["74", "85", "", "83", "82", "44", "the tens"], [
    { status: "needs_teacher", read: "74", why: HELD.wrong, guess: "74", ...box(1) }, unsure("35", 2), unsure("9", 3), right, right, right,
    { status: "needs_teacher", why: "a tick or a sentence is a person's to read", ...box(7) },
  ]);
  await state([gita.results[1], gita.results[2]], "illegible");
  await state([gita.results[6]], "for_a_person");
  // Hari: two readings the reader was unsure of and a blank, then what it settled
  hari = await paper(m, asked, "CSU135H2", more.Hari, ["84", "85", "", "83", "82", "44", ""], [unsure("84", 1), unsure("85", 2), { status: "needs_teacher", why: HELD.blank, ...box(3) }, right, right, right]);
  await state(hari.results.slice(0, 2), "illegible");
  // Indu: every answer settled, and each already looked at by a person: nothing waits, not even a spot-check
  indu = await paper(m, asked, "CSU135I3", more.Indu, ["84", "85", "95", "83", "82", "44", ""], SUMS.map((_, i) => seen(i + 1)));
  await sql.unsafe("drop trigger if exists u135_refuse on read_correction");
});

/** `U135_SHOTS=<folder>` also saves a screenshot of each state, for looking at. */
const shoot = async (page: Page, label: string, whole = true) => {
  if (process.env.U135_SHOTS) await page.screenshot({ path: path.join(process.env.U135_SHOTS, `${label}.png`), fullPage: whole });
};
const row = (page: Page, id: string) => page.locator(`tr[data-q="${id}"]`);
const reading = (page: Page, id: string) => row(page, id).locator("input[data-reading]");
const chip = (page: Page, id: string) => row(page, id).locator("[data-block=StatusChip]");
const signOff = (page: Page) => page.getByRole("button", { name: /^All correct: sign off/ });
const outline = (page: Page) => page.getByTestId("crop-outline");
const addressOf = async (p: Made) => new RegExp(`${(await paperAt({ sheet: p.sheet })).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
async function open(page: Page, p: Made) {
  await page.goto(await paperAt({ sheet: p.sheet }));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Check the answers");
  await expect(page.locator("[data-ready]")).toBeAttached(); // the page's scripts have taken it over
}
/** The paper's one spot-check, as the page and the list of answers to check choose it: the settled answer with the smallest md5 of its id. */
const spotOf = async (p: Made) => (await sql<{ id: string }[]>`select id from item_result where capture_id = ${p.capture} and status = 'correct' order by md5(id::text) limit 1`)[0].id;
const answer = async (id: string) =>
  (await sql<{ status: string; state: string; confirmed_by: string | null }[]>`select status, state, confirmed_by from item_result where id = ${id}`)[0];
/** What people have said of one answer, oldest first: what was written (`judged` null) and a judgement of it. */
const said = (id: string) =>
  sql<{ human_read: string; by: string; judged: string | null }[]>`select human_read, by, judged from read_correction where item_result_id = ${id} order by created_at`;
const words = async (id: string) => (await said(id)).filter((r) => r.judged === null).map(({ human_read, by }) => ({ human_read, by }));
const evidence = async (ids: string[]) =>
  (await sql<{ id: string; n: number; by: string[] }[]>`
    select r.id, count(e.id)::int as n, coalesce(array_agg(distinct e.confirmed_by) filter (where e.id is not null), '{}') as by
    from item_result r left join evidence_event e on e.item_result_id = r.id where r.id = any(${ids}) group by r.id`)
    .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));

test("the answers that wait come first, each with why; the settled ones are one folded line that opens, still to type over", async ({ page }) => {
  await open(page, asha);
  const spot = await spotOf(asha);
  await expect(page.locator("[data-take]")).toHaveText("4 answers need your eye · 2 read and marked by the system");
  await expect(page.locator("[data-part=standing]")).toContainText("4 answers wait for you");
  await expect(page.locator("[data-part=standing]")).toContainText("Paper 1 of 3 back");
  // the three the reader did not settle, in page order, then the spot-check: each says why, and what code makes of the reader's own reading
  const waiting = page.locator("tbody:not([hidden]) > tr[data-q]");
  await expect(waiting).toHaveCount(4);
  await expect(row(page, asha.results[0])).toContainText("reader unsure");
  await expect(row(page, asha.results[0])).toContainText("no mark yet");
  await expect(row(page, asha.results[1])).toContainText("read as wrong");
  await expect(chip(page, asha.results[1])).toHaveText("Wrong");
  await expect(row(page, asha.results[2])).toContainText("read as blank");
  await expect(chip(page, asha.results[2])).toHaveText("Blank");
  await expect(row(page, spot)).toContainText("spot-check");
  await expect(reading(page, asha.results[0])).toHaveValue("84");
  await expect(reading(page, asha.results[2])).toHaveValue("");
  // a number is never pressed right or wrong, nothing is saved by a button of its own, and nothing leads off the page
  await expect(page.locator("[data-block=PaperChecker]").getByRole("button", { name: /^(Right|Wrong)/ })).toHaveCount(0);
  await expect(page.locator("[data-block=PaperChecker] table").getByRole("link")).toHaveCount(0);
  await expect(row(page, asha.results[0]).getByRole("button", { name: "Blank for question 1" })).toBeVisible();
  // the child's writing is cut out of the page's own photograph: no second picture is asked for
  const cut = row(page, asha.results[1]).locator("[data-cut] img");
  await expect(cut).toHaveAttribute("src", new RegExp(`^/api/scan/${asha.capture}/1$`));
  await expect.poll(() => cut.evaluate((i: HTMLImageElement) => i.naturalWidth), { timeout: 15_000 }).toBeGreaterThan(0);
  // the two it settled are folded under one line
  const fold = page.locator("tr[data-fold]").filter({ hasText: "2 read and marked by the system" });
  await expect(fold).toHaveAttribute("data-fold", "closed");
  await expect(fold).toContainText("2 right");
  const settled = asha.results.slice(3).filter((id) => id !== spot);
  await expect(row(page, settled[0])).toBeHidden();
  // (a) for looking at: a middle row in focus, the picture moved to it
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(row(page, asha.results[1])).toHaveAttribute("aria-current", "true");
  await shoot(page, "a-waiting-first-row-2-in-focus");
  await fold.getByRole("button", { name: "Show them" }).click();
  await expect(row(page, settled[0])).toBeVisible();
  await expect(chip(page, settled[0])).toHaveText("Right");
  await expect(reading(page, settled[0])).toBeEditable();
  await row(page, asha.results[1]).locator("td").first().click();
  await shoot(page, "c-settled-unfolded");
});

test("the row in focus is outlined on the picture, which moves to it; the arrow keys walk the rows", async ({ page }) => {
  await open(page, asha);
  // question 1, the first that waits, is in focus as the page opens: outlined, and the picture brought to it
  await expect(row(page, asha.results[0])).toHaveAttribute("aria-current", "true");
  await expect(outline(page)).toBeVisible();
  const first = await outline(page).getAttribute("style");
  await expect.poll(async () => Number(await page.locator("[data-zoom]").getAttribute("data-zoom"))).toBeGreaterThan(1);
  await expect(page.locator("figure[data-block=PageImage] figcaption")).toContainText("Brought to question 1");
  // down: question 2 holds the keyboard, its box is the one outlined
  await page.keyboard.press("ArrowDown");
  await expect(reading(page, asha.results[0])).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(reading(page, asha.results[1])).toBeFocused();
  await expect(row(page, asha.results[1])).toHaveAttribute("aria-current", "true");
  await expect(row(page, asha.results[0])).not.toHaveAttribute("aria-current", "true");
  await expect.poll(() => outline(page).getAttribute("style")).not.toBe(first);
  await expect(page.locator("figure[data-block=PageImage] figcaption")).toContainText("Brought to question 2");
  // the outlined box is inside the picture's frame, not scrolled out of it
  const [frame, mark] = [await page.locator("[data-zoom]").boundingBox(), await outline(page).boundingBox()];
  expect(mark!.y).toBeGreaterThanOrEqual(frame!.y - 1);
  expect(mark!.y + mark!.height).toBeLessThanOrEqual(frame!.y + frame!.height + 1);
  // up again; and the pointer over a row brings that one into focus
  await page.keyboard.press("ArrowUp");
  await expect(reading(page, asha.results[0])).toBeFocused();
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
  await expect(row(page, id).locator("[data-note]")).toHaveText("you changed 73 to 85");
  await expect(row(page, id)).toHaveAttribute("data-mark", "right");
  await row(page, id).locator("td").first().click();
  await shoot(page, "b-reading-typed-over");
  // the same page: not loaded again, not moved, the row where it was
  expect(page.url()).toBe(here);
  expect(loads).toEqual([]);
  expect(await page.evaluate(() => (window as unknown as { stays?: boolean }).stays)).toBe(true);
  await expect(page.locator("tbody:not([hidden]) > tr[data-q]").nth(1)).toHaveAttribute("data-q", id);
  // the person's word is a new row beside the reader's own reading, which stays; the answer is marked and not yet signed off
  expect(await words(id)).toEqual([{ human_read: "85", by: ME }]);
  expect(await answer(id)).toMatchObject({ status: "correct", state: "candidate" });
  const [{ read }] = await sql<{ read: string }[]>`select raw_read::jsonb ->> 'child_answer' as read from item_result where id = ${id}`;
  expect(read).toBe("73");
  await expect(page.locator("[data-part=standing]")).toContainText("3 answers wait for you");
});

test("the paper checked on one page fits a phone, the picture staying at the top", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, asha);
  await shoot(page, "e-phone-top-of-page", false);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await page.locator("[data-part=sign-off]").scrollIntoViewIfNeeded();
  const picture = await page.locator("[data-view=paper]").boundingBox();
  expect(Math.abs(picture!.y)).toBeLessThanOrEqual(1);
  await expect(signOff(page)).toBeVisible();
  await shoot(page, "e-phone-scrolled-picture-stays", false);
});

test("a reading that could not be saved says so on its row, and is saved when tried again", async ({ page }) => {
  await open(page, bina);
  const id = bina.results[0];
  // the save never reaches the server
  await page.route("**/*", (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  await reading(page, id).fill("99");
  await reading(page, id).press("Tab");
  await expect(row(page, id).getByRole("alert")).toHaveText("Nothing was saved. Try again.");
  await expect(chip(page, id)).toHaveText("no mark yet");
  expect(await said(id)).toEqual([]);
  // tried again with the server back: 46 + 38 is not 99, and the engine says so
  await page.unroute("**/*");
  await reading(page, id).press("Enter");
  await expect(chip(page, id)).toHaveText("Wrong");
  await expect(row(page, id).getByRole("alert")).toHaveCount(0);
  await expect(row(page, id).locator("[data-note]")).toHaveText("you changed 84 to 99");
  expect(await words(id)).toEqual([{ human_read: "99", by: ME }]);
});

test("All correct confirms every row that waits in the person's name, signs the paper off and opens the next child's", async ({ page }) => {
  await open(page, asha);
  const spot = await spotOf(asha);
  await expect(signOff(page)).toBeEnabled();
  await expect(signOff(page)).toHaveText("All correct: sign off and open the next child");
  await signOff(page).click();
  // Bina's paper takes this one's place
  await expect(page).toHaveURL(await addressOf(bina));
  await expect(page.locator("[data-part=standing]")).toContainText("Paper 2 of 3 back");
  // each row that waited is confirmed as it stood, by this person: the reader's guess, the blank, the spot-check (the one typed over already was)
  expect(await words(asha.results[0])).toEqual([{ human_read: "84", by: ME }]);
  expect(await words(asha.results[1])).toEqual([{ human_read: "85", by: ME }]);
  expect(await words(asha.results[2])).toEqual([{ human_read: "", by: ME }]);
  expect((await words(spot)).map((r) => r.by)).toEqual([ME]);
  // and the paper is signed off in their name: every answer evidence, the three signals as they were marked
  const now = await Promise.all(asha.results.map(answer));
  expect(now.map((r) => r.state)).toEqual(Array(6).fill("confirmed"));
  expect(new Set(now.map((r) => r.confirmed_by))).toEqual(new Set([ME]));
  expect(now.map((r) => r.status)).toEqual(["correct", "correct", "blank", "correct", "correct", "correct"]);
  expect((await evidence(asha.results)).map((e) => e.n)).toEqual(Array(6).fill(1));
});

test("an answer not found on the photo holds the sign-off back until it is given a word or Blank", async ({ page }) => {
  await open(page, chitra);
  const [q1, q2] = chitra.results;
  await expect(row(page, q1)).toContainText("not found on the photo");
  await expect(row(page, q1)).toContainText("no mark yet");
  await expect(row(page, q1).locator("[data-cut]")).toHaveCount(0);
  await expect(signOff(page)).toBeDisabled();
  await expect(page.locator("[data-part=sign-off]")).toContainText("Questions 1, 2 have no reading: type what the child wrote, or press Blank.");
  // the picture shows the whole page, nothing outlined
  await expect(outline(page)).toHaveCount(0);
  // a word for question 1 (46 + 38 is 84), by the keyboard: B in the box of question 2 says the child wrote nothing
  await reading(page, q1).fill("84");
  await reading(page, q1).press("Enter");
  await expect(chip(page, q1)).toHaveText("Right");
  await expect(signOff(page)).toBeDisabled();
  await expect(page.locator("[data-part=sign-off]")).toContainText("Question 2 has no reading");
  await reading(page, q2).press("b");
  await expect(chip(page, q2)).toHaveText("Blank");
  await expect(signOff(page)).toBeEnabled();
  expect(await words(q2)).toEqual([{ human_read: "", by: ME }]);
  expect(await answer(q2)).toMatchObject({ status: "blank", state: "candidate" });
});

test("after the last paper back the page counts the papers, and one button marks the ones not back away and finishes", async ({ page }) => {
  // Bina's, then Chitra's, which is the last one back
  await open(page, bina);
  await signOff(page).click();
  await expect(page).toHaveURL(await addressOf(chitra));
  await expect(page.locator("[data-ready]")).toBeAttached();
  await expect(signOff(page)).toHaveText("All correct: sign off");
  await signOff(page).click();
  const line = page.getByRole("status").filter({ hasText: "papers back are signed off" });
  await expect(line).toContainText("3 of 3 papers back are signed off · 2 not back");
  await expect(line).toContainText("Not back: Dev, Esha. A paper marked away does not hold the assessment back.");
  await shoot(page, "f-last-paper-signed-off-not-back");
  expect((await Promise.all(chitra.results.map(answer))).map((r) => r.state)).toEqual(Array(6).fill("confirmed"));
  await line.getByRole("button", { name: "Mark 2 away and finish" }).click();
  await expect(page).toHaveURL(/\/children\/assessments\/[^/]+$/);
  const away = await sql<{ qr: string; away: boolean; by: string }[]>`
    select request ->> 'qr' as qr, (request ->> 'away')::boolean as away, request ->> 'by' as by from flow_run
    where flow = 'absent' and request ->> 'qr' = any(${OUT}) order by 1`;
  expect(away).toEqual(OUT.map((qr) => ({ qr, away: true, by: ME })));
});

test("nothing waits: the table is one folded line, the whole page shows, and one press signs the paper off", async ({ page }) => {
  await open(page, indu);
  await expect(page.locator("[data-take]")).toHaveText("The system read all 6 answers");
  await expect(page.locator("[data-part=standing]")).toContainText("nothing waits for you");
  await expect(page.locator("tbody:not([hidden]) > tr[data-q]")).toHaveCount(0);
  await expect(page.locator("tr[data-fold]")).toContainText("6 read and marked by the system");
  await expect(outline(page)).toHaveCount(0);
  await expect(signOff(page)).toBeEnabled();
  await shoot(page, "d-nothing-waits");
  // unfolded, each settled answer is still there to look at and to type over
  await page.getByRole("button", { name: "Show them" }).click();
  await expect(page.locator("tbody:not([hidden]) > tr[data-q]")).toHaveCount(6);
  await expect(page.locator("tbody:not([hidden]) [data-cut]")).toHaveCount(6);
  await shoot(page, "d-nothing-waits-unfolded");
});

// What the one button writes, answer by answer (ADR 0137 point 4): a wrong reading left as it is, a reading typed over, a Blank, the settled
// rows, and a sentence judged in its row. Pressed twice, and pressed again after an answer that never came back, it writes nothing twice.
test("All correct writes each answer once: its mark, who confirmed it, the words said of it, one piece of evidence", async ({ page }) => {
  const [wrong, typed, blank, , , , sentence] = gita.results;
  const spot = await spotOf(gita);
  await open(page, gita);
  await expect(page.locator("[data-take]")).toHaveText("5 answers need your eye · 2 read and marked by the system");
  // typed over: the reader guessed 35, the child wrote 85. Blank: the reader guessed 9, the box is empty.
  await reading(page, typed).fill("85");
  await reading(page, typed).press("Enter");
  await expect(chip(page, typed)).toHaveText("Right");
  await row(page, blank).getByRole("button", { name: "Blank for question 3" }).click();
  await expect(chip(page, blank)).toHaveText("Blank");
  // the sentence is read by a person: while it has no mark the paper cannot be signed off, and the button says which question
  await expect(row(page, sentence)).toContainText("yours to read");
  await expect(signOff(page)).toBeDisabled();
  await expect(page.locator("[data-part=sign-off]")).toContainText("Question 7 has no reading");
  await reading(page, sentence).fill("the tens");
  await row(page, sentence).getByRole("button", { name: "Right", exact: true }).click();
  await expect(chip(page, sentence)).toHaveText("Right");
  await expect(signOff(page)).toBeEnabled();
  // the wrong answer is left exactly as the reader read it
  await expect(reading(page, wrong)).toHaveValue("74");
  await expect(chip(page, wrong)).toHaveText("Wrong");

  // the first press reaches the server, and its answer is lost on the way back
  let lost = 0;
  await page.route("**/*", async (route) => {
    if (route.request().method() !== "POST" || lost) return route.continue();
    lost++;
    await route.fetch();
    await route.abort();
  });
  await signOff(page).dblclick(); // a double press is one press
  await expect(page.locator("[data-sign-error]")).toHaveText("No answer came back. Press again: nothing is written twice.");
  expect(lost).toBe(1);
  await page.unroute("**/*");
  await signOff(page).click();
  // signed off, and the next paper of the assessment takes its place: Hari's
  await expect(page).toHaveURL(await addressOf(hari));

  // each answer: its mark, signed off, by this person
  const now = await Promise.all(gita.results.map(answer));
  expect(now.map((r) => r.status)).toEqual(["wrong", "correct", "blank", "correct", "correct", "correct", "correct"]);
  expect(now.map((r) => r.state)).toEqual(Array(7).fill("confirmed"));
  expect(now.map((r) => r.confirmed_by)).toEqual(Array(7).fill(ME));
  // what was said of each, once: the reading as it stood, the reading typed, nothing written; of a settled row nothing, but the spot-check
  expect(await said(wrong)).toEqual([{ human_read: "74", by: ME, judged: null }]);
  expect(await said(typed)).toEqual([{ human_read: "85", by: ME, judged: null }]);
  expect(await said(blank)).toEqual([{ human_read: "", by: ME, judged: null }]);
  for (const id of gita.results.slice(3, 6)) expect(await said(id), id === spot ? "the spot-check" : "a settled row").toHaveLength(id === spot ? 1 : 0);
  expect((await said(spot))[0]).toMatchObject({ by: ME, judged: null });
  // the sentence: the words the person typed, then their judgement (a judgement's row keeps the reader's own reading, which was nothing)
  expect(await said(sentence)).toEqual([{ human_read: "the tens", by: ME, judged: null }, { human_read: "", by: ME, judged: "correct" }]);
  // exactly one piece of evidence for each answer, in the signer's name
  expect(await evidence(gita.results)).toEqual(gita.results.map((id) => ({ id, n: 1, by: [ME] })));
});

test("a row whose save fails midway stops the sign-off: nothing is signed off, and pressed again nothing is written twice", async ({ page }) => {
  const [one, two, three] = hari.results;
  const spot = await spotOf(hari);
  await open(page, hari);
  // the database refuses a word on question 2, as the engine failing on that one row would
  await sql.unsafe(`create or replace function test_fixture.u135_refuse() returns trigger language plpgsql as $$ begin raise exception 'u135: this reading is refused'; end $$`);
  await sql.unsafe(`create trigger u135_refuse before insert on read_correction for each row when (new.item_result_id = '${two}'::uuid) execute function test_fixture.u135_refuse()`);
  try {
    await signOff(page).click();
    await expect(page.locator("[data-sign-error]")).toContainText("Nothing was changed");
    await expect(row(page, two)).toHaveAttribute("aria-current", "true");
    // the row before it is confirmed and stays so; the failed row and the rows after it are untouched; nothing is signed off
    expect(await said(one)).toEqual([{ human_read: "84", by: ME, judged: null }]);
    expect(await said(two)).toEqual([]);
    expect(await said(three)).toEqual([]);
    expect(await said(spot)).toEqual([]);
    expect((await Promise.all(hari.results.map(answer))).map((r) => r.state)).toEqual(Array(6).fill("candidate"));
    expect((await answer(two)).status).toBe("unreadable");
    expect((await evidence(hari.results)).map((e) => e.n)).toEqual(Array(6).fill(0));
    await expect(signOff(page)).toBeEnabled();
  } finally {
    await sql.unsafe("drop trigger if exists u135_refuse on read_correction");
  }
  // pressed again once the row can be saved: the paper is signed off, and question 1 was not said a second time
  await signOff(page).click();
  await expect(page).toHaveURL(await addressOf(indu));
  expect(await said(one)).toEqual([{ human_read: "84", by: ME, judged: null }]);
  expect(await said(two)).toEqual([{ human_read: "85", by: ME, judged: null }]);
  expect(await said(three)).toEqual([{ human_read: "", by: ME, judged: null }]);
  const now = await Promise.all(hari.results.map(answer));
  expect(now.map((r) => r.state)).toEqual(Array(6).fill("confirmed"));
  expect(now.map((r) => r.status)).toEqual(["correct", "correct", "blank", "correct", "correct", "correct"]);
  expect(await evidence(hari.results)).toEqual(hari.results.map((id) => ({ id, n: 1, by: [ME] })));
});
