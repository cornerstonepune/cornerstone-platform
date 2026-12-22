/**
 * U277 — the 1:1 log (ADR 0277; Nimish, 21 Dec 2026: "log 1v1s in the system ... generate like the action items ... what feedbacks we have given,
 * what has been acted on"). Checks, never layout:
 *   1 the coordinator, on a phone, opens 1:1s, starts one with an educator, pastes the words, writes the summary and two actions (the AI's
 *     draft is off in the test: the page says so and leaves the editor open), and signs: the 1:1 is kept and each action is a task on its owner
 *   2 the educator opens their 1:1s and sees the 1:1 and its actions, and ticks theirs done; another educator gets "not found"
 *   3 the next 1:1 with the educator opens with the action still open from last time
 * Its own people, made up and taken out after.
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { FAKE_STAFF } from "./fake-names";
import { sessionFor } from "./inventory-fixtures";
import { aPerson, personAsStored } from "./rows";
import { TEST_STAFF } from "./global-setup";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const EDUCATOR = { email: "u277-educator@cornerstone.test", name: FAKE_STAFF[5], role: "educator", classes: [], subjects: [] };
const OTHER = { email: "u277-other@cornerstone.test", name: FAKE_STAFF[6], role: "educator", classes: [], subjects: [] };
const WORDS = "We talked about the November papers. They are not uploaded yet because the scanner is slow. She will upload them by Friday and I will ask ops about the scanner.";
let educator = "";
let talk = "";
let wasOn = false;

const as = async (browser: Browser, email: string) => {
  const context = await browser.newContext({ baseURL: "http://localhost:3100", viewport: { width: 390, height: 844 } });
  await context.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return context.newPage();
};

test.beforeAll(async () => {
  for (const p of [EDUCATOR, OTHER]) if (!(await personAsStored(sql, p.email))) await aPerson(sql, p);
  [{ id: educator }] = await sql<{ id: string }[]>`select staff_id::text as id from pii.staff where email = ${EDUCATOR.email}`;
  // the seed switches the summary prompt on (PR 1789); CI has no model key, so the fallback (write it yourself) is proved with it off
  [{ on: wasOn }] = await sql<{ on: boolean }[]>`select coalesce(bool_or(active), false) as on from prompt where purpose = 'one_to_one_draft'`;
  await sql`update prompt set active = false where purpose = 'one_to_one_draft'`;
});
test.afterAll(async () => {
  if (wasOn) await sql`update prompt set active = true where purpose = 'one_to_one_draft' and version = (select max(version) from prompt where purpose = 'one_to_one_draft')`;
  // a signed 1:1 is never changed or removed by a person: the test takes its own out past the guard
  await sql.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`delete from task where one_to_one_id in (select id from pii.one_to_one where with_staff = ${educator}::uuid)`;
    await tx`delete from pii.one_to_one where with_staff = ${educator}::uuid`;
  });
  await sql.end();
});

test("1. the coordinator records a 1:1 on a phone and signs its summary and actions", async ({ browser }) => {
  const page = await as(browser, TEST_STAFF.email);
  await page.goto("/staff/one-to-one");
  await expect(page.getByRole("heading", { level: 1, name: "1:1s" })).toBeVisible();
  await page.locator(`[data-new-one-to-one="${educator}"]`).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(EDUCATOR.name);
  await page.locator("[data-talk-words]").fill(WORDS);
  await page.locator("[data-talk-write]").click();
  // the prompt waits for its eval in the test database: the page says so and opens the editor empty
  await expect(page.locator("[data-talk-said]")).toContainText(/not switched on|write it yourself/i);
  await page.locator("[data-talk-summary]").fill("The November papers are late because the scanner is slow.");
  await page.locator("[data-talk-add]").click();
  await page.locator("[data-talk-action]").nth(0).getByLabel("What").fill("Upload the November papers");
  await page.locator("[data-talk-add]").click();
  const mine = page.locator("[data-talk-action]").nth(1);
  await mine.getByLabel("What").fill("Ask ops to fix the scanner");
  await mine.getByLabel("Who does it").selectOption("me");
  await page.locator("[data-talk-sign]").click();
  await expect(page).toHaveURL(/\/staff\/one-to-one\/[0-9a-f-]{36}$/);
  talk = page.url().split("/").pop()!;
  const tasks = await sql<{ title: string; owner: string; source: string }[]>`
    select t.title, ps.email as owner, t.source from task t join pii.staff ps on ps.staff_id = t.owner_id where t.one_to_one_id = ${talk}::uuid order by t.title`;
  expect(tasks).toEqual([
    { title: "Ask ops to fix the scanner", owner: TEST_STAFF.email, source: "1:1" },
    { title: "Upload the November papers", owner: EDUCATOR.email, source: "1:1" },
  ]);
  const [kept] = await sql<{ words: string }[]>`select words from pii.one_to_one where id = ${talk}::uuid`;
  expect(kept.words).toBe(WORDS);
});

test("2. the educator reads it from their menu and ticks their action; another educator cannot open it", async ({ browser }) => {
  const page = await as(browser, EDUCATOR.email);
  await page.goto("/staff/one-to-one");
  await page.locator(`[data-open-talk="${talk}"]`).click();
  await expect(page.locator("[data-talk-summary]")).toContainText("scanner is slow");
  await page.getByLabel("Done: Upload the November papers").click(); // ticked once the database says so
  await expect
    .poll(async () => (await sql<{ state: string }[]>`select state from task where one_to_one_id = ${talk}::uuid and title = 'Upload the November papers'`)[0]?.state)
    .toBe("done");
  const other = await as(browser, OTHER.email);
  await other.goto(`/staff/one-to-one/${talk}`);
  await expect(other.getByRole("heading", { name: "This page could not be found." })).toBeVisible();
  await expect(other.getByText("scanner is slow")).toHaveCount(0);
});

test("3. the next 1:1 opens with what is still open from last time", async ({ browser }) => {
  const page = await as(browser, TEST_STAFF.email);
  await page.goto(`/staff/one-to-one/new?with=${educator}`);
  const last = page.locator("[data-last-time]");
  await expect(last).toContainText("Ask ops to fix the scanner");
  await expect(last).not.toContainText("Upload the November papers");
});
