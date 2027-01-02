/**
 * U148 — SO-fees: one family's fees, on the family's own page (School-OS F2, docs/loop/notes/school-os.md §3, ADR 0144; its page since ADR 0334,
 * and the only one since ADR 0337). Three checks, never layout:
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
import { feeYear, happened, openNow } from "./family-page";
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
  let year = await feeYear(page, f.family);
  await expect(page.getByRole("heading", { level: 1, name: "Testfamily family" })).toBeVisible();
  await year.comesTo("₹2,88,500", "₹77,500", "₹2,11,000");
  const arjun = await year.lines(`Arjun${TAG}`);
  await expect(arjun.getByRole("row").filter({ hasText: "₹" })).toHaveCount(3);
  year = await feeYear(page, f.family);
  const benefit = (await year.lines(`Riya${TAG}`)).getByRole("row").filter({ hasText: "Sibling benefit" });
  await expect(benefit).toContainText("6,500");
  await expect(benefit).toContainText("Money off");
  await page.goto(`/setup/families/${f.family}`);
  await expect(happened(page, `UTR${TAG}`)).toContainText("₹25,000");
  await expect(openNow(page, "Cheque of ₹52,500")).toContainText("Has the bank cleared it?");
});

test("2. reversing a payment needs a why and a review, then moves paid and balance by it; a bounced cheque is confirmed, then goes back on the balance", async ({ page }) => {
  const year = await feeYear(page, f.family);
  const transfer = happened(page, `UTR${TAG}`).first();
  await transfer.getByRole("button", { name: "Fix" }).click();
  await transfer.getByRole("button", { name: "Reverse" }).click();
  await transfer.getByRole("button", { name: "Review" }).click();
  await expect(transfer.getByRole("alert")).toHaveText("Say why: it is shown in the history.");
  const paid = async () => Number((await sql<{ paid: string }[]>`select coalesce(sum(amount), 0)::text as paid from fee_payment where family_id = ${f.family}`)[0].paid);
  expect(await paid()).toBe(77500);

  await transfer.getByLabel(/^Why/).fill("paid twice by mistake");
  await transfer.getByRole("button", { name: "Review" }).click();
  await expect(transfer).toContainText("is reversed");
  expect(await paid(), "nothing changes before Confirm").toBe(77500);
  await transfer.getByRole("button", { name: "Confirm reverse" }).click();
  await expect(page.getByText("Reversed.", { exact: true })).toBeVisible();
  await year.comesTo("₹2,88,500", "₹52,500", "₹2,36,000");

  const cheque = openNow(page, "Cheque of ₹52,500");
  await cheque.getByRole("button", { name: "Bounced" }).click();
  await expect(cheque).toContainText("₹52,500 goes back on the family's balance.");
  await cheque.getByRole("button", { name: "Confirm bounced" }).click();
  await expect(page.getByText("Cheque bounced: ₹52,500 is back on the balance.")).toBeVisible();
  await expect(cheque).toHaveCount(0);
  await year.comesTo("₹2,88,500", "₹0", "₹2,88,500");
});

test("3. an educator is refused and sees no figure @core", async ({ browser }) => {
  const context = await signedInAs(browser, "educator", { width: 1280, height: 800 });
  const page = await context.newPage();
  for (const at of [`/setup/families/${f.family}`, `/fees/${f.family}`]) {
    await page.goto(at);
    await expect(page.getByRole("heading", { name: "Not one of your classes" })).toBeVisible();
    await expect(page.getByText(`Arjun${TAG}`)).toHaveCount(0);
    await expect(page.getByText(/₹2,88,500/)).toHaveCount(0);
  }
  await context.close();
});
