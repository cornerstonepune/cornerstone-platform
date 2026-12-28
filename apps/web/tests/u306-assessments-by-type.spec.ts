/**
 * U306 (Nimish, 28 Dec 2026): "I think we should have that as a filter on the assessments page ... home assessment, class practice,
 * evaluation ... and along with like some color coding for each of these." One Type tag for each type, with its count, over the one
 * table; each type drawn in one look in the tag and in the row; and an emailed link (`?kind=evaluation&status=all`) opens on that type.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { pick } from "../app/(app)/children/assessments/show";
import { FAKE_FIRST_NAMES } from "./fake-names";
import { aClass } from "./rows";
import { isoWeek } from "../lib/week";

const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const SECTION = "U306-TYPES";
const LIST = `/children/assessments?class=${SECTION}`;
const OWN = "Numbers, groups and sharing";
const PAPERS = [["CS306A01", "assessment"], ["CS306A02", "evaluation"], ["CS306A03", "evaluation"], ["CS306A04", "practice"]] as const;

test.beforeAll(async () => {
  const kids = await aClass(sql, SECTION, "G2", FAKE_FIRST_NAMES.slice(0, 2));
  const [a, b] = Object.values(kids);
  const [{ tenant }] = await sql<{ tenant: string }[]>`select tenant_id as tenant from child_now where id = ${a}`;
  const [{ id: sheet }] = await sql<{ id: string }[]>`
    select id from sheet_template where source = 'library' and retired_at is null and band = 'G2' order by code limit 1`;
  for (const [i, [qr, kind]] of PAPERS.entries())
    await sql`
      insert into sheet_instance (tenant_id, qr_code, sheet_template_id, child_id, week, section, kind, print_status, key)
      select ${tenant}, ${qr}, ${sheet}, ${i === 2 ? b : a}, to_date(${isoWeek()}, 'IYYY-"W"IW'), ${SECTION}, ${kind}, 'new',
             ${sql.json(kind === "evaluation" ? { title: OWN } : {})}
      where not exists (select 1 from sheet_instance where qr_code = ${qr})`;
  // as made, on a database this spec has run on before
  await sql`update sheet_instance set print_status = 'new', approved_by = null, approved_at = null where section = ${SECTION}`;
});
test.afterAll(async () => {
  // nothing left waiting on My day for the specs after this one
  await sql`update sheet_instance set print_status = 'printed', approved_by = 'u306', approved_at = now() where section = ${SECTION} and print_status = 'new'`;
  await sql.end();
});

const types = (page: Page) => page.getByRole("group", { name: "Type" });
const rows = (page: Page) => page.getByRole("table", { name: "Every assessment" }).locator("tr[data-assessment]");

test("a tag for each type, with its count; one press leaves that type's papers", { tag: "@core" }, async ({ page }) => {
  await page.goto(LIST);
  await expect(types(page).locator("[data-seg]")).toHaveText([/^Every type\s*3$/, /^Class assessment\s*1$/, /^Home assessment\s*0$/, /^Evaluation\s*1$/, /^Class practice\s*1$/]);
  await expect(rows(page)).toHaveCount(3);
  await types(page).locator('[data-seg="evaluation"]').click();
  await expect(page).toHaveURL(/kind=evaluation/);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).locator('td[data-label="Type"]')).toHaveText("Evaluation");
  // the paper reads by the name printed at its top
  await expect(rows(page).locator("a[data-assessment-row]")).toHaveText(OWN);
  // the stages count the chosen type alone, and the other types keep their numbers
  await expect(page.getByRole("group", { name: "Stage" }).locator('[data-seg="make"]')).toHaveText(/^Make\s*1$/);
  await expect(types(page).locator('[data-seg="practice"]')).toHaveText(/^Class practice\s*1$/);
});

test("the emailed link opens on the evaluations; a type with no paper says so", { tag: "@core" }, async ({ page }) => {
  await page.goto("/children/assessments?kind=evaluation&status=all");
  await expect(types(page).locator('[aria-current="true"]')).toHaveText(/^Evaluation/);
  await expect(rows(page).first()).toBeVisible();
  for (const t of await rows(page).locator('td[data-label="Type"]').allInnerTexts()) expect(t.trim()).toBe("Evaluation");
  await page.goto(`${LIST}&kind=focus`);
  await expect(rows(page)).toHaveCount(0);
  await expect(page.getByText(/^No Home assessment for .+ here\. Pick another type/)).toBeVisible();
});

test("each type is one look, the same in the tag and in the row", { tag: "@core" }, async ({ page }) => {
  await page.goto(LIST);
  const colour = (l: ReturnType<Page["locator"]>) => l.evaluate((e) => getComputedStyle(e).color);
  const seen = new Set<string>();
  for (const [kind] of [["assessment"], ["evaluation"], ["practice"]] as const) {
    const tag = await colour(types(page).locator(`[data-ptype="${kind}"]`));
    expect(await colour(rows(page).locator(`[data-ptype="${kind}"]`))).toBe(tag);
    seen.add(tag);
  }
  seen.add(await colour(types(page).locator('[data-ptype="focus"]')));
  expect(seen.size).toBe(4);
});

test("a type asked for with no grade opens on a grade that has it, the person's own first", { tag: "@core" }, () => {
  const all = [{ g: "G1", k: "practice" }, { g: "G2", k: "evaluation" }, { g: "G3", k: "evaluation" }];
  const at = (o: { type?: string; grade?: string; own?: string[] }) =>
    pick(all, { ...o, own: o.own ?? [], gradeOf: (r) => r.g, typeOf: (r) => r.k, kindOf: () => "approve", topicOf: () => "t", gradeOrd: (g) => Number(g.slice(1)), topicOrd: () => 0 });
  expect(at({}).grade).toBe("G1");
  expect(at({ type: "evaluation" }).grade).toBe("G2");
  expect(at({ type: "evaluation", own: ["G1", "G3"] }).grade).toBe("G3");
  expect(at({ type: "evaluation", grade: "G1" }).shown).toHaveLength(0); // a grade asked for stays, and says it has none
  expect(at({ type: "focus" }).grade).toBe("G1"); // none anywhere: the page's own start
});
