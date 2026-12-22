/**
 * U17 — Curriculum (goals/ui3-curriculum.yaml). Nimish, 2026-10-11: "When I go to the curriculum, it has grade-wise,
 * topic-wise descriptions, and people can open and look at the skills and the whole mapping of the curriculum. If there
 * are edits, some changes, tagging, etc., or definitions that need to be changed, one can do that." A skill's page in
 * five parts; a skill approved on its own; a topic switched on once the person has read what it does. Every change is put
 * back after. (The engine's questions are answered on Curriculum now, tests/u74-setup-content.spec.ts; the old Questions
 * to answer page and the Worksheets list went with their own tests.)
 */
import { expect, test } from "@playwright/test";
import { litSection, menu } from "./menu";
import postgres from "postgres";
import { TEST_STAFF } from "./global-setup";
import { aClass, aTaughtClass } from "./rows";
import { panel, workAt } from "./today-work";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const CLASS = "U17-CLASS";
const CODE = /\bM_[A-Z0-9_]+\b/;

test.afterAll(async () => {
  await sql.end();
});

test("a skill's page is in five parts, its worksheets one level at a time, and no code on it", { tag: "@core" }, async ({ page }) => {
  // a worksheet is listed once its skill is taught in some class: this test has the class, not whatever ran before it in a shard
  await aTaughtClass(sql);
  await page.goto("/setup/skill-sets/ADD.2D2D");
  const parts = page.getByRole("navigation", { name: "Parts of this skill" });
  await expect(parts.getByRole("link")).toHaveText(["What it means", "Levels", "Mistakes", "Questions", "Worksheets"]);
  await expect(parts.getByRole("link", { name: "Questions" })).toHaveAttribute("href", /^\/library\?set=ADD\.2D2D/);
  for (const [part, id] of [["Levels", "levels"], ["Mistakes", "mistakes"], ["Worksheets", "worksheets"]]) {
    await expect(parts.getByRole("link", { name: part })).toHaveAttribute("href", `#${id}`);
    await expect(page.locator(`#${id}`)).toBeVisible();
  }

  // the worksheets of one level at a time, the first, each named by its level and number
  const sheets = page.getByRole("table", { name: "Worksheets for this skill" });
  const levels = await sheets.locator("tbody tr td:nth-child(2)").allInnerTexts();
  expect(levels.length).toBeGreaterThan(0);
  expect(new Set(levels).size, "one level at a time").toBe(1);
  await expect(sheets.locator("tbody tr").first().locator("td").first()).toHaveText(/^(Easy|Medium|Hard|Advance) · sheet \d+/);
  expect(await page.getByRole("main").innerText(), "a mistake's code on the page").not.toMatch(CODE);
});

test("a skill is approved on its own, from skills grouped by grade", async ({ page }) => {
  const codes = ["ADD.2D2D", "SUB.2D2D"];
  const before = await sql<{ code: string; name: string; status: string; ratified_by: string | null; version: number }[]>`
    select code, name, status, ratified_by, version from skill where code = any(${codes}) order by code`;
  try {
    await sql`update skill set status = 'draft', ratified_by = null where code = any(${codes})`;
    await page.goto("/setup/curriculum?approve=1");
    // the grades are a choice at the top, each skill a row of the table (goals/ui6a-approve-filtered.yaml); the table is
    // ten rows a page, so the two skills are found under their grade and topic
    await expect(page.locator("[data-filterbar] select[name=grade] option").filter({ hasText: /^Grade 2/ })).toHaveCount(1);
    // the skill is opened on the right and approved there, one at a time (page charter Part C)
    await page.goto("/setup/curriculum?approve=1&grade=G2&topic=ADDSUB&open=skill:ADD.2D2D");
    await page.locator("[data-block=DetailPanel] [data-approve]").click();
    // the page was at this address before the click: wait for what the approval itself brings back, the next skill open
    await expect(page).toHaveURL(/\/setup\/curriculum\?approve=1&grade=G2&topic=ADDSUB&open=skill%3ASUB\.2D2D&approved=1$/);
    await expect(page.locator('tr[data-row="ADD.2D2D"]')).toHaveCount(0); // approved: it waits no more
    const after = await sql<{ code: string; status: string; ratified_by: string | null }[]>`
      select code, status, ratified_by from skill where code = any(${codes}) order by code`;
    expect(after).toEqual([
      { code: "ADD.2D2D", status: "ratified", ratified_by: TEST_STAFF.name },
      { code: "SUB.2D2D", status: "draft", ratified_by: null },
    ]);

    // a skill changed by someone else after the page was opened is not approved, and the page says so
    await sql`update skill set version = version + 1 where code = 'SUB.2D2D'`;
    await expect(page.locator("[data-block=DetailPanel]")).toHaveAttribute("data-open", "skill:SUB.2D2D");
    await page.locator("[data-block=DetailPanel] [data-approve]").click();
    await expect(page.getByRole("status").filter({ hasText: "Nothing was approved" })).toBeVisible();
    const [still] = await sql<{ status: string }[]>`select status from skill where code = 'SUB.2D2D'`;
    expect(still.status).toBe("draft");
  } finally {
    for (const s of before) {
      await sql`update skill set status = ${s.status}, ratified_by = ${s.ratified_by}, version = ${s.version} where code = ${s.code}`;
    }
  }
});

test("a topic is marked taught from its row on What needs doing, in the person's name, for one class", async ({ page }) => {
  // said of one class, the test's own (goals/f1f-taught-per-class.yaml); one click on the topic's own row, undone from a fold
  await aClass(sql, CLASS, "G3", ["Ojas", "Pari"]);
  const [topic] = await sql<{ name: string; taught: boolean }[]>`select name, taught_in(tenant_id, code, null) as taught from topic where code = 'DIV'`;
  expect(topic.taught, "division waits for an educator's word").toBe(false);
  try {
    await page.goto(workAt("taught", `&subject=NUM&class=${CLASS}`));
    const row = panel(page).locator(`tr[data-kind=taught][data-shows="${topic.name}"]`);
    // skills are approved in Setup: nothing on this row approves one
    await expect(row.getByRole("button", { name: /approve/i })).toHaveCount(0);
    if (await row.getByLabel(`Class taught ${topic.name}`).count()) await row.getByLabel(`Class taught ${topic.name}`).selectOption(CLASS);
    await row.getByRole("button", { name: "Mark as taught" }).click();
    await expect(page.getByRole("main")).toContainText(`${topic.name} is taught in ${CLASS} now`);
    const [now] = await sql<{ taught: boolean }[]>`select bool_and(taught) as taught from (select sc.tenant_id, sc.label as section, w.key as skill_set_code, (w.value ->> 'taught')::boolean as taught, w.value ->> 'by' as taught_by from school_class sc cross join jsonb_each(sc.taught) w) class_skill where section = ${CLASS} and skill_set_code in (select code from skill where topic_code = 'DIV')`;
    expect(now.taught).toBe(true);
  } finally {
    await sql`update school_class set taught = '{}' where label = ${CLASS}`;
  }
});

test("the question bank finds a question by its words, within the choices made", async ({ page }) => {
  // the bank's questions: generated and live, of every skill (taught is a log, never a gate: Nimish, 17 Dec 2026)
  const bank = sql`i.source = 'generated' and i.status = 'active'`;
  const [{ stem }] = await sql<{ stem: string }[]>`
    select i.stem from item i where ${bank} and i.stem ~ '[A-Za-z]{6,}' order by i.item_key limit 1`;
  const word = stem.match(/[A-Za-z]{6,}/)![0].toLowerCase();
  const [{ total }] = await sql<{ total: number }[]>`
    select count(*)::int as total from item i where ${bank} and (i.stem ilike ${`%${word}%`} or i.spec ->> 'text' ilike ${`%${word}%`})`;
  expect(total).toBeGreaterThan(0);

  await page.goto("/library");
  // the words are the search of the one filter row over the questions (P6); Enter looks
  const found = page.getByRole("region", { name: "Questions", exact: true });
  const box = found.getByRole("search").getByRole("searchbox", { name: "Words or numbers in the question" });
  await box.fill(word.toUpperCase());
  await box.press("Enter");
  await expect(found.locator(".fact").first()).toHaveText(`${total.toLocaleString("en-IN")} questions`);
  const cells = await found.getByRole("table").locator("tbody tr td:first-child").allInnerTexts();
  expect(cells.length).toBe(Math.min(total, 200)); // the newest 200 of a choice (17 Dec 2026: no pages of eight)
  for (const c of cells) expect(c.toLowerCase()).toContain(word);

  // a level chosen keeps the words; clearing the choices clears them too
  await found.getByRole("group", { name: "Level" }).locator("[data-seg=Easy]").click(); // a tag carries its count in its name ("Easy 7,952")
  await expect(page).toHaveURL(new RegExp(`find=${word.toUpperCase()}.*difficulty=Easy|difficulty=Easy.*find=${word.toUpperCase()}`));
  await found.getByRole("link", { name: "Clear", exact: true }).click();
  await expect(page.getByRole("searchbox", { name: "Words or numbers in the question" })).toHaveValue("");

  // what is typed is looked for as it is: a % finds only questions with a % in them
  const [{ pct }] = await sql<{ pct: number }[]>`
    select count(*)::int as pct from item i where ${bank} and (strpos(i.stem, '%') > 0 or strpos(coalesce(i.spec ->> 'text', ''), '%') > 0)`;
  await page.getByRole("searchbox", { name: "Words or numbers in the question" }).fill("%");
  await page.getByRole("searchbox", { name: "Words or numbers in the question" }).press("Enter");
  if (pct === 0) await expect(found).toContainText("No questions match");
  else await expect(found).toContainText(`of ${pct.toLocaleString("en-IN")}`);
});

test("every page says the tab it is under, above its title, and the menu marks that tab", async ({ page }) => {
  const pages: [string, string][] = [
    ["/setup/curriculum/skills", "Curriculum"], ["/setup/skill-sets/ADD.2D2D", "Curriculum"], ["/library", "Curriculum"], // the question bank is a tab of Curriculum (ADR 0249)
    ["/worksheets/taxonomy", "Question bank"],
    ["/make", "Home assessments"], // reached from Make an assessment (ADR 0249: Assessments has no tabs)
  ];
  // the tab is a page of a section of the sidebar (lib/menu.ts): the section is lit, and the page in it is marked
  const group: Record<string, string> = { Curriculum: "Curriculum", "Question bank": "Assessments", Assessments: "Assessments", "Home assessments": "Assessments", "Papers to approve": "Assessments" };
  for (const [path, tab] of pages) {
    await page.goto(path);
    // the eyebrow says the tab; where the title already says it, the eyebrow is not drawn (#690: no line that repeats the title)
    // a skill group's page names what it is ("Skill group · Grade 2") and carries the tab in its trail
    // Curriculum's tabs name themselves (#1493): the Skills and levels tab's title is its own name, under the Curriculum section
    const eyebrow = path.startsWith("/setup/skill-sets/") ? "Skill group" : path === "/setup/curriculum/skills" ? "Skills and levels" : path === "/library" ? "Question bank" : tab; // the bank says its own name; the trail above it says Curriculum
    // what the thing is sits on a small line under its name (ADR 0279), so either the title or that line starts with it
    await expect(page.locator("[data-testid=stage], h1").filter({ hasText: new RegExp(`^${eyebrow}\\b`) }).first(), path).toBeVisible();
    await expect(litSection(page), path).toHaveText(group[tab]);
    // the folded rail draws a short caption beside the line's name, so the line is read by its name
    await expect((await menu(page)).locator("[aria-current=page]"), path).toHaveAccessibleName(new RegExp(`^${group[tab]}\\b`));
  }
});
