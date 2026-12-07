/**
 * U153 — a misread is fixed by typing over the system's reading (ADR 0149, S22 R6). Nimish, 7 Dec 2026: "the system read column itself can
 * be editable, if a teacher changes the system input - then we know system read it wrong". Every number's box not signed off can be typed in
 * straight away, a row the system settled too; a typed reading is saved and marked by the engine, and one that differs from the system's own
 * reading is said to be a misread under Result. Esc puts the box back. A signed-off row stays shut (u137).
 *
 * The papers are the test's own (tests/check-page.ts): copies of one worksheet of six sums (84, 85, 95, 83, 82, 44).
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aClass, aWorksheet } from "./rows";
import { ME, SUMS, SUM_ITEMS, aCopy, chip, mark, note, open, reading, right, row, stored, unsure, wrong, type Made } from "./check-page";

// Not @core: the browser core is at its budget of 120. The nightly suite runs it.
test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1280, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());
const db = stored(sql);

const KEY = ["84", "85", "95", "83", "82", "44"];
let ravi: Made, sara: Made, tanu: Made;

test.beforeAll(async ({ browser }) => {
  const kids = await aClass(sql, "U153-FIX", "G2", ["Ravi", "Sara", "Tanu"]);
  const w = await aWorksheet(sql, { code: "U153-A", title: "U153 paper", date: "2026-12-07", band: "G2", week: "U153-WEEK", items: SUM_ITEMS });
  // the reader unsure of 84 (its guess, which is what the child wrote) and 73 read where the child wrote 85; the other four settled right
  const reads = [unsure("84", 1), wrong("73", 2), right, right, right, right];
  const copy = (qr: string, child: string) => aCopy(sql, browser, { qr, child, on: w, questions: SUMS, wrote: KEY, reads });
  ravi = await copy("CSU153R1", kids.Ravi);
  sara = await copy("CSU153S2", kids.Sara);
  tanu = await copy("CSU153T3", kids.Tanu);
});

const misread = (page: Page, id: string) => row(page, id).locator("[data-misread]");
const hint = (page: Page, id: string) => row(page, id).locator("[data-hint]");
const menu = (page: Page, id: string) => row(page, id).locator("details[data-menu] > summary");
const unfold = (page: Page) => page.locator("tr[data-fold]").filter({ hasText: "read and marked by the system" }).getByRole("button", { name: "Show them" }).click();
/** The answers the system settled, in page order: the paper's spot-check waits, so it is not one of them. */
const settledOf = async (p: Made) => {
  const spot = await db.spotOf(p);
  return p.results.slice(2).filter((id) => id !== spot);
};
/** What the reader read, as it stored it, and what was said of the answer since: the system's reading is never written over. */
const kept = async (id: string) => (await sql<{ read: string }[]>`select raw_read::jsonb ->> 'child_answer' as read from item_result where id = ${id}`)[0].read;
const corrections = async (id: string) =>
  [...(await sql<{ model_read: string; human_read: string }[]>`select model_read, human_read from read_correction where item_result_id = ${id} order by created_at`)];

test("every number's box not signed off can be typed in, under a heading that says so; a settled row's ⋯ holds only Blank", async ({ page }) => {
  await open(page, ravi);
  await expect(page.locator("[data-block=PaperChecker] table thead")).toContainText(/System\s+read\s*·\s*type\s+to\s+fix/);
  // the rows that wait: the box is open, the system's reading in it
  await expect(reading(page, ravi.results[0])).toBeEnabled();
  await expect(reading(page, ravi.results[1])).toHaveValue("73");
  // a row the system settled: open too, with no menu to go through first
  await unfold(page);
  const [settled] = await settledOf(ravi);
  await expect(reading(page, settled)).toBeEnabled();
  await expect(reading(page, settled)).toHaveValue(KEY[ravi.results.indexOf(settled)]);
  await expect(chip(page, settled)).toHaveText("Right");
  // its ⋯ says blank, and nothing else: the reading is changed in the box
  await menu(page, settled).click();
  await expect(mark(page, settled, "blank")).toBeVisible();
  await expect(row(page, settled).getByRole("button", { name: /^Change the reading/ })).toHaveCount(0);
  expect(await db.said(settled)).toEqual([]);
});

test("a settled row typed over is saved, marked by the engine and said to be a misread; the system's reading is kept beside it", async ({ page }) => {
  await open(page, ravi);
  await unfold(page);
  const [first, second] = await settledOf(ravi);
  const was = KEY[ravi.results.indexOf(first)];
  await expect(misread(page, first)).toHaveCount(0);
  await reading(page, first).fill("38");
  await reading(page, first).press("Enter");
  await expect(chip(page, first)).toHaveText("Wrong");
  await expect(misread(page, first)).toHaveText("Misread");
  await expect(note(page, first)).toHaveText(`system read ${was}, you typed 38`);
  // still open: it can be typed over again
  await expect(reading(page, first)).toBeEnabled();
  expect(await db.said(first)).toEqual([{ human_read: "38", by: ME, judged: null }]);
  expect(await db.answer(first)).toMatchObject({ status: "wrong", state: "candidate" });
  expect(await corrections(first)).toEqual([{ model_read: was, human_read: "38" }]);
  expect(await kept(first)).toBe(was);
  // Blank from its ⋯, where the system read a number: a misread too
  await menu(page, second).click();
  await mark(page, second, "blank").click();
  await expect(chip(page, second)).toHaveText("Blank");
  await expect(misread(page, second)).toHaveText("Misread");
  await expect(note(page, second)).toHaveText(`system read ${KEY[ravi.results.indexOf(second)]}, you said blank`);
  expect(await db.said(second)).toEqual([{ human_read: "", by: ME, judged: null }]);
});

test("on a row that waits, the same number is a confirmation and a different one a misread; Esc puts the box back and saves nothing", async ({ page }) => {
  await open(page, sara);
  const [one, two] = sara.results;
  // 73 typed over with 99, then Esc: the system's 73 is back, with the engine's own mark, and nothing was written
  await reading(page, two).fill("99");
  await expect(hint(page, two)).toHaveText("Enter saves · Esc puts back 73");
  await reading(page, two).press("Escape");
  await expect(reading(page, two)).toHaveValue("73");
  await expect(chip(page, two)).toHaveText("Wrong");
  await expect(hint(page, two)).toHaveCount(0);
  await page.waitForLoadState("networkidle"); // a save, had one been sent, has come back
  expect(await db.said(two)).toEqual([]);
  // the child wrote 85: typed, and the engine says right; the system had read 73, so it was a misread
  await reading(page, two).fill("85");
  await reading(page, two).press("Tab");
  await expect(chip(page, two)).toHaveText("Right");
  await expect(misread(page, two)).toHaveText("Misread");
  await expect(note(page, two)).toHaveText("system read 73, you typed 85");
  expect(await db.said(two)).toEqual([{ human_read: "85", by: ME, judged: null }]);
  // the reader's guess of 84 is what the child wrote: Enter in its box confirms it, and that is no misread
  await reading(page, one).press("Enter");
  await expect(note(page, one)).toHaveText("you confirmed 84");
  await expect(chip(page, one)).toHaveText("Right");
  await expect(misread(page, one)).toHaveCount(0);
  expect(await db.said(one)).toEqual([{ human_read: "84", by: ME, judged: null }]);
});

test("walking the settled rows with Enter writes nothing: a settled box is saved only when something was typed in it", async ({ page }) => {
  await open(page, tanu);
  await unfold(page);
  const [first, second] = await settledOf(tanu);
  await reading(page, first).focus();
  await reading(page, first).press("Enter");
  await expect(reading(page, second)).toBeFocused();
  await page.waitForLoadState("networkidle");
  expect(await db.said(first)).toEqual([]);
  await expect(note(page, first)).toHaveCount(0);
  await expect(chip(page, first)).toHaveText("Right");
});
