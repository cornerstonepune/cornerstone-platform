/**
 * U283 — bills, rent and the profit and loss (ADR 0285; Nimish, 22 Dec 2026: "reshaping everything on finance from an accounting point of view").
 * Checks, never layout:
 *   1 an owner adds a rent bill, sees it as a cost of Daycare on Profit and loss, marks it paid, and Repeat next month opens the same bill filled in
 *   2 the coordinator is told neither page is theirs, and no bill is shown
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { FAKE_STAFF } from "./fake-names";
import { sessionFor } from "./inventory-fixtures";
import { aPerson, forgetPerson } from "./rows";
import { TEST_STAFF } from "./global-setup";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const OWNER = { email: "u283-owner@cornerstone.test", name: FAKE_STAFF[4], role: "owner", classes: [], subjects: [] };
const VENDOR = `Made-up Landlord ${Date.now()}`;
const ENTITY = `Made-up Estates ${Date.now()}`;

const as = async (browser: Browser, email: string) => {
  const context = await browser.newContext({ baseURL: "http://localhost:3100" });
  await context.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return context.newPage();
};

test.beforeAll(async () => {
  await aPerson(sql, OWNER);
  await sql`insert into pii.legal_entity (tenant_id, name) select id, ${ENTITY} from tenant where slug = 'cornerstone-pune'`;
});
test.afterAll(async () => {
  // a bill is never deleted: the made-up one goes with its keeper asleep, in the test database only
  await sql.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`delete from pii.finance_bill where vendor = ${VENDOR}`;
    await tx`delete from pii.legal_entity where name = ${ENTITY}`;
  });
  await sql`update config set value = '[]' where key = 'finance.split'`;
  await forgetPerson(sql, OWNER.email);
  await sql.end();
});

test("1. an owner adds a rent bill, sees it in the profit and loss, and marks it paid", async ({ browser }) => {
  const page = await as(browser, OWNER.email);
  await page.goto("/setup/finance/bills?month=2031-02");
  await page.locator('[data-add="bill"]').first().click();
  const box = page.getByRole("dialog");
  await box.getByLabel("Vendor or landlord").fill(VENDOR);
  await box.getByLabel("What it is for").selectOption("Rent");
  await box.getByLabel(/^Total on the bill/).fill("43210");
  await box.getByLabel("Business").selectOption("daycare");
  await box.getByLabel("Legal entity on the bill").selectOption({ label: ENTITY });
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await box.getByRole("button", { name: "Yes, add it" }).click();
  const row = page.getByRole("row").filter({ hasText: VENDOR });
  await expect(row).toContainText("₹43,210");
  await page.goto("/setup/finance/profit?month=2031-02");
  await expect(page.getByRole("row").filter({ hasText: "Rent" })).toContainText("₹43,210");
  // rent comes off after gross profit and before CM2 (ADR 0306)
  await expect(page.getByRole("row").filter({ hasText: "Gross profit (CM1)" })).not.toContainText("43,210");
  for (const step of ["CM2", "EBITDA", "Profit before tax", "Profit after tax (PAT)"]) await expect(page.getByRole("row").filter({ hasText: step })).toContainText("−₹43,210");
  // the figure opens to the bill behind it (ADR 0307)
  await page.getByRole("link", { name: "Rent", exact: true }).click();
  await expect(page.getByRole("row").filter({ hasText: VENDOR })).toContainText("₹43,210");
  await page.goto("/setup/finance/bills?month=2031-02");
  await row.getByRole("button", { name: /^Repeat next month/ }).click();
  await expect(box.getByLabel("Vendor or landlord")).toHaveValue(VENDOR);
  await expect(box.getByLabel("The month it is a cost of")).toHaveValue("2031-03");
  await box.getByRole("button", { name: "Cancel", exact: true }).click();
  await row.getByRole("button", { name: /^Mark paid/ }).click();
  await box.getByLabel("Bank reference, or cash").fill("UTR 283");
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await box.getByRole("button", { name: "Yes, it is paid" }).click();
  await expect(row).toContainText("UTR 283");
  await expect(row.getByRole("button", { name: /^Mark paid/ })).toHaveCount(0);
});

test("2. a coordinator is refused both pages", async ({ browser }) => {
  const page = await as(browser, TEST_STAFF.email);
  for (const at of ["bills", "profit"]) {
    await page.goto(`/setup/finance/${at}?month=2031-02`);
    await expect(page.getByRole("heading", { level: 1, name: "Not yours to open" })).toBeVisible();
    await expect(page.getByText(VENDOR)).toHaveCount(0);
  }
});

test("3. an owner says how shared rent is split; shares that do not make 100 cannot be saved", async ({ browser }) => {
  const page = await as(browser, OWNER.email);
  await page.goto("/setup/finance");
  await page.locator('[data-split="space"]').click();
  const box = page.getByRole("dialog");
  await box.getByLabel("School (%)").fill("70");
  await expect(box.getByRole("status")).toHaveText("70 of 100");
  await expect(box.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await box.getByLabel("Daycare (%)").fill("30");
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await box.getByRole("button", { name: "Yes, split it so" }).click();
  await expect(page.getByRole("row").filter({ hasText: "Rent and running the campuses" })).toContainText("School 70%, Daycare 30%");
});
