/**
 * U185 — a wrong payment is fixed from Fees, never deleted (ADR 0185 item 14, ticket #1369). Checks, never layout:
 *   1 Details › Payments: Fix → Reverse needs a why; the review says what happens and nothing is written before Confirm;
 *     Confirm adds one negative payment with the reason and who, the receipt reads cancelled, and the payment has no Fix
 *   2 Fix → Correct a payment's amount: the old payment is reversed and the fixed one recorded with the same reference,
 *     in one go; the old receipt is cancelled and the new one has its own number
 *   3 Fix → Correct to another family: it leaves this family and is that family's payment
 *   4 one reference on two families: Payments says so on both; a new one is refused until the office says one transfer paid both,
 *     and a transfer with no reference is refused (ADR 0304)
 *   5 a reversal, a reversed payment and a brought-forward payment have no Fix
 * Families are made up (tests/fee-rows.ts). Money is never deleted; `forgetFees` takes the made-up children out.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aFeeAccount, aPayment, forgetFees, type FeeRows } from "./fee-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U185F${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let a: FeeRows, b: FeeRows, c: FeeRows;
let made = false;

test.beforeAll(async () => {
  const [{ n }] = await sql<{ n: number }[]>`
    with x as (
      insert into config (tenant_id, key, value, description)
      select id, 'fees.receipts', ${sql.json({ prefix: "CS", from: "2026-04-01", first_number: 1 })}, 'u185f: receipts on for a test'
      from tenant on conflict do nothing returning 1)
    select count(*)::int as n from x`;
  made = n > 0;
  a = await aFeeAccount(sql, `${TAG}A`);
  b = await aFeeAccount(sql, `${TAG}B`);
  c = await aFeeAccount(sql, `${TAG}C`);
});
test.afterAll(async () => {
  for (const x of [a, b, c]) if (x) await forgetFees(sql, x);
  if (made) await sql`delete from config where key = 'fees.receipts' and description = 'u185f: receipts on for a test'`;
  await sql.end();
});

async function payments(page: Page, f: FeeRows) {
  await page.goto(`/fees?year=2027-28&drawer=${f.family}&tab=payments`);
  const box = page.getByRole("dialog");
  await box.getByRole("tab", { name: "Payments" }).click();
  return box;
}
const count = async (family: string) =>
  (await sql<{ n: number }[]>`select count(*)::int as n from fee_payment where family_id = ${family}`)[0].n;

test("1. Reverse needs a why, is reviewed, writes nothing before Confirm, then reverses with who and why", async ({ page }) => {
  const [r] = await sql<{ no: string }[]>`select receipt_no as no from fee_payment where id = ${a.transfer}`;
  expect(r.no, "the test payment has a receipt").toBeTruthy();
  const before = await count(a.family);
  let box = await payments(page, a);
  const row = box.getByRole("listitem").filter({ hasText: `UTR${TAG}A` });
  await row.getByRole("button", { name: "Fix" }).click();
  await row.getByRole("button", { name: "Reverse" }).click();
  await row.getByRole("button", { name: "Review" }).click();
  await expect(row.getByRole("alert")).toContainText("Say why");
  await row.getByLabel(/^Why/).fill("saved on the wrong family");
  await row.getByRole("button", { name: "Review" }).click();
  await expect(row).toContainText(/₹25,000 paid on 10-Dec-2026 is reversed/);
  await expect(row).toContainText(`Receipt ${r.no} is marked cancelled`);
  expect(await count(a.family), "nothing is written before Confirm").toBe(before);
  await row.getByRole("button", { name: "Confirm reverse" }).click();
  await expect(page.getByRole("dialog").getByText("Reversed.", { exact: true })).toBeVisible();

  const rev = await sql<{ amount: string; note: string; by: string }[]>`
    select amount::text, note, recorded_by as by from fee_payment where reverses = ${a.transfer}`;
  expect(rev).toHaveLength(1);
  expect(Number(rev[0].amount)).toBe(-25000);
  expect(rev[0].note).toContain("saved on the wrong family");
  expect(rev[0].by).toMatch(/@/);
  const [s] = await sql<{ status: string }[]>`select status from fee_receipt where payment_id = ${a.transfer}`;
  expect(s.status).toBe("cancelled");

  box = await payments(page, a);
  await expect(box.getByRole("listitem").filter({ hasText: `UTR${TAG}A` }).getByRole("button", { name: "Fix" })).toHaveCount(0);
});

test("2. Correct an amount: reversed and recorded again in one go, the old receipt cancelled and a new one numbered", async ({ page }) => {
  const [old] = await sql<{ no: string }[]>`select receipt_no as no from fee_payment where id = ${b.transfer}`;
  const box = await payments(page, b);
  const row = box.getByRole("listitem").filter({ hasText: `UTR${TAG}B` });
  await row.getByRole("button", { name: "Fix" }).click();
  await row.getByRole("button", { name: "Correct" }).click();
  await row.getByLabel(/^Amount/).fill("20000");
  await row.getByLabel(/^Why/).fill("parent paid 20,000, not 25,000");
  await row.getByRole("button", { name: "Review" }).click();
  await expect(row).toContainText("₹25,000 → ₹20,000");
  await expect(row).toContainText(`Receipt ${old.no} is marked cancelled`);
  await row.getByRole("button", { name: "Confirm correction" }).click();
  await expect(page.getByRole("dialog").getByText("Corrected.", { exact: true })).toBeVisible();

  const [rev] = await sql<{ n: number }[]>`select count(*)::int as n from fee_payment where reverses = ${b.transfer}`;
  expect(rev.n).toBe(1);
  const fresh = await sql<{ id: string; amount: string; reference: string; note: string; no: string | null }[]>`
    select id::text, amount::text, reference, note, receipt_no as no from fee_payment
    where family_id = ${b.family} and reverses is null and id <> ${b.transfer} and id <> ${b.cheque}`;
  expect(fresh).toHaveLength(1);
  expect(Number(fresh[0].amount)).toBe(20000);
  expect(fresh[0].reference).toBe(`UTR${TAG}B`);
  expect(fresh[0].note).toContain("parent paid 20,000, not 25,000");
  expect(fresh[0].no).toBeTruthy();
  expect(fresh[0].no).not.toBe(old.no);
  const [s] = await sql<{ status: string }[]>`select status from fee_receipt where payment_id = ${b.transfer}`;
  expect(s.status).toBe("cancelled");
});

test("3. Correct to another family: the payment leaves this family and is the other family's", async ({ page }) => {
  const box = await payments(page, c);
  const row = box.getByRole("listitem").filter({ hasText: `C${TAG}C` });
  await row.getByRole("button", { name: "Fix" }).click();
  await row.getByRole("button", { name: "Correct" }).click();
  await row.getByLabel("Family").selectOption({ value: a.family });
  await row.getByLabel(/^Why/).fill("cheque belongs to the other family");
  await row.getByRole("button", { name: "Review" }).click();
  await expect(row).toContainText(/Moves to the .* family/);
  await row.getByRole("button", { name: "Confirm correction" }).click();
  await expect(page.getByRole("dialog").getByText("Corrected.", { exact: true })).toBeVisible();

  const [gone] = await sql<{ n: number }[]>`select count(*)::int as n from fee_payment where reverses = ${c.cheque}`;
  expect(gone.n).toBe(1);
  const moved = await sql<{ amount: string; route: string; bank: string | null }[]>`
    select amount::text, route, bank from fee_payment where family_id = ${a.family} and reference = ${`C${TAG}C`} and reverses is null`;
  expect(moved).toHaveLength(1);
  expect(Number(moved[0].amount)).toBe(52500);
  expect(moved[0].route).toBe("cheque");
  expect(moved[0].bank).toBe("HDFC");
});

test("4. one reference on two families is pointed out in Payments, and saved only when one transfer paid both", async ({ page }) => {
  // c's transfer reference saved again on b, as on live 9 Dec
  await aPayment(sql, b, 1000, "transfer", `UTR${TAG}C`, "2026-12-10");
  let box = await payments(page, c);
  await expect(box.getByRole("listitem").filter({ hasText: `UTR${TAG}C` })).toContainText(/Same reference as the .* family/);
  box = await payments(page, b);
  await expect(box.getByRole("listitem").filter({ hasText: `UTR${TAG}C` })).toContainText(/Same reference as the .* family/);

  await page.goto(`/fees?year=2027-28&drawer=${a.family}`);
  const form = page.getByRole("dialog").getByRole("region", { name: "Record a payment" });
  await form.getByLabel("Amount").fill("700");
  await form.getByLabel(/^Reference/).fill(`utr${TAG}C `.toLowerCase());
  const before = await count(a.family);
  await form.getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByText(/already on another family's payment/)).toBeVisible();
  expect(await count(a.family)).toBe(before);

  // and a transfer with no reference is not saved either
  await page.goto(`/fees?year=2027-28&drawer=${a.family}`);
  await form.getByLabel("Amount").fill("700");
  await form.getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByText(/recorded with its reference/)).toBeVisible();
  expect(await count(a.family)).toBe(before);

  await page.goto(`/fees?year=2027-28&drawer=${a.family}&refused=twin`);
  await form.getByLabel("Amount").fill("700");
  await form.getByLabel(/^Reference/).fill(`utr${TAG}C `.toLowerCase());
  await form.getByLabel("One transfer paid both families").check();
  await form.getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByText(/₹700(\.00)? recorded for the/)).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText(/Same reference as the .* family/);
});

test("5. a reversal, a reversed payment and a brought-forward payment have no Fix", async ({ page }) => {
  await sql`
    insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, recorded_by)
    values (${a.tenant}, ${a.family}, 300, '2026-06-01', 'brought_forward', ${`BF${TAG}`}, 'a browser test')`;
  const box = await payments(page, a);
  for (const ref of [`UTR${TAG}A`, `BF${TAG}`]) {
    await expect(box.getByRole("listitem").filter({ hasText: ref }).getByRole("button", { name: "Fix" })).toHaveCount(0);
  }
  // the cheque moved in from c still can be fixed here
  await expect(box.getByRole("listitem").filter({ hasText: `C${TAG}C` }).getByRole("button", { name: "Fix" })).toHaveCount(1);
});
