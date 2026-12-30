/**
 * U75 (UI-4b, PR 1) — what the old Assessments page did that the new list now does, carried across with the same assertions
 * (the old spec names are in docs/notes/UI-4b.md): the By topic view (asm2-by-topic) and a name an educator gives an assessment (u63),
 * from its row in the table and from the assessment's own screen. A class of the test's own: twelve class assessments on one
 * Addition & subtraction skill, a different week each, and two on Multiplication, so a topic has more than a page of rows and
 * another topic's rows can be told apart.
 */
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { assessmentHref } from "../lib/assessment-ui";
import { aClass } from "./rows";

test.use({ viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SECTION = "U75-CLASS";
const RUN = randomBytes(2).toString("hex").toUpperCase();
const WEEKS = Array.from({ length: 12 }, (_, i) => `2025-W${String(10 + i).padStart(2, "0")}`);
const MUL_WEEKS = ["2025-W30", "2025-W31"];
let addSkill = "";
let addName = "";
let set = "";
const keyOf = (week: string, skill = set) => ["assessment", SECTION, week, skill].join("~");

test.beforeAll(async () => {
  const kids = await aClass(sql, SECTION, "G2", ["Asha"]);
  const [{ tenant }] = await sql<{ tenant: string }[]>`select tenant_id as tenant from child_now where id = ${kids.Asha}`;
  const sheet = async (topic: string) => {
    const [w] = await sql<{ id: string; skill: string }[]>`
      select t.id, t.skill_set_code as skill from sheet_template t join skill s on s.tenant_id = t.tenant_id and s.code = t.skill_set_code
      where t.source = 'library' and t.retired_at is null and s.topic_code = ${topic} and t.band = 'G2'
      order by t.skill_set_code, t.difficulty, t.code limit 1`;
    return w;
  };
  const add = await sheet("ADDSUB");
  const mul = await sheet("MUL");
  if (!add || !mul) throw new Error("needs a Grade 2 library worksheet on Addition & subtraction and one on Multiplication");
  addSkill = add.skill;
  set = add.skill;
  [{ name: addName }] = await sql<{ name: string }[]>`select name from skill where code = ${addSkill}`;
  await sql`update sheet_instance set print_status = 'void' where section = ${SECTION} and qr_code not like ${`CS${RUN}%`}`;
  // a name an earlier run gave stays in the history log (rule 4); a last row with an empty name gives the built name back
  await sql`
    insert into change_log (tenant_id, table_name, row_id, op, after, origin)
    select tenant_id, 'assessment', row_id, 'name', '{"name": ""}'::jsonb, 'u75' from (
      select distinct on (row_id) row_id, tenant_id, after ->> 'name' as name from change_log
      where table_name = 'assessment' and op = 'name' and row_id like ${`assessment~${SECTION}~%`} order by row_id, at desc, id desc) x
    where name <> ''`;
  const paper = (qr: string, template: string, week: string) => sql`
    insert into sheet_instance (tenant_id, qr_code, sheet_template_id, child_id, week, section, kind, print_status, approved_by, approved_at, printed_at)
    values (${tenant}, ${qr}, ${template}, ${kids.Asha}, to_date(${week}, 'IYYY-"W"IW'), ${SECTION}, 'assessment', 'printed', 'u75', now(), now())`;
  for (const [i, w] of WEEKS.entries()) await paper(`CS${RUN}A${i.toString(16).toUpperCase()}`, add.id, w);
  for (const [i, w] of MUL_WEEKS.entries()) await paper(`CS${RUN}B${i}`, mul.id, w);
});
test.afterAll(async () => {
  // put away as a paper made in error is, so no later spec finds twelve more assessments on a page
  await sql`update sheet_instance set print_status = 'void' where section = ${SECTION} and print_status <> 'void'`;
  await sql.end();
});

const LIST = `/children/assessments?class=${SECTION}`;
const table = (page: Page) => page.getByRole("table", { name: "Every assessment" });
const topics = (page: Page) => page.getByRole("group", { name: "Topic" });
const rowsOf = (page: Page) => table(page).locator("tr[data-assessment]");

// ADR 0213 batch B2 (Nimish, 10 Dec 2026: "grade > topic > paper"), then on live ("never ending tables", "multiple tables stacked"):
// a topic is a filter tag with its count over the one flat table, never a group inside it.
test("each topic is a tag with its count, and choosing it keeps only its papers, newest first, ten at most", async ({ page }) => {
  await page.goto(LIST);
  await expect(page.getByRole("tablist", { name: "View" })).toHaveCount(0); // no Board / Table / By topic switch any more
  await expect(table(page).locator("tr[data-fold]")).toHaveCount(0);
  await expect(topics(page).locator('[data-seg="ADDSUB"]')).toHaveText(/^Addition & subtraction\s*12$/);
  await expect(topics(page).locator('[data-seg="MUL"]')).toHaveText(/^Multiplication\s*2$/);
  await topics(page).locator('[data-seg="ADDSUB"]').click();
  await expect(page).toHaveURL(/topic=ADDSUB/);
  await expect(rowsOf(page)).toHaveCount(10);
  await expect(page.locator("[data-hidden-rows]")).toHaveAttribute("data-hidden-rows", "2");
  // a paper reads as its topic (ADR 0249); its skills are the column beside it
  for (const name of await rowsOf(page).locator("a[data-assessment-row]").allInnerTexts()) expect(name).toBe("Addition & subtraction");
  for (const skills of await rowsOf(page).locator('td[data-label="Skills"]').allInnerTexts()) expect(skills).toContain(addName);
  expect(await rowsOf(page).first().getAttribute("data-assessment")).toContain(`~${WEEKS[11]}~`);
  await expect(page.getByText(/Page \d+ of \d+/)).toHaveCount(0);
  await topics(page).locator('[data-seg="MUL"]').click();
  await expect(rowsOf(page)).toHaveCount(2);
  await expect(page.locator("[data-filterbar]")).toContainText("Class");
});

test("a stage tag and a class narrow the table, every one of the four stages is offered, and a stage with nothing in it says so", async ({ page }) => {
  await page.goto(LIST);
  const stages = page.getByRole("group", { name: "Stage" });
  await expect(stages.locator('[data-seg="upload"]')).toHaveText(/^Upload\s*14$/);
  await stages.locator('[data-seg="upload"]').click();
  await expect(page).toHaveURL(/status=upload/);
  await expect(rowsOf(page)).toHaveCount(10);
  await expect(page.locator("[data-hidden-rows]")).toHaveAttribute("data-hidden-rows", "4");
  // the four stages are always offered, in the order a paper goes (ADR 0249): an empty one says 0
  await expect(stages.locator('[data-seg="check"]')).toHaveText(/^Check(\s*0)?$/);
  await page.goto(`${LIST}&status=check`);
  await expect(table(page)).toHaveCount(0);
  await expect(page.getByText(/is at Check|Nothing matches/)).toBeVisible();
  await expect(page.locator("[data-filterbar] select[name=class]")).toHaveValue(SECTION);
});

test("the assessment's own screen takes the name as its title, and a new name replaces it", async ({ page }) => {
  const key = keyOf(WEEKS[2]);
  await page.goto(assessmentHref(key));
  await expect(page.locator("h1")).toContainText(addName);
  const names = [`Week 12 addition ${Date.now()}`, `Week 12 addition, again ${Date.now()}`];
  for (const name of names) {
    await page.getByText("Rename", { exact: true }).click();
    await page.getByLabel("Name this assessment").fill(name);
    await page.getByRole("button", { name: "Save the name" }).click();
    await expect(page.locator("h1")).toHaveText(name);
  }
  // the list's row says the name too (an educator's name is the row's own words, ADR 0213 B2)
  await page.goto(`${LIST}&week=${WEEKS[2]}`);
  await expect(page.locator(`a[data-assessment-row][href="${assessmentHref(key)}"]`)).toHaveText(names[1]);
  const rows = await sql<{ name: string }[]>`select after ->> 'name' as name from change_log
    where table_name = 'assessment' and op = 'name' and row_id = ${key} order by at, id`;
  expect(rows.map((x) => x.name).slice(-2)).toEqual(names);
  // an empty name changes nothing
  await page.goto(assessmentHref(key));
  await page.getByText("Rename", { exact: true }).click();
  await page.getByLabel("Name this assessment").fill("   ");
  await page.getByRole("button", { name: "Save the name" }).click();
  await expect(page.locator("h1")).toHaveText(names[1]);
});

test("a Reading view says how the reader is doing and lists the files read lately, and a file can be read again (u10, u51)", async ({ page }) => {
  const FILE = `U75 scan ${Date.now()}.pdf`;
  const [t] = await sql<{ id: string }[]>`select id from tenant limit 1`;
  await sql`insert into flow_run (tenant_id, flow, trigger, status, finished_at, result)
    values (${t.id}, 'read-scan', ${`e2e@cornerstone.test: ${FILE}`}, 'ok', now(), ${sql.json({ pages: 2, file: FILE, copies: [] })})`;
  try {
    // the files read lately are reached from Upload papers (ADR 0249)
    await page.goto("/children/assessments/upload");
    await page.getByRole("link", { name: "Files read lately" }).click();
    await expect(page).toHaveURL(/view=reading/);
    // the reader's record is the school's, never one person's: it names no child and no educator
    await expect(page.getByRole("heading", { name: "How the reader is doing" })).toBeVisible();
    const run = page.getByRole("table", { name: "Scans read last" }).getByRole("row").filter({ hasText: FILE }).first();
    await expect(run).toBeVisible();
    await run.getByRole("button", { name: "Read again" }).click();
    await expect(page).toHaveURL(/read=refused/);
    await expect(page.getByText("is no longer kept by the engine: send the scan again")).toBeVisible();
  } finally {
    await sql`delete from flow_run where flow = 'read-scan' and trigger like ${`%${FILE}`}`;
  }
});
