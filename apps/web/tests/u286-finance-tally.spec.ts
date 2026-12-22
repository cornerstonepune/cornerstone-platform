/**
 * U286 — Tally files (ADR 0288; Nimish, 22 Dec 2026: "ensure the right files are generated", "map income, expenses etc. to the right entities").
 * Checks, never layout:
 *   1 an owner says whose bank takes the fees, gives a ledger the accountant's name, closes the month, and downloads an Excel file that says both
 *   2 the coordinator is told the page is not theirs, and the file is refused
 */
import { inflateRawSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { FAKE_STAFF } from "./fake-names";
import { sessionFor } from "./inventory-fixtures";
import { aPerson, forgetPerson } from "./rows";
import { TEST_STAFF } from "./global-setup";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const OWNER = { email: "u286-owner@cornerstone.test", name: FAKE_STAFF[5], role: "owner", classes: [], subjects: [] };
const ENTITY = `Made-up Kitchens ${Date.now()}`;
const VENDOR = `Made-up & Sons ${Date.now()}`;
let tenant = "";
let entity = "";
let bank: string | null = null;
let month = "";

const as = async (browser: Browser, email: string) => {
  const context = await browser.newContext({ baseURL: "http://localhost:3100" });
  await context.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return context.newPage();
};
/** The text of a workbook's parts, read from the zip itself. */
function parts(zip: Buffer): Record<string, string> {
  const out: Record<string, string> = {};
  for (let at = 0; zip.readUInt32LE(at) === 0x04034b50; ) {
    const [size, name] = [zip.readUInt32LE(at + 18), zip.readUInt16LE(at + 26)];
    const from = at + 30 + name;
    out[zip.toString("utf8", at + 30, from)] = inflateRawSync(zip.subarray(from, from + size)).toString("utf8");
    at = from + size;
  }
  return out;
}

test.beforeAll(async () => {
  await aPerson(sql, OWNER);
  const [t] = await sql`select id, (date_trunc('month', internal.school_day(id, now())) - interval '1 month')::date::text as month from tenant where slug = 'cornerstone-pune'`;
  [tenant, month] = [t.id, t.month];
  const [staff] = await sql`select staff_id as id from pii.staff where email = ${OWNER.email}`;
  bank = (await sql`select id from pii.legal_entity where tenant_id = ${tenant} and takes_fees`)[0]?.id ?? null;
  if (bank) await sql`update pii.legal_entity set takes_fees = false where id = ${bank}`;
  [{ id: entity }] = await sql<{ id: string }[]>`insert into pii.legal_entity (tenant_id, name, books_from) values (${tenant}, ${ENTITY}, ${month}) returning id`;
  await sql`insert into pii.finance_bill (tenant_id, vendor, kind, billed_on, due_on, for_month, amount, business, entity_id, entered_by)
            values (${tenant}, ${VENDOR}, 'Rent', ${month}, ${month}, ${month}, 4321, 'daycare', ${entity}, ${staff.id})`;
  // lines another test left with no legal entity would hold the month open: they are said to be this one's while it runs
  await sql`insert into pii.finance_tag (tenant_id, charge_id, expense_id, business, campus_id, entity_id, why)
            select g.tenant_id, g.charge_id, g.expense_id, g.business, g.campus_id, ${entity}, 'u286'
            from (select distinct on (charge_id, expense_id) * from pii.finance_tag where tenant_id = ${tenant} order by charge_id, expense_id, seq desc) g where g.entity_id is null`;
});
test.afterAll(async () => {
  // a closed file is never deleted: the made-up one goes with its keeper asleep, in the test database only
  await sql.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`delete from pii.finance_file where entity_id = ${entity}`;
    await tx`delete from pii.finance_bill where entity_id = ${entity}`;
    await tx`delete from pii.finance_tag where entity_id = ${entity}`;
    await tx`delete from pii.legal_entity where id = ${entity}`;
    if (bank) await tx`update pii.legal_entity set takes_fees = true where id = ${bank}`;
  });
  await forgetPerson(sql, OWNER.email);
  await sql.end();
});

test("1. an owner closes a month and downloads its file for Tally", async ({ browser }) => {
  const page = await as(browser, OWNER.email);
  await page.goto(`/setup/finance/tally?month=${month.slice(0, 7)}`);
  const box = page.getByRole("dialog");
  const mine = page.getByRole("region", { name: ENTITY, exact: true });
  await expect(mine).toContainText("Choose whose bank account takes the fees");
  await page.locator("[data-fees-bank]").click();
  await box.getByLabel("Legal entity").selectOption({ label: ENTITY });
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await box.getByRole("button", { name: "Yes, save it" }).click();
  await expect(mine.getByRole("row").filter({ hasText: VENDOR })).toContainText("₹4,321.00");
  await mine.locator('[data-ledger="Rent"]').click();
  await box.getByLabel(/accountant's name/).fill("Rent A/c");
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await box.getByRole("button", { name: "Yes, save it" }).click();
  await expect(mine.getByRole("row").filter({ hasText: "as Rent A/c" })).toBeVisible();
  await page.locator(`[data-close="${ENTITY}"]`).click();
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await box.getByRole("button", { name: "Yes, close it" }).click();
  await expect(mine).toContainText("Closed ");
  const [download] = await Promise.all([page.waitForEvent("download"), mine.getByRole("link", { name: /^Download for Tally/ }).click()]);
  expect(download.suggestedFilename()).toMatch(/^Tally-.*\.xlsx$/);
  const file = parts(readFileSync(await download.path()));
  expect(file["xl/workbook.xml"]).toContain('name="Accounting Voucher"');
  for (const words of ["Voucher Type Name", "Rent A/c", VENDOR.replace("&", "&amp;"), "<v>4321</v>", "Daycare"]) expect(file["xl/worksheets/sheet1.xml"]).toContain(words);
  expect(file["xl/worksheets/sheet2.xml"]).toContain("Sundry Creditors");
  expect(file["xl/worksheets/sheet2.xml"]).not.toContain("Rent");
});

test("2. a coordinator is refused the page and the file", async ({ browser }) => {
  const page = await as(browser, TEST_STAFF.email);
  await page.goto("/setup/finance/tally");
  await expect(page.getByRole("heading", { level: 1, name: "Not yours to open" })).toBeVisible();
  const got = await page.request.get(`/setup/finance/tally/file?month=${month.slice(0, 7)}&entity=${entity}`);
  expect(got.status()).toBe(403);
});
