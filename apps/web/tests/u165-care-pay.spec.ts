/**
 * U165 — SO-care frame 6: a parent pays outside the app and tells the school at /parent/pay (ticket #1136; ADR 0159 item 6,
 * ADR 0169). Never layout. The checks:
 *   1 the page opens for the signed-in parent with what is due now, line by line (the family's payments cover the oldest
 *     line first), the total, and where to pay as config `fees.pay_to` says
 *   2 a claim (amount, date, reference, one screenshot) is filed for the parent's own family, the page says it was sent,
 *     and the lines then read "Checking"
 *   3 a file that is not a photo or a PDF is refused in words, and no claim is filed
 * Made-up rows only (tests/pay-rows.ts); the parent's cookie is signed as the site signs it.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { parentSignedIn } from "./parent-desk-rows";
import { aPay, claimsOf, dayFrom, forgetPay, PNG, type PayRows } from "./pay-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U165${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: PayRows;

/** The form of "After you pay", filled; `file` is what is chosen as the screenshot. */
async function fill(page: Page, reference: string, file: { name: string; mimeType: string; buffer: Buffer }) {
  await page.getByLabel("Amount you paid").fill("40000");
  await page.getByLabel("Date", { exact: true }).fill(await dayFrom(sql, d.tenant, -1));
  await page.getByLabel(/UTR \/ transaction number/).fill(reference);
  await page.getByLabel("Screenshot").setInputFiles(file);
}

test.beforeAll(async () => {
  d = await aPay(sql, TAG);
});
test.afterAll(async () => {
  await forgetPay(sql, d);
  await sql.end();
});

test("1. the page shows what is due now, line by line, and where to pay @core", async ({ browser }) => {
  const [{ value: to }] = await sql<{ value: { upi: string; account_name: string; account_number: string; ifsc: string } }[]>`
    select value from config where tenant_id = ${d.tenant} and key = 'fees.pay_to'`;
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/pay");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Fees");
  const arjun = main.getByRole("listitem").filter({ hasText: `Arjun${TAG}` });
  await expect(arjun).toContainText("Seat confirmation");
  await expect(arjun).toContainText("₹15,000");
  await expect(main.getByRole("listitem").filter({ hasText: `Riya${TAG}` }).filter({ hasText: "Seat confirmation" })).toContainText("₹25,000");
  await expect(main.getByText(/School · 1st instalment/)).toHaveCount(0); // not due yet: never a due line, only "Coming up" (ADR 0280)
  await expect(main.getByText(/Due now\s*₹40,000/)).toBeVisible();
  for (const words of [to.upi, to.account_name, to.account_number, to.ifsc]) await expect(main.getByText(words, { exact: false }).first()).toBeVisible();
  await expect(main.getByText("Not paid").first()).toBeVisible();
  await context.close();
});

test("2. a claim is filed with its screenshot and the lines then read Checking", async ({ browser }) => {
  const reference = `4359${Math.floor(Math.random() * 1e8).toString().padStart(8, "0")}`;
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/pay");
  await page.getByRole("link", { name: "I have paid, send the screenshot" }).click();
  await expect(page.getByRole("region", { name: "After you pay" })).toBeInViewport();
  await fill(page, reference, { name: "screenshot.png", mimeType: "image/png", buffer: PNG });
  await page.getByRole("button", { name: "Send to the office" }).click();
  await expect(page.getByText(`Sent. ₹40,000, ref ${reference}. The office will check it against the bank.`)).toBeVisible();
  const [claim] = await claimsOf(sql, d.family);
  expect(claim).toMatchObject({ parent_id: d.mother, amount: "40000.00", reference, status: "submitted" });
  await page.goto("/parent/pay");
  await expect(page.getByRole("main").getByText("Checking").first()).toBeVisible();
  await expect(page.getByRole("main").getByText("Not paid")).toHaveCount(0);
  await expect(page.getByText(`We have your payment of ₹40,000, ref ${reference}. The office is checking it.`)).toBeVisible();
  await context.close();
});

test("3. a file that is not a photo or a PDF is refused in words, and no claim is filed", async ({ browser }) => {
  const reference = `TXT${TAG}`;
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/pay");
  await fill(page, reference, { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not a screenshot") });
  await page.getByRole("button", { name: "Send to the office" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Not sent. The screenshot must be a photo or a PDF.");
  expect((await claimsOf(sql, d.family)).filter((c) => c.reference === reference)).toHaveLength(0);
  await context.close();
});
