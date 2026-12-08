/**
 * U175 — the fee desk reads by grade (ADR 0176, SO-fee-desk v3). Checks, never layout:
 *   1 the "By grade" table gives a grade its children, billed, collected, outstanding, % collected, overdue and the overdue
 *     money's age (a made-up grade holding one child: 20,000 due 40 days ago, 5,000 paid → 31–60 days)
 *   2 a family's payments are shared over its children's charges in proportion to their amounts (tests/fee-rows.ts's family:
 *     Arjun's share of 77,500 paid is 25,000 + 27,500 × 70,000 ÷ 1,22,500 = 40,714)
 *   3 a grade's link narrows the families and the summary to that grade (?grade=)
 *   4 the overdue-age filter (?age=60) keeps only families with money 31–60 days late; a year with no classes offers no
 *     class filter
 * Each run makes its own grades so the school's other rows never change the numbers; money is never deleted.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aFamilyDue, aFeeAccount, forgetFees, type FeeRows } from "./fee-rows";
import { inventoryRows } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U175${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const LATE = { code: `Y${TAG}`, name: `Late grade ${TAG}` };
const SHARE = { code: `X${TAG}`, name: `Share grade ${TAG}` };
let late: FeeRows;
let share: FeeRows;

async function inGrade(
  f: FeeRows,
  child: string,
  g: { code: string; name: string },
) {
  await sql`insert into grade (tenant_id, code, name, ord) values (${f.tenant}, ${g.code}, ${g.name}, 900 + floor(random() * 90)::int)
            on conflict (tenant_id, code) do nothing`;
  await sql`update year_programme yp set grade_code = ${g.code}
            from academic_year y where y.id = yp.academic_year_id and y.label = '2027-28' and yp.child_id = ${child}`;
}

test.beforeAll(async () => {
  await inventoryRows(sql);
  late = await aFamilyDue(sql, `${TAG}L`, -40, 20000, 5000);
  await inGrade(late, late.arjun, LATE);
  share = await aFeeAccount(sql, `${TAG}S`);
  await inGrade(share, share.arjun, SHARE);
});
test.afterAll(async () => {
  for (const f of [late, share]) await forgetFees(sql, f);
  await sql.end();
});

const gradeRow = (page: import("@playwright/test").Page, name: string) =>
  page
    .getByRole("region", { name: "By grade" })
    .getByRole("row")
    .filter({ hasText: name });

test("1. a grade's row gives its children, billed, collected, outstanding, % collected and the overdue money's age @core", async ({
  page,
}) => {
  await page.goto("/fees?year=2027-28");
  const row = gradeRow(page, LATE.name);
  await expect(row).toHaveCount(1);
  for (const words of ["₹20,000", "₹5,000", "₹15,000", "25.0%"])
    await expect(row).toContainText(words);
  await expect(row.getByRole("cell", { name: "₹15,000" })).toHaveCount(3); // outstanding, overdue, 31–60 days
});

test("2. a family's payments are shared over its children in proportion to their charges", async ({
  page,
}) => {
  await page.goto("/fees?year=2027-28");
  const row = gradeRow(page, SHARE.name);
  for (const words of ["₹1,65,000", "₹40,714", "₹1,24,286", "24.7%"])
    await expect(row).toContainText(words);
});

test("3. a grade's link narrows the families and the summary to that grade", async ({
  page,
}) => {
  await page.goto("/fees?year=2027-28");
  await gradeRow(page, LATE.name)
    .getByRole("link", { name: LATE.name })
    .click();
  await expect(page).toHaveURL(new RegExp(`[?&]grade=${LATE.code}(&|$)`));
  const families = page.getByRole("region", { name: "All families" });
  await expect(
    families.getByRole("row").filter({ hasText: `Arjun${TAG}L` }),
  ).toHaveCount(1);
  await expect(
    families.getByRole("row").filter({ hasText: `Arjun${TAG}S` }),
  ).toHaveCount(0);
});

test("4. the overdue-age filter keeps money 31–60 days late; a year with no classes offers no class filter", async ({
  page,
}) => {
  // the share family owes nothing late until its 1st instalment (20-Mar-2027) is a month past due
  await page.goto(`/fees?year=2027-28&age=60&q=${TAG}`);
  const families = page.getByRole("region", { name: "All families" });
  await expect(
    families.getByRole("row").filter({ hasText: `Arjun${TAG}L` }),
  ).toHaveCount(1);
  await expect(
    families.getByRole("row").filter({ hasText: `Arjun${TAG}S` }),
  ).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Class" })).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Grade" })).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "Overdue age" }),
  ).toBeVisible();
});
