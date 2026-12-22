/**
 * U232 — parent tickets on the class desk and in Setup (ADR 0233 item 11; design/wireframes/SO-ticket-desk.html, SO-ticket-setup.html).
 * Content and actions only, never layout:
 *   1 the queue shows each chat's level, type and due time (late in words), the filter tags carry counts that filter the one table, a
 *     chat with no ticket still shows, with a dash, and a chat with a closed and an open ticket shows its open one
 *   2 Level down with no reason is refused and changes nothing; with a reason it lands in the ticket's story, signed
 *   3 a ticket's type is changed from its window (opened by the ticket's own id, as the alert email links it): the story says so and the
 *     level takes the type's, because it is higher
 *   4 a level's reply time is edited in Setup › Tickets behind a confirm, and it is kept; a type is added
 *   5 a role without the setup right is refused /setup/tickets, and nothing is changed
 * Chats from the run's own Chatwoot (tests/fake-chatwoot.mjs); the tickets are written straight into the copy as the engine's webhook
 * writes them. Every name and word is made up (tests/desk-rows.ts).
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { CHATS, COORDINATOR, deskRows, EDUCATOR, LABEL_A, MINE, signedIn } from "./desk-rows";
import { CHATWOOT_PORT } from "../playwright.config";

const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const SOON = 9104; // level 2, due in 40 min, type pickup
const LATE4 = 9105; // level 4, late
const NONE = 9106; // no ticket
const now = Math.floor(Date.now() / 1000);

const said = (id: number, type: number, text: string, at: number, name: string) => ({ id, content: text, message_type: type, private: false, created_at: at, sender_type: type === 0 ? "Contact" : "User", sender: { name } });
const chat = (id: number, name: string, text: string, at: number) => ({
  id,
  labels: [LABEL_A],
  status: "open",
  inbox_id: 3,
  can_reply: true,
  timestamp: at,
  last_non_activity_message: said(id * 10, 0, text, at, name),
  meta: { sender: { name, phone_number: "+919000016201" } },
});
const MORE = [
  chat(SOON, "Ira Ivy's mother", "The bus was late again this morning", now - 1800),
  chat(LATE4, "Jay Jam's father", "Nobody has answered the fee question", now - 7200),
  chat(NONE, "Kia Kite's mother", "Hello, a question about the diary", now - 600),
];
async function chats() {
  const state = { conversations: [...CHATS.conversations, ...MORE], messages: { ...CHATS.messages, ...Object.fromEntries(MORE.map((c) => [c.id, [c.last_non_activity_message]])) } };
  const r = await fetch(`http://127.0.0.1:${CHATWOOT_PORT}/__test/state`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(state) });
  if (!r.ok) throw new Error("the fake Chatwoot did not take the chats");
}

/** The ticket of a chat, as the engine's webhook makes it, set to exactly this (a second run starts from it again). */
async function aTicket(conversation: number, level: number, type: string | null, dueInMinutes: number): Promise<string> {
  const [t] = await sql<{ id: string }[]>`select id from tenant limit 1`;
  const due = sql`now() + make_interval(mins => ${dueInMinutes})`;
  const [open] = await sql<{ id: string }[]>`select id::text from ticket where tenant_id = ${t.id} and conversation = ${conversation} and state = 'open'`;
  if (open) {
    await sql`update ticket set level = ${level}, type_code = ${type}, class_label = ${LABEL_A}, reply_due = ${due}, replied_at = null where id = ${open.id}`;
    return open.id;
  }
  const [made] = await sql<{ id: string }[]>`
    insert into ticket (tenant_id, source, conversation, class_label, type_code, level, opened_at, reply_due)
    values (${t.id}, 'whatsapp', ${conversation}, ${LABEL_A}, ${type}, ${level}, now() - interval '3 hours', ${due}) returning id::text`;
  await sql`insert into ticket_event (tenant_id, ticket_id, kind, actor) values (${t.id}, ${made.id}, 'opened', 'engine')`;
  return made.id;
}

let tickets: { mine: string; soon: string; late4: string };
let reply: number;
test.beforeAll(async () => {
  await deskRows(sql);
  [{ reply }] = await sql<{ reply: number }[]>`select reply_minutes as reply from ticket_level where level = 2`;
  // SOON also has an older ticket, closed 5 days ago: the queue must show its open one (test 1), not this
  const [t] = await sql<{ id: string }[]>`select id from tenant limit 1`;
  await sql`insert into ticket (tenant_id, source, conversation, class_label, type_code, level, state, opened_at, reply_due, replied_at, resolved_at)
    select ${t.id}, 'whatsapp', ${SOON}, ${LABEL_A}, 'events', 1, 'resolved', now() - interval '6 days', now() - interval '6 days', now() - interval '6 days', now() - interval '5 days'
    where not exists (select from ticket where conversation = ${SOON} and state = 'resolved')`;
});
test.beforeEach(async () => {
  await chats();
  tickets = { mine: await aTicket(MINE, 3, "concern", -25), soon: await aTicket(SOON, 2, "pickup", 40), late4: await aTicket(LATE4, 4, "grievance", -70) };
});
test.afterAll(async () => {
  await sql`update ticket_level set reply_minutes = ${reply} where level = 2`;
  await sql.end();
});

/** Opens the ticket's "Change the subject or how urgent" (ADR 0279: the answer comes first, the sorting is one press away). */
async function sorting(page: Page) {
  const fold = page.locator("[data-sort-ticket]");
  if (!(await fold.evaluate((d: HTMLDetailsElement) => d.open))) await fold.locator("summary").click();
}

test("1. the queue shows level, type and due time, the tags filter it, and a chat with no ticket still shows @core", async ({ browser }) => {
  const context = await signedIn(browser, EDUCATOR.email);
  const page = await context.newPage();
  await page.goto("/children/parents");
  const late = page.getByRole("row").filter({ hasText: "Jay Jam's father" });
  await expect(late).toContainText("Level 4 · Urgent");
  await expect(late).toContainText(/late 1 h 1\d min/);
  await expect(late).toContainText("Head");
  const soon = page.getByRole("row").filter({ hasText: "Ira Ivy's mother" });
  await expect(soon).toContainText("Level 2 · Normal");
  await expect(soon).toContainText("Late, early or changed pickup");
  await expect(soon).toContainText(/in (39|40) min/);
  await expect(soon).toContainText("You reply"); // ADR 0265: who replies, said to the educator whose class it is
  const none = page.getByRole("row").filter({ hasText: "Kia Kite's mother" });
  await expect(none).toContainText("—");
  await expect(none).not.toContainText("Level");
  // the tags and their counts: 4 waiting chats, 2 late (levels 3 and 4), one of each level but 1
  const tag = (name: RegExp) => page.locator("[data-segments=tag]").getByRole("link", { name });
  await expect(tag(/^All 4$/)).toBeVisible();
  await expect(tag(/^Late 2$/)).toBeVisible();
  await expect(tag(/^Level 4 1$/)).toBeVisible();
  await expect(tag(/^Level 3 1$/)).toBeVisible();
  await expect(tag(/^Level 2 1$/)).toBeVisible();
  await expect(tag(/^Level 1 0$/)).toBeVisible();
  await tag(/^Late 2$/).click();
  await expect(page.getByRole("row").filter({ hasText: "Jay Jam's father" })).toHaveCount(1);
  await expect(page.getByRole("row").filter({ hasText: "Finn Fox's mother" })).toHaveCount(1);
  await expect(page.getByRole("row").filter({ hasText: "Ira Ivy's mother" })).toHaveCount(0);
  await expect(page.getByRole("row").filter({ hasText: "Kia Kite's mother" })).toHaveCount(0);
  await context.close();
});

test("2. Level down without a reason is refused; with one it lands in the story, signed @core", async ({ browser }) => {
  const context = await signedIn(browser, EDUCATOR.email);
  const page = await context.newPage();
  await page.goto(`/children/parents?t=${MINE}`);
  await sorting(page);
  await page.getByRole("button", { name: "Level down" }).click();
  await expect(page.getByText("Say why the level goes down")).toBeVisible();
  const [still] = await sql<{ level: number }[]>`select level from ticket where id = ${tickets.mine}`;
  expect(still.level).toBe(3);
  await sorting(page);
  await page.getByRole("textbox", { name: "Why the level goes down" }).fill("The receipt was found");
  await page.getByRole("button", { name: "Level down" }).click();
  await expect(page.getByText("The level is changed")).toBeVisible();
  await expect(page.locator("[data-story]")).toContainText(/Level lowered to level 2 by Asha .*: The receipt was found/);
  const [now2] = await sql<{ level: number }[]>`select level from ticket where id = ${tickets.mine}`;
  expect(now2.level).toBe(2);
  await context.close();
});

test("3. a ticket opened by its own id changes type, and takes the type's higher level @core", async ({ browser }) => {
  const context = await signedIn(browser, EDUCATOR.email);
  const page = await context.newPage();
  await page.goto(`/children/parents?t=${tickets.soon}`);
  await sorting(page);
  await expect(page.getByRole("combobox", { name: "Type" })).toHaveValue("pickup");
  await page.getByRole("combobox", { name: "Type" }).selectOption({ label: "Complaint about the school" });
  await page.getByRole("button", { name: "Set the type" }).click();
  await expect(page.getByText("The ticket is sorted")).toBeVisible();
  await expect(page.locator("[data-story]")).toContainText(/Sorted as Complaint about the school by Asha/);
  await expect(page.locator("[data-story]")).toContainText(/Level raised to level 4 by Asha/);
  const [row] = await sql<{ level: number; type_code: string }[]>`select level, type_code from ticket where id = ${tickets.soon}`;
  expect(row).toEqual({ level: 4, type_code: "grievance" });
  await context.close();
});

test("4. Setup › Tickets: a level's reply time is edited behind a confirm and kept; a type is added @core", async ({ browser }) => {
  const context = await signedIn(browser, COORDINATOR.email);
  const page = await context.newPage();
  const wording = `u232 wording ${Date.now()}`; // the log is append-only: a second run adds its own
  await page.goto("/setup/tickets");
  await expect(page.getByRole("heading", { level: 1, name: "Ticket levels and types" })).toBeVisible();
  await page.locator('[data-edit-level="2"]').click();
  await page.getByRole("textbox", { name: "Reply within (minutes)" }).fill("480");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("textbox", { name: "Why (optional)" }).fill(wording);
  // the confirm says what changes, and nothing is written yet
  await expect(page.locator("[data-changes]")).toContainText("Reply within 10 h becomes 8 h");
  const [before] = await sql<{ m: number }[]>`select reply_minutes as m from ticket_level where level = 2`;
  expect(before.m).toBe(reply);
  await page.getByRole("button", { name: "Yes, change it" }).click();
  await expect.poll(async () => (await sql<{ m: number }[]>`select reply_minutes as m from ticket_level where level = 2`)[0].m).toBe(480);
  await page.reload();
  await expect(page.getByRole("row").filter({ hasText: "Level 2 · Normal" }).first()).toContainText("8 h");
  // the database's own change log kept the edit (the trigger wrote it, not the page or the test): who it was, and what it was and why, in words
  await expect(page.getByRole("row").filter({ hasText: wording })).toContainText(`Level 2: reply minutes: ${reply} → 480`);
  // a new type
  const label = `U232 type ${Date.now()}`;
  await page.locator("[data-add-type]").first().click();
  await page.getByRole("textbox", { name: "Name" }).fill(label);
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Yes, add it" }).click();
  // the type's own row, and the change log's line that says it was added (the database's trigger wrote it)
  await expect(page.getByRole("row").filter({ hasText: label })).toHaveCount(2);
  await expect(page.getByRole("row").filter({ hasText: `Type u232_type_` }).filter({ hasText: "added" }).first()).toBeVisible();
  await context.close();
});

test("5. a role without the setup right is refused Setup › Tickets @core", async ({ browser }) => {
  const context = await signedIn(browser, EDUCATOR.email);
  const page = await context.newPage();
  await page.goto("/setup/tickets");
  await expect(page.getByRole("heading", { name: "Not yours to open" })).toBeVisible();
  await expect(page.getByText("Reply within")).toHaveCount(0);
  await context.close();
});
