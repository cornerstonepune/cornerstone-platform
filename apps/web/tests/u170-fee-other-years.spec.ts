/**
 * U170 — the family's page and its row agree across fee years (ADR 0161, ticket #1197). Three checks, never layout:
 *   1 a family with only 2027-28 charges (tests/fee-rows.ts: owed 2,88,500, paid 77,500), opened in 2026-27, says nothing is
 *     charged for it and has the other year one press away, 2,11,000 left
 *   2 a family owing 50,000 on 2026-27 whose 77,500 of payments clear 2026-27 first: 2026-27 shows
 *     50,000 paid and nothing left, 2027-28 the other 27,500 and 2,61,000 left
 *   3 a family owing 1,50,000 on 2026-27 (due 30 Nov 2026), 77,500 paid: its 2026-27 desk row's Next due is that step,
 *     30-Nov-2026, 72,500 left, not "Nothing due"
 * Money is never deleted: each run leaves its tagged families behind; `forgetFees` takes the made-up children out.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { feeYear } from "./family-page";
import { aFeeAccount, forgetFees, type FeeRows } from "./fee-rows";
import { inventoryRows } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U170${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let only: FeeRows, paid: FeeRows, late: FeeRows;

const charge2627 = async (f: FeeRows, amount: number) => {
  await sql`
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, label, amount, due_on, recorded_by)
    select ${f.tenant}, p.id, ${f.family}, ${f.arjun}, 'instalment', 3, '2nd instalment', ${amount}, '2026-11-30', 'a browser test'
    from fee_plan p where p.tenant_id = ${f.tenant} and p.year_label = '2026-27'`;
};

test.beforeAll(async () => {
  await inventoryRows(sql);
  only = await aFeeAccount(sql, `${TAG}O`);
  paid = await aFeeAccount(sql, `${TAG}P`);
  late = await aFeeAccount(sql, `${TAG}L`);
  await sql`
    insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent, pay_in_full_percent, benefit_cap,
                          late_fee_per_day, referral_amount, switching_months, match_days, rules)
    values (${only.tenant}, '2026-27', '2026-06-01', '2027-05-31', 0, 0, 0, 0, 0, 0, 0, 'copied')
    on conflict (tenant_id, year_label) do nothing`;
  await charge2627(paid, 50000);
  await charge2627(late, 150000);
});
test.afterAll(async () => {
  for (const f of [only, paid, late]) await forgetFees(sql, f);
  await sql.end();
});

test("1. a family owing only in 2027-28, opened in 2026-27, still shows what the other year leaves", async ({ page }) => {
  await page.goto(`/setup/families/${only.family}?year=2026-27`);
  const fees = page.getByRole("region", { name: "Fees", exact: true });
  await expect(fees).toContainText("Nothing is charged to this family for 2026-27.");
  await fees.getByText(/, 2027-28$/).click();
  await expect(fees.getByRole("row").filter({ hasText: "Total" })).toContainText("₹2,11,000");
});

test("2. payments that cleared another year show on that year, with what it leaves", async ({ page }) => {
  await (await feeYear(page, paid.family, "2026-27")).comesTo("₹50,000", "₹50,000", "₹0");
  await (await feeYear(page, paid.family)).comesTo("₹2,88,500", "₹27,500", "₹2,61,000");
});

test("3. an overdue family's Next due is its earliest unpaid step, not 'Nothing due'", async ({ page }) => {
  await page.goto(`/fees?year=2026-27&q=${encodeURIComponent(`Arjun${TAG}L`)}`);
  const row = page.getByRole("row").filter({ hasText: `Arjun${TAG}L` });
  // late money shows how late it is; its date is the cell's title (page check, 29 Dec)
  await expect(row.locator('[title*="30-Nov-2026"]').first()).toContainText("days late");
  await expect(row).toContainText("72,500");
  await expect(row).not.toContainText("Nothing due");
});
