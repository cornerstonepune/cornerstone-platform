/**
 * U153 — a misread is fixed in Fix reading, beside the system's reading, which is shown and never typed in (ADR 0160, S22 R8a and R8b;
 * before it ADR 0149, S22 R6). Nimish, 7 Dec 2026: "System read, we do not let anyone edit … the teacher puts in the value … you compare
 * that, and you simply give that as a verdict." Every number's Fix reading not signed off is open and empty, a row the system settled too; a
 * fix is saved and marked by the engine, and the row says, in full, what the system had read, with no Misread tag. Esc puts the box back;
 * clearing a fix puts the system's reading back. A signed-off row stays shut (u137).
 *
 * The papers are the test's own (tests/check-page.ts): copies of one worksheet of six sums (84, 85, 95, 83, 82, 44).
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aClass, aWorksheet } from "./rows";
import { FIXED, ME, SUMS, SUM_ITEMS, UNSURE, aCopy, bar, chip, fix, open, right, row, signOff, stored, systemRead, unsure, wrong, type Made } from "./check-page";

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

test("System read is shown, never typed in; every number's Fix reading not signed off is open and empty; a settled row has no ⋯ and no Blank", async ({ page }) => {
  await open(page, ravi);
  const head = page.locator("[data-block=PaperChecker] table thead");
  await expect(head).toContainText(/System\s+read\s*Fix\s+reading\s*only\s+if\s+it\s+is\s+wrong/);
  await expect(head).not.toContainText("type to fix");
  // the rows that wait: what the system read, as text, and an empty Fix reading beside it
  await expect(systemRead(page, ravi.results[0])).toHaveText("84");
  await expect(systemRead(page, ravi.results[1])).toHaveText("73");
  await expect(row(page, ravi.results[1]).locator("input[data-reading], [data-system-read] input")).toHaveCount(0);
  await expect(fix(page, ravi.results[0])).toBeEnabled();
  await expect(fix(page, ravi.results[1])).toHaveValue("");
  await expect(fix(page, ravi.results[1])).toHaveAttribute("placeholder", "—");
  await expect(fix(page, ravi.results[1])).toHaveAccessibleName("Fix the reading of question 2");
  // a row the system settled: open too, with no menu to go through first, and no Blank or Reading correct anywhere on a number
  await unfold(page);
  const [settled] = await settledOf(ravi);
  await expect(fix(page, settled)).toBeEnabled();
  await expect(fix(page, settled)).toHaveValue("");
  await expect(systemRead(page, settled)).toHaveText(KEY[ravi.results.indexOf(settled)]);
  await expect(chip(page, settled)).toHaveText("Right");
  await expect(menu(page, settled)).toHaveCount(0);
  await expect(page.locator("tr[data-q] button[data-mark-btn]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Reading correct/ })).toHaveCount(0);
  expect(await db.said(settled)).toEqual([]);
});

test("a settled row fixed is saved and marked by the engine, and says what the system read, in full, with no Misread tag; the system's reading is kept beside it", async ({ page }) => {
  await open(page, ravi);
  await unfold(page);
  const [first, second] = await settledOf(ravi);
  const was = KEY[ravi.results.indexOf(first)];
  await fix(page, first).fill("38");
  await fix(page, first).press("Enter");
  await expect(chip(page, first)).toHaveText("Wrong");
  await expect(row(page, first)).toContainText(FIXED(was));
  await expect(misread(page, first)).toHaveCount(0);
  await expect(row(page, first)).not.toContainText("Misread");
  await expect(systemRead(page, first)).toHaveText(was);
  // still open: it can be fixed again
  await expect(fix(page, first)).toBeEnabled();
  await expect(fix(page, first)).toHaveValue("38");
  expect(await db.said(first)).toEqual([{ human_read: "38", by: ME, judged: null }]);
  expect(await db.answer(first)).toMatchObject({ status: "wrong", state: "candidate" });
  expect(await corrections(first)).toEqual([{ model_read: was, human_read: "38" }]);
  expect(await kept(first)).toBe(was);
  // the fix cleared and saved: the system's reading is the reading again, and the row says no fix
  await fix(page, first).fill("");
  await fix(page, first).press("Enter");
  await expect(chip(page, first)).toHaveText("Right");
  await expect(row(page, first)).not.toContainText("You fixed it");
  await expect(fix(page, first)).toHaveValue("");
  expect(await db.said(first)).toEqual([{ human_read: "38", by: ME, judged: null }, { human_read: was, by: ME, judged: null }]);
  // B in its empty Fix reading, where the system read a number: a fix too
  await fix(page, second).press("b");
  await expect(chip(page, second)).toHaveText("Blank");
  await expect(row(page, second)).toContainText(FIXED(KEY[ravi.results.indexOf(second)]));
  expect(await db.said(second)).toEqual([{ human_read: "", by: ME, judged: null }]);
});

test("on a row that waits, Esc puts the box back and saves nothing; a different number is a fix; a guess left alone needs nothing", async ({ page }) => {
  await open(page, sara);
  const [one, two] = sara.results;
  // 73 fixed to 99, then Esc: Fix reading is empty again, the system's 73 with the engine's own mark, and nothing was written
  await fix(page, two).fill("99");
  await fix(page, two).press("Escape");
  await expect(fix(page, two)).toHaveValue("");
  await expect(systemRead(page, two)).toHaveText("73");
  await expect(chip(page, two)).toHaveText("Wrong");
  await page.waitForLoadState("networkidle"); // a save, had one been sent, has come back
  expect(await db.said(two)).toEqual([]);
  // the child wrote 85: fixed, and the engine says right; the row says the system had read 73
  await fix(page, two).fill("85");
  await fix(page, two).press("Tab");
  await expect(chip(page, two)).toHaveText("Right");
  await expect(row(page, two)).toContainText(FIXED("73"));
  await expect(misread(page, two)).toHaveCount(0);
  expect(await db.said(two)).toEqual([{ human_read: "85", by: ME, judged: null }]);
  // the reader's guess of 84 is what the child wrote: left alone, it says to glance, needs no press, and nothing is written of it
  await expect(row(page, one)).toContainText("Unsure");
  await expect(row(page, one)).toContainText(UNSURE);
  await expect(fix(page, one)).toHaveValue("");
  expect(await db.said(one)).toEqual([]);
  await expect(signOff(page)).toBeEnabled();
  await expect(bar(page)).toContainText("6 answers: 1 fixed by you, 5 as the system read them");
});

test("walking the settled rows with Enter writes nothing: a settled box is saved only when something was typed in it", async ({ page }) => {
  await open(page, tanu);
  await unfold(page);
  const [first, second] = await settledOf(tanu);
  await fix(page, first).focus();
  await fix(page, first).press("Enter");
  await expect(fix(page, second)).toBeFocused();
  await page.waitForLoadState("networkidle");
  expect(await db.said(first)).toEqual([]);
  await expect(row(page, first)).not.toContainText("You fixed it");
  await expect(chip(page, first)).toHaveText("Right");
});
