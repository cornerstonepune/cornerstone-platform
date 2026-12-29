/**
 * U77 (UI-5) — Staff and classes and Classes and children as their wireframes draw them (docs/frontend/wireframes/{staff,classes}.html).
 * One test for each thing the wireframes show that the first builds did not:
 *   1 Staff: each role group's heading says how many people it holds
 *   2 Staff: "Last changes to classes and roles" lists the latest gives and ends, newest first, with who did it
 *   3 Classes: each class has the link to its own page; a class's children are in two groups, moved in this year first
 * Rows are the test's own (two classes with a random label, a person, children named from tests/fake-names.ts), made once per run.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import built from "../design-system/built.json";
import { ENGINE_PORT } from "../playwright.config";
import { FAKE_CHILDREN } from "./fake-names";
import { inventoryRows } from "./inventory-fixtures";
import { aClass, aPerson, forgetPerson } from "./rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const tag = Math.random().toString(36).slice(2, 5).toUpperCase();
const FROM = `U77${tag}A`;
const TO = `U77${tag}B`;
const KIDS = FAKE_CHILDREN.slice(0, 3) as unknown as string[];
const MOVER = KIDS[0];
const PERSON = { email: `u77-${tag.toLowerCase()}@cornerstone.test`, name: "Changes Person", role: "educator", classes: [] as string[] };
const COORDINATOR = "e2e@cornerstone.test"; // the person the run signs in as (global-setup)
let person = "";
let fromId = "";
let toId = "";

const engine = async (path: string, body: Record<string, unknown>) => {
  const res = await fetch(`http://127.0.0.1:${ENGINE_PORT}${path}`, { method: "POST", headers: { "content-type": "application/json", "X-Engine-Key": process.env.E2E_ENGINE_KEY! }, body: JSON.stringify({ actor: COORDINATOR, ...body }) });
  expect(res.ok, `${path}: ${await res.clone().text()}`).toBe(true);
  return (await res.json()) as Record<string, string>;
};

test.beforeAll(async () => {
  await inventoryRows(sql);
  await aClass(sql, FROM, "K2", KIDS);
  await aClass(sql, TO, "K2", FAKE_CHILDREN.slice(5, 7) as unknown as string[]);
  person = (await aPerson(sql, PERSON)).id;
  [{ id: fromId }] = await sql<{ id: string }[]>`select id from school_class where label = ${FROM} order by created_at limit 1`;
  [{ id: toId }] = await sql<{ id: string }[]>`select id from school_class where label = ${TO} order by created_at limit 1`;
});
test.afterAll(async () => {
  // ended on the school's day, never the server's UTC `current_date`: between midnight and 05:30 at school that is the day before a grant
  // given "from today" begins, and the end broke valid_to >= valid_from (main's run 43094652851, u74 test 9 the same)
  const [{ day }] = await sql<{ day: string }[]>`select (now() at time zone (select value #>> '{}' from config where key = 'school.time_zone'))::date::text as day`;
  await sql`update staff_role_grant set valid_to = greatest(valid_from, ${day}::date) where staff_id = ${person}::uuid and (valid_to is null or valid_to > ${day}::date)`;
  await forgetPerson(sql, PERSON.email);
  await sql.end();
});

// The role groups became filter tags with counts over ONE staff table (Nimish, 10 Dec 2026; UX batch B6, ADR 0213 amendment)
test("1. each role of Staff says how many people it holds, and picking it shows those people", async ({ page }) => {
  await page.goto("/setup/staff", { waitUntil: "networkidle" });
  const rows = page.getByRole("table", { name: "Staff" }).locator("tbody tr");
  // more roles than a row of tags holds are one dropdown, each role with its count (ADR 0295)
  const roles = page.locator("[data-filterbar] select[name=role]");
  await expect(roles).toBeVisible();
  const said = (words: string) => Number(/(\d+)$/.exec(words.trim())![1]);
  const options = await roles.locator("option").evaluateAll((all) => all.map((o) => ({ value: (o as HTMLOptionElement).value, words: o.textContent ?? "" })));
  const each = options.filter((o) => o.value);
  expect(each.length, "at least one role").toBeGreaterThan(0);
  await expect(rows).toHaveCount(said(options.find((o) => !o.value)!.words));
  const first = said(each[0].words);
  expect(first, "a role counts the people it holds").toBeGreaterThan(0);
  await roles.selectOption(each[0].value);
  await expect(page).toHaveURL(/[?&]role=/);
  await expect(rows).toHaveCount(first);
});

test("2. “Last changes to classes and roles” lists the latest give and end, newest first, with who did it", async ({ page }) => {
  const given = await engine("/staff/grants/give", { staff_id: person, role: "assistant", class_label: TO });
  await engine("/staff/grants/end", { grant_id: given.grant_id });
  // one list a view: the grant changes are one link from the staff list (UX batch B6), a table of their own
  await page.goto("/setup/staff", { waitUntil: "networkidle" });
  await page.locator("[data-grant-changes]").click();
  await expect(page).toHaveURL(/[?&]changes=1/);
  const list = page.getByRole("table", { name: "Last changes to classes and roles" }).locator("tbody tr");
  await expect(list.first()).toContainText(`${PERSON.name}: Assistant, ${TO}, every subject, ended`);
  await expect(list.first()).toContainText("Ended by");
  await expect(list.nth(1)).toContainText(`${PERSON.name}: Assistant, ${TO}, every subject, from`);
  await expect(list.nth(1)).toContainText("Added by");
  expect(await page.url()).not.toContain(PERSON.name.split(" ")[0]);
});

test("3. each class has the link to its own page, and its children are in two groups, moved in this year first", async ({ page }) => {
  await page.goto(`/setup/classes?open=class:${fromId}`, { waitUntil: "networkidle" });
  // the class's own link is the panel's (page charter Part C: the class opens on the right)
  const row = page.locator("[data-block=DetailPanel]");
  // the link is drawn once the picture screen is built (no dead link: lib/built.ts), and then it is that class's own
  if ((built.screens as Record<string, { built: boolean }>).picture?.built) await expect(row.getByRole("link", { name: "Open the class" })).toHaveAttribute("href", new RegExp(`^/children/${fromId}`));
  else await expect(row.getByRole("link", { name: "Open the class" })).toHaveCount(0);
  await page.getByRole("button", { name: `Move 1 ${MOVER}` }).click();
  await page.getByLabel("To class").selectOption(TO);
  await page.getByLabel("Sr. No. there").fill("9");
  await page.getByRole("button", { name: "Save the move" }).click();
  await page.waitForURL(/moved=1/);
  await page.goto(`/setup/classes?open=class:${toId}`, { waitUntil: "networkidle" });
  const heads = await page.locator("[data-block=DetailPanel] [data-tab-body=children] h3").allInnerTexts();
  expect(heads.map((h) => h.replace(/\s+/g, " ").trim())).toEqual(["Moved in this year 1", "Here since the year began 2"]);
  await expect(page.getByRole("table", { name: `${TO} children · Moved in this year` })).toContainText(MOVER);
  await expect(page.getByRole("table", { name: `${TO} children · Here since the year began` })).not.toContainText(MOVER);
});
