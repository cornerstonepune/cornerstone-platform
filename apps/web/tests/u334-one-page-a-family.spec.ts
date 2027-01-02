/**
 * U334 — everything for one family from its own page (ADR 0334; Nimish, 2 Jan 2027: "all of that should be there in like one simple place, one page").
 * Never layout. Each thing that waits is under Open now with its next step, and the page itself answers:
 *   1 a week not booked yet: booked for the parent who said yes
 *   2 a payment a parent says they made: "It is not there" says why to the parent, "Yes, it has come" records it; then its receipt is the next
 *     thing, and once the parent's WhatsApp was opened it is in What happened and no longer waits
 *   3 a cheque is marked cleared, and a fee somebody reverses stays in What happened with why
 *   4 what the family asked is answered, and the ticket closes
 * Made-up rows only (tests/care-rows.ts). Nothing is sent to anyone.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aCare, forgetCare, liveBooking, monthName, ym, type CareRows } from "./care-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U334${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: CareRows;
let was: unknown;

test.beforeAll(async () => {
  d = await aCare(sql, TAG);
  [{ value: was }] = await sql<{ value: unknown }[]>`select value from config where tenant_id = ${d.tenant} and key = 'care.late_close'`;
  // this month is still open to parents tomorrow, and last month's week waits for a yes
  await sql`
    insert into config (tenant_id, key, value, description)
    values (${d.tenant}, 'care.late_close', jsonb_build_object(${ym(d.thisMonth)}::text, (internal.school_day(${d.tenant}, now()) + 1)::text), 'a browser test')
    on conflict (tenant_id, key) do update set value = excluded.value`;
  await sql`update pii.child set birthday = (${d.thisMonth}::date - interval '5 years')::date where child_id = ${d.riya}`;
  const [{ id }] = await sql<{ id: string }[]>`
    insert into care_booking (tenant_id, child_id, campus_id, month, version, status, by_office, recorded_by)
    values (${d.tenant}, ${d.riya}, ${d.neev}, ${d.thisMonth}, 1, 'proposed', true, 'a browser test') returning id`;
  await sql`
    insert into care_booking_slot (tenant_id, booking_id, weekday, starts_at, ends_at, from_on, to_on)
    select ${d.tenant}, ${id}, w, '15:00', '17:00', ${d.thisMonth}::date, (${d.thisMonth}::date + interval '1 month - 1 day')::date from generate_series(1, 5) w`;
});
test.afterAll(async () => {
  await sql`update config set value = ${sql.json(was as postgres.JSONValue)} where tenant_id = ${d.tenant} and key = 'care.late_close'`;
  await forgetCare(sql, d);
  await sql.end();
});
const open = (page: Page, words: string | RegExp) => page.getByRole("region", { name: "Open now" }).getByRole("article").filter({ hasText: words });
const story = (page: Page, words: string | RegExp) => page.getByRole("region", { name: "What happened" }).getByRole("row").filter({ hasText: words });
const home = () => `/setup/families/${d.family}`;
const says = async (amount: number, utr: string) =>
  (await sql<{ id: string }[]>`select pii.parent_claim_payment(${d.mother}, ${amount}, internal.school_day(${d.tenant}, now()), ${utr}, gen_random_uuid(), 'care')::text as id`)[0].id;
const stateOf = async (claim: string) => (await sql<{ status: string; reason: string | null }[]>`select status, reason from pii.payment_claim where id = ${claim}`)[0];

test("1. a week the parent said yes to is booked where the family is", async ({ page }) => {
  await page.goto(home());
  const week = open(page, `Daycare for ${monthName(d.thisMonth)}, Riya${TAG}`);
  await expect(week.getByRole("link", { name: `Send booking link to Priya${TAG}` })).toHaveAttribute("href", `/fees/care/invite/${d.mother}?month=${ym(d.thisMonth)}`);
  await week.getByRole("button", { name: "Book it for them" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Book for / }).click();
  await expect(page).toHaveURL(new RegExp(`${home()}\\?`));
  await expect(page.getByText("Booking changed.")).toBeVisible();
  expect(await liveBooking(sql, d.riya, d.thisMonth)).toMatchObject({ status: "booked", by_office: true });
  await expect(open(page, `Daycare for ${monthName(d.thisMonth)}, Riya${TAG}`)).toHaveCount(0);
  await expect(story(page, `Daycare booked for ${monthName(d.thisMonth)}`)).toHaveCount(1);
});

test("2. a payment the parent says they made is refused or recorded there, and its receipt is next", async ({ page }) => {
  const wrong = await says(111, `NO${TAG}`);
  await page.goto(home());
  await open(page, `NO${TAG}`).getByRole("button", { name: "It is not there" }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("Not in the bank yet");
  await page.getByRole("dialog").getByRole("button", { name: "Say it has not come" }).click();
  await expect(open(page, `NO${TAG}`)).toHaveCount(0);
  expect(await stateOf(wrong)).toEqual({ status: "rejected", reason: "Not in the bank yet" });

  const right = await says(500, `YES${TAG}`);
  await page.goto(home());
  await open(page, `YES${TAG}`).getByRole("button", { name: "Yes, it has come" }).click();
  await page.getByRole("dialog").getByLabel("Amount the bank shows (₹)").fill("450");
  await page.getByRole("dialog").getByRole("button", { name: "Record the payment" }).click();
  await expect(page.getByText(/₹450 recorded for the /)).toBeVisible();
  expect(await stateOf(right)).toMatchObject({ status: "accepted" });
  await expect(story(page, `YES${TAG}`)).toContainText("₹450");
  // receipts go out only where the school gives them (config `receipts.on`)
  const [{ no }] = await sql<{ no: string | null }[]>`select receipt_no as no from fee_payment where family_id = ${d.family} and reference = ${`YES${TAG}`}`;
  if (!no) return;
  const send = await open(page, "Receipt to send, ₹450").getByRole("link", { name: `Send receipt to Priya${TAG}` }).getAttribute("href");
  expect((await page.request.get(send!, { maxRedirects: 0 })).status()).toBe(307);
  await page.reload();
  await expect(open(page, "Receipt to send, ₹450")).toHaveCount(0);
  await expect(story(page, `Receipt ${no} opened on WhatsApp for Priya${TAG}`)).toHaveCount(1);
});

test("3. a cheque clears there, and a reversed fee stays in what happened", async ({ page }) => {
  const [{ id }] = await sql<{ id: string }[]>`
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, one_time_code, label, amount, due_on, recorded_by)
    values (${d.tenant}, ${d.plan}, ${d.family}, ${d.riya}, 'one_time', ${`trip_${TAG.toLowerCase()}`}, ${`Trip ${TAG}`}, 700, internal.school_day(${d.tenant}, now()) + 20, 'a browser test') returning id::text`;
  await page.goto(home());
  await page.getByRole("button", { name: "Record a payment" }).first().click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Amount (₹)").fill("300");
  await form.getByRole("radio", { name: "Cheque" }).check();
  await form.getByLabel("Reference (UTR, cheque or receipt no.)").fill(`CHQ${TAG}`);
  await form.getByRole("button", { name: "Save payment" }).click();
  const cheque = open(page, "Cheque of ₹300");
  await cheque.getByRole("button", { name: "Cleared" }).click();
  await expect(open(page, "Cheque of ₹300")).toHaveCount(0);
  await expect(story(page, `CHQ${TAG}`)).toContainText("Cleared");

  const [{ year }] = await sql<{ year: string }[]>`select year_label as year from fee_plan where id = ${d.plan}`;
  await page.goto(`${home()}?year=${year}`);
  await page.getByRole("region", { name: "Fees", exact: true }).getByRole("row").filter({ hasText: "School fees" }).filter({ hasText: `Riya${TAG}` }).getByRole("button", { name: /^(Change|Instalments)$/ }).click();
  const line = page.getByRole("dialog", { name: /^School fees/ }).getByRole("row").filter({ hasText: `Trip ${TAG}` });
  await line.getByRole("button", { name: "Reverse" }).click();
  const why = page.getByRole("dialog", { name: `Reverse Trip ${TAG}` });
  await why.getByRole("textbox").fill("The trip is off");
  await why.getByRole("button", { name: "Review" }).click();
  await why.getByRole("button", { name: /^Confirm/ }).click();
  await expect(page.getByText("Reversed.", { exact: true })).toBeVisible();
  await expect(story(page, `Fee taken off: Trip ${TAG}`)).toContainText("The trip is off");
  expect((await sql`select 1 from fee_charge where reverses = ${id}`).length).toBe(1);
});

test("4. what the family asked is answered there, and the ticket closes", async ({ page }) => {
  const body = `Which gate after lunch ${TAG}?`;
  await page.goto(home());
  await page.getByRole("button", { name: "Raise a ticket" }).click();
  const form = page.getByRole("form", { name: "Raise a ticket" });
  await form.getByRole("combobox", { name: "What is it about?" }).selectOption("injury");
  await form.getByRole("textbox", { name: "What did they say?" }).fill(body);
  await form.getByRole("button", { name: "Raise the ticket" }).click();
  await expect(page.getByText(/^Ticket raised\./)).toBeVisible();
  const card = open(page, body);
  await card.getByRole("button", { name: "Answer" }).click();
  await page.getByRole("dialog").getByRole("textbox", { name: "Your answer" }).fill("The side gate");
  await page.getByRole("dialog").getByRole("button", { name: /^Answer .* and close$/ }).click();
  await expect(page.getByText(/^Answered\. The parent reads it/)).toBeVisible();
  await expect(open(page, body)).toHaveCount(0);
  await expect(story(page, body)).toContainText("The side gate");
  const [kept] = await sql<{ answer: string; state: string }[]>`select r.answer, t.state from pii.parent_request r join ticket t on t.request_id = r.id where r.parent_id in (select id from parent where family_id = ${d.family}) and r.body = ${body}`;
  expect(kept).toEqual({ answer: "The side gate", state: "resolved" });
});
