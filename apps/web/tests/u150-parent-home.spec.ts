/**
 * U150 — SO-parent-home, /parent (School-OS F3, ADR 0145; slice `parent-desk` lines 1, 2, 6). Three checks, never layout:
 *   1 a signed-in parent sees their own two children and the family's fees (owed, paid, balance), never another family's child
 *   2 the emailed link opens the parent's page: the token goes into a cookie, "Open my page" spends it and signs the parent in
 *   3 without a parent's sign-in (a staff sign-in is not one) /parent goes to the parent's sign-in page
 * Made-up rows only (tests/parent-desk-rows.ts, `@parents.test` emails); the test makes its own link row, nothing is emailed.
 */
import { createHash, randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aDesk, forgetDesk, parentSignedIn, type DeskRows } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U150${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: DeskRows;

test.beforeAll(async () => {
  d = await aDesk(sql, TAG);
});
test.afterAll(async () => {
  await forgetDesk(sql, d);
  await sql.end();
});

test("1. a parent sees their own children and the family's fees @core", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.email);
  const page = await context.newPage();
  await page.goto("/parent");
  const children = page.getByRole("region", { name: "Your children" });
  await expect(children).toContainText(`Riya${TAG}`);
  await expect(children).toContainText(`Arjun${TAG}`);
  const fees = page.getByRole("region", { name: "Fees" });
  await expect(fees).toContainText("₹2,88,500.00");
  await expect(fees).toContainText("₹77,500.00");
  await expect(fees).toContainText("₹2,11,000.00");
  expect(await page.content()).not.toContain(`RiyaX${TAG}`);
  await context.close();
});

test("2. the emailed link opens the parent's page", async ({ browser }) => {
  const token = randomBytes(32).toString("base64url");
  await sql`
    insert into parent_link (tenant_id, parent_id, email, token_hash, expires_at)
    values (${d.tenant}, ${d.mother}, ${d.email}, ${createHash("sha256").update(token).digest("hex")}, now() + interval '1 hour')`;
  const context = await browser.newContext({ baseURL: "http://localhost:3100" });
  const page = await context.newPage();
  await page.goto(`/login/parent/link?token=${token}`);
  await page.getByRole("button", { name: "Open my page" }).click();
  await expect(page).toHaveURL(/\/parent$/);
  await expect(page.getByRole("region", { name: "Your children" })).toContainText(`Arjun${TAG}`);
  await context.close();
});

test("3. without a parent's sign-in the page asks to sign in", async ({ page }) => {
  await page.goto("/parent");
  await expect(page).toHaveURL(/\/login\/parent$/);
  await expect(page.getByRole("heading", { name: "Sign in to your family's page" })).toBeVisible();
});
