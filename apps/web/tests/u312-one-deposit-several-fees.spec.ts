/**
 * U312 — one bank deposit that is several fees (ADR 0312; Nimish, 29 Dec 2026: "account for every single bank entry"). Checks, never layout:
 *   1 the office opens a line no single payment fits: the payments the bank's words name are ticked, and together they are the line
 *   2 one of them alone cannot be saved; both can, and the line is matched to both; one reversed, the line waits for the rest
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aFeeAccount, aPayment, forgetFees, type FeeRows } from "./fee-rows";
import { inventoryRows } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U312${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
const ONE = 30000 + Math.floor(Math.random() * 9000);
const TWO = 11000 + Math.floor(Math.random() * 9000);
const inr = (n: number) => n.toLocaleString("en-IN");
const FILE = ["Date,Remarks,Deposit Amount", `15/03/2027,NEFT-TWOFAMILIES-${TAG},"${inr(ONE + TWO)}.00"`].join("\n");
let f: FeeRows;

test.beforeAll(async () => {
  await inventoryRows(sql);
  f = await aFeeAccount(sql, TAG);
  await aPayment(sql, f, ONE, "transfer", TAG, "2027-03-15");
  await aPayment(sql, f, TWO, "transfer", TAG, "2027-03-15");
});
test.afterAll(async () => {
  await forgetFees(sql, f);
  await sql.end();
});

test("one deposit is matched to the two payments it paid, and never to one of them", async ({ page }) => {
  await page.goto("/fees/bank");
  await page.getByLabel("Bank statement (CSV)").setInputFiles({ name: `${TAG}.csv`, mimeType: "text/csv", buffer: Buffer.from(FILE) });
  await page.getByRole("button", { name: "Upload statement" }).click();
  const line = page.getByRole("region", { name: "Bank lines with no payment" }).getByRole("row").filter({ hasText: `NEFT-TWOFAMILIES-${TAG}` });
  await line.getByRole("button", { name: /Find its payments/ }).click();

  const box = page.getByRole("dialog");
  const first = box.getByRole("checkbox", { name: new RegExp(`${inr(ONE)}.*${TAG}`) });
  const second = box.getByRole("checkbox", { name: new RegExp(`${inr(TWO)}.*${TAG}`) });
  await expect(first).toBeChecked();
  await expect(second).toBeChecked();
  await expect(box.getByText("Adds up to the bank line")).toBeVisible();
  await second.uncheck();
  await expect(box.getByText(`${inr(TWO)} still to find`)).toBeVisible();
  await expect(box.getByRole("button", { name: "Save" })).toBeDisabled();
  await second.check();
  await box.getByRole("button", { name: "Save" }).click();
  await box.getByRole("button", { name: "Yes, match them" }).click();

  await expect(line).toHaveCount(0);
  await page.getByText(/^Matched \(\d+\)/).click();
  await expect(page.getByRole("row").filter({ hasText: `NEFT-TWOFAMILIES-${TAG}` })).toHaveCount(2);

  // one of them reversed: the line waits again, for the rest of it
  await sql`insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, note, recorded_by, reverses)
    select tenant_id, family_id, -amount, paid_on, route, reference, 'a test reverses it', recorded_by, id from fee_payment where family_id = ${f.family} and amount = ${TWO}`;
  await page.reload();
  await expect(line).toContainText(`${inr(TWO)}.00 still to find`);
});
