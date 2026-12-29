/**
 * U172 — See as parent (ADR 0172, #1214): the office opens a family's parent page read-only. Never layout. The checks:
 *   1 the office presses "See as parent" on a parent with a phone and lands on that parent's page: the notice names them,
 *     their children show, no button but "Stop seeing as parent" can be pressed, and the pay page says the same;
 *     "Stop seeing as parent" goes back to Families, and /parent is closed again
 *   2 a parent with no phone has no "See as parent"
 * Made-up rows only (tests/parent-desk-rows.ts); the office is the signed-in coordinator (the 'everything' group).
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aDesk, forgetDesk, type DeskRows } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U172${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: DeskRows;

test.beforeAll(async () => {
  d = await aDesk(sql, TAG);
});
test.afterAll(async () => {
  await forgetDesk(sql, d);
  await sql.end();
});

test("1. the office sees a parent's page as they see it, and nothing can be pressed @core", async ({
  page,
}) => {
  await page.goto(`/setup/families/${d.family}?tab=details`);
  await page.getByRole("button", { name: `See as parent Priya${TAG}` }).click();
  await expect(page).toHaveURL(/\/parent$/);
  await expect(
    page.getByText(
      `You are seeing Priya${TAG}'s page as they see it. Nothing here can be changed.`,
    ),
  ).toBeVisible();
  await expect(page.getByText(`Riya${TAG}`).first()).toBeVisible();
  await expect(page.getByText(`Arjun${TAG}`).first()).toBeVisible();
  const stop = page.getByRole("button", { name: "Stop seeing as parent" });
  await expect(stop).toBeEnabled();
  for (const b of await page.getByRole("button").all()) {
    if ((await b.textContent())?.trim() === "Stop seeing as parent") continue;
    await expect(b).toBeDisabled();
  }
  await page.goto("/parent/pay");
  await expect(
    page.getByText(`You are seeing Priya${TAG}'s page as they see it.`),
  ).toBeVisible();
  await page.getByRole("button", { name: "Stop seeing as parent" }).click();
  await expect(page).toHaveURL(/\/setup\/families/);
  await page.goto("/parent");
  await expect(page).toHaveURL(/\/login\/parent/);
});

test("2. a parent with no phone has no See as parent", async ({ page }) => {
  await page.goto(`/setup/families/${d.family}?tab=details`);
  await expect(
    page.getByRole("button", { name: `See as parent Priya${TAG}` }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: `See as parent Nikhil${TAG}` }),
  ).toHaveCount(0);
});
