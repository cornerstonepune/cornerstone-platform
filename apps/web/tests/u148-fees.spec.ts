/**
 * U148 — SO-fees, /fees/[family] (School-OS F2, docs/loop/notes/school-os.md §3, ADR 0144). Three checks, never layout:
 *   1 the office opens one family's account: owed, paid and balance as the fee rows state them (2,88,500 / 77,500 / 2,11,000),
 *     a line of each child, and the sibling benefit named
 *   2 reversing a payment needs a why and a review (nothing changes before Confirm), then moves paid and balance by that payment;
 *     a cheque marked bounced is reviewed and confirmed, then puts its amount back on the balance
 *   3 an educator is refused and sees no figure
 * The made-up family is tests/fee-rows.ts (F1's family, charged); the office is the signed-in coordinator (the 'everything' group).
 * Nothing here depends on today's date: whether a line is overdue changes with the calendar, so the takeaway's overdue half is not read.
 * Money is never deleted, so each run leaves its tagged family and payments behind; `forgetFees` only takes the made-up children out.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aFeeAccount, forgetFees, type FeeRows } from "./fee-rows";
import { inventoryRows, signedInAs } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U148${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let f: FeeRows;

test.beforeAll(async () => {
  await inventoryRows(sql);
  f = await aFeeAccount(sql, TAG);
});
test.afterAll(async () => {
  await forgetFees(sql, f);
  await sql.end();
});

test("1. the office sees the family's account: owed, paid, balance, each child's lines and the sibling benefit", async ({ page }) => {
  await page.goto(`/fees/${f.family}`);
  await expect(page.getByRole("heading", { level: 1, name: /^Testfamily family · fees 2027-28/ })).toBeVisible();
  await expect(page.getByText("Balance ₹2,11,000.00")).toBeVisible();
  await expect(page.getByText("Owed ₹2,88,500.00 · paid ₹77,500.00")).toBeVisible();
  const owed = page.getByRole("region", { name: "What is owed" });
  await expect(owed.getByRole("row").filter({ hasText: `Arjun${TAG}` })).toHaveCount(3);
  const benefit = owed.getByRole("row").filter({ hasText: "Sibling benefit" });
  await expect(benefit).toContainText(`Riya${TAG}`);
  await expect(benefit).toContainText("6,500.00");
  await expect(benefit).toContainText("benefit · younger child");
  const paid = page.getByRole("region", { name: "What is paid" });
  await expect(paid.getByRole("row").filter({ hasText: `UTR${TAG}` })).toContainText("₹25,000.00");
  await expect(paid.getByRole("row").filter({ hasText: "Cheque · HDFC" })).toContainText("waiting to clear");
});

test("2. reversing a payment needs a why and a review, then moves paid and balance by it; a bounced cheque is confirmed, then goes back on the balance", async ({ page }) => {
  await page.goto(`/fees/${f.family}`);
  const paid = page.getByRole("region", { name: "What is paid" });
  const transfer = paid.getByRole("row").filter({ hasText: `UTR${TAG}` });
  await transfer.getByRole("button", { name: "Fix" }).click();
  await transfer.getByRole("button", { name: "Reverse" }).click();
  await transfer.getByRole("button", { name: "Review" }).click();
  await expect(transfer.getByRole("alert")).toHaveText("Say why: it is shown in the history.");
  await expect(page.getByText("Owed ₹2,88,500.00 · paid ₹77,500.00")).toBeVisible();

  await transfer.getByLabel(/^Why/).fill("paid twice by mistake");
  await transfer.getByRole("button", { name: "Review" }).click();
  await expect(transfer).toContainText("is reversed");
  await expect(page.getByText("Owed ₹2,88,500.00 · paid ₹77,500.00"), "nothing changes before Confirm").toBeVisible();
  await transfer.getByRole("button", { name: "Confirm reverse" }).click();
  await expect(page.getByText("Reversed.")).toBeVisible();
  await expect(page.getByText("Owed ₹2,88,500.00 · paid ₹52,500.00")).toBeVisible();
  await expect(page.getByText("Balance ₹2,36,000.00")).toBeVisible();

  const cheque = page.getByRole("region", { name: "What is paid" }).getByRole("row").filter({ hasText: "Cheque · HDFC" });
  await cheque.getByRole("button", { name: "Bounced" }).click();
  await expect(cheque).toContainText("₹52,500.00 goes back on the family's balance.");
  await cheque.getByRole("button", { name: "Confirm bounced" }).click();
  await expect(page.getByText("Cheque bounced: ₹52,500.00 back on the balance.")).toBeVisible();
  await expect(page.getByText("Owed ₹2,88,500.00 · paid ₹0.00")).toBeVisible();
  await expect(page.getByText("Balance ₹2,88,500.00")).toBeVisible();
});

test("3. an educator is refused and sees no figure @core", async ({ browser }) => {
  const context = await signedInAs(browser, "educator", { width: 1280, height: 800 });
  const page = await context.newPage();
  await page.goto(`/fees/${f.family}`);
  await expect(page.getByRole("heading", { name: "Not one of your classes" })).toBeVisible();
  await expect(page.getByText(`Arjun${TAG}`)).toHaveCount(0);
  await expect(page.getByText("₹2,88,500.00")).toHaveCount(0);
  await context.close();
});
