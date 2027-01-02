/**
 * U167 — the office's daycare (ticket #1137; ADR 0159; Karthik, an office role): the payments parents say they made, on the family's
 * page, and the one list of places, /fees/care (ADR 0338). Three checks, never layout:
 *   1 the family's page says the payment, its reference, the day paid and how it sits beside what they owe; recording it drops the
 *     family's balance by it; refusing it needs a reason, keeps the claim and moves no money. An old link to the claim lands there
 *   2 the list shows the month's booking: the child, the week, the month's fee, not paid; the table holds no booking form (#1204):
 *     a row's Change opens that child's days on the family's page
 *   3 an educator outside the office, and a parent, are refused: no claim, reference or booking shows
 * The rows are tests/care-desk-rows.ts. Claims and money are never deleted; `forgetCareDesk` takes the children out.
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { aCareDesk, balanceOf, forgetCareDesk, MONTH, type CareDeskRows } from "./care-desk-rows";
import { openNow, placesIn, recordClaim } from "./family-page";
import { parentSignedIn } from "./parent-desk-rows";
import { aPerson, forgetPerson } from "./rows";
import { dateWords } from "../lib/week";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U167${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const EDUCATOR = { email: `u167-educator-${TAG.toLowerCase()}@cornerstone.test`, name: "U167 Educator", role: "educator", classes: [] };
const PASSWORD = "u167-a-long-test-password";
let d: CareDeskRows;

test.beforeAll(async () => {
  d = await aCareDesk(sql, TAG);
  await aPerson(sql, { ...EDUCATOR, password: PASSWORD });
});
test.afterAll(async () => {
  await forgetCareDesk(sql, d);
  await forgetPerson(sql, EDUCATOR.email);
  await sql.end();
});

const claimOf = (id: string) =>
  sql<{ status: string; reason: string | null; payment: string | null }[]>`
    select status, reason, fee_payment_id::text as payment from pii.payment_claim where id = ${id}`.then((r) => r[0]);

test("1. a payment a parent says they made shows beside what they owe; it is recorded, or refused with a reason", async ({ page }) => {
  await page.goto(`/fees/care?claim=${d.claim}`);
  await expect(page, "an old link to the claim opens the family's page").toHaveURL(new RegExp(`/setup/families/${d.family}`));
  const first = openNow(page, `UTRC${TAG}`);
  await expect(first).toContainText("₹25,000");
  await expect(first).toContainText("₹5,000 less than they owe");
  await expect(first).toContainText(`Priya${TAG} Testfamily`);
  await expect(first).toContainText(dateWords(d.paidOn));
  await expect(first).not.toContainText("used before");

  const before = await balanceOf(sql, d.family);
  await recordClaim(page, `UTRC${TAG}`);
  await expect(page.getByText(/₹25,000 recorded for the /)).toBeVisible();
  const accepted = await claimOf(d.claim);
  expect(accepted.status).toBe("accepted");
  const [pay] = await sql<{ amount: string; route: string; reference: string; by: string }[]>`
    select amount::text, route, reference, recorded_by as by from fee_payment where id = ${accepted.payment}`;
  expect(pay).toMatchObject({ amount: "25000.00", route: "transfer", reference: `UTRC${TAG}` });
  expect(pay.by).toMatch(/@/);
  expect(await balanceOf(sql, d.family)).toBe(before - 25000);

  // refused without a reason: a form sent past the browser's own check changes nothing
  await openNow(page, `UTRD${TAG}`).getByRole("button", { name: "It is not there" }).click();
  const no = page.getByRole("dialog", { name: "The payment has not come" });
  await no.getByRole("textbox").evaluate((el) => el.removeAttribute("required"));
  await no.getByRole("button", { name: "Say it has not come" }).click();
  await expect(page.getByText("Say why: nothing was changed.")).toBeVisible();
  expect((await claimOf(d.second)).status).toBe("submitted");

  await page.goto(`/setup/families/${d.family}`);
  await openNow(page, `UTRD${TAG}`).getByRole("button", { name: "It is not there" }).click();
  await no.getByRole("textbox").fill(`No such payment in the bank ${TAG}`);
  await no.getByRole("button", { name: "Say it has not come" }).click();
  await expect(page.getByText("Rejected.")).toBeVisible();
  expect(await claimOf(d.second)).toMatchObject({ status: "rejected", reason: `No such payment in the bank ${TAG}`, payment: null });
  expect(await balanceOf(sql, d.family)).toBe(before - 25000);
  await expect(openNow(page, `UTRD${TAG}`)).toHaveCount(0);
});

test("2. the list shows the month's booking with its week and fee, and Change opens it on the family's page", async ({ page }) => {
  const row = await placesIn(page, MONTH, `RiyaB${TAG}`);
  await expect(row).toContainText("Daycare");
  await expect(row).toContainText("13:30–17:30");
  await expect(row).toContainText("₹8,000");
  await expect(row).toContainText("To pay");
  // #1204: the table is for scanning; the booking's time form lives in the child's window
  await expect(page.getByRole("region", { name: "Daycare, clubs, bus", exact: true }).locator("input[type=time]")).toHaveCount(0);
  await row.getByRole("link", { name: `Change, RiyaB${TAG} Testfamily` }).click();
  await expect(page).toHaveURL(new RegExp(`/setup/families/${d.booked.family}`));
  const box = page.getByRole("dialog", { name: `RiyaB${TAG}'s daycare, clubs and bus` });
  await expect(box.getByRole("button", { name: `Change booking of RiyaB${TAG} Testfamily` })).toBeVisible();
  await expect(box.getByLabel(`Mon start 1 of RiyaB${TAG} Testfamily`)).toHaveValue("13:30");
});

async function educatorSignedIn(browser: Browser) {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("School email").fill(EDUCATOR.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).toHaveURL(/\/my-day$/);
  return { context, page };
}

test("3. an educator outside the office and a parent are refused: no claim, reference or booking shows", async ({ browser }) => {
  const { context, page } = await educatorSignedIn(browser);
  for (const at of ["/fees/care", `/fees/care?claim=${d.claim}`, `/fees/care?month=${MONTH}`, `/setup/families/${d.family}`]) {
    await page.goto(at);
    await expect(page.getByRole("heading", { name: "Not one of your classes" })).toBeVisible();
    await expect(page.getByText(`Priya${TAG}`)).toHaveCount(0);
    await expect(page.getByText(`UTRC${TAG}`)).toHaveCount(0);
    await expect(page.getByText(`RiyaB${TAG}`)).toHaveCount(0);
  }
  await context.close();

  const parent = await parentSignedIn(browser, d.mother, d.phone);
  const p = await parent.newPage();
  await p.goto("/fees/care");
  await expect(p).not.toHaveURL(/\/fees\/care/);
  await expect(p.getByText(`UTRC${TAG}`)).toHaveCount(0);
  await parent.close();
});
