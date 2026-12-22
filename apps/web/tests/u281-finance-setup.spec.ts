/**
 * U281 — the founders' finance setup (ADR 0281; Nimish, 22 Dec 2026: "all these things as switch on/off", "have the entity also as a choice",
 * "only available for founders"). Checks, never layout:
 *   1 an owner opens it from School setup, adds an entity (every switch off), turns PF on for it with its number, and the page and the log say so;
 *     without its number a switch cannot be saved
 *   2 the owner moves Daycare to the entity, which the window refuses without a why
 *   3 the coordinator, given the right itself, is told it is not theirs; nothing of it is shown
 * Its own owner and entity, made up; what it wrote is taken out after.
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { FAKE_STAFF } from "./fake-names";
import { sessionFor } from "./inventory-fixtures";
import { aPerson, forgetPerson } from "./rows";
import { TEST_STAFF } from "./global-setup";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const OWNER = { email: "u281-owner@cornerstone.test", name: FAKE_STAFF[4], role: "owner", classes: [], subjects: [] };
const ENTITY = "U281 Made Up Private Limited";
let coordinatorHad: string[] = [];

const as = async (browser: Browser, email: string) => {
  const context = await browser.newContext({ baseURL: "http://localhost:3100" });
  await context.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return context.newPage();
};

const clear = () =>
  sql.begin(async (tx) => {
    // a switch's history is never removed by a person: the test takes its own out past the guard
    await tx`set local session_replication_role = replica`;
    await tx`delete from pii.finance_switch where entity_id in (select id from pii.legal_entity where name = ${ENTITY})`;
    await tx`delete from pii.finance_business where entity_id in (select id from pii.legal_entity where name = ${ENTITY})`;
    await tx`delete from change_log where table_name in ('legal_entity', 'finance_business', 'finance_switch') and (after::text like ${`%${ENTITY}%`} or after ->> 'entity_id' in (select id::text from pii.legal_entity where name = ${ENTITY}))`;
    await tx`delete from pii.legal_entity where name = ${ENTITY}`;
  });

test.beforeAll(async () => {
  await clear();
  await aPerson(sql, OWNER);
  [{ rights: coordinatorHad }] = await sql<{ rights: string[] }[]>`select rights from role where code = 'coordinator'`;
});
test.afterAll(async () => {
  await clear();
  await sql`update role set rights = ${coordinatorHad}::text[] where code = 'coordinator'`;
  await forgetPerson(sql, OWNER.email);
  await sql.end();
});

test("1. an owner adds an entity and turns PF on for it with its number", async ({ browser }) => {
  const page = await as(browser, OWNER.email);
  await page.goto("/setup");
  await page.getByRole("link", { name: "Open Finance setup" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Finance setup" })).toBeVisible();
  await page.getByRole("button", { name: "Add an entity" }).click();
  await page.getByLabel("Full legal name").fill(ENTITY);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("button", { name: "Yes, add it" }).click();
  const pf = page.locator(`[data-state="pf:${ENTITY}"]`);
  await expect(pf).toContainText(/off/i);
  await pf.getByRole("button", { name: /Turn on/ }).click();
  const box = page.getByRole("dialog");
  await expect(box.getByRole("button", { name: "Save", exact: true })).toBeDisabled(); // no number yet
  await box.getByLabel("PF establishment code").fill("PUPUN0000281000");
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await box.getByRole("button", { name: "Yes, turn it on" }).click();
  await expect(pf).toContainText(/on/i);
  await expect(pf).toContainText("PUPUN0000281000");
  await expect(page.locator(`[data-state="esi:${ENTITY}"]`)).toContainText(/off/i);
  await expect(page.getByRole("region", { name: "Changes" })).toContainText(`Provident fund (PF) on from`);
  const [row] = await sql<{ on: boolean; who: string }[]>`
    select f.is_on as on, p.email as who from pii.finance_switch f join pii.legal_entity e on e.id = f.entity_id join pii.staff p on p.staff_id = f.set_by where e.name = ${ENTITY}`;
  expect(row).toEqual({ on: true, who: OWNER.email });
});

test("2. a business moves to an entity only with its why", async ({ browser }) => {
  const page = await as(browser, OWNER.email);
  await page.goto("/setup/finance");
  await page.locator('[data-business="daycare"]').click();
  const box = page.getByRole("dialog");
  await box.getByLabel("Legal entity").selectOption({ label: ENTITY });
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await expect(box.getByRole("button", { name: "Yes, change it" })).toBeDisabled();
  await box.getByLabel(/^Why/).fill("Parents pay its bank account");
  await box.getByRole("button", { name: "Yes, change it" }).click();
  await expect(page.getByRole("region", { name: "Changes" })).toContainText(`Daycare: ${ENTITY}, not taxable`);
  await expect(page.getByRole("region", { name: "Changes" })).toContainText("Parents pay its bank account");
});

test("3. a coordinator is refused, even holding the right", async ({ browser }) => {
  const page = await as(browser, TEST_STAFF.email);
  const refused = async () => {
    await page.goto("/setup/finance");
    await expect(page.getByRole("heading", { level: 1, name: "Not yours to open" })).toBeVisible();
    await expect(page.getByText(ENTITY)).toHaveCount(0);
  };
  await refused();
  await sql`update role set rights = array_append(rights, 'finance') where code = 'coordinator'`;
  await refused();
});
