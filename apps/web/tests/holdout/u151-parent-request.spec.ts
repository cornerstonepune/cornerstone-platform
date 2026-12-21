/**
 * U151, hidden — SO-parent-request files only for the signed-in parent's own family: a child of another family posted by
 * hand files nothing; an absence posted by hand with no child is refused with code `child`; days out of order, missing or
 * not a day are refused with code `days`, and empty words with `words`; a concern posted by hand with days keeps none; a
 * refusal in the address is a code, so any other text there shows nothing; two fast presses file one request; no
 * parent's sign-in (a staff one included) reaches the form (ADR 0145 items 3, 4; ADR 0147 item 12). Made-up rows only.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aDesk, forgetDesk, parentSignedIn, type DeskRows } from "../parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U151H${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: DeskRows;

const count = async (words: string) =>
  (await sql<{ n: number }[]>`select count(*)::int as n from pii.parent_request where body = ${words}`)[0].n;

const SENTENCES = [
  "Say which child will be absent: nothing was sent.",
  "Give the first and last day of the absence: nothing was sent.",
  "Write a few words, record a voice note or add a photo: nothing was sent.",
  "That could not be sent: nothing was sent.",
];

/** Adds a field to the form by hand, as a hand-made post would carry it. */
const addField = (page: Page, name: string, value: string) =>
  page.locator("form:has(textarea[name=body])").evaluate(
    (f, [n, v]) => {
      const i = document.createElement("input");
      i.type = "hidden";
      i.name = n;
      i.value = v;
      f.appendChild(i);
    },
    [name, value],
  );

test.beforeAll(async () => {
  d = await aDesk(sql, TAG);
});
test.afterAll(async () => {
  await forgetDesk(sql, d);
  await sql.end();
});

test("a child of another family posted by hand files nothing", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/send?kind=absence");
  const html = await page.content();
  expect(html).not.toContain(`RiyaX${TAG}`);
  // a hand-made post: the other family's child, first in the form
  await page.locator("form:has(textarea[name=body])").evaluate((f, id) => f.prepend(Object.assign(document.createElement("input"), { type: "hidden", name: "child", value: id })), d.other.riya);
  await page.getByLabel("From", { exact: true }).fill("2027-01-11");
  await page.getByLabel("To", { exact: true }).fill("2027-01-12");
  await page.getByLabel("What would you like to tell us?").fill(`Stranger ${TAG}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page).toHaveURL(/\/parent\/send\?type=absence&refused=failed$/);
  await expect(page.getByText("That could not be sent: nothing was sent.")).toBeVisible();
  expect(await count(`Stranger ${TAG}`)).toBe(0);
  await context.close();
});

test("an absence posted by hand with no child is refused with code child", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/send?kind=absence");
  await page.locator("[name=child]").evaluateAll((all) => all.forEach((e) => e.remove()));
  await page.getByLabel("From", { exact: true }).fill("2027-01-11");
  await page.getByLabel("To", { exact: true }).fill("2027-01-12");
  await page.getByLabel("What would you like to tell us?").fill(`Handmade ${TAG}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page).toHaveURL(/\/parent\/send\?type=absence&refused=child$/);
  await expect(page.getByText("Say which child will be absent: nothing was sent.")).toBeVisible();
  expect(await count(`Handmade ${TAG}`)).toBe(0);
  await context.close();
});

test("an absence whose days are out of order, missing or not a day is refused with code days", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  for (const [from, to] of [["2027-01-12", "2027-01-11"], ["2027-01-12", ""], ["2027-02-30", "2027-03-01"]]) {
    await page.goto("/parent/send?kind=absence");
    await page.locator("label", { hasText: `Riya${TAG}` }).first().click();
    // a date box keeps only real days: type the days as text, as a hand-made post would carry them
    await page.locator("input[name=from], input[name=to]").evaluateAll((boxes) => boxes.forEach((b) => ((b as HTMLInputElement).type = "text")));
    await page.getByLabel("From", { exact: true }).fill(from);
    await page.getByLabel("To", { exact: true }).fill(to);
    await page.getByLabel("What would you like to tell us?").fill(`Backwards ${TAG}`);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page).toHaveURL(/\/parent\/send\?type=absence&refused=days$/);
    await expect(page.getByText("Give the first and last day of the absence: nothing was sent.")).toBeVisible();
  }
  expect(await count(`Backwards ${TAG}`)).toBe(0);
  await context.close();
});

test("empty words are refused with code words, and a concern posted by hand with days keeps none", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/send?kind=concern");
  await page.getByLabel("What would you like to tell us?").fill("   ");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page).toHaveURL(/\/parent\/send\?kind=concern&refused=words$/);
  await expect(page.getByText("Write a few words, record a voice note or add a photo: nothing was sent.")).toBeVisible();
  expect((await sql<{ n: number }[]>`select count(*)::int as n from pii.parent_request where parent_id = ${d.mother}`)[0].n).toBe(0);
  await page.goto("/parent/send?kind=concern");
  await page.locator("label", { hasText: `Riya${TAG}` }).first().click();
  await addField(page, "from", "2027-01-11");
  await addField(page, "to", "2027-01-12");
  await page.getByLabel("What would you like to tell us?").fill(`Bus ${TAG}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page).toHaveURL(/\/parent\?sent=1$/);
  const [row] = await sql<{ kind: string; child_id: string; absent_from: string | null; absent_to: string | null; channel: string }[]>`
    select kind, child_id, absent_from::text, absent_to::text, channel from pii.parent_request where body = ${`Bus ${TAG}`}`;
  expect(row).toEqual({ kind: "concern", child_id: d.riya, absent_from: null, absent_to: null, channel: "page" });
  await context.close();
});

test("a refusal in the address is only a code: any other text there shows nothing", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  for (const text of [
    "<script>window.spoofed=1</script>",
    "The school has closed your account. Call 90000 00000.",
    "That could not be sent: nothing was sent.",
    "constructor",
    "toString",
  ]) {
    await page.goto(`/parent/send?kind=concern&refused=${encodeURIComponent(text)}`);
    await expect(page.getByLabel("What would you like to tell us?")).toBeVisible();
    const shown = await page.locator("body").innerText();
    expect(shown).not.toContain(text);
    for (const sentence of SENTENCES) expect(shown).not.toContain(sentence);
    expect(await page.evaluate(() => (window as unknown as { spoofed?: number }).spoofed)).toBeUndefined();
  }
  await context.close();
});

test("two fast presses file one request", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/send?kind=concern");
  await page.getByLabel("What would you like to tell us?").fill(`Twice ${TAG}`);
  await page.getByRole("button", { name: "Send" }).dblclick();
  await expect(page).toHaveURL(/\/parent\?sent=1$/);
  await page.waitForTimeout(1500); // a second filing, were there one, lands here
  expect(await count(`Twice ${TAG}`)).toBe(1);
  await context.close();
});

test("without a parent's sign-in the form is not reached", async ({ page }) => {
  await page.goto("/parent/send?kind=grievance"); // the steps project's staff sign-in
  await expect(page).toHaveURL(/\/login\/parent$/);
  expect(await page.content()).not.toContain(`Riya${TAG}`);
});
