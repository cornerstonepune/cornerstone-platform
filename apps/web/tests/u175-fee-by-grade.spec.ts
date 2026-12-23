/**
 * U175 — the fee desk reads by grade (ADR 0176, SO-fee-desk v3). Checks, never layout:
 *   1 the "By grade" view's table gives a grade its children, billed, collected, outstanding, % collected, overdue and the overdue
 *     money's age (a made-up grade holding one child: 20,000 due 40 days ago, 5,000 paid → 31–60 days)
 *   2 a family's payments are shared over its children's charges in proportion to their amounts (tests/fee-rows.ts's family:
 *     Arjun's share of 77,500 paid is 25,000 + 27,500 × 70,000 ÷ 1,22,500 = 40,714)
 *   3 a grade's chip (a link) opens the families of that grade (?grade=): the summary reads 20,000 owed, 5,000 collected
 *   4 the overdue-age filter (?age=60) keeps only families with money 31–60 days late (not one 10 days late); a year with
 *     no classes offers no class filter
 *   5 a grade's money is its children's shares of the family's steps, each step shared over the whole net of its date, so a
 *     benefit on a date of its own never makes money up and nothing goes below zero: a family with 1,00,000 paid and a
 *     −30,000 referral (Arjun's) on its own date, which lowers the earliest step (50,000 → 20,000). Arjun (own grade):
 *     billed 20,000 × 25,000 ÷ 50,000 + 70,000 + 70,000 = 1,50,000; collected 20,000 × 25,000 ÷ 50,000 + 80,000 × 70,000 ÷
 *     1,22,500 = 55,714; outstanding 42,500 × 70,000 ÷ 1,22,500 + 70,000 = 94,286
 *   7 a benefit bigger than its child's charge on a date the sibling shares never shows below zero: Riya's −60,000 on
 *     20-Mar-2027 (her 52,500 there, Arjun's 70,000): Riya takes no share of that step, Arjun takes all of it. Arjun billed
 *     25,000 + 62,500 + 70,000 = 1,57,500; Riya's row has no figure below zero
 *   6 the Total row is the year's: its Billed and Collected equal the year's owed and paid, with a child who has no grade
 *     for the year (in "No grade") and a family's credit inside Collected
 * Each run makes its own grades so the school's other rows never change the numbers; money is never deleted.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aFamilyDue, aFeeAccount, forgetFees, type FeeRows } from "./fee-rows";
import { inventoryRows } from "./inventory-fixtures";
import { gradesOn } from "./grades";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U175${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const LATE = { code: `Y${TAG}`, name: `Late grade ${TAG}` };
const SHARE = { code: `X${TAG}`, name: `Share grade ${TAG}` };
const NET = { code: `Z${TAG}`, name: `Net grade ${TAG}` };
let late: FeeRows;
let share: FeeRows;
let early: FeeRows; // 10 days late
let net: FeeRows; // Arjun in NET, Riya with no grade for 2027-28, a referral on its own date
let credit: FeeRows; // paid 5,000 more than owed
let big: FeeRows; // a benefit bigger than its child's charge on a shared date
const BIG_A = { code: `V${TAG}`, name: `Big A grade ${TAG}` };
const BIG_R = { code: `W${TAG}`, name: `Big R grade ${TAG}` };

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
  early = await aFamilyDue(sql, `${TAG}E`, -10, 20000, 0);
  credit = await aFamilyDue(sql, `${TAG}C`, -10, 20000, 25000);
  net = await aFeeAccount(sql, `${TAG}N`);
  await inGrade(net, net.arjun, NET);
  await sql`delete from year_programme yp using academic_year y
            where y.id = yp.academic_year_id and y.label = '2027-28' and yp.child_id = ${net.riya}`;
  await sql`insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, benefit, label, amount, due_on, recorded_by, note)
            values (${net.tenant}, ${net.plan}, ${net.family}, ${net.arjun}, 'benefit', 'referral', 'Referral benefit', -30000, '2027-01-10',
                    'a browser test', 'referred a family')`;
  // with aFeeAccount's 77,500, 1,00,000 paid
  await sql`insert into fee_payment (tenant_id, family_id, amount, route, paid_on, reference, recorded_by)
            values (${net.tenant}, ${net.family}, 22500, 'transfer', '2026-12-01', ${`UTR${TAG}N2`}, 'a browser test')`;
  big = await aFeeAccount(sql, `${TAG}B`);
  await inGrade(big, big.arjun, BIG_A);
  await inGrade(big, big.riya, BIG_R);
  await sql`insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, benefit, label, amount, due_on, recorded_by, note)
            values (${big.tenant}, ${big.plan}, ${big.family}, ${big.riya}, 'benefit', 'switching', 'Switching benefit', -60000, '2027-03-20',
                    'a browser test', 'switched from another school')`;
});
test.afterAll(async () => {
  for (const f of [late, share, early, net, credit, big])
    await forgetFees(sql, f);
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
  await page.goto("/fees?year=2027-28&view=grades");
  const row = gradeRow(page, LATE.name);
  await expect(row).toHaveCount(1);
  for (const words of ["₹20,000", "₹5,000", "₹15,000", "25.0%"])
    await expect(row).toContainText(words);
  await expect(row.getByRole("cell", { name: "₹15,000" })).toHaveCount(3); // outstanding, overdue, 31–60 days
  // one line says where to look (ADR 0176 item 3): which grade it names depends on the school's other rows
  await expect(page.getByRole("region", { name: "By grade" })).toContainText(
    /Lowest collected: .+%|No grade stands out/,
  );
});

test("2. a family's payments are shared over its children in proportion to their charges", async ({
  page,
}) => {
  await page.goto("/fees?year=2027-28&view=grades");
  const row = gradeRow(page, SHARE.name);
  for (const words of ["₹1,65,000", "₹40,714", "₹1,24,286", "24.7%"])
    await expect(row).toContainText(words);
});

test("3. a grade's link narrows the families and the summary to that grade", async ({
  page,
}) => {
  await page.goto("/fees?year=2027-28&view=grades");
  await gradeRow(page, LATE.name)
    .getByRole("link", { name: LATE.name })
    .click();
  await expect(page).toHaveURL(new RegExp(`[?&]grade=${LATE.code}(&|$)`));
  // the summary reads the grade's share: owed 20,000, collected 5,000 (ADR 0176 item 5)
  for (const words of ["₹ 20,000", "₹ 5,000"])
    await expect(page.getByText(words, { exact: true }).first()).toBeVisible();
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
  await page.goto(`/fees?year=2027-28&age=60&q=${TAG}`);
  const families = page.getByRole("region", { name: "All families" });
  await expect(
    families.getByRole("row").filter({ hasText: `Arjun${TAG}L` }),
  ).toHaveCount(1);
  await expect(
    families.getByRole("row").filter({ hasText: `Arjun${TAG}E` }),
  ).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Class" })).toHaveCount(0);
  expect((await gradesOn(page)).every, "every grade, and one at a time").toBe(true);
  await expect(
    page.getByRole("combobox", { name: "Overdue age" }),
  ).toBeVisible();
});

test("5. a step's paid is shared over the whole net of its date, so a benefit on a date of its own makes no money up", async ({
  page,
}) => {
  await page.goto("/fees?year=2027-28&view=grades");
  const row = gradeRow(page, NET.name);
  for (const words of ["₹1,50,000", "₹55,714", "₹94,286"])
    await expect(row).toContainText(words);
});

test("6. the Total row is the year's owed and paid, a child with no grade and a family's credit included", async ({
  page,
}) => {
  const [{ owed, paid }] = await sql<{ owed: string; paid: string }[]>`
    select coalesce(sum(owed), 0)::text as owed, coalesce(sum(paid), 0)::text as paid from fee_year_account
    where tenant_id = ${net.tenant} and plan_id = ${net.plan}`;
  const rs = (n: string) => `₹${Math.round(Number(n)).toLocaleString("en-IN")}`;
  await page.goto("/fees?year=2027-28&view=grades");
  await expect(gradeRow(page, "No grade")).toHaveCount(1);
  const total = gradeRow(page, "Total");
  for (const words of [rs(owed), rs(paid)])
    await expect(total).toContainText(words);
});

test("7. a benefit bigger than its child's charge on a shared date never shows below zero", async ({
  page,
}) => {
  await page.goto("/fees?year=2027-28&view=grades");
  await expect(gradeRow(page, BIG_A.name)).toContainText("₹1,57,500");
  const riya = gradeRow(page, BIG_R.name);
  await expect(riya).toHaveCount(1);
  await expect(riya).not.toContainText("−");
});
