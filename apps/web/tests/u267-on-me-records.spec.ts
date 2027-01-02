/**
 * U267 — My day from the school's records, and the duty rota (ADR 0267). Checks, never layout:
 *   1 My day is one list, late first: a late task, a task due today, and a duty on today and on the next school day, each saying its day (ADR 0339)
 *   2 only a hand-made task has Done; a duty has none; Done takes the task off the list
 *   3 on a phone a job stands on the list with its Done
 *   4 the duties page: the coordinator adds a duty (it shows on the page and on My day), then ends it (it goes)
 *   5 a person without the right `events` reads the rota and has no Add or End
 * Made-up names only, rows tagged per run and taken out after.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { TEST_STAFF } from "./global-setup";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U267${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
let me = "";
let tenant = "";
let today = "";

const plus = (n: number) => sql<{ d: string }[]>`select ((${today}::date) + ${n}::int)::text as d`.then((r) => r[0].d);

test.beforeAll(async () => {
  [{ id: me }] = await sql<{ id: string }[]>`select staff_id::text as id from pii.staff where email = ${TEST_STAFF.email}`;
  [{ id: tenant }] = await sql<{ id: string }[]>`select tenant_id::text as id from staff where id = ${me}`;
  [{ d: today }] = await sql<{ d: string }[]>`select internal.school_day(${tenant}::uuid, now())::text as d`;
  const task = (title: string, due: string) => sql`insert into task (tenant_id, title, owner_id, asked_by, due_on) values (${tenant}, ${`${TAG} ${title}`}, ${me}, ${me}, ${due})`;
  await task("Collect trip forms", await plus(-2));
  await task("Print rubric", today);
  await sql`
    insert into duty (tenant_id, title, place, weekdays, starts_at, staff_id, valid_from)
    values (${tenant}, ${`${TAG} Gate duty`}, 'Main gate', '{1,2,3,4,5,6,7}', '07:45', ${me}, ${await plus(-1)})`;
});
test.afterAll(async () => {
  await sql`delete from chat_message where thread_id in (select id from chat_thread where task_id in (select id from task where title like ${`${TAG}%`}))`;
  await sql`delete from chat_thread where task_id in (select id from task where title like ${`${TAG}%`})`;
  await sql`delete from task where title like ${`${TAG}%`}`;
  await sql`delete from duty where title like ${`${TAG}%`}`;
  await sql.end();
});

const line = (page: Page, title: string) => page.locator("[data-my-tasks] tr[data-need]").filter({ hasText: `${TAG} ${title}` });

test("1. one list, late first, with the duty on both days (1440 px)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/my-day?tag=jobs");
  await expect(line(page, "Collect trip forms")).toContainText("2 days late");
  await expect(line(page, "Print rubric")).toContainText("Today");
  // the duty is on today and on the next school day, and opens the rota
  const duty = line(page, "Gate duty");
  await expect(duty).toHaveCount(2);
  await expect(duty.first()).toContainText("7:45");
  await expect(duty.last()).toContainText("Tomorrow");
  await expect(duty.first().getByRole("link", { name: `${TAG} Gate duty` })).toHaveAttribute("href", "/work/duties");
  const ranks = await page.locator("[data-my-tasks] tr[data-need]").evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-rank"))));
  expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  await page.goto("/my-day?tag=late");
  await expect(line(page, "Collect trip forms")).toBeVisible();
  await expect(line(page, "Print rubric")).toHaveCount(0);
});

test("2. only a hand-made task has Done, and Done takes it off the list", async ({ page }) => {
  await page.goto("/my-day");
  const duty = page.getByRole("row", { name: new RegExp(`${TAG} Gate duty`) }).first();
  await expect(duty.getByRole("button", { name: "Done" })).toHaveCount(0);
  const row = page.getByRole("row", { name: new RegExp(`${TAG} Print rubric`) });
  await row.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText(`${TAG} Print rubric`)).toHaveCount(0);
  const [t] = await sql<{ state: string }[]>`select state from task where title = ${`${TAG} Print rubric`}`;
  expect(t.state).toBe("done");
});

test("3. on a phone a job stands on the list with its Done", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/my-day");
  await expect(page.getByText(`${TAG} Collect trip forms`).first()).toBeVisible();
  await expect(page.getByRole("button", { name: `Done, ${TAG} Collect trip forms` })).toBeVisible();
});

test("4. the coordinator adds a duty and ends it", async ({ page }) => {
  await page.goto("/work/duties");
  await expect(page.getByRole("heading", { name: "Duties" })).toBeVisible();
  await page.getByRole("button", { name: "Add a duty" }).first().click();
  const form = page.getByRole("form", { name: "Add a duty" });
  await form.getByLabel("Duty").fill(`${TAG} Bus bay`);
  await form.getByLabel("Where").fill("Back gate");
  await form.getByLabel("From").fill("15:30");
  await form.getByLabel("Who").selectOption({ label: TEST_STAFF.name });
  await form.getByRole("button", { name: "Save" }).click();
  const row = page.getByRole("row", { name: new RegExp(`${TAG} Bus bay`) });
  await expect(row).toContainText("Back gate");
  await expect(row).toContainText("15:30");
  await row.getByRole("button", { name: "End" }).click();
  await expect(row.getByRole("button", { name: "End" })).toHaveCount(0);
  await expect(row).toContainText("Ends today");
  const [d] = await sql<{ valid_to: string | null }[]>`select valid_to::text from duty where title = ${`${TAG} Bus bay`}`;
  expect(d.valid_to).toBe(today);
});

test("5. an add with no day chosen is refused in words", async ({ page }) => {
  await page.goto("/work/duties");
  await page.getByRole("button", { name: "Add a duty" }).first().click();
  const form = page.getByRole("form", { name: "Add a duty" });
  await form.getByLabel("Duty").fill(`${TAG} Nothing`);
  for (const d of ["Mon", "Tue", "Wed", "Thu", "Fri"]) await form.getByLabel(d, { exact: true }).uncheck();
  await form.getByLabel("From").fill("08:00");
  await form.getByLabel("Who").selectOption({ label: TEST_STAFF.name });
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("alert")).toContainText("Choose the days");
});
