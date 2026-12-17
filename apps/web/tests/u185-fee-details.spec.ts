/**
 * U185 — the fee desk after Nimish's page review (ADR 0185, ticket #1253). Checks, never layout:
 *   1 every family that matches is in one list: no pages, no "1–10 of"
 *   2 a family's row: grade in its own column, the paid bar banded by the share paid of what is due so far (under 50% red,
 *     50–75% amber, 75% and above green; nothing due yet is green), and Next due says how far ("N days late", "in N days")
 *   3 Details opens the family in a window over the page (the page does not jump), in tabs; Close and Escape shut it at once
 *     and the address loses it (the "would not close" bug)
 *   4 a fee line is changed in place: new amount and why, a review saying old → new, then Confirm: a reversal and a new
 *     line, both with the reason and who; without a reason nothing changes
 *   5 the year switch is a segmented control (it keeps the By grade view); the by-grade % collected cell carries its band
 *   6 Payments links each receipt; Receipts says where a receipt comes from, offers Record a payment when nothing
 *     matches, and a row's Print is a word
 *   7 the office sends a receipt itself from Fees (Nimish 9 Dec): each receipt in Payments has Print and a WhatsApp link
 *     per parent with a phone (wa.me, the words filled in, nothing sent by the site); a payment just saved names its
 *     receipt and offers the same link
 * Families are made up and charged relative to the school's today (tests/fee-rows.ts), so nothing depends on the calendar.
 * Money is never deleted; `forgetFees` takes the made-up children out.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aFamilyDue, aFeeAccount, forgetFees, type FeeRows } from "./fee-rows";
import { anOwner } from "./owner";
import { inventoryRows } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U185${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let quarter: FeeRows, sixty: FeeRows, sixtyLate: FeeRows, most: FeeRows, acct: FeeRows;
const more: FeeRows[] = [];
let made = false;
let year = false;

test.beforeAll(async () => {
  await inventoryRows(sql);
  const [{ n }] = await sql<{ n: number }[]>`
    with x as (
      insert into config (tenant_id, key, value, description)
      select id, 'fees.receipts', ${sql.json({ prefix: "CS", from: "2026-04-01", first_number: 1 })}, 'u185: receipts on for a test'
      from tenant on conflict do nothing returning 1)
    select count(*)::int as n from x`;
  made = n > 0;
  quarter = await aFamilyDue(sql, `${TAG}Q`, -10, 20000, 5000); // 25% paid, 10 days late: red band
  sixty = await aFamilyDue(sql, `${TAG}M`, 5, 20000, 12000); // 60% paid, nothing due yet (in 5 days): green band
  sixtyLate = await aFamilyDue(sql, `${TAG}L`, -10, 20000, 12000); // 60% of what is due paid, 10 days late: amber band
  most = await aFamilyDue(sql, `${TAG}H`, -10, 20000, 16000); // 80% paid: green band
  for (let i = 0; i < 9; i++) more.push(await aFamilyDue(sql, `${TAG}P${i}`, 60, 10000, 0));
  acct = await aFeeAccount(sql, `${TAG}A`);
  // a second year, so the desk has a year to switch to (as u168 makes it)
  await sql`
    insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent, pay_in_full_percent, benefit_cap,
                          late_fee_per_day, referral_amount, switching_months, match_days, rules)
    values (${acct.tenant}, '2026-27', '2026-06-01', '2027-05-31', 0, 0, 0, 0, 0, 0, 0, 'copied')
    on conflict (tenant_id, year_label) do nothing returning 1`.then((r) => (year = r.length > 0));
});
test.afterAll(async () => {
  for (const x of [quarter, sixty, sixtyLate, most, acct, ...more]) if (x) await forgetFees(sql, x);
  // the second year goes again when this spec made it and nothing was charged on it, so later specs open on 2027-28 as before
  if (year) await sql`delete from fee_plan p where p.year_label = '2026-27' and not exists (select 1 from fee_charge c where c.plan_id = p.id)`;
  if (made) await sql`delete from config where key = 'fees.receipts' and description = 'u185: receipts on for a test'`;
  await sql.end();
});

const table = (page: Page) => page.getByRole("region", { name: "All families" });
const row = (page: Page, tag: string) => table(page).getByRole("row").filter({ hasText: `Priya${tag} Testfamily` });

test("1. every family that matches is in one list, no pages", async ({ page }) => {
  await page.goto(`/fees?year=2027-28&q=${TAG}`);
  await expect(table(page).getByRole("row").filter({ hasText: "Testfamily" })).toHaveCount(14);
  await expect(page.getByText(/\d+–\d+ of \d+/)).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Later/ })).toHaveCount(0);
});

test("2. grade has its own column, the paid bar is banded and Next due says how far", async ({ page }) => {
  await page.goto(`/fees?year=2027-28&q=${TAG}`);
  await expect(table(page).getByRole("columnheader", { name: "Grade", exact: true })).toBeVisible();
  await expect(row(page, `${TAG}Q`).locator('[data-block="ShareBar"]')).toHaveAttribute("data-band", "act");
  await expect(row(page, `${TAG}L`).locator('[data-block="ShareBar"]')).toHaveAttribute("data-band", "wait");
  await expect(row(page, `${TAG}M`).locator('[data-block="ShareBar"]')).toHaveAttribute("data-band", "ok"); // nothing due yet
  await expect(row(page, `${TAG}P0`).locator('[data-block="ShareBar"]')).toHaveAttribute("data-band", "ok"); // nothing paid, nothing due yet
  await expect(row(page, `${TAG}H`).locator('[data-block="ShareBar"]')).toHaveAttribute("data-band", "ok");
  await expect(row(page, `${TAG}Q`)).toContainText("25%");
  await expect(row(page, `${TAG}Q`)).toContainText(/10 days late/);
  await expect(row(page, `${TAG}M`)).toContainText(/in 5 days/);
});

test("3. Details opens a window over the page in tabs; Close and Escape shut it at once", async ({ page }) => {
  await page.goto(`/fees?year=2027-28&q=${TAG}`);
  // read down to a family far down the list and open it: the reader is still there when it closes
  await row(page, `${TAG}P8`).getByRole("link", { name: "Details" }).click();
  const box = page.getByRole("dialog", { name: /Testfamily family/ });
  await expect(box).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`drawer=${more[8].family}`));
  for (const t of ["Overview", "Fee and instalments", "Payments"]) await expect(box.getByRole("tab", { name: t })).toBeVisible();

  await box.getByRole("button", { name: "Close" }).click();
  await expect(box).toBeHidden({ timeout: 1000 });
  await expect(page).not.toHaveURL(/drawer=/);
  await expect(row(page, `${TAG}P8`)).toBeInViewport(); // the page did not jump to its top

  await row(page, `${TAG}Q`).getByRole("link", { name: "Details" }).click();
  await expect(box).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden({ timeout: 1000 });
  await expect(page).not.toHaveURL(/drawer=/);
});

test("4. a fee line is changed in place: review, confirm, a reversal and a new line with the reason; no reason, no change", async ({ browser }) => {
  const { context, page } = await anOwner(sql, browser, TAG); // changing a fee line is the founders' (ADR 0228 amendment)
  const lines = async () =>
    sql<{ kind: string; amount: string; note: string | null; by: string | null }[]>`
      select kind, amount::text, note, recorded_by as by from fee_charge where family_id = ${sixty.family} order by created_at, kind`;
  await page.goto(`/fees?year=2027-28&q=${TAG}M&drawer=${sixty.family}`);
  const box = page.getByRole("dialog");
  await box.getByRole("tab", { name: "Fee and instalments" }).click();
  const line = box.getByRole("row").filter({ hasText: "Seat confirmation" }).first(); // a row of the tab's one table (#1610)

  // no reason: nothing is changed
  await line.getByRole("button", { name: "Change" }).click();
  await line.getByLabel("New amount").fill("18000");
  await line.getByRole("button", { name: "Review change" }).click();
  const confirm = line.getByRole("button", { name: "Confirm change" });
  if (await confirm.isVisible()) await confirm.click();
  expect((await lines()).filter((l) => l.kind === "reversal")).toHaveLength(0);

  await page.goto(`/fees?year=2027-28&q=${TAG}M&drawer=${sixty.family}&tab=fee`);
  await box.getByRole("tab", { name: "Fee and instalments" }).click();
  await line.getByRole("button", { name: "Change" }).click();
  await line.getByLabel("New amount").fill("18000");
  await line.getByLabel(/Why/).fill(`discount agreed ${TAG}`);
  await line.getByRole("button", { name: "Review change" }).click();
  await expect(line).toContainText(/₹20,000(\.00)?\s*→\s*₹18,000/);
  // what the family still owes after the change counts what it has paid: 20,000 owed, 12,000 paid, 2,000 less: 6,000
  await expect(line).toContainText(/owes ₹6,000(\.00)? after/);
  await line.getByRole("button", { name: "Confirm change" }).click();
  await expect(page.getByText("Corrected.")).toBeVisible();

  const after = await lines();
  const rev = after.filter((l) => l.kind === "reversal");
  const now = after.filter((l) => l.kind === "instalment" && Number(l.amount) === 18000);
  expect(rev).toHaveLength(1);
  expect(Number(rev[0].amount)).toBe(-20000);
  expect(now).toHaveLength(1);
  for (const l of [rev[0], now[0]]) {
    expect(l.note).toBe(`discount agreed ${TAG}`);
    expect(l.by).toBeTruthy();
  }
  await page.goto(`/fees?year=2027-28&q=${TAG}M`);
  // the year's new owed shows in the paid bar (no Owed column, Nimish 17 Dec)
  await expect(row(page, `${TAG}M`).getByRole("img", { name: /of the year's ₹18,000 is paid/ })).toBeVisible();
  await context.close();
});

test("5. the year switch is a segmented control; % collected by grade carries its band", async ({ page }) => {
  await page.goto("/fees?year=2027-28&view=grades");
  const years = page.getByRole("group", { name: "Year" });
  await expect(years.locator('[aria-current="page"]')).toHaveText("2027-28");
  const pct = page.getByRole("region", { name: "By grade" }).getByRole("row").filter({ hasText: "Total" }).locator("td").filter({ hasText: /%$/ });
  const n = Number((await pct.innerText()).replace("%", ""));
  await expect(pct).toHaveAttribute("data-tone", n < 50 ? "act" : n < 75 ? "wait" : "ok");
  await years.getByRole("link", { name: "2026-27" }).click();
  await expect(page.getByRole("group", { name: "Year" }).locator('[aria-current="page"]')).toHaveText("2026-27");
});

test("6. Payments links each receipt; the receipt opens on its own with Print and the way back", async ({ page }) => {
  const [r] = await sql<{ no: string }[]>`select receipt_no as no from fee_receipt where payment_id = ${acct.transfer}`;
  expect(r?.no, "the database numbered the transfer").toBeTruthy();
  await page.goto(`/fees?year=2027-28&q=${TAG}A&drawer=${acct.family}`);
  const box = page.getByRole("dialog");
  await box.getByRole("tab", { name: "Payments" }).click();
  await expect(box.getByRole("link", { name: r.no })).toHaveAttribute("href", new RegExp(`/fees/receipts\\?r=${encodeURIComponent(r.no)}`));

  // the receipt opens on its own, with its way back to the family's payments; there is no list of receipts (Nimish 17 Dec)
  await page.goto(`/fees/receipts?r=${encodeURIComponent(r.no)}`);
  await expect(page.getByRole("link", { name: "Print" })).toHaveAttribute("href", new RegExp(`/fees/receipts/print\\?r=${encodeURIComponent(r.no)}`));
  await expect(page.getByRole("link", { name: /Back to the family/ })).toHaveAttribute("href", new RegExp(`drawer=${acct.family}`));
});

test("7. a receipt is sent by the office from Fees: Payments and a payment just saved offer WhatsApp and Print", async ({ page }) => {
  const [r] = await sql<{ no: string }[]>`select receipt_no as no from fee_receipt where payment_id = ${acct.transfer}`;
  const [{ phone }] = await sql<{ phone: string }[]>`
    select pp.phone from parent p join pii.parent pp on pp.parent_id = p.id where p.family_id = ${acct.family} and pp.phone is not null limit 1`;
  const wa = (no: string) => new RegExp(`^https://wa\\.me/91${phone}\\?text=.*${encodeURIComponent(no).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);
  await page.goto(`/fees?year=2027-28&q=${TAG}A&drawer=${acct.family}`);
  const box = page.getByRole("dialog");
  await box.getByRole("tab", { name: "Payments" }).click();
  const line = box.getByRole("listitem").filter({ hasText: r.no });
  await expect(line.getByRole("link", { name: /WhatsApp/ })).toHaveAttribute("href", wa(r.no));
  await expect(line.getByRole("link", { name: /WhatsApp/ })).toHaveAttribute("target", "_blank");
  await expect(line.getByRole("link", { name: "Print" })).toHaveAttribute("href", new RegExp(`/fees/receipts/print\\?r=${encodeURIComponent(r.no)}`));
  // a parent with no phone gets no link
  await expect(line.getByRole("link", { name: new RegExp(`Nikhil${TAG}A`) })).toHaveCount(0);

  await page.goto(`/fees?year=2027-28&q=${TAG}A&drawer=${acct.family}`);
  const form = page.getByRole("dialog").getByRole("region", { name: "Record a payment" });
  await form.getByLabel("Amount").fill("500");
  await form.getByRole("radio", { name: "Cash" }).check();
  await form.getByLabel(/^Reference/).fill(`C${TAG}`);
  await form.getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByText(/₹500(\.00)? recorded for the Testfamily family\./)).toBeVisible();
  const [made] = await sql<{ no: string }[]>`
    select r.receipt_no as no from fee_receipt r join fee_payment p on p.id = r.payment_id where p.family_id = ${acct.family} and p.reference = ${`C${TAG}`}`;
  expect(made?.no, "the database numbered the new payment").toBeTruthy();
  const saved = page.getByRole("dialog").getByRole("status").filter({ hasText: made.no });
  await expect(saved).toBeVisible();
  await expect(saved.getByRole("link", { name: /WhatsApp/ })).toHaveAttribute("href", wa(made.no));
});
