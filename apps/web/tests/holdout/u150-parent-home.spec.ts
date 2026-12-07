/**
 * U150, hidden — the parent's sign-in never opens a staff page, never tells whose email the school holds, opens once, signs
 * in nobody on a shared email, and a parent never sees what the other parent of the family sent (ADR 0145 items 1, 2, 5).
 * Made-up rows only (`@parents.test`); mail goes to the run's own sender (tests/mail-server.ts) or is not configured.
 */
import { createHash, randomBytes } from "node:crypto";
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { aDesk, aRequest, forgetDesk, parentSignedIn, type DeskRows } from "../parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U150H${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const ANSWER = /If the school holds that email for a parent|Email is not set up on this site yet/;
let d: DeskRows;
let father: string;

const signedOut = (browser: Browser) => browser.newContext({ baseURL: "http://localhost:3100" });
const links = async (parent: string) => (await sql<{ n: number }[]>`select count(*)::int as n from parent_link where parent_id = ${parent}`)[0].n;

test.beforeAll(async () => {
  d = await aDesk(sql, TAG);
  [{ id: father }] = await sql<{ id: string }[]>`
    select p.id from parent p join pii.parent pp on pp.parent_id = p.id
    where p.family_id = ${d.family} and pp.first_name = ${`Nikhil${TAG}`}`;
});
test.afterAll(async () => {
  await forgetDesk(sql, d);
  await sql.end();
});

test("a parent's cookie never opens a staff page", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.email, { width: 1280, height: 800 });
  const page = await context.newPage();
  await page.goto(`/setup/families?q=${TAG}`);
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.content()).not.toContain(`Riya${TAG}`);
  await context.close();
});

test("an unknown email and a parent's email get the same words, and only the parent's makes a link", async ({ browser }) => {
  const said: string[] = [];
  for (const email of [`nobody-${TAG.toLowerCase()}@parents.test`, d.email]) {
    const context = await signedOut(browser);
    const page = await context.newPage();
    await page.goto("/login/parent");
    await page.getByLabel("Your email").fill(email);
    await page.getByRole("button", { name: "Email me a link" }).click();
    const answer = page.getByText(ANSWER);
    await expect(answer).toBeVisible();
    said.push(await answer.innerText());
    await context.close();
  }
  expect(said[1]).toBe(said[0]);
  expect(await links(d.mother)).toBe(1);
  expect(await links(father)).toBe(0);
});

test("a used link does not open the page again", async ({ browser }) => {
  const token = randomBytes(32).toString("base64url");
  await sql`
    insert into parent_link (tenant_id, parent_id, email, token_hash, expires_at, used_at)
    values (${d.tenant}, ${d.mother}, ${d.email}, ${createHash("sha256").update(token).digest("hex")}, now() + interval '1 hour', now())`;
  const context = await signedOut(browser);
  const page = await context.newPage();
  await page.goto(`/login/parent/link?token=${token}`);
  await expect(page.getByText("This link has run out. Ask for a new one.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Open my page" })).toHaveCount(0);
  await context.close();
});

test("a parent sees what they sent, never what the other parent sent", async ({ browser }) => {
  await aRequest(sql, d.mother, "concern", `Mother ${TAG}`);
  await aRequest(sql, father, "concern", `Father ${TAG}`);
  const context = await parentSignedIn(browser, d.email);
  const page = await context.newPage();
  await page.goto("/parent");
  await expect(page.getByText(`Mother ${TAG}`)).toBeVisible();
  expect(await page.content()).not.toContain(`Father ${TAG}`);
  await context.close();
});

test("an email shared by two parents signs in nobody", async ({ browser }) => {
  await sql`update pii.parent set email = ${d.email} where parent_id = ${father}`;
  try {
    const context = await parentSignedIn(browser, d.email);
    const page = await context.newPage();
    await page.goto("/parent");
    await expect(page).toHaveURL(/\/login\/parent$/);
    expect(await page.content()).not.toContain(`Riya${TAG}`);
    await context.close();
  } finally {
    await sql`update pii.parent set email = null where parent_id = ${father}`;
  }
});
