/**
 * U156 — the fee desk's WhatsApp reminder (ADR 0151; Nimish 7 Dec 2026: "an option to send WhatsApp directly"). Checks, never layout:
 *   1 a family with money past its date: its page offers each parent with a phone their invoice, opening that parent's chat with
 *     the engine's reminder (the click-list's words, ADR 0158) for what is due now; the row's Remind leads to the same chat
 *   2 a family with an open fee check is held: its page says so and offers no chat
 *   3 an educator is refused
 * Nothing is sent: the link opens WhatsApp with the message typed, and the office presses send.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { messageAbout, openNow } from "./family-page";
import { aFamilyDue, forgetFees, type FeeRows } from "./fee-rows";
import { inventoryRows, signedInAs } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U156${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let late: FeeRows;
let held: FeeRows;

test.beforeAll(async () => {
  await inventoryRows(sql);
  late = await aFamilyDue(sql, `${TAG}L`, -10, 20000, 5000); // 15,000 past its date
  held = await aFamilyDue(sql, `${TAG}H`, -10, 20000, 0);
  await sql`
    insert into fee_check (tenant_id, plan_id, family_id, child_id, reason, raised_by)
    values (${held.tenant}, ${held.plan}, ${held.family}, ${held.riya}, ${`sheet says 0 ${TAG}`}, 'a browser test')`;
});
test.afterAll(async () => {
  for (const x of [late, held]) await forgetFees(sql, x);
  await sql.end();
});

const chat = (phone: string) => new RegExp(`^https://wa\\.me/91${phone}\\?text=`);

test("1. the family's page and the row open each parent's chat with the reminder for what is due now", async ({ page }) => {
  await page.goto(`/setup/families/${late.family}`);
  const open = openNow(page, "₹15,000 to pay");
  const at = await open.getByRole("link", { name: `Send invoice to Priya${TAG}L` }).getAttribute("href");
  const went = await page.request.get(at!, { maxRedirects: 0 });
  expect(went.headers()["location"]).toMatch(chat(late.phone));
  const text = decodeURIComponent(went.headers()["location"].split("?text=")[1]);
  expect(text).toContain(`Hello Priya${TAG}L,`);
  expect(text).toContain("Balance due: ₹15,000");
  await expect(open.getByRole("link", { name: new RegExp(`Nikhil${TAG}L`) })).toHaveCount(0); // no phone, no chat

  await page.goto(`/fees?year=2027-28&q=${TAG}L`);
  const row = page.getByRole("region", { name: "All families" }).getByRole("row").filter({ hasText: `Priya${TAG}L Testfamily` });
  const href = await row.getByRole("link", { name: /^Remind/ }).getAttribute("href"); // a row action is a word (ADR 0185 item 8)
  const res = await page.request.get(href!, { maxRedirects: 0 });
  expect(res.status()).toBeGreaterThanOrEqual(300);
  expect(res.status()).toBeLessThan(400);
  expect(res.headers()["location"]).toMatch(chat(late.phone));
});

test("2. a family with an open fee check is held: no chat is offered", async ({ page }) => {
  await page.goto(`/setup/families/${held.family}`);
  await expect(openNow(page, "need a check")).toContainText("No reminder goes to this family until it is checked.");
  await expect(openNow(page, "₹20,000 to pay")).toBeVisible();
  await expect(page.getByRole("region", { name: "Open now" }).getByRole("link", { name: /^(Send invoice|Remind)/ })).toHaveCount(0);
  const box = await messageAbout(page, held.family, "Fee reminder");
  await expect(box.getByRole("link", { name: /WhatsApp/ })).toHaveCount(0);
});

test("3. an educator is refused and gets no chat", async ({ browser }) => {
  const context = await signedInAs(browser, "educator", { width: 1280, height: 800 });
  const page = await context.newPage();
  for (const at of [`/setup/families/${late.family}`, `/fees?year=2027-28&q=${TAG}L`]) {
    await page.goto(at);
    await expect(page.getByRole("heading", { name: "Not one of your classes" })).toBeVisible();
    await expect(page.getByRole("link", { name: /^(Send invoice|Remind)|WhatsApp/ })).toHaveCount(0);
  }
  const went = await context.request.get(`/fees/${late.family}/whatsapp?parent=0`, { maxRedirects: 0 });
  expect(went.headers()["location"] ?? "").not.toContain("wa.me");
  await context.close();
});
