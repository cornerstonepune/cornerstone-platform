/**
 * U260 — a person's own jobs on My day (ADR 0260; one list since ADR 0339). Checks, never layout:
 *   1 a task made for the signed-in coordinator is a line with its event, and so is the event they are planning; My jobs holds both
 *   2 a late task says how late and stands over one for later, and a done one is not listed; Late keeps the late one
 *   3 the quick add line makes a task in the database, for the person chosen
 *   4 with the pilot switch `work.on` naming only owners, the coordinator has no job among their lines
 * Made-up names only, rows tagged per run and taken out after; the switch is put back.
 */
import { expect, test, type Page } from "@playwright/test";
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

const line = (page: Page, title: string) => page.locator("[data-my-tasks] tr[data-need]").filter({ hasText: `${TAG} ${title}` });

test("1. a task made for the coordinator is a line with its event, and so is the event they are planning", async ({ page }) => {
  await page.goto("/my-day?show=onme"); // the address a phone alert opens
  const row = line(page, "Send Grade 2 race list");
  await expect(row).toContainText("2 days late");
  await expect(row.getByRole("link", { name: `${TAG} Sports Day` })).toHaveAttribute("href", `/work/events/${event}`);
  await expect(row.getByRole("link", { name: `${TAG} Send Grade 2 race list` })).toHaveAttribute("href", /\/work\/tasks\//);
  await page.locator("[data-filterbar]").getByRole("link", { name: /^My jobs/ }).click();
  await expect(page).toHaveURL(/tag=jobs/);
  await expect(line(page, "Send Grade 2 race list")).toBeVisible();
  await expect(page.locator(`[data-my-event="${event}"]`)).toHaveText(`${TAG} Sports Day`);
});

test("2. a late task stands over a later one, and a done one is not listed", async ({ page }) => {
  await page.goto("/my-day?tag=jobs");
  await expect(line(page, "Draft stall plan")).toBeVisible();
  const order = await page.locator("[data-my-tasks] tr[data-need]").allInnerTexts();
  const at = (title: string) => order.findIndex((t) => t.includes(`${TAG} ${title}`));
  expect(at("Send Grade 2 race list")).toBeLessThan(at("Draft stall plan"));
  await expect(page.getByText(`${TAG} Already finished`)).toHaveCount(0);
  // the Late tag keeps the late one only
  await page.goto("/my-day?tag=late");
  await expect(line(page, "Send Grade 2 race list")).toBeVisible();
  await expect(line(page, "Draft stall plan")).toHaveCount(0);
});

test("3. the quick add line makes a task in the database", async ({ page }) => {
  await page.goto("/my-day");
  await page.getByRole("button", { name: "Add a job" }).click();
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

test("4. with Work open to owners only, the coordinator has no job among their lines", async ({ page }) => {
  restore = await aSetting(sql, "work.on", { roles: ["owner"] });
  await page.goto("/my-day");
  await expect(page.locator("[data-my-tasks]")).toBeVisible();
  await expect(page.locator("[data-job], [data-my-event], [data-duty]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add a job" })).toHaveCount(0);
  await restore();
  restore = null;
});
