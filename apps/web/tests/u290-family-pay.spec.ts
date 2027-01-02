/**
 * U290 — a payment recorded, and its receipt sent, on the family's own page (/setup/families/[id]; docs/ux/nav). Never layout:
 *   1 the office presses Record a payment there, saves it, and the page answers with the new balance; What happened lists the payment
 *   2 a cheque with no number is refused on the same page, in words, and nothing is recorded
 *   3 a wrong payment is put right there (Fix → Reverse, with why): the page says so and the money is owed again
 *   4 a family with money late has its invoice to send under Open now, the words each parent gets in the Message window (ADR 0308), a line a
 *     founder can change from the fee's own row (ADR 0334), and a parent's own chat
 *   5 a role that opens Families but not Fees sees no button and no payment there
 */
import { createHmac } from "node:crypto";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aFamilyDue, forgetFees, type FeeRows } from "./fee-rows";
import { inventoryRows } from "./inventory-fixtures";
import { anOwner } from "./owner";
import { aPerson } from "./rows";
import { messageAbout } from "./family-page";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U290${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let f: FeeRows;
let late: FeeRows;

test.beforeAll(async () => {
  await inventoryRows(sql);
  f = await aFamilyDue(sql, TAG, 60, 20000, 0);
  late = await aFamilyDue(sql, `${TAG}L`, -5, 9000, 0);
});
test.afterAll(async () => {
  await forgetFees(sql, f);
  await forgetFees(sql, late);
  await sql.end();
});
const saved = async () => (await sql<{ n: number }[]>`select count(*)::int as n from fee_payment where family_id = ${f.family}`)[0].n;

test("1. a payment is recorded on the family's page, and What happened lists it", async ({ page }) => {
  await page.goto(`/setup/families/${f.family}`);
  await page.getByRole("button", { name: "Record a payment" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Amount (₹)").fill("12,000");
  await form.getByLabel("Reference (UTR, cheque or receipt no.)").fill(`UTR${TAG}`);
  await form.getByRole("button", { name: "Save payment" }).click();
  await expect(page).toHaveURL(new RegExp(`/setup/families/${f.family}\\?done=`));
  await expect(page.getByText(/₹12,000 recorded for the .* family\. Balance now ₹8,000/)).toBeVisible();
  const line = page.getByRole("region", { name: "What happened" }).getByRole("row").filter({ hasText: `UTR${TAG}` });
  await expect(line).toContainText("₹12,000");
  expect(await saved()).toBe(1);
});

test("2. a cheque with no number is refused there, and nothing is recorded", async ({ page }) => {
  await page.goto(`/setup/families/${f.family}`);
  await page.getByRole("button", { name: "Record a payment" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Amount (₹)").fill("500");
  await form.getByRole("radio", { name: "Cheque" }).check();
  await form.getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("A cheque is recorded with its number. Nothing was recorded.");
  expect(await saved()).toBe(1);
});

test("3. a wrong payment is reversed there, with why, and the page answers", async ({ page }) => {
  await page.goto(`/setup/families/${f.family}`);
  const line = page.getByRole("region", { name: "What happened" }).getByRole("row").filter({ hasText: `UTR${TAG}` }).first();
  await line.getByRole("button", { name: "Fix" }).click();
  await line.getByRole("button", { name: "Reverse" }).click();
  await line.getByRole("textbox").fill("Paid by another family");
  await line.getByRole("button", { name: "Review" }).click();
  await line.getByRole("button", { name: "Confirm reverse" }).click();
  await expect(page).toHaveURL(new RegExp(`/setup/families/${f.family}\\?year=[\\d-]*&done=reversed`));
  await expect(page.getByText("Reversed.", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "What happened" }).getByRole("button", { name: "Fix" })).toHaveCount(0);
  const [{ paid }] = await sql<{ paid: string }[]>`select coalesce(sum(amount), 0)::text as paid from fee_payment where family_id = ${f.family}`;
  expect(Number(paid)).toBe(0);
});

test("4. money due: a reminder, a change and a chat start on the family's page", async ({ page: office, browser }) => {
  // whoever may not change a fee (the coordinator's desk) sees what is charged and no Change
  await office.goto(`/setup/families/${late.family}`);
  const charged = office.getByRole("region", { name: "Fees", exact: true }).getByRole("row").filter({ hasText: "School fees" });
  await charged.getByRole("button", { name: "Instalments" }).click();
  await expect(office.getByRole("dialog", { name: /^School fees/ })).toContainText("Seat confirmation");
  await expect(office.getByRole("region", { name: "Fees", exact: true }).getByRole("button", { name: "Change" })).toHaveCount(0);
  const { page, context } = await anOwner(sql, browser, TAG);
  await page.goto(`/setup/families/${late.family}`);
  const open = page.getByRole("region", { name: "Open now" }).getByRole("article").filter({ hasText: "₹9,000 to pay, school fees" });
  await expect(open.getByRole("link", { name: `Send invoice to Priya${TAG}L` })).toHaveAttribute("href", `/fees/${late.family}/whatsapp?parent=0`);
  const reminder = await messageAbout(page, late.family, "Fee reminder");
  await expect(reminder.getByRole("textbox", { name: "Message" })).toHaveValue(/₹9,000/);
  await expect(reminder.getByRole("link", { name: `Remind Priya${TAG}L on WhatsApp` })).toHaveAttribute("href", /wa\.me|\/whatsapp\?parent=0/);
  // the parent's number is in full on the family's own page, and their chat opens with nothing written
  const window = await messageAbout(page, late.family, "Something else", `Priya${TAG}L`);
  await expect(page.getByRole("link", { name: late.phone })).toHaveAttribute("href", `tel:${late.phone}`);
  const chat = await window.getByRole("link", { name: `WhatsApp Priya${TAG}L`, exact: true }).getAttribute("href");
  const went = await page.request.get(chat!, { maxRedirects: 0 });
  expect(went.status()).toBe(307);
  expect(went.headers().location).toBe(`https://wa.me/91${late.phone}`);
  await page.goto(`/setup/families/${late.family}`);
  const fee = page.getByRole("region", { name: "Fees", exact: true }).getByRole("row").filter({ hasText: "School fees" });
  await expect(fee).toContainText("5 days late");
  await fee.getByRole("button", { name: "Change" }).click();
  const line = page.getByRole("dialog", { name: /^School fees/ }).getByRole("row").filter({ hasText: "Seat confirmation" });
  await expect(line).toContainText("5 days late");
  await line.getByRole("button", { name: "Change" }).click();
  const box = page.getByRole("dialog", { name: /Seat confirmation/ });
  await box.getByLabel(/New amount/).fill("8000");
  await box.getByLabel(/^Why/).fill("Agreed with the founder");
  await box.getByRole("button", { name: "Review" }).click();
  await box.getByRole("button", { name: /^Confirm/ }).click();
  await expect(page).toHaveURL(new RegExp(`/setup/families/${late.family}\\?year=[\\d-]+&done=corrected`));
  await expect(page.getByText("Corrected.", { exact: true })).toBeVisible();
  await context.close();
});

test("5. a role that opens Families but not Fees sees no payment button and no payment", async ({ browser }) => {
  const email = `u290-${TAG.toLowerCase()}@cornerstone.test`;
  const { id } = await aPerson(sql, { email, name: "Families Only", role: "ops" });
  await sql`insert into staff_role_grant (tenant_id, staff_id, role_code, valid_from, granted_by)
            select tenant_id, id, 'ops', current_date - 1, 'u290' from staff s where s.id = ${id}
            and not exists (select 1 from staff_role_grant g where g.staff_id = s.id and g.role_code = 'ops')`;
  const body = `${Buffer.from(email).toString("base64url")}.${Date.now() + 3_600_000}`;
  const mac = createHmac("sha256", process.env.E2E_AUTH_SECRET!).update(body).digest("hex");
  const context = await browser.newContext({ baseURL: "http://localhost:3100", viewport: { width: 1280, height: 800 } });
  await context.addCookies([{ name: "cs_staff", value: `${body}.${mac}`, domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  const page = await context.newPage();
  await sql`update role set rights = array_remove(rights, 'fees') where code = 'ops'`;
  try {
    await page.goto(`/setup/families/${f.family}`);
    await expect(page.getByRole("heading", { level: 1, name: /family$/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Record a payment" })).toHaveCount(0);
    await expect(page.getByText(`UTR${TAG}`)).toHaveCount(0);
  } finally {
    await sql`update role set rights = rights || '{fees}' where code = 'ops'`;
    await context.close();
  }
});
