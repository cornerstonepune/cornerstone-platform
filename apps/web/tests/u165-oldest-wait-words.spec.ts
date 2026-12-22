/**
 * U165 — the oldest-wait tile says its unit in words (#1223). Nimish, live 8 Dec 2026: the tile read "min, the oldest
 * wait · aim: 1 school day" above the number. Never layout: only the words.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { deskRows, EDUCATOR, freshChats, signedIn } from "./desk-rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 1 });

test.beforeAll(async () => {
  await deskRows(sql);
});
test.beforeEach(async () => {
  await freshChats();
});
test.afterAll(async () => {
  await sql.end();
});

test("1. the oldest wait is named in words before its unit @core", async ({ browser }) => {
  const context = await signedIn(browser, EDUCATOR.email);
  const page = await context.newPage();
  await page.goto("/children/parents");
  await expect(page.locator("[data-stat=oldest]")).toContainText(/^oldest wait.*\d+ (d|h|min)/);
  await expect(page.getByText(/^(min|hours), the oldest wait/)).toHaveCount(0);
  await context.close();
});
