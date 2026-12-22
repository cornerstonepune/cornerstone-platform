/**
 * U163 — a filter box shows the address's choice (#1209). Nimish, live, 8 Dec 2026: on /children/parents?show=answered,
 * reached from the "answered" tile, the Show box still said "Waiting on us (0)". The kit's FilterBar is on every list
 * page, so this one page stands for all. Never layout: only the box's chosen value and the address.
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

test("1. after a tile moves the page to answered, the Show box says answered too @core", async ({ browser }) => {
  const context = await signedIn(browser, EDUCATOR.email);
  const page = await context.newPage();
  await page.goto("/children/parents");
  const show = page.locator('select[name="show"]');
  await expect(show).toHaveValue("waiting");
  // a tile with nothing in it is left out (ADR 0279), so the answered tile is there only when something is answered: start from its address
  await page.goto("/children/parents?show=answered");
  await expect(show).toHaveValue("answered");
  await page.getByRole("link", { name: /waiting on us/ }).first().click();
  await expect(page).toHaveURL(/[?&]show=waiting/);
  await expect(show).toHaveValue("waiting");
  await page.goBack();
  await expect(page).toHaveURL(/[?&]show=answered/);
  await expect(show).toHaveValue("answered");
  await context.close();
});
