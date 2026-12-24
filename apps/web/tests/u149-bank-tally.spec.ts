/**
 * U149 — SO-bank-tally, /fees/bank (School-OS F2, docs/loop/notes/school-os.md §3, ADR 0144). Three checks, never layout:
 *   1 the office uploads a made-up statement (ICICI's net-banking layout, as the engine's tests/fee_bank.py): the notice counts it,
 *     the line that is the family's recorded transfer is proposed, a line with no payment says "no payment recorded", and the
 *     family's cheque with no bank line says "not in the bank"
 *   2 confirming the proposal moves the line to Matched, and a line is set aside only with a note ("Say why" refuses)
 *   3 an educator is refused and sees no line
 * The made-up family is tests/fee-rows.ts (F1's family, charged); the office is the signed-in coordinator (the 'everything' group).
 * The fixture's own 25,000 transfer is the same on every spec's family, so two of them would be one proposal's two candidates:
 * this spec records a transfer of its own, of an amount no other run uses, and the bank says it on the same day.
 * Nothing here depends on today's date or on other families: every line and payment carries this run's tag. Money is never
 * deleted, so each run leaves its tagged family, payments and lines behind; `forgetFees` only takes the made-up children out.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aFeeAccount, aPayment, forgetFees, type FeeRows } from "./fee-rows";
import { inventoryRows, signedInAs } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U149${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const PAID = 30000 + Math.floor(Math.random() * 9000); // the family's transfer, and the bank's line for it
const STRANGE = 11000 + Math.floor(Math.random() * 9000); // a bank line nobody recorded
const inr = (n: number) => `₹${n.toLocaleString("en-IN")}.00`;
const NEFT = `NEFT-PAYER${TAG}-${TAG}`;
const UPI = `UPI-STRANGER${TAG}-${TAG}`;
let f: FeeRows;

// A statement in ICICI's net-banking layout: title rows, the headings, then a row per line (one is a withdrawal, which is not money in).
const STATEMENT = [
  "Account Statement of a made-up school account,,,,,,,",
  "Period 01/03/2027 to 31/03/2027,,,,,,,",
  ",,,,,,,",
  "S No.,Value Date,Transaction Date,Cheque Number,Transaction Remarks,Withdrawal Amount (INR ),Deposit Amount (INR ),Balance (INR )",
  `1,15/03/2027,15/03/2027,N${TAG},${NEFT},,"${PAID.toLocaleString("en-IN")}.00","1,00,000.00"`,
  `2,16/03/2027,16/03/2027,U${TAG},${UPI},,"${STRANGE.toLocaleString("en-IN")}.00","1,00,000.00"`,
  `3,17/03/2027,17/03/2027,W${TAG},A made-up payment out ${TAG},"500.00",,"1,00,000.00"`,
].join("\n");

test.beforeAll(async () => {
  await inventoryRows(sql);
  f = await aFeeAccount(sql, TAG);
  await aPayment(sql, f, PAID, "transfer", `T${TAG}`, "2027-03-15");
});
test.afterAll(async () => {
  await forgetFees(sql, f);
  await sql.end();
});

const region = (page: import("@playwright/test").Page, name: string) => page.getByRole("region", { name });

test("1. the office uploads a statement: a line is proposed, one has no payment, the cheque is not in the bank", async ({ page }) => {
  await page.goto("/fees/bank");
  await expect(page.getByRole("heading", { level: 1, name: "Bank statement" })).toBeVisible();
  await page.getByLabel("Bank statement (CSV)").setInputFiles({ name: `statement-${TAG}.csv`, mimeType: "text/csv", buffer: Buffer.from(STATEMENT) });
  await page.getByRole("button", { name: "Upload statement" }).click();
  await expect(page.getByText(/Statement read: 2 money-in lines, 2 new \(0 were already here\), \d+ proposed\./)).toBeVisible();

  const proposed = region(page, "Proposed: confirm").getByRole("row").filter({ hasText: NEFT });
  await expect(proposed).toContainText(inr(PAID));
  await expect(proposed).toContainText(`T${TAG}`);
  await expect(proposed).toContainText("Testfamily");
  await expect(proposed.getByRole("button", { name: "Confirm" })).toBeVisible();

  const stranger = region(page, "Bank lines with no payment").getByRole("row").filter({ hasText: UPI });
  await expect(stranger).toContainText(inr(STRANGE));
  await expect(stranger).toContainText("no payment recorded");

  const cheque = region(page, "Recorded transfers with no bank line").getByRole("row").filter({ hasText: `C${TAG}` });
  await expect(cheque).toContainText("₹52,500.00");
  await expect(cheque).toContainText("not in the bank");
  await expect(cheque.getByRole("link", { name: /Testfamily/ })).toHaveAttribute("href", `/setup/families/${f.family}`); // a family's name links to its one home (ADR 0186)
});

test("2. confirming matches the line; a line is set aside only with a note", async ({ page }) => {
  await page.goto("/fees/bank");
  await region(page, "Proposed: confirm").getByRole("row").filter({ hasText: NEFT }).getByRole("button", { name: "Confirm" }).click();
  await expect(region(page, "Proposed: confirm").getByText(NEFT)).toHaveCount(0);
  await page.getByText(/^Matched \(\d+\)/).click();
  const matched = page.getByRole("row").filter({ hasText: NEFT });
  await expect(matched).toContainText(inr(PAID));
  await expect(matched).toContainText("Testfamily");

  const stranger = () => region(page, "Bank lines with no payment").getByRole("row").filter({ hasText: UPI });
  await stranger().getByRole("button", { name: "Set aside" }).click();
  await expect(page.getByText("Say why: nothing was changed.")).toBeVisible();
  await expect(stranger()).toContainText("no payment recorded");

  await stranger().getByLabel("Note").fill("a made-up gift, not a fee");
  await stranger().getByRole("button", { name: "Set aside" }).click();
  await expect(region(page, "Bank lines with no payment").getByText(UPI)).toHaveCount(0);
});

test("3. an educator is refused and sees no line @core", async ({ browser }) => {
  const context = await signedInAs(browser, "educator", { width: 1280, height: 800 });
  const page = await context.newPage();
  await page.goto("/fees/bank");
  await expect(page.getByRole("heading", { name: "Not one of your classes" })).toBeVisible();
  await expect(page.getByText(NEFT)).toHaveCount(0);
  await expect(page.getByText(inr(PAID))).toHaveCount(0);
  await context.close();
});
