/**
 * U311 — the balance sheet (ADR 0311; Nimish, 29 Dec 2026: "generates P&L, balance sheets"). Checks, never layout:
 *   1 a founder types a company's opening balances: refused while they do not balance, then the sheet shows them
 *   2 depreciation is added, comes off the assets and out of the profit, and is taken back
 *   3 the Excel file holds both reports; a coordinator is refused the page and the file
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { readWorkbook } from "../lib/xlsx";
import { inventoryRows, sessionFor } from "./inventory-fixtures";
import { anOwner } from "./owner";
import { forgetPerson } from "./rows";
import { TEST_STAFF } from "./global-setup";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const TAG = `U311${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
const ENTITY = `Made-up Sheet Trust ${TAG}`;
let now = "";
let before = "";
const row = (page: Page, region: string, words: string) => page.getByRole("region", { name: region, exact: true }).getByRole("row").filter({ hasText: words });

test.beforeAll(async () => {
  await inventoryRows(sql);
  await sql`insert into pii.legal_entity (tenant_id, name) select id, ${ENTITY} from tenant where slug = 'cornerstone-pune'`;
  const [m] = await sql`select to_char(d, 'YYYY-MM') as now, to_char(d - interval '1 month', 'YYYY-MM') as before from (select date_trunc('month', now() at time zone 'Asia/Kolkata') as d) x`;
  now = m.now;
  before = m.before;
});
test.afterAll(async () => {
  // the journal is never deleted: the made-up rows go with its keeper asleep, in the test database only
  await sql.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`delete from pii.finance_journal where entity_id in (select id from pii.legal_entity where name = ${ENTITY})`;
    await tx`delete from pii.legal_entity where name = ${ENTITY}`;
  });
  await forgetPerson(sql, `owner-${TAG.toLowerCase()}@cornerstone.test`);
  await sql.end();
});

test("1. opening balances must balance, then they are the first sheet", async ({ browser }) => {
  const { page } = await anOwner(sql, browser, TAG);
  await page.goto(`/setup/finance/profit?month=${before}`);
  await page.getByRole("link", { name: "Balance sheet" }).click();
  await row(page, "Companies", ENTITY).getByRole("button", { name: /^Opening balances/ }).click();
  const box = page.getByRole("dialog");
  await box.getByLabel("The books start in").selectOption(now);
  await box.getByLabel("Money in the bank").fill("1,00,000");
  await box.getByLabel("Furniture, computers and equipment").fill("50000");
  await box.getByLabel("Bills to pay").fill("30000");
  await expect(box.getByRole("status")).toContainText("₹1,20,000 apart");
  await expect(box.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await box.getByLabel("Put in by the owners").fill("120000");
  await expect(box.getByRole("status")).toContainText("It balances at ₹1,50,000");
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await box.getByRole("button", { name: "Yes, save them" }).click();
  await expect(row(page, "Balance sheet", "What we own")).toContainText("₹1,50,000");
  await expect(row(page, "Balance sheet", "Bills to pay")).toContainText("₹30,000");
  await expect(row(page, "Balance sheet", "Owners' money")).toContainText("₹1,20,000");
});

test("2. depreciation comes off the assets and the profit, and can be taken back", async ({ browser }) => {
  const { page } = await anOwner(sql, browser, TAG);
  await page.goto(`/setup/finance/profit?view=sheet&month=${now}`);
  const box = page.getByRole("dialog");
  await page.getByRole("button", { name: "Add an entry" }).click();
  await box.getByLabel("Company").selectOption({ label: ENTITY });
  await box.getByLabel("What it is").selectOption({ label: "Depreciation" });
  await box.getByLabel(/^Amount/).fill("5000");
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await box.getByRole("button", { name: "Yes, add it" }).click();
  const entry = row(page, "Accountant's entries", ENTITY);
  await expect(entry).toContainText("₹5,000");
  await expect(row(page, "Balance sheet", "Furniture, computers and equipment")).toContainText("₹45,000");
  const entity = (await sql`select id from pii.legal_entity where name = ${ENTITY}`)[0].id;
  await page.goto(`/setup/finance/profit?month=${now}&entity=${entity}`);
  await expect(page.getByRole("row").filter({ hasText: "Depreciation" }).first()).toContainText("₹5,000");

  await page.goto(`/setup/finance/profit?view=sheet&month=${now}`);
  await entry.getByRole("button", { name: /^Take back/ }).click();
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await box.getByLabel("Why").fill("a test");
  await box.getByRole("button", { name: "Yes, take it back" }).click();
  await expect(entry).toHaveCount(0);
  await expect(row(page, "Balance sheet", "Furniture, computers and equipment")).toContainText("₹50,000");
});

test("3. both reports are in the Excel file, and only for a founder", async ({ browser }) => {
  const { page, context } = await anOwner(sql, browser, TAG);
  await page.goto(`/setup/finance/profit?view=sheet&month=${now}`);
  // a tall window opened from a phone's table card shows its fields: they once lay outside it
  await page.setViewportSize({ width: 390, height: 844 });
  await row(page, "Companies", ENTITY).getByRole("button", { name: /^Change balances/ }).click();
  await expect(page.getByRole("dialog").getByLabel("The books start in")).toBeInViewport();
  await page.keyboard.press("Escape");
  const got = await context.request.get((await page.getByRole("link", { name: "Download both (Excel)" }).getAttribute("href"))!);
  const book = readWorkbook(await got.body());
  expect(book.map((s) => s.name)).toEqual(["Profit and loss", "Balance sheet"]);
  expect(book[1].rows[0]).toContain(ENTITY);

  const office = await browser.newContext({ baseURL: "http://localhost:3100" });
  await office.addCookies([{ name: "cs_staff", value: sessionFor(TEST_STAFF.email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  expect((await office.request.get(`/setup/finance/profit/file?month=${now}`)).status()).toBe(403);
  const theirs = await office.newPage();
  await theirs.goto(`/setup/finance/profit?view=sheet&month=${now}`);
  await expect(theirs.getByText(ENTITY)).toHaveCount(0);
});
