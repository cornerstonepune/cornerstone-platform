/**
 * U42 — Curriculum and the question bank open on the educator's grade (goals/ux6-curriculum-for-the-educator.yaml; the
 * worksheet library's own page is retired, each skill's worksheets now on its skill set's page). Nimish, 2026-10-15:
 * "Most of the pages just have a long list for no reason. All these things should be expandable and collapsible. They should have the right set of columns which are important. It should be
 * teacher-specific."
 *
 * Two Grade 2 classes of the test's own, made once and kept (evidence is append-only): Asha in the educator's class and
 * Kavi in the other, each with checked answers on the same Grade 2 skill. The educator teaches the first only.
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import postgres from "postgres";
import { aClass, aPerson, forgetPerson } from "./rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const MINE = "U42-MINE";
const OTHER = "U42-OTHER";
const EDUCATOR = { email: "u42-educator@cornerstone.test", name: "U42 Educator", role: "educator", classes: [MINE] };
const PASSWORD = "u42-a-long-test-password";
// the class's grade, and a skill of it the test's children answered
let grade = { code: "", name: "" };
let skill = { code: "", rung: "" };

test.beforeAll(async () => {
  const mine = await aClass(sql, MINE, "G2", ["Asha"]);
  const other = await aClass(sql, OTHER, "G2", ["Kavi"]);
  [grade] = await sql<{ code: string; name: string }[]>`
    select g.code, g.name from grade g join child_now c on c.tenant_id = g.tenant_id and g.code = class_band(c.tenant_id, c.section)
    where c.id = ${mine.Asha}`;
  [skill] = await sql<{ code: string; rung: string }[]>`
    select s.registry_codes[1] as code, s.rung_code as rung from skill s
    where s.grade = ${grade.code} and cardinality(s.registry_codes) > 0 order by s.ladder_order limit 1`;
  const [{ tenant }] = await sql<{ tenant: string }[]>`select tenant_id as tenant from child_now where id = ${mine.Asha}`;
  for (const id of [mine.Asha, other.Kavi]) {
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from evidence_event where child_id = ${id}`;
    if (n) continue;
    for (const right of [true, true, false]) {
      await sql`
        insert into evidence_event (tenant_id, child_id, skill_code, rung_code, correct, misconception_codes, channel,
                                    observed_at, confirmed_by)
        values (${tenant}, ${id}, ${skill.code}, ${skill.rung}, ${right}, '{}', 'item', now(), 'e2e')`;
    }
    await sql`select rebuild_child_skill_state(${id}::uuid)`;
  }
  await aPerson(sql, { ...EDUCATOR, password: PASSWORD });
});
test.afterAll(async () => {
  await forgetPerson(sql, EDUCATOR.email);
  await sql.end();
});

async function asEducator(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("School email").fill(EDUCATOR.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).toHaveURL(/\/my-day$/);
  return page;
}

const curriculum = (page: Page) => page.getByRole("table", { name: "The curriculum, grade by grade" });
const number = (s: string) => Number(s.replace(/[^\d]/g, "") || 0);

/** The questions of the educator's own grade: generated, active, at a level whose row's grade is the class's, of every skill (taught is a
 *  log, never a gate in the bank: Nimish, 17 Dec 2026). */
async function gradeQuestions(): Promise<number> {
  const [{ n }] = await sql<{ n: number }[]>`
    select count(*)::int as n from item i
    join skill_level l on l.tenant_id = i.tenant_id and l.skill_code = i.skill_set_code and l.difficulty = i.difficulty
    join difficulty d on d.code = i.difficulty
    where i.source = 'generated' and i.status = 'active' and l.grade = ${grade.code}`;
  return n;
}

test("Curriculum opens on the educator's grade, every other grade closed", async ({ browser }) => {
  const page = await asEducator(browser);
  await page.goto("/setup/curriculum/skills?details=1");
  const rows = curriculum(page).locator('tbody tr[data-depth="0"]');
  await expect(rows.first()).toBeVisible();
  for (const row of await rows.all()) {
    const id = await row.getAttribute("data-row");
    await expect(row.getByRole("button"), `${id} is ${id === grade.code ? "open" : "closed"}`).toHaveAttribute(
      "aria-expanded",
      String(id === grade.code),
    );
  }
  // its topics show; no other grade's do
  await expect(curriculum(page).locator(`tbody tr[data-depth="2"][data-row^="${grade.code}/"]`).first()).toBeVisible();
  const topics = await curriculum(page).locator('tbody tr[data-depth="2"]').evaluateAll((trs) => trs.map((t) => t.getAttribute("data-row")));
  expect(topics.every((id) => id?.startsWith(`${grade.code}/`)), topics.join(", ")).toBe(true);
  await page.context().close();
});

test("Curriculum counts the children assessed in the educator's own class", async ({ browser, page }) => {
  const children = (p: Page) => curriculum(p).locator(`tbody tr[data-row="${grade.code}"] td`).nth(-2);
  const educator = await asEducator(browser);
  await educator.goto("/setup/curriculum/skills?details=1");
  await expect(children(educator), "Asha alone: Kavi is in another class").toHaveText("1");
  await educator.context().close();
  // the coordinator's count is every class's
  await page.goto("/setup/curriculum/skills?details=1");
  expect(number(await children(page).innerText())).toBeGreaterThanOrEqual(2);
});

test("the question bank opens on the educator's grade, every grade one tap away", async ({ browser }) => {
  const page = await asEducator(browser);
  await page.goto("/library");
  const questions = page.getByRole("region", { name: "Questions" });
  const n = await gradeQuestions();
  expect(n).toBeGreaterThan(0);
  await expect(questions.locator(".fact").first()).toHaveText(`${n.toLocaleString("en-IN")} questions`);
  await expect(questions.getByRole("heading", { level: 2 })).toContainText(grade.name);
  // a skill opens its questions, every one at a level of the class's grade (17 Dec 2026: the table is the skills until one is chosen)
  await questions.getByRole("table", { name: "Questions by skill and level" }).locator("tbody tr td:nth-child(4) a").first().click();
  await expect(page).toHaveURL(/[?&]set=/);
  const listed = questions.getByRole("table", { name: "The questions" });
  await expect(listed.locator("tbody tr").first()).toBeVisible(); // the list streams in after the click
  const keys = await listed.locator("tbody tr td:first-child a").evaluateAll((as) => as.map((a) => a.getAttribute("href")!.replace("/setup/question-bank/", "")));
  expect(keys.length).toBeGreaterThan(0);
  const off = await sql<{ item_key: string }[]>`
    select i.item_key from item i
    join skill_level l on l.tenant_id = i.tenant_id and l.skill_code = i.skill_set_code and l.difficulty = i.difficulty
    where i.item_key = any(${keys}) and l.grade <> ${grade.code}`;
  expect(off.map((r) => r.item_key), "a question of another grade").toEqual([]);
  await questions.getByRole("combobox", { name: /Grade/ }).selectOption("all");
  await expect(page).toHaveURL(/grade=all/);
  await expect(questions.getByRole("heading", { level: 2 })).not.toContainText(grade.name);
  await page.context().close();
});

test("the bank's skills table is the educator's grade, beside every grade's for the coordinator", async ({ browser, page }) => {
  const { order } = { order: (await sql<{ code: string }[]>`select code from difficulty order by ord`).map((d) => d.code) };
  const educator = await asEducator(browser);
  // until a skill is chosen the bank is its skills, each level counted, of the educator's own grade (Nimish, 17 Dec 2026)
  await educator.goto("/library");
  const mine = educator.getByRole("table", { name: "Questions by skill and level" });
  await expect(mine.locator("thead th")).toHaveText(["Grade", "Subject", "Topic", "Skill", ...order]);
  expect(new Set(await mine.locator("tbody tr td:first-child").allInnerTexts())).toEqual(new Set([grade.name]));
  // its counts add up to the grade's questions
  const counts = await mine.locator("tbody tr").evaluateAll((trs) => trs.flatMap((tr) => [...tr.querySelectorAll("td.num")].map((td) => td.textContent ?? "")));
  expect(counts.reduce((a, c) => a + number(c), 0)).toBe(await gradeQuestions());
  await educator.context().close();
  // the coordinator sees every grade, each level, and the bank by skill and level one link away
  await page.goto("/library?grade=all");
  const every = page.getByRole("table", { name: "Questions by skill and level" });
  await expect(every.locator("thead th")).toHaveText(["Grade", "Subject", "Topic", "Skill", ...order]);
  expect(new Set(await every.locator("tbody tr td:first-child").allInnerTexts()).size).toBeGreaterThan(1);
  await expect(page.getByRole("link", { name: "The bank by skill and level" })).toHaveAttribute("href", "/setup/question-bank");
});
