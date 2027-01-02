/**
 * U252 — the figures the live review of 17-18 Dec found wrong say what is true. Content only, never layout:
 *   1 Families: a fee year's column calls late only what is already due and unpaid ("₹25,000 late"), and the rest of the year
 *     "to come", never the whole balance "late" (live: "₹1,10,000 late" when only the ₹25,000 seat confirmation was)
 *   2 the parent's Fees page and Home show each fee year on its own (2026-27 and 2027-28), never the two added up as "the year"
 *     (live: "Fees for the year ₹2,28,000" = 2026-27 + January daycare + all of 2027-28)
 *   3 Parents' tickets: an open ticket with no reply is "waiting on us" on the page, as the Parents badge counts it, even when
 *     the WhatsApp chat itself last had the school's word (live: badge 4, page "No parent is waiting")
 * Made-up rows only (tests/pay-rows.ts, tests/desk-rows.ts); nothing is paid or sent.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { CHATWOOT_PORT } from "../playwright.config";
import { CHATS, deskRows, EDUCATOR, LABEL_A, signedIn } from "./desk-rows";
import { inventoryRows } from "./inventory-fixtures";
import { parentSignedIn } from "./parent-desk-rows";
import { aPay, dayFrom, forgetPay, type PayRows } from "./pay-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U252${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const ANSWERED = 9252; // a chat of K2 U162A whose last message is the school's, with an open ticket nobody marked replied
let d: PayRows;

test.beforeAll(async () => {
  await inventoryRows(sql);
  // tests/pay-rows.ts, 2027-28: seat confirmations ₹25,000 (10 days ago) + ₹25,000 (5 days ago), ₹52,500 in 30 days, ₹10,000
  // paid. Late now: ₹40,000; to come: ₹52,500.
  d = await aPay(sql, TAG);
  // and a 2026-27 line (a daycare month, say) of ₹11,000 due in 20 days: a second year the family owes on
  await sql`
    insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent, pay_in_full_percent, benefit_cap,
                          late_fee_per_day, referral_amount, switching_months, match_days, rules)
    values (${d.tenant}, '2026-27', '2026-06-01', '2027-05-31', 0, 0, 0, 0, 0, 0, 0, 'copied')
    on conflict (tenant_id, year_label) do nothing`;
  await sql`
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, label, amount, due_on, recorded_by)
    select ${d.tenant}, p.id, ${d.family}, ${d.arjun}, 'instalment', 3, '3rd instalment', 11000, ${await dayFrom(sql, d.tenant, 20)}::date, 'a browser test'
    from fee_plan p where p.tenant_id = ${d.tenant} and p.year_label = '2026-27'`;
});
test.afterAll(async () => {
  await forgetPay(sql, d);
  await sql.end();
});

test("1. Families calls late only what is already due: ₹40,000 late, ₹52,500 to come", async ({ page }) => {
  await page.goto(`/setup/families?q=${TAG}`);
  const row = page.getByRole("region", { name: "All families" }).getByRole("row").filter({ hasText: `Priya${TAG}` });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("₹40,000");
  await expect(row).not.toContainText("₹92,500");
  // the family's own page asks only for what is late, and shows what is still to come as the year's own line (ADR 0334)
  await row.getByRole("link", { name: /Testfamily/ }).first().click();
  const open = page.getByRole("region", { name: "Open now" }).getByRole("article").filter({ hasText: "to pay" });
  await expect(open).toContainText("₹40,000");
  await expect(open).not.toContainText("₹92,500");
  await expect(open).not.toContainText("₹52,500");
});

test("2. the parent's Fees page and Home show each year on its own, never the two added up", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/pay");
  const older = page.getByRole("region", { name: "School fees 2026-27" });
  const newer = page.getByRole("region", { name: "School fees 2027-28" });
  await expect(older).toContainText("₹11,000");
  await expect(newer).toContainText("₹1,02,500");
  await expect(newer).toContainText("₹92,500"); // still to pay on 2027-28 alone
  await expect(page.getByText("This school year")).toHaveCount(0);
  await expect(page.getByText("Fees for the year", { exact: true })).toHaveCount(0);
  await expect(page.getByText("₹1,13,500")).toHaveCount(0); // the two years added up
  await page.goto("/parent");
  await expect(page.getByText("School fees 2026-27")).toBeVisible();
  await expect(page.getByText("School fees 2027-28")).toBeVisible();
  await expect(page.getByText("This school year")).toHaveCount(0);
  await context.close();
});

test("3. an open ticket with no reply is waiting on the page, though its chat last had the school's word", async ({ browser }) => {
  await deskRows(sql);
  const now = Math.floor(Date.now() / 1000);
  const said = { id: 92521, content: "We will check and come back to you", message_type: 1, private: false, created_at: now - 600, sender_type: "User", sender: { name: "Dev Dill" } };
  const chat = { id: ANSWERED, labels: [LABEL_A, "concern"], status: "open", inbox_id: 3, can_reply: true, timestamp: said.created_at, last_non_activity_message: said, meta: { sender: { name: "Hal Hen's father", phone_number: "+919000016201" } } };
  const state = { conversations: [...CHATS.conversations, chat], messages: { ...CHATS.messages, [ANSWERED]: [{ ...said, id: 92520, message_type: 0, content: "Hal's report card has a wrong name", sender_type: "Contact", sender: { name: "Hal Hen's father" }, created_at: now - 7200 }, said] } };
  const r = await fetch(`http://127.0.0.1:${CHATWOOT_PORT}/__test/state`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(state) });
  expect(r.ok).toBe(true);
  const [t] = await sql<{ id: string }[]>`select id from tenant limit 1`;
  await sql`update ticket set state = 'resolved', resolved_at = now() where conversation = ${ANSWERED} and state = 'open'`;
  const [made] = await sql<{ id: string }[]>`
    insert into ticket (tenant_id, source, conversation, class_label, type_code, level, opened_at, reply_due)
    values (${t.id}, 'whatsapp', ${ANSWERED}, ${LABEL_A}, 'concern', 2, now() - interval '2 hours', now() - interval '10 minutes') returning id::text`;
  await sql`insert into ticket_event (tenant_id, ticket_id, kind, actor) values (${t.id}, ${made.id}, 'opened', 'engine')`;

  const context = await signedIn(browser, EDUCATOR.email);
  const page = await context.newPage();
  await page.goto("/children/parents?show=all"); // together, each row says its state (ADR 0279)
  const row = page.getByRole("row").filter({ hasText: "Hal Hen's father" });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("waiting on us");
  await expect(page.getByText(/No parent .* is waiting/)).toHaveCount(0);
  await sql`update ticket set state = 'resolved', resolved_at = now() where id = ${made.id}`;
  await context.close();
});
