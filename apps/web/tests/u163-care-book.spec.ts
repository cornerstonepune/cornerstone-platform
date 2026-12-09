/**
 * U163 — SO-care frames 4 and 5: a parent books next month's daycare for a child at /parent/care/<YYYY-MM>/<child id>
 * (ticket #1135; ADR 0159). Never layout. The checks:
 *   1 from /parent, "Book <Month>" opens the child's month by id (no name in the address); the week typed shows its hours
 *     and the fee as typed (18 hours a week, 3.6 hours a day, ₹7,200 for a child over 3); "Book <Month>" books it, as the
 *     database's own fee, and /parent then offers "Change <Month>"
 *   2 "Same as <last month>" fills the week from last month's booking; a time that ends before it starts is refused in words
 *     and nothing is booked
 *   3 a month whose window has closed says so and sends the parent to WhatsApp; no Book button
 * Made-up rows only (tests/care-rows.ts); the parent's cookie is signed as the site signs it.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aCare, forgetCare, liveBooking, monthName, officeBooks, ym, type CareRows } from "./care-rows";
import { parentSignedIn } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U163${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: CareRows;

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
// Mon, Wed, Fri four hours; Tue, Thu three (around a club hour): 18 hours a week, 3.6 a day, 3.6 × ₹2,000 = ₹7,200
const WEEK = DAYS.map((_, i) => ({ weekday: i + 1, starts_at: "13:30", ends_at: i % 2 ? "16:30" : "17:30" }));

async function typeWeek(page: Page, week = WEEK) {
  for (const s of week) {
    await page.getByLabel(`${DAYS[s.weekday - 1]} from`, { exact: true }).fill(s.starts_at);
    await page.getByLabel(`${DAYS[s.weekday - 1]} to`, { exact: true }).fill(s.ends_at);
  }
}

test.beforeAll(async () => {
  d = await aCare(sql, TAG);
});
test.afterAll(async () => {
  await forgetCare(sql, d);
  await sql.end();
});

test("1. a parent books next month's daycare and sees the hours and the fee @core", async ({ browser }) => {
  const next = monthName(d.nextMonth);
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent");
  const book = page.locator(`a[href="/parent/care/${ym(d.nextMonth)}/${d.riya}"]`);
  await expect(book).toHaveText(`Book ${next}`);
  await book.click();
  await expect(page).toHaveURL(new RegExp(`/parent/care/${ym(d.nextMonth)}/${d.riya}$`));
  await expect(page.getByRole("heading", { level: 1 })).toContainText(`Riya${TAG}`);
  await expect(page.getByText(`Daycare, ${monthName(d.nextMonth, true)}`)).toBeVisible();
  await page.getByRole("radio", { name: "Neev" }).check();
  await typeWeek(page);
  await expect(page.getByText("3.6 hours a day")).toBeVisible();
  await expect(page.getByText("18 hours a week")).toBeVisible();
  await expect(page.getByText(/₹7,200/).first()).toBeVisible();
  await page.getByRole("button", { name: `Book ${next}` }).click();
  await expect(page.getByText("Booked. You can still change it")).toBeVisible();
  const held = await liveBooking(sql, d.riya, d.nextMonth);
  expect(held).toMatchObject({ status: "booked", fee: "7200.00", campus_id: d.neev, by_office: false });
  await page.goto("/parent");
  await expect(page.locator(`a[href="/parent/care/${ym(d.nextMonth)}/${d.riya}"]`)).toHaveText(`Change ${next}`);
  await context.close();
});

test("2. Same as last month fills the week; a time that ends before it starts is refused in words", async ({ browser }) => {
  // Arjun's month this month, booked by the office: Monday to Friday 9:00 to 12:00 at Gurukul
  await sql`update pii.child set birthday = '2019-03-04' where child_id = ${d.arjun}`;
  await officeBooks(sql, d, d.arjun, d.gurukul, d.thisMonth, DAYS.map((_, i) => ({ weekday: i + 1, starts_at: "09:00", ends_at: "12:00" })));
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto(`/parent/care/${ym(d.nextMonth)}/${d.arjun}`);
  await page.getByRole("button", { name: `Same as ${monthName(d.thisMonth)}` }).click();
  await expect(page.getByLabel("Monday from", { exact: true })).toHaveValue("09:00");
  await expect(page.getByLabel("Friday to", { exact: true })).toHaveValue("12:00");
  await expect(page.getByRole("radio", { name: "Gurukul" })).toBeChecked();
  await expect(page.getByText("3 hours a day")).toBeVisible();
  await page.getByLabel("Monday from", { exact: true }).fill("17:30");
  await page.getByLabel("Monday to", { exact: true }).fill("13:30");
  await page.getByRole("button", { name: `Book ${monthName(d.nextMonth)}` }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("A time ends before it starts.");
  expect(await liveBooking(sql, d.arjun, d.nextMonth)).toBeNull();
  await context.close();
});

test("3. a month whose window has closed says so and sends the parent to WhatsApp", async ({ browser }) => {
  // this month's window closed at the end of last month at the latest; Arjun holds the office's booking from test 2
  const month = monthName(d.thisMonth);
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto(`/parent/care/${ym(d.thisMonth)}/${d.arjun}`);
  await expect(page.getByText(`${month} bookings closed on`)).toBeVisible();
  await expect(page.getByText("message the school on WhatsApp")).toBeVisible();
  await expect(page.getByText(/Booked: Gurukul, 3 h a day/)).toBeVisible();
  await expect(page.getByRole("button", { name: `Book ${month}` })).toHaveCount(0);
  await expect(page.getByLabel("Monday from", { exact: true })).toHaveCount(0);
  await context.close();
});
