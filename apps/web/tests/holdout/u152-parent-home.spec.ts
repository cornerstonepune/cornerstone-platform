/**
 * U152, hidden — SO-parent-home shows one family only: never another family's child or request, never what the other
 * parent of the family sent; and a cookie whose number is now nobody's, or now another family's parent's, opens nothing
 * (ADR 0145 items 2, 3, 5; ADR 0147 item 2). Made-up rows only; every number change is put back.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aDesk, aRequest, forgetDesk, parentSignedIn, type DeskRows } from "../parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U152H${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: DeskRows;

test.beforeAll(async () => {
  d = await aDesk(sql, TAG);
});
test.afterAll(async () => {
  await sql`update pii.parent set phone = ${d.other.phone} where parent_id = ${d.otherMother}`;
  await sql`update pii.parent set phone = ${d.phone} where parent_id = ${d.mother}`;
  await forgetDesk(sql, d);
  await sql.end();
});

test("a parent sees their own requests, never the other parent's nor another family's", async ({ browser }) => {
  await aRequest(sql, d.mother, "concern", `Mother ${TAG}`);
  await aRequest(sql, d.father, "grievance", `Father ${TAG}`);
  await aRequest(sql, d.otherMother, "concern", `Other family ${TAG}`);
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent");
  await expect(page.getByText(`Mother ${TAG}`)).toBeVisible();
  const html = await page.content();
  for (const never of [`Father ${TAG}`, `Other family ${TAG}`, `RiyaX${TAG}`, `ArjunX${TAG}`]) expect(html).not.toContain(never);
  await context.close();
});

test("another family's parent sees only their own children", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.otherMother, d.other.phone);
  const page = await context.newPage();
  await page.goto("/parent");
  await expect(page.getByRole("region", { name: "Your children" })).toContainText(`RiyaX${TAG}`);
  const html = await page.content();
  expect(html).not.toContain(`Riya${TAG}`);
  expect(html).not.toContain(`Arjun${TAG}`);
  await context.close();
});

test("a cookie whose number the school took away opens nothing", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  await sql`update pii.parent set phone = null where parent_id = ${d.mother}`;
  try {
    const page = await context.newPage();
    await page.goto("/parent");
    await expect(page).toHaveURL(/\/login\/parent$/);
    expect(await page.content()).not.toContain(`Riya${TAG}`);
  } finally {
    await sql`update pii.parent set phone = ${d.phone} where parent_id = ${d.mother}`;
    await context.close();
  }
});

test("a cookie whose number now belongs to another family's parent opens nothing", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  await sql`update pii.parent set phone = null where parent_id = ${d.mother}`;
  await sql`update pii.parent set phone = ${d.phone} where parent_id = ${d.otherMother}`;
  try {
    const page = await context.newPage();
    await page.goto("/parent");
    await expect(page).toHaveURL(/\/login\/parent$/);
    const html = await page.content();
    expect(html).not.toContain(`RiyaX${TAG}`);
    expect(html).not.toContain(`Riya${TAG}`);
  } finally {
    await sql`update pii.parent set phone = ${d.other.phone} where parent_id = ${d.otherMother}`;
    await sql`update pii.parent set phone = ${d.phone} where parent_id = ${d.mother}`;
    await context.close();
  }
});
