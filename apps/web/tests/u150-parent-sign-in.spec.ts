/**
 * U150 — the parent's sign-in by a one-time WhatsApp link (School-OS F3, ADR 0147 item 2; slice `parent-desk` line 1).
 * Three checks, never layout:
 *   1 a fresh link signs the parent in: lands on /parent with a `cs_parent` cookie naming "<parent id>:<phone>", link spent
 *   2 the same link a second time signs in nobody and says how to get a new one
 *   3 without a parent's sign-in (a staff sign-in is not one) /parent goes to /login/parent
 * Made-up rows only (tests/parent-desk-rows.ts); the test makes its own link row, nothing is sent in WhatsApp.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aDesk, aWaLink, forgetDesk, hashOf, identity, namedBy, signedOut, type DeskRows } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U150${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const RUN_OUT = "This link has run out. Send 'hi' to the school's WhatsApp for a new one.";
let d: DeskRows;

test.beforeAll(async () => {
  d = await aDesk(sql, TAG);
});
test.afterAll(async () => {
  await forgetDesk(sql, d);
  await sql.end();
});

test("1. a WhatsApp link signs the parent in @core", async ({ browser }) => {
  const token = await aWaLink(sql, d.tenant, d.mother, d.phone);
  const context = await signedOut(browser);
  const page = await context.newPage();
  await page.goto(`/login/parent/open?token=${token}`);
  await expect(page).toHaveURL(/\/parent$/);
  const cookie = (await context.cookies()).find((c) => c.name === "cs_parent");
  expect(cookie?.httpOnly).toBe(true);
  expect(namedBy(cookie?.value)).toBe(identity(d.mother, d.phone));
  const [{ used }] = await sql<{ used: boolean }[]>`select used_at is not null as used from parent_wa_link where token_hash = ${hashOf(token)}`;
  expect(used).toBe(true);
  await context.close();
});

test("2. a link works once", async ({ browser }) => {
  const token = await aWaLink(sql, d.tenant, d.mother, d.phone);
  const first = await signedOut(browser);
  await (await first.newPage()).goto(`/login/parent/open?token=${token}`);
  await first.close();
  const again = await signedOut(browser);
  const page = await again.newPage();
  await page.goto(`/login/parent/open?token=${token}`);
  await expect(page).toHaveURL(/\/login\/parent\?gone=1$/);
  await expect(page.getByText(RUN_OUT)).toBeVisible();
  expect((await again.cookies()).some((c) => c.name === "cs_parent")).toBe(false);
  await again.close();
});

test("3. without a parent's sign-in /parent asks for a link", async ({ page }) => {
  await page.goto("/parent");
  await expect(page).toHaveURL(/\/login\/parent$/);
  await expect(page.getByRole("heading", { name: "Your family's page" })).toBeVisible();
  await expect(page.getByText("Send 'hi' to the school's WhatsApp")).toBeVisible();
});
