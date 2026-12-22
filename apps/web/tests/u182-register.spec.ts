/**
 * U182 — SO-register, /children/register (ADR 0166, ticket #1174). Never layout. The checks:
 *   1 the educator, on a phone, sees their class: a child whose parent sent an absence for today starts on Away with the
 *     parent's words; the save bar counts as the choices change; "Save register" writes every child's mark in their name
 *   2 the office sees a child marked away with no word from a parent under "Away, and no parent has told us", with a
 *     WhatsApp link to the mother (the site sends nothing); the told child is not there; the class reads "taken"
 *   3 an educator asking for a class that is not theirs sees nothing of it (@core)
 * The class is the run's own (made fresh, so a rerun on the same day starts with no register), taught by the inventory
 * educator for the run only; its children are the fake names. Two made-up families: the told child's and the silent one's.
 * Marks are never deleted (the table is append-only); the run's class is left behind with its children made inactive.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { FAKE_CHILDREN } from "./fake-names";
import { EDUCATOR, inventoryRows, OTHER, SECTION, signedInAs, type Rows } from "./inventory-fixtures";
import { aRequest } from "./parent-desk-rows";
import { aClass, teaches } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U182${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const CLASS = `R${TAG.slice(4)}`;
const NAMES = FAKE_CHILDREN.slice(0, 5) as unknown as string[];
const TOLD = NAMES[3];
const SILENT = NAMES[4];
const WORDS = `Fever, resting at home ${TAG}`;
let rows: Rows;
let kids: Record<string, string>;
let classId: string;
let otherId: string;
let today: string;
const families: string[] = [];
let silentPhone: string;

/** A made-up family for one child: the mother (with a made-up number "90……02") and the child → the mother's parent id. */
async function aFamilyFor(child: string, first: string, phone: string): Promise<string> {
  const [{ t }] = await sql<{ t: string }[]>`select tenant_id as t from child where id = ${child}`;
  const [{ id: family }] = await sql<{ id: string }[]>`insert into family (tenant_id) values (${t}) returning id`;
  families.push(family);
  const [{ id: parent }] = await sql<{ id: string }[]>`insert into parent (tenant_id, family_id, relation) values (${t}, ${family}, 'Mother') returning id`;
  await sql`insert into pii.parent (tenant_id, parent_id, first_name, last_name, phone) values (${t}, ${parent}, ${first}, 'Testfamily', ${phone})`;
  await sql`insert into family_child (child_id, tenant_id, family_id) values (${child}, ${t}, ${family})`;
  return parent;
}

test.beforeAll(async () => {
  rows = await inventoryRows(sql);
  kids = await aClass(sql, CLASS, "G2", NAMES);
  [{ id: classId }] = await sql<{ id: string }[]>`select id from school_class where label = ${CLASS} order by created_at desc limit 1`;
  [{ id: otherId }] = await sql<{ id: string }[]>`select id from school_class where label = ${OTHER} order by created_at limit 1`;
  await teaches(sql, EDUCATOR.email, [SECTION, CLASS]);
  [{ today }] = await sql<{ today: string }[]>`select internal.school_day(tenant_id, now())::text as today from school_class where id = ${classId}`;
  const n = () => String(Math.floor(Math.random() * 1e6)).padStart(6, "0");
  const toldMother = await aFamilyFor(kids[TOLD], `Esha${TAG}`, `90${n()}02`);
  silentPhone = `90${n()}02`;
  await aFamilyFor(kids[SILENT], `Farah${TAG}`, silentPhone);
  await aRequest(sql, toldMother, "absence", WORDS, kids[TOLD], today, today);
});
test.afterAll(async () => {
  await teaches(sql, EDUCATOR.email, [SECTION]);
  await sql`delete from pii.parent_request where family_id in ${sql(families)}`;
  await sql`delete from family_child where family_id in ${sql(families)}`;
  await sql`delete from parent where family_id in ${sql(families)}`;
  await sql`delete from family where id in ${sql(families)}`;
  await sql`update child set active = false where id in ${sql(Object.values(kids))}`;
  await sql.end();
});

const markOf = async (child: string) =>
  (await sql<{ mark: string; marked_by: string }[]>`
    select mark, marked_by from register_mark where child_id = ${child} and on_date = ${today}::date
    order by created_at desc, id desc limit 1`)[0];

test("1. the educator takes the register on a phone: the told child starts away with the parent's words; Save writes every mark", async ({ browser }) => {
  const context = await signedInAs(browser, "educator", { width: 390, height: 844 });
  const page = await context.newPage();
  // the educator teaches two classes (the inventory's and this run's): one class shows at a time, `?class=` picks it
  await page.goto(`/children/register?class=${classId}`);
  await expect(page.getByRole("heading", { level: 1, name: "Attendance" })).toBeVisible();
  await expect(page.locator("[data-register-state]")).toContainText("Not taken yet");
  const told = page.getByRole("group", { name: TOLD });
  await expect(told.getByRole("radio", { name: "Away" })).toBeChecked();
  await expect(page.getByText(WORDS)).toBeVisible();
  await expect(page.getByRole("group", { name: SILENT }).getByRole("radio", { name: "Here" })).toBeChecked();
  await expect(page.getByText("4 here · 1 away", { exact: true })).toBeVisible();

  await page.getByRole("group", { name: SILENT }).getByText("Late", { exact: true }).click();
  await expect(page.getByText("3 here · 1 away · 1 late", { exact: true })).toBeVisible();
  await page.getByRole("group", { name: SILENT }).getByText("Here", { exact: true }).click();
  await expect(page.getByText("4 here · 1 away", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Save register" }).click();
  await expect(page.getByText("Register saved: 4 here, 1 away.")).toBeVisible();
  expect(await markOf(kids[TOLD])).toEqual({ mark: "away", marked_by: EDUCATOR.email });
  expect(await markOf(kids[SILENT])).toEqual({ mark: "here", marked_by: EDUCATOR.email });
  expect(await markOf(kids[NAMES[0]])).toEqual({ mark: "here", marked_by: EDUCATOR.email });
  await context.close();
});

test("2. the office sees the child away with no word from a parent, with a WhatsApp link to the mother; the class is taken", async ({ page }) => {
  await sql`select register_save(${classId}, ${today}::date, ${sql.json([{ child_id: kids[SILENT], mark: "away" }])}::jsonb, ${EDUCATOR.email}, false)`;
  await page.goto("/children/register");
  await expect(page.getByRole("heading", { level: 1, name: "Attendance" })).toBeVisible();
  const silent = page.getByRole("region", { name: "Away, and no parent has told us" });
  const row = silent.getByRole("row").filter({ hasText: SILENT }).filter({ hasText: CLASS });
  await expect(row).toHaveCount(1);
  const wa = row.getByRole("link", { name: `WhatsApp Farah${TAG}` });
  expect(((await wa.getAttribute("href")) ?? "").startsWith(`https://wa.me/91${silentPhone}`)).toBe(true);
  await expect(silent.getByRole("row").filter({ hasText: TOLD }).filter({ hasText: CLASS })).toHaveCount(0);
  const classes = page.getByRole("region", { name: "Classes" });
  await expect(classes.locator("tbody tr").filter({ hasText: CLASS })).toContainText("taken");
});

test("3. an educator asking for a class that is not theirs sees nothing of it @core", async ({ browser }) => {
  const context = await signedInAs(browser, "educator", { width: 390, height: 844 });
  const page = await context.newPage();
  await page.goto(`/children/register?class=${otherId}`);
  await expect(page.getByText("This class is not yours: nothing is shown.")).toBeVisible();
  for (const name of rows.otherNames.slice(0, 3)) await expect(page.getByText(name)).toHaveCount(0);
  await context.close();
});
