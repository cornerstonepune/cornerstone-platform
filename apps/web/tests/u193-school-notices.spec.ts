/**
 * U193 — Notices (ADR 0193, #1285): the school writes a notice, the parents it is for see it on Home. Never layout.
 *   1 the coordinator publishes a whole-school notice: a confirm step first, then it is in the list
 *   2 a parent sees it in "From the school" on Home; a notice for another grade never shows
 *   3 a withdrawn notice leaves the parent's Home
 *   4 an educator without the right has no Publish
 * Made-up rows only (tests/desk-rows.ts staff, tests/parent-desk-rows.ts family: children in K1 and G2).
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { COORDINATOR, EDUCATOR, deskRows, signedIn } from "./desk-rows";
import {
  aDesk,
  forgetDesk,
  parentSignedIn,
  type DeskRows,
} from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U193${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const TITLE = `Annual day ${TAG}`;
const OTHER = `Grade 3 trip ${TAG}`;
let d: DeskRows;

test.beforeAll(async () => {
  await deskRows(sql);
  d = await aDesk(sql, TAG);
  const [{ t }] = await sql<
    { t: string }[]
  >`select id as t from tenant limit 1`;
  const [{ s }] = await sql<
    { s: string }[]
  >`select id as s from staff where tenant_id = ${t} limit 1`;
  await sql`insert into school_notice (tenant_id, title, body, grades, published_by) values (${t}, ${OTHER}, 'Only for Grade 3', ${["G3"]}, ${s})`;
});
test.afterAll(async () => {
  await forgetDesk(sql, d);
  await sql.end();
});

test("1. the coordinator publishes a whole-school notice after a confirm", async ({
  browser,
}) => {
  const ctx = await signedIn(browser, COORDINATOR.email);
  const page = await ctx.newPage();
  await page.goto("/notices");
  await expect(
    page.getByRole("heading", { level: 1, name: "Notices" }),
  ).toBeVisible();
  await page.getByLabel("Title").fill(TITLE);
  await page.getByLabel("Words").fill("Children at school by 4:30 pm.");
  await page.getByRole("button", { name: "Publish" }).click();
  const confirm = page.getByRole("dialog");
  await expect(confirm).toContainText(/famil/);
  await confirm.getByRole("button", { name: "Yes, publish" }).click();
  await expect(
    page.getByRole("row", { name: new RegExp(TITLE) }),
  ).toBeVisible();
  await ctx.close();
});

test("2. a parent sees it on Home, and never another grade's notice", async ({
  browser,
}) => {
  const ctx = await parentSignedIn(browser, d.mother, d.phone);
  const page = await ctx.newPage();
  await page.goto("/parent");
  const card = page.getByRole("region", { name: "From the school" });
  await expect(card).toContainText(TITLE);
  await expect(page.getByText(OTHER)).toHaveCount(0);
  await ctx.close();
});

test("3. a withdrawn notice leaves the parent's Home", async ({ browser }) => {
  const staff = await signedIn(browser, COORDINATOR.email);
  const page = await staff.newPage();
  await page.goto("/notices");
  await page
    .getByRole("row", { name: new RegExp(TITLE) })
    .getByRole("button", { name: "Withdraw" })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Yes, withdraw" })
    .click();
  await staff.close();
  const ctx = await parentSignedIn(browser, d.mother, d.phone);
  const home = await ctx.newPage();
  await home.goto("/parent");
  await expect(home.getByText(TITLE)).toHaveCount(0);
  await ctx.close();
});

test("4. an educator without the right has no Publish", async ({ browser }) => {
  const ctx = await signedIn(browser, EDUCATOR.email);
  const page = await ctx.newPage();
  await page.goto("/notices");
  await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);
  await ctx.close();
});
