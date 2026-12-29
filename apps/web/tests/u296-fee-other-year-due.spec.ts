/**
 * U296 — a family clear for the year on screen, with money late in another year, does not read as paid up (24 Dec 2026: the
 * Fees list said "Paid in full" for 2026-27 while the parent's page, rightly, asked for the 2027-28 seat confirmation).
 *   1 in 2026-27 its row says "2026-27 paid", not "Paid in full", and names the other year's late money; the page has a tile for it that opens that year
 *   2 a family that owes nothing in any year still reads "Paid in full"
 *   3 in 2027-28 the same family is simply overdue, and no other year is named
 *   4 the parent's Home and Fees show the two years apart: 2026-27 paid, 2027-28 with what is due now (Nimish 24 Dec)
 * Money is never deleted: each run leaves its tagged families behind; `forgetFees` takes the made-up children out.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aFamilyDue, forgetFees, type FeeRows } from "./fee-rows";
import { inventoryRows } from "./inventory-fixtures";
import { parentSignedIn } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U296${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let owes: FeeRows, clear: FeeRows;

test.beforeAll(async () => {
  await inventoryRows(sql);
  // what is paid clears the oldest charge first (ADR 0161): 5,000 is 2026-27's whole fee, and all that `owes` has paid
  owes = await aFamilyDue(sql, `${TAG}O`, -10, 20000, 5000);
  clear = await aFamilyDue(sql, `${TAG}C`, -10, 20000, 25000);
  await sql`
    insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent, pay_in_full_percent, benefit_cap,
                          late_fee_per_day, referral_amount, switching_months, match_days, rules)
    values (${owes.tenant}, '2026-27', '2026-06-01', '2027-05-31', 0, 0, 0, 0, 0, 0, 0, 'copied')
    on conflict (tenant_id, year_label) do nothing`;
  for (const f of [owes, clear])
    await sql`
      insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, label, amount, due_on, recorded_by)
      select ${f.tenant}, p.id, ${f.family}, ${f.arjun}, 'instalment', 1, 'Seat token', 5000, '2026-06-01', 'a browser test'
      from fee_plan p where p.tenant_id = ${f.tenant} and p.year_label = '2026-27'`;
});
test.afterAll(async () => {
  for (const f of [owes, clear]) await forgetFees(sql, f);
  await sql.end();
});

const row = (page: Page, tag: string) => page.getByRole("region", { name: "All families" }).getByRole("row").filter({ hasText: `Priya${tag} Testfamily` });

test("1. a family clear for 2026-27 and late in 2027-28 says both", async ({ page }) => {
  await page.goto(`/fees?year=2026-27&q=${TAG}`);
  const line = row(page, `${TAG}O`);
  await expect(line).toContainText("2026-27 paid");
  await expect(line).not.toContainText("Paid in full");
  await expect(line.locator('[data-other-year="2027-28"]')).toHaveText(/₹20,000.*10 days late.*for 2027-28/);
  // and the page's tile for that year opens it at its overdue families
  // (the tile counts the whole year, as that year's own page does, not only the family searched for: ADR 0330)
  await page.getByRole("link", { name: /Past due for 2027-28 · \d+ famil/ }).click();
  await expect(page).toHaveURL(/year=2027-28/);
  await expect(line).toContainText("Overdue");
});

test("2. a family that owes nothing in any year is paid in full", async ({ page }) => {
  await page.goto(`/fees?year=2026-27&q=${TAG}`);
  await expect(row(page, `${TAG}C`)).toContainText("Paid in full");
  await expect(row(page, `${TAG}C`).locator("[data-other-year]")).toHaveCount(0);
});

test("3. in the year the money is late the family is overdue, and no other year is named", async ({ page }) => {
  await page.goto(`/fees?year=2027-28&q=${TAG}`);
  await expect(row(page, `${TAG}O`)).toContainText("Overdue");
  await expect(row(page, `${TAG}O`).locator("[data-other-year]")).toHaveCount(0);
});

test("4. the parent sees each year apart: the paid one and the one with money due now", async ({ browser }) => {
  const [mother] = await sql<{ id: string; phone: string }[]>`
    select p.id, pp.phone from parent p join pii.parent pp on pp.parent_id = p.id where p.family_id = ${owes.family} and pp.phone is not null limit 1`;
  const context = await parentSignedIn(browser, mother.id, mother.phone);
  const page = await context.newPage();
  for (const [path, role] of [["/parent", "group"], ["/parent/pay", "region"]] as const) {
    await page.goto(path);
    const older = page.getByRole(role, { name: "School fees 2026-27" });
    const newer = page.getByRole(role, { name: "School fees 2027-28" });
    await expect(older).toContainText("Fully paid");
    await expect(older).toHaveAttribute("data-fees-state", "ok");
    await expect(newer).toHaveAttribute("data-fees-state", "late");
    await expect(newer).toContainText(/To pay now\s*₹20,000/);
    if (path === "/parent") await expect(page.getByText("₹25,000")).toHaveCount(0); // the two years added up (Fees has its statement)
  }
  await context.close();
});
