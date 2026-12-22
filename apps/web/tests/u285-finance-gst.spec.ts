/**
 * U285 — GST invoices (ADR 0285; Nimish, 22 Dec 2026: "a fully compliant stuff with all these things as switch on/off - incl. gst").
 * Checks, never layout:
 *   1 an owner says a business's rate and an entity's address, issues the one fee waiting, opens the invoice, and undoes it with a credit note
 *   2 the coordinator is told the page is not theirs, and no invoice is shown
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { FAKE_STAFF } from "./fake-names";
import { sessionFor } from "./inventory-fixtures";
import { aPerson, forgetPerson } from "./rows";
import { TEST_STAFF } from "./global-setup";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const OWNER = { email: "u285-owner@cornerstone.test", name: FAKE_STAFF[4], role: "owner", classes: [], subjects: [] };
const ENTITY = `Made-up Buses ${Date.now()}`;
const LABEL = `Made-up bus ${Date.now()}`;
const GSTIN = "27AAAAA0000A1Z5";
const PREFIX = `Z${String.fromCharCode(65 + (Date.now() % 26))}${String.fromCharCode(65 + (Math.floor(Date.now() / 26) % 26))}`;
let entity = "";
let family = "";
let was: { entity_id: string; gst_taxable: boolean; gst_sac: string | null; gst_rate: string | null } | undefined;

const as = async (browser: Browser, email: string) => {
  const context = await browser.newContext({ baseURL: "http://localhost:3100" });
  await context.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return context.newPage();
};

test.beforeAll(async () => {
  await aPerson(sql, OWNER);
  const [t] = await sql`select id, date_trunc('month', internal.school_day(id, now()))::date::text as month from tenant where slug = 'cornerstone-pune'`;
  const [staff] = await sql`select staff_id as id from pii.staff where email = ${OWNER.email}`;
  [{ id: entity }] = await sql<{ id: string }[]>`insert into pii.legal_entity (tenant_id, name) values (${t.id}, ${ENTITY}) returning id`;
  [was] = await sql<NonNullable<typeof was>[]>`select entity_id, gst_taxable, gst_sac, gst_rate from pii.finance_business where tenant_id = ${t.id} and code = 'transport'`;
  await sql`insert into pii.finance_business (tenant_id, code, entity_id, gst_taxable) values (${t.id}, 'transport', ${entity}, true)
            on conflict (tenant_id, code) do update set gst_taxable = true, gst_sac = null, gst_rate = null`;
  await sql`insert into pii.finance_switch (tenant_id, entity_id, item, is_on, from_month, registration_no, set_by) values (${t.id}, ${entity}, 'gst', true, ${t.month}, ${GSTIN}, ${staff.id})`;
  [{ id: family }] = await sql<{ id: string }[]>`insert into family (tenant_id) values (${t.id}) returning id`;
  const [charge] = await sql`
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, service, label, amount, due_on, service_month, recorded_by)
    select ${t.id}, (select id from fee_plan where tenant_id = ${t.id} order by starts_on limit 1), ${family}, (select id from child where tenant_id = ${t.id} order by id limit 1),
           'service', 'transport', ${LABEL}, 1180, ${t.month}, ${t.month}, 'u285' returning id`;
  await sql`insert into pii.finance_tag (tenant_id, charge_id, business, entity_id) values (${t.id}, ${charge.id}, 'transport', ${entity})`;
});
test.afterAll(async () => {
  // neither an invoice nor a charge is ever deleted: the made-up ones go with their keepers asleep, in the test database only
  await sql.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`delete from pii.finance_invoice where entity_id = ${entity}`;
    await tx`delete from pii.finance_tag where entity_id = ${entity}`;
    await tx`delete from fee_charge where family_id = ${family}`;
    await tx`delete from family where id = ${family}`;
    await tx`delete from pii.finance_switch where entity_id = ${entity}`;
    if (was) await tx`update pii.finance_business set entity_id = ${was.entity_id}, gst_taxable = ${was.gst_taxable}, gst_sac = ${was.gst_sac}, gst_rate = ${was.gst_rate} where code = 'transport'`;
    else await tx`delete from pii.finance_business where code = 'transport'`;
    await tx`delete from pii.legal_entity where id = ${entity}`;
  });
  await forgetPerson(sql, OWNER.email);
  await sql.end();
});

test("1. an owner issues the fee waiting, opens its invoice and undoes it", async ({ browser }) => {
  const page = await as(browser, OWNER.email);
  await page.goto("/setup/finance/gst");
  const box = page.getByRole("dialog");
  const waits = page.getByRole("row").filter({ hasText: LABEL });
  await expect(waits).toContainText("Needs its code and rate");
  await page.locator('[data-gst-business="transport"]').click();
  await box.getByLabel("Service code (SAC)").fill("996411");
  await box.getByLabel("GST rate (%)").fill("18");
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await box.getByLabel("Who gave the code and rate").fill("A made-up accountant");
  await box.getByRole("button", { name: "Yes, save it" }).click();
  await expect(waits).toContainText("Needs the entity's address");
  await page.locator(`[data-gst-entity="${ENTITY}"]`).click();
  await box.getByLabel("Address on the GST certificate").fill("1 Made-up Road, Pune");
  await box.getByLabel(/^Letters its invoice numbers/).fill(PREFIX);
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await box.getByRole("button", { name: "Yes, save it" }).click();
  await expect(waits).toContainText("₹180.00");
  await page.locator(`[data-issue="${ENTITY}"]`).click();
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await box.getByRole("button", { name: "Yes, issue them" }).click();
  const issued = page.getByRole("row").filter({ hasText: `${PREFIX}/` }).first();
  await expect(issued).toContainText("₹1,180.00");
  await issued.getByRole("link").first().click();
  const paper = page.locator("[data-invoice]");
  for (const words of ["TAX INVOICE", GSTIN, "SAC 996411", "₹1,000.00", "₹90.00", "₹1,180.00"]) await expect(paper).toContainText(words);
  await page.goto("/setup/finance/gst");
  await page.locator(`[data-undo^="${PREFIX}/"]`).click();
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await box.getByLabel("Why (printed on the credit note)").fill("A test");
  await box.getByRole("button", { name: "Yes, issue the credit note" }).click();
  await expect(page.getByRole("row").filter({ hasText: "/C0001" }).filter({ hasText: PREFIX })).toBeVisible();
});

test("2. a coordinator is refused the page", async ({ browser }) => {
  const page = await as(browser, TEST_STAFF.email);
  await page.goto("/setup/finance/gst");
  await expect(page.getByRole("heading", { level: 1, name: "Not yours to open" })).toBeVisible();
  await expect(page.getByText(GSTIN)).toHaveCount(0);
});
