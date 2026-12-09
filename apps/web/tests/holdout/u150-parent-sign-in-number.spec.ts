/**
 * Hidden (ADR 0164 item 7, someone else's link): the press page names at most four digits, spends nothing, shows no
 * button for a link that cannot be spent, and says nothing extra to the link's own parent. Made-up rows only.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aDesk, aWaLink, forgetDesk, hashOf, parentSignedIn, signedOut, type DeskRows } from "../parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U150N${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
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

const unused = async (token: string) =>
  (await sql<{ n: number }[]>`select count(*)::int as n from parent_wa_link where token_hash = ${hashOf(token)} and used_at is null`)[0].n === 1;

test("an expired link or one whose number was taken away shows run out and no button, and stays unspent", async ({ browser }) => {
  const old = await aWaLink(sql, d.tenant, d.mother, d.phone, { expired: true });
  const live = await aWaLink(sql, d.tenant, d.mother, d.phone);
  await sql`update pii.parent set phone = null where parent_id = ${d.mother}`;
  try {
    for (const token of [old, live]) {
      const context = await signedOut(browser);
      const page = await context.newPage();
      await page.goto(`/login/parent/open?token=${token}`);
      await expect(page.getByText(RUN_OUT)).toBeVisible();
      await expect(page.getByRole("button", { name: OPEN })).toHaveCount(0);
      await expect(page.getByText("This link is for the number ending")).toHaveCount(0);
      await context.close();
    }
    expect(await unused(live)).toBe(true);
  } finally {
    await sql`update pii.parent set phone = ${d.phone} where parent_id = ${d.mother}`;
  }
});

test("the link's own parent, already signed in, gets no warning", async ({ browser }) => {
  const token = await aWaLink(sql, d.tenant, d.mother, d.phone);
  const mine = await parentSignedIn(browser, d.mother, d.phone);
  const page = await mine.newPage();
  await page.goto(`/login/parent/open?token=${token}`);
  await expect(page.getByText(`This link is for the number ending ${d.phone.slice(-4)}.`)).toBeVisible();
  await expect(page.getByText("You are signed in for the number ending")).toHaveCount(0);
  await mine.close();
});

test("the page carries no more than four digits of either number", async ({ browser }) => {
  const token = await aWaLink(sql, d.tenant, d.mother, d.phone);
  const theirs = await parentSignedIn(browser, d.otherMother, d.other.phone);
  const page = await theirs.newPage();
  await page.goto(`/login/parent/open?token=${token}`);
  const html = await page.content();
  for (const phone of [d.phone, d.other.phone]) {
    expect(html).not.toContain(phone.slice(-5));
  }
  expect(await unused(token)).toBe(true);
  await theirs.close();
});

test("pressing from another family's browser signs in as the link's parent (the warning was the defence)", async ({ browser }) => {
  const token = await aWaLink(sql, d.tenant, d.mother, d.phone);
  const theirs = await parentSignedIn(browser, d.otherMother, d.other.phone);
  const page = await theirs.newPage();
  await page.goto(`/login/parent/open?token=${token}`);
  await page.getByRole("button", { name: OPEN }).click();
  await expect(page).toHaveURL(/\/parent$/);
  expect(await unused(token)).toBe(false);
  await theirs.close();
});

test("a browser signed in as another parent whose number ends alike is still warned", async ({ browser }) => {
  const end = d.phone.slice(-4);
  const twin = (d.phone[0] === "8" ? "7" : "8") + d.phone.slice(1);
  const [{ phone: was }] = await sql<{ phone: string | null }[]>`select phone from pii.parent where parent_id = ${d.father}`;
  await sql`update pii.parent set phone = ${twin} where parent_id = ${d.father}`;
  try {
    const token = await aWaLink(sql, d.tenant, d.mother, d.phone);
    const context = await parentSignedIn(browser, d.father, twin);
    const page = await context.newPage();
    await page.goto(`/login/parent/open?token=${token}`);
    await expect(
      page.getByText(`You are signed in for another number that also ends ${end}. Pressing opens the page for this link's number instead.`),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: OPEN })).toBeVisible();
    expect(await page.content()).not.toContain(twin);
    expect(await unused(token)).toBe(true);
    await context.close();
  } finally {
    await sql`update pii.parent set phone = ${was} where parent_id = ${d.father}`;
  }
});
