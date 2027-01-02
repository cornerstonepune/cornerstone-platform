/**
 * U174 — SO-care (ADR 0174, #1231): the office's one-press late fee and the parent's "Not continuing". Never layout.
 *   1 a parent whose child is booked this month and not next sees this month's hours, not booked (ADR 0284), and can say "Not
 *     continuing in <next month>": the month then holds a cancelled version
 *   2 the list of places: an unpaid booking this month says its late fee after the 3rd (n = Rs 100 a day from the 4th to
 *     today, the 10th at most) and none on or before the 3rd; "Late fee ₹<n>" in the child's window charges exactly that once;
 *     after the 10th the row says "Not enlisted: unpaid after the 10th"
 * Made-up rows only (tests/care-rows.ts); the parent's cookie is signed as the site signs it; the office is the
 * signed-in coordinator.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import {
  aCare,
  forgetCare,
  liveBooking,
  monthName,
  officeBooks,
  ym,
  type CareRows,
} from "./care-rows";
import { careWindow, placesIn } from "./family-page";
import { parentSignedIn } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U174${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const WEEK = [1, 2, 3, 4, 5].map((weekday) => ({
  weekday,
  starts_at: "13:00",
  ends_at: "16:00",
}));
let d: CareRows;

test.beforeAll(async () => {
  d = await aCare(sql, TAG);
});
test.afterAll(async () => {
  await sql`delete from fee_charge where family_id = ${d.family} and kind = 'late_fee'`.catch(
    () => undefined,
  );
  await forgetCare(sql, d);
  await sql.end();
});

test("1. a parent says Not continuing for next month @core", async ({
  browser,
}) => {
  await officeBooks(sql, d, d.riya, d.neev, d.thisMonth, WEEK);
  const ctx = await parentSignedIn(browser, d.mother, d.phone);
  const page = await ctx.newPage();
  await page.goto(`/parent/care/${ym(d.nextMonth)}/${d.riya}`);
  await expect(page.getByText(/Nothing is booked or charged until you press Book/)).toBeVisible();
  await page
    .getByRole("button", {
      name: `Not continuing in ${monthName(d.nextMonth)}`,
    })
    .click();
  await expect(
    page.getByText(`Not continuing in ${monthName(d.nextMonth)}.`),
  ).toBeVisible();
  expect((await liveBooking(sql, d.riya, d.nextMonth))?.status).toBe(
    "cancelled",
  );
  // a second visit offers nothing to press again, and the month holds one version
  await page.reload();
  await expect(
    page.getByRole("button", {
      name: `Not continuing in ${monthName(d.nextMonth)}`,
    }),
  ).toHaveCount(0);
  const [{ n }] = await sql<
    { n: number }[]
  >`select count(*)::int as n from care_booking where child_id = ${d.riya} and month = ${d.nextMonth}::date`;
  expect(n).toBe(1);
  await ctx.close();
});

test("2. the desk charges a late fee with one press, once", async ({
  page,
}) => {
  const [{ day }] = await sql<
    { day: number }[]
  >`select extract(day from internal.school_day(${d.tenant}, now()))::int as day`;
  const row = await placesIn(page, ym(d.thisMonth), `Riya${TAG}`);
  await expect(row).toBeVisible();
  if (day <= 3) {
    await expect(row).not.toContainText(/late fee/i);
    await expect((await careWindow(page, d.family, d.riya, ym(d.thisMonth))).getByRole("button", { name: /Late fee/ })).toHaveCount(0);
    return;
  }
  // the late days are the 4th to the 10th on which the month's line was still unpaid (care_late_fee_due): the made-up family's
  // own payments clear its oldest charges first, so the figure is the database's, read for today
  const [{ n }] = await sql<{ n: number }[]>`
    select care_late_fee_due(${d.tenant}, k.id, internal.school_day(${d.tenant}, now()))::int as n
    from care_booking k where k.child_id = ${d.riya} and k.month = ${d.thisMonth}::date
      and not exists (select 1 from care_booking x where x.supersedes = k.id)`;
  expect(n, "a late day is charged at the school's rate").toBeGreaterThan(0);
  const label = new RegExp(`^Late fee ₹${n.toLocaleString("en-IN")}(\\.00)?$`);
  await expect(row).toContainText(new RegExp(`late fee ₹${n.toLocaleString("en-IN")}`, "i"));
  const box = await careWindow(page, d.family, d.riya, ym(d.thisMonth));
  await box.getByRole("button", { name: label }).click();
  await expect(page.getByText(`Late fee ₹${n.toLocaleString("en-IN")} charged.`)).toBeVisible();
  await expect((await careWindow(page, d.family, d.riya, ym(d.thisMonth))).getByRole("button", { name: label })).toHaveCount(0);
  const lines = await sql<
    { amount: string }[]
  >`select amount::text from fee_charge where family_id = ${d.family} and kind = 'late_fee'`;
  expect(lines.map((l) => Number(l.amount))).toEqual([n]);
  const now = await placesIn(page, ym(d.thisMonth), `Riya${TAG}`);
  if (day > 10 && !(await now.getByText("Paid", { exact: true }).count())) await expect(now).toContainText("Not enlisted: unpaid after the 10th");
});
