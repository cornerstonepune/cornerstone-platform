/**
 * U281 — a payment for daycare and clubs counts towards daycare, even with older school fees unpaid (ADR 0283). Never layout.
 *   1 the parent, owing both, must say what the payment is for; daycare and clubs brings that amount; the claim carries it
 *   2 the office sees what it is for and what is owed for it, accepts, and the booking reads Paid; the school fee stays due
 *   3 the parent then sees nothing more to pay for daycare
 *   4 the office's own Record a payment offers "Daycare and clubs"
 * Made-up rows only (tests/care-rows.ts).
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aCare, forgetCare, monthName, officeBooks, ym, type CareRows } from "./care-rows";
import { payHere } from "./family-page";
import { parentSignedIn } from "./parent-desk-rows";
import { PNG } from "./pay-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U281${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: CareRows;
let phone: string;
const claims = () => sql<{ id: string; amount: string; covers: string | null }[]>`select id::text, amount::text, covers from pii.payment_claim where family_id = ${d.family}`;
const left = async (care: boolean) =>
  (await sql<{ n: number }[]>`select coalesce(sum(left_to_pay), 0)::float8 as n from fee_lines_left('infinity', ${d.family}) where care = ${care}`)[0].n;

test.beforeAll(async () => {
  d = await aCare(sql, TAG);
  [{ phone }] = await sql<{ phone: string }[]>`select phone from pii.parent where parent_id = ${d.mother}`;
  await officeBooks(sql, d, d.riya, d.neev, d.nextMonth, [1, 2, 3, 4, 5].map((weekday) => ({ weekday, starts_at: "13:30", ends_at: "17:30" })));
  await sql`
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, label, amount, due_on, recorded_by)
    values (${d.tenant}, ${d.plan}, ${d.family}, ${d.arjun}, 'instalment', 9, 'Older fee', 60000, internal.school_day(${d.tenant}, now()) - 1, 'a browser test')`;
});
test.afterAll(async () => {
  await forgetCare(sql, d);
  await sql.end();
});

test("1. a parent who owes both says what the payment is for", async ({ browser }) => {
  const owed = await left(true);
  expect(owed).toBeGreaterThan(0);
  const context = await parentSignedIn(browser, d.mother, phone);
  const page = await context.newPage();
  await page.goto("/parent/pay");
  await page.getByLabel("Screenshot").setInputFiles({ name: "screenshot.png", mimeType: "image/png", buffer: PNG });
  await page.getByLabel("UTR / transaction number").fill(`UTR${TAG}`);
  await page.getByRole("button", { name: "Send to the office" }).click();
  await expect(page.getByText("Not sent. Choose what this payment is for.")).toBeVisible();
  expect(await claims()).toHaveLength(0);
  await page.getByRole("radio", { name: /^Daycare and clubs/ }).check();
  await expect(page.getByLabel("Amount you paid")).toHaveValue(String(owed));
  await page.getByRole("button", { name: "Send to the office" }).click();
  await expect(page.getByText(/^Sent\. /)).toBeVisible();
  expect(await claims()).toEqual([expect.objectContaining({ amount: owed.toFixed(2), covers: "care" })]);
  await context.close();
});

test("2. the office accepts it for daycare, and the booking reads Paid", async ({ page }) => {
  const school = await left(false);
  const [{ id }] = await claims();
  await page.goto(`/fees/care?claim=${id}`);
  const claim = page.getByRole("region", { name: "Claim" });
  await expect(claim.getByText("For daycare and clubs", { exact: true })).toBeVisible();
  await expect(claim.getByText("Owed now for daycare and clubs ₹8,000")).toBeVisible();
  await claim.getByRole("button", { name: /^Accept/ }).click();
  await expect(page.getByText("Accepted.")).toBeVisible();
  expect(await left(true)).toBe(0);
  expect(await left(false)).toBe(school);
  await page.goto(`/fees/care?show=bookings&month=${ym(d.nextMonth)}&q=Riya${TAG}`);
  await expect(page.getByRole("region", { name: "Bookings" }).getByRole("row").filter({ hasText: `Riya${TAG}` })).toContainText("Paid");
});

test("3. the parent has nothing more to pay for daycare, and still sees the school fee", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, phone);
  const page = await context.newPage();
  await page.goto("/parent/pay");
  const main = page.getByRole("main");
  await expect(main.getByText(/Due now\s*₹/)).toBeVisible();
  await expect(main.getByRole("list", { name: "Coming up" })).toHaveCount(0);
  await expect(main.getByRole("radio")).toHaveCount(0);
  await page.goto(`/parent/care/${ym(d.nextMonth)}/${d.riya}`);
  await expect(page.getByRole("main")).toContainText(monthName(d.nextMonth));
  await expect(page.getByRole("main")).toContainText("Paid");
  await context.close();
});

test("4. the office can record a payment for daycare and clubs", async ({ page }) => {
  await page.goto(`/setup/families/${d.family}`);
  await expect((await payHere(page)).getByLabel("What it is for").locator("option", { hasText: "Daycare and clubs" })).toHaveCount(1);
});
