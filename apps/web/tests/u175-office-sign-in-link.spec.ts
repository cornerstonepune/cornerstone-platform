/**
 * U175 — the office hands a parent their sign-in link (ADR 0175, #1232). Never layout.
 *   1 the office presses "Copy sign-in link" on a parent with a phone: the page shows the link once, with its words; a
 *     signed-out browser opens it, presses "Open my family's page" and is that parent; the link then has run out;
 *     the row lasts 48 hours and names who made it; the token itself is in no row
 *   2 a parent with no phone has no "Copy sign-in link"
 * Made-up rows only (tests/parent-desk-rows.ts); the office is the signed-in coordinator.
 */
import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import {
  aDesk,
  forgetDesk,
  signedOut,
  type DeskRows,
} from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U175${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: DeskRows;

test.beforeAll(async () => {
  d = await aDesk(sql, TAG);
});
test.afterAll(async () => {
  await sql`delete from parent_wa_link where parent_id = ${d.mother}`.catch(
    () => undefined,
  );
  await forgetDesk(sql, d);
  await sql.end();
});

test("1. the office copies a parent's link; it signs that parent in once @core", async ({
  page,
  browser,
}) => {
  await page.goto(`/setup/families/${d.family}`);
  await page
    .getByRole("button", { name: `Copy sign-in link Priya${TAG}` })
    .click();
  const field = page.getByRole("textbox", { name: /sign-in link/i });
  await expect(field).toBeVisible();
  const link = await field.inputValue();
  expect(link).toMatch(/\/login\/parent\/open\?token=[\w-]{40,}$/);
  await expect(page.getByText(/Works once, for 48 hours/)).toBeVisible();
  await expect(page).not.toHaveURL(/token=/);
  const token = new URL(link).searchParams.get("token")!;
  const [row] = await sql<
    { hours: number; made_by: string | null; raw: number }[]
  >`
    select extract(epoch from expires_at - created_at)::int / 3600 as hours, made_by,
           (select count(*)::int from parent_wa_link where token_hash = ${token}) as raw
    from parent_wa_link where token_hash = ${createHash("sha256").update(token).digest("hex")}`;
  expect(row.hours).toBe(48);
  expect(row.made_by).toBe("e2e@cornerstone.test");
  expect(row.raw).toBe(0);

  const ctx = await signedOut(browser);
  const parent = await ctx.newPage();
  await parent.goto(`/login/parent/open?token=${token}`);
  await parent.getByRole("button", { name: "Open my family's page" }).click();
  await expect(parent).toHaveURL(/\/parent$/);
  await expect(parent.getByText(`Riya${TAG}`).first()).toBeVisible();
  const again = await signedOut(browser);
  const second = await again.newPage();
  await second.goto(`/login/parent/open?token=${token}`);
  await expect(second.getByText(/This link has run out/)).toBeVisible();
  await expect(
    second.getByText(/ask the school's office for a new link/i).first(),
  ).toBeVisible();
  await ctx.close();
  await again.close();
});

test("2. a parent with no phone has no Copy sign-in link", async ({ page }) => {
  await page.goto(`/setup/families/${d.family}`);
  await expect(
    page.getByRole("button", { name: `Copy sign-in link Priya${TAG}` }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: `Copy sign-in link Nikhil${TAG}` }),
  ).toHaveCount(0);
});
