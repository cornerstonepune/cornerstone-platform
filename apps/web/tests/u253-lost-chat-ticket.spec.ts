/**
 * U253 — an open WhatsApp ticket whose chat is no longer on the desk can be seen and closed (live review 17-18 Dec 2026: the
 * Parents badge counted 4, the page listed 1; 3 tickets' chats had been closed or moved in Chatwoot). Content only, never layout:
 *   1 the educator of the ticket's class sees it as a row, waiting, saying the chat is no longer on the desk; it opens, says why
 *     it cannot be answered here, and Close the ticket with a reason closes it (its story keeps who and why)
 *   2 closing without a reason is refused, and the ticket stays open
 * Made-up rows only (tests/desk-rows.ts); the run's Chatwoot holds no chat 9253.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { deskRows, EDUCATOR, freshChats, LABEL_A, signedIn } from "./desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const LOST = 9253;
let ticket: string;

test.beforeAll(async () => {
  await deskRows(sql);
});
test.beforeEach(async () => {
  await freshChats();
  const [t] = await sql<{ id: string }[]>`select id from tenant limit 1`;
  await sql`update ticket set state = 'resolved', resolved_at = now() where conversation = ${LOST} and state = 'open'`;
  [{ id: ticket }] = await sql<{ id: string }[]>`
    insert into ticket (tenant_id, source, conversation, class_label, type_code, level, opened_at, reply_due)
    values (${t.id}, 'whatsapp', ${LOST}, ${LABEL_A}, 'concern', 2, now() - interval '2 days', now() - interval '1 day') returning id::text`;
  await sql`insert into ticket_event (tenant_id, ticket_id, kind, actor) values (${t.id}, ${ticket}, 'opened', 'engine')`;
});
test.afterAll(async () => {
  await sql`update ticket set state = 'resolved', resolved_at = now() where conversation = ${LOST} and state = 'open'`;
  await sql.end();
});

test("1. a ticket whose chat left the desk is a waiting row, and closes with a reason", async ({ browser }) => {
  const context = await signedIn(browser, EDUCATOR.email);
  const page = await context.newPage();
  await page.goto("/children/parents?show=all"); // together, each row says its state (ADR 0279)
  const row = page.getByRole("row").filter({ has: page.locator(`a[href*="${ticket}"]`) });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("The chat is no longer on the WhatsApp desk");
  await expect(row).toContainText("waiting on us");
  await page.goto(`/children/parents?t=${ticket}`);
  await expect(page.getByText(/no longer on the school's WhatsApp desk/)).toBeVisible();
  await page.getByLabel("Why it closes").fill("Answered on WhatsApp from Chatwoot on 16 Dec");
  await page.getByRole("button", { name: "Close the ticket" }).click();
  await expect(page.getByText("Marked answered and closed.")).toBeVisible();
  await expect(page.getByRole("row").filter({ has: page.locator(`a[href*="${ticket}"]`) })).toHaveCount(0);
  const [x] = await sql<{ state: string; note: string; actor: string }[]>`
    select t.state, e.note, e.actor from ticket t join ticket_event e on e.ticket_id = t.id and e.kind = 'resolved' where t.id = ${ticket}`;
  expect(x.state).toBe("resolved");
  expect(x.note).toBe("Answered on WhatsApp from Chatwoot on 16 Dec");
  expect(x.actor).toMatch(/^Asha/);
  await context.close();
});

test("2. closing without a reason is refused and the ticket stays open", async () => {
  const [t] = await sql<{ id: string }[]>`select id from tenant limit 1`;
  await expect(sql`select public.ticket_close(${ticket}::uuid, 'Asha (test)', '  ')`).rejects.toThrow(/say why/);
  const [x] = await sql<{ state: string }[]>`select state from ticket where id = ${ticket} and tenant_id = ${t.id}`;
  expect(x.state).toBe("open");
});
