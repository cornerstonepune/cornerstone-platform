/**
 * U260 — Work › Events (ADR 0260). Checks, never layout:
 *   1 the coordinator makes an event from a playbook of two steps: the preview lists both, Make creates the event and its two tasks, dated
 *     back from the event's day, and the event opens
 *   2 on the event's page, the select bar moves two tasks' dates by 3 days and says "2 changed"; the database holds the new dates
 *   3 Done leaves a task whose document must be sent: "1 changed", one left, and that one is still open in the database
 *   4 a task added from the event's page is in the database, on the event, for the owner chosen
 *   5 moving the event's date in its settings moves every task not done; a person without the right `events` sees no New event button
 * Made-up people and events tagged per run, taken out after.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { EDUCATOR, signedInAs } from "./inventory-fixtures";
import { aPerson, personAsStored } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U260E${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
const PERSON = { email: "u260-events@cornerstone.test", name: "Dev Dill", role: "educator" };
const ON = "2027-03-20";
let pb = "";
let who = "";
let event = "";

const tasksOf = () => sql<{ id: string; title: string; due_on: string; state: string; owner_id: string | null }[]>`select id::text, title, due_on::text, state, owner_id::text from task where event_id = ${event}::uuid order by title`;

test.beforeAll(async () => {
  who = (await aPerson(sql, PERSON)).id;
  if (!(await personAsStored(sql, EDUCATOR.email))) await aPerson(sql, EDUCATOR);
  const [t] = await sql<{ id: string }[]>`select id::text from tenant limit 1`;
  [{ id: pb }] = await sql<{ id: string }[]>`insert into playbook (tenant_id, name, kind) values (${t.id}::uuid, ${`${TAG} Sports Day`}, 'event') returning id::text`;
  await sql`insert into playbook_step (tenant_id, playbook_id, ord, title, days_before) values
    (${t.id}::uuid, ${pb}::uuid, 0, ${`${TAG} Book the ground`}, 14), (${t.id}::uuid, ${pb}::uuid, 1, ${`${TAG} Race lists`}, 7)`;
});
test.afterAll(async () => {
  await sql`delete from chat_thread where event_id in (select id from school_event where name like ${`${TAG}%`})`;
  // a task's own thread (a question asked on a task) holds the task too, not only its event
  await sql`delete from chat_thread where task_id in (select t.id from task t join school_event e on e.id = t.event_id where e.name like ${`${TAG}%`})`;
  await sql`delete from task where event_id in (select id from school_event where name like ${`${TAG}%`})`;
  await sql`delete from school_event where name like ${`${TAG}%`}`;
  await sql`delete from playbook_step where playbook_id = ${pb}::uuid`;
  await sql`delete from playbook where id = ${pb}::uuid`;
  await sql.end();
});

test("1. an event made from a playbook has its two tasks, dated back from the day", async ({ page }) => {
  await page.goto("/work");
  await page.getByRole("button", { name: "New event" }).first().click();
  const box = page.getByRole("dialog", { name: "New event" });
  await box.getByLabel("Name").fill(`${TAG} Sports Day 2027`);
  await box.getByLabel("Date", { exact: true }).fill(ON);
  await box.getByLabel("Owner").selectOption(who);
  await box.getByLabel("Playbook", { exact: true }).selectOption(pb);
  await expect(box.getByText(`${TAG} Book the ground`)).toBeVisible();
  await expect(box.getByText(`${TAG} Race lists`)).toBeVisible();
  await box.getByRole("button", { name: "Make the event" }).click();
  await page.waitForURL(/\/work\/events\/[0-9a-f-]{36}/);
  [{ id: event }] = await sql<{ id: string }[]>`select id::text from school_event where name = ${`${TAG} Sports Day 2027`}`;
  const t = await tasksOf();
  expect(t.map((x) => [x.title, x.due_on])).toEqual([
    [`${TAG} Book the ground`, "2027-03-06"],
    [`${TAG} Race lists`, "2027-03-13"],
  ]);
  await expect(page.getByRole("heading", { name: `${TAG} Sports Day 2027` })).toBeVisible();
  await expect(page.getByText(`${TAG} Race lists`)).toBeVisible();
});

test("2. the select bar moves the ticked tasks' dates and says how many changed", async ({ page }) => {
  await page.goto(`/work/events/${event}`);
  const ticks = page.locator('input[type=checkbox][form="event-pick"][data-pick-row]');
  await expect(ticks).toHaveCount(2);
  await ticks.nth(0).check();
  await ticks.nth(1).check();
  await page.getByLabel("Move dates by days").fill("3");
  await page.getByRole("button", { name: "Move dates" }).click();
  await expect(page.getByText("2 changed.")).toBeVisible();
  expect((await tasksOf()).map((x) => x.due_on)).toEqual(["2027-03-09", "2027-03-16"]);
});

test("3. Done leaves a task with a document that must be sent", async ({ page }) => {
  const [first] = await tasksOf();
  await sql`update task set docs = ${sql.json([{ document_id: "00000000-0000-0000-0000-000000000000", need: "must_send", title: "Letter" }])}::jsonb where id = ${first.id}::uuid`;
  await page.goto(`/work/events/${event}`);
  const ticks = page.locator('input[type=checkbox][form="event-pick"][data-pick-row]');
  await ticks.nth(0).check();
  await ticks.nth(1).check();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByText("1 changed.")).toBeVisible();
  await expect(page.getByText("1 left as they are")).toBeVisible();
  const t = await tasksOf();
  expect(t.map((x) => x.state).sort()).toEqual(["done", "todo"]);
  expect(t.find((x) => x.id === first.id)?.state).toBe("todo");
});

test("4. a task added from the event's page is on the event, for the owner chosen", async ({ page }) => {
  await page.goto(`/work/events/${event}`);
  await page.getByRole("button", { name: "Add a task", exact: true }).click();
  const add = page.getByRole("form", { name: "Add a task" });
  await add.getByLabel("New task").fill(`${TAG} Hire the sound system`);
  await add.getByLabel("Owner").selectOption(who);
  await add.getByLabel("Due").fill("2027-03-10");
  await add.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByText(`Added: ${TAG} Hire the sound system.`)).toBeVisible();
  const t = (await tasksOf()).find((x) => x.title === `${TAG} Hire the sound system`);
  expect(t?.owner_id).toBe(who);
  expect(t?.due_on).toBe("2027-03-10");
});

test("5. a new date moves every task not done; without the right events there is no New event", async ({ page, browser }) => {
  const before = await tasksOf();
  await page.goto(`/work/events/${event}`);
  await page.getByText("Event settings").click();
  const form = page.getByRole("form", { name: "Event settings" });
  await form.getByLabel(/^Date/).fill("2027-03-21");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  const after = await tasksOf();
  for (const b of before) {
    const a = after.find((x) => x.id === b.id)!;
    const moved = b.state === "done" ? 0 : 1;
    expect(Date.parse(a.due_on) - Date.parse(b.due_on)).toBe(moved * 86_400_000);
  }
  const ctx = await signedInAs(browser, "educator", { width: 390, height: 800 });
  const p = await ctx.newPage();
  await p.goto("/work");
  await expect(p.getByRole("button", { name: "New event" })).toHaveCount(0);
  await ctx.close();
});
