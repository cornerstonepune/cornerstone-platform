/**
 * U155 hidden — the needs-check review writes money and closes checks exactly once, even from two open pages.
 *   1 a line corrected on one page and then on a second page opened before: the second is refused, nothing more is written
 *   2 a check marked checked on one page and then on a second: the second is refused, the first comment stays
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import postgres from "postgres";
import { feeYear, openNow } from "../family-page";
import { aFeeAccount, forgetFees, type FeeRows } from "../fee-rows";
import { anOwner } from "../owner";
import { inventoryRows } from "../inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `H155${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let f: FeeRows;
let check = "";

test.beforeAll(async () => {
  await inventoryRows(sql);
  f = await aFeeAccount(sql, TAG);
  [{ id: check }] = await sql<{ id: string }[]>`
    insert into fee_check (tenant_id, plan_id, family_id, child_id, reason, raised_by)
    values (${f.tenant}, ${f.plan}, ${f.family}, ${f.arjun}, ${`check ${TAG}`}, 'a browser test') returning id::text`;
});
test.afterAll(async () => {
  await forgetFees(sql, f);
  await sql.end();
});

/** The line's Change window, opened on the family's page (ADR 0337: the one page a family's fees are changed on). */
const changeOf = async (page: Page) => {
  const line = (await (await feeYear(page, f.family)).lines(`Arjun${TAG}`)).getByRole("row").filter({ hasText: "2nd instalment" });
  await line.getByRole("button", { name: "Change" }).click();
  return page.getByRole("dialog", { name: "Change 2nd instalment" });
};

test("1. a line is corrected once, even from two pages", async ({ browser }) => {
  const { context, page } = await anOwner(sql, browser, TAG); // changing a fee line is the founders' (ADR 0228 amendment)
  const [one, two] = [page, await page.context().newPage()];
  // both open the line as it stands before either saves
  const [first, second] = [await changeOf(one), await changeOf(two)];
  // a line is changed in three presses (ADR 0185): Change, the new amount and why, Review change, then Confirm change
  const change = async (box: Locator, amount: string, why: string) => {
    await box.getByLabel("New amount").fill(amount);
    await box.getByLabel(/^Why/).fill(why);
    await box.getByRole("button", { name: "Review change" }).click();
    await box.getByRole("button", { name: "Confirm change" }).click();
  };
  await change(first, "71000", `first ${TAG}`);
  await expect(one.getByText("Corrected.", { exact: true })).toBeVisible();
  await change(second, "72000", `second ${TAG}`);
  await expect(two.getByText("That was already done: nothing was changed.")).toBeVisible();
  const lines = await sql<{ amount: string }[]>`
    select amount::text from fee_charge where family_id = ${f.family} and child_id = ${f.arjun} and label in ('2nd instalment', 'Reversal: 2nd instalment')`;
  expect(lines.map((l) => l.amount).sort()).toEqual(["-70000.00", "70000.00", "71000.00"]);
  await two.close();
  await context.close();
});

test("2. a check is marked checked once, even from two pages", async ({ page }) => {
  const [one, two] = [page, await page.context().newPage()];
  // both open it before either answers
  for (const p of [one, two]) {
    await p.goto(`/setup/families/${f.family}`);
    await openNow(p, "need a check").getByRole("button", { name: "Mark checked" }).first().click();
  }
  const box = (p: Page) => p.getByRole("dialog", { name: /fees, checked$/ });
  await box(one).getByLabel("What did you check?").fill(`first ${TAG}`);
  await box(one).getByRole("button", { name: "Mark checked" }).click();
  await expect(one.getByText("Checked.", { exact: true })).toBeVisible();
  await box(two).getByLabel("What did you check?").fill(`second ${TAG}`);
  await box(two).getByRole("button", { name: "Mark checked" }).click();
  await expect(two.getByText("That was already done: nothing was changed.")).toBeVisible();
  const [c] = await sql<{ note: string }[]>`select settle_note as note from fee_check where id = ${check}`;
  expect(c.note).toBe(`first ${TAG}`);
  await two.close();
});
