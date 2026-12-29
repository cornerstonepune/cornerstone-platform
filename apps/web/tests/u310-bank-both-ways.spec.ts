/**
 * U310 — the bank, both ways (ADR 0310; Nimish, 29 Dec 2026: "account for every single bank entry"). Checks, never layout:
 *   1 an owner adds a bank account and uploads its statement: every line is here to the paisa, and the payment out waits to be explained
 *   2 the owner says what it was, it leaves the list and is a paid bill; undone, it waits again; money in that is no fee is named
 *   3 a file with a line missing is refused, and changes nothing
 *   4 a coordinator uploads for the same account but sees no payment out
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import postgres from "postgres";
import { inventoryRows, sessionFor } from "./inventory-fixtures";
import { anOwner } from "./owner";
import { forgetPerson } from "./rows";
import { TEST_STAFF } from "./global-setup";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const TAG = `U310${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
const ENTITY = `Made-up Bank Trust ${TAG}`;
const ACCOUNT = `Made-up account ${TAG}`;
const LAST4 = String(Math.floor(1000 + Math.random() * 9000));
const HEAD = "S No.,Value Date,Transaction Date,Cheque Number,Transaction Remarks,Withdrawal Amount (INR ),Deposit Amount (INR ),Balance (INR )";
const ROWS = [
  `1,01/12/2026,01/12/2026,,Interest ${TAG},,"1,250.00","11,250.00"`,
  `2,02/12/2026,02/12/2026,UTR${TAG},Power company ${TAG},"3,210.00",,"8,040.00"`,
  `3,03/12/2026,03/12/2026,,Bank charge ${TAG},40.00,,"8,000.00"`,
];
const file = (rows: string[]) => ({ name: `${TAG}.csv`, mimeType: "text/csv", buffer: Buffer.from([`Account Number,XXXXXXXX${LAST4}`, HEAD, ...rows].join("\n")) });

const as = async (browser: Browser, email: string) => {
  const context = await browser.newContext({ baseURL: "http://localhost:3100" });
  await context.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return context.newPage();
};
const upload = async (page: Page, rows: string[]) => {
  await page.goto("/fees/bank");
  await page.getByRole("combobox", { name: /^Account/ }).selectOption({ label: `${ACCOUNT} · ${LAST4}` });
  await page.getByLabel("Bank statement (CSV)").setInputFiles(file(rows));
  await page.getByRole("button", { name: "Upload statement" }).click();
};
const row = (page: Page, region: string, words: string) => page.getByRole("region", { name: region, exact: true }).getByRole("row").filter({ hasText: words });

test.beforeAll(async () => {
  await inventoryRows(sql);
  await sql`insert into pii.legal_entity (tenant_id, name) select id, ${ENTITY} from tenant where slug = 'cornerstone-pune'`;
});
test.afterAll(async () => {
  // a line of the bank is never deleted: the made-up ones go with their keepers asleep, in the test database only
  await sql.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    const mine = tx`select id from pii.bank_account where name = ${ACCOUNT}`;
    await tx`delete from pii.bank_use where out_id in (select id from pii.bank_out where account_id in (${mine})) or in_id in (select id from pii.fee_bank_line where account_id in (${mine}))`;
    await tx`delete from fee_bank_match where line_id in (select id from pii.fee_bank_line where account_id in (${mine}))`;
    await tx`delete from pii.bank_out where account_id in (${mine})`;
    await tx`delete from pii.fee_bank_line where account_id in (${mine})`;
    await tx`delete from fee_bank_statement where account_id in (${mine})`;
    await tx`delete from pii.bank_account where name = ${ACCOUNT}`;
    await tx`delete from pii.finance_bill where vendor like ${`%${TAG}`}`;
    await tx`delete from pii.legal_entity where name = ${ENTITY}`;
  });
  await forgetPerson(sql, `owner-${TAG.toLowerCase()}@cornerstone.test`);
  await sql.end();
});

test("1. an owner adds an account and uploads its statement: every line is here, both ways", async ({ browser }) => {
  const { page } = await anOwner(sql, browser, TAG);
  await page.goto("/setup/finance");
  await page.getByRole("button", { name: "Add a bank account" }).click();
  const box = page.getByRole("dialog");
  await box.getByLabel("Name for it").fill(ACCOUNT);
  await box.getByLabel(/^Last four digits/).fill(LAST4);
  await box.getByLabel("Company whose account it is").selectOption({ label: ENTITY });
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await box.getByRole("button", { name: "Yes, save it" }).click();
  await expect(row(page, "Bank accounts", ACCOUNT)).toContainText(LAST4);
  await upload(page, ROWS);
  await expect(page.getByText(/1 money-in lines, 1 new .* 2 payments out, 2 new\./)).toBeVisible();
  await expect(row(page, "Accounts", ACCOUNT)).toContainText("Yes, to the paisa");
  await expect(row(page, "Paid out", `Power company ${TAG}`)).toContainText("₹3,210");
});

test("2. the owner says what a line was, and can undo it", async ({ browser }) => {
  const { page } = await anOwner(sql, browser, TAG);
  await page.goto("/fees/bank");
  const power = row(page, "Paid out", `Power company ${TAG}`);
  const box = page.getByRole("dialog");
  const say = async () => {
    await power.getByRole("button", { name: /^Say what it was/ }).click();
    await box.getByLabel("What was it?").selectOption("spend");
    await box.getByLabel("Paid to").fill(`Power company ${TAG}`);
    await box.getByLabel("What it was for").selectOption("Electricity & water");
    await box.getByRole("button", { name: "Save", exact: true }).click();
    await box.getByRole("button", { name: "Yes, save it" }).click();
    await expect(power).toHaveCount(0);
  };
  await say();
  await page.getByText(/^Explained by founders/).click();
  await page.getByRole("row").filter({ hasText: `Power company ${TAG}, Electricity & water` }).getByRole("button", { name: /^Undo/ }).click();
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await box.getByLabel("Why it is undone").fill("a test");
  await box.getByRole("button", { name: "Yes, undo it" }).click();
  await expect(power).toHaveCount(1);
  await say();
  await page.goto("/setup/finance/bills?month=2026-12");
  await expect(page.getByRole("row").filter({ hasText: `UTR${TAG}` })).toContainText("Paid");

  await page.goto("/fees/bank");
  const interest = row(page, "Bank lines with no payment", `Interest ${TAG}`);
  await interest.getByRole("button", { name: /^Not a fee/ }).click();
  await box.getByLabel("What was it?").selectOption({ label: "Interest from the bank" });
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await box.getByRole("button", { name: "Yes, save it" }).click();
  await expect(interest).toHaveCount(0);
  await page.goto("/setup/finance/profit?month=2026-12");
  await expect(page.getByRole("row").filter({ hasText: "Interest from the bank" }).first()).toContainText("₹1,250");
});

test("3. a file with a line missing is refused", async ({ browser }) => {
  const { page } = await anOwner(sql, browser, TAG);
  await upload(page, [ROWS[0], ROWS[2]]);
  await expect(page.getByText(/The balance does not follow at row 4|the balance does not follow at row 4/)).toBeVisible();
});

test("4. a coordinator uploads and sees no payment out", async ({ browser }) => {
  const page = await as(browser, TEST_STAFF.email);
  await upload(page, ROWS);
  await expect(page.getByText(/1 money-in lines, 0 new/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Paid out", exact: true })).toHaveCount(0);
  await expect(page.getByText(`Power company ${TAG}`)).toHaveCount(0);
});
