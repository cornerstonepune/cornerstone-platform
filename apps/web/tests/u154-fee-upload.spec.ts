/**
 * U154 — SO-fee-upload, /fees/upload (ADR 0151 item 6). Four checks, never layout:
 *   1 the template downloads with the seven columns in order
 *   2 a file is checked before anything is saved: each row gets its kind (Ready, Pick the family, Already recorded?, Can't be saved
 *     with its reason) and no payment is written
 *   3 saving writes the ready rows and the row whose family was picked, each as one payment, and nothing for the others
 *   4 an educator is refused
 * Families are made up and charged relative to the school's today (tests/fee-rows.ts aFamilyDue). Two families are made with the
 * same names, so a row naming them must wait for a pick. Money is never deleted; `forgetFees` takes the children out.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aFamilyDue, forgetFees, type FeeRows } from "./fee-rows";
import { inventoryRows, signedInAs } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U154${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let a: FeeRows, d1: FeeRows, d2: FeeRows, r: FeeRows;
let today = "", todayIso = "";

const HEADER = "family,amount,paid_on,child,mode,reference,bank";
let numbered = ""; // the second of the two families of one name, by its permanent number (ADR 0305)
const file = () =>
  [
    HEADER,
    `Priya${TAG}A Testfamily,"₹25,000",${today},,transfer,U${TAG}1,HDFC Bank`,
    `Priya${TAG}D Testfamily,15000,${today},,,U${TAG}2,`,
    `Priya${TAG}R Testfamily,10000,${todayIso},,transfer,UTR${TAG}R,`,
    `Nobody${TAG},5000,${today},,,,`,
    `Riya${TAG}A Testfamily,2500O,${today},,,,`,
    `Priya${TAG}A Testfamily,3000,${today},,cash,,`,
    `Priya${TAG}A Testfamily,3100,${today},,transfer,,`,
    `Priya${TAG}A Testfamily,3200,${today},,transfer,utr${TAG}r,`,
    `${numbered},4000,${today},,transfer,U${TAG}9,`,
  ].join("\n");

test.beforeAll(async () => {
  await inventoryRows(sql);
  a = await aFamilyDue(sql, `${TAG}A`, 60, 50000, 0);
  d1 = await aFamilyDue(sql, `${TAG}D`, 60, 50000, 0);
  d2 = await aFamilyDue(sql, `${TAG}D`, 60, 50000, 0);
  r = await aFamilyDue(sql, `${TAG}R`, 60, 50000, 10000); // one transfer of 10,000 today, reference UTR<tag>R
  const [t] = await sql<{ dmy: string; iso: string }[]>`
    with d as (select (now() at time zone (select value #>> '{}' from config where key = 'school.time_zone'))::date as d)
    select to_char(d, 'DD-MM-YYYY') as dmy, d::text as iso from d`;
  const [{ no }] = await sql<{ no: number }[]>`select no from family where id = ${d2.family}`;
  numbered = `F${no}`;
  [today, todayIso] = [t.dmy, t.iso];
});
test.afterAll(async () => {
  for (const x of [a, d1, d2, r]) await forgetFees(sql, x);
  await sql.end();
});

const payments = async (f: FeeRows) =>
  sql<{ amount: string; route: string; reference: string | null; bank: string | null; by: string }[]>`
    select amount::text, route, reference, bank, recorded_by as by from fee_payment where family_id = ${f.family} order by created_at`;
const line = (page: Page, n: number) =>
  page.getByRole("region", { name: "Rows in the file" }).getByRole("row").filter({ has: page.getByRole("cell", { name: String(n), exact: true }) });

async function check(page: Page) {
  await page.goto("/fees/upload");
  await expect(page.getByRole("heading", { level: 1, name: "Upload payments" })).toBeVisible();
  await page.getByLabel("Payments file (.csv)").setInputFiles({ name: "payments.csv", mimeType: "text/csv", buffer: Buffer.from(file()) });
  await page.getByRole("button", { name: "Check the file" }).click();
  await expect(page.getByRole("region", { name: "Rows in the file" })).toBeVisible();
}

test("1. the template downloads with its seven columns", async ({ page }) => {
  await page.goto("/fees/upload");
  const href = await page.getByRole("link", { name: /Download template/ }).getAttribute("href");
  const res = await page.request.get(href!);
  expect(res.ok()).toBe(true);
  expect((await res.text()).split(/\r?\n/)[0]).toBe(HEADER);
});

test("2. every row is checked and shown with its kind; nothing is saved yet", async ({ page }) => {
  await check(page);
  await expect(line(page, 2)).toContainText("Ready");
  await expect(line(page, 3)).toContainText("Pick the family");
  await expect(line(page, 4)).toContainText("Already recorded?");
  await expect(line(page, 5)).toContainText("Can't be saved");
  await expect(line(page, 6)).toContainText("Can't be saved");
  await expect(line(page, 7)).toContainText("Can't be saved");
  await expect(line(page, 7)).toContainText(/receipt/i);
  // a transfer has its reference, and one that is another family's asks first (ADR 0304)
  await expect(line(page, 8)).toContainText("A transfer needs its reference");
  await expect(line(page, 9)).toContainText("already another family's");
  await expect(line(page, 9).getByLabel("Save anyway")).not.toBeChecked();
  await expect(line(page, 10)).toContainText("Ready"); // no picking: a number names one family
  expect(await payments(a)).toHaveLength(0);
  expect(await payments(d1)).toHaveLength(0);
  expect(await payments(r)).toHaveLength(1);
});

test("3. saving writes the ready row and the picked row, and nothing else", async ({ page }) => {
  await check(page);
  await expect(page.getByRole("button", { name: /^Save 2 payments\b/ })).toBeVisible();
  await line(page, 3).getByRole("combobox").selectOption({ index: 1 });
  await page.getByRole("button", { name: /^Save 3 payments\b/ }).click();
  await expect(page.getByText(/3 payments saved/)).toBeVisible();

  const pa = await payments(a);
  expect(pa).toHaveLength(1);
  expect(pa[0]).toMatchObject({ amount: "25000.00", route: "transfer", reference: `U${TAG}1`, bank: "HDFC Bank" });
  expect(pa[0].by).toMatch(/@/);
  const picked = [...(await payments(d1)), ...(await payments(d2))].filter((p) => p.reference !== `U${TAG}9`);
  expect((await payments(d2)).filter((p) => p.reference === `U${TAG}9`)).toHaveLength(1);
  expect(picked).toHaveLength(1);
  expect(picked[0]).toMatchObject({ amount: "15000.00", route: "transfer", reference: `U${TAG}2` });
  expect(await payments(r)).toHaveLength(1);
});

test("4. an educator is refused @core", async ({ browser }) => {
  const context = await signedInAs(browser, "educator", { width: 1280, height: 800 });
  const page = await context.newPage();
  await page.goto("/fees/upload");
  await expect(page.getByRole("heading", { name: "Not one of your classes" })).toBeVisible();
  await expect(page.getByLabel("Payments file (.csv)")).toHaveCount(0);
  await context.close();
});
