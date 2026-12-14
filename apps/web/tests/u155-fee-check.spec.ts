/**
 * U155 — Karthik's needs-check review on the family's fee page, /fees/[family] (ADR 0151 amendment, Nimish 7 Dec 2026:
 * "the right side, the detail and the action page opens up where someone can make the change, put in a comment"; shipped first on
 * the live family page, then the /fees drawer). Three checks, never layout:
 *   1 the desk's "Needs a check" tag lists a family with an open check, and the family's page says why
 *   2 "Change" reverses the line and adds the new amount with the comment (a comment and a review are required, nothing is written before Confirm); the balance moves
 *   3 "Mark checked" needs a comment, then closes the check, and the family leaves the desk's list
 * The made-up family is tests/fee-rows.ts aFeeAccount (owed 2,88,500, paid 77,500, balance 2,11,000); its check is a `fee_check` row
 * (the 2026-27 balances migration). Money and checks are never deleted; `forgetFees` takes the made-up children out.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aFeeAccount, forgetFees, type FeeRows } from "./fee-rows";
import { anOwner } from "./owner";
import { inventoryRows } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U155${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let f: FeeRows;
let check = "";

test.beforeAll(async () => {
  await inventoryRows(sql);
  f = await aFeeAccount(sql, TAG);
  [{ id: check }] = await sql<{ id: string }[]>`
    insert into fee_check (tenant_id, plan_id, family_id, child_id, reason, raised_by)
    values (${f.tenant}, ${f.plan}, ${f.family}, ${f.riya}, ${`sheet says 50,000 but Pending says 1,25,000 ${TAG}`}, 'a browser test')
    returning id::text`;
});
test.afterAll(async () => {
  await forgetFees(sql, f);
  await sql.end();
});

const owedRow = (page: Page) =>
  page.getByRole("region", { name: "What is owed" }).getByRole("row").filter({ hasText: `Riya${TAG}` }).filter({ hasText: "1st instalment" }).filter({ hasNotText: "Reversal" });

test("1. the desk's Needs a check tag lists the family that needs a check, and its page says why", async ({ page }) => {
  await page.goto("/fees?year=2027-28");
  const tag = page.getByRole("group", { name: "Status" }).getByRole("link", { name: /^Needs a check/ });
  await expect(tag).toBeVisible();
  await tag.click();
  await expect(page).toHaveURL(/[?&]status=check(&|$)/);
  await expect(page.getByRole("region", { name: "All families" }).getByRole("row").filter({ hasText: `Priya${TAG} Testfamily` })).toHaveCount(1);
  await page.goto(`/fees/${f.family}`);
  const here = page.getByRole("region", { name: "Needs check" });
  await expect(here).toContainText(`sheet says 50,000 but Pending says 1,25,000 ${TAG}`);
  await expect(here).toContainText(`Riya${TAG}`);
});

test("2. Change reverses the line and adds the new amount with the comment; a comment and a review are required", async ({ browser }) => {
  const { context, page } = await anOwner(sql, browser, TAG); // changing a fee line is the founders' (ADR 0228 amendment)
  await page.goto(`/fees/${f.family}`);
  const row = owedRow(page);
  await row.getByRole("button", { name: "Change" }).click();
  await row.getByLabel("New amount").fill("60000");
  await row.getByRole("button", { name: "Review change" }).click();
  await expect(row.getByRole("alert")).toHaveText("Say why: it is shown in the history.");
  const [before] = await sql<{ n: number }[]>`select count(*)::int as n from fee_charge where family_id = ${f.family}`;

  await row.getByLabel(/^Why/).fill(`father confirmed ${TAG}`);
  await row.getByRole("button", { name: "Review change" }).click();
  await expect(row).toContainText("₹60,000");
  const [held] = await sql<{ n: number }[]>`select count(*)::int as n from fee_charge where family_id = ${f.family}`;
  expect(held.n, "nothing is written before Confirm").toBe(before.n);
  await row.getByRole("button", { name: "Confirm change" }).click();
  await expect(page.getByText("Corrected.")).toBeVisible();

  const lines = await sql<{ amount: string; kind: string; label: string; due: string; note: string | null; by: string; reverses: string | null }[]>`
    select amount::text, kind, label, due_on::text as due, note, recorded_by as by, reverses::text
    from fee_charge where family_id = ${f.family} and child_id = ${f.riya} and (label = '1st instalment' or label = 'Reversal: 1st instalment')
    order by created_at`;
  expect(lines).toHaveLength(3);
  expect(lines.filter((l) => l.amount === "-52500.00" && l.reverses)).toHaveLength(1);
  const fresh = lines.find((l) => l.amount === "60000.00");
  expect(fresh).toMatchObject({ kind: "instalment", label: "1st instalment", due: "2027-03-20", note: `father confirmed ${TAG}`, reverses: null });
  expect(fresh!.by).toMatch(/@/);
  const [after] = await sql<{ n: number }[]>`select count(*)::int as n from fee_charge where family_id = ${f.family}`;
  expect(after.n).toBe(before.n + 2);
  await expect(page.getByText(/₹2,18,500/).first()).toBeVisible(); // balance 2,11,000 + 7,500
  await context.close();
});

test("3. Mark checked needs a comment, then closes the check and the desk stops listing the family", async ({ page }) => {
  await page.goto(`/fees/${f.family}`);
  const here = page.getByRole("region", { name: "Needs check" });
  await here.getByRole("button", { name: "Mark checked" }).click();
  await expect(page.getByText("Say why: nothing was changed.")).toBeVisible();
  const [open] = await sql<{ settled: string | null }[]>`select settled_at::text as settled from fee_check where id = ${check}`;
  expect(open.settled).toBeNull();

  await page.getByRole("region", { name: "Needs check" }).getByLabel("Comment").fill(`amounts right now ${TAG}`);
  await page.getByRole("region", { name: "Needs check" }).getByRole("button", { name: "Mark checked" }).click();
  await expect(page.getByText("Checked.")).toBeVisible();
  const [done] = await sql<{ settled: string | null; note: string; by: string }[]>`
    select settled_at::text as settled, settle_note as note, settled_by as by from fee_check where id = ${check}`;
  expect(done.settled).not.toBeNull();
  expect(done.note).toBe(`amounts right now ${TAG}`);
  expect(done.by).toMatch(/@/);
  await expect(page.getByRole("region", { name: "Needs check" })).toHaveCount(0);

  await page.goto("/fees?year=2027-28&status=check");
  await expect(page.getByRole("region", { name: "All families" }).getByRole("row").filter({ hasText: `Priya${TAG} Testfamily` })).toHaveCount(0);
});
