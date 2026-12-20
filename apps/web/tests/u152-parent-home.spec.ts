/**
 * U152 — SO-parent-home, /parent (School-OS F3, ADR 0147; slice `parent-desk` line 1). Never layout. The checks:
 *   1 a signed-in parent sees their own two children and the family's fees (owed, paid, balance), signed in as the masked phone
 *   2 what they sent shows, with its date and words; an absence of days reads "absent 11 Jan–12 Jan", of one day
 *     "absent 13 Jan"; after a form, "Sent. The school will answer you on WhatsApp."
 *   3 "Sign out" ends the session: /parent goes to /login/parent again
 *   4 a family that paid more than it owes is "In credit" by the positive amount, never a negative balance
 *   1b nothing due now but money owed: Balance carries "not due yet" (#1100)
 *   Money is whole rupees with no paise (ADR 0271); the greeting names the family by the one rule (pii.family_name).
 * Made-up rows only (tests/parent-desk-rows.ts); the parent's cookie is signed as the site signs it.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aPayment } from "./fee-rows";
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
  // whole rupees, never paise on a whole amount (ADR 0271: the money format of the fee screens, `rs`)
  await expect(fees).toContainText("₹2,88,500");
  await expect(fees).toContainText("₹77,500");
  await expect(fees).toContainText("₹2,11,000");
  await expect(fees).not.toContainText(".00");
  await expect(page.getByText(`Signed in as ${masked(d.phone)}`)).toBeVisible();
  expect(await page.content()).not.toContain(d.phone);
  await context.close();
});

test("1b. nothing due now but money owed: the balance is tagged not due yet (#1100)", async ({ browser }) => {
  // the made-up family owes 2,11,000 with its next payment still to come: nothing is due now
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent");
  await expect(page.getByText("Nothing is due now. Thank you.")).toBeVisible();
  const fees = page.getByRole("region", { name: "Fees" });
  await expect(fees).toContainText("not due yet");
  await expect(fees).not.toContainText("paid up");
  await expect(fees).not.toContainText("due now");
  await context.close();
});

test("2. what the parent sent shows, with its date and words", async ({ browser }) => {
  await aRequest(sql, d.mother, "absence", `Wedding ${TAG}`, d.arjun, "2027-01-11", "2027-01-12");
  await aRequest(sql, d.mother, "concern", `Bus ${TAG}`);
  await aRequest(sql, d.mother, "absence", `Fever ${TAG}`, d.riya, "2027-01-13", "2027-01-13");
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent?sent=1");
  await expect(page.getByText("Sent. The school will answer you on WhatsApp.")).toBeVisible();
  const sent = page.getByRole("region", { name: "What you sent" });
  await expect(sent).toContainText(`Wedding ${TAG}`);
  await expect(sent).toContainText(`Arjun${TAG}`);
  await expect(sent).toContainText(`Bus ${TAG}`);
  await expect(sent).toContainText(`Arjun${TAG} absent 11 Jan–12 Jan`);
  await expect(sent).toContainText(`Riya${TAG} absent 13 Jan`);
  await expect(sent).not.toContainText("13 Jan–13 Jan");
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

test("4. a family that paid more than it owes is in credit, never a negative balance", async ({ browser }) => {
  // the family pays its balance of 2,11,000 and 1,500 more (money is never deleted: the family stays as tagged rows)
  await aPayment(sql, d, 212500, "transfer", `UTR2${TAG}`, "2026-12-10");
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent");
  const fees = page.getByRole("region", { name: "Fees" });
  await expect(fees).toContainText("In credit");
  await expect(fees).toContainText("₹1,500");
  await expect(fees).not.toContainText(".00");
  await expect(fees).not.toContainText("-1,500");
  await expect(fees).not.toContainText("−1,500");
  await expect(fees).not.toContainText("not due yet");
  await context.close();
});

test("5. the greeting names the family by the children's surname, as the console does (ADR 0271)", async ({ browser }) => {
  // the mother keeps her own surname: the family is still the children's (Families, Fees and Home say the same name)
  await sql`update pii.parent set last_name = ${`Maiden${TAG}`} where parent_id = ${d.mother}`;
  const [{ name }] = await sql<{ name: string }[]>`select pii.family_name(${d.family}::uuid) as name`;
  expect(name).toBe("Testfamily");
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent");
  await expect(page.getByText(/, Testfamily family\./)).toBeVisible();
  await expect(page.getByText(`Maiden${TAG} family`)).toHaveCount(0);
  await context.close();
});
