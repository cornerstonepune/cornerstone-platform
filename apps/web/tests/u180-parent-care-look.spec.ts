/**
 * U180 — SO-care (ADR 0180, #1239): the parent's daycare pages carry the office's parts. Never layout: only that each
 * page opens and shows the parts by their names and words.
 *   1 the parent home: a booked daycare month carries a week strip naming its days; the Fees block a paid split
 *   2 the booking page: the head card names what stands (the state in words and the booked days as a strip)
 *   3 clubs: a club the child is in names its days as a strip
 * Made-up rows only (tests/care-rows.ts, tests/club-rows.ts); the parent's cookie is signed as the site signs it.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aCare, forgetCare, officeBooks, ym, type CareRows } from "./care-rows";
import { aClubs, forgetClubs, officeJoins, type ClubRows } from "./club-rows";
import { parentSignedIn } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U180${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const MON_WED = [1, 3].map((weekday) => ({
  weekday,
  starts_at: "13:00",
  ends_at: "16:00",
}));
let d: CareRows;
let c: ClubRows | undefined;

test.beforeAll(async () => {
  d = await aCare(sql, TAG);
});
test.afterAll(async () => {
  if (c) await forgetClubs(sql, c);
  await forgetCare(sql, d);
  await sql.end();
});

test("1. the home: a month's week as a strip, the fees as a paid split", async ({
  browser,
}) => {
  await officeBooks(sql, d, d.riya, d.neev, d.nextMonth, MON_WED);
  const ctx = await parentSignedIn(browser, d.mother, d.phone);
  const page = await ctx.newPage();
  await page.goto("/parent");
  const riya = page
    .getByRole("region", { name: "Your children" })
    .getByRole("region", { name: `Riya${TAG} Testfamily` });
  await expect(riya.locator('[data-block="WeekStrip"]').first()).toBeVisible();
  await expect(
    riya.getByRole("img", { name: "Booked Monday, Wednesday" }),
  ).toBeVisible();
  await expect(page.locator('[data-block="PaidSplit"]').first()).toBeVisible();
  await ctx.close();
});

test("2. the booking page opens with what stands", async ({ browser }) => {
  const ctx = await parentSignedIn(browser, d.mother, d.phone);
  const page = await ctx.newPage();
  await page.goto(`/parent/care/${ym(d.nextMonth)}/${d.riya}`);
  await expect(
    page.getByRole("img", { name: "Booked Monday, Wednesday" }),
  ).toBeVisible();
  await expect(page.locator('[data-block="StatusChip"]').first()).toBeVisible();
  await ctx.close();
});

test("3. clubs: a club the child is in shows its days as a strip", async ({
  browser,
}) => {
  c = await aClubs(sql, `${TAG}C`);
  await officeJoins(sql, c, c.riya, c.taekwondo, c.nextMonth);
  const ctx = await parentSignedIn(browser, c.mother, c.phone);
  const page = await ctx.newPage();
  await page.goto("/parent/care/clubs");
  const riya = page.getByRole("region", { name: new RegExp(`Riya${TAG}C`) });
  const row = riya.getByRole("row", { name: new RegExp(`Taekwondo${TAG}C`) });
  await expect(row.locator('[data-block="WeekStrip"]')).toBeVisible();
  await expect(
    row.getByRole("img", { name: /Tuesday, Thursday/ }),
  ).toBeVisible();
  await ctx.close();
});
