/**
 * U150, hidden — a WhatsApp sign-in link signs in nobody when it is out of time, unknown, or its number is now nobody's or
 * another family's parent's; a parent's cookie never opens a staff page, nor an edited one a parent's (ADR 0147 item 2,
 * ADR 0145 item 2). Made-up rows only; every number change is put back.
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { aDesk, aWaLink, forgetDesk, hashOf, parentSignedIn, signedOut, type DeskRows } from "../parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U150H${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const RUN_OUT = "This link has run out. Send 'hi' to the school's WhatsApp for a new one.";
let d: DeskRows;

test.beforeAll(async () => {
  d = await aDesk(sql, TAG);
});
test.afterAll(async () => {
  await sql`update pii.parent set phone = ${d.other.phone} where parent_id = ${d.otherMother}`;
  await sql`update pii.parent set phone = ${d.phone} where parent_id = ${d.mother}`;
  await forgetDesk(sql, d);
  await sql.end();
});

/** Opens the link signed out → whether a parent got signed in; the run-out words must show when not. */
async function opens(browser: Browser, token: string): Promise<boolean> {
  const context = await signedOut(browser);
  const page = await context.newPage();
  await page.goto(`/login/parent/open?token=${encodeURIComponent(token)}`);
  const signedIn = (await context.cookies()).some((c) => c.name === "cs_parent");
  if (!signedIn) await expect(page.getByText(RUN_OUT)).toBeVisible();
  expect(await page.content()).not.toContain(`Riya${TAG}`);
  await context.close();
  return signedIn;
}

const unused = async (token: string) =>
  (await sql<{ n: number }[]>`select count(*)::int as n from parent_wa_link where token_hash = ${hashOf(token)} and used_at is null`)[0].n === 1;

test("an expired link signs in nobody and stays unspent", async ({ browser }) => {
  const token = await aWaLink(sql, d.tenant, d.mother, d.phone, { expired: true });
  expect(await opens(browser, token)).toBe(false);
  expect(await unused(token)).toBe(true);
});

test("a used link, an unknown token and no token sign in nobody", async ({ browser }) => {
  expect(await opens(browser, await aWaLink(sql, d.tenant, d.mother, d.phone, { used: true }))).toBe(false);
  expect(await opens(browser, "not-a-token-anyone-was-sent")).toBe(false);
  expect(await opens(browser, "")).toBe(false);
});

test("a link whose number the school took away signs in nobody", async ({ browser }) => {
  const token = await aWaLink(sql, d.tenant, d.mother, d.phone);
  await sql`update pii.parent set phone = null where parent_id = ${d.mother}`;
  try {
    expect(await opens(browser, token)).toBe(false);
    expect(await unused(token)).toBe(true);
  } finally {
    await sql`update pii.parent set phone = ${d.phone} where parent_id = ${d.mother}`;
  }
});

test("a link whose number now belongs to another family's parent signs in nobody", async ({ browser }) => {
  const token = await aWaLink(sql, d.tenant, d.mother, d.phone);
  await sql`update pii.parent set phone = null where parent_id = ${d.mother}`;
  await sql`update pii.parent set phone = ${d.phone} where parent_id = ${d.otherMother}`;
  try {
    expect(await opens(browser, token)).toBe(false);
  } finally {
    await sql`update pii.parent set phone = ${d.other.phone} where parent_id = ${d.otherMother}`;
    await sql`update pii.parent set phone = ${d.phone} where parent_id = ${d.mother}`;
  }
});

test("a parent's cookie never opens a staff page", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone, { width: 1280, height: 800 });
  const page = await context.newPage();
  await page.goto(`/setup/families?q=${TAG}`);
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.content()).not.toContain(`Riya${TAG}`);
  const api = await page.request.get("/api/health-of-nothing");
  expect(api.status()).toBe(401);
  await context.close();
});

test("an edited parent's cookie opens no parent page, and a staff sign-in no parent form", async ({ browser, page }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const [cookie] = (await context.cookies()).filter((c) => c.name === "cs_parent");
  await context.addCookies([{ ...cookie, value: cookie.value.replace(/.$/, (c) => (c === "0" ? "1" : "0")) }]);
  const edited = await context.newPage();
  await edited.goto("/parent/send?kind=absence");
  await expect(edited).toHaveURL(/\/login\/parent$/);
  await context.close();
  await page.goto("/parent/send?kind=absence"); // the steps project's staff sign-in
  await expect(page).toHaveURL(/\/login\/parent$/);
});
