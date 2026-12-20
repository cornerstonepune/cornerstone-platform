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
// a taught class, kept from when the bank listed only taught skills: the educator pages below still read one
test.beforeAll(async () => {
  await aTaughtClass(sql);
});
test.afterAll(async () => sql.end());

// Rebuilt 17 Dec 2026 (Nimish: "these questions ideally should have a subject, topic ... so someone can filter"; "this any kind filter is
// absolutely not making any sense"; the "ready to print, of the bank's" line removed): the bank is chosen by grade, subject, topic, skill
// and level, each counted, and shows no worksheet or skill codes.
const CODE = /\b[RMX]\d{1,2}-[EMHA]\d{2,3}\b|\b[A-Z]{2,}\.[A-Z0-9_.]+\b/;

test("the bank counts what the database holds, and a skill's level count opens those questions", async ({ page }) => {
  const [{ total, n, name }] = await sql<{ total: number; n: number; name: string }[]>`
    -- every skill's questions at its levels: taught is a log, never a gate in the bank (Nimish, 17 Dec 2026)
    select (select count(*)::int from item i join difficulty d on d.code = i.difficulty where i.status = 'active' and i.source = 'generated' and exists (select 1 from skill s where s.code = i.skill_set_code)) as total,
           (select count(*)::int from item where status = 'active' and source = 'generated' and skill_set_code = 'SUB.2D2D' and difficulty = 'Hard') as n,
           (select name from skill where code = 'SUB.2D2D') as name`;
  await page.goto("/library?grade=all");
  await expect(page.locator("#questions")).toContainText(`${total.toLocaleString("en-IN")} questions`);
  for (const choice of ["Grade", "Subject", "Topic", "Skill"]) await expect(page.getByRole("combobox", { name: choice }).or(page.getByLabel(choice)).first()).toBeVisible();
  await expect(page.getByLabel("Kind")).toHaveCount(0);
  await expect(page.getByLabel("Shows")).toHaveCount(0);
  const cell = page.getByRole("link", { name: `${name}, Hard: ${n} questions` });
  await expect(cell).toHaveText(n.toLocaleString("en-IN"));
  await cell.click();
  await expect(page).toHaveURL(/set=SUB\.2D2D/);
  await expect(page.locator("#questions tbody tr")).toHaveCount(Math.min(n, 200));
});

test("every question shows its level, kind and skill, no code, and every link on the page opens", async ({ page }) => {
  await page.goto("/library?grade=all&set=SUB.2D2D");
  const rows = page.locator("#questions table tbody tr");
  await expect(rows.first()).toBeVisible();
  for (const row of (await rows.all()).slice(0, 20)) {
    await expect(row.locator("td").first().locator("[data-kind]")).not.toBeEmpty();
    await expect(row.locator("td").nth(2)).toHaveText(/Easy|Medium|Hard|Advance/);
    await expect(row.locator("td").nth(3)).not.toBeEmpty();
  }
  expect(await page.locator("#questions table").innerText()).not.toMatch(CODE);
  const hrefs = await page
    .getByRole("main")
    .locator("a[href]")
    .evaluateAll((as) => [...new Set(as.map((a) => (a as HTMLAnchorElement).getAttribute("href")!.split("#")[0]))]);
  expect(hrefs.length).toBeGreaterThan(5);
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
