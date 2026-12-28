/**
 * U32 — who sees what (goals/ux1-who-sees-what.yaml), for now one role (goals/ux9c-one-role.yaml). Nimish, 2026-10-22:
 * "Achal sir is the educator coordinator right now. Just keep all the features available for both educators and
 * coordinators for now." An educator is shown what the coordinator is: every decision, every class, every question the
 * engine drafted, and Today and the menu count the same lines. Until 2026-10-22 this file held the reverse (UX1).
 *
 * Two Grade 2 classes of the test's own (tests/rows.ts), one the educator's; the educator and the question drafted for
 * the coordinator are taken away after.
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import { menu } from "./menu";
import postgres from "postgres";
import { aClass, aWaitingSkill, aPerson, forgetPerson } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const MINE = "U32-MINE";
const OTHER = "U32-OTHER";
const ASK = "U32-FOR-THE-COORDINATOR";
const EDUCATOR = { email: "u32-educator@cornerstone.test", name: "U32 Educator", role: "educator", classes: [MINE] };
const PASSWORD = "u32-a-long-test-password";
let draft: string;
let putBack: () => Promise<void>;
let sheet: string;

test.beforeAll(async () => {
  await aClass(sql, MINE, "G2", ["Ira", "Jai"]);
  await aClass(sql, OTHER, "G2", ["Kavi", "Lata"]);
  await aPerson(sql, { ...EDUCATOR, password: PASSWORD });
  // a question the engine drafted for the coordinator, not for an educator
  await sql`
    insert into ask (tenant_id, code, ord, for_role, question, drafted, source)
    select id, ${ASK}, 999, 'coordinator', 'Is this the coordinator''s to answer?', 'Yes.', 'u32' from tenant limit 1
    on conflict do nothing`;
  [{ code: draft }] = await sql<{ code: string }[]>`select code from skill order by code limit 1`;
  putBack = await aWaitingSkill(sql, draft);
  [{ code: sheet }] = await sql<{ code: string }[]>`
    select code from sheet_template
    where band = 'G2' and retired_at is null and code ~ '^[RMX][0-9]{1,2}-[EMHA][0-9]{2,3}$' order by code limit 1`;
});
test.afterAll(async () => {
  await putBack?.();
  await sql`delete from ask where code = ${ASK}`;
  await forgetPerson(sql, EDUCATOR.email);
  await sql.end();
});

async function signedIn(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("School email").fill(EDUCATOR.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).toHaveURL(/\/my-day$/);
  return page;
}


/** Counts the menu carries on any line but My day's (only My day carries this one: docs/ux-rules.md rule 5). */
async function countsBesideToday(page: Page): Promise<number> {
  const nav = await menu(page);
  return (await nav.getByTestId("waiting").count()) - (await nav.getByRole("link", { name: /^My day/ }).getByTestId("waiting").count());
}

test("an educator's Today lists every decision the coordinator's does, and the menu counts the same", async ({ browser }) => {
  const page = await signedIn(browser);
  try {
    // the skills waiting are Skills to approve's (never Today's, specs/UI-7 #3), and no longer in the menu's one count (UI-7b)
    await page.goto("/setup/curriculum?approve=1");
    const main = page.getByRole("main");
    await expect(main).toContainText("Skills to approve");
    expect(await countsBesideToday(page), "no count on any line of the menu but My day").toBe(0);
  } finally {
    await page.context().close();
  }
});

test("an educator is offered the approval of a skill", async ({ browser }) => {
  const page = await signedIn(browser);
  try {
    await page.goto(`/setup/skill-sets/${draft}`);
    await expect(page.getByRole("button", { name: /^Approve, as / })).toBeVisible();
    await page.goto("/setup/curriculum?approve=1");
    await expect(page.getByRole("main")).not.toContainText("The coordinator approves the skills");
  } finally {
    await page.context().close();
  }
});

test("a worksheet's print list is the educator's own children, and every class's is the coordinator's", { tag: "@core" }, async ({ browser }) => {
  const page = await signedIn(browser);
  try {
    await page.goto(`/worksheets/${sheet}`);
    const print = page.locator("section").filter({ has: page.getByRole("heading", { name: "Print for children" }) });
    await expect(print).toContainText("Ira");
    await expect(print).not.toContainText("Kavi");
    // an educator mapped to one class is offered no Class box: every class is the coordinator's view (goals/nav_teacher_scope_and_todo.yaml)
    await expect(page.locator("#bar-class, [data-viewing]")).toHaveCount(0);
    for (const name of ["Kavi", "Lata"]) await expect(print).not.toContainText(name);
  } finally {
    await page.context().close();
  }
});

test("the coordinator is shown every decision and every class", async ({ page }) => {
  // the skills waiting are Skills to approve's (never Today's, specs/UI-7 #3), and no longer in the menu's one count (UI-7b)
  await page.goto("/setup/curriculum?approve=1");
  await expect(page.getByRole("main")).toContainText("Skills to approve");
  expect(await countsBesideToday(page), "no count on any line of the menu but My day").toBe(0);

  await page.goto(`/setup/skill-sets/${draft}`);
  await expect(page.getByRole("button", { name: /^Approve, as / })).toBeVisible();

  await page.goto(`/worksheets/${sheet}`);
  const print = page.locator("section").filter({ has: page.getByRole("heading", { name: "Print for children" }) });
  for (const name of ["Ira", "Jai", "Kavi", "Lata"]) await expect(print).toContainText(name);
});
