/**
 * U146 — SO-family, /setup/families/[id] (School-OS F1, docs/loop/notes/school-os.md §2, ADR 0143). Three checks, never layout:
 *   1 the office opens one family: its children with this year's and next year's programme, its parents
 *   2 Correct next year's programme with a reason: saved as the office's, with the reason shown, and the database says so
 *   3 an educator is refused and sees no family
 * Its own made-up family (tests/family-rows.ts); the office is the signed-in coordinator (the 'everything' group).
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aFamily, forgetFamily, type FamilyRows } from "./family-rows";
import { inventoryRows, signedInAs } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U146${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let f: FamilyRows;

test.beforeAll(async () => {
  await inventoryRows(sql);
  f = await aFamily(sql, TAG);
});
test.afterAll(async () => {
  await forgetFamily(sql, f);
  await sql.end();
});

test("1. the office opens a family: children now and next year, and the parents @core", async ({ page }) => {
  await page.goto(`/setup/families/${f.family}`);
  await expect(page.getByRole("heading", { level: 1, name: "Testfamily family" })).toBeVisible();
  await page.getByRole("tab", { name: "Details" }).click();
  const children = page.getByRole("region", { name: "Children" });
  const riya = children.getByRole("row").filter({ hasText: `Riya${TAG}` });
  await expect(riya).toContainText("K1 · Neev · daycare");
  await expect(riya).toContainText("K2 · Gurukul · daycare");
  await expect(riya).not.toContainText("set by office"); // the rule's own answer needs no words
  await expect(children.getByRole("row").filter({ hasText: `Arjun${TAG}` })).toContainText("Grade 3 · Gurukul");
  const parents = page.getByRole("region", { name: "Parents" });
  await expect(parents.getByRole("row").filter({ hasText: `Priya${TAG}` })).toContainText("Mother");
  await expect(parents.getByRole("row").filter({ hasText: `Nikhil${TAG}` })).toContainText("Father");
});

test("2. Correct, with the office's reason, saves next year's programme as the office's @core", async ({ page }) => {
  await page.goto(`/setup/families/${f.family}?tab=details`);
  const arjun = page.getByRole("region", { name: "Children" }).getByRole("row").filter({ hasText: `Arjun${TAG}` });
  await arjun.getByRole("button", { name: "Correct" }).click();
  const form = page.getByRole("form", { name: "Correct next year's programme" });
  await form.getByLabel("Grade").selectOption({ label: "Grade 2" });
  await form.getByLabel("Campus").selectOption({ label: "Gurukul" });
  await form.getByLabel("Why").fill("stays with Grade 2, agreed with the parents");
  await form.getByRole("button", { name: "Save" }).click();
  const after = page.getByRole("region", { name: "Children" }).getByRole("row").filter({ hasText: `Arjun${TAG}` });
  await expect(after).toContainText("Grade 2 · Gurukul");
  await expect(after).toContainText("set by office");
  await expect(after).toContainText("stays with Grade 2, agreed with the parents");
  const [row] = await sql<{ grade_code: string; set_by: string; note: string }[]>`
    select yp.grade_code, yp.set_by, yp.note from year_programme yp join academic_year y on y.id = yp.academic_year_id
    where yp.child_id = ${f.arjun} and y.label = ${f.nextLabel}`;
  expect(row).toEqual({ grade_code: "G2", set_by: "office", note: "stays with Grade 2, agreed with the parents" });
});

test("3. an educator is refused and sees no family @core", async ({ browser }) => {
  const context = await signedInAs(browser, "educator", { width: 1280, height: 800 });
  const page = await context.newPage();
  await page.goto(`/setup/families/${f.family}`);
  await expect(page.getByRole("heading", { name: "Not one of your classes" })).toBeVisible();
  await expect(page.getByText(`Riya${TAG}`)).toHaveCount(0);
  await context.close();
});
