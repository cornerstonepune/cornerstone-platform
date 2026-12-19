/**
 * U260 — one task as its own page (ADR 0260, drawing SO-work-task). Checks, never layout:
 *   1 a task with a must-send document opens with its "How we do this" and the document; Done is refused until the document is ticked
 *     (or a reason written), then it is done and the document is recorded as sent
 *   2 a state change is kept in the database
 *   3 a message posted in the task's conversation is kept and shown
 * A made-up document and tasks tagged per run, taken out after.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { TEST_STAFF } from "./global-setup";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U260T${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
const pdf = Buffer.from(`%PDF-1.4\n% ${TAG}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n`);
let doc = "";
const tasks: { send: string; plain: string } = { send: "", plain: "" };

test.beforeAll(async () => {
  const [{ tenant }] = await sql<{ tenant: string }[]>`select id as tenant from tenant order by created_at limit 1`;
  const [{ me }] = await sql<{ me: string }[]>`select staff_id::text as me from pii.staff where email = ${TEST_STAFF.email}`;
  [{ id: doc }] = await sql<{ id: string }[]>`insert into document (tenant_id, title, category) values (${tenant}, ${`${TAG} Parent evaluation sheet`}, 'Forms') returning id::text`;
  await sql`insert into document_version (tenant_id, document_id, n, file_name, mime, size_bytes, body) values (${tenant}, ${doc}, 1, 'sheet.pdf', 'application/pdf', ${pdf.length}, ${pdf})`;
  const docs = sql.json([{ document_id: doc, need: "must_send" }]);
  const how = sql.json({ instructions: `${TAG}: send the first-pager with the sheet.`, dos: ["Send 5 school days before"], donts: ["Never send the sheet alone"], playbook: "Learning Showcase", keeper: "Asha Almond" });
  [{ id: tasks.send }] = await sql<{ id: string }[]>`
    insert into task (tenant_id, title, owner_id, asked_by, due_on, docs, how)
    values (${tenant}, ${`${TAG} Send the evaluation sheet`}, ${me}, ${me}, current_date + 3, ${docs}, ${how}) returning id::text`;
  [{ id: tasks.plain }] = await sql<{ id: string }[]>`
    insert into task (tenant_id, title, owner_id, asked_by, due_on) values (${tenant}, ${`${TAG} Book the hall`}, ${me}, ${me}, current_date + 5) returning id::text`;
});
test.afterAll(async () => {
  const ids = [tasks.send, tasks.plain].filter(Boolean);
  if (ids.length) {
    await sql`delete from chat_message where thread_id in (select id from chat_thread where task_id = any(${ids}::uuid[]))`;
    await sql`delete from chat_member where thread_id in (select id from chat_thread where task_id = any(${ids}::uuid[]))`;
    await sql`delete from chat_thread where task_id = any(${ids}::uuid[])`;
    await sql`delete from task where id = any(${ids}::uuid[])`;
  }
  if (doc) {
    await sql`alter table document_version disable trigger document_version_kept`;
    await sql`delete from document_version where document_id = ${doc}`;
    await sql`alter table document_version enable trigger document_version_kept`;
    await sql`delete from document where id = ${doc}`;
  }
  await sql.end();
});

test("1. Done is refused until the must-send document is ticked, then the task is done", async ({ page }) => {
  await page.goto(`/work/tasks/${tasks.send}`);
  await expect(page.getByRole("heading", { name: `${TAG} Send the evaluation sheet` })).toBeVisible();
  await expect(page.locator("[data-task-how]")).toContainText(`${TAG}: send the first-pager`);
  await expect(page.locator("[data-task-docs]")).toContainText("Must send");
  await expect(page.locator("[data-task-docs]").getByRole("link", { name: "Open" })).toBeVisible();
  await page.locator("[data-task-done]").click();
  const box = page.getByRole("dialog");
  await box.getByRole("button", { name: "Done" }).click();
  await expect(box.getByRole("alert")).toContainText(/tick each document that must go out/i);
  expect((await sql`select state from task where id = ${tasks.send}`)[0].state).toBe("todo");
  await box.getByLabel(`Sent: ${TAG} Parent evaluation sheet`).check();
  await box.getByRole("button", { name: "Done" }).click();
  await expect(page.locator("[data-task-state]")).toContainText("Done");
  const [t] = await sql<{ state: string; sent_docs: string[] }[]>`select state, sent_docs::text[] as sent_docs from task where id = ${tasks.send}`;
  expect(t.state).toBe("done");
  expect(t.sent_docs).toEqual([doc]);
});

test("2. a state change is kept", async ({ page }) => {
  await page.goto(`/work/tasks/${tasks.plain}`);
  await page.locator("[data-state-button=doing]").click();
  await expect(page.locator("[data-task-state]")).toContainText("Doing");
  expect((await sql`select state from task where id = ${tasks.plain}`)[0].state).toBe("doing");
});

test("3. a message posts in the task's conversation", async ({ page }) => {
  await page.goto(`/work/tasks/${tasks.plain}`);
  const form = page.getByRole("form", { name: "Write a message" });
  await form.getByLabel("Reply").fill(`${TAG} the hall is free on Monday`);
  await form.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("list", { name: "Conversation about this task" })).toContainText(`${TAG} the hall is free on Monday`);
  const rows = await sql`select 1 from chat_message m join chat_thread h on h.id = m.thread_id where h.task_id = ${tasks.plain} and m.body like ${`${TAG}%`}`;
  expect(rows.length).toBe(1);
});
