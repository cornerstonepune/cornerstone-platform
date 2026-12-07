/**
 * U147 — SO-fee-desk, /setup/fees (School-OS F2, docs/loop/notes/school-os.md §3, ADR 0144). Three checks, never layout:
 *   1 the office opens it: the family's owed, paid and balance show as the fee rows state them (2,88,500 / 77,500 / 2,11,000)
 *   2 recording a payment shows the notice and moves paid and balance, and refuses a cheque with no number, recording nothing
 *   3 an educator is refused and sees no family
 * The made-up family is tests/fee-rows.ts (F1's family, charged); the office is the signed-in coordinator (the 'everything' group).
 * Nothing here depends on today's date: whether the family is overdue changes with the calendar, so the "Now" cell and the takeaway are not read.
 * Money is never deleted, so each run leaves its tagged family and payments behind; `forgetFees` only takes the made-up children out.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aFeeAccount, forgetFees, type FeeRows } from "./fee-rows";
import { inventoryRows, signedInAs } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U147${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let f: FeeRows;

test.beforeAll(async () => {
  await inventoryRows(sql);
  f = await aFeeAccount(sql, TAG);
});
test.afterAll(async () => {
  await forgetFees(sql, f);
  await sql.end();
});

const row = (page: import("@playwright/test").Page) =>
  page.getByRole("region", { name: "All families" }).getByRole("row").filter({ hasText: `Priya${TAG}` });

test("1. the office sees the family's fees: owed, paid and balance", async ({ page }) => {
  await page.goto(`/setup/fees?q=${TAG}`);
  await expect(page.getByRole("heading", { level: 1, name: /^Fees 2027-28/ })).toBeVisible();
  const line = row(page);
  await expect(line).toContainText(`Riya${TAG}`);
  await expect(line).toContainText("₹2,88,500.00");
  await expect(line).toContainText("₹77,500.00");
  await expect(line).toContainText("₹2,11,000.00");
  await expect(line.getByRole("link", { name: `Priya${TAG} Testfamily` })).toHaveAttribute("href", `/setup/fees/${f.family}`);
});

test("2. recording a payment moves paid and balance; a cheque with no number is refused and nothing is recorded", async ({ page }) => {
  await page.goto(`/setup/fees?q=${TAG}`);
  const form = page.getByRole("region", { name: "Record a payment" });
  await form.getByLabel("Family").selectOption({ label: `Priya${TAG} Testfamily` });
  await form.getByLabel("Amount").fill("10000");
  await form.getByLabel("Route").selectOption({ label: "Cheque" });
  await form.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText("Nothing was recorded.")).toBeVisible();
  const [none] = await sql<{ n: number }[]>`select count(*)::int as n from fee_payment where family_id = ${f.family}`;
  expect(none.n).toBe(2);

  await page.goto(`/setup/fees?q=${TAG}`);
  await form.getByLabel("Family").selectOption({ label: `Priya${TAG} Testfamily` });
  await form.getByLabel("Amount").fill("10000");
  await form.getByLabel("Route").selectOption({ label: "Cash" });
  await form.getByLabel("Reference").fill(`R${TAG}`);
  await form.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText("₹10,000.00 recorded for the Testfamily family. Balance now ₹2,01,000.00.")).toBeVisible();
  await page.goto(`/setup/fees?q=${TAG}`);
  await expect(row(page)).toContainText("₹87,500.00");
  await expect(row(page)).toContainText("₹2,01,000.00");
});

test("3. an educator is refused and sees no family @core", async ({ browser }) => {
  const context = await signedInAs(browser, "educator", { width: 1280, height: 800 });
  const page = await context.newPage();
  await page.goto(`/setup/fees?q=${TAG}`);
  await expect(page.getByRole("heading", { name: "Not one of your classes" })).toBeVisible();
  await expect(page.getByText(`Priya${TAG}`)).toHaveCount(0);
  await expect(page.getByText("₹2,11,000.00")).toHaveCount(0);
  await context.close();
});
