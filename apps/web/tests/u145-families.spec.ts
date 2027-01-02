/**
 * U145 — SO-families, /setup/families (ADR 0187, School-OS F1, ADR 0143). Three checks, never layout:
 *   1 the office opens it (ADR 0308): one table, one line per family, every family on one page: each child with the class now, every
 *     parent with the full phone, the daycare-only child the record lacks, what is owed now; no next year and no "To fix first" on
 *     top; a family's name opens its full page, and an old address of its window lands there too
 *   2 under the table, "Not in the school record" says why and what to do; Mark dealt with, with a note, takes the line off
 *     and records who and why
 *   3 an educator is refused and sees no family
 * Test 1 also opens the coordinator's Today: these made-up children have no class yet (ADR 0143 item 5), and on PR 1034 such a
 * child broke Today (`null.localeCompare`); it must open and name no "null" class. Folded here to hold the browser core budget.
 * Its own made-up family with a 2027-28 fee account (tests/fee-rows.ts: owed 2,88,500, paid 77,500, balance 2,11,000); the office
 * is the signed-in coordinator (the 'everything' group).
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aFeeAccount, forgetFees, type FeeRows } from "./fee-rows";
import { inventoryRows, signedInAs } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U145${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let f: FeeRows;

test.beforeAll(async () => {
  await inventoryRows(sql);
  f = await aFeeAccount(sql, TAG);
});
test.afterAll(async () => {
  await sql`delete from pii.family_exception where id = ${f.exception}`;
  await forgetFees(sql, f);
  await sql.end();
});

test("1. one line per family: children, parents with full phones, a daycare-only child, what is owed; its name opens its page; Today still opens @core", async ({ page }) => {
  await page.goto(`/setup/families?q=${TAG}`);
  await expect(page.getByRole("heading", { level: 1, name: "Families" })).toBeVisible();
  // the exceptions no longer lead the page, and there are no pages
  await expect(page.getByText(/need the office before next year is set/)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "To fix first" })).toHaveCount(0);
  await expect(page.getByText(/Page \d+ of \d+/)).toHaveCount(0);
  const families = page.getByRole("region", { name: "All families" });
  const row = families.getByRole("row").filter({ hasText: `Priya${TAG}` });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Mother");
  await expect(row).toContainText(`Nikhil${TAG}`);
  await expect(row).toContainText(f.phone.slice(-4));
  await expect(row).not.toContainText("xxxxxx");
  await expect(row).toContainText(`Riya${TAG}`);
  await expect(row).toContainText("K1 Neev");
  await expect(row).toContainText(`Arjun${TAG}`);
  await expect(row).toContainText("Grade 2 Gurukul");
  // next year's class is on the family's own page, not a column here
  await expect(row).not.toContainText("Grade 3");
  await expect(families.getByRole("columnheader", { name: /next year|onboarding/i })).toHaveCount(0);
  // the daycare-only child the record does not hold is in the family's row
  await expect(row).toContainText(`Aarav${TAG}`);
  await expect(row).toContainText(/daycare only/i);
  await expect(families.getByRole("columnheader", { name: "To pay now" })).toBeVisible();
  // the family's name opens its full page on its fees: 2027-28 owes 2,11,000 of 2,88,500, with 77,500 paid
  await row.getByRole("link", { name: new RegExp(`Testfamily|Priya${TAG}`) }).first().click();
  await expect(page).toHaveURL(new RegExp(`/setup/families/${f.family}$`));
  await expect(page.getByRole("heading", { level: 1, name: "Testfamily family" })).toBeVisible();
  const fees = page.getByRole("region", { name: "Fees", exact: true });
  const nextYear = fees.getByRole("tab", { name: /2027-28/ });
  if (await nextYear.count()) await nextYear.click();
  const year = fees.getByRole("row").filter({ hasText: "Total" });
  for (const amount of ["₹2,88,500", "₹77,500", "₹2,11,000"]) await expect(year).toContainText(amount);
  // an address kept from before, when a family opened as a window over the list
  await page.goto(`/setup/families?open=family:${f.family}`);
  await expect(page).toHaveURL(new RegExp(`/setup/families/${f.family}`));
  // a child with no class is not a class: Today still opens
  const res = await page.goto("/my-day");
  expect(res?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("My day");
  await expect(page.getByText("This page could not load")).toHaveCount(0);
  await expect(page.getByText(/\bnull\b/)).toHaveCount(0);
});

test("2. under the table, Not in the school record says why; Mark dealt with, with the office's note, takes the line off @core", async ({ page }) => {
  await page.goto(`/setup/families?q=${TAG}`);
  const list = page.getByRole("region", { name: "Not in the school record" });
  const line = list.getByRole("row").filter({ hasText: `Aarav${TAG}` });
  await expect(line).toContainText("row 14");
  await expect(line).toContainText(/daycare only/i);
  await line.getByRole("textbox", { name: "Note" }).fill("goes to daycare only; fees handled apart");
  await line.getByRole("button", { name: "Mark dealt with" }).click();
  await expect(page.getByRole("region", { name: "Not in the school record" }).getByText(`Aarav${TAG}`)).toHaveCount(0);
  const [r] = await sql<{ resolved_by: string | null; resolved_note: string | null }[]>`
    select resolved_by, resolved_note from pii.family_exception where id = ${f.exception}`;
  expect(r.resolved_by).toBeTruthy();
  expect(r.resolved_note).toBe("goes to daycare only; fees handled apart");
});

test("3. an educator is refused and sees no family @core", async ({ browser }) => {
  const context = await signedInAs(browser, "educator", { width: 1280, height: 800 });
  const page = await context.newPage();
  await page.goto(`/setup/families?q=${TAG}`);
  await expect(page.getByRole("heading", { name: "Not one of your classes" })).toBeVisible();
  await expect(page.getByText(`Priya${TAG}`)).toHaveCount(0);
  await expect(page.getByText(`Aarav${TAG}`)).toHaveCount(0);
  await context.close();
});
