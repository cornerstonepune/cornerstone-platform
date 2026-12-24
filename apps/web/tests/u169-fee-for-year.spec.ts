/**
 * U169 — the office says which fee year a payment is for (ADR 0161 item 5, ticket #1194). Two checks, never layout:
 *   1 the family owes 1,50,000 on 2026-27 (due 30 Nov 2026) and the 2027-28 year of tests/fee-rows.ts (2,88,500); its 77,500 of
 *     payments clear 2026-27 first. A 25,000 payment recorded "For year 2027-28" goes to 2027-28: 2027-28 reads paid 25,000,
 *     2026-27 still reads paid 77,500.
 *   2 a year that is not one of the school's fee years is refused, and nothing is recorded
 * Money is never deleted: each run leaves its tagged family behind; `forgetFees` takes the made-up children out.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aFeeAccount, forgetFees, type FeeRows } from "./fee-rows";
import { inventoryRows } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U169${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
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
    select ${f.tenant}, p.id, ${f.family}, ${f.arjun}, 'instalment', 3, '2nd instalment', 150000, '2026-11-30', 'a browser test'
    from fee_plan p where p.tenant_id = ${f.tenant} and p.year_label = '2026-27'`;
});
test.afterAll(async () => {
  await forgetFees(sql, f);
  await sql.end();
});

test("1. a payment marked for 2027-28 clears 2027-28, not the older year @core", async ({ page }) => {
  await page.goto(`/fees/${f.family}?year=2026-27`);
  await expect(page.getByText("Owed ₹1,50,000.00 · paid ₹77,500.00")).toBeVisible();
  await page.goto(`/fees?year=2026-27&q=${encodeURIComponent(`Arjun${TAG}`)}&drawer=${f.family}`);
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Save payment" }) });
  await expect(form.getByLabel("What it is for")).toHaveValue("");
  await form.getByLabel("Amount (₹)").fill("25000");
  await form.getByLabel("What it is for").selectOption({ label: "School fees 2027-28" });
  await form.getByLabel("Reference (UTR, cheque or receipt no.)").fill(`UTR${TAG}`);
  await form.getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByText(/₹25,000(\.00)? recorded for the/)).toBeVisible();
  await page.goto(`/fees/${f.family}?year=2027-28`);
  await expect(page.getByText("Owed ₹2,88,500.00 · paid ₹25,000.00")).toBeVisible();
  await page.goto(`/fees/${f.family}?year=2026-27`);
  await expect(page.getByText("Owed ₹1,50,000.00 · paid ₹77,500.00")).toBeVisible();
});

test("2. a year that is not one of the school's is refused and nothing is recorded", async ({ page }) => {
  await page.goto(`/fees?year=2026-27&q=${encodeURIComponent(`Arjun${TAG}`)}&drawer=${f.family}`);
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Save payment" }) });
  await form.getByLabel("What it is for").evaluate((s: HTMLSelectElement) => {
    s.add(new Option("1999-00", "1999-00"));
    s.value = "1999-00";
  });
  await form.getByLabel("Amount (₹)").fill("1000");
  await form.getByLabel("Reference (UTR, cheque or receipt no.)").fill(`UTRX${TAG}`);
  await form.getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByText("Choose a year from the list. Nothing was recorded.")).toBeVisible();
  const [n] = await sql`select count(*)::int as n from fee_payment where reference = ${`UTRX${TAG}`}`;
  expect(n.n).toBe(0);
});
