/**
 * U251 — receipts for payments made before receipts began, and sending them (ADR 0252). Never layout:
 *   1 a fee-sheet payment's receipt (an E number) says "As per school records" and "Received on or before", lists its line
 *     with the year, and offers WhatsApp, Email to parents and Email me a test
 *   2 the family's row on Fees shows the receipt (no list page of receipts, Nimish 17 Dec); its WhatsApp notes the chat was
 *     opened and goes to WhatsApp with the receipt's number in the words; the row then says "WhatsApp opened"
 * The made-up family is tests/fee-rows.ts. The earlier receipt is written for this family's one payment only (the database door
 * would number every other spec's older payments too). Money is never deleted.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aFamily, type FamilyRows } from "./family-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U251${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let f: FamilyRows;
let no = "";
let year = "";

test.beforeAll(async () => {
  f = await aFamily(sql, TAG);
  const [{ tenant, plan, label }] = await sql<{ tenant: string; plan: string; label: string }[]>`
    select f.tenant_id as tenant, p.id as plan, p.year_label as label from family f join fee_plan p on p.tenant_id = f.tenant_id
    where f.id = ${f.family} order by p.starts_on limit 1`;
  const [{ seq }] = await sql<{ seq: number }[]>`select coalesce(max(receipt_seq), 0) + 1 as seq from fee_receipt_earlier where receipt_fy = '26-27'`;
  year = label;
  no = `CS/26-27/E${String(seq).padStart(4, "0")}`;
  await sql.begin(async (tx) => {
    await tx`
      insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, label, amount, due_on, note, recorded_by)
      values (${tenant}, ${plan}, ${f.family}, ${f.arjun}, 'instalment', 1, 'Seat token', 25000, '2026-06-01',
              '2026-27 fee tracker, paid, sheet row 1', 'a browser test')`;
    const [p] = await tx<{ id: string }[]>`
      insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, recorded_by)
      values (${tenant}, ${f.family}, 25000, '2026-06-01', 'brought_forward', 'Fee tracker AY 26-27', 'a browser test') returning id`;
    await tx`
      insert into fee_receipt_earlier (payment_id, tenant_id, receipt_fy, receipt_seq, receipt_no, receipt_words, receipt_applied, basis, known_by, issued_by)
      values (${p.id}, ${tenant}, '26-27', ${seq}, ${no}, 'Rupees twenty-five thousand only',
              ${sql.json([{ label: "Seat token", amount: 25000, year: "2026-27", child_id: f.arjun }])}, 'school_records', '2026-12-08', 'a browser test')`;
  });
});
test.afterAll(async () => {
  await sql`update child set active = false where id in ${sql([f.riya, f.arjun])}`;
  await sql.end();
});

test("1. a fee-sheet receipt says it is as per school records, with its line and its ways to send", async ({ page }) => {
  await page.goto(`/fees/receipts?r=${encodeURIComponent(no)}`);
  const panel = page.getByRole("dialog", { name: `Receipt ${no}` }); // on its family's page (ADR 0337)
  await expect(panel).toBeVisible();
  await expect(panel.getByText("Rupees twenty-five thousand only")).toBeVisible();
  await expect(panel.getByText("As per school records")).toBeVisible();
  await expect(panel.getByText(/Received on or before 08-Dec-2026/).first()).toBeVisible();
  await expect(panel.getByText("Seat token 2026-27")).toBeVisible();
  await expect(panel.getByText(/Balance after this payment/)).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Email me a test" })).toBeVisible();
  const wa = panel.getByRole("link", { name: /on WhatsApp/ }).first();
  const went = await page.request.get((await wa.getAttribute("href"))!, { maxRedirects: 0 });
  expect(decodeURIComponent(went.headers()["location"] ?? "")).toContain("as per school records");
});

test("2. the family's row on Fees holds its receipt; its WhatsApp notes the chat was opened and goes to WhatsApp", async ({ page }) => {
  await page.goto(`/fees?year=${year}&q=${TAG}&rows=all`);
  const row = page.getByRole("row").filter({ hasText: no });
  await expect(row.getByRole("link", { name: no })).toHaveAttribute("href", `/setup/families/${f.family}?receipt=${encodeURIComponent(no)}`);
  const href = (await row.locator(`[data-receipt-send="${no}"] a`).first().getAttribute("href")) ?? "";
  expect(href.startsWith(`/fees/receipts/whatsapp?r=${encodeURIComponent(no)}&parent=`)).toBe(true);
  const res = await page.request.get(href, { maxRedirects: 0 });
  expect(res.status()).toBe(307);
  const to = res.headers()["location"] ?? "";
  expect(to.startsWith("https://wa.me/")).toBe(true);
  expect(decodeURIComponent(to)).toContain(no);
  await page.reload();
  await expect(page.getByRole("row").filter({ hasText: no })).toContainText("WhatsApp opened");
});
