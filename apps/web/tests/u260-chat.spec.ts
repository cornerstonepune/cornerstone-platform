/**
 * U260 — Work › Chat (ADR 0260, drawing SO-work-chat). Checks, never layout:
 *   1 the coordinator opens a direct chat with a made-up person and sends a message (twice pressed: one row in the database, the page shows it)
 *   2 a line made into a task: the task row carries from_message_id, and the thread shows "Task made: …" with a link to the task
 *   3 a third person does not see the thread (chats_list as them is empty of it), while the person it was with does
 *   4 a refusal refuses: a room is only for leaders, and an empty message is not sent
 * Made-up people (docs/frontend/wireframes/fake-names.json), their chat and task taken out after.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aPerson } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U260C${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
const FRIEND = { email: "u260-chat-farah@cornerstone.test", name: "Farah Fennel", role: "coordinator" };
const OUTSIDER = { email: "u260-chat-gopal@cornerstone.test", name: "Gopal Ginger", role: "coordinator" };
let friend = "";
let outsider = "";
let thread = "";

/** What `chats_list()` holds for a person: the database is asked as them, the way the site asks (app.staff_id for one statement). */
async function chatsOf(staff: string): Promise<string[]> {
  const rows = await sql.begin(async (tx) => {
    await tx`select set_config('app.staff_id', ${staff}, true)`;
    return tx<{ id: string }[]>`select id::text from public.chats_list()`;
  });
  return rows.map((r) => r.id);
}

test.beforeAll(async () => {
  friend = (await aPerson(sql, FRIEND)).id;
  outsider = (await aPerson(sql, OUTSIDER)).id;
});
test.afterAll(async () => {
  const threads = sql`(select id from chat_thread where id = ${thread || null}::uuid or direct_key like ${`%${friend}%`})`;
  await sql`update chat_message set task_id = null where thread_id in ${threads}`;
  await sql`delete from task where title like ${`${TAG}%`}`;
  await sql`delete from chat_message where thread_id in ${threads}`;
  await sql`delete from chat_member where thread_id in ${threads}`;
  await sql`delete from chat_thread where id in ${threads}`;
  await sql.end();
});

const rowsOf = () => sql<{ id: string; body: string }[]>`select id::text, body from chat_message where thread_id = ${thread}::uuid and kind = 'text' and body like ${`${TAG}%`}`;

test("1. a direct chat with a person is opened and a message sent once, even when Send is pressed twice", async ({ page }) => {
  await page.goto("/work/chat");
  await page.getByRole("button", { name: "New chat" }).click();
  const box = page.getByRole("dialog", { name: "New chat" });
  await box.getByLabel("Who do you want to talk to?").selectOption(friend);
  await box.getByRole("button", { name: "Open chat" }).click();
  await page.waitForURL(/\/work\/chat\?t=[0-9a-f-]{36}/);
  thread = new URL(page.url()).searchParams.get("t")!;
  await page.getByLabel("Message", { exact: true }).fill(`${TAG} hello`);
  await page.getByRole("button", { name: "Send", exact: true }).dblclick();
  await expect(page.getByRole("list", { name: /Messages in/ })).toContainText(`${TAG} hello`);
  expect(await rowsOf()).toHaveLength(1);
});

test("2. a line made into a task: the task knows its message and the thread says so, with a link", async ({ page }) => {
  await page.goto(`/work/chat?t=${thread}`);
  await page.locator("summary[aria-label^='More for the message']").first().click();
  await page.getByRole("button", { name: "Make it a task" }).click();
  const box = page.getByRole("dialog", { name: "Make it a task" });
  await expect(box.getByLabel("What needs doing")).toHaveValue(`${TAG} hello`);
  await box.getByLabel("Who does it").selectOption(friend);
  await box.getByLabel("Due (optional)").fill("2027-02-01");
  await box.getByRole("button", { name: "Make the task" }).click();
  await expect(page.getByRole("list", { name: /Messages in/ })).toContainText(`Task made: ${TAG} hello`);
  const [msg] = await rowsOf();
  const [task] = await sql<{ id: string; owner_id: string; due_on: Date }[]>`select id::text, owner_id::text, due_on from task where from_message_id = ${msg.id}::uuid`;
  expect(task.owner_id).toBe(friend);
  await expect(page.locator(`a[href="/work/tasks/${task.id}"]`)).toBeVisible();
});

test("3. a third person does not see the thread; the person it is with does", async () => {
  expect(await chatsOf(outsider)).not.toContain(thread);
  expect(await chatsOf(friend)).toContain(thread);
});

test("4. an empty message cannot be sent, and a room is refused to someone without the right `events`", async ({ page }) => {
  await page.goto(`/work/chat?t=${thread}`);
  await expect(page.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
  const before = (await sql`select 1 from chat_message where thread_id = ${thread}::uuid`).length;
  const educator = (await aPerson(sql, { email: "u260-chat-educator@cornerstone.test", name: "Esha Elder", role: "educator" })).id;
  const refused = await sql
    .begin(async (tx) => {
      await tx`select set_config('app.staff_id', ${educator}, true)`;
      await tx`select public.chat_room(null, ${`${TAG} room`}, '{}'::uuid[], '{}'::uuid[])`;
    })
    .then(
      () => "made",
      (e: Error) => e.message,
    );
  expect(refused).not.toBe("made");
  expect((await sql`select 1 from chat_message where thread_id = ${thread}::uuid`).length).toBe(before);
  expect(await sql`select 1 from chat_thread where title = ${`${TAG} room`}`).toHaveLength(0);
});
