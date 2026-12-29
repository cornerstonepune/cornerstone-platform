/**
 * U18 — the staff list and the search (goals/ui4a-staff-and-search.yaml). Nimish, 2026-10-11: "I think we'll have to
 * figure out a simpler login mechanism as well so that the decisions start getting logged in by them." An educator
 * put on the staff list as `engine staff add` puts them — email, name, role, the hash the sign-in checks — signs in
 * with their email and password, and what they decide carries their name. Children finds a child as it is typed,
 * by name or roll, and the name never goes into the address (an address is logged; a name stays in pii).
 *
 * The class is the test's own (tests/rows.ts), made once and kept; the educator is taken off the list after.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aClass, aPerson, forgetPerson } from "./rows";
import { panel, workAt } from "./today-work";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SECTION = "U18-TEST";
const EDUCATOR = { email: "u18-educator@cornerstone.test", name: "U18 Educator", role: "educator", classes: [SECTION] };
const PASSWORD = "u18-a-long-test-password";

test.beforeAll(async () => {
  await aClass(sql, SECTION, "G2", ["Zorawar", "Mehrunissa"]);
});
test.afterAll(async () => {
  await forgetPerson(sql, EDUCATOR.email);
  await sql.end();
});

test("an educator put on the staff list signs in, and a decision carries their name", async ({ browser }) => {
  // on the list as `engine staff add` puts them: the hash is the one the sign-in checks (packages/engine/tests/test_cli.py)
  await aPerson(sql, { ...EDUCATOR, password: PASSWORD });
  const [topic] = await sql<{ name: string; taught: boolean }[]>`select name, taught_in(tenant_id, code, null) as taught from topic where code = 'DIV'`;
  expect(topic.taught, "division waits for an educator's word").toBe(false);

  // no session of the test's own: the educator signs in at the door like anyone
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  try {
    await page.goto("/login");
    await page.getByLabel("School email").fill(EDUCATOR.email.toUpperCase());
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/my-day$/);

    // what they decide carries their name
    await page.goto(workAt("taught", `&subject=NUM&class=${SECTION}`));
    const row = panel(page).locator(`tr[data-kind=taught][data-shows="${topic.name}"]`);
    await row.getByRole("button", { name: "Mark as taught" }).click();
    await expect(page.getByRole("main")).toContainText(`${topic.name} is taught in ${SECTION} now`);
    const [now] = await sql<{ taught: boolean; taught_by: string | null }[]>`
      select bool_and(taught) as taught, min(taught_by) as taught_by from (select sc.tenant_id, sc.label as section, w.key as skill_set_code, (w.value ->> 'taught')::boolean as taught, w.value ->> 'by' as taught_by from school_class sc cross join jsonb_each(sc.taught) w) class_skill where section = ${SECTION} and skill_set_code in (select code from skill where topic_code = 'DIV')`;
    expect(now).toEqual({ taught: true, taught_by: EDUCATOR.name });
  } finally {
    await context.close();
    await sql`update school_class set taught = '{}' where label = ${SECTION}`;
  }
});

// goals/ux10-declutter.yaml: Children had a second "find a child" box beside the bar at the top; the bar's search finds a
// child by name or roll without the name entering an address (s41-subject-class-and-today.spec.ts), so the page has no box of
// its own to find a child. The table's own filter stays (specs/UI-3b/spec.md, Done when 4, approved after that goal was
// retired: "searching a Sr. No. or part of a name narrows the rows"; u72-children.spec.ts test 4): it narrows the rows in
// view, in the filter row, and is the only search in the page. Children is drawn only while the school's voice screens are on
// (`voice.screens_enabled`); switched off it shows one line and no table, so the switch is turned on for this test and put back
// as it was found: with it off, the test would pass on a page that draws nothing.
test("Children has no second box to find a child: the bar at the top finds them", async ({ page }) => {
  const [was] = await sql<{ on: boolean }[]>`select (value)::text = 'true' as on from config where key = 'voice.screens_enabled'`;
  await sql`update config set value = 'true'::jsonb where key = 'voice.screens_enabled'`;
  try {
    await page.goto("/children");
    await expect(page.locator(".b-class").first(), "the page draws its classes (ADR 0320), not the switched-off line").toBeVisible();
    await expect(page.getByRole("search", { name: "Find a child or paper" }).getByRole("combobox")).toBeVisible();
    await expect(page.getByRole("searchbox", { name: "Find a child" })).toHaveCount(0);
    const boxes = page.getByRole("main").getByRole("searchbox");
    await expect(boxes).toHaveCount(1);
    await expect(boxes).toHaveAccessibleName("Search by name or Sr. No.");
    await expect(page.locator("[data-filterbar]").getByRole("searchbox"), "the one search is the table's filter").toHaveCount(1);
  } finally {
    await sql`update config set value = ${was?.on ? sql`'true'::jsonb` : sql`'false'::jsonb`} where key = 'voice.screens_enabled'`;
  }
});
