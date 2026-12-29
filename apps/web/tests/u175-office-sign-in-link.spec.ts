/**
 * U175 — the office hands a parent their own link (ADR 0175, and ADR 0298: it lasts). Never layout.
 *   1 the office presses "Copy sign-in link" on a parent with a phone: the page shows the link, the family's name in it; a signed-out
 *     browser opens it, presses "Open my family's page" and is that parent; pressed again the link is the same; the row has no end
 *     and names who made it; the key itself is in no row
 *   2 a parent with no phone has no "Copy sign-in link"
 * Made-up rows only (tests/parent-desk-rows.ts); the office is the signed-in coordinator.
 */
import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { messageAbout } from "./family-page";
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

test("1. the office copies a parent's lasting link; it signs that parent in", async ({ page, browser }) => {
  const take = async () => {
    const box = await messageAbout(page, d.family, "Sign-in link", `Priya${TAG}`);
    await box.getByRole("button", { name: `Copy sign-in link Priya${TAG}` }).click();
    const field = page.getByRole("textbox", { name: /sign-in link/i });
    await expect(field).toBeVisible();
    return field.inputValue();
  };
  const link = await take();
  expect(link).toMatch(/\/parent\/[a-z0-9-]+-[a-z2-9]{16}$/);
  await expect(page.getByText(/It does not run out/)).toBeVisible();
  const key = link.slice(-16);
  expect(page.url()).not.toContain(key);
  const [row] = await sql<{ ends: string | null; made_by: string | null; raw: number }[]>`
    select expires_at::text as ends, made_by, (select count(*)::int from parent_wa_link where token_hash = ${key}) as raw
    from parent_wa_link where token_hash = ${createHash("sha256").update(key).digest("hex")}`;
  expect(row).toEqual({ ends: null, made_by: "e2e@cornerstone.test", raw: 0 });

  const ctx = await signedOut(browser);
  const parent = await ctx.newPage();
  await parent.goto(link);
  await parent.getByRole("button", { name: "Open my family's page" }).click();
  await expect(parent).toHaveURL(/\/parent$/);
  await expect(parent.getByText(`Riya${TAG}`).first()).toBeVisible();
  await ctx.close();
  expect(await take()).toBe(link);
});

test("2. a parent with no phone has no Copy sign-in link", async ({ page }) => {
  const box = await messageAbout(page, d.family, "Sign-in link", `Priya${TAG}`);
  await expect(
    page.getByRole("button", { name: `Copy sign-in link Priya${TAG}` }),
  ).toBeVisible();
  await expect(box.getByRole("radio", { name: new RegExp(`^Nikhil${TAG}`) })).toBeDisabled();
  await expect(
    page.getByRole("button", { name: `Copy sign-in link Nikhil${TAG}` }),
  ).toHaveCount(0);
});
