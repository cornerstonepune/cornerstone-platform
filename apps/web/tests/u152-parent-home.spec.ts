/**
 * U152 — SO-parent-home, /parent (School-OS F3, ADR 0147; slice `parent-desk` line 1). Three checks, never layout:
 *   1 a signed-in parent sees their own two children and the family's fees (owed, paid, balance), signed in as the masked phone
 *   2 what they sent shows, with its date and words; after a form, "Sent. The school will answer you on WhatsApp."
 *   3 "Sign out" ends the session: /parent goes to /login/parent again
 * Made-up rows only (tests/parent-desk-rows.ts); the parent's cookie is signed as the site signs it.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aDesk, aRequest, forgetDesk, masked, parentSignedIn, type DeskRows } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U152${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: DeskRows;

test.beforeAll(async () => {
  d = await aDesk(sql, TAG);
});
test.afterAll(async () => {
  await forgetDesk(sql, d);
  await sql.end();
});

test("1. a parent sees their own children and the family's fees @core", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent");
  const children = page.getByRole("region", { name: "Your children" });
  await expect(children).toContainText(`Riya${TAG}`);
  await expect(children).toContainText(`Arjun${TAG}`);
  const fees = page.getByRole("region", { name: "Fees" });
  await expect(fees).toContainText("₹2,88,500.00");
  await expect(fees).toContainText("₹77,500.00");
  await expect(fees).toContainText("₹2,11,000.00");
  await expect(page.getByText(`Signed in as ${masked(d.phone)}`)).toBeVisible();
  expect(await page.content()).not.toContain(d.phone);
  await context.close();
});

test("2. what the parent sent shows, with its date and words", async ({ browser }) => {
  await aRequest(sql, d.mother, "absence", `Wedding ${TAG}`, d.arjun, "2027-01-11", "2027-01-12");
  await aRequest(sql, d.mother, "concern", `Bus ${TAG}`);
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent?sent=1");
  await expect(page.getByText("Sent. The school will answer you on WhatsApp.")).toBeVisible();
  const sent = page.getByRole("region", { name: "What you sent" });
  await expect(sent).toContainText(`Wedding ${TAG}`);
  await expect(sent).toContainText(`Arjun${TAG}`);
  await expect(sent).toContainText(`Bus ${TAG}`);
  const today = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
  await expect(sent).toContainText(today);
  await expect(page.getByRole("link", { name: "Raise a grievance" })).toHaveAttribute("href", "/parent/send?kind=grievance");
  await context.close();
});

test("3. Sign out ends the parent's session", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login\/parent$/);
  await page.goto("/parent");
  await expect(page).toHaveURL(/\/login\/parent$/);
  await context.close();
});
