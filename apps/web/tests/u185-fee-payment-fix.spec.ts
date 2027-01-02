/**
 * U185 — a wrong payment is fixed on the family's page, never deleted (ADR 0185 item 14, ticket #1369). Checks, never layout:
 *   1 What happened: Fix → Reverse needs a why; the review says what happens and nothing is written before Confirm;
 *     Confirm adds one negative payment with the reason and who, the receipt reads cancelled, and the payment has no Fix
 *   2 Fix → Correct a payment's amount: the old payment is reversed and the fixed one recorded with the same reference,
 *     in one go; the old receipt is cancelled and the new one has its own number
 *   3 Fix → Correct to another family: it leaves this family and is that family's payment
 *   4 one reference on two families: What happened says so on both; a new one is refused until the office says one transfer paid both,
 *     and a transfer with no reference is refused (ADR 0304)
 *   5 a reversal, a reversed payment and a brought-forward payment have no Fix
 * Families are made up (tests/fee-rows.ts). Money is never deleted; `forgetFees` takes the made-up children out.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { happened, payHere } from "./family-page";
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
  await page.goto(`/setup/families/${f.family}?year=2027-28`);
  await expect(page.getByRole("region", { name: "What happened" })).toBeVisible();
}
const count = async (family: string) =>
  (await sql<{ n: number }[]>`select count(*)::int as n from fee_payment where family_id = ${family}`)[0].n;

test("1. Reverse needs a why, is reviewed, writes nothing before Confirm, then reverses with who and why", async ({ page }) => {
  const [r] = await sql<{ no: string }[]>`select receipt_no as no from fee_payment where id = ${a.transfer}`;
  expect(r.no, "the test payment has a receipt").toBeTruthy();
  const before = await count(a.family);
  await payments(page, a);
  const row = happened(page, `UTR${TAG}A`).first();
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
  await expect(page.getByText("Reversed.", { exact: true })).toBeVisible();

  const rev = await sql<{ amount: string; note: string; by: string }[]>`
    select amount::text, note, recorded_by as by from fee_payment where reverses = ${a.transfer}`;
  expect(rev).toHaveLength(1);
  expect(Number(rev[0].amount)).toBe(-25000);
  expect(rev[0].note).toContain("saved on the wrong family");
  expect(rev[0].by).toMatch(/@/);
  const [s] = await sql<{ status: string }[]>`select status from fee_receipt where payment_id = ${a.transfer}`;
  expect(s.status).toBe("cancelled");

  await payments(page, a);
  await expect(happened(page, `UTR${TAG}A`).getByRole("button", { name: "Fix" })).toHaveCount(0);
});

test("2. Correct an amount: reversed and recorded again in one go, the old receipt cancelled and a new one numbered", async ({ page }) => {
  const [old] = await sql<{ no: string }[]>`select receipt_no as no from fee_payment where id = ${b.transfer}`;
  await payments(page, b);
  const row = happened(page, `UTR${TAG}B`).first();
  await row.getByRole("button", { name: "Fix" }).click();
  await row.getByRole("button", { name: "Correct" }).click();
  await row.getByLabel(/^Amount/).fill("20000");
  await row.getByLabel(/^Why/).fill("parent paid 20,000, not 25,000");
  await row.getByRole("button", { name: "Review" }).click();
  await expect(row).toContainText("₹25,000 → ₹20,000");
  await expect(row).toContainText(`Receipt ${old.no} is marked cancelled`);
  await row.getByRole("button", { name: "Confirm correction" }).click();
  await expect(page.getByText("Corrected.", { exact: true })).toBeVisible();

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
  await payments(page, c);
  const row = happened(page, `reference C${TAG}C`).first();
  await row.getByRole("button", { name: "Fix" }).click();
  await row.getByRole("button", { name: "Correct" }).click();
  await row.getByLabel("Family").selectOption({ value: a.family });
  await row.getByLabel(/^Why/).fill("cheque belongs to the other family");
  await row.getByRole("button", { name: "Review" }).click();
  await expect(row).toContainText(/Moves to the .* family/);
  await row.getByRole("button", { name: "Confirm correction" }).click();
  await expect(page.getByText("Corrected.", { exact: true })).toBeVisible();

  const [gone] = await sql<{ n: number }[]>`select count(*)::int as n from fee_payment where reverses = ${c.cheque}`;
  expect(gone.n).toBe(1);
  const moved = await sql<{ amount: string; route: string; bank: string | null }[]>`
    select amount::text, route, bank from fee_payment where family_id = ${a.family} and reference = ${`C${TAG}C`} and reverses is null`;
  expect(moved).toHaveLength(1);
  expect(Number(moved[0].amount)).toBe(52500);
  expect(moved[0].route).toBe("cheque");
  expect(moved[0].bank).toBe("HDFC");
});

test("4. one reference on two families is pointed out in What happened, and saved only when one transfer paid both", async ({ page }) => {
  // c's transfer reference saved again on b, as on live 9 Dec
  await aPayment(sql, b, 1000, "transfer", `UTR${TAG}C`, "2026-12-10");
  await payments(page, c);
  await expect(happened(page, `UTR${TAG}C`)).toContainText(/Same reference as the .* family/);
  await payments(page, b);
  await expect(happened(page, `UTR${TAG}C`)).toContainText(/Same reference as the .* family/);

  await payments(page, a);
  let form = await payHere(page);
  await form.getByLabel("Amount (₹)").fill("700");
  await form.getByLabel(/^Reference/).fill(`utr${TAG}C `.toLowerCase());
  const before = await count(a.family);
  await form.getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByText(/already on another family's payment/)).toBeVisible();
  expect(await count(a.family)).toBe(before);

  // and a transfer with no reference is not saved either
  await payments(page, a);
  form = await payHere(page);
  await form.getByLabel("Amount (₹)").fill("700");
  await form.getByLabel(/^Reference/).fill("");
  await form.getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByText(/recorded with its reference/)).toBeVisible();
  expect(await count(a.family)).toBe(before);

  await page.goto(`/setup/families/${a.family}?refused=twin`);
  form = page.getByRole("dialog", { name: /^Payment from the / });
  await form.getByLabel("Amount (₹)").fill("700");
  await form.getByLabel(/^Reference/).fill(`utr${TAG}C `.toLowerCase());
  await form.getByLabel("One transfer paid both families").check();
  await form.getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByText(/₹700(\.00)? recorded for the/)).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: /Same reference as the .* family/ })).toBeVisible();
});

test("5. a reversal, a reversed payment and a brought-forward payment have no Fix", async ({ page }) => {
  await sql`
    insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, recorded_by)
    values (${a.tenant}, ${a.family}, 300, '2026-06-01', 'brought_forward', ${`BF${TAG}`}, 'a browser test')`;
  await payments(page, a);
  for (const words of [`UTR${TAG}A`, "Paid before this record began"]) {
    await expect(happened(page, words).first()).toBeVisible();
    await expect(happened(page, words).getByRole("button", { name: "Fix" })).toHaveCount(0);
  }
  // the cheque moved in from c still can be fixed here
  await expect(happened(page, `reference C${TAG}C`).getByRole("button", { name: "Fix" })).toHaveCount(1);
});
