/**
 * U221 — SO-bulk-upload, /money/upload (ADR 0220). Checks, never layout:
 *   1 Claims links to the upload, and its template downloads with its columns in order, the ones that must be filled first
 *   2 a clear note is ready with its category suggested and changeable; a vague one waits for a pick; nothing is filed until Save
 *   3 saving files each kept row as a claim in the approval queue, with the category chosen
 *   4 the same file again: each row is already recorded and waits for Load anyway
 * Its own campus and operations lead, new for each run (a claim is never deleted): fake names, placeholder emails, made-up shops.
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import postgres from "postgres";
import { FAKE_STAFF } from "./fake-names";
import { sessionFor } from "./inventory-fixtures";
import { aPerson } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const RUN = Date.now().toString(36);
const CAMPUS = `U221 Annexe ${RUN}`;
const LEAD = { email: `u221-lead-${RUN}@cornerstone.test`, name: FAKE_STAFF[4], role: "ops", classes: [], subjects: [] };
const PLUMBER = `U221 Zircon Plumbing ${RUN}`;
const MART = `U221 Zircon Mart ${RUN}`;
const FILE = Buffer.from(
  ["date,amount,vendor,note,category,subcategory,campus", `01-12-2026,1200,${PLUMBER},Plumber fixed the leaking tap,,,`, `02-12-2026,₹310.50,${MART},odds and ends,,,`, `03-12-2026,abc,${MART},glue,,,`].join("\n"),
);

const as = async (browser: Browser, email: string): Promise<Page> => {
  const context = await browser.newContext({ baseURL: "http://localhost:3100", viewport: { width: 1440, height: 1000 } });
  await context.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return context.newPage();
};
const line = (page: Page, n: number) =>
  page.getByRole("region", { name: "Rows in the file" }).getByRole("row").filter({ has: page.getByRole("cell", { name: String(n), exact: true }) });
async function checkFile(page: Page) {
  await page.goto("/money/upload");
  await page.getByLabel("Claims file (.csv)").setInputFiles({ name: "claims.csv", mimeType: "text/csv", buffer: FILE });
  await page.getByRole("button", { name: "Check the file" }).click();
  await expect(page.getByRole("region", { name: "Rows in the file" })).toBeVisible();
}
const filed = () =>
  sql<{ vendor: string; category: string; subcategory: string | null; status: string }[]>`
    select vendor, category, subcategory, status from expense where vendor in (${PLUMBER}, ${MART}) order by spent_on`;

test.beforeAll(async () => {
  const [{ id: tenant }] = await sql<{ id: string }[]>`select id from tenant limit 1`;
  await sql`insert into campus (tenant_id, name) values (${tenant}, ${CAMPUS}) on conflict (tenant_id, name) do nothing`;
  const [{ id: campus }] = await sql<{ id: string }[]>`select id from campus where tenant_id = ${tenant} and name = ${CAMPUS}`;
  const lead = (await aPerson(sql, LEAD)).id;
  await sql`update staff set campus_id = ${campus} where id = ${lead}`;
});
test.afterAll(async () => {
  // a claim is never deleted, so what this run filed is withdrawn: no other spec or engine test finds it waiting in a queue
  await sql`update expense set status = 'withdrawn' where status = 'submitted' and vendor in (${PLUMBER}, ${MART})`;
  await sql.end();
});

test("1. Claims links to the upload, and its template downloads with its columns in order", async ({ browser }) => {
  const page = await as(browser, LEAD.email);
  await page.goto("/money");
  await page.getByRole("link", { name: "Upload claims (.csv)" }).click();
  await expect(page).toHaveURL(/\/money\/upload$/);
  await expect(page.getByRole("heading", { level: 1, name: "Upload claims" })).toBeVisible();
  const got = await page.request.get((await page.getByRole("link", { name: /Download template/ }).getAttribute("href"))!);
  expect(got.ok()).toBe(true);
  expect((await got.text()).split(/\r?\n/)[0]).toBe("date,amount,vendor,note,category,subcategory,campus");
  await page.context().close();
});

test("2. a clear note is ready with its category suggested; a vague one waits for a pick", async ({ browser }) => {
  const page = await as(browser, LEAD.email);
  await checkFile(page);
  await expect(line(page, 2)).toContainText("Ready");
  await expect(line(page, 2)).toContainText("suggested from the note");
  await expect(page.getByLabel("Category for row 2", { exact: true })).toHaveValue("Repairs & maintenance");
  await expect(page.getByLabel("Sub-category for row 2")).toHaveValue("Plumber");
  await expect(line(page, 3)).toContainText("Pick the category");
  await expect(page.getByLabel("Category for row 3", { exact: true })).toHaveValue("");
  await expect(line(page, 4)).toContainText("abc is not an amount in rupees.");
  await expect(page.getByRole("button", { name: "Save 1 row" })).toBeVisible();
  await page.getByLabel("Category for row 3", { exact: true }).selectOption("Housekeeping & hygiene");
  await expect(page.getByRole("button", { name: "Save 2 rows" })).toBeVisible();
  expect(await filed()).toEqual([]);
  await page.context().close();
});

test("@core 3. saving files each kept row as a claim with the category chosen", async ({ browser }) => {
  const page = await as(browser, LEAD.email);
  await checkFile(page);
  await page.getByLabel("Category for row 3", { exact: true }).selectOption("Housekeeping & hygiene");
  await page.getByRole("button", { name: "Save 2 rows" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved: 2 claims filed." })).toBeVisible();
  expect(await filed()).toEqual([
    { vendor: PLUMBER, category: "Repairs & maintenance", subcategory: "Plumber", status: "submitted" },
    { vendor: MART, category: "Housekeeping & hygiene", subcategory: null, status: "submitted" },
  ]);
  await page.context().close();
});

test("4. the same file again: each row is already recorded and waits for Load anyway", async ({ browser }) => {
  const page = await as(browser, LEAD.email);
  await checkFile(page);
  await expect(line(page, 2)).toContainText("is already recorded");
  await expect(line(page, 3)).toContainText("is already recorded");
  await expect(page.getByRole("button", { name: "Save 0 rows" })).toBeDisabled();
  await line(page, 2).getByLabel("Load anyway").check();
  await expect(page.getByRole("button", { name: "Save 1 row" })).toBeVisible();
  await page.context().close();
});
