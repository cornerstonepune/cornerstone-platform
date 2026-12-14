/**
 * U168 — a payment clears the oldest charge first, across fee years (ADR 0161, ticket #1180). Three checks, never layout:
 *   1 one family owes 50,000 on 2026-27 (due 30 Nov 2026) and the 2027-28 year of tests/fee-rows.ts (2,88,500); its 77,500 of
 *     payments clear 2026-27 first: 2027-28 reads owed 2,88,500 / paid 27,500 / balance 2,61,000, 2026-27 owed = paid = 50,000 ("Paid up.")
 *   2 the desk's row for the family on 2027-28 reads the same year's paid and balance
 *   3 a corrected amount longer than 8 digits before the point is refused, and nothing changes
 * Money is never deleted: each run leaves its tagged family behind; `forgetFees` takes the made-up children out.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aFeeAccount, forgetFees, type FeeRows } from "./fee-rows";
import { anOwner } from "./owner";
import { inventoryRows } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U168${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let f: FeeRows;

test.beforeAll(async () => {
  await inventoryRows(sql);
  f = await aFeeAccount(sql, TAG);
  await sql`
    insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent, pay_in_full_percent, benefit_cap,
                          late_fee_per_day, referral_amount, switching_months, match_days, rules)
    values (${f.tenant}, '2026-27', '2026-06-01', '2027-05-31', 0, 0, 0, 0, 0, 0, 0, 'copied')
    on conflict (tenant_id, year_label) do nothing`;
  await sql`
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, label, amount, due_on, recorded_by)
    select ${f.tenant}, p.id, ${f.family}, ${f.arjun}, 'instalment', 3, '2nd instalment', 50000, '2026-11-30', 'a browser test'
    from fee_plan p where p.tenant_id = ${f.tenant} and p.year_label = '2026-27'`;
});
test.afterAll(async () => {
  await forgetFees(sql, f);
  await sql.end();
});

test("1. each year shows only the payments that cleared it, the older year first @core", async ({ page }) => {
  await page.goto(`/fees/${f.family}?year=2027-28`);
  await expect(page.getByText("Owed ₹2,88,500.00 · paid ₹27,500.00")).toBeVisible();
  await expect(page.getByText("Balance ₹2,61,000.00")).toBeVisible();
  await page.goto(`/fees/${f.family}?year=2026-27`);
  await expect(page.getByText("Owed ₹50,000.00 · paid ₹50,000.00")).toBeVisible();
  await expect(page.getByText("Paid up.")).toBeVisible();
});

test("2. the desk's row for the year reads that year's paid and balance", async ({ page }) => {
  await page.goto(`/fees?year=2027-28&q=${encodeURIComponent(`Arjun${TAG}`)}`);
  const row = page.getByRole("row").filter({ hasText: `Arjun${TAG}` });
  await expect(row).toContainText("27,500");
  await expect(row).toContainText("2,61,000");
});

test("3. an amount longer than 8 digits is refused and nothing changes @core", async ({ browser }) => {
  const { context, page } = await anOwner(sql, browser, TAG); // changing a fee line is the founders' (ADR 0228 amendment)
  await page.goto(`/fees/${f.family}?year=2026-27`);
  const line = page.getByRole("region", { name: "What is owed" }).getByRole("row").filter({ hasText: "2nd instalment" });
  await line.getByRole("button", { name: "Change" }).click();
  await line.getByLabel("New amount").fill("123456789012");
  await line.getByLabel(/^Why/).fill(`too long ${TAG}`);
  await line.getByRole("button", { name: "Review change" }).click();
  await expect(line.getByRole("alert")).toHaveText("The new amount must be a number above 0, with at most 2 decimals.");
  await expect(line.getByRole("button", { name: "Confirm change" })).toHaveCount(0);
  await expect(page.getByText("Owed ₹50,000.00 · paid ₹50,000.00")).toBeVisible();
  await context.close();
});
