/**
 * U280 — daycare and clubs at one campus, and the office's Tell parents (ADR 0280). Never layout.
 *   1 the parent's daycare page says it, offers no other campus, takes the booking at that campus and leads on to what to pay
 *   2 the clubs page says it too
 *   3 the Fees page shows what is coming up with its total and also what is already due
 *   4 the office's Tell parents tab: the family's message, one WhatsApp button that opens the chat with the message and a link
 *     that signs that parent in; the family then counts as sent; looking at the list makes no link
 *   5 an educator can open neither the button's address nor a payment's screenshot
 * Made-up rows only (tests/care-rows.ts); the school's `care.campus` setting is put back.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aCare, forgetCare, liveBooking, monthName, officeBooks, ym, type CareRows } from "./care-rows";
import { parentSignedIn, signedOut } from "./parent-desk-rows";
import { aPerson, forgetPerson } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U280${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const EDUCATOR = { email: `u280-educator-${TAG.toLowerCase()}@cornerstone.test`, name: "U280 Educator", role: "educator", classes: [] };
const PASSWORD = "u280-a-long-test-password";
let d: CareRows;
let was: { value: unknown }[];
let phone: string;
const NOTE = () => `From ${monthName(d.nextMonth)}, daycare and clubs will run only at our Neev campus.`;

test.beforeAll(async () => {
  d = await aCare(sql, TAG);
  [{ phone }] = await sql<{ phone: string }[]>`select phone from pii.parent where parent_id = ${d.mother}`;
  // last month's week at the other campus, so "Same as" has one to bring
  await officeBooks(sql, d, d.riya, d.gurukul, d.thisMonth, [1, 2, 3, 4, 5].map((weekday) => ({ weekday, starts_at: "13:30", ends_at: "17:30" })));
  // an older school fee that is due, more than the family has paid
  await sql`
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, label, amount, due_on, recorded_by)
    values (${d.tenant}, ${d.plan}, ${d.family}, ${d.arjun}, 'instalment', 9, 'Older fee', 60000, internal.school_day(${d.tenant}, now()) - 1, 'a browser test')`;
  was = await sql<{ value: unknown }[]>`select value from config where tenant_id = ${d.tenant} and key = 'care.campus'`;
  await sql`
    insert into config (tenant_id, key, value, description) values (${d.tenant}, 'care.campus', ${sql.json({ campus_id: d.neev, from: d.nextMonth })}, 'a browser test')
    on conflict (tenant_id, key) do update set value = excluded.value`;
  await aPerson(sql, { ...EDUCATOR, password: PASSWORD });
});
test.afterAll(async () => {
  if (was[0]) await sql`update config set value = ${sql.json(was[0].value as postgres.JSONValue)} where tenant_id = ${d.tenant} and key = 'care.campus'`;
  else await sql`delete from config where tenant_id = ${d.tenant} and key = 'care.campus'`;
  await forgetCare(sql, d);
  await forgetPerson(sql, EDUCATOR.email);
  await sql.end();
});

test("1. the daycare page offers only the one campus, and a booking there leads on to the total @core", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, phone);
  const page = await context.newPage();
  await page.goto(`/parent/care/${ym(d.nextMonth)}/${d.riya}`);
  await expect(page.getByText(NOTE())).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(0);
  await page.getByRole("button", { name: `Same as ${monthName(d.thisMonth)}` }).click();
  await expect(page.getByText("₹8,000 = 4 × ₹2,000")).toBeVisible();
  await page.getByRole("button", { name: `Book ${monthName(d.nextMonth)}` }).click();
  await expect(page.getByText(/^Booked\./)).toBeVisible();
  expect(await liveBooking(sql, d.riya, d.nextMonth)).toMatchObject({ status: "booked", fee: "8000.00", campus_id: d.neev, by_office: false });
  await page.getByRole("link", { name: "See your total and how to pay" }).click();
  await expect(page).toHaveURL(/\/parent\/pay$/);
  await context.close();
});

test("2. the clubs page says it too", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, phone);
  const page = await context.newPage();
  await page.goto("/parent/care/clubs");
  await expect(page.getByText(NOTE())).toBeVisible();
  await context.close();
});

test("3. what is coming up shows with its total beside what is already due", async ({ browser }) => {
  const [{ due, last }] = await sql<{ due: number; last: boolean }[]>`
    select (select due_now from pii.parent_account(${d.mother}))::float8 as due, internal.school_day(${d.tenant}, now()) = ${d.nextMonth}::date - 1 as last`;
  expect(due).toBeGreaterThan(0);
  const context = await parentSignedIn(browser, d.mother, phone);
  const page = await context.newPage();
  await page.goto("/parent/pay");
  const main = page.getByRole("main");
  await expect(main.getByText(/Due now\s*₹/)).toBeVisible();
  // on a month's last day next month's daycare is itself due now
  if (!last) {
    await expect(main.getByText(/Coming up, which you can pay now\s*₹8,000/)).toBeVisible();
    await expect(main.getByRole("list", { name: "Coming up" }).getByRole("listitem")).toContainText(`Daycare, ${monthName(d.nextMonth, true)}`);
  }
  // the payment form stays inside its card on a phone
  await page.setViewportSize({ width: 390, height: 844 });
  const over = await page.locator("[data-claim-form]").evaluate((f) => Math.max(...[...f.querySelectorAll("input")].map((i) => i.getBoundingClientRect().right)) - f.getBoundingClientRect().right);
  expect(over).toBeLessThanOrEqual(1);
  await context.close();
});

test("4. Tell parents: one press opens the parent's chat with the message and a link that signs them in @core", async ({ page, browser }) => {
  const links = async () => (await sql<{ n: number }[]>`select count(*)::int as n from parent_wa_link where parent_id = ${d.mother}`)[0].n;
  await page.goto(`/fees/care?show=tell&month=${ym(d.nextMonth)}&q=Priya${TAG}`);
  const region = page.getByRole("region", { name: "Tell parents" });
  const row = region.getByRole("row").filter({ hasText: `Riya${TAG}` });
  await expect(row).toContainText("Daycare, by parent");
  await expect(row).toContainText("Not sent");
  expect(await links()).toBe(0);
  const href = await row.getByRole("link", { name: `WhatsApp Priya${TAG}` }).getAttribute("href");
  const res = await page.request.get(href!, { maxRedirects: 0 });
  expect(res.status()).toBe(307);
  const to = new URL(res.headers()["location"]);
  expect(to.origin + to.pathname).toBe(`https://wa.me/91${phone.replace(/\D/g, "").slice(-10)}`);
  const text = to.searchParams.get("text")!;
  expect(text).toContain(`Hello Priya${TAG},`);
  expect(text).toContain(`We have kept ${monthName(d.nextMonth)} places for Riya${TAG}, on the same days as ${monthName(d.thisMonth)}.`);
  expect(text).toContain(`From ${monthName(d.nextMonth)}, daycare and all clubs will be only at our Neev campus.`);
  expect(text).not.toMatch(/[{}]/);
  expect(await links()).toBe(1);

  const token = text.match(/\/login\/parent\/open\?token=([\w-]+)/)![1];
  const out = await signedOut(browser);
  const parent = await out.newPage();
  await parent.goto(`/login/parent/open?token=${token}`);
  await parent.getByRole("button", { name: "Open my family's page" }).click();
  await expect(parent).toHaveURL(/\/parent$/);
  await expect(parent.getByText(`Riya${TAG}`).first()).toBeVisible();
  await out.close();

  await page.goto(`/fees/care?show=tell&month=${ym(d.nextMonth)}&told=yes&q=Riya${TAG}`);
  await expect(page.getByRole("region", { name: "Tell parents" }).getByRole("row").filter({ hasText: `Riya${TAG}` })).toContainText(`Priya${TAG} opened it`);
});

test("5. an educator is refused the link and the screenshot", async ({ browser }) => {
  const context = await signedOut(browser);
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("School email").fill(EDUCATOR.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).toHaveURL(/\/my-day$/);
  const made = (await sql<{ n: number }[]>`select count(*)::int as n from parent_wa_link where parent_id = ${d.mother}`)[0].n;
  expect((await page.request.get(`/fees/care/invite/${d.mother}`, { maxRedirects: 0 })).status()).toBe(403);
  expect((await page.request.get(`/fees/care/shot/${d.mother}`, { maxRedirects: 0 })).status()).toBe(403);
  expect((await sql<{ n: number }[]>`select count(*)::int as n from parent_wa_link where parent_id = ${d.mother}`)[0].n).toBe(made);
  await context.close();
});
