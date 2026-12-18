/**
 * U147 — SO-fee-desk v2, /fees (ADR 0151; was /setup/fees, ADR 0144). Four checks, never layout:
 *   1 the office opens it: every column's heading shows, the family's paid and balance show as the fee rows state them (the owed in the paid bar),
 *     and each of the four status tags is the one its charges and payments call for; the Overdue chip keeps only the overdue family
 *   2 recording a payment from the family's Details window moves paid and balance; a cheque with no number is refused, nothing recorded
 *   3 the old addresses under Setup lead to the new ones
 *   4 an educator is refused and sees no family
 * The tags are proved on made-up families charged relative to the school's today (tests/fee-rows.ts aFamilyDue), so nothing here
 * depends on the calendar. Money is never deleted, so each run leaves its tagged families behind; `forgetFees` takes the children out.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aFamilyDue, aFeeAccount, forgetFees, type FeeRows } from "./fee-rows";
import { inventoryRows, signedInAs } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U147${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let f: FeeRows;
const k: Record<"late" | "soon" | "ok" | "full", FeeRows> = {} as never;

test.beforeAll(async () => {
  await inventoryRows(sql);
  f = await aFeeAccount(sql, TAG);
  k.late = await aFamilyDue(sql, `${TAG}L`, -10, 20000, 5000); // a date passed, not covered: Overdue
  k.soon = await aFamilyDue(sql, `${TAG}S`, 5, 20000, 0); // within the plan's 15 days: Due in N days
  k.ok = await aFamilyDue(sql, `${TAG}O`, 60, 20000, 0); // far off: Up to date
  k.full = await aFamilyDue(sql, `${TAG}F`, -10, 20000, 20000); // all paid: Paid in full
});
test.afterAll(async () => {
  for (const x of [f, ...Object.values(k)]) await forgetFees(sql, x);
  await sql.end();
});

const table = (page: Page) => page.getByRole("region", { name: "All families" });
const row = (page: Page, tag: string) => table(page).getByRole("row").filter({ hasText: `Priya${tag} Testfamily` });

test("1. the office sees every column, the family's fees and the right status tag on each family", async ({ page }) => {
  await page.goto(`/fees?year=2027-28&q=${TAG}`);
  await expect(page.getByRole("heading", { level: 1, name: "Fees", exact: true })).toBeVisible();
  await expect(page.getByRole("group", { name: "Year" }).locator('[aria-current="page"]')).toHaveText("2027-28");
  for (const h of ["Family", "Children", "Grade", "Status", "Next due", "Paid", "Balance", "Receipt"])
    await expect(table(page).getByRole("columnheader", { name: h, exact: true })).toBeVisible();
  const line = row(page, TAG);
  await expect(line).toContainText(`Riya${TAG}`);
  // the year's owed is Paid + Balance; its paid bar names it (no Owed column, Nimish 17 Dec)
  await expect(line.getByRole("img", { name: /of the year's ₹2,88,500 is paid/ })).toBeVisible();
  await expect(line).toContainText(/₹77,500/);
  await expect(line).toContainText(/₹2,11,000/);

  await expect(row(page, `${TAG}L`)).toContainText("Overdue");
  // a row leads with its state's colour (ADR 0179 item 1): overdue red, due soon amber, paid in full green, up to date none
  await expect(row(page, `${TAG}L`)).toHaveAttribute("data-tone", "act");
  await expect(row(page, `${TAG}S`)).toHaveAttribute("data-tone", "wait");
  await expect(row(page, `${TAG}F`)).toHaveAttribute("data-tone", "ok");
  await expect(row(page, `${TAG}S`)).toContainText(/Due in \d+ days?/);
  await expect(row(page, `${TAG}O`)).toContainText("Up to date");
  await expect(row(page, `${TAG}F`)).toContainText("Paid in full");
  // needs action first: the overdue family is above the one due soon, which is above the one up to date
  const order = await table(page).getByRole("row").allInnerTexts();
  const at = (t: string) => order.findIndex((r) => r.includes(`Priya${t} `));
  expect(at(`${TAG}L`)).toBeLessThan(at(`${TAG}S`));
  expect(at(`${TAG}S`)).toBeLessThan(at(`${TAG}O`));

  await page.getByRole("link", { name: /^Overdue/ }).click();
  await expect(row(page, `${TAG}L`)).toHaveCount(1);
  await expect(row(page, `${TAG}O`)).toHaveCount(0);
  await expect(row(page, `${TAG}F`)).toHaveCount(0);
});

test("2. a payment recorded from the family's row moves paid and balance; a cheque with no number is refused", async ({ page }) => {
  await page.goto(`/fees?q=${TAG}O`);
  // the row's Details opens the family in a window (ADR 0185 item 9), its payment form on the first tab
  await row(page, `${TAG}O`).getByRole("link", { name: "Details" }).click();
  await expect(page).toHaveURL(new RegExp(`drawer=${k.ok.family}`));
  const form = page.getByRole("dialog").getByRole("region", { name: "Record a payment" });
  await form.getByLabel("Amount").fill("10000");
  await form.getByRole("radio", { name: "Cheque" }).check();
  await form.getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByText("Nothing was recorded.")).toBeVisible();
  const [none] = await sql<{ n: number }[]>`select count(*)::int as n from fee_payment where family_id = ${k.ok.family}`;
  expect(none.n).toBe(0);

  await form.getByLabel("Amount").fill("10000");
  await form.getByRole("radio", { name: "Cash" }).check();
  await form.getByLabel(/^Reference/).fill(`R${TAG}`);
  await form.getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByText(/₹10,000(\.00)? recorded for the Testfamily family\. Balance now ₹10,000(\.00)?\./)).toBeVisible();
  await page.goto(`/fees?q=${TAG}O`);
  await expect(row(page, `${TAG}O`)).toContainText(/₹10,000/);
  const [one] = await sql<{ n: number; by: string }[]>`
    select count(*)::int as n, max(recorded_by) as by from fee_payment where family_id = ${k.ok.family} and route = 'cash'`;
  expect(one.n).toBe(1);
});

test("3. the old addresses under Setup lead to the new ones", async ({ page }) => {
  await page.goto(`/setup/fees?q=${TAG}`);
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/fees(\?|$)/);
  await page.goto("/setup/fees/bank");
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/fees\/bank$/);
  await page.goto(`/setup/fees/${f.family}`);
  await expect(page).toHaveURL(new RegExp(`^https?://[^/]+/fees/${f.family}$`));
});

test("4. an educator is refused and sees no family @core", async ({ browser }) => {
  const context = await signedInAs(browser, "educator", { width: 1280, height: 800 });
  const page = await context.newPage();
  await page.goto(`/fees?q=${TAG}`);
  await expect(page.getByRole("heading", { name: "Not one of your classes" })).toBeVisible();
  await expect(page.getByText(`Priya${TAG}`)).toHaveCount(0);
  await expect(page.getByText(/₹2,11,000/)).toHaveCount(0);
  await context.close();
});
