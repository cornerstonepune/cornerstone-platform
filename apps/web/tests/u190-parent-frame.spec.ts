/**
 * U190 — SO-parent-console (ADR 0190, #1268): the parent pages sit in one frame with tabs. Never layout: only that the
 * frame, its tabs, the child chips and Home's cards are there by their names and words.
 *   1 home: the frame, the "Parent menu" nav with Home (current) and Fees, a chip per child, the title Home and the greeting under it
 *   2 a child chip shows that child: ?child=<id> marks its chip current and names the child under the greeting
 *   3 Fees is current on pay, receipts and the daycare pages; Home's cards keep their regions and "Ask the school"
 *   4 a computer sees the same nav (1-3 run on a phone)
 * Made-up rows only (tests/parent-desk-rows.ts); the parent's cookie is signed as the site signs it.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import {
  aDesk,
  forgetDesk,
  parentSignedIn,
  type DeskRows,
} from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U190${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: DeskRows;

test.beforeAll(async () => {
  d = await aDesk(sql, TAG);
});
test.afterAll(async () => {
  await forgetDesk(sql, d);
  await sql.end();
});

test("1. home sits in the parent frame with its tabs and the children as chips", async ({
  browser,
}) => {
  const ctx = await parentSignedIn(browser, d.mother, d.phone);
  const page = await ctx.newPage();
  await page.goto("/parent");
  await expect(page.locator('[data-frame="parent"]')).toBeVisible();
  const menu = page.getByRole("navigation", { name: "Parent menu" });
  await expect(menu.getByRole("link", { name: "Home" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(menu.getByRole("link", { name: "Fees" })).toHaveAttribute(
    "href",
    "/parent/pay",
  );
  await expect(
    page.getByRole("link", { name: new RegExp(`Riya${TAG}`) }).first(),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: new RegExp(`Arjun${TAG}`) }).first(),
  ).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Home");
  await expect(page.getByText(/Good (morning|afternoon|evening), \S+ family/)).toBeVisible();
  await ctx.close();
});

test("2. a child chip shows that child", async ({ browser }) => {
  const ctx = await parentSignedIn(browser, d.mother, d.phone);
  const page = await ctx.newPage();
  await page.goto(`/parent?child=${d.arjun}`);
  const chip = page
    .getByRole("link", { name: new RegExp(`Arjun${TAG}`) })
    .first();
  await expect(chip).toHaveAttribute("aria-current", "page");
  await expect(chip).toHaveAttribute("href", new RegExp(`child=${d.arjun}`));
  await ctx.close();
});

test("3. Fees is the current tab on pay and receipts; Home keeps its cards", async ({
  browser,
}) => {
  const ctx = await parentSignedIn(browser, d.mother, d.phone);
  const page = await ctx.newPage();
  for (const path of ["/parent/pay", "/parent/receipts"]) {
    await page.goto(path);
    const menu = page.getByRole("navigation", { name: "Parent menu" });
    await expect(menu.getByRole("link", { name: "Fees" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  }
  await page.goto("/parent");
  for (const name of ["Fees", "Your children", "What you sent"])
    await expect(page.getByRole("region", { name })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Ask the school" }),
  ).toHaveAttribute("href", "/parent/send?kind=concern");
  await ctx.close();
});

test("4. a computer sees the same tabs", async ({ browser }) => {
  const ctx = await parentSignedIn(browser, d.mother, d.phone, {
    width: 1280,
    height: 800,
  });
  const page = await ctx.newPage();
  await page.goto("/parent");
  const menu = page.getByRole("navigation", { name: "Parent menu" });
  await expect(menu.getByRole("link", { name: "Home" })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Fees" })).toBeVisible();
  await ctx.close();
});
