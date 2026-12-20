/**
 * U181 — SO-receipt, /parent/receipts (ADR 0165, ticket #1173). Never layout. The checks:
 *   1 a signed-in parent finds "Receipts" on their home page and sees their own family's receipts (number, amount) and never
 *     another family's
 *   2 one receipt opens with the amount in the database's words and "subject to clearing" for a waiting cheque; another
 *     family's number shows "This receipt is not one of yours." and nothing of it
 *   3 signed out, the page asks the parent to sign in (@core)
 * Made-up rows only (tests/parent-desk-rows.ts: Priya Testfamily's family and a second family). Receipts are switched on
 * for the run by the `config` row `fees.receipts` and taken off again; numbers are read from the view, never guessed.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { forgetFees } from "./fee-rows";
import { aDesk, parentSignedIn, signedOut, type DeskRows } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U181${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: DeskRows;
let made = false;
type R = { receipt_no: string; receipt_words: string };
let transfer: R;
let cheque: R;
let theirs: R;

const receiptOf = async (payment: string): Promise<R> =>
  (await sql<R[]>`select receipt_no, receipt_words from fee_receipt where payment_id = ${payment}`)[0];

test.beforeAll(async () => {
  const [{ n }] = await sql<{ n: number }[]>`
    with x as (
      insert into config (tenant_id, key, value, description)
      select id, 'fees.receipts', ${sql.json({ prefix: "CS", from: "2026-04-01", first_number: 1 })}, 'u181: receipts on for a test'
      from tenant on conflict do nothing returning 1)
    select count(*)::int as n from x`;
  made = n > 0;
  d = await aDesk(sql, TAG);
  transfer = await receiptOf(d.transfer);
  cheque = await receiptOf(d.cheque);
  // the other family's own payment: its receipt must never show to the first family
  const [{ id }] = await sql<{ id: string }[]>`
    insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, recorded_by)
    values (${d.tenant}, ${d.other.family}, 11111, '2026-12-11', 'transfer', ${`UTRX${TAG}`}, 'a browser test') returning id`;
  theirs = await receiptOf(id);
});
test.afterAll(async () => {
  // as forgetDesk, but the second family now has a payment, and money is never deleted: its children leave the school
  // instead of the family being removed (fee-rows.ts does the same for the first family)
  const families = [d.family, d.other.family];
  const parents = sql`select id from parent where family_id in ${sql(families)}`;
  await sql`delete from pii.parent_request where family_id in ${sql(families)}`;
  await sql`delete from parent_wa_link where parent_id in (${parents})`;
  await sql`delete from parent_link where parent_id in (${parents})`;
  await forgetFees(sql, d);
  await sql`update child set active = false where id in ${sql([d.other.riya, d.other.arjun])}`;
  if (made) await sql`delete from config where key = 'fees.receipts' and description = 'u181: receipts on for a test'`;
  await sql.end();
});

test("1. a parent finds Receipts on their home page and sees their own family's receipts only", async ({ browser }) => {
  expect(transfer?.receipt_no && cheque?.receipt_no && theirs?.receipt_no, "the database numbered all three").toBeTruthy();
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent");
  await page.getByRole("region", { name: "Fees" }).getByRole("link", { name: "Receipts" }).click();
  await expect(page).toHaveURL(/\/parent\/receipts$/);
  await expect(page.getByRole("row").filter({ hasText: transfer.receipt_no })).toContainText("₹25,000");
  await expect(page.getByRole("row").filter({ hasText: cheque.receipt_no })).toContainText("₹52,500");
  // whole rupees on the parent's pages, never paise on a whole amount (ADR 0271)
  await expect(page.locator("main")).not.toContainText(".00");
  await expect(page.getByText(theirs.receipt_no)).toHaveCount(0);
  await expect(page.getByText("₹11,111")).toHaveCount(0);
  await context.close();
});

test("2. one receipt opens in the database's words; another family's number shows nothing of it", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto(`/parent/receipts?r=${encodeURIComponent(cheque.receipt_no)}`);
  await expect(page.getByText(`Receipt ${cheque.receipt_no}`)).toBeVisible();
  await expect(page.getByText(cheque.receipt_words)).toBeVisible();
  await expect(page.getByText(/subject to clearing/i)).toBeVisible();
  await expect(page.getByRole("button", { name: "Print or save" })).toBeVisible();

  await page.goto(`/parent/receipts?r=${encodeURIComponent(theirs.receipt_no)}`);
  await expect(page.getByText("This receipt is not one of yours.")).toBeVisible();
  await expect(page.getByText(theirs.receipt_words)).toHaveCount(0);
  await expect(page.getByText("₹11,111.00")).toHaveCount(0);
  await context.close();
});

test("3. signed out, the receipts page asks the parent to sign in @core", async ({ browser }) => {
  const context = await signedOut(browser);
  const page = await context.newPage();
  await page.goto(`/parent/receipts?r=${encodeURIComponent(transfer.receipt_no)}`);
  await expect(page).toHaveURL(/\/login\/parent/);
  await expect(page.getByText(transfer.receipt_no)).toHaveCount(0);
  await context.close();
});

