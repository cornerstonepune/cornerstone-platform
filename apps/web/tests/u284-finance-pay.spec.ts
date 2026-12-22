/**
 * U284 — salaries and the monthly pay run (ADR 0286; Nimish, 22 Dec 2026: "each month there will be a compensation of salary + reibursement").
 * Checks, never layout:
 *   1 an owner adds a salary with a why, opens the month's pay, closes it as paid, and the payslip says so
 *   2 the coordinator is told neither page is theirs, and no pay is shown
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { FAKE_STAFF } from "./fake-names";
import { sessionFor } from "./inventory-fixtures";
import { aPerson, forgetPerson } from "./rows";
import { TEST_STAFF } from "./global-setup";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const OWNER = { email: "u284-owner@cornerstone.test", name: FAKE_STAFF[4], role: "owner", classes: [], subjects: [] };
const PAID = { email: "u284-educator@cornerstone.test", name: "Placeholder Paid Educator", role: "educator", classes: [], subjects: [] };
const ENTITY = `Made-up Employers ${Date.now()}`;
const MONTH = "2026-02";
let staff = "";
let slip = "";

const as = async (browser: Browser, email: string) => {
  const context = await browser.newContext({ baseURL: "http://localhost:3100" });
  await context.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return context.newPage();
};
// pay is never deleted: the made-up rows go with their keepers asleep, in the test database only
const forget = () =>
  sql.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`delete from pii.payslip where staff_id in (select staff_id from pii.staff where email = ${PAID.email})`;
    await tx`delete from pii.salary where staff_id in (select staff_id from pii.staff where email = ${PAID.email})`;
  });

test.beforeAll(async () => {
  await forget();
  await aPerson(sql, OWNER);
  await aPerson(sql, PAID);
  await sql`insert into pii.legal_entity (tenant_id, name) select id, ${ENTITY} from tenant where slug = 'cornerstone-pune'`;
  [{ id: staff }] = await sql<{ id: string }[]>`select staff_id::text as id from pii.staff where email = ${PAID.email}`;
});
test.afterAll(async () => {
  await forget();
  await sql`delete from pii.legal_entity where name = ${ENTITY}`;
  await forgetPerson(sql, PAID.email);
  await forgetPerson(sql, OWNER.email);
  await sql.end();
});

test("1. an owner adds a salary, opens the month and closes it as paid", async ({ browser }) => {
  const page = await as(browser, OWNER.email);
  await page.goto(`/setup/finance/pay?month=${MONTH}`);
  await page.locator(`[data-salary="${staff}"]`).click();
  const box = page.getByRole("dialog");
  await box.getByLabel(/^Salary a month/).fill("28000");
  await box.getByLabel("Employed by").selectOption({ label: ENTITY });
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await expect(box.getByRole("button", { name: "Yes, save it" })).toBeDisabled();
  await box.getByLabel(/^Why/).fill("Offer letter");
  await box.getByRole("button", { name: "Yes, save it" }).click();
  await page.locator(`[data-start="${MONTH}"]`).click();
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await box.getByRole("button", { name: "Yes, open it" }).click();
  await expect(page.locator("[data-slip]")).toHaveCount(1);
  await page.locator("[data-close]").click();
  await box.getByLabel("Bank reference").fill("NEFT 284");
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await expect(box.locator("[data-changes]")).toContainText("₹28,000");
  await box.getByRole("button", { name: "Yes, it is paid" }).click();
  await expect(page.locator("[data-slip]")).toHaveCount(0);
  await page.getByRole("link", { name: PAID.name }).first().click();
  const paper = page.locator("[data-payslip]");
  await expect(paper).toContainText("₹28,000.00");
  await expect(paper).toContainText("NEFT 284");
  await expect(paper).not.toContainText("DRAFT");
  slip = page.url();
});

test("2. a coordinator is refused both pages", async ({ browser }) => {
  const page = await as(browser, TEST_STAFF.email);
  for (const at of [`/setup/finance/pay?month=${MONTH}`, slip.replace(/^https?:\/\/[^/]+/, "")]) {
    await page.goto(at);
    await expect(page.getByRole("heading", { level: 1, name: "Not yours to open" })).toBeVisible();
    await expect(page.getByText("28,000")).toHaveCount(0);
  }
});
