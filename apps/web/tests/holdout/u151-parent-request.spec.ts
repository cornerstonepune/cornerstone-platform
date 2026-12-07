/**
 * U151, hidden — SO-parent-request files only for the signed-in parent's own family: a child of another family posted by
 * hand files nothing; days out of order or missing, and empty words, are refused; a concern keeps no days; no parent's
 * sign-in (a staff one included) reaches the form (ADR 0145 items 3, 4; ADR 0147 item 12). Made-up rows only.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aDesk, forgetDesk, parentSignedIn, type DeskRows } from "../parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U151H${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: DeskRows;

const count = async (words: string) =>
  (await sql<{ n: number }[]>`select count(*)::int as n from pii.parent_request where body = ${words}`)[0].n;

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
  await page.getByLabel("Which child?").selectOption({ label: `Riya${TAG} Testfamily` });
  await page.locator("select[name=child] option:checked").evaluate((o, id) => ((o as HTMLOptionElement).value = id), d.other.riya);
  await page.getByLabel("From", { exact: true }).fill("2027-01-11");
  await page.getByLabel("To", { exact: true }).fill("2027-01-12");
  await page.getByLabel("What would you like to tell us?").fill(`Stranger ${TAG}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("That could not be sent: nothing was sent.")).toBeVisible();
  expect(await count(`Stranger ${TAG}`)).toBe(0);
  await context.close();
});

test("an absence whose last day is before the first, or with a day missing, is refused", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  for (const [from, to] of [["2027-01-12", "2027-01-11"], ["2027-01-12", ""]]) {
    await page.goto("/parent/send?kind=absence");
    await page.getByLabel("Which child?").selectOption({ label: `Riya${TAG} Testfamily` });
    await page.getByLabel("From", { exact: true }).fill(from);
    await page.getByLabel("To", { exact: true }).fill(to);
    await page.getByLabel("What would you like to tell us?").fill(`Backwards ${TAG}`);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("Give the first and last day of the absence: nothing was sent.")).toBeVisible();
  }
  expect(await count(`Backwards ${TAG}`)).toBe(0);
  await context.close();
});

test("empty words are refused, and a concern keeps no days", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/send?kind=concern");
  await page.getByLabel("What would you like to tell us?").fill("   ");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Write what you would like to tell us: nothing was sent.")).toBeVisible();
  expect((await sql<{ n: number }[]>`select count(*)::int as n from pii.parent_request where parent_id = ${d.mother}`)[0].n).toBe(0);
  await page.goto("/parent/send?kind=concern");
  await page.getByLabel("Which child?").selectOption({ label: `Riya${TAG} Testfamily` });
  await page.getByLabel("From", { exact: true }).fill("2027-01-11");
  await page.getByLabel("To", { exact: true }).fill("2027-01-12");
  await page.getByLabel("What would you like to tell us?").fill(`Bus ${TAG}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page).toHaveURL(/\/parent\?sent=1$/);
  const [row] = await sql<{ kind: string; child_id: string; absent_from: string | null; channel: string }[]>`
    select kind, child_id, absent_from::text, channel from pii.parent_request where body = ${`Bus ${TAG}`}`;
  expect(row).toEqual({ kind: "concern", child_id: d.riya, absent_from: null, channel: "page" });
  await context.close();
});

test("without a parent's sign-in the form is not reached", async ({ page }) => {
  await page.goto("/parent/send?kind=grievance"); // the steps project's staff sign-in
  await expect(page).toHaveURL(/\/login\/parent$/);
  expect(await page.content()).not.toContain(`Riya${TAG}`);
});
