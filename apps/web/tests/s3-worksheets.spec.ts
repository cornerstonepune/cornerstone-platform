/**
 * Step 3 — every question on a numbered worksheet (goals/s3-worksheet-library.yaml, ADR 0026).
 *
 * Nimish, 2026-09-21: "when you click on a skill, all the worksheets that have been generated with
 * regard to that skill should exist, and there should be a filter of easy, medium, hard, and
 * advanced". Every count here is checked against the rows of the local copy.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { libraryOf, restoreLibrary } from "./library-state";
import { forgetFlags } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());

const LEVELS = ["Easy", "Medium", "Hard", "Advance"];

const counts = () => sql<{ code: string; difficulty: string; n: number }[]>`
  select skill_set_code as code, difficulty, count(*)::int as n from sheet_template w
  where source = 'library' and retired_at is null
    and exists (select 1 from skill s where s.code = w.skill_set_code and exists (select 1 from child_now k where k.tenant_id = s.tenant_id and k.active and skill_taught_in(s.tenant_id, s.code, k.section)))
  group by 1, 2`;

test("every skill shows its worksheets at each level, at least ten, and the filter shows only that level", async ({ page }) => {
  // one skill page after another: 49 taught skills since the geometry and G1 banks (ADRs 0244, 0245), about 1-3 s each
  // on a small runner, so the sum passes the 30 s default; the pages are not slow, the sum is (as s2 "every kind of link on the Curriculum opens")
  test.setTimeout(240_000);
  const rows = await counts();
  const skills = [...new Set(rows.map((r) => r.code))];
  const [{ n: all }] = await sql<{ n: number }[]>`select count(*)::int as n from skill s where exists (select 1 from child_now k where k.tenant_id = s.tenant_id and k.active and skill_taught_in(s.tenant_id, s.code, k.section))`;
  expect(skills).toHaveLength(all); // 21 since step 8h: every skill has worksheets
  for (const code of skills) {
    await page.goto(`/setup/skill-sets/${code}#worksheets`);
    const filters = page.getByLabel("Show worksheets for");
    const [{ levels }] = await sql<{ levels: string[] }[]>`select array(select jsonb_object_keys(difficulty)) as levels from skill where code = ${code}`;
    for (const d of LEVELS.filter((l) => levels.includes(l))) {
      const n = rows.find((r) => r.code === code && r.difficulty === d)?.n ?? 0;
      expect(n, `${code} ${d}`).toBeGreaterThanOrEqual(10);
      await expect(filters.getByRole("link", { name: `${d} · ${n}`, exact: true })).toBeVisible();
    }
  }
  const hard = rows.find((r) => r.code === "ADD.2D2D" && r.difficulty === "Hard")!.n;
  await page.goto("/setup/skill-sets/ADD.2D2D#worksheets");
  await page.getByLabel("Show worksheets for").getByRole("link", { name: `Hard · ${hard}` }).click();
  // every level has as many worksheets, so the count alone would pass on the page before the click
  await expect(page).toHaveURL(/level=Hard/);
  const list = page.getByRole("table", { name: "Worksheets for this skill" }).locator("tbody tr");
  await expect(list).toHaveCount(Math.min(hard, 5)); // the page shows five until "Show all"
  for (const cell of await list.locator("td:nth-child(2)").allInnerTexts()) expect(cell).toBe("Hard");
});

// The old Worksheets list is gone (its library total went with it); a skill's worksheets are listed on the skill's page.
test("a skill's worksheets at a level are exactly what the database holds", async ({ page }) => {
  const [{ n }] = await sql<{ n: number }[]>`
    select count(*)::int as n from sheet_template t
    where t.source = 'library' and t.retired_at is null and t.skill_set_code = 'SUB.1D1D' and t.difficulty = 'Medium'`;
  await page.goto("/setup/skill-sets/SUB.1D1D#worksheets");
  await page.getByLabel("Show worksheets for").getByRole("link", { name: `Medium · ${n}`, exact: true }).click();
  await expect(page).toHaveURL(/level=Medium/);
  await expect(page.getByRole("table", { name: "Worksheets for this skill" }).locator("tbody tr")).toHaveCount(Math.min(n, 5)); // five until "Show all"
});

test("a worksheet shows its twelve questions with their answers, and prints", async ({ page }) => {
  await page.goto("/worksheets/R22-H03");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("2-digit + 2-digit · Hard · sheet 3");
  await expect(page.getByText("Worksheet R22-H03.")).toBeVisible();
  const rows = page.getByRole("table", { name: "Questions and answers" }).locator("tbody tr");
  await expect(rows).toHaveCount(12);
  const first = await rows.first().getByRole("link").getAttribute("href");
  expect(first).toMatch(/^\/setup\/question-bank\//);
  // Printed for children, each copy its own code — never a pile of copies no row says are whose.
  await expect(page.getByRole("button", { name: "Print for the children ticked (PDF)" })).toBeVisible();
  const pdf = await page.request.get("/api/worksheet/R22-H03");
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");
});

// The question's screen names its worksheets in words (its About tab), not as links: each is opened by its own address.
test("a question names the worksheets it is on, and each opens", async ({ page }) => {
  const [q] = await sql<{ item_key: string; code: string }[]>`
    select i.item_key, t.code from item i join sheet_template t on i.id = any(t.item_ids)
    where t.source = 'library' and t.retired_at is null order by t.code, i.item_key limit 1`;
  await page.goto(`/setup/question-bank/${q.item_key}`);
  await page.getByRole("tab", { name: "About" }).click();
  await expect(page.locator("[data-tab-body=about]")).toContainText(q.code);
  await page.goto(`/worksheets/${q.code}`);
  await expect(page.getByText(`Worksheet ${q.code}.`)).toBeVisible();
  await expect(page.locator(`a[href="/setup/question-bank/${q.item_key}"]`)).toBeVisible();
});

test("removing a question from its page retires the worksheet it was on and a new one carries the rest", async ({ page }) => {
  const [q] = await sql<{ id: string; item_key: string; code: string }[]>`
    select i.id, i.item_key, t.code from item i join sheet_template t on i.id = any(t.item_ids)
    where t.source = 'library' and t.retired_at is null and t.skill_set_code = 'ADD.3D3D' and t.difficulty = 'Medium'
    order by i.item_key limit 1`;
  const worksheets = await libraryOf(sql, "ADD.3D3D", "Medium");
  try {
    await page.goto(`/setup/question-bank/${q.item_key}?tab=change`); // Remove is on the question panel's Change tab
    await page.getByLabel("Reason for removal (required)").fill("end-to-end test: removed and put back");
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    // The page stays at the same address, so wait on what the removal does, not on a navigation.
    await expect
      .poll(async () => (await sql`select retired_at is not null as r from sheet_template where code = ${q.code}`)[0].r, {
        timeout: 15_000,
      })
      .toBe(true);
    const holding = await sql`
      select 1 from sheet_template where source = 'library' and retired_at is null and ${q.id}::uuid = any(item_ids)`;
    expect(holding).toHaveLength(0);
    await page.goto(`/worksheets/${q.code}`);
    await expect(page.getByRole("status")).toContainText("Retired on");
  } finally {
    // Back exactly as it was: the question in the bank, its worksheets as they were, the new one gone.
    await restoreLibrary(sql, "ADD.3D3D", "Medium", worksheets);
    await forgetFlags(sql, "end-to-end test%", q.id);
    await sql`update item set status = 'active' where id = ${q.id}`;
  }
});

test("a skill's worksheets and a worksheet fit a phone", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 860 });
  for (const path of ["/worksheets/R22-H03", "/setup/skill-sets/ADD.2D2D?level=Easy"]) {
    await page.goto(path, { waitUntil: "networkidle" });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, path).toBeLessThanOrEqual(1);
  }
});
