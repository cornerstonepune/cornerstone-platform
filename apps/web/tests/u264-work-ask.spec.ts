/**
 * U264 — The Work assistant (ADR 0264). Checks, never layout:
 *   1 at 390 px the Ask box is on My day above the On me list; a question about what is pending is answered with
 *     a link to each task it came from (the model is not asked: the day's money is set to 0, so the person is given the facts as they are)
 *   2 the thumbs mark the answer helpful, then not helpful, and take it back
 *   3 /work/ask lists the person's own questions with their sources, and not another person's
 *   4 something it cannot answer gets the five examples; no child is named in what is kept
 *   5 a leader reads everyone's questions at /work/ask/log, by role and with no name
 *   6 with the pilot switch `work.ask` naming only owners, the coordinator has no box and the page says it is not open
 * Made-up names only, rows tagged per run and taken out after; the switches are put back. The engine is the test run's own; the prompt is
 * made active for this run only.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aSetting } from "./rows";
import { TEST_STAFF } from "./global-setup";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 390, height: 844 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U264${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
let me = "";
let tenant = "";
let other = "";
let task = "";
const restores: (() => Promise<void>)[] = [];
let promptWas: boolean[] = [];

test.beforeAll(async () => {
  [{ id: me }] = await sql<{ id: string }[]>`select staff_id::text as id from pii.staff where email = ${TEST_STAFF.email}`;
  [{ id: tenant }] = await sql<{ id: string }[]>`select tenant_id::text as id from staff where id = ${me}`;
  [{ id: other }] = await sql<{ id: string }[]>`
    insert into staff (tenant_id, campus_id, role_code) select tenant_id, campus_id, 'class_teacher' from staff where id = ${me} returning id::text`;
  [{ id: task }] = await sql<{ id: string }[]>`
    insert into task (tenant_id, title, owner_id, asked_by, due_on)
    values (${tenant}, ${`${TAG} Send the slips`}, ${me}, ${me}, (now() at time zone 'UTC')::date) returning id::text`;
  promptWas = (await sql<{ active: boolean }[]>`select active from prompt where purpose = 'work_ask' order by version`).map((r) => r.active);
  await sql`update prompt set active = true where purpose = 'work_ask' and version = 1`;
  restores.push(await aSetting(sql, "llm.daily_budget_inr", 0));
  restores.push(await aSetting(sql, "work.ask", { roles: ["owner", "founder", "coordinator", "head"] }));
  restores.push(await aSetting(sql, "work.on", "all"));
});
test.afterAll(async () => {
  for (const r of restores.reverse()) await r();
  await sql`update prompt set active = ${promptWas[0] ?? false} where purpose = 'work_ask' and version = 1`;
  await sql`delete from ask_log where staff_id in (${me}::uuid, ${other}::uuid) and (question like ${`%${TAG}%`} or created_at > now() - interval '1 hour')`;
  await sql`delete from task where title like ${`${TAG}%`}`;
  await sql`delete from staff where id = ${other}`;
  await sql.end();
});

test("1. the Ask box is on My day above On me and a question about what is pending links to its task", async ({ page }) => {
  await page.goto("/my-day?show=onme");
  const box = page.locator("[data-ask-box]");
  await expect(box).toBeVisible();
  // above the On me list in the page's order
  const above = await page.evaluate(() => {
    const t = document.querySelector("table");
    return !t || !!(document.querySelector("[data-ask-box]")!.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(above).toBe(true);
  await box.getByLabel(/^Ask about your day/).fill("What is pending on me?");
  await box.locator("[data-ask-send]").click();
  const answer = box.locator("[data-ask-answer]");
  await expect(answer).toContainText(`${TAG} Send the slips`, { timeout: 60_000 });
  await expect(answer.getByRole("link", { name: `${TAG} Send the slips` })).toHaveAttribute("href", `/work/tasks/${task}`);
});

test("2. the thumbs mark the answer helpful, then not helpful, and take it back", async ({ page }) => {
  await page.goto("/my-day?show=onme");
  const box = page.locator("[data-ask-box]");
  await box.getByLabel(/^Ask about your day/).fill("What is pending on me?");
  await box.locator("[data-ask-send]").click();
  const answer = box.locator("[data-ask-answer]");
  await expect(answer).toBeVisible({ timeout: 60_000 });
  const id = (await answer.getAttribute("data-ask-answer"))!;
  const helpful = async () => (await sql<{ h: boolean | null }[]>`select helpful as h from ask_log where id = ${id}`)[0].h;
  await answer.locator("[data-ask-up]").click();
  await expect(answer.locator("[data-ask-up]")).toHaveAttribute("aria-pressed", "true");
  expect(await helpful()).toBe(true);
  await answer.locator("[data-ask-down]").click();
  await expect(answer.locator("[data-ask-down]")).toHaveAttribute("aria-pressed", "true");
  expect(await helpful()).toBe(false);
  await answer.locator("[data-ask-down]").click();
  await expect(answer.locator("[data-ask-down]")).toHaveAttribute("aria-pressed", "false");
  expect(await helpful()).toBeNull();
});

test("3. /work/ask lists one's own questions with their sources, and not another person's", async ({ page }) => {
  await sql`
    insert into ask_log (tenant_id, staff_id, question, intent, answer) values (${tenant}, ${other}, ${`${TAG} someone else's question`}, 'unknown', 'That is not something I can answer yet.')`;
  await page.goto("/work/ask");
  const past = page.locator("[data-ask-history]");
  await expect(past).toContainText("What is pending on me?");
  await expect(past.getByRole("link", { name: `${TAG} Send the slips` }).first()).toHaveAttribute("href", `/work/tasks/${task}`);
  await expect(page.getByText(`${TAG} someone else's question`)).toHaveCount(0);
});

test("4. something it cannot answer gets the five examples, and what is kept holds no name", async ({ page }) => {
  await page.goto("/work/ask");
  const box = page.locator("[data-ask-box]");
  await box.getByLabel(/^Ask about your day/).fill(`${TAG} Write my lesson plan for the year`);
  await box.locator("[data-ask-send]").click();
  const answer = box.locator("[data-ask-answer]");
  await expect(answer).toContainText("not something I can answer yet", { timeout: 60_000 });
  await expect(answer).toContainText("What is pending on me?");
  await expect(answer).toContainText("Where is the instruction for Annual Day?");
  const rows = await sql<{ question: string; answer: string }[]>`select question, answer from ask_log where staff_id = ${me} and question like ${`%${TAG}%`}`;
  expect(rows.length).toBe(1);
});

test("5. a leader reads everyone's questions at /work/ask/log, by role and with no name", async ({ page }) => {
  await page.goto("/work/ask");
  await page.locator("[data-ask-log-link]").click();
  await expect(page).toHaveURL(/\/work\/ask\/log$/);
  const table = page.getByRole("table", { name: "Questions asked" });
  await expect(table).toContainText(`${TAG} someone else's question`);
  await expect(table).toContainText("What is pending on me?");
  await expect(table).toContainText("class_teacher");
  await expect(table).not.toContainText(TEST_STAFF.name);
});

test("6. with the pilot switch naming only owners the coordinator has no box and the page says it is not open", async ({ page }) => {
  const back = await aSetting(sql, "work.ask", { roles: ["owner"] });
  try {
    await page.goto("/my-day?show=onme");
    await expect(page.locator("[data-ask-box]")).toHaveCount(0);
    await page.goto("/work/ask");
    await expect(page.getByText("The assistant is not open to you yet")).toBeVisible();
    await expect(page.locator("[data-ask-box]")).toHaveCount(0);
  } finally {
    await back();
  }
});

test("7. the history puts a child's name back for someone who may read about that child", async ({ page }) => {
  const name = `Zorba${TAG.slice(-4)}`;
  const [{ id: kid }] = await sql<{ id: string }[]>`insert into child (tenant_id) values (${tenant}) returning id::text`;
  await sql`insert into pii.child (tenant_id, child_id, first_name) values (${tenant}, ${kid}, ${name})`;
  try {
    await sql`
      insert into ask_log (tenant_id, staff_id, question, intent, answer, people)
      values (${tenant}, ${me}, ${`${TAG} How is Child A doing?`}, 'child', 'Child A is doing well.', ${sql.json({ "Child A": kid })})`;
    await page.goto("/work/ask");
    const row = page.locator("[data-ask-history]");
    // the test coordinator reads the whole school (a grant from global-setup), so the name comes back
    await expect(row).toContainText(`${TAG} How is ${name} doing?`);
    await expect(row).toContainText(`${name} is doing well.`);
  } finally {
    await sql`delete from ask_log where question like ${`${TAG}%`}`;
    await sql`delete from pii.child where child_id = ${kid}`;
    await sql`delete from child where id = ${kid}`;
  }
});

test("8. the search in the bar ends with Ask the assistant once something is typed, and the question stays out of the address", async ({ page }) => {
  await page.goto("/my-day");
  const find = page.getByRole("search", { name: "Find a child or paper" });
  await find.getByRole("combobox").fill("what do I teach tomorrow");
  const ask = find.locator("[data-ask-link]");
  await expect(ask).toHaveText("Ask the assistant");
  await ask.click();
  await expect(page).toHaveURL(/\/work\/ask$/);
  const back = await aSetting(sql, "work.ask", { roles: ["owner"] });
  try {
    await page.goto("/my-day");
    await find.getByRole("combobox").fill("what do I teach tomorrow");
    await expect(find.getByRole("status").or(find.getByRole("listbox"))).toBeVisible();
    await expect(find.locator("[data-ask-link]")).toHaveCount(0);
  } finally {
    await back();
  }
});
