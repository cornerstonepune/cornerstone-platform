/**
 * U163, hidden — SO-care's booking page holds the money and access rules (ticket #1135; ADR 0159 items 2, 3, 7, 11):
 *   a another family's child opens nothing of that child by its id, and a form sent with another family's child books nothing
 *   b once the window has closed, a parent's booking is refused, even from a page opened while it was open
 *   c the fee is the database's, by the child's age: 1 year 11 months, Monday to Friday 9:00 to 17:30 → 8.5 × ₹2,200 = ₹18,700
 * Made-up rows only (tests/care-rows.ts).
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aCare, forgetCare, holdWindow, liveBooking, monthName, ym, type CareRows } from "../care-rows";
import { parentSignedIn } from "../parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U163H${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: CareRows;
let otherChild: string;

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
async function typeWeek(page: Page, from: string, to: string) {
  for (const day of DAYS) {
    await page.getByLabel(`${day} from`, { exact: true }).fill(from);
    await page.getByLabel(`${day} to`, { exact: true }).fill(to);
  }
}

test.beforeAll(async () => {
  d = await aCare(sql, TAG);
  otherChild = d.other.riya;
  await sql`update pii.child set birthday = (${d.nextMonth}::date - interval '5 years')::date where child_id = ${otherChild}`;
});
test.afterAll(async () => {
  await holdWindow(sql, d.tenant, 31);
  await forgetCare(sql, d);
  await sql.end();
});

test("a. another family's child: nothing shown by its id, and nothing booked by a changed form", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  const res = await page.goto(`/parent/care/${ym(d.nextMonth)}/${otherChild}`);
  expect(res?.status()).toBeLessThan(500);
  await expect(page.getByText("This child is not on your family's record.")).toBeVisible();
  expect(await page.content()).not.toContain(`RiyaX${TAG}`);
  await expect(page.getByRole("button", { name: `Book ${monthName(d.nextMonth)}` })).toHaveCount(0);

  // the family's own child's page, its form pointed at the other family's child before it is sent
  await page.goto(`/parent/care/${ym(d.nextMonth)}/${d.riya}`);
  await page.getByRole("radio", { name: "Neev" }).check();
  await typeWeek(page, "13:30", "17:30");
  await page.evaluate((id) => {
    for (const el of document.querySelectorAll<HTMLInputElement>('input[name="child"]')) el.value = id;
  }, otherChild);
  await page.getByRole("button", { name: `Book ${monthName(d.nextMonth)}` }).click();
  await page.waitForLoadState("networkidle");
  expect(await liveBooking(sql, otherChild, d.nextMonth)).toBeNull();
  expect(await page.content()).not.toContain(`RiyaX${TAG}`);
  await context.close();
});

test("b. once the window has closed, a parent's booking is refused and nothing is booked", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto(`/parent/care/${ym(d.nextMonth)}/${d.riya}`);
  await page.getByRole("radio", { name: "Neev" }).check();
  await typeWeek(page, "13:30", "17:30");
  await holdWindow(sql, d.tenant, 0); // next month's window now closed on the last day of last month
  try {
    await page.getByRole("button", { name: `Book ${monthName(d.nextMonth)}` }).click();
    await expect(page.getByText("message the school on WhatsApp")).toBeVisible();
    expect(await liveBooking(sql, d.riya, d.nextMonth)).toBeNull();
    await expect(page.getByRole("button", { name: `Book ${monthName(d.nextMonth)}` })).toHaveCount(0);
  } finally {
    await holdWindow(sql, d.tenant, 31);
  }
  await context.close();
});

test("c. the fee is the database's, by the child's age in the month", async ({ browser }) => {
  // 1 year 11 months on the day before next month's 1st: the 1.5 to 3 years row, ₹2,200 a month per daily hour
  await sql`update pii.child set birthday = (${d.nextMonth}::date - interval '24 months' + interval '10 days')::date where child_id = ${d.riya}`;
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto(`/parent/care/${ym(d.nextMonth)}/${d.riya}`);
  await page.getByRole("radio", { name: "Gurukul" }).check();
  await typeWeek(page, "09:00", "17:30");
  await expect(page.getByText("8.5 hours a day")).toBeVisible();
  await expect(page.getByText(/₹18,700/).first()).toBeVisible();
  await page.getByRole("button", { name: `Book ${monthName(d.nextMonth)}` }).click();
  await expect(page.getByText("Booked. You can still change it")).toBeVisible();
  expect(await liveBooking(sql, d.riya, d.nextMonth)).toMatchObject({ status: "booked", fee: "18700.00", campus_id: d.gurukul });
  await context.close();
});
