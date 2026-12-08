/**
 * U145 — SO-families, /setup/families (School-OS F1, docs/loop/notes/school-os.md §2, ADR 0143). Three checks, never layout:
 *   1 the office opens it: the exceptions come first with their reason, and a family shows its parent, phone hidden but for its
 *     ends, its children now and next year's programme
 *   2 Mark dealt with, with a note, takes the line off "To fix first" and records who and why
 *   3 an educator is refused and sees no family
 * Test 1 also opens the coordinator's Today: these made-up children have no class yet (ADR 0143 item 5), and on PR 1034 such a
 * child broke Today (`null.localeCompare`); it must open and name no "null" class. Folded here to hold the browser core budget.
 * Its own made-up family (tests/family-rows.ts); the office is the signed-in coordinator (the 'everything' group).
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aFamily, forgetFamily, type FamilyRows } from "./family-rows";
import { inventoryRows, signedInAs } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U145${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let f: FamilyRows;

test.beforeAll(async () => {
  await inventoryRows(sql);
  f = await aFamily(sql, TAG);
});
test.afterAll(async () => {
  await forgetFamily(sql, f);
  await sql.end();
});

test("1. the office sees what to fix first, then every family with its children now and next year; Today still opens @core", async ({ page }) => {
  await page.goto(`/setup/families?q=${TAG}`);
  await expect(page.getByRole("heading", { level: 1, name: "Families" })).toBeVisible();
  await expect(page.getByText(/need the office before next year is set/)).toBeVisible();
  const fix = page.getByRole("region", { name: "To fix first" });
  const line = fix.getByRole("row").filter({ hasText: `Aarav${TAG}` });
  await expect(line).toContainText("row 14");
  await expect(line).toContainText("Daycare only");
  const families = page.getByRole("region", { name: "All families" });
  const row = families.getByRole("row").filter({ hasText: `Priya${TAG}` });
  await expect(row).toContainText("Mother");
  await expect(row).toContainText("90xxxxxx01");
  await expect(row).not.toContainText(f.phone);
  await expect(row).toContainText(`Riya${TAG} · K1 Neev`);
  await expect(row).toContainText(`Arjun${TAG} · Grade 2 Gurukul`);
  await expect(row).toContainText("K2 Gurukul");
  await expect(row).toContainText("Grade 3 Gurukul");
  // the family opens beside the list (ADR 0179 item 7): its children, corrected in place, without leaving Families
  await row.getByRole("link", { name: `Priya${TAG} Testfamily` }).click();
  await expect(page).toHaveURL(new RegExp(`open=family%3A${f.family}|open=family:${f.family}`));
  await expect(page.getByRole("heading", { level: 1, name: "Families" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Children" }).getByRole("row").filter({ hasText: `Riya${TAG}` })).toContainText("K2");
  await expect(page.getByRole("link", { name: /full page/i })).toHaveAttribute("href", `/setup/families/${f.family}`);
  // a child with no class is not a class: Today still opens
  const res = await page.goto("/my-day");
  expect(res?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("My day");
  await expect(page.getByText("This page could not load")).toHaveCount(0);
  await expect(page.getByText(/\bnull\b/)).toHaveCount(0);
});

test("2. Mark dealt with, with the office's note, takes the line off the list and records who and why @core", async ({ page }) => {
  await page.goto(`/setup/families?q=${TAG}`);
  const line = page.getByRole("region", { name: "To fix first" }).getByRole("row").filter({ hasText: `Aarav${TAG}` });
  await line.getByRole("textbox", { name: "Note" }).fill("goes to daycare only; fees handled apart");
  await line.getByRole("button", { name: "Mark dealt with" }).click();
  await expect(page.getByRole("region", { name: "To fix first" }).getByText(`Aarav${TAG}`)).toHaveCount(0);
  const [row] = await sql<{ resolved_by: string | null; resolved_note: string | null }[]>`
    select resolved_by, resolved_note from pii.family_exception where id = ${f.exception}`;
  expect(row.resolved_by).toBeTruthy();
  expect(row.resolved_note).toBe("goes to daycare only; fees handled apart");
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
