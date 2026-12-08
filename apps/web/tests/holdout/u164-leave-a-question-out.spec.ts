/**
 * U164 hidden — who may leave a question out of an assessment's marks, or put it back (ADR 0168 decision 7, drawing S22 R9a): whoever may sign
 * off papers of that assessment, every paper of it in their reach. An educator of another class who put in one child's paper opens that paper,
 * but the others of the assessment are not theirs: the ⋯ menu offers neither leaving a question out nor putting one back, and the press sent
 * by hand is refused, with nothing written.
 *
 * Its own papers (tests/left-out-rows.ts), class U164-HID: Hari's copy put in by the educator of U164-ELSE, Isha's by nobody known; 5b already
 * left out (the change_log row the engine writes, as a row).
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import postgres from "postgres";
import { heldPress, open, sendPress } from "../check-page";
import { sessionFor } from "../inventory-fixtures";
import { aClass, aPerson, forgetPerson } from "../rows";
import { BOXES, aLatticeClass, keyOf, word, type Copy } from "../left-out-rows";

test.use({ viewport: { width: 1280, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const OTHER = { email: "u164-other@cornerstone.test", name: "U164 Other", role: "educator", classes: ["U164-ELSE"] };
let key: string, hari: Copy, isha: Copy;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await aClass(sql, "U164-ELSE", "G2", ["Om"]);
  const { id: other } = await aPerson(sql, OTHER);
  const L = await aLatticeClass(sql, "U164-HID", "U164-H", ["Hari", "Isha"]);
  hari = await L.copy("Hari", "CSU164H1", ["R", "R", "R", "R", "H", "R", "R", "R", "R"]);
  isha = await L.copy("Isha", "CSU164I2", ["R", "R", "R", "R", "H", "R", "R", "R", "R"]);
  await sql`update capture set uploaded_by = ${other}::uuid where id = ${hari.capture}`;
  key = await keyOf("U164-HID");
  // 5b out, the rest in, whatever a run before left
  await word(sql, key, L.items[4], BOXES.filter((rid) => rid !== "s2"), "put_back");
  await word(sql, key, L.items[4], ["s2"]);
});
test.afterAll(async () => {
  await forgetPerson(sql, OTHER.email);
  await sql.end();
});

async function as(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext({ baseURL: "http://localhost:3100", viewport: { width: 1280, height: 900 } });
  await context.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return context.newPage();
}
const outNow = async () => (await sql<{ rid: string }[]>`select rid from question_left_out where assessment_key = ${key} order by rid`).map((r) => r.rid);
const words = async () => (await sql<{ n: number }[]>`select count(*)::int as n from change_log where table_name = 'assessment' and row_id = ${key}`)[0].n;
const more = (page: Page, label: string) => page.getByLabel(`More for question ${label}`, { exact: true });

test("an educator who reaches one paper of the assessment and not the others: the menu offers neither leaving out nor putting back", async ({ browser, page }) => {
  const other = await as(browser, OTHER.email);
  await open(other, hari);
  for (const label of ["5a", "5b"]) {
    if (await more(other, label).count()) await more(other, label).click();
    await expect(other.getByText(`Leave question ${label} out of the marks`)).toHaveCount(0);
    await expect(other.getByText(`Put question ${label} back in the marks`)).toHaveCount(0);
  }
  await other.context().close();
  // the coordinator, on the same paper, is offered both
  await open(page, hari);
  await expect(more(page, "5a")).toBeVisible();
  await more(page, "5a").click();
  await expect(page.getByText("Leave question 5a out of the marks…")).toBeVisible();
  await open(page, hari);
  await more(page, "5b").click();
  await expect(page.getByText("Put question 5b back in the marks")).toBeVisible();
});

test("a leave-out sent by hand by that educator is refused, and nothing is written", async ({ browser, page }) => {
  await open(page, isha);
  await more(page, "5a").click();
  await page.getByText("Leave question 5a out of the marks…").click();
  const dialog = page.getByRole("dialog", { name: "Leave question 5a out of the marks?" });
  // held before it leaves: the coordinator's press, sent as the other educator
  const press = await heldPress(page, key, () => dialog.getByRole("button", { name: /^Leave out (\d+ questions|question 5a)$/ }).click());
  const before = await words();
  const other = await as(browser, OTHER.email);
  const res = await sendPress(other, press);
  expect(JSON.stringify(res.headers()) + (await res.text())).toMatch(/refused|belongs to another class/i);
  expect(await words(), "no word written").toBe(before);
  expect(await outNow()).toEqual(["s2"]);
  await other.context().close();
});

test("a put back sent by hand by that educator is refused, and the question stays out", async ({ browser, page }) => {
  await open(page, isha);
  const row = page.getByRole("row").filter({ has: more(page, "5b") });
  const press = await heldPress(page, key, () => row.getByRole("button", { name: "Put back" }).click());
  const before = await words();
  const other = await as(browser, OTHER.email);
  const res = await sendPress(other, press);
  expect(JSON.stringify(res.headers()) + (await res.text())).toMatch(/refused|belongs to another class/i);
  expect(await words(), "no word written").toBe(before);
  expect(await outNow()).toEqual(["s2"]);
  await other.context().close();
});
