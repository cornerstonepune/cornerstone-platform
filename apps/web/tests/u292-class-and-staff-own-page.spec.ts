/**
 * U292 — what is done with a class, a member of staff and a test is on its own page (ADR 0292, docs/ux/nav). Checks, never layout:
 *   1 a class's page is named after the class and leads to its attendance, timetable, tests and educator
 *   2 "Message the parents" there opens Notices with that class picked; a class that shares its grade starts on Email, for it alone; a class
 *     with no family on record says the notice would go to the whole school
 *   3 on a member of staff's window: Message opens the chat with them, Give a job puts a job on their list, Leave lists what they asked
 *   4 a person's own window offers no message, job or 1:1 with themselves
 * Two classes and one member of staff of the spec's own, made-up names; the rows are taken out after.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { TEST_STAFF } from "./global-setup";
import { voiceSwitch } from "./k2-rows";
import { aClass, aPerson, teaches } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U292${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
const SECTION = "U292-A";
const OTHER = "U292-B";
const EMPTY = "U292-C"; // no family on record
const PERSON = { email: "u292-educator@cornerstone.test", name: "Gauri Gooseberry", role: "educator" };
let id = "";
let classId = "";
const families: string[] = [];

/** A family for a class's first child: a class is offered on Notices when it has one. */
const aFamilyIn = async (child: string) => {
  await sql`delete from family_child where child_id = ${child}`;
  const [{ id: family }] = await sql<{ id: string }[]>`insert into family (tenant_id) select tenant_id from child where id = ${child} returning id::text`;
  await sql`insert into family_child (child_id, tenant_id, family_id) select ${child}, tenant_id, id from family where id = ${family}`;
  families.push(family);
};

test.beforeAll(async () => {
  await aFamilyIn((await aClass(sql, SECTION, "G2", ["Asha", "Bina"])).Asha);
  await aFamilyIn((await aClass(sql, OTHER, "G2", ["Chetan"])).Chetan);
  await aClass(sql, EMPTY, "G2", ["Dev"]);
  [{ id: classId }] = await sql<{ id: string }[]>`select id::text from school_class where label = ${SECTION} limit 1`;
  id = (await aPerson(sql, PERSON)).id;
  await teaches(sql, PERSON.email, [SECTION]);
  await sql`select leave_ask(${id}::uuid, current_date + 40, current_date + 40, 'whole', 'family', ${TAG})`;
  await voiceSwitch(sql, true); // the class's page is behind the educator switch (UI-3b)
});
test.afterAll(async () => {
  await sql`delete from task where title like ${`${TAG}%`}`;
  await sql`delete from leave_request where note = ${TAG}`;
  await sql`delete from family_child where family_id in ${sql(families)}`;
  await sql`delete from family where id in ${sql(families)}`;
  await sql.end();
});

test("1. a class's page is named after it and leads to the rest of the class", async ({ page }) => {
  await page.goto(`/children/${classId}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(SECTION);
  const more = page.getByRole("navigation", { name: `More about ${SECTION}` });
  await expect(more.getByRole("link")).toHaveText(["Timetable", "Tests", "Message the parents"]);
  // what an educator comes to a class to do is a button of its page (ADR 0320)
  await expect(page.getByRole("link", { name: "Write a note" })).toHaveAttribute("href", `/new/note?class=${classId}`);
  await expect(page.getByRole("link", { name: "Take attendance" })).toHaveAttribute("href", `/attendance?class=${classId}`);
  await expect(page.getByRole("link", { name: new RegExp(`^${PERSON.name},`) })).toHaveAttribute("href", `/setup/staff?open=person:${id}`);
  // the same on its other views
  await page.goto(`/children/${classId}?view=topic`);
  await expect(more.getByRole("link", { name: "Timetable" })).toBeVisible();
});

test("2. Message the parents opens a notice with the class already picked, by email to that class alone", async ({ page }) => {
  await page.goto(`/children/${classId}`);
  await page.getByRole("link", { name: "Message the parents" }).click();
  await expect(page).toHaveURL(new RegExp(`/notices\\?class=${classId}$`));
  const aside = page.getByRole("complementary", { name: "Who it is for and how it goes" });
  await expect(aside.getByRole("checkbox", { name: "Email" })).toBeChecked();
  await expect(aside.getByRole("checkbox", { name: "Home page" })).not.toBeChecked();
  await expect(aside.getByText("Class", { exact: true })).toBeVisible();
  await expect(aside.getByRole("checkbox", { name: new RegExp(`^${SECTION}`) })).toBeChecked();
  await expect(aside.getByRole("checkbox", { name: new RegExp(`^${OTHER}`) })).not.toBeChecked();
  const [{ id: empty }] = await sql<{ id: string }[]>`select id::text from school_class where label = ${EMPTY} limit 1`;
  await page.goto(`/notices?class=${empty}`);
  await expect(aside).toContainText("That class has no family on record. As it stands this goes to the whole school");
});

test("3. a member of staff's window: message them, give them a job, see their leave", async ({ page }) => {
  await page.goto(`/setup/staff?open=person:${id}`);
  await page.getByRole("button", { name: "Give a job" }).click();
  const form = page.getByRole("form", { name: "Add a task" });
  await expect(form.locator("select[name=owner]")).toHaveValue(id);
  await form.getByLabel("Add a task").fill(`${TAG} Bring the reading list`);
  await form.getByRole("button", { name: "Add" }).click();
  await expect(form.getByRole("status")).toContainText("Added");
  expect((await sql<{ owner: string }[]>`select owner_id::text as owner from task where title = ${`${TAG} Bring the reading list`}`)[0].owner).toBe(id);

  await page.goto(`/setup/staff?open=person:${id}&tab=leave`);
  await expect(page.getByRole("list", { name: `${PERSON.name}'s leave` })).toContainText("Family · waiting for an answer");
  await expect(page.getByRole("navigation", { name: `More about ${PERSON.name}` }).getByRole("link", { name: "Start a 1:1" })).toHaveAttribute("href", `/staff/one-to-one/new?with=${id}`);

  await page.getByRole("button", { name: "Message", exact: true }).click();
  await expect(page).toHaveURL(/\/work\/chat\?t=/);
  await expect(page.getByRole("heading", { name: PERSON.name })).toBeVisible();
});

test("4. your own window offers no message, job or 1:1 with yourself", async ({ page }) => {
  const [{ me }] = await sql<{ me: string }[]>`select staff_id::text as me from pii.staff where email = ${TEST_STAFF.email}`;
  await page.goto(`/setup/staff?open=person:${me}`);
  await expect(page.getByRole("tab", { name: "Classes and roles" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Message", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Give a job" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Start a 1:1" })).toHaveCount(0);
});
