/**
 * U298 — expenses and salaries from an Excel file (ADR 0309; Nimish, 29 Dec 2026: "I'll just at least upload Excels").
 * Checks, never layout:
 *   1 what a cell means: days, months, amounts, and a sheet whose headings stand below a title
 *   2 an owner uploads an expense sheet: a repeat is refused, an unknown word is asked, the rest is saved and is on Bills and rent
 *   3 an owner uploads a salary sheet, and the salary is on Salaries and pay
 *   4 a coordinator gets neither page nor template
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { dayOf, moneyOf, monthOf, readSheet } from "../app/(app)/setup/finance/sheet";
import { BILL_COLS, kindOf } from "../app/(app)/setup/finance/bills/columns";
import { readWorkbook, workbook } from "../lib/xlsx";
import { FAKE_STAFF } from "./fake-names";
import { TEST_STAFF } from "./global-setup";
import { sessionFor } from "./inventory-fixtures";
import { aPerson, forgetPerson } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const OWNER = { email: "u298-owner@cornerstone.test", name: FAKE_STAFF[6], role: "owner", classes: [], subjects: [] };
const PAID = { email: "u298-educator@cornerstone.test", name: "Placeholder Uploaded Educator", role: "educator", classes: [], subjects: [] };
const STAMP = Date.now();
const ENTITY = `Made-up Uploads ${STAMP}`;
const V = `U298 ${STAMP}`;

const as = async (browser: Browser, email: string) => {
  const context = await browser.newContext({ baseURL: "http://localhost:3100" });
  await context.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return context.newPage();
};
const excel = (name: string, rows: (string | number | { day: string } | null)[][]) => ({ name, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: workbook([{ name: "Sheet1", rows }]) });
// neither a bill nor a salary is ever deleted: the made-up ones go with their keepers asleep, in the test database only
const forget = () =>
  sql.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`delete from pii.finance_bill where vendor like 'U298 %'`;
    await tx`delete from pii.salary where staff_id in (select staff_id from pii.staff where email = ${PAID.email})`;
  });

test.beforeAll(async () => {
  await forget();
  await aPerson(sql, OWNER);
  await aPerson(sql, PAID);
  await sql`insert into pii.legal_entity (tenant_id, name) select id, ${ENTITY} from tenant where slug = 'cornerstone-pune'`;
});
test.afterAll(async () => {
  await forget();
  await sql`delete from pii.legal_entity where name = ${ENTITY}`;
  await forgetPerson(sql, OWNER.email);
  await forgetPerson(sql, PAID.email);
  await sql.end();
});

test("1. what a cell means", () => {
  expect(["5/1/2027", "05-01-27", "5-Jan-27", "5 January 2027", "2027-01-05", "46392"].map(dayOf)).toEqual(Array(6).fill("2027-01-05"));
  expect(["31/02/2027", "13/13/2027", "soon", ""].map(dayOf)).toEqual([null, null, null, null]);
  expect(["Jan 2027", "January-27", "2027-01", "1/2027", "46392"].map(monthOf)).toEqual(Array(5).fill("2027-01"));
  expect(["₹ 1,20,000/-", "Rs. 450.5", "1e5", "-20", "two"].map(moneyOf)).toEqual(["120000.00", "450.50", null, null, null]);
  const kinds = ["Rent", "Electricity & water", "Marketing", "Repairs & maintenance", "Housekeeping & security"];
  expect(["rent", "Electricity", "School rent", "Diesel", "", "Repairs and security"].map((w) => kindOf(w, kinds))).toEqual(["Rent", "Electricity & water", "Rent", null, null, null]);
  // a title, an empty line, headings in another order, and a day Excel keeps as a number
  const rows = [["Expenses of January"], [], ["Sr", "Amount (Rs)", "Date", "Paid to"], [1, 1200, { day: "2027-01-05" }, "A & B <Traders>"], [], [2, "x", null, "C"]];
  const got = readSheet("a.xlsx", workbook([{ name: "Notes", rows: [["nothing here"]] }, { name: "Jan", rows }]), BILL_COLS);
  if ("refused" in got) throw new Error(got.refused);
  expect(got.sheet).toBe("Jan");
  expect(got.rows.map((r) => [r.row, r.cells.vendor, r.cells.amount, r.cells.billed_on, r.bad ?? ""])).toEqual([[4, "A & B <Traders>", "1200.00", "2027-01-05", ""], [6, "C", "x", "", "Amount: “x” is not an amount"]]);
  expect(readSheet("a.xlsx", Buffer.from("not a zip"), BILL_COLS)).toHaveProperty("refused");
  expect(readWorkbook(workbook([{ name: "S", rows: [["a", null, "c"]] }]))[0].rows).toEqual([["a", "", "c"]]);
});

test("2. an owner uploads an expense sheet", async ({ browser }) => {
  const page = await as(browser, OWNER.email);
  await page.goto("/setup/finance/bills?month=2026-02");
  await page.getByRole("link", { name: "Upload an Excel" }).click();
  await page.getByLabel(/^Company, where/).selectOption({ label: ENTITY });
  await page.getByLabel(/^Your Excel file/).setInputFiles(
    excel("jan.xlsx", [
      ["Vendor", "Amount", "What for", "Bill date", "Bill number", "Paid on", "Bank reference"],
      [`${V} Power`, 4100, "Electricity", { day: "2026-02-03" }, "E-1", { day: "2026-02-05" }, "UTR 298"],
      [`${V} Power`, 4100, "Electricity", { day: "2026-02-03" }, "E-1", null, null],
      [`${V} Pump`, 900, "Diesel", { day: "2026-02-04" }, null, null, null],
    ]),
  );
  await page.getByRole("button", { name: "Check the file" }).click();
  const row = (n: number) => page.getByRole("row").filter({ has: page.getByRole("cell", { name: String(n), exact: true }) });
  await expect(row(2)).toContainText("Ready");
  await expect(row(3)).toContainText("already entered");
  await expect(row(4)).toContainText("say what it is");
  // a check writes nothing
  expect((await sql`select from pii.finance_bill where vendor like ${`${V}%`}`).length).toBe(0);
  await page.getByLabel(/^Diesel/).selectOption("Transport & fuel");
  await page.getByRole("button", { name: "Check again" }).click();
  await page.getByRole("button", { name: "Save 2 bills · ₹5,000" }).click();
  await expect(page.getByText("2 bills saved, ₹5,000.")).toBeVisible();
  await expect(page.getByText("1 row was not saved")).toBeVisible();
  await page.getByRole("link", { name: "Back to bills" }).click();
  await expect(page.getByRole("row").filter({ hasText: `${V} Power` })).toContainText("UTR 298");
  await expect(page.getByRole("row").filter({ hasText: `${V} Pump` })).toContainText("Transport & fuel");
});

test("3. an owner uploads a salary sheet", async ({ browser }) => {
  const page = await as(browser, OWNER.email);
  await page.goto("/setup/finance/pay?month=2026-02&upload=1");
  await page.getByLabel(/^Company, where/).selectOption({ label: ENTITY });
  await page.getByLabel(/^Your Excel file/).setInputFiles(excel("salaries.xlsx", [["Name", "Salary", "Work"], [PAID.name, 31000, "Teaching"], ["Nobody Known Here", 5, "Office"]]));
  await page.getByRole("button", { name: "Check the file" }).click();
  await expect(page.getByLabel(/^Nobody Known Here/)).toBeVisible();
  await page.getByRole("button", { name: "Save 1 salary · ₹31,000" }).click();
  await expect(page.getByText("1 salary saved, ₹31,000.")).toBeVisible();
  const [kept] = await sql`select y.monthly::int as monthly, y.level, y.from_month::text as from from pii.salary y join pii.staff p on p.staff_id = y.staff_id where p.email = ${PAID.email}`;
  expect(kept).toEqual({ monthly: 31000, level: "teaching", from: "2026-02-01" });
  const file = await page.request.get("/setup/finance/pay/template");
  const [sheet] = readWorkbook(await file.body());
  expect(sheet.rows[0][0]).toBe("Name");
  expect(sheet.rows.some((r) => r[0] === PAID.name)).toBe(true);
});

test("4. a coordinator gets neither page nor template", async ({ browser }) => {
  const page = await as(browser, TEST_STAFF.email);
  for (const at of ["bills", "pay"]) {
    await page.goto(`/setup/finance/${at}?upload=1`);
    await expect(page.getByRole("heading", { level: 1, name: "Not yours to open" })).toBeVisible();
    expect((await page.request.get(`/setup/finance/${at}/template`)).status()).toBe(403);
  }
});
