/**
 * U150, hidden — a WhatsApp sign-in link signs in nobody when it is out of time, unknown, or its number is now nobody's or
 * another family's parent's; a preview's fetch does not spend it; the link cookie is short and kept to /login/parent;
 * a parent's cookie never opens a staff page, nor an edited one, nor a staff-signed one, a parent's (ADR 0147 items 2,
 * 14; ADR 0145 item 2). Made-up rows only; every number change is put back.
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { aDesk, aWaLink, forgetDesk, hashOf, identity, parentSignedIn, signedOut, signedValue, type DeskRows } from "../parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U150H${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const RUN_OUT = "This link has run out. Send 'hi' to the school's WhatsApp for a new one.";
const OPEN = "Open my family's page";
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

/** Opens the link signed out and presses the button when there is one → whether a parent got signed in; the run-out
 *  words must show when not. */
async function opens(browser: Browser, token: string): Promise<boolean> {
  const context = await signedOut(browser);
  const page = await context.newPage();
  await page.goto(`/login/parent/open?token=${encodeURIComponent(token)}`);
  const button = page.getByRole("button", { name: OPEN });
  if (await button.isVisible()) {
    await button.click();
    await page.waitForURL(/\/parent$|gone=1$/);
  }
  const signedIn = (await context.cookies()).some((c) => c.name === "cs_parent");
  if (!signedIn) {
    await expect(page.getByText(RUN_OUT)).toBeVisible();
    expect(await page.content()).not.toContain(`Riya${TAG}`); // signed in, the family's own page names its children (#1080)
  }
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

test("a preview's fetch of the link, then the parent's own press, signs the parent in", async ({ browser, baseURL }) => {
  const token = await aWaLink(sql, d.tenant, d.mother, d.phone);
  for (let i = 0; i < 2; i++) await fetch(`${baseURL}/login/parent/open?token=${token}`); // a preview follows redirects
  expect(await unused(token)).toBe(true);
  expect(await opens(browser, token)).toBe(true);
  expect(await unused(token)).toBe(false);
});

test("the link cookie lasts ten minutes, only under /login/parent, and holds no sign-in", async ({ browser }) => {
  const token = await aWaLink(sql, d.tenant, d.mother, d.phone);
  const context = await signedOut(browser);
  const page = await context.newPage();
  await page.goto(`/login/parent/open?token=${token}`);
  await expect(page).toHaveURL(/\/login\/parent\?view=open$/);
  expect(page.url()).not.toContain(token);
  const link = (await context.cookies()).find((c) => c.name === "cs_parentlink");
  expect(link?.httpOnly).toBe(true);
  expect(link?.path).toBe("/login/parent");
  expect(link!.expires - Date.now() / 1000).toBeLessThanOrEqual(10 * 60 + 5);
  expect(link!.expires - Date.now() / 1000).toBeGreaterThan(8 * 60);
  const home = await context.newPage();
  await home.goto("/parent");
  await expect(home).toHaveURL(/\/login\/parent$/);
  expect(await unused(token)).toBe(true);
  await context.close();
});

test("the button shows only with a link cookie, and pressing with none signs in nobody", async ({ browser }) => {
  const context = await signedOut(browser);
  const page = await context.newPage();
  await page.goto("/login/parent?view=open");
  await expect(page.getByRole("heading", { name: "Your family's page" })).toBeVisible();
  await expect(page.getByRole("button", { name: OPEN })).toHaveCount(0);
  await context.close();
  const token = await aWaLink(sql, d.tenant, d.mother, d.phone);
  const late = await signedOut(browser);
  const opened = await late.newPage();
  await opened.goto(`/login/parent/open?token=${token}`);
  await late.clearCookies({ name: "cs_parentlink" });
  await opened.getByRole("button", { name: OPEN }).click();
  await expect(opened).toHaveURL(/\/login\/parent\?gone=1$/);
  expect((await late.cookies()).some((c) => c.name === "cs_parent")).toBe(false);
  expect(await unused(token)).toBe(true);
  await late.close();
});

test("a value signed for staff opens no parent page, and a parent's value no staff page", async ({ browser, page }) => {
  const staffSigned = await signedOut(browser);
  await staffSigned.addCookies([
    { name: "cs_parent", value: signedValue(identity(d.mother, d.phone), "staff"), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" },
  ]);
  const home = await staffSigned.newPage();
  await home.goto("/parent");
  await expect(home).toHaveURL(/\/login\/parent$/);
  expect(await home.content()).not.toContain(`Riya${TAG}`);
  await staffSigned.close();

  const staff = (await page.context().cookies()).find((c) => c.name === "cs_staff"); // the steps project's sign-in
  const email = Buffer.from(staff!.value.split(".")[0], "base64url").toString();
  const pasted = await signedOut(browser);
  await pasted.addCookies([
    { name: "cs_parent", value: staff!.value, domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" },
    { name: "cs_staff", value: signedValue(email, "parent"), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" },
  ]);
  const both = await pasted.newPage();
  await both.goto("/parent");
  await expect(both).toHaveURL(/\/login\/parent$/);
  await both.goto(`/setup/families?q=${TAG}`);
  await expect(both).toHaveURL(/\/login$/);
  await pasted.close();
});
