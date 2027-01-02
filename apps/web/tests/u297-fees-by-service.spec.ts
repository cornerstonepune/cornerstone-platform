/**
 * U297 — school fees, transport, daycare and clubs are kept apart everywhere (ADR 0296; Nimish, 24 Dec 2026). Never layout.
 *   1 the office's Fees list says what is left of each, and one tag shows one of them alone
 *   2 the parent's Home and Fees have an account for each, and what is due is a list for each
 *   3 the parent pays transport alone: the claim says so, the office accepts it, transport is paid and nothing else moves
 *   4 the office records one transfer for all that is left: a payment and a receipt for each, one Fix for the whole transfer
 *   5 a claim whose reference is already on a payment is marked "used before", so one transfer is never counted twice
 *   6 the family's own page has a line for each, and the parent's receipts say what each is for
 * Made-up rows only (tests/care-rows.ts); money is never deleted.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aCare, forgetCare, officeBooks, type CareRows } from "./care-rows";
import { openNow, recordClaim } from "./family-page";
import { parentSignedIn } from "./parent-desk-rows";
import { PNG } from "./pay-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U297${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: CareRows;
let phone: string;
let year: string;
let receipts = false; // this test switched the school's receipts on
const left = async () =>
  Object.fromEntries((await sql<{ service: string; n: number }[]>`select service, sum(left_to_pay)::float8 as n from fee_lines_left('infinity', ${d.family}) group by service`).map((r) => [r.service, r.n]));

test.beforeAll(async () => {
  d = await aCare(sql, TAG);
  receipts = (await sql`insert into config (tenant_id, key, value) values (${d.tenant}, 'fees.receipts', '{"prefix": "CS", "from": "2020-01-01"}') on conflict (tenant_id, key) do nothing returning key`).length > 0;
  [{ phone }] = await sql<{ phone: string }[]>`select phone from pii.parent where parent_id = ${d.mother}`;
  await officeBooks(sql, d, d.riya, d.neev, d.nextMonth, [1, 2, 3, 4, 5].map((weekday) => ({ weekday, starts_at: "13:30", ends_at: "17:30" })));
  const [plan] = await sql<{ id: string; year: string }[]>`
    select fp.id, fp.year_label as year from fee_charge c join fee_plan fp on fp.id = c.plan_id where c.family_id = ${d.family} and c.care_booking_id is not null limit 1`;
  year = plan.year;
  // ₹60,000 of it is left: what the family has paid clears its oldest charge first (ADR 0161), so the term fee's day is fixed, before the
  // family's seat confirmations of 15 Dec 2026 (fee-rows.ts). A day counted back from today passes them, and the money goes to them instead
  await sql`
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, service, instalment_seq, label, amount, due_on, recorded_by)
    select ${d.tenant}, ${plan.id}, ${d.family}, ${d.arjun}, x.kind, x.service, x.seq, x.label, x.amount, x.due, 'a browser test'
    from (values ('instalment', null, 9, 'Term fee', 60000 + (select coalesce(sum(amount), 0) from fee_payment where family_id = ${d.family}), date '2026-12-01'), ('service', 'transport', null, 'Bus', 6500, internal.school_day(${d.tenant}, now()) - 5)) as x(kind, service, seq, label, amount, due)`;
});
test.afterAll(async () => {
  if (receipts) await sql`delete from config where tenant_id = ${d.tenant} and key = 'fees.receipts'`;
  await forgetCare(sql, d);
  await sql.end();
});

test("1. the Fees list says what is left of each, and shows one alone", async ({ page }) => {
  await page.goto(`/fees?year=${year}&q=Riya${TAG}`);
  const row = page.getByRole("region", { name: "All families" }).getByRole("row").filter({ hasText: TAG }).first();
  await expect(row.locator('[data-service="transport"]')).toHaveText("Transport ₹6,500");
  await expect(row.locator('[data-service="daycare"]')).toContainText("Daycare ₹");
  await page.getByRole("group", { name: "What the fees are for" }).getByRole("link", { name: /^Transport/ }).click();
  await expect(page).toHaveURL(/service=transport/);
  await expect(page.getByText(/Transport for the year/)).toBeVisible();
  await expect(row).toContainText("₹6,500");
  await expect(row).not.toContainText("₹60,000");
});

test("2. the parent sees an account for each, and a list of what is due of each", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, phone);
  const page = await context.newPage();
  for (const [path, role] of [["/parent", "group"], ["/parent/pay", "region"]] as const) {
    await page.goto(path);
    await expect(page.getByRole(role, { name: `School fees ${year}` })).toContainText(/To pay now\s*₹60,000/);
    await expect(page.getByRole(role, { name: `Transport ${year}` })).toContainText(/To pay now\s*₹6,500/);
    await expect(page.getByRole(role, { name: `Daycare ${year}` })).toBeVisible();
  }
  await expect(page.getByRole("region", { name: "School fees", exact: true })).toContainText("Term fee");
  await expect(page.getByRole("region", { name: "Transport", exact: true })).toContainText("Bus");
  await expect(page.getByRole("region", { name: "Transport", exact: true })).not.toContainText("Term fee");
  await context.close();
});

test("3. the parent pays transport alone, and only transport is paid", async ({ browser, page: office }) => {
  const before = await left();
  const context = await parentSignedIn(browser, d.mother, phone);
  const page = await context.newPage();
  await page.goto("/parent/pay");
  await page.getByRole("radio", { name: "Transport, ₹6,500" }).check();
  await expect(page.getByLabel("Amount you paid")).toHaveValue("6500");
  await page.getByLabel("Screenshot").setInputFiles({ name: "screenshot.png", mimeType: "image/png", buffer: PNG });
  await page.getByLabel("UTR / transaction number").fill(`BUS${TAG}`);
  await page.getByRole("button", { name: "Send to the office" }).click();
  await expect(page.getByText(/^Sent\. /)).toBeVisible();
  // the transport account waits for the office; school fees are still to pay
  await expect(page.getByRole("region", { name: `Transport ${year}` })).toHaveAttribute("data-fees-state", "wait");
  await expect(page.getByRole("region", { name: `School fees ${year}` })).toHaveAttribute("data-fees-state", "late");
  const [claim] = await sql<{ id: string; covers: string }[]>`select id::text, covers from pii.payment_claim where family_id = ${d.family}`;
  expect(claim.covers).toBe("transport");
  await office.goto(`/setup/families/${d.family}`);
  await expect(openNow(office, `BUS${TAG}`)).toContainText("₹6,500 to check, for transport");
  await expect(openNow(office, `BUS${TAG}`)).toContainText("It is what they owe for it.");
  await recordClaim(office, `BUS${TAG}`);
  await expect(office.getByText(/₹6,500 recorded for the /)).toBeVisible();
  expect(await left()).toEqual({ ...before, transport: 0 });
  await page.reload();
  await expect(page.getByRole("region", { name: `Transport ${year}` })).toHaveAttribute("data-fees-state", "ok");
  await context.close();
});

test("4. one transfer for school fees and daycare is a payment and a receipt for each, put right as one", async ({ page }) => {
  const owed = await left();
  const all = owed.school + owed.daycare;
  await page.goto(`/setup/families/${d.family}`);
  await page.getByRole("button", { name: "Record a payment" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Amount (₹)").fill(String(all));
  await form.getByLabel("Reference (UTR, cheque or receipt no.)").fill(`ALL${TAG}`);
  await form.getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByText(/recorded for the .* family\. Balance now ₹0/)).toContainText(/for school fees, ₹[\s\S]*for daycare and clubs, ₹/);
  const rows = page.getByRole("region", { name: "What happened" }).getByRole("row").filter({ hasText: `ALL${TAG}` });
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("School fees");
  await expect(rows.nth(1)).toContainText("Daycare and clubs");
  const kept = await sql<{ covers: string; receipt: string }[]>`
    select covers, receipt_no as receipt from fee_payment where family_id = ${d.family} and reference = ${`ALL${TAG}`} order by receipt_seq`;
  expect(kept.map((k) => k.covers)).toEqual(["school", "care"]);
  expect(new Set(kept.map((k) => k.receipt)).size).toBe(2);
  // Fix undoes the whole transfer
  await rows.first().getByRole("button", { name: "Fix" }).click();
  await rows.first().getByRole("button", { name: "Reverse" }).click();
  await rows.first().getByRole("textbox").fill("Paid by another family");
  await rows.first().getByRole("button", { name: "Review" }).click();
  await rows.first().getByRole("button", { name: "Confirm reverse" }).click();
  await expect(page.getByText("Reversed.", { exact: true })).toBeVisible();
  expect(await left()).toEqual(owed);
});

test("5. a claim with the reference of a payment already recorded says so", async ({ page }) => {
  await sql`select pii.parent_claim_payment(${d.mother}, 100, internal.school_day(${d.tenant}, now()), ${` bus${TAG} `}, gen_random_uuid(), 'school')`;
  await page.goto(`/setup/families/${d.family}`);
  await expect(openNow(page, `bus${TAG}`)).toContainText("used before");
  // its own claim, accepted, is not counted against itself
  const [own] = await sql<{ n: number }[]>`select count(*)::int as n from fee_payment where family_id = ${d.family} and reference = ${`BUS${TAG}`}`;
  expect(own.n).toBe(1);
});

test("6. the family's page has a line for each, and the parent's receipt says what it is for", async ({ page, browser }) => {
  await page.goto(`/setup/families/${d.family}?year=${year}`);
  const byYear = page.getByRole("region", { name: "Fees", exact: true }); // a line a fee (ADR 0334)
  await expect(byYear.getByRole("row").filter({ hasText: "Transport" }).first()).toContainText("Paid");
  await expect(byYear.getByRole("row").filter({ hasText: "School fees" }).first()).toContainText("₹60,000");
  const context = await parentSignedIn(browser, d.mother, phone);
  const mine = await context.newPage();
  await mine.goto("/parent/receipts");
  const row = mine.getByRole("row").filter({ hasText: "Transport" });
  await expect(row).toContainText("₹6,500");
  await row.getByRole("link").first().click();
  await expect(mine.getByText("TRANSPORT RECEIPT")).toBeVisible();
  await expect(mine.getByText(/Transport still to pay after this payment/)).toContainText("₹0");
  await context.close();
});
