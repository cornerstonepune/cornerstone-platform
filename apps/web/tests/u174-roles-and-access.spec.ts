/**
 * U174 — Roles and access (ADR 0174, Nimish 8 Dec 2026: "a simple select/unselect of what a role can see/do and then a person can have multiple
 * roles"). Drawing: design/wireframes/SO-roles.html. School setup → Roles and access (/setup/roles): tabs Roles | People | Grid | Changes. A role's
 * rights are switches (role="switch", one per right of config access.rights, `data-right="<code>"`); whose records it reads are four choices of
 * Whole school / Their classes / None; Save writes through `role_save`, a sensitive right asks why. The menu and each page read the person's rights.
 * Checks only what the page says and does for each role, never layout (CLAUDE.md §4).
 */
import { createHmac } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import postgres from "postgres";
import { aClass, aPerson } from "./rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const CLASS = "U174-CLASS";
const EDUCATOR = { email: "u174-educator@cornerstone.test", name: "Roles Educator", role: "educator", classes: [CLASS], subjects: [] as string[] };
const OFFICE = { email: "u174-office@cornerstone.test", name: "Roles Office", role: "office", classes: [] as string[], subjects: [] as string[] };
const rail = (page: Page) => page.locator("nav[data-rail]");
const right = (page: Page, code: string) => page.locator(`[role="switch"][data-right="${code}"]`);

async function officeRights(): Promise<string[]> {
  const [r] = await sql<{ rights: string[] }[]>`select rights from role where code = 'office' and tenant_id = (select id from tenant order by created_at limit 1)`;
  return r.rights;
}

test.beforeAll(async () => {
  await aClass(sql, CLASS, "G2", ["Ira"]);
  await aPerson(sql, EDUCATOR);
  const { id } = await aPerson(sql, OFFICE);
  // the office person holds the Office role by a grant, as Staff and classes gives it
  await sql`insert into staff_role_grant (tenant_id, staff_id, role_code, valid_from, granted_by)
            select tenant_id, id, 'office', current_date - 1, 'u174' from staff s
            where s.id = ${id} and not exists (select from staff_role_grant g where g.staff_id = s.id and g.role_code = 'office' and g.valid_to is null)`;
});
test.afterAll(async () => {
  await sql.end();
});

/** Signed in as the site signs one in (tests/u60-ui-wave-1-flow.spec.ts). */
async function as(browser: Browser, email: string) {
  const body = `${Buffer.from(email).toString("base64url")}.${Date.now() + 3_600_000}`;
  const mac = createHmac("sha256", process.env.E2E_AUTH_SECRET!).update(body).digest("hex");
  const context = await browser.newContext({ baseURL: "http://localhost:3100", viewport: { width: 1440, height: 900 } });
  await context.addCookies([{ name: "cs_staff", value: `${body}.${mac}`, domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return { context, page: await context.newPage() };
}

test("1. the coordinator opens Roles and access from School setup and sees every role with its people", async ({ page }) => {
  await page.goto("/setup");
  await page.getByRole("link", { name: "Roles and access" }).first().click();
  await expect(page).toHaveURL(/\/setup\/roles/);
  await expect(page.getByRole("heading", { name: "Roles and access", level: 1 })).toBeVisible();
  for (const name of ["Coordinator", "Office", "Class educator"]) await expect(page.getByRole("link", { name: new RegExp(`^${name}`) }).first()).toBeVisible();
  await page.getByRole("link", { name: /^Office/ }).first().click();
  await expect(right(page, "fees")).toHaveAttribute("aria-checked", "true");
  await expect(right(page, "assessments")).toHaveAttribute("aria-checked", "false");
  await expect(page.getByText(OFFICE.name)).toBeVisible();
});

test("2. a switch saved changes the menu of everyone holding the role, and the change is kept with who and why", async ({ page, browser }) => {
  const before = await officeRights();
  try {
    await page.goto("/setup/roles?role=office");
    await right(page, "receipts").click();
    await expect(right(page, "receipts")).toHaveAttribute("aria-checked", "false");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(/saved/i)).toBeVisible();
    expect(await officeRights()).not.toContain("receipts");
    const { context, page: office } = await as(browser, OFFICE.email);
    await office.goto("/fees");
    await expect(rail(office).getByRole("link", { name: "Money" })).toBeVisible();
    await expect(rail(office).getByRole("link", { name: "Receipts" })).toHaveCount(0);
    await context.close();
    await page.goto("/setup/roles?tab=changes");
    await expect(page.getByRole("row", { name: /Office.*Receipts/ }).first()).toBeVisible();
  } finally {
    await sql`update role set rights = ${before}::text[] where code = 'office'`;
  }
});

test("3. turning on a sensitive right asks why before it saves", async ({ page }) => {
  const before = await officeRights();
  try {
    await page.goto("/setup/roles?role=office");
    await right(page, "tickets").click();
    await page.getByRole("button", { name: "Save" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Allow" }).click();
    await expect(dialog.getByText(/says why|why/i).first()).toBeVisible();
    expect(await officeRights()).not.toContain("tickets");
    await dialog.getByRole("textbox").fill("Karthik answers parents' fee questions");
    await dialog.getByRole("button", { name: "Allow" }).click();
    await expect(page.getByText(/saved/i)).toBeVisible();
    expect(await officeRights()).toContain("tickets");
  } finally {
    await sql`update role set rights = ${before}::text[] where code = 'office'`;
  }
});

test("4. an educator has no School setup and is refused Roles and access", async ({ browser }) => {
  const { context, page } = await as(browser, EDUCATOR.email);
  await page.goto("/my-day");
  await expect(rail(page).getByRole("link", { name: "School setup" })).toHaveCount(0);
  await page.goto("/setup/roles");
  await expect(page.getByText(/not yours|can't open|cannot open/i).first()).toBeVisible();
  await expect(page.locator('[role="switch"][data-right]')).toHaveCount(0);
  await context.close();
});

test("5. the office sees the Office lines and no teaching, and a teaching page refuses them", async ({ browser }) => {
  const { context, page } = await as(browser, OFFICE.email);
  await page.goto("/fees");
  const nav = rail(page);
  // Receipts are Money's own page (ADR 0216, ADR 0293); Notices is a tab of Messages (ADR 0266); the staff list is School setup's (ADR 0321)
  for (const name of ["Money", "Daycare, clubs, bus", "Families", "Messages", "School setup"]) await expect(nav.getByRole("link", { name })).toBeVisible();
  for (const name of ["Staff", "Receipts", "Notices"]) await expect(nav.getByRole("link", { name })).toHaveCount(0);
  for (const name of ["Assessments", "Curriculum", "Timetable"]) await expect(nav.getByRole("link", { name })).toHaveCount(0);
  await page.goto("/children/assessments");
  await expect(page.getByText(/not yours|can't open|cannot open/i).first()).toBeVisible();
  await context.close();
});

test("6. People lists each person with every role they hold; Grid shows each role's rights", async ({ page }) => {
  await page.goto("/setup/roles?tab=people");
  const row = page.getByRole("row", { name: new RegExp(OFFICE.name) });
  await expect(row.getByText("Office")).toBeVisible();
  await page.goto("/setup/roles?tab=grid");
  const fees = page.getByRole("row", { name: /^Fees/ });
  await expect(fees.locator('[data-role="office"] [aria-checked="true"], [data-role="office"][aria-checked="true"]')).toHaveCount(1);
  await expect(fees.locator('[data-role="class_teacher"] [aria-checked="false"], [data-role="class_teacher"][aria-checked="false"]')).toHaveCount(1);
});
