/**
 * U180 — SO-receipt, /fees/receipts (ADR 0165, ticket #1172). Three checks, never layout:
 *   1 the office finds a payment's receipt by its number: the list row (number, family, amount, mode, "issued"), and the
 *     receipt beside it with the amount in words as the database wrote them, who paid for whom, and a WhatsApp link to the
 *     mother that opens her chat with the receipt's number filled in (the site sends nothing)
 *   2 the print page holds the one receipt; a cheque not cleared says "subject to clearing"; a reversed payment's receipt is
 *     stamped CANCELLED
 *   3 an educator is refused and sees no receipt (@core)
 * The made-up family is tests/fee-rows.ts (Priya and Nikhil Testfamily; Riya and Arjun). Receipts are switched on for the
 * run by the `config` row `fees.receipts` and taken off again; the receipt numbers are read from the view, never guessed
 * (other specs' payments may hold numbers too). Money is never deleted.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aFeeAccount, forgetFees, type FeeRows } from "./fee-rows";
import { inventoryRows, signedInAs } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U180${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let f: FeeRows;
let made = false;
type R = { receipt_no: string; receipt_words: string };
let transfer: R;
let cheque: R;

const receiptOf = async (payment: string): Promise<R> =>
  (await sql<R[]>`select receipt_no, receipt_words from fee_receipt where payment_id = ${payment}`)[0];

test.beforeAll(async () => {
  await inventoryRows(sql);
  // receipts on for this run (prefix and first number are the office's, ADR 0165 open question 1)
  const [{ n }] = await sql<{ n: number }[]>`
    with x as (
      insert into config (tenant_id, key, value, description)
      select id, 'fees.receipts', ${sql.json({ prefix: "CS", from: "2026-04-01", first_number: 1 })}, 'u180: receipts on for a test'
      from tenant on conflict do nothing returning 1)
    select count(*)::int as n from x`;
  made = n > 0;
  f = await aFeeAccount(sql, TAG);
  transfer = await receiptOf(f.transfer);
  cheque = await receiptOf(f.cheque);
});
test.afterAll(async () => {
  await forgetFees(sql, f);
  if (made) await sql`delete from config where key = 'fees.receipts' and description = 'u180: receipts on for a test'`;
  await sql.end();
});

test("1. the office finds a receipt by its number and opens it: the words, who paid, and a WhatsApp link to the mother", async ({ page }) => {
  expect(transfer?.receipt_no, "the database numbered the transfer").toBeTruthy();
  await page.goto(`/fees/receipts?q=${encodeURIComponent(transfer.receipt_no)}`);
  await expect(page.getByRole("heading", { level: 1, name: "Receipts" })).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: transfer.receipt_no });
  await expect(row).toContainText("Testfamily");
  await expect(row).toContainText("₹25,000.00");
  await expect(row).toContainText("Transfer");
  await expect(row).toContainText("issued");

  await page.goto(`/fees/receipts?r=${encodeURIComponent(transfer.receipt_no)}`);
  const panel = page.locator('[data-block="DetailPanel"][data-panel="open"]');
  await expect(panel.getByText(`Receipt ${transfer.receipt_no}`)).toBeVisible();
  await expect(panel.getByText(transfer.receipt_words)).toBeVisible();
  await expect(panel).toContainText(`Priya${TAG}`);
  await expect(panel).toContainText(`Riya${TAG}`);
  await expect(panel).toContainText(`UTR${TAG}`);
  const wa = panel.getByRole("link", { name: `Send to Priya${TAG} on WhatsApp` });
  const href = (await wa.getAttribute("href")) ?? "";
  expect(href.startsWith(`https://wa.me/91${f.phone}?text=`)).toBe(true);
  expect(decodeURIComponent(href.split("text=")[1])).toContain(transfer.receipt_no);
  await expect(panel.getByRole("link", { name: "Print" })).toHaveAttribute("href", `/fees/receipts/print?r=${encodeURIComponent(transfer.receipt_no)}`);
});

test("2. the print page holds the one receipt; a waiting cheque is subject to clearing; a reversed payment is CANCELLED", async ({ page }) => {
  await page.goto(`/fees/receipts/print?r=${encodeURIComponent(cheque.receipt_no)}`);
  await expect(page.getByText(`Receipt ${cheque.receipt_no}`)).toBeVisible();
  await expect(page.getByText(cheque.receipt_words)).toBeVisible();
  await expect(page.getByText(/subject to clearing/i)).toBeVisible();
  await expect(page.getByText(transfer.receipt_no)).toHaveCount(0);

  await sql`
    insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, bank, reverses, note, recorded_by)
    select tenant_id, family_id, -amount, paid_on, route, reference, bank, id, 'paid twice by mistake', 'a browser test'
    from fee_payment where id = ${f.transfer}`;
  await page.goto(`/fees/receipts/print?r=${encodeURIComponent(transfer.receipt_no)}`);
  await expect(page.getByText(`Receipt ${transfer.receipt_no}`)).toBeVisible();
  await expect(page.getByText(/CANCELLED/)).toBeVisible();
  await expect(page.getByText(/reversed/i)).toBeVisible();
});

test("3. an educator is refused and sees no receipt @core", async ({ browser }) => {
  const context = await signedInAs(browser, "educator", { width: 1280, height: 800 });
  const page = await context.newPage();
  for (const at of [`/fees/receipts?r=${encodeURIComponent(cheque.receipt_no)}`, `/fees/receipts/print?r=${encodeURIComponent(cheque.receipt_no)}`]) {
    await page.goto(at);
    await expect(page.getByRole("heading", { name: "Not one of your classes" })).toBeVisible();
    await expect(page.getByText(cheque.receipt_no)).toHaveCount(0);
    await expect(page.getByText("₹52,500.00")).toHaveCount(0);
  }
  await context.close();
});
