/**
 * U167 — the office's daycare desk, /fees/care (SO-care frames 8–9; ticket #1137; ADR 0159; Karthik, an office role).
 * Three checks, never layout:
 *   1 the payments to check list a parent's claim with what the family owes now; its detail shows the reference and the
 *     date paid; Accept records the amount (the family's balance drops by it) and Reject needs a reason, then keeps it and
 *     moves no money
 *   2 the Bookings tab lists the month's booking: the child, the week, hours a day, the month's fee, not paid; the table
 *     holds no booking form (#1204): a row's Change opens the booking's days and Cancel in the side panel
 *   3 an educator outside the office, and a parent, are refused: no claim, reference or booking shows
 * The rows are tests/care-desk-rows.ts. Claims and money are never deleted; `forgetCareDesk` takes the children out.
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { aCareDesk, balanceOf, dayWords, forgetCareDesk, MONTH, type CareDeskRows } from "./care-desk-rows";
import { parentSignedIn } from "./parent-desk-rows";
import { aPerson, forgetPerson } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U167${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const EDUCATOR = { email: `u167-educator-${TAG.toLowerCase()}@cornerstone.test`, name: "U167 Educator", role: "educator", classes: [] };
const PASSWORD = "u167-a-long-test-password";
let d: CareDeskRows;

test.beforeAll(async () => {
  d = await aCareDesk(sql, TAG);
  await aPerson(sql, { ...EDUCATOR, password: PASSWORD });
});
test.afterAll(async () => {
  await forgetCareDesk(sql, d);
  await forgetPerson(sql, EDUCATOR.email);
  await sql.end();
});

const claimOf = (id: string) =>
  sql<{ status: string; reason: string | null; payment: string | null }[]>`
    select status, reason, fee_payment_id::text as payment from pii.payment_claim where id = ${id}`.then((r) => r[0]);

test("1. a claim shows beside what the family owes now; Accept records it, Reject needs a reason and moves no money", async ({ page }) => {
  await page.goto("/fees/care");
  const queue = page.getByRole("region", { name: "Payments to check" });
  const row = queue.getByRole("row").filter({ hasText: `Priya${TAG} Testfamily` }).filter({ hasText: "₹25,000" });
  await expect(row).toContainText("₹30,000"); // owed now
  await expect(row).toContainText("₹5,000 short");

  await row.getByRole("link", { name: `Priya${TAG} Testfamily` }).click();
  await expect(page).toHaveURL(new RegExp(`[?&]claim=${d.claim}`));
  const detail = page.getByRole("region", { name: "Claim" });
  await expect(detail).toContainText(`UTRC${TAG}`);
  await expect(detail).toContainText("not seen before");
  await expect(detail).toContainText(dayWords(d.paidOn));

  const before = await balanceOf(sql, d.family);
  await detail.getByRole("button", { name: /^Accept/ }).click();
  await expect(page.getByText("Accepted.")).toBeVisible();
  const accepted = await claimOf(d.claim);
  expect(accepted.status).toBe("accepted");
  const [pay] = await sql<{ amount: string; route: string; reference: string; by: string }[]>`
    select amount::text, route, reference, recorded_by as by from fee_payment where id = ${accepted.payment}`;
  expect(pay).toMatchObject({ amount: "25000.00", route: "transfer", reference: `UTRC${TAG}` });
  expect(pay.by).toMatch(/@/);
  expect(await balanceOf(sql, d.family)).toBe(before - 25000);

  await page.goto(`/fees/care?claim=${d.second}`);
  const second = page.getByRole("region", { name: "Claim" });
  await expect(second).toContainText(`UTRD${TAG}`);
  await second.getByRole("button", { name: "Reject" }).click();
  await expect(page.getByText("Say why: nothing was changed.")).toBeVisible();
  expect((await claimOf(d.second)).status).toBe("submitted");

  await page.getByRole("region", { name: "Claim" }).getByLabel("Reason").fill(`No such payment in the bank ${TAG}`);
  await page.getByRole("region", { name: "Claim" }).getByRole("button", { name: "Reject" }).click();
  await expect(page.getByText("Rejected.")).toBeVisible();
  expect(await claimOf(d.second)).toMatchObject({ status: "rejected", reason: `No such payment in the bank ${TAG}`, payment: null });
  expect(await balanceOf(sql, d.family)).toBe(before - 25000);
  await expect(page.getByRole("region", { name: "Payments to check" }).getByRole("row").filter({ hasText: `Priya${TAG} Testfamily` })).toHaveCount(0);
});

test("2. the Bookings tab lists the month's booking with its week, hours a day and fee", async ({ page }) => {
  await page.goto(`/fees/care?show=bookings&month=${MONTH}`);
  const row = page.getByRole("region", { name: "Bookings" }).getByRole("row").filter({ hasText: `RiyaB${TAG} Testfamily` });
  await expect(row).toContainText("Neev");
  await expect(row).toContainText("Mon–Fri 1:30–5:30");
  await expect(row.getByRole("cell", { name: "4", exact: true })).toBeVisible(); // hours a day
  await expect(row).toContainText("₹8,000");
  await expect(row).toContainText("Not paid");
  // #1204: the table is for scanning; the booking's time form lives in the side panel the row's Change opens
  await expect(page.getByRole("region", { name: "Bookings" }).getByRole("table").locator("input[type=time]")).toHaveCount(0);
  await row.getByRole("link", { name: `Change booking of RiyaB${TAG} Testfamily` }).click();
  await expect(page.getByRole("button", { name: `Change booking of RiyaB${TAG} Testfamily` })).toBeVisible();
});

async function educatorSignedIn(browser: Browser) {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("School email").fill(EDUCATOR.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).toHaveURL(/\/my-day$/);
  return { context, page };
}

test("3. an educator outside the office and a parent are refused: no claim, reference or booking shows", async ({ browser }) => {
  const { context, page } = await educatorSignedIn(browser);
  for (const at of ["/fees/care", `/fees/care?claim=${d.claim}`, `/fees/care?show=bookings&month=${MONTH}`]) {
    await page.goto(at);
    await expect(page.getByRole("heading", { name: "Not one of your classes" })).toBeVisible();
    await expect(page.getByText(`Priya${TAG}`)).toHaveCount(0);
    await expect(page.getByText(`UTRC${TAG}`)).toHaveCount(0);
    await expect(page.getByText(`RiyaB${TAG}`)).toHaveCount(0);
  }
  await context.close();

  const parent = await parentSignedIn(browser, d.mother, d.phone);
  const p = await parent.newPage();
  await p.goto("/fees/care");
  await expect(p).not.toHaveURL(/\/fees\/care/);
  await expect(p.getByText(`UTRC${TAG}`)).toHaveCount(0);
  await parent.close();
});
