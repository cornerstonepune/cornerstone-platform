/**
 * U146, hidden — the correction of next year's programme refuses what the school does not offer and a correction with no reason,
 * changing nothing, and a correction that stands deals with the child's open line on the exceptions list (ADR 0143).
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aFamily, forgetFamily, type FamilyRows } from "../family-rows";
import { inventoryRows } from "../inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U146H${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let f: FamilyRows;

test.beforeAll(async () => {
  await inventoryRows(sql); // this year and the school's rows, whichever spec runs first
  f = await aFamily(sql, TAG);
});
test.afterAll(async () => {
  await forgetFamily(sql, f);
  await sql.end();
});

const next = async (child: string) =>
  (
    await sql<{ grade_code: string; campus: string; set_by: string }[]>`
      select yp.grade_code, c.name as campus, yp.set_by from year_programme yp join academic_year y on y.id = yp.academic_year_id
      join campus c on c.id = yp.campus_id where yp.child_id = ${child} and y.label = ${f.nextLabel}`
  )[0];

async function correct(page: Page, grade: string, campus: string, why: string) {
  await page.goto(`/setup/families/${f.family}?tab=details`);
  await page.getByRole("region", { name: "Children" }).getByRole("row").filter({ hasText: `Riya${TAG}` }).getByRole("button", { name: "Correct" }).click();
  const form = page.getByRole("form", { name: "Correct next year's programme" });
  await form.getByLabel("Grade").selectOption({ label: grade });
  await form.getByLabel("Campus").selectOption({ label: campus });
  // the browser's own "required" is not the check: the server must refuse an empty reason too
  await form.getByLabel("Why").evaluate((el) => el.removeAttribute("required"));
  await form.getByLabel("Why").fill(why);
  await form.getByRole("button", { name: "Save" }).click();
}

test("a grade the campus does not offer is refused and nothing changes", async ({ page }) => {
  await correct(page, "PG", "Gurukul", "a try"); // Playgroup runs at Neev only
  await expect(page.getByRole("status").or(page.getByRole("alert")).filter({ hasText: /not offered/i })).toBeVisible();
  expect(await next(f.riya)).toEqual({ grade_code: "K2", campus: "Gurukul", set_by: "rule" });
});

test("a correction with no reason is refused and nothing changes", async ({ page }) => {
  await correct(page, "K1", "Neev", "   ");
  await expect(page.getByRole("status").or(page.getByRole("alert")).filter({ hasText: /reason/i })).toBeVisible();
  expect(await next(f.riya)).toEqual({ grade_code: "K2", campus: "Gurukul", set_by: "rule" });
});

test("a correction that stands deals with the child's open line on the list", async ({ page }) => {
  const [{ t }] = await sql<{ t: string }[]>`select tenant_id as t from family where id = ${f.family}`;
  const [{ id }] = await sql<{ id: string }[]>`
    insert into pii.family_exception (tenant_id, family_id, child_id, first_name, reason)
    values (${t}, ${f.family}, ${f.riya}, ${`Riya${TAG}`}, 'no_campus') returning id`;
  await correct(page, "K1", "Neev", "stays at Neev one more year");
  await expect(page.getByRole("region", { name: "Children" }).getByRole("row").filter({ hasText: `Riya${TAG}` })).toContainText("set by office");
  expect(await next(f.riya)).toEqual({ grade_code: "K1", campus: "Neev", set_by: "office" });
  const [line] = await sql<{ resolved_at: string | null; resolved_note: string | null }[]>`
    select resolved_at::text, resolved_note from pii.family_exception where id = ${id}`;
  expect(line.resolved_at).toBeTruthy();
  expect(line.resolved_note).toBe("stays at Neev one more year");
});
