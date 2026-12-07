/**
 * U150 — the parent's sign-in by a one-time WhatsApp link (School-OS F3, ADR 0147 items 2 and 14; slice `parent-desk`
 * line 1). Opening the link spends nothing (WhatsApp and scanners fetch links for a preview); pressing "Open my family's
 * page" does. Checks, never layout:
 *   1 a link opens a page with one button; pressing it signs the parent in (`cs_parent` naming "<parent id>:<phone>"),
 *     spends the link and drops the link cookie
 *   2 a GET of the link alone, with no cookie jar, signs nobody in and leaves the link unspent
 *   3 a link works once: a second press says how to get a new one
 *   4 without a parent's sign-in (a staff sign-in is not one) /parent goes to /login/parent
 * Made-up rows only (tests/parent-desk-rows.ts); the test makes its own link row, nothing is sent in WhatsApp.
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { aDesk, aWaLink, forgetDesk, hashOf, identity, namedBy, signedOut, type DeskRows } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U150${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const RUN_OUT = "This link has run out. Send 'hi' to the school's WhatsApp for a new one.";
const OPEN = "Open my family's page";
let d: DeskRows;

test.beforeAll(async () => {
  d = await aDesk(sql, TAG);
});
test.afterAll(async () => {
  await forgetDesk(sql, d);
  await sql.end();
});

const used = async (token: string) =>
  (await sql<{ used: boolean }[]>`select used_at is not null as used from parent_wa_link where token_hash = ${hashOf(token)}`)[0].used;

/** Opens the link in a fresh signed-out browser and presses the button → the context, left open. */
async function openAndPress(browser: Browser, token: string) {
  const context = await signedOut(browser);
  const page = await context.newPage();
  await page.goto(`/login/parent/open?token=${token}`);
  await page.getByRole("button", { name: OPEN }).click();
  return { context, page };
}

test("1. a WhatsApp link opens one button, and pressing it signs the parent in @core", async ({ browser }) => {
  const token = await aWaLink(sql, d.tenant, d.mother, d.phone);
  const context = await signedOut(browser);
  const page = await context.newPage();
  await page.goto(`/login/parent/open?token=${token}`);
  await expect(page).toHaveURL(/\/login\/parent\?view=open$/);
  expect((await context.cookies()).some((c) => c.name === "cs_parent")).toBe(false);
  expect(await used(token)).toBe(false);
  await page.getByRole("button", { name: OPEN }).click();
  await expect(page).toHaveURL(/\/parent$/);
  const cookies = await context.cookies();
  const cookie = cookies.find((c) => c.name === "cs_parent");
  expect(cookie?.httpOnly).toBe(true);
  expect(namedBy(cookie?.value)).toBe(identity(d.mother, d.phone));
  expect(cookies.some((c) => c.name === "cs_parentlink")).toBe(false);
  expect(await used(token)).toBe(true);
  await context.close();
});

test("2. opening the link alone signs nobody in and leaves it unspent", async ({ baseURL }) => {
  const token = await aWaLink(sql, d.tenant, d.mother, d.phone);
  const answer = await fetch(`${baseURL}/login/parent/open?token=${token}`, { redirect: "manual" });
  expect([302, 303, 307, 308]).toContain(answer.status);
  expect(answer.headers.get("location")).toMatch(/\/login\/parent\?view=open$/);
  expect(answer.headers.getSetCookie().some((c) => c.startsWith("cs_parent="))).toBe(false);
  expect(await used(token)).toBe(false);
});

test("3. a link works once", async ({ browser }) => {
  const token = await aWaLink(sql, d.tenant, d.mother, d.phone);
  const first = await openAndPress(browser, token);
  await expect(first.page).toHaveURL(/\/parent$/);
  await first.context.close();
  const again = await openAndPress(browser, token);
  await expect(again.page).toHaveURL(/\/login\/parent\?gone=1$/);
  await expect(again.page.getByText(RUN_OUT)).toBeVisible();
  expect((await again.context.cookies()).some((c) => c.name === "cs_parent")).toBe(false);
  await again.context.close();
});

test("4. without a parent's sign-in /parent asks for a link", async ({ page }) => {
  await page.goto("/parent");
  await expect(page).toHaveURL(/\/login\/parent$/);
  await expect(page.getByRole("heading", { name: "Your family's page" })).toBeVisible();
  await expect(page.getByText("Send 'hi' to the school's WhatsApp")).toBeVisible();
});
