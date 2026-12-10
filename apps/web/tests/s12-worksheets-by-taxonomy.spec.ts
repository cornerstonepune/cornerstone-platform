/**
 * Step 12 — the worksheet library read by the team's taxonomy (goals/s12-worksheets-by-taxonomy.yaml).
 *
 * Which cases a question is, is the engine's (tests/test_taxonomy.py); this is what the team reads: each case,
 * where the rules set it, the worksheets that hold it, and each worksheet's own cases.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
test.afterAll(async () => {
  await sql.end();
});

test("the library reads case by case, each case with the worksheets that hold it", async ({ page }) => {
  // the bare worksheet library is retired; the cases are reached from Curriculum's details, beside every question in the bank
  await page.goto("/setup/curriculum/skills?details=1");
  await page.getByRole("link", { name: "Every case, with its worksheets" }).click();
  await expect(page.getByRole("heading", { name: "Worksheets by case" })).toBeVisible();

  // the chapter's first section starts open
  const first = page.getByRole("table", { name: "Cases in §2 Addition" });
  const a01 = first.getByRole("row").filter({ hasText: "A01" });
  await expect(a01.getByText("on its level")).toBeVisible();
  await expect(a01.getByRole("link", { name: "1-digit + 1-digit" }).first()).toBeVisible();
  const [{ code }] = await sql<{ code: string }[]>`
    select min(t.code) as code from sheet_template t, unnest(t.item_ids) u(id) join item i on i.id = u.id
    where t.source = 'library' and t.retired_at is null and 'A01' = any(i.case_codes)`;
  // the row counts the worksheets; its level's link opens them on the skill set's page (the codes are listed there, not here)
  await expect(a01).toContainText(/on \d+ worksheets?\)/);
  await page.goto(`/worksheets/${code}`);
  await expect(page.getByText(`Worksheet ${code}.`)).toBeVisible();

  // a pattern that questions at many levels show is named as that, not as a gap
  // a chapter is chosen in the one filter row (ADR 0213 batch B2: one table a chapter, a group a section)
  await page.goto("/worksheets/taxonomy");
  await page.getByRole("combobox", { name: /Chapter/ }).selectOption("5");
  await expect(page).toHaveURL(/ch=5/);
  const table = page.getByRole("table", { name: "Cases in §5 Regrouping and exchange patterns" });
  const show = table.locator('tr[data-fold="closed"]').filter({ hasText: "§5.1 ·" }).getByRole("button", { name: "Show them" });
  if (await show.count()) await show.click();
  const p06 = table.getByRole("row").filter({ hasText: "P06" });
  await expect(p06.getByText("across levels")).toBeVisible();
});

test("a worksheet says which taxonomy cases it holds", async ({ page }) => {
  const [w] = await sql<{ code: string }[]>`
    select min(t.code) as code from sheet_template t, unnest(t.item_ids) u(id) join item i on i.id = u.id
    where t.source = 'library' and t.retired_at is null and 'S20' = any(i.case_codes)`;
  const held = await sql<{ code: string }[]>`
    select distinct x as code from sheet_template t, unnest(t.item_ids) u(id) join item i on i.id = u.id,
    unnest(i.case_codes) x where t.code = ${w.code} order by 1`;
  await page.goto(`/worksheets/${w.code}`);
  const list = page.getByRole("list", { name: "Taxonomy cases on this worksheet" });
  for (const c of held) await expect(list.getByRole("link", { name: c.code, exact: true })).toBeVisible();
  await expect(list.getByRole("listitem")).toHaveCount(held.length);
});

test("the taxonomy view fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/worksheets/taxonomy", "/worksheets/taxonomy?ch=5"]) {
    await page.goto(path, { waitUntil: "networkidle" });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, path).toBeLessThanOrEqual(1);
  }
});
