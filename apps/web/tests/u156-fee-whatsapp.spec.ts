/**
 * U156 — the fee desk's WhatsApp reminder (ADR 0151; Nimish 7 Dec 2026: "an option to send WhatsApp directly"). Checks, never layout:
 *   1 a family with money past its date: its panel offers one "WhatsApp <parent>" link per parent with a phone, opening that
 *     parent's chat with the engine's reminder (the click-list's words, ADR 0158) for what is due now; the row's WhatsApp
 *     action leads to the same chat
 *   2 a family with an open fee check is held: the panel says so and offers no chat
 *   3 an educator is refused
 * Nothing is sent: the link opens WhatsApp with the message typed, and the office presses send.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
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

test("1. the panel and the row open each parent's chat with the reminder for what is due now", async ({ page }) => {
  await page.goto(`/fees?year=2027-28&q=${TAG}L&drawer=${late.family}`);
  const panel = page; // the open panel is the only place a parent's chat is named
  const link = panel.getByRole("link", { name: `WhatsApp Priya${TAG}L` });
  await expect(link).toHaveAttribute("href", chat(late.phone));
  const text = decodeURIComponent((await link.getAttribute("href"))!.split("?text=")[1]);
  expect(text).toContain(`Hello Priya${TAG}L,`);
  expect(text).toContain("Balance due: ₹15,000");
  await expect(panel.getByRole("link", { name: `WhatsApp Nikhil${TAG}L` })).toHaveCount(0); // no phone, no chat

  await page.goto(`/fees?year=2027-28&q=${TAG}L`);
  const row = page.getByRole("region", { name: "All families" }).getByRole("row").filter({ hasText: `Priya${TAG}L Testfamily` });
  const href = await row.getByRole("link", { name: /^Remind/ }).getAttribute("href"); // a row action is a word (ADR 0185 item 8)
  const res = await page.request.get(href!, { maxRedirects: 0 });
  expect(res.status()).toBeGreaterThanOrEqual(300);
  expect(res.status()).toBeLessThan(400);
  expect(res.headers()["location"]).toMatch(chat(late.phone));
});

test("2. a family with an open fee check is held: no chat is offered", async ({ page }) => {
  await page.goto(`/fees?year=2027-28&q=${TAG}H&drawer=${held.family}`);
  const panel = page; // the open panel is the only place a parent's chat is named
  await expect(panel.getByText("Reminder held: this family needs a check first.")).toBeVisible();
  await expect(panel.getByRole("link", { name: /^WhatsApp/ })).toHaveCount(0);
});

test("3. an educator is refused and gets no chat", async ({ browser }) => {
  const context = await signedInAs(browser, "educator", { width: 1280, height: 800 });
  const page = await context.newPage();
  await page.goto(`/fees?year=2027-28&q=${TAG}L&drawer=${late.family}`);
  await expect(page.getByRole("heading", { name: "Not one of your classes" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^WhatsApp/ })).toHaveCount(0);
  await context.close();
});
