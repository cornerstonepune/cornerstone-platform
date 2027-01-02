/**
 * U155 — Karthik's needs-check review on the family's own page (ADR 0151 amendment, Nimish 7 Dec 2026: "the detail and the action
 * page opens up where someone can make the change, put in a comment"; on the one family page since ADR 0337). Three checks, never layout:
 *   1 the desk's "Needs a check" tag lists a family with an open check, and the family's page says why
 *   2 "Change" reverses the line and adds the new amount with the comment (a comment and a review are required, nothing is written before Confirm); the balance moves
 *   3 "Mark checked" needs a comment, then closes the check, and the family leaves the desk's list
 * The made-up family is tests/fee-rows.ts aFeeAccount (owed 2,88,500, paid 77,500, balance 2,11,000); its check is a `fee_check` row
 * (the 2026-27 balances migration). Money and checks are never deleted; `forgetFees` takes the made-up children out.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { feeYear, openNow } from "./family-page";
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

test("1. the desk's Needs a check tag lists the family that needs a check, and its page says why", async ({ page }) => {
  await page.goto("/fees?year=2027-28");
  const tag = page.getByRole("group", { name: "Status" }).getByRole("link", { name: /^Needs a check/ });
  await expect(tag).toBeVisible();
  await tag.click();
  await expect(page).toHaveURL(/[?&]status=check(&|$)/);
  await expect(page.getByRole("region", { name: "All families" }).getByRole("row").filter({ hasText: `Priya${TAG} Testfamily` })).toHaveCount(1);
  await page.goto(`/setup/families/${f.family}`);
  const here = openNow(page, "need a check");
  await expect(here).toContainText(`sheet says 50,000 but Pending says 1,25,000 ${TAG}`);
  await expect(here).toContainText(`Riya${TAG}`);
});

test("2. Change reverses the line and adds the new amount with the comment; a comment and a review are required", async ({ browser }) => {
  const { context, page } = await anOwner(sql, browser, TAG); // changing a fee line is the founders' (ADR 0228 amendment)
  const year = await feeYear(page, f.family);
  await (await year.lines(`Riya${TAG}`)).getByRole("row").filter({ hasText: "1st instalment" }).getByRole("button", { name: "Change" }).click();
  const box = page.getByRole("dialog", { name: "Change 1st instalment" });
  await box.getByLabel("New amount").fill("60000");
  await box.getByRole("button", { name: "Review change" }).click();
  await expect(box.getByRole("alert")).toHaveText("Say why: it is shown in the history.");
  const [before] = await sql<{ n: number }[]>`select count(*)::int as n from fee_charge where family_id = ${f.family}`;

  await box.getByLabel(/^Why/).fill(`father confirmed ${TAG}`);
  await box.getByRole("button", { name: "Review change" }).click();
  await expect(box).toContainText("₹60,000");
  const [held] = await sql<{ n: number }[]>`select count(*)::int as n from fee_charge where family_id = ${f.family}`;
  expect(held.n, "nothing is written before Confirm").toBe(before.n);
  await box.getByRole("button", { name: "Confirm change" }).click();
  await expect(page.getByText("Corrected.", { exact: true })).toBeVisible();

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
  await year.comesTo("₹2,96,000", "₹77,500", "₹2,18,500"); // balance 2,11,000 + 7,500
  await context.close();
});

test("3. Mark checked needs a comment, then closes the check and the desk stops listing the family", async ({ page }) => {
  await page.goto(`/setup/families/${f.family}`);
  const check1 = async (words: string) => {
    await openNow(page, "need a check").getByRole("button", { name: "Mark checked" }).first().click();
    const box = page.getByRole("dialog", { name: /fees, checked$/ });
    await box.getByLabel("What did you check?").fill(words);
    await box.getByRole("button", { name: "Mark checked" }).click();
  };
  await check1("  ");
  await expect(page.getByText("Say why: nothing was changed.")).toBeVisible();
  const [open] = await sql<{ settled: string | null }[]>`select settled_at::text as settled from fee_check where id = ${check}`;
  expect(open.settled).toBeNull();

  await check1(`amounts right now ${TAG}`);
  await expect(page.getByText("Checked.", { exact: true })).toBeVisible();
  const [done] = await sql<{ settled: string | null; note: string; by: string }[]>`
    select settled_at::text as settled, settle_note as note, settled_by as by from fee_check where id = ${check}`;
  expect(done.settled).not.toBeNull();
  expect(done.note).toBe(`amounts right now ${TAG}`);
  expect(done.by).toMatch(/@/);
  await expect(openNow(page, "need a check")).toHaveCount(0);

  await page.goto("/fees?year=2027-28&status=check");
  await expect(page.getByRole("region", { name: "All families" }).getByRole("row").filter({ hasText: `Priya${TAG} Testfamily` })).toHaveCount(0);
});
