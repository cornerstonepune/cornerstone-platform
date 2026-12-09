/**
 * U192 — SO-parent-console, /parent/timetable and /parent/progress (ADR 0192, #1280). Never layout.
 *   1 the five tabs are there in order: Home, Progress, Timetable, Messages, Fees
 *   2 Timetable opens for the shown child; with no published timetable it says so
 *   3 Progress opens with an Attendance and a Learning card; with no notes it says where they will show
 *   4 another family's child named in the address shows nothing of that child
 * Made-up rows only (tests/parent-desk-rows.ts). Rows with real lessons and marks: the builder's own spec.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import {
  aDesk,
  forgetDesk,
  parentSignedIn,
  type DeskRows,
} from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U192${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: DeskRows;
let other: DeskRows;

test.beforeAll(async () => {
  d = await aDesk(sql, TAG);
  other = await aDesk(sql, `${TAG}X`);
});
test.afterAll(async () => {
  await forgetDesk(sql, d);
  await forgetDesk(sql, other);
  await sql.end();
});

test("1. the five tabs in order", async ({ browser }) => {
  const ctx = await parentSignedIn(browser, d.mother, d.phone);
  const page = await ctx.newPage();
  await page.goto("/parent");
  const names = await page
    .getByRole("navigation", { name: "Parent menu" })
    .getByRole("link")
    .allInnerTexts();
  expect(names.map((n) => n.trim())).toEqual([
    "Home",
    "Progress",
    "Timetable",
    "Messages",
    "Fees",
  ]);
  await ctx.close();
});

test("2. Timetable opens for the shown child and says when there is nothing yet", async ({
  browser,
}) => {
  const ctx = await parentSignedIn(browser, d.mother, d.phone);
  const page = await ctx.newPage();
  await page.goto(`/parent/timetable?child=${d.arjun}`);
  await expect(
    page
      .getByRole("navigation", { name: "Parent menu" })
      .getByRole("link", { name: "Timetable" }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    page.getByRole("heading", { level: 1, name: "Timetable" }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Your child's timetable will show here once the school publishes it.",
    ),
  ).toBeVisible();
  await ctx.close();
});

test("3. Progress has an Attendance and a Learning card", async ({
  browser,
}) => {
  const ctx = await parentSignedIn(browser, d.mother, d.phone);
  const page = await ctx.newPage();
  await page.goto(`/parent/progress?child=${d.arjun}`);
  await expect(
    page.getByRole("heading", { level: 1, name: "Progress" }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "Attendance" })).toBeVisible();
  const learning = page.getByRole("region", { name: "Learning" });
  await expect(learning).toContainText(
    "Notes from your child's educator will show here.",
  );
  await ctx.close();
});

test("4. another family's child shows nothing of that child", async ({
  browser,
}) => {
  const ctx = await parentSignedIn(browser, d.mother, d.phone);
  const page = await ctx.newPage();
  for (const path of [
    `/parent/timetable?child=${other.arjun}`,
    `/parent/progress?child=${other.arjun}`,
  ]) {
    await page.goto(path);
    await expect(page.getByText(`Arjun${TAG}X`)).toHaveCount(0);
  }
  await ctx.close();
});
