/**
 * U298 — an old sign-in link leads somewhere (24 Dec 2026: parents tap the same WhatsApp message again and met "run out"). Never layout.
 *   1 on a phone already signed in, the parent's used link and a good unused one both open the family's page; the unused stays unspent
 *   2 signed out, an old link offers "Ask for a new link": one ticket for the office from that link's parent, one a day however often
 *     it is pressed, and nobody is signed in; no name or number of the family is on the page
 *   3 a link the school never made offers no button and files nothing
 * Made-up rows only (tests/parent-desk-rows.ts).
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aDesk, aWaLink, forgetDesk, hashOf, parentSignedIn, signedOut, type DeskRows } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U298${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const ASK = "Ask for a new link";
let d: DeskRows;

test.beforeAll(async () => {
  d = await aDesk(sql, TAG);
});
test.afterAll(async () => {
  await forgetDesk(sql, d);
  await sql.end();
});

const asks = () =>
  sql<{ parent_id: string; type_code: string }[]>`select parent_id::text, type_code from pii.parent_request where family_id in (${d.family}, ${d.other.family})`;

test("1. a phone already signed in goes straight to the family's page @core", async ({ browser }) => {
  const spent = await aWaLink(sql, d.tenant, d.mother, d.phone, { used: true });
  const good = await aWaLink(sql, d.tenant, d.mother, d.phone);
  const phone = await parentSignedIn(browser, d.mother, d.phone);
  const page = await phone.newPage();
  for (const token of [spent, good]) {
    await page.goto(`/login/parent/open?token=${token}`);
    await expect(page).toHaveURL(/\/parent$/);
  }
  await page.goto("/login/parent");
  await expect(page).toHaveURL(/\/parent$/);
  const [row] = await sql<{ used: boolean }[]>`select used_at is not null as used from parent_wa_link where token_hash = ${hashOf(good)}`;
  expect(row.used).toBe(false);
  await phone.close();
});

test("2. signed out, an old link asks the office for a new one, once a day", async ({ browser }) => {
  const token = await aWaLink(sql, d.tenant, d.mother, d.phone, { used: true });
  for (let i = 0; i < 2; i++) {
    const context = await signedOut(browser);
    const page = await context.newPage();
    await page.goto(`/login/parent/open?token=${token}`);
    const shown = await page.content();
    expect(shown).not.toContain(TAG);
    expect(shown).not.toContain(d.phone.slice(-4));
    await page.getByRole("button", { name: ASK }).click();
    await expect(page.getByText("The office has your message.")).toBeVisible();
    expect((await context.cookies()).some((c) => c.name === "cs_parent")).toBe(false);
    await context.close();
  }
  expect([...(await asks())]).toEqual([{ parent_id: d.mother, type_code: "daycare" }]);
});

test("3. a link the school never made offers no button", async ({ browser }) => {
  const before = (await asks()).length;
  const context = await signedOut(browser);
  const page = await context.newPage();
  await page.goto("/login/parent/open?token=not-a-token-anyone-was-sent");
  await expect(page.getByText("This link has run out.")).toBeVisible();
  await expect(page.getByRole("button", { name: ASK })).toHaveCount(0);
  expect((await asks()).length).toBe(before);
  await context.close();
});
