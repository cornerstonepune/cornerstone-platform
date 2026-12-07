/**
 * U155 hidden — the needs-check review writes money and closes checks exactly once, even from two open pages.
 *   1 a line corrected on one page and then on a second page opened before: the second is refused, nothing more is written
 *   2 a check marked checked on one page and then on a second: the second is refused, the first comment stays
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aFeeAccount, forgetFees, type FeeRows } from "../fee-rows";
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

const owedRow = (page: Page) =>
  page.getByRole("region", { name: "What is owed" }).getByRole("row").filter({ hasText: `Arjun${TAG}` }).filter({ hasText: "2nd instalment" }).filter({ hasNotText: "Reversal" });

test("1. a line is corrected once, even from two pages", async ({ page }) => {
  const [one, two] = [page, await page.context().newPage()];
  for (const p of [one, two]) await p.goto(`/setup/fees/${f.family}`);
  await owedRow(one).getByLabel("New amount").fill("71000");
  await owedRow(one).getByLabel("Comment").fill(`first ${TAG}`);
  await owedRow(one).getByRole("button", { name: "Correct" }).click();
  await expect(one.getByText("Corrected.")).toBeVisible();
  await owedRow(two).getByLabel("New amount").fill("72000");
  await owedRow(two).getByLabel("Comment").fill(`second ${TAG}`);
  await owedRow(two).getByRole("button", { name: "Correct" }).click();
  await expect(two.getByText("That was already done: nothing was changed.")).toBeVisible();
  const lines = await sql<{ amount: string }[]>`
    select amount::text from fee_charge where family_id = ${f.family} and child_id = ${f.arjun} and label in ('2nd instalment', 'Reversal: 2nd instalment')`;
  expect(lines.map((l) => l.amount).sort()).toEqual(["-70000.00", "70000.00", "71000.00"]);
  await two.close();
});

test("2. a check is marked checked once, even from two pages", async ({ page }) => {
  const [one, two] = [page, await page.context().newPage()];
  for (const p of [one, two]) await p.goto(`/setup/fees/${f.family}`);
  const region = (p: Page) => p.getByRole("region", { name: "Needs check" });
  await region(one).getByLabel("Comment").fill(`first ${TAG}`);
  await region(one).getByRole("button", { name: "Mark checked" }).click();
  await expect(one.getByText("Checked.")).toBeVisible();
  await region(two).getByLabel("Comment").fill(`second ${TAG}`);
  await region(two).getByRole("button", { name: "Mark checked" }).click();
  await expect(two.getByText("That was already done: nothing was changed.")).toBeVisible();
  const [c] = await sql<{ note: string }[]>`select settle_note as note from fee_check where id = ${check}`;
  expect(c.note).toBe(`first ${TAG}`);
  await two.close();
});
