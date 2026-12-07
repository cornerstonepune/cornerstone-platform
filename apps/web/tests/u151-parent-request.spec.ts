/**
 * U151 — SO-parent-request, /parent/send (School-OS F3, ADR 0147 items 3, 5, 12; slice `parent-desk` lines 2, 3).
 * Three checks, never layout:
 *   1 an absence (child, first and last day, reason) is filed for the family with channel 'page' and the parent is back on /parent
 *   2 a grievance says who reads it (the child's educator, the coordinator and the principal) and files for the whole family
 *   3 an absence with no child is refused and nothing is filed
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
    where parent_id = ${d.mother} and body = ${words}`;

test.beforeAll(async () => {
  d = await aDesk(sql, TAG);
});
test.afterAll(async () => {
  await forgetDesk(sql, d);
  await sql.end();
});

test("1. a parent tells the school a child will be absent @core", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/send?kind=absence");
  await page.getByLabel("Which child?").selectOption({ label: `Arjun${TAG} Testfamily` });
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

test("2. a grievance says who reads it and files for the whole family", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/send?kind=grievance");
  await expect(page.getByRole("radio", { name: "A grievance" })).toBeChecked();
  await expect(page.getByText("It is read by your child's educator, the coordinator and the principal.")).toBeVisible();
  await page.getByLabel("Which child?").selectOption({ label: "The whole family" });
  await page.getByLabel("What would you like to tell us?").fill(`Fees ${TAG}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page).toHaveURL(/\/parent\?sent=1$/);
  expect(await filed(`Fees ${TAG}`)).toEqual([
    { kind: "grievance", child_id: null, body: `Fees ${TAG}`, absent_from: null, absent_to: null, channel: "page" },
  ]);
  await context.close();
});

test("3. an absence with no child is refused and nothing is sent", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/send?kind=absence");
  await page.getByLabel("Which child?").selectOption({ label: "The whole family" });
  await page.getByLabel("From", { exact: true }).fill("2027-01-11");
  await page.getByLabel("To", { exact: true }).fill("2027-01-12");
  await page.getByLabel("What would you like to tell us?").fill(`Nobody ${TAG}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Say which child will be absent: nothing was sent.")).toBeVisible();
  expect(await filed(`Nobody ${TAG}`)).toEqual([]);
  await context.close();
});
