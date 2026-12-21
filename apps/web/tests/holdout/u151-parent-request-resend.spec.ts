/**
 * Hidden (#1156, ADR 0164 item 5): what counts as a resend, and dates whose text order and date order agree.
 * Made-up families only (parent-desk-rows.ts); nothing is ever sent to WhatsApp.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aDesk, forgetDesk, parentSignedIn, type DeskRows } from "../parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U151R${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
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

async function send(page: Page, kind: string, words: string, child?: string, days?: [string, string]) {
  await page.goto(`/parent/send?kind=${kind}`);
  if (child) await page.locator("label", { hasText: child.replace(/ Testfamily$/, "") }).first().click(); // a child is a chip
  if (days) {
    await page.getByLabel("From", { exact: true }).fill(days[0]);
    await page.getByLabel("To", { exact: true }).fill(days[1]);
  }
  await page.getByLabel("What would you like to tell us?").fill(words);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page).toHaveURL(/\/parent\?sent=1$/);
}

test("days across a month and a year file (text and date order agree)", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await send(page, "absence", `Turn ${TAG}`, `Arjun${TAG} Testfamily`, ["2027-12-31", "2028-01-02"]);
  await send(page, "absence", `Nine ${TAG}`, `Arjun${TAG} Testfamily`, ["2027-01-09", "2027-01-10"]);
  expect(await count(`Turn ${TAG}`)).toBe(1);
  expect(await count(`Nine ${TAG}`)).toBe(1);
  await context.close();
});

test("the same words about another child, or as another kind, file again", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await send(page, "concern", `Same ${TAG}`, `Arjun${TAG} Testfamily`);
  await send(page, "concern", `Same ${TAG}`, `Riya${TAG} Testfamily`);
  await send(page, "grievance", `Same ${TAG}`, `Riya${TAG} Testfamily`);
  expect(await count(`Same ${TAG}`)).toBe(3);
  await context.close();
});

test("the same absence for other days files again; for the same days, once", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await send(page, "absence", `Fever ${TAG}`, `Arjun${TAG} Testfamily`, ["2027-02-01", "2027-02-01"]);
  await send(page, "absence", `Fever ${TAG}`, `Arjun${TAG} Testfamily`, ["2027-02-01", "2027-02-01"]);
  await send(page, "absence", `Fever ${TAG}`, `Arjun${TAG} Testfamily`, ["2027-02-08", "2027-02-08"]);
  expect(await count(`Fever ${TAG}`)).toBe(2);
  await context.close();
});

test("the same words sent after two minutes file again", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await send(page, "concern", `Later ${TAG}`);
  await sql`update pii.parent_request set created_at = created_at - interval '3 minutes' where body = ${`Later ${TAG}`}`;
  await send(page, "concern", `Later ${TAG}`);
  expect(await count(`Later ${TAG}`)).toBe(2);
  await context.close();
});

test("another family's identical words are not a resend of yours", async ({ browser }) => {
  const mine = await parentSignedIn(browser, d.mother, d.phone);
  await send(await mine.newPage(), "concern", `Both ${TAG}`);
  const theirs = await parentSignedIn(browser, d.otherMother, d.other.phone);
  await send(await theirs.newPage(), "concern", `Both ${TAG}`);
  expect(await count(`Both ${TAG}`)).toBe(2);
  await mine.close();
  await theirs.close();
});
