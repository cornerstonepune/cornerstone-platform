/**
 * U299 — a parent's lasting link (ADR 0298). Never layout.
 *   1 fetching it (a preview) opens nothing; a phone presses once, and tapping it again goes straight to the family's page
 *   2 the same link opens on another phone too (Nimish's choice, 24 Dec 2026)
 *   3 with the check on (ADR 0299), another phone shows a code to send on WhatsApp, and opens by itself once the parent's number sent it
 *   4 the office cancels: the link opens nothing, the phone is signed out, and a new link is another one
 *   5 a wrong key, or the family's name alone, opens nothing
 * Made-up rows only (tests/parent-desk-rows.ts); the parent's WhatsApp message is played by the door the engine calls.
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import postgres from "postgres";
import { aDesk, aWaLink, forgetDesk, signedOut, type DeskRows } from "./parent-desk-rows";
import { messageAbout } from "./family-page";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U299${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const OPEN = "Open my family's page";
let d: DeskRows;
let link = "";
let mine: Awaited<ReturnType<typeof signedOut>>;

const SCHOOL = "919000000000";
/** The school's number the code goes to: with one the check is on, with none it is off. */
const checking = (number: string) =>
  sql`update config set value = to_jsonb(${number}::text) where key = 'parent.whatsapp_number' and tenant_id = ${d.tenant}`;

test.beforeAll(async ({ browser }) => {
  d = await aDesk(sql, TAG);
  mine = await signedOut(browser);
});
test.afterAll(async () => {
  await checking("");
  await mine.close();
  await sql`delete from parent_wa_link where parent_id = ${d.mother}`;
  await forgetDesk(sql, d);
  await sql.end();
});

const officeTakes = async (page: Page) => {
  await messageAbout(page, d.family, "Sign-in link", `Priya${TAG}`);
  await page.getByRole("button", { name: `Copy sign-in link Priya${TAG}` }).click();
  return page.getByRole("textbox", { name: /sign-in link/i }).inputValue();
};
const signedIn = async (c: Awaited<ReturnType<typeof signedOut>>) => (await c.cookies()).some((k) => k.name === "cs_parent");

test("1. a phone opens it with one press, then it goes straight in @core", async ({ page }) => {
  link = await officeTakes(page);
  await fetch(link); // WhatsApp's preview
  const phone = await mine.newPage();
  for (const again of [false, true]) {
    await phone.goto(link);
    if (!again) await phone.getByRole("button", { name: OPEN }).click();
    await expect(phone).toHaveURL(/\/parent$/);
  }
  const cookie = (await mine.cookies()).find((c) => c.name === "cs_parent")!;
  expect(cookie.expires * 1000).toBeGreaterThan(Date.now() + 300 * 86_400_000);
  await phone.close();
});

test("2. another phone opens it too, and the first stays signed in", async ({ browser }) => {
  const context = await signedOut(browser);
  const phone = await context.newPage();
  await phone.goto(link);
  expect(await phone.content()).not.toContain(`Riya${TAG}`);
  await phone.getByRole("button", { name: OPEN }).click();
  await expect(phone).toHaveURL(/\/parent$/);
  await expect(phone.getByText(`Riya${TAG}`).first()).toBeVisible();
  const first = await mine.newPage();
  await first.goto("/parent");
  await expect(first).toHaveURL(/\/parent$/);
  await first.close();
  await context.close();
});

async function another(browser: Browser) {
  const context = await signedOut(browser);
  const phone = await context.newPage();
  await phone.goto(link);
  await expect(phone.getByRole("button", { name: OPEN })).toHaveCount(0);
  expect(await phone.content()).not.toContain(`Riya${TAG}`);
  await phone.getByRole("button", { name: "Open it on this phone too" }).click();
  const send = phone.getByRole("link", { name: "Send the message" });
  const to = new URL((await send.getAttribute("href"))!);
  expect(to.pathname).toBe(`/${SCHOOL}`);
  return { context, phone, code: to.searchParams.get("text")!.match(/^Please open my family's page on this phone too\. Code (\d{6})$/)![1] };
}

test("3. with the new-phone check on, another phone opens only after the parent's own WhatsApp sends its code (ADR 0299)", async ({ browser }) => {
  await checking(SCHOOL);
  const { context, phone, code } = await another(browser);
  const says = async (number: string) =>
    (await sql<{ ok: boolean }[]>`select pii.confirm_page_link(${d.tenant}, ${number}, ${code}) as ok`)[0].ok;
  expect(await says(d.other.phone)).toBe(false);
  expect(await (await context.request.get("/login/parent/yes")).json()).toEqual({ yes: false });
  expect(await signedIn(context)).toBe(false);
  expect(await says(d.phone)).toBe(true);
  await expect(phone).toHaveURL(/\/parent$/, { timeout: 15_000 });
  await expect(phone.getByText(`Riya${TAG}`).first()).toBeVisible();
  await context.close();
  await checking("");
});

test("4. the office cancels it: nothing opens, the phone is signed out, a new link is another one", async ({ page, browser }) => {
  // a phone an old one-time link signed in is signed out as well
  const old = await signedOut(browser);
  const oldPhone = await old.newPage();
  await oldPhone.goto(`/login/parent/open?token=${await aWaLink(sql, d.tenant, d.mother, d.phone)}`);
  await oldPhone.getByRole("button", { name: OPEN }).click();
  await expect(oldPhone).toHaveURL(/\/parent$/);

  await messageAbout(page, d.family, "Sign-in link", `Priya${TAG}`);
  await page.getByRole("button", { name: `Cancel link Priya${TAG}` }).click();
  await page.getByRole("button", { name: "Yes, cancel it" }).click();
  await expect(page.getByText("Cancelled.")).toBeVisible();
  for (const context of [mine, old]) {
    const phone = await context.newPage();
    await phone.goto("/parent");
    await expect(phone).toHaveURL(/\/login\/parent$/);
    await phone.goto(link);
    await expect(phone.getByText("This link has run out.")).toBeVisible();
    await expect(phone.getByRole("button", { name: OPEN })).toHaveCount(0);
  }
  await old.close();
  const next = await officeTakes(page);
  expect(next).not.toBe(link);
  const phone = await mine.newPage();
  await phone.goto(next);
  await phone.getByRole("button", { name: OPEN }).click();
  await expect(phone).toHaveURL(/\/parent$/);
  link = next;
});

test("5. a wrong key or the name alone opens nothing", async ({ browser }) => {
  const context = await signedOut(browser);
  const page = await context.newPage();
  await page.goto(link.replace(/.{4}$/, "aaaa"));
  await expect(page.getByText("This link has run out.")).toBeVisible();
  await page.goto(link.replace(/-[a-z2-9]{16}$/, ""));
  await expect(page).toHaveURL(/\/login\/parent$/);
  expect(await signedIn(context)).toBe(false);
  await context.close();
});
