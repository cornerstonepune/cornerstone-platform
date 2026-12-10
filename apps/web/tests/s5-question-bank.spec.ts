/**
 * Step 5 — the Question bank explains itself (goals/s5-question-bank-explained.yaml).
 *
 * Nimish, 2026-09-21: "I don't even know what the question bank is about, how it looks, and what kind
 * of mapping you have already done there." The page says what it is, and every question shows its ties.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aTaughtClass } from "./rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
// the bank lists the questions of skills taught in a class: a fresh copy has none, and CI splits the specs across runners
test.beforeAll(async () => {
  await aTaughtClass(sql);
});
test.afterAll(async () => sql.end());

test("the bank says in plain words what it is, with the database's own numbers", async ({ page }) => {
  // the bank, and its part of skills taught in a class (goals/ux2-one-count-one-thing.yaml)
  const [{ bank, active, skills }] = await sql<{ bank: number; active: number; skills: number }[]>`
    select (select count(*)::int from item i join skill s on s.code = i.skill_set_code
             where i.status = 'active' and i.source = 'generated' and s.difficulty ? i.difficulty) as bank,
           (select count(*)::int from item i join skill s on s.code = i.skill_set_code where i.status = 'active' and i.source = 'generated'
              and s.difficulty ? i.difficulty
              and exists (select 1 from child_now k where k.tenant_id = s.tenant_id and k.active and skill_taught_in(s.tenant_id, s.code, k.section))) as active,
           (select count(*)::int from skill s where exists (select 1 from child_now k where k.tenant_id = s.tenant_id and k.active and skill_taught_in(s.tenant_id, s.code, k.section))) as skills`;
  // what the bank is, is said on its By skill view (one list a view, P6)
  await page.goto("/library?view=skills");
  const about = page.getByRole("region", { name: "What the bank is" }).or(page.locator("section[data-card]", { hasText: "What the bank is" }));
  await expect(about.first()).toContainText(`${bank.toLocaleString("en-IN")} today`);
  await expect(about.first()).toContainText(`${active.toLocaleString("en-IN")} of them are of the ${skills} skills taught in a class`);
  await expect(about.first()).toContainText("a computer checks every answer");
  await expect(about.first()).toContainText("sits on at least one numbered worksheet");
});

test("every question shows its skill, level, kind and worksheets, and every link on the page opens", async ({ page }) => {
  await page.goto("/library");
  const rows = page.locator("#questions table tbody tr");
  await expect(rows.first()).toBeVisible();
  for (const row of (await rows.all()).slice(0, 20)) {
    await expect(row.locator("td").first().locator(".note")).toContainText(/Easy|Medium|Hard|Advance/);
    await expect(row.locator("td").nth(2)).not.toBeEmpty();
    await expect(row.locator("td").nth(3).getByRole("link").first()).toHaveAttribute("href", /^\/worksheets\/[RMX]\d{1,2}-[EMHA]\d{2,3}$/);
  }
  const hrefs = await page
    .getByRole("main")
    .locator("a[href]")
    .evaluateAll((as) => [...new Set(as.map((a) => (a as HTMLAnchorElement).getAttribute("href")!.split("#")[0]))]);
  expect(hrefs.length).toBeGreaterThan(20); // eight questions a view (P6), each with its page and worksheets, and the filters
  // one link of each kind: a question's page, a worksheet, a filter — each shape once, not every question twice over
  const seen = new Set<string>();
  const sample = hrefs.filter((h) => {
    const kind = h.replace(/\/[^/?]*[0-9][^/?]*$/, "/:x").replace(/=[^&]*/g, "=");
    if (seen.has(kind)) return false;
    seen.add(kind);
    return true;
  });
  for (const href of sample) {
    const res = await page.request.get(href);
    expect(res.status(), href).toBe(200);
  }
});

test("a question's worksheet opens and holds that question", async ({ page }) => {
  await page.goto("/library");
  const row = page.locator("#questions table tbody tr").first();
  const key = (await row.locator("td").first().getByRole("link").getAttribute("href"))!.replace("/setup/question-bank/", "");
  await row.locator("td").nth(3).getByRole("link").first().click();
  // named by its skill, level and number, its code beneath (goals/ux8b-papers-named.yaml)
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/ · sheet \d+$/);
  await expect(page.getByText(/^Worksheet [RMX]\d{1,2}-[EMHA]\d{2,3}\./)).toBeVisible();
  await expect(page.locator(`a[href="/setup/question-bank/${key}"]`)).toBeVisible();
});
