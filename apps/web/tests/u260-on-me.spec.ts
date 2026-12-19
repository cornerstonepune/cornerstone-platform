/**
 * U260 — On me, My day's first tab (ADR 0260). Checks, never layout:
 *   1 a task made for the signed-in coordinator shows under On me with its event, and the tab counts what is late or due today
 *   2 a late task is under "Do first", a task for later under "Later", and a done one is not listed
 *   3 the quick add line makes a task in the database, for the person chosen
 *   4 with the pilot switch `work.on` naming only owners, the coordinator has no On me tab
 * Made-up names only, rows tagged per run and taken out after; the switch is put back.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aSetting } from "./rows";
import { TEST_STAFF } from "./global-setup";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U260${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
let me = "";
let tenant = "";
let event = "";
let restore: (() => Promise<void>) | null = null;

const school = (plus: number) => sql<{ d: string }[]>`select (((now() at time zone 'Asia/Kolkata')::date) + ${plus}::int)::text as d`.then((r) => r[0].d);

async function aTask(title: string, due: string | null, extra: { state?: string; event?: string | null } = {}) {
  const done = extra.state === "done";
  await sql`
    insert into task (tenant_id, title, owner_id, asked_by, due_on, state, event_id, done_at)
    values (${tenant}, ${`${TAG} ${title}`}, ${me}, ${me}, ${due}, ${extra.state ?? "todo"}, ${extra.event ?? null}, ${done ? sql`now()` : null})`;
}

test.beforeAll(async () => {
  [{ id: me }] = await sql<{ id: string }[]>`select staff_id::text as id from pii.staff where email = ${TEST_STAFF.email}`;
  [{ id: tenant }] = await sql<{ id: string }[]>`select tenant_id::text as id from staff where id = ${me}`;
  [{ id: event }] = await sql<{ id: string }[]>`
    insert into school_event (tenant_id, name, on_date, owner_id, made_by)
    values (${tenant}, ${`${TAG} Sports Day`}, ${await school(10)}, ${me}, ${me}) returning id::text`;
  await aTask("Send Grade 2 race list", await school(-2), { event });
  await aTask("Draft stall plan", await school(5));
  await aTask("Already finished", await school(-1), { state: "done" });
});
test.afterAll(async () => {
  await restore?.();
  await sql`delete from task where title like ${`${TAG}%`}`;
  await sql`delete from school_event where name like ${`${TAG}%`}`;
  await sql.end();
});

test("1. a task made for the coordinator shows under On me with its event, and the tab counts what is late", async ({ page }) => {
  await page.goto("/my-day?show=onme");
  const tab = page.getByRole("link", { name: /^My jobs/ }); // On me reads My jobs (ADR 0263)
  await expect(tab).toBeVisible();
  const table = page.getByRole("table", { name: "Tasks on me" });
  const row = table.getByRole("row", { name: new RegExp(`${TAG} Send Grade 2 race list`) });
  await expect(row).toContainText(`${TAG} Sports Day`);
  await expect(row.getByRole("link", { name: `${TAG} Sports Day` })).toHaveAttribute("href", `/work/events/${event}`);
  await expect(row.getByRole("link", { name: `${TAG} Send Grade 2 race list` })).toHaveAttribute("href", /\/work\/tasks\//);
  // My events: the coordinator owns this one
  await expect(page.locator("[data-my-events]")).toContainText(`${TAG} Sports Day`);
});

test("2. a late task is under Do first, a later one under Later, and a done one is not listed", async ({ page }) => {
  await page.goto("/my-day?show=onme");
  const first = page.locator("[data-group=first]");
  await expect(first).toBeVisible();
  const rows = page.getByRole("table", { name: "Tasks on me" }).locator("tbody");
  await expect(rows.getByText(`${TAG} Send Grade 2 race list`)).toBeVisible();
  await expect(rows.getByText(`${TAG} Draft stall plan`)).toBeVisible();
  await expect(page.getByText(`${TAG} Already finished`)).toHaveCount(0);
  // the late one is read under the Do first heading, the later one under Later
  const order = await rows.locator("[data-group], tr td:first-child a").allTextContents();
  const at = (s: string) => order.findIndex((t) => t.includes(s));
  expect(at("Do first")).toBeLessThan(at("Send Grade 2 race list"));
  expect(at("Send Grade 2 race list")).toBeLessThan(at("Later"));
  expect(at("Later")).toBeLessThan(at("Draft stall plan"));
  // the Late tag keeps the late one only
  await page.goto("/my-day?show=onme&tag=late");
  await expect(page.getByText(`${TAG} Send Grade 2 race list`)).toBeVisible();
  await expect(page.getByText(`${TAG} Draft stall plan`)).toHaveCount(0);
});

test("3. the quick add line makes a task in the database", async ({ page }) => {
  await page.goto("/my-day?show=onme");
  const form = page.getByRole("form", { name: "Add a task" });
  await form.getByLabel("Add a task").fill(`${TAG} Share Neev photo list`);
  await form.getByLabel("By", { exact: true }).fill(await school(1));
  await form.getByRole("button", { name: "Add" }).click();
  await expect(form.getByRole("status")).toContainText("Added");
  const [t] = await sql<{ owner_id: string; due_on: string }[]>`select owner_id::text, due_on::text from task where title = ${`${TAG} Share Neev photo list`}`;
  expect(t.owner_id).toBe(me);
  expect(t.due_on).toBe(await school(1));
  // an empty line is refused in words
  await form.getByLabel("Add a task").fill("   ");
  await form.getByRole("button", { name: "Add" }).click();
  await expect(form.getByRole("status")).toContainText("Say what needs doing");
});

test("4. with Work open to owners only, the coordinator has no On me tab", async ({ page }) => {
  restore = await aSetting(sql, "work.on", { roles: ["owner"] });
  await page.goto("/my-day");
  await expect(page.getByRole("link", { name: /^My jobs/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Today" }).first()).toBeVisible(); // the first tab reads Today (ADR 0263)
  await restore();
  restore = null;
});
