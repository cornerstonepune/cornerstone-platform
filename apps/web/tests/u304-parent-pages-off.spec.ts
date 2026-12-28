/**
 * U304 — the school switches off parts of the parents' pages (config `parent.pages_off`; Nimish, 28 Dec 2026: fees and daycare only,
 * nobody answers tickets yet). Never layout.
 *   1 off: the menu is Home and Fees, Home has fees and the children and no way to write in, and every other page's address leads Home
 *   2 off: fees, receipts, daycare and clubs open, and daycare and clubs have no "Report a problem"
 *   3 off: a form left open from before files nothing
 *   4 off: the office's daycare WhatsApp message does not send a parent to "Report a problem"; the rest of it stands
 *   5 on again: the pages are back
 * Made-up rows only (tests/care-rows.ts).
 */
import { expect, test, type BrowserContext } from "@playwright/test";
import postgres from "postgres";
import { aCare, forgetCare, ym, type CareRows } from "./care-rows";
import { parentSignedIn } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U304${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: CareRows;
let parent: BrowserContext;

const off = (parts: string[]) => sql`update config set value = ${sql.json(parts)} where key = 'parent.pages_off' and tenant_id = ${d.tenant}`;
const sent = async () => (await sql<{ n: number }[]>`select count(*)::int as n from pii.parent_request where parent_id = ${d.mother}`)[0].n;

test.beforeAll(async ({ browser }) => {
  d = await aCare(sql, TAG);
  parent = await parentSignedIn(browser, d.mother, d.phone);
});
test.afterAll(async () => {
  await off([]);
  await parent.close();
  await forgetCare(sql, d);
  await sql.end();
});

test("a form open before the switch files nothing after it", async () => {
  const page = await parent.newPage();
  await page.goto("/parent/send?type=daycare");
  await page.getByRole("textbox").last().fill(`Words ${TAG}`);
  await off(["messages", "progress", "timetable"]);
  await page.getByRole("button", { name: /^Send/ }).click();
  await expect(page).toHaveURL(/\/parent$/);
  expect(await sent()).toBe(0);
  await page.close();
});

test("off: Home is fees and the children, and every other address leads there", async () => {
  const page = await parent.newPage();
  await page.goto("/parent");
  await expect(page.getByRole("navigation", { name: "Parent menu" }).getByRole("link")).toHaveText(["Home", "Fees"]);
  await expect(page.getByRole("region", { name: "Fees" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Your children" })).toHaveCount(1);
  await expect(page.locator('a[href*="/parent/send"], a[href*="/parent/messages"], a[href*="/parent/progress"], a[href*="/parent/timetable"]')).toHaveCount(0);
  for (const at of ["messages", "send?type=daycare", "send?kind=grievance", "progress", "timetable"]) {
    await page.goto(`/parent/${at}`);
    await expect(page, at).toHaveURL(/\/parent$/);
  }
  await page.close();
});

test("off: fees, daycare and clubs open, with nothing to report on", async () => {
  const page = await parent.newPage();
  for (const [at, title] of [["pay", /Fees/], ["receipts", /Receipts/], [`care/${ym(d.nextMonth)}/${d.riya}`, new RegExp(`Riya${TAG}|Daycare`)], ["care/clubs", /lubs/]] as const) {
    await page.goto(`/parent/${at}`);
    await expect(page).toHaveURL(new RegExp(`/parent/${at}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(page.getByRole("link", { name: "Report a problem" })).toHaveCount(0);
  }
  await page.close();
});

test("off: the daycare WhatsApp message leaves out Report a problem", async ({ page }) => {
  const res = await page.request.get(`/fees/care/invite/${d.mother}?month=${ym(d.nextMonth)}`, { maxRedirects: 0 });
  const text = new URL(res.headers()["location"]).searchParams.get("text")!;
  expect(text).not.toContain("Report a problem");
  expect(text).toMatch(/\*NEED HELP\?\*\n\n• \*Link not opening\?\* .+\n\nCornerstone School$/);
});

test("on again: the pages are back", async () => {
  await off([]);
  const page = await parent.newPage();
  await page.goto("/parent");
  await expect(page.getByRole("navigation", { name: "Parent menu" }).getByRole("link")).toHaveText(["Home", "Progress", "Timetable", "Messages", "Fees"]);
  await page.goto("/parent/messages");
  await expect(page).toHaveURL(/\/parent\/messages$/);
  await page.close();
});
