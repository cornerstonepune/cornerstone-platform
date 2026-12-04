/**
 * U134 — checking a child's paper on one page (ADR 0137 points 4 and 5; S22 states C1 to C7, approved 4 Dec 2026). Nimish: "checking every
 * question shouldnt take more than 2-3 seconds", "max 2 click process". The picture beside one table; the answers that wait first, the settled
 * ones folded; a reading typed over is saved in place and marked by the engine; one button accepts the paper, signs it off and opens the next.
 *
 * The papers are the test's own (tests/rows.ts): a class of five on one worksheet. Asha's, Bina's and Chitra's copies are back, each cut from a
 * scan of its own; Dev's and Esha's are not back.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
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
const SECTION = "U134-CHK";
const HELD = { wrong: "read as a wrong answer; a person checks every wrong answer before it counts", blank: "read as blank; a person checks every blank before it counts" };
const SCANS = path.join(tmpdir(), "u134-check-on-one-page");
const PYTHON = path.resolve(__dirname, "../../../packages/engine/.venv/bin/python");
// A scan of one page: the photograph is the QR of the text given, so each copy has a picture of its own to cut from.
const scan = (name: string) => {
  const file = path.join(SCANS, `${name}.pdf`);
  mkdirSync(SCANS, { recursive: true });
  execFileSync(PYTHON, ["-I", "-c", `
import io, sys, pymupdf, segno
buf = io.BytesIO(); segno.make(sys.argv[2], error="h").save(buf, kind="png", scale=9, border=4)
doc = pymupdf.open(); page = doc.new_page(); page.insert_image(page.rect, stream=buf.getvalue()); doc.save(sys.argv[1])
`, file, name]);
  return file;
};
// each question's own printed box, down the page
const box = (n: number) => ({ box: [0.55, 0.1 * n, 0.9, 0.1 * n + 0.06], boxes: 1 });
const right: Read = { status: "correct", key: true };
const unsure = (guess: string, n: number): Read => ({ status: "unreadable", why: "under the confidence floor", guess, ...box(n) });

type Made = { sheet: string; capture: string; results: string[] };
let asha: Made, bina: Made, chitra: Made;
const OUT = ["CSU134D4", "CSU134E5"];

test.beforeAll(async () => {
  const kids = await aClass(sql, SECTION, "G2", ["Asha", "Bina", "Chitra", "Dev", "Esha"]);
  const sums = ["46 + 38", "57 + 28", "68 + 27", "59 + 24", "35 + 47", "26 + 18"];
  const w = await aWorksheet(sql, { code: "U134-A", title: "U134 paper", date: "2026-12-01", band: "G2", week: "U134-WEEK", items: sums.map((expr, i) => ({ n: i + 1, page: 1, expr, question: expr })) });
  const paper = (qr: string, child: string, reads: Read[]) => aReadPaper(sql, { qr, child, template: w.template, items: w.items, reads, file: scan(qr) });
  // Asha: the reader unsure of 84 (which is right), 73 read where 85 is right, a blank, and three it settled
  asha = await paper("CSU134A1", kids.Asha, [unsure("84", 1), { status: "needs_teacher", read: "73", why: HELD.wrong, guess: "73", ...box(2) }, { status: "needs_teacher", why: HELD.blank, ...box(3) }, right, right, right]);
  bina = await paper("CSU134B2", kids.Bina, [unsure("84", 1), right, right, right, right, right]);
  // Chitra: questions 1 and 2 were not found on the photograph
  const lost: Read = { status: "needs_teacher", why: "the question was not found on the photograph" };
  chitra = await paper("CSU134C3", kids.Chitra, [lost, lost, right, right, right, right]);
  // as the reader leaves them: writing it could not make out is illegible, a question it did not find is not found
  const state = (ids: string[], s: string) => sql`update item_result set raw_read = (raw_read::jsonb || ${sql.json({ answer_state: s })})::text where id = any(${ids})`;
  await state([asha.results[0], bina.results[0]], "illegible");
  await state(chitra.results.slice(0, 2), "not_found");
  // Dev and Esha: their copies were given out and are not back (and nobody has said they were away)
  const [{ tenant_id }] = await sql<{ tenant_id: string }[]>`select tenant_id from sheet_instance where id = ${asha.sheet}`;
  for (const [qr, child] of [[OUT[0], kids.Dev], [OUT[1], kids.Esha]]) {
    await sql`insert into sheet_instance (tenant_id, qr_code, sheet_template_id, child_id, print_status)
              select ${tenant_id}, ${qr}, ${w.template}, ${child}, 'with_teacher' where not exists (select 1 from sheet_instance where qr_code = ${qr})`;
  }
  await sql`delete from flow_run where flow = 'absent' and request ->> 'qr' = any(${OUT})`;
});

/** `U134_SHOTS=<folder>` also saves a screenshot of each state, for looking at. */
const shoot = async (page: Page, label: string) => {
  if (process.env.U134_SHOTS) await page.screenshot({ path: path.join(process.env.U134_SHOTS, `${label}.png`), fullPage: true });
};
const row = (page: Page, id: string) => page.locator(`tr[data-q="${id}"]`);
const reading = (page: Page, id: string) => row(page, id).locator("input[data-reading]");
const signOff = (page: Page) => page.getByRole("button", { name: /^All correct: sign off/ });
const outline = (page: Page) => page.getByTestId("crop-outline");
async function open(page: Page, p: Made) {
  await page.goto(await paperAt({ sheet: p.sheet }));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Check the answers");
  await expect(page.locator("[data-ready]")).toBeAttached(); // the page's scripts have taken it over
}
/** The paper's one spot-check, as the page and the list of answers to check choose it: the settled answer with the smallest md5 of its id. */
const spotOf = async (p: Made) => (await sql<{ id: string }[]>`select id from item_result where capture_id = ${p.capture} and status = 'correct' order by md5(id::text) limit 1`)[0].id;
const answer = async (id: string) =>
  (await sql<{ status: string; state: string; confirmed_by: string | null }[]>`select status, state, confirmed_by from item_result where id = ${id}`)[0];
const said = (id: string) => sql<{ human_read: string; by: string }[]>`select human_read, by from read_correction where item_result_id = ${id} and judged is null order by created_at`;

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
  await expect(row(page, asha.results[1]).locator("[data-block=StatusChip]")).toHaveText("Wrong");
  await expect(row(page, asha.results[2])).toContainText("read as blank");
  await expect(row(page, asha.results[2]).locator("[data-block=StatusChip]")).toHaveText("Blank");
  await expect(row(page, spot)).toContainText("spot-check");
  await expect(reading(page, asha.results[0])).toHaveValue("84");
  await expect(reading(page, asha.results[2])).toHaveValue("");
  await shoot(page, "c1-waiting-first");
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
  await fold.getByRole("button", { name: "Show them" }).click();
  await expect(row(page, settled[0])).toBeVisible();
  await expect(row(page, settled[0]).locator("[data-block=StatusChip]")).toHaveText("Right");
  await expect(reading(page, settled[0])).toBeEditable();
  await shoot(page, "c3-unfolded");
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
  await expect(row(page, id).locator("[data-block=StatusChip]")).toHaveText("Wrong");
  await reading(page, id).fill("85");
  await reading(page, id).press("Tab");
  // 57 + 28 is 85: the engine says right, and the row says what was changed
  await expect(row(page, id).locator("[data-block=StatusChip]")).toHaveText("Right");
  await expect(row(page, id).locator("[data-note]")).toHaveText("you changed 73 to 85");
  await shoot(page, "c2-typed-over");
  await expect(row(page, id)).toHaveAttribute("data-mark", "right");
  // the same page: not loaded again, not moved, the row where it was
  expect(page.url()).toBe(here);
  expect(loads).toEqual([]);
  expect(await page.evaluate(() => (window as unknown as { stays?: boolean }).stays)).toBe(true);
  await expect(page.locator("tbody:not([hidden]) > tr[data-q]").nth(1)).toHaveAttribute("data-q", id);
  // the person's word is a new row beside the reader's own reading, which stays; the answer is marked and not yet signed off
  expect(await said(id)).toEqual([{ human_read: "85", by: ME }]);
  expect(await answer(id)).toMatchObject({ status: "correct", state: "candidate" });
  const [{ read }] = await sql<{ read: string }[]>`select raw_read::jsonb ->> 'child_answer' as read from item_result where id = ${id}`;
  expect(read).toBe("73");
  await expect(page.locator("[data-part=standing]")).toContainText("3 answers wait for you");
});

test("the paper checked on one page fits a phone, the picture staying at the top", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, asha);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await page.locator("[data-part=sign-off]").scrollIntoViewIfNeeded();
  const picture = await page.locator("[data-view=paper]").boundingBox();
  expect(Math.abs(picture!.y)).toBeLessThanOrEqual(1);
  await expect(signOff(page)).toBeVisible();
  await shoot(page, "phone");
  await page.screenshot({ path: process.env.U134_SHOTS ? path.join(process.env.U134_SHOTS, "phone-view.png") : undefined });
});

test("a reading that could not be saved says so on its row, and is saved when tried again", async ({ page }) => {
  await open(page, bina);
  const id = bina.results[0];
  // the save never reaches the server
  await page.route("**/*", (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  await reading(page, id).fill("99");
  await reading(page, id).press("Tab");
  await expect(row(page, id).getByRole("alert")).toHaveText("Nothing was saved. Try again.");
  await expect(row(page, id).locator("[data-block=StatusChip]")).toHaveText("no mark yet");
  expect(await said(id)).toEqual([]);
  // tried again with the server back: 46 + 38 is not 99, and the engine says so
  await page.unroute("**/*");
  await reading(page, id).press("Enter");
  await expect(row(page, id).locator("[data-block=StatusChip]")).toHaveText("Wrong");
  await expect(row(page, id).getByRole("alert")).toHaveCount(0);
  await expect(row(page, id).locator("[data-note]")).toHaveText("you changed 84 to 99");
  expect(await said(id)).toEqual([{ human_read: "99", by: ME }]);
});

test("All correct confirms every row that waits in the person's name, signs the paper off and opens the next child's", async ({ page }) => {
  await open(page, asha);
  const spot = await spotOf(asha);
  await expect(signOff(page)).toBeEnabled();
  await expect(signOff(page)).toHaveText("All correct: sign off and open the next child");
  await signOff(page).click();
  // Bina's paper takes this one's place
  await expect(page).toHaveURL(new RegExp(`${(await paperAt({ sheet: bina.sheet })).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
  await expect(page.locator("[data-part=standing]")).toContainText("Paper 2 of 3 back");
  // each row that waited is confirmed as it stood, by this person: the reader's guess, the blank, the spot-check (the one typed over already was)
  expect(await said(asha.results[0])).toEqual([{ human_read: "84", by: ME }]);
  expect(await said(asha.results[1])).toEqual([{ human_read: "85", by: ME }]);
  expect(await said(asha.results[2])).toEqual([{ human_read: "", by: ME }]);
  expect((await said(spot)).map((r) => r.by)).toEqual([ME]);
  // and the paper is signed off in their name: every answer evidence, the three signals as they were marked
  const now = await Promise.all(asha.results.map(answer));
  expect(now.map((r) => r.state)).toEqual(Array(6).fill("confirmed"));
  expect(new Set(now.map((r) => r.confirmed_by))).toEqual(new Set([ME]));
  expect(now.map((r) => r.status)).toEqual(["correct", "correct", "blank", "correct", "correct", "correct"]);
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from evidence_event where item_result_id = any(${asha.results}) and confirmed_by = ${ME}`;
  expect(n).toBe(6);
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
  await shoot(page, "c5-not-found");
  // a word for question 1 (46 + 38 is 84), by the keyboard: B in the box of question 2 says the child wrote nothing
  await reading(page, q1).fill("84");
  await reading(page, q1).press("Enter");
  await expect(row(page, q1).locator("[data-block=StatusChip]")).toHaveText("Right");
  await expect(signOff(page)).toBeDisabled();
  await expect(page.locator("[data-part=sign-off]")).toContainText("Question 2 has no reading");
  await reading(page, q2).press("b");
  await expect(row(page, q2).locator("[data-block=StatusChip]")).toHaveText("Blank");
  await expect(signOff(page)).toBeEnabled();
  expect(await said(q2)).toEqual([{ human_read: "", by: ME }]);
  expect(await answer(q2)).toMatchObject({ status: "blank", state: "candidate" });
});

test("after the last paper back the page counts the papers, and one button marks the ones not back away and finishes", async ({ page }) => {
  // Bina's, then Chitra's, which is the last one back
  await open(page, bina);
  await signOff(page).click();
  await expect(page).toHaveURL(new RegExp(`${(await paperAt({ sheet: chitra.sheet })).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
  await expect(signOff(page)).toHaveText("All correct: sign off");
  await signOff(page).click();
  const line = page.getByRole("status").filter({ hasText: "papers back are signed off" });
  await expect(line).toContainText("3 of 3 papers back are signed off · 2 not back");
  await expect(line).toContainText("Not back: Dev, Esha. A paper marked away does not hold the assessment back.");
  await shoot(page, "c6-last-paper");
  expect((await Promise.all(chitra.results.map(answer))).map((r) => r.state)).toEqual(Array(6).fill("confirmed"));
  await line.getByRole("button", { name: "Mark 2 away and finish" }).click();
  await expect(page).toHaveURL(/\/children\/assessments\/[^/]+$/);
  const away = await sql<{ qr: string; away: boolean; by: string }[]>`
    select request ->> 'qr' as qr, (request ->> 'away')::boolean as away, request ->> 'by' as by from flow_run
    where flow = 'absent' and request ->> 'qr' = any(${OUT}) order by 1`;
  expect(away).toEqual(OUT.map((qr) => ({ qr, away: true, by: ME })));
});
