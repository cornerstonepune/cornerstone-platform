/**
 * U282 — the fee register, by business (ADR 0282, ADR 0322; Nimish, 22 Dec 2026: "daycare is a separate PnL ... all of its receipts, etc. should be considred
 * accorindgly"). Checks, never layout:
 *   1 an owner opens the Fee register from Money in, sees the made-up family's fees under School, and moves one to Daycare, which the window refuses
 *     without a why; the database keeps the move with who and why, beside the first tag
 *   2 an owner sees the month's payments, and downloads every fee and payment as an Excel file (ADR 0303)
 *   3 the coordinator is told it is not theirs, no fee is shown, and the file is refused
 */
import { readFileSync } from "node:fs";
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { FAKE_STAFF } from "./fake-names";
import { aFeeAccount, forgetFees, type FeeRows } from "./fee-rows";
import { sessionFor } from "./inventory-fixtures";
import { aPerson, forgetPerson } from "./rows";
import { parts } from "./zip-parts";
import { TEST_STAFF } from "./global-setup";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const OWNER = { email: "u282-owner@cornerstone.test", name: FAKE_STAFF[4], role: "owner", classes: [], subjects: [] };
let f: FeeRows;
let line = "";

const as = async (browser: Browser, email: string) => {
  const context = await browser.newContext({ baseURL: "http://localhost:3100" });
  await context.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return context.newPage();
};

test.beforeAll(async () => {
  const { id } = await aPerson(sql, OWNER);
  // the owner holds the role by a grant, as Roles and access gives it: Money in asks for the fee desk's right
  await sql`insert into staff_role_grant (tenant_id, staff_id, role_code, valid_from, granted_by)
            select tenant_id, id, 'owner', current_date - 1, 'u282' from staff s
            where s.id = ${id} and not exists (select from staff_role_grant g where g.staff_id = s.id and g.role_code = 'owner' and g.valid_to is null)`;
  f = await aFeeAccount(sql, "U282");
  [{ id: line }] = await sql<{ id: string }[]>`select id::text from fee_charge where family_id = ${f.family} and child_id = ${f.riya} and label = '1st instalment'`;
});
test.afterAll(async () => {
  await forgetFees(sql, f);
  await forgetPerson(sql, OWNER.email);
  await sql.end();
});

test("1. an owner sees the month by business and moves a fee to Daycare with a why", async ({ browser }) => {
  const page = await as(browser, OWNER.email);
  // the register is inside Money in, beside the families (ADR 0322)
  await page.goto("/fees");
  await page.getByRole("navigation", { name: "Money in", exact: true }).getByRole("link", { name: "Fee register", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Fee register");
  await page.goto("/setup/finance/books?month=2027-03&business=school");
  await page.locator(`[data-move="${line}"]`).click();
  const box = page.getByRole("dialog");
  await box.getByLabel("Business").selectOption("daycare");
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await expect(box.getByRole("button", { name: "Yes, move it" })).toBeDisabled();
  await box.getByLabel(/^Why/).fill("It was a daycare month");
  await box.getByRole("button", { name: "Yes, move it" }).click();
  await expect(page.locator(`[data-move="${line}"]`)).toHaveCount(0);
  await page.goto("/setup/finance/books?month=2027-03&business=daycare");
  await expect(page.locator(`[data-move="${line}"]`)).toBeVisible();
  const tags = await sql<{ business: string; why: string | null; who: string | null }[]>`
    select t.business, t.why, p.email as who from pii.finance_tag t left join pii.staff p on p.staff_id = t.set_by where t.charge_id = ${line} order by t.seq`;
  expect([...tags]).toEqual([
    { business: "school", why: null, who: null },
    { business: "daycare", why: "It was a daycare month", who: OWNER.email },
  ]);
});

test("2. an owner downloads the fee register", async ({ browser }) => {
  const page = await as(browser, OWNER.email);
  await page.goto("/setup/finance/books?month=2027-03");
  await expect(page.getByRole("region", { name: "Money received", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Where families stand", exact: true })).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download the month" }).click()]);
  expect(download.suggestedFilename()).toBe("Fee-register-2027-03.xlsx");
  const file = parts(readFileSync(await download.path()));
  for (const name of ["Fees charged", "Money received", "Where families stand"]) expect(file["xl/workbook.xml"]).toContain(`name="${name}"`);
  expect(file["xl/worksheets/sheet1.xml"]).toContain("1st instalment");
  expect(file["xl/worksheets/sheet1.xml"]).toMatch(/Student no\.[\s\S]*>F\d+<[\s\S]*>S\d+</); // by their permanent numbers (ADR 0305)
  expect(file["xl/worksheets/sheet3.xml"]).toContain("Paid in advance");
});

test("3. a coordinator is refused", async ({ browser }) => {
  const page = await as(browser, TEST_STAFF.email);
  await page.goto("/setup/finance/books?month=2027-03");
  await expect(page.getByRole("heading", { level: 1, name: "Not yours to open" })).toBeVisible();
  await expect(page.getByText("1st instalment")).toHaveCount(0);
  expect((await page.request.get("/setup/finance/books/file?month=2027-03")).status()).toBe(403);
});
