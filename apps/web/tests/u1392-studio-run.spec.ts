/**
 * U1392 (#1392, ADR 0211) — Curriculum › Studio › one curriculum, /setup/curriculum/studio/[id]: the chain on the left (every step with its
 * count and how much of the machine's work people kept as is), the chosen step on the right with its tabs (Answers, Mappings, Prompt, Fixes
 * and accuracy), read from the engine's `GET /studio/builds/{id}`. Opens for the `curriculum` right (every educator, coordinator, Curriculum
 * lead and owner; Nimish, 2026-12-10) and refuses the office. Shows a step's real outputs: an objective's wording beside the old name
 * educators taught it by. A mapping fix (a framework link removed) and an answer fix (an objective reworded) go through the engine's
 * `POST /studio/fixes`, and the step's "AI kept as is" share drops by each. The spec's build is a subject of its own, so no other spec's rows
 * change its numbers. Checks what a person is shown or refused, never layout.
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { aPerson } from "./rows";
import { sessionFor } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SUBJECT = "U1392";
const FW = "U1392-FW";
const SKILL = "U1392-SET";
const LEAD = { email: "u1392-lead@cornerstone.test", name: "Run Lead", role: "curriculum_lead", classes: [], subjects: [] };
const EDUCATOR = { email: "u1392-educator@cornerstone.test", name: "Run Educator", role: "class_teacher", classes: [], subjects: [] };
const OFFICE = { email: "u1392-office@cornerstone.test", name: "Run Office", role: "office", classes: [], subjects: [] };
const LINK_1 = `U1392-LO-1/${FW}/S1`;
const LINK_2 = `U1392-LO-2/${FW}/S2`;
let tenant = "";
let build = "";
let here = "";

async function as(browser: Browser, email: string) {
  const c = await browser.newContext({ baseURL: "http://localhost:3100" });
  await c.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return { c, page: await c.newPage() };
}

async function forget() {
  // the fix log is a ledger (internal.forbid_change refuses delete); the spec's own fixes go with its build, the ledger's guard off for this
  // one statement inside one transaction, as the owner tidying a test's rows (u167's way; never a migration's)
  await sql.begin(async (tx) => {
    await tx`alter table curriculum_fix disable trigger curriculum_fix_kept`;
    await tx`delete from curriculum_fix where build_id in (select id from curriculum_build where subject_code = ${SUBJECT})`;
    await tx`alter table curriculum_fix enable trigger curriculum_fix_kept`;
  });
  await sql`delete from curriculum_build where subject_code = ${SUBJECT}`;
  await sql`delete from lesson where code like 'U1392-%'`;
  await sql`delete from question_objective where skill_set_code = ${SKILL}`;
  await sql`delete from skill where code = ${SKILL}`;
  await sql`delete from objective_statement where framework_code = ${FW}`;
  await sql`delete from learning_objective where subject_code = ${SUBJECT}`;
  await sql`delete from curriculum_unit where subject_code = ${SUBJECT}`;
  await sql`delete from framework_statement where framework_code = ${FW}`;
  await sql`delete from framework where code = ${FW}`;
  await sql`delete from subject where code = ${SUBJECT}`;
}

test.beforeAll(async () => {
  [{ id: tenant }] = await sql<{ id: string }[]>`select tenant_id as id from subject where code = 'NUM' limit 1`;
  await forget();
  // The spec's build, Grade 2 of a subject of its own: 3 statements, 2 machine objectives (the first taught as "U1392 two-digit add"), each
  // linked by the machine to one statement, both placed in one unit, and one lesson.
  await sql`insert into subject (tenant_id, code, name) values (${tenant}, ${SUBJECT}, 'Run test subject')`;
  await sql`insert into framework (tenant_id, code, name, publisher, kind) values (${tenant}, ${FW}, 'U1392 placeholder framework', 'Placeholder', 'school')`;
  const [band] = await sql<{ level: string | null }[]>`select value -> 'G2' ->> 0 as level from config where tenant_id = ${tenant} and key = 'stmt.band_level'`;
  for (const n of [1, 2, 3])
    await sql`insert into framework_statement (tenant_id, framework_code, code, kind, level_code, text)
      values (${tenant}, ${FW}, ${`S${n}`}, 'learning_objective', ${band?.level ?? "Stage 1"}, ${`Placeholder statement ${n}`})`;
  await sql`insert into curriculum_unit (tenant_id, code, subject_code, grade, ord, title, status, made_by, checked_by)
    values (${tenant}, 'U1392-U1', ${SUBJECT}, 'G2', 1, 'Placeholder unit', 'checked', 'code:units v1', 'checker')`;
  for (const n of [1, 2]) {
    await sql`insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal, source, ord, unit_code, unit_ord)
      values (${tenant}, ${`U1392-LO-${n}`}, 'G2', 'Run test subject', ${SUBJECT}, 'u', ${`Placeholder objective ${n}`}, 's', 'machine', ${n}, 'U1392-U1', ${n})`;
    await sql`insert into objective_statement (tenant_id, lo_code, framework_code, statement_code, relation, source)
      values (${tenant}, ${`U1392-LO-${n}`}, ${FW}, ${`S${n}`}, 'meets', 'machine')`;
  }
  await sql`insert into skill (tenant_id, code, rung_code, name, learning_objective, difficulty, grade, descriptor)
    values (${tenant}, ${SKILL}, 'U1392-R', 'U1392 two-digit add', 'x', '{}', 'G2', 'x')`;
  await sql`insert into question_objective (tenant_id, skill_set_code, template, lo_code, status, made_by)
    values (${tenant}, ${SKILL}, 'tpl', 'U1392-LO-1', 'draft', 'code')`;
  const part = sql.json({ minutes: 4, steps: ["placeholder step"] });
  await sql`insert into lesson (tenant_id, code, unit_code, lo_code, ord, title, outcome, engage_kind, engage, understand, connect, minutes, as_made, status, made_by)
    values (${tenant}, 'U1392-L1', 'U1392-U1', 'U1392-LO-1', 1, 'Placeholder lesson', 'O', 'game', ${part}, ${part}, ${part}, 35, '{}', 'draft', 'skill.lesson v1')`;
  [{ id: build }] = await sql<{ id: string }[]>`insert into curriculum_build (tenant_id, subject_code, grade, source_kind, source_ref)
    values (${tenant}, ${SUBJECT}, 'G2', 'framework', ${FW}) returning id::text as id`;
  here = `/setup/curriculum/studio/${build}`;
  for (const p of [LEAD, EDUCATOR, OFFICE]) await aPerson(sql, p);
});

test.afterAll(async () => {
  await forget().catch(() => undefined);
  await sql.end();
});

test("1. a class educator opens the run: the chain with its counts, step 3's objectives each beside the old name educators taught it by", async ({ browser }) => {
  const { c, page } = await as(browser, EDUCATOR.email);
  await page.goto(here);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Run test subject");
  await expect(page.locator("[data-step]")).toHaveCount(12);
  await expect(page.locator('[data-step="objectives"] [data-count]')).toHaveText("2");
  await expect(page.locator('[data-step="objectives"] [data-kept]')).toHaveText("AI kept as is 100%");
  await page.locator('[data-step="objectives"]').getByRole("link").click();
  const first = page.locator('[data-row="U1392-LO-1"]');
  await expect(first.locator("[data-wording]")).toHaveText("Placeholder objective 1");
  await expect(first.locator("[data-old-name]")).toHaveText("U1392 two-digit add");
  await expect(page.locator('[data-row="U1392-LO-2"] [data-old-name]')).toHaveCount(0);
  await c.close();
});

test("2. the office, which holds no curriculum right, is refused and sees no step", async ({ browser }) => {
  const { c, page } = await as(browser, OFFICE.email);
  await page.goto(here);
  await expect(page.getByRole("heading", { name: "Not yours to open" })).toBeVisible();
  await expect(page.locator("[data-step]")).toHaveCount(0);
  await c.close();
});

test("3. step 6 lists the lessons with how each opens, its minutes and its status", async ({ browser }) => {
  const { c, page } = await as(browser, LEAD.email);
  await page.goto(`${here}?step=lessons`);
  const lesson = page.locator('[data-row="U1392-L1"]');
  await expect(lesson).toContainText("Placeholder lesson");
  await expect(lesson).toContainText("Game");
  await expect(lesson.locator("[data-minutes]")).toHaveText("35");
  await expect(lesson).toContainText("Draft");
  await c.close();
});

test("4. a mapping fix: the lead removes a framework link; it leaves the list, the fix log keeps it and step 4's kept share drops to 50%", async ({ browser }) => {
  const { c, page } = await as(browser, LEAD.email);
  await page.goto(`${here}?step=link&tab=mappings`);
  await expect(page.locator('[data-step="link"] [data-kept]')).toHaveText("AI kept as is 100%");
  const row = page.locator(`[data-row="${LINK_1}"]`);
  await expect(row).toContainText("Placeholder statement 1");
  await expect(row.locator("[data-old-name]")).toHaveText("U1392 two-digit add");
  await row.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.locator(`[data-row="${LINK_1}"]`)).toHaveCount(0);
  await expect(page.locator(`[data-row="${LINK_2}"]`)).toHaveCount(1);
  await expect(page.locator('[data-step="link"] [data-kept]')).toHaveText("AI kept as is 50%");
  await page.getByRole("link", { name: /^Fixes and accuracy/ }).click();
  const fix = page.locator("[data-fix]");
  await expect(fix).toHaveCount(1);
  await expect(fix).toContainText(LEAD.name);
  // the row in words (the objective's wording and the statement's), before and after each in a column of its own
  await expect(fix.locator("[data-row-words]")).toHaveText("Placeholder objective 1 → Placeholder statement 1");
  await expect(fix.locator("[data-before]")).toContainText("S1");
  await expect(fix.locator("[data-after]")).toHaveText("Removed");
  // the kept share by the version that made the links: these were made outside the Studio, so their version is not known
  await expect(page.locator("[data-version]")).toContainText("Version not recorded");
  await expect(page.locator("[data-version]")).toContainText("50%");
  await c.close();
});

test("5. an answer fix: the lead rewords an objective; it shows its new wording beside its old name and step 3's kept share drops to 50%", async ({ browser }) => {
  const { c, page } = await as(browser, LEAD.email);
  await page.goto(`${here}?step=objectives`);
  await page.locator('[data-row="U1392-LO-1"]').getByRole("button", { name: "Reword" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("New wording").fill("Adds two 2-digit numbers, regrouping when a column needs it");
  await dialog.getByRole("button", { name: "Save" }).click();
  const first = page.locator('[data-row="U1392-LO-1"]');
  await expect(first.locator("[data-wording]")).toHaveText("Adds two 2-digit numbers, regrouping when a column needs it");
  await expect(first.locator("[data-old-name]")).toHaveText("U1392 two-digit add");
  await expect(page.locator('[data-step="objectives"] [data-kept]')).toHaveText("AI kept as is 50%");
  await c.close();
});

test("6. an AI step's Prompt tab names its step and version, not a raw key; a code step says it runs on no prompt", async ({ browser }) => {
  const { c, page } = await as(browser, LEAD.email);
  await page.goto(`${here}?step=objectives&tab=prompt`);
  await expect(page.locator("[data-prompt] [data-prompt-name]")).toHaveText(/^3 Write objectives · v\d+$/);
  await page.goto(`${here}?step=units&tab=prompt`);
  await expect(page.locator("[data-ux=empty]")).toContainText("runs on no prompt");
  await c.close();
});

test("7. the chain marks each step code, AI, person or gate, and the chosen step stands out", async ({ browser }) => {
  const { c, page } = await as(browser, LEAD.email);
  await page.goto(`${here}?step=link`);
  for (const [step, kind] of [["read", "automatic"], ["strands", "you"], ["objectives", "AI"], ["questions", "AI"], ["g1", "sign-off"]])
    await expect(page.locator(`[data-step="${step}"] [data-kind]`)).toHaveText(kind);
  await expect(page.locator('[data-step="units"] [data-kept]')).toHaveCount(0);
  await expect(page.locator('[data-step="link"]')).toHaveAttribute("aria-current", "step");
  await c.close();
});

test("8. step 4's links put one fact in each column: objective, its wording, statement, its words, fit", async ({ browser }) => {
  const { c, page } = await as(browser, LEAD.email);
  await page.goto(`${here}?step=link&tab=mappings`);
  const heads = page.getByRole("table", { name: /links/ }).getByRole("columnheader");
  await expect(heads).toContainText(["Objective", "Wording", "Was called", "Statement", "Statement says", "Fit"]);
  const row = page.locator(`[data-row="${LINK_2}"]`);
  await expect(row.locator("[data-lo]")).toHaveText("U1392-LO-2");
  await expect(row.locator("[data-statement]")).toHaveText("S2");
  await c.close();
});
