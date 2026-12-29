/**
 * U172 hidden (ADR 0172 items 1, 3, 4, 5): a view cookie opens a parent's page only for the office member it names.
 *   a an educator with a view cookie signed for their own email: no page
 *   b the office with a view cookie naming another member of staff: no page
 *   c a view cookie with no staff sign-in: no page
 *   d a cs_parent value put under cs_parent_view, and a view value put under cs_parent: no page
 *   e the office also signed in as another parent: the view shows the viewed parent, read-only; after Stop, their own
 *     parent page is theirs again
 *   f the server refuses a write in view mode even with the form forced open (requireParent, ADR 0172 item 5)
 */
import { createHmac } from "node:crypto";
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { EDUCATOR, inventoryRows, signedInAs } from "../inventory-fixtures";
import {
  aDesk,
  forgetDesk,
  identity,
  signedOut,
  signedValue,
  type DeskRows,
} from "../parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U172H${Math.random().toString(36).slice(2, 4).toUpperCase()}`;
const OFFICE = "e2e@cornerstone.test"; // tests/global-setup.ts TEST_STAFF, the signed-in coordinator
const WIDE = { width: 1280, height: 900 };
let d: DeskRows;

/** A `cs_parent_view` value as ADR 0172 item 3 signs it: mac over "view|" + body. */
function viewValue(parent: string, email: string): string {
  const body = `${Buffer.from(`${parent}:${email}`).toString("base64url")}.${Date.now() + 3_600_000}`;
  return `${body}.${createHmac("sha256", process.env.E2E_AUTH_SECRET!)
    .update("view|" + body)
    .digest("hex")}`;
}
const cookie = (name: string, value: string) => ({
  name,
  value,
  domain: "localhost",
  path: "/",
  httpOnly: true,
  secure: false,
  sameSite: "Lax" as const,
});

async function closed(
  browser: Browser,
  ctx: Awaited<ReturnType<Browser["newContext"]>>,
) {
  const page = await ctx.newPage();
  await page.goto("/parent");
  await expect(page).toHaveURL(/\/login\/parent/);
  await expect(page.getByText(`You are seeing Priya${TAG}`)).toHaveCount(0);
  await ctx.close();
}

test.beforeAll(async () => {
  await inventoryRows(sql);
  d = await aDesk(sql, TAG);
});
test.afterAll(async () => {
  await forgetDesk(sql, d);
  await sql.end();
});

test("a. an educator's own view cookie opens nothing", async ({ browser }) => {
  const ctx = await signedInAs(browser, "educator", WIDE);
  await ctx.addCookies([
    cookie("cs_parent_view", viewValue(d.mother, EDUCATOR.email)),
  ]);
  await closed(browser, ctx);
});

test("b. the office with a view cookie naming someone else opens nothing", async ({
  browser,
}) => {
  const ctx = await signedInAs(browser, "coordinator", WIDE);
  await ctx.addCookies([
    cookie("cs_parent_view", viewValue(d.mother, EDUCATOR.email)),
  ]);
  await closed(browser, ctx);
});

test("c. a view cookie without a staff sign-in opens nothing", async ({
  browser,
}) => {
  const ctx = await signedOut(browser);
  await ctx.addCookies([cookie("cs_parent_view", viewValue(d.mother, OFFICE))]);
  await closed(browser, ctx);
});

test("d. a parent value is not a view value, nor a view value a parent's", async ({
  browser,
}) => {
  const one = await signedInAs(browser, "coordinator", WIDE);
  await one.addCookies([
    cookie("cs_parent_view", signedValue(`${d.mother}:${OFFICE}`)),
  ]);
  await closed(browser, one);
  const two = await signedOut(browser);
  await two.addCookies([cookie("cs_parent", viewValue(d.mother, d.phone))]);
  await closed(browser, two);
});

test("e. the office signed in as another parent too: the view is read-only, and Stop gives their own page back", async ({
  browser,
}) => {
  const [{ phone }] = await sql<
    { phone: string }[]
  >`select phone from pii.parent where parent_id = ${d.otherMother}`;
  const ctx = await signedInAs(browser, "coordinator", WIDE);
  await ctx.addCookies([
    cookie("cs_parent", signedValue(identity(d.otherMother, phone))),
  ]);
  const page = await ctx.newPage();
  await page.goto(`/setup/families/${d.family}?tab=details`);
  await page.getByRole("button", { name: `See as parent Priya${TAG}` }).click();
  await expect(page).toHaveURL(/\/parent$/);
  await expect(
    page.getByText(`You are seeing Priya${TAG}'s page as they see it.`),
  ).toBeVisible();
  await expect(page.getByText(`Riya${TAG}`).first()).toBeVisible();
  await page.goto("/parent/send");
  for (const b of await page.getByRole("button").all()) {
    if ((await b.textContent())?.trim() === "Stop seeing as parent") continue;
    await expect(b).toBeDisabled();
  }
  await page.getByRole("button", { name: "Stop seeing as parent" }).click();
  await page.goto("/parent");
  await expect(page.getByText(`You are seeing Priya${TAG}`)).toHaveCount(0);
  await expect(page.getByText(`Riya${TAG}`)).toHaveCount(0);
  await ctx.close();
});

test("f. a form forced open in view mode writes nothing, for either parent", async ({
  browser,
}) => {
  const [{ phone }] = await sql<
    { phone: string }[]
  >`select phone from pii.parent where parent_id = ${d.otherMother}`;
  const count = async () =>
    (
      await sql<
        { n: number }[]
      >`select count(*)::int as n from pii.parent_request where parent_id in ${sql([d.mother, d.otherMother])}`
    )[0].n;
  const before = await count();
  const ctx = await signedInAs(browser, "coordinator", WIDE);
  await ctx.addCookies([
    cookie("cs_parent", signedValue(identity(d.otherMother, phone))),
  ]);
  const page = await ctx.newPage();
  await page.goto(`/setup/families/${d.family}?tab=details`);
  await page.getByRole("button", { name: `See as parent Priya${TAG}` }).click();
  await expect(page).toHaveURL(/\/parent$/);
  await page.goto("/parent/send?kind=concern");
  await page.evaluate(() =>
    document
      .querySelectorAll("fieldset[disabled], [disabled]")
      .forEach((e) => e.removeAttribute("disabled")),
  );
  await page.locator("#f-body").fill(`Forced ${TAG}`);
  await page
    .locator("form", { has: page.locator("#f-body") })
    .getByRole("button")
    .last()
    .click();
  await page.waitForLoadState("networkidle");
  expect(await count()).toBe(before);
  await ctx.close();
});
