/**
 * U154 hidden — SO-fee-upload (ADR 0151 item 6): money is written only after the server checks again.
 *   1 the same payment twice in one file: the second row is "Already recorded?" and only one payment is written
 *   2 a payment recorded between the check and the save: the save writes nothing and says so
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aFamilyDue, aPayment, forgetFees, type FeeRows } from "../fee-rows";
import { inventoryRows } from "../inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `H154${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let a: FeeRows, b: FeeRows;
let today = "";

test.beforeAll(async () => {
  await inventoryRows(sql);
  a = await aFamilyDue(sql, `${TAG}A`, 60, 50000, 0);
  b = await aFamilyDue(sql, `${TAG}B`, 60, 50000, 0);
  const [t] = await sql<{ iso: string }[]>`
    select ((now() at time zone (select value #>> '{}' from config where key = 'school.time_zone'))::date)::text as iso`;
  today = t.iso;
});
test.afterAll(async () => {
  for (const x of [a, b]) await forgetFees(sql, x);
  await sql.end();
});

const count = async (f: FeeRows) => (await sql<{ n: number }[]>`select count(*)::int as n from fee_payment where family_id = ${f.family}`)[0].n;
const line = (page: Page, n: number) =>
  page.getByRole("region", { name: "Rows in the file" }).getByRole("row").filter({ has: page.getByRole("cell", { name: String(n), exact: true }) });

async function check(page: Page, rows: string[]) {
  await page.goto("/fees/upload");
  const csv = ["family,amount,paid_on,child,mode,reference,bank", ...rows].join("\n");
  await page.getByLabel("Payments file (.csv)").setInputFiles({ name: "p.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Check the file" }).click();
  await expect(page.getByRole("region", { name: "Rows in the file" })).toBeVisible();
}

test("1. the same payment twice in one file is written once", async ({ page }) => {
  const row = `Priya${TAG}A Testfamily,12000,${today},,transfer,D${TAG},`;
  await check(page, [row, row]);
  await expect(line(page, 2)).toContainText("Ready");
  await expect(line(page, 3)).toContainText("Already recorded?");
  await page.getByRole("button", { name: /^Save 1 payment\b/ }).click();
  await expect(page.getByText(/1 payment saved/)).toBeVisible();
  expect(await count(a)).toBe(1);
});

test("2. a payment recorded after the check makes the save write nothing", async ({ page }) => {
  await check(page, [`Priya${TAG}B Testfamily,8000,${today},,transfer,E${TAG},`]);
  await expect(line(page, 2)).toContainText("Ready");
  await aPayment(sql, b, 8000, "transfer", `E${TAG}`, today);
  await page.getByRole("button", { name: /^Save 1 payment\b/ }).click();
  await expect(page.getByText(/Nothing was saved/)).toBeVisible();
  expect(await count(b)).toBe(1);
});
