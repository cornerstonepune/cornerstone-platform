/**
 * U151 — SO-parent-request, /parent/send (School-OS F3, ADR 0147 items 3, 5, 12; slice `parent-desk` lines 2, 3).
 * Never layout. The checks:
 *   1 an absence is about one child: with two children the chooser starts on "Choose a child" and offers no "The whole
 *     family"; it is filed for the chosen child with channel 'page' and the parent is back on /parent
 *   2 "What is it?" reloads the page per kind: a grievance says who reads it, shows no days and files for the whole family
 *     (its first choice); a concern shows neither the days nor the grievance line
 *   3 with one child in the family no chooser shows and the absence is filed for that child
 *   4 an absence with no child is refused by its code (`?refused=child`) and nothing is filed; the kind is kept
 * Made-up rows only (tests/parent-desk-rows.ts); nothing is posted to WhatsApp or Chatwoot.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aDesk, forgetDesk, parentSignedIn, type DeskRows } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U151${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: DeskRows;

type Filed = { kind: string; child_id: string | null; body: string; absent_from: string | null; absent_to: string | null; channel: string };
const filed = (words: string) =>
  sql<Filed[]>`
    select kind, child_id, body, absent_from::text, absent_to::text, channel from pii.parent_request
    where body = ${words}`;

const GRIEVANCE_LINE = "It is read by your child's educator, the coordinator and the principal.";

test.beforeAll(async () => {
  d = await aDesk(sql, TAG);
});
test.afterAll(async () => {
  await forgetDesk(sql, d);
  await sql.end();
});

test("1. a parent tells the school one child will be absent @core", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/send?kind=absence");
  const chooser = page.getByLabel("Which child?");
  await expect(chooser.locator("option:checked")).toHaveText("Choose a child");
  await expect(chooser.locator("option", { hasText: "The whole family" })).toHaveCount(0);
  await chooser.selectOption({ label: `Arjun${TAG} Testfamily` });
  await page.getByLabel("From", { exact: true }).fill("2027-01-11");
  await page.getByLabel("To", { exact: true }).fill("2027-01-12");
  await page.getByLabel("What would you like to tell us?").fill(`Wedding ${TAG}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page).toHaveURL(/\/parent\?sent=1$/);
  expect(await filed(`Wedding ${TAG}`)).toEqual([
    { kind: "absence", child_id: d.arjun, body: `Wedding ${TAG}`, absent_from: "2027-01-11", absent_to: "2027-01-12", channel: "page" },
  ]);
  await context.close();
});

test("2. the kind reloads the page: a grievance says who reads it and files for the whole family", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/send?kind=concern");
  await expect(page.getByLabel("What would you like to tell us?")).toBeVisible();
  await expect(page.getByText(GRIEVANCE_LINE)).toHaveCount(0);
  await expect(page.getByLabel("From", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("To", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Which child?").locator("option").first()).toHaveText("The whole family");
  await page.getByRole("link", { name: "A grievance" }).click();
  await expect(page).toHaveURL(/\/parent\/send\?kind=grievance$/);
  await expect(page.getByText(GRIEVANCE_LINE)).toBeVisible();
  await expect(page.getByLabel("From", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Which child?").locator("option:checked")).toHaveText("The whole family");
  await page.getByLabel("What would you like to tell us?").fill(`Fees ${TAG}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page).toHaveURL(/\/parent\?sent=1$/);
  expect(await filed(`Fees ${TAG}`)).toEqual([
    { kind: "grievance", child_id: null, body: `Fees ${TAG}`, absent_from: null, absent_to: null, channel: "page" },
  ]);
  await page.goto("/parent/send?kind=grievance");
  await page.getByRole("link", { name: "A child will be absent" }).click();
  await expect(page).toHaveURL(/\/parent\/send\?kind=absence$/);
  await expect(page.getByLabel("From", { exact: true })).toBeVisible();
  await expect(page.getByText(GRIEVANCE_LINE)).toHaveCount(0);
  await context.close();
});

test("3. with one child in the family no chooser shows and the absence is that child's", async ({ browser }) => {
  // the second family keeps one child: its brother leaves the school (forgetDesk makes him inactive anyway)
  await sql`update child set active = false where id = ${d.other.arjun}`;
  const context = await parentSignedIn(browser, d.otherMother, d.other.phone);
  const page = await context.newPage();
  await page.goto("/parent/send?kind=absence");
  await expect(page.getByLabel("What would you like to tell us?")).toBeVisible();
  await expect(page.getByLabel("Which child?")).toHaveCount(0);
  await page.getByLabel("From", { exact: true }).fill("2027-01-13");
  await page.getByLabel("To", { exact: true }).fill("2027-01-13");
  await page.getByLabel("What would you like to tell us?").fill(`Fever ${TAG}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page).toHaveURL(/\/parent\?sent=1$/);
  expect(await filed(`Fever ${TAG}`)).toEqual([
    { kind: "absence", child_id: d.other.riya, body: `Fever ${TAG}`, absent_from: "2027-01-13", absent_to: "2027-01-13", channel: "page" },
  ]);
  await context.close();
});

test("4. an absence with no child is refused by its code and nothing is sent", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/send?kind=absence");
  await page.getByLabel("From", { exact: true }).fill("2027-01-11");
  await page.getByLabel("To", { exact: true }).fill("2027-01-12");
  await page.getByLabel("What would you like to tell us?").fill(`Nobody ${TAG}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page).toHaveURL(/\/parent\/send\?kind=absence&refused=child$/);
  await expect(page.getByText("Say which child will be absent: nothing was sent.")).toBeVisible();
  await expect(page.getByLabel("From", { exact: true })).toBeVisible();
  expect(await filed(`Nobody ${TAG}`)).toEqual([]);
  await page.goto("/parent/send?kind=concern&refused=words");
  await expect(page.getByText("Write what you would like to tell us: nothing was sent.")).toBeVisible();
  await context.close();
});

test("6. a day that is not a calendar day is refused, and two days compare as dates (#1156)", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  for (const [from, to] of [["infinity", "infinity"], ["2027-01-11", "infinity"], ["12027-01-01", "12027-01-02"]]) {
    await page.goto("/parent/send?kind=absence");
    await page.getByLabel("Which child?").selectOption({ label: `Arjun${TAG} Testfamily` });
    // a date box keeps only real days: type them as text, as a hand-made post would carry them
    await page.locator("input[name=from], input[name=to]").evaluateAll((boxes) => boxes.forEach((b) => ((b as HTMLInputElement).type = "text")));
    await page.getByLabel("From", { exact: true }).fill(from);
    await page.getByLabel("To", { exact: true }).fill(to);
    await page.getByLabel("What would you like to tell us?").fill(`Forever ${TAG}`);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page).toHaveURL(/\/parent\/send\?kind=absence&refused=days$/);
  }
  expect(await filed(`Forever ${TAG}`)).toEqual([]);
  await context.close();
});

test("7. the same words sent again from another page within two minutes file once (#1156)", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  for (let i = 0; i < 2; i++) {
    const page = await context.newPage();
    await page.goto("/parent/send?kind=concern");
    await page.getByLabel("What would you like to tell us?").fill(`Twice ${TAG}`);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page).toHaveURL(/\/parent\?sent=1$/);
  }
  expect(await filed(`Twice ${TAG}`)).toHaveLength(1);
  await context.close();
});

test("8. a child that is not an id, posted by hand, is refused as failed and nothing is filed (#1156 review)", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/send?kind=concern");
  await page.locator("select[name=child] option:checked").evaluate((o) => ((o as HTMLOptionElement).value = "abc"));
  await page.getByLabel("What would you like to tell us?").fill(`Notanid ${TAG}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page).toHaveURL(/\/parent\/send\?kind=concern&refused=failed$/);
  expect(await filed(`Notanid ${TAG}`)).toEqual([]);
  await context.close();
});
