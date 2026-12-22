/**
 * U230 — the curriculum map (Nimish, 12-13 Dec 2026: "the curriculum map page doesn't show the whole map: grade to subject to topic to
 * learning objective to lessons to questions"; "you have just made another long ass table"). /setup/curriculum opens on the map: a grid of
 * grades with each step of the chain counted, then columns side by side (units, objectives, one objective end to end). The spec's subject
 * is its own, so every count is known: two units of Grade 2, four objectives. Each count the page shows is read back from the database with
 * the map's own definition; each gap filter keeps exactly the units with that gap; each link opens. Checks what a person is shown, never layout.
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { aPerson } from "./rows";
import { sessionFor } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SUBJECT = "U230";
const FW = "CAM-U230";
const COORD = { email: "u230-coordinator@cornerstone.test", name: "Map Coordinator", role: "coordinator", classes: [], subjects: [] };
const SIGNER = { email: "u230-signer@cornerstone.test", name: "Map Signer", role: "curriculum_lead", classes: [], subjects: [] };
const EDUCATOR = { email: "u230-educator@cornerstone.test", name: "Map Educator", role: "class_teacher", classes: [], subjects: [] };
const MAP = `/setup/curriculum?s=${SUBJECT}&g=G2`;
// [objective, unit, place, Cambridge link, live lesson, questions: none, one, or full (the school's number at every level)]
const LOS = [
  ["U230-LO-1", "U230-U1", 1, true, true, "one"],
  ["U230-LO-2", "U230-U1", 2, false, true, "none"],
  ["U230-LO-3", "U230-U1", 3, false, false, "none"],
  ["U230-LO-4", "U230-U2", 1, true, true, "full"],
] as const;
let tenant = "";

async function as(browser: Browser, email: string) {
  const c = await browser.newContext({ baseURL: "http://localhost:3100", viewport: { width: 1440, height: 1000 } });
  await c.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  const page = await c.newPage();
  // the map's rows are kept a minute (as the tree's): start from what was just written
  await page.request.post("/api/test-hooks", { data: { expire: true } });
  return { c, page };
}

async function forget() {
  await sql`delete from item where item_key like 'u230/%'`;
  await sql`delete from question_objective where lo_code like 'U230-%'`;
  await sql`delete from lesson where code like 'U230-%'`;
  await sql`delete from objective_statement where lo_code like 'U230-%'`;
  await sql`delete from framework_statement where framework_code = ${FW}`;
  await sql`delete from learning_objective where subject_code = ${SUBJECT}`;
  await sql`delete from curriculum_unit where subject_code = ${SUBJECT}`;
  await sql`delete from framework where code = ${FW}`;
  await sql`delete from subject where code = ${SUBJECT}`;
}

test.beforeAll(async () => {
  [{ id: tenant }] = await sql<{ id: string }[]>`select tenant_id as id from subject where code = 'NUM' limit 1`;
  await forget();
  const signer = await aPerson(sql, SIGNER);
  const educator = await aPerson(sql, EDUCATOR);
  await aPerson(sql, COORD);
  await sql`insert into subject (tenant_id, code, name) values (${tenant}, ${SUBJECT}, 'Map test subject')`;
  await sql`insert into framework (tenant_id, code, name, publisher, kind) values (${tenant}, ${FW}, 'U230 placeholder framework', 'Placeholder', 'school')`;
  await sql`insert into framework_statement (tenant_id, framework_code, code, printed_code, kind, text)
    values (${tenant}, ${FW}, 'U230.01', '2Zz.01', 'learning_objective', 'Placeholder statement words')`;
  await sql`insert into curriculum_unit (tenant_id, code, subject_code, grade, ord, title, status, made_by, checked_by)
    values (${tenant}, 'U230-U1', ${SUBJECT}, 'G2', 1, 'Placeholder unit one', 'checked', 'code:units v1', 'checker')`;
  await sql`insert into curriculum_unit (tenant_id, code, subject_code, grade, ord, title, status, made_by, checked_by, signed_by, signed_at)
    values (${tenant}, 'U230-U2', ${SUBJECT}, 'G2', 2, 'Placeholder unit two', 'live', 'code:units v1', 'checker', ${signer.id}, now())`;
  const levels = (await sql<{ code: string }[]>`select code from difficulty where tenant_id = ${tenant} order by ord`).map((r) => r.code);
  const [{ n: perLevel }] = await sql<{ n: number }[]>`
    select coalesce((select (value #>> '{}')::int from config where tenant_id = ${tenant} and key = 'curriculum.questions_per_level'), 1) as n`;
  for (const [code, unit, place, cam, lesson, question] of LOS) {
    await sql`insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal, source, ord, unit_code, unit_ord)
      values (${tenant}, ${code}, 'G2', 'Map test subject', ${SUBJECT}, ${unit}, ${`Placeholder objective ${code.slice(-1)}`}, 's', 'machine', ${place}, ${unit}, ${place})`;
    if (cam) await sql`insert into objective_statement (tenant_id, lo_code, framework_code, statement_code, relation, source) values (${tenant}, ${code}, ${FW}, 'U230.01', 'partly_meets', 'person')`;
    if (lesson)
      await sql`insert into lesson (tenant_id, code, unit_code, lo_code, ord, title, outcome, engage_kind, engage, understand, connect, minutes, as_made,
          status, made_by, checked_by, signed_by, signed_at, countersigned_by, countersigned_at)
        values (${tenant}, ${`${code}.L1`}, ${unit}, ${code}, 1, ${`Placeholder lesson ${code.slice(-1)}`}, 'The child can.', 'game',
          ${sql.json({ minutes: 4, steps: ["Play"] })}, ${sql.json({ steps: ["Build"] })}, ${sql.json({ steps: ["Write"] })}, 30, ${sql.json({})},
          'live', 'skill.lesson v1', 'skill.lesson.validate v1', ${educator.id}, now(), ${signer.id}, now())`;
    if (question !== "none") {
      const t = `T${code.slice(-1)}`;
      await sql`insert into question_objective (tenant_id, skill_set_code, template, lo_code, status, made_by, checked_by, signed_by, signed_at)
        values (${tenant}, 'U230.SET', ${t}, ${code}, 'live', 'machine', 'checker', ${signer.id}, now())`;
      const at = question === "full" ? levels.flatMap((lv) => Array.from({ length: perLevel }, (_, i) => [lv, i] as const)) : [[levels[0], 0] as const];
      for (const [lv, i] of at)
        await sql`insert into item (tenant_id, item_key, template, rung_code, skill_codes, signal, fmt, stem, spec, responses, source, status, skill_set_code, difficulty)
          values (${tenant}, ${`u230/${code}/${lv}/${i}`}, ${t}, 'R24', '{NUM.OPS.02}', 'Procedural', 'missing_number', 'Placeholder question',
            ${sql.json({ op: "+", a: 2, b: 3 })}, ${sql.json([{ rid: "a", answer: 5 }])}, 'legacy', 'active', 'U230.SET', ${lv})`;
    }
  }
});

test.afterAll(async () => {
  await forget().catch(() => undefined);
  await sql.end();
});

test("1. the grade row counts each step of the chain as the database holds it", async ({ browser }) => {
  const { c, page } = await as(browser, COORD.email);
  await page.goto(MAP);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Curriculum");
  // the same definition, read straight from the tables
  // "questions" = full: the school's number (config curriculum.questions_per_level) at every level, as the nightly finish line counts it
  const [db] = await sql<{ n: number; cam: number; lesson: number; q: number; units: number; signed: number }[]>`
    with per as (select coalesce((select (value #>> '{}')::int from config where tenant_id = ${tenant} and key = 'curriculum.questions_per_level'), 1) as n)
    select count(*)::int as n,
      count(*) filter (where exists (select 1 from objective_statement os where os.lo_code = lo.code and os.framework_code like 'CAM-%'
        and os.relation in ('meets', 'partly_meets')))::int as cam,
      count(*) filter (where exists (select 1 from lesson l where l.lo_code = lo.code and l.status = 'live'))::int as lesson,
      count(*) filter (where not exists (select 1 from difficulty d where d.tenant_id = lo.tenant_id
        and (select count(*) from item_objective io where io.lo_code = lo.code and io.difficulty = d.code) < (select n from per)))::int as q,
      (select count(*) from curriculum_unit where subject_code = ${SUBJECT})::int as units,
      (select count(*) from curriculum_unit where subject_code = ${SUBJECT} and status in ('signed', 'live'))::int as signed
    from learning_objective lo where lo.subject_code = ${SUBJECT} and lo.band = 'G2' and lo.unit_code is not null`;
  expect(db).toEqual({ n: 4, cam: 2, lesson: 3, q: 1, units: 2, signed: 1 });
  const row = page.locator('[data-grade-row="G2"]');
  const cell = (step: string) => row.locator(`[data-step="${step}"] [data-n]`);
  await expect(cell("cambridge")).toHaveAttribute("data-n", String(db.cam));
  await expect(cell("cambridge")).toHaveAttribute("data-of", String(db.n));
  await expect(cell("lesson")).toHaveAttribute("data-n", String(db.lesson));
  await expect(cell("questions")).toHaveAttribute("data-n", String(db.q));
  await expect(cell("assessed")).toHaveAttribute("data-n", "0");
  await expect(cell("unit")).toHaveAttribute("data-n", "4");
  await expect(cell("whole")).toHaveAttribute("data-n", "1");
  await expect(cell("signed")).toHaveAttribute("data-n", String(db.signed));
  await expect(cell("signed")).toHaveAttribute("data-of", String(db.units));
  await c.close();
});

test("2. a gap filter keeps exactly the units with that gap, and the columns follow unit → objective → its chain", async ({ browser }) => {
  const { c, page } = await as(browser, COORD.email);
  await page.goto(MAP);
  const units = page.getByRole("region", { name: "Units" }).locator("[data-unit]");
  await expect(units).toHaveCount(2);
  for (const gap of ["questions", "lesson", "cambridge"]) {
    await page.locator(`[data-gap="${gap}"]`).click();
    await expect(page).toHaveURL(new RegExp(`gap=${gap}`));
    await expect(units).toHaveCount(1);
    await expect(units.first()).toHaveAttribute("data-unit", "U230-U1");
  }
  await page.goto(`${MAP}&u=U230-U1`);
  await expect(page.getByRole("region", { name: "Objectives" }).locator("[data-objective]")).toHaveCount(3);
  await page.locator('[data-objective="U230-LO-3"]').click();
  await expect(page).toHaveURL(/lo=U230-LO-3/);
  const detail = page.getByRole("region", { name: "Objective", exact: true });
  await expect(detail).toContainText("Placeholder objective 3");
  await expect(detail.locator('[data-part="lesson"]')).toContainText("No lesson yet");
  await expect(detail.locator('[data-part="questions"]')).toContainText("No question tests this objective yet");
  await page.locator('[data-objective="U230-LO-1"]').click();
  await expect(detail.locator('[data-part="cambridge"]')).toContainText("2Zz.01");
  await expect(detail.locator('[data-part="lesson"]')).toContainText("Placeholder lesson 1");
  await expect(detail.locator('[data-kind-row="U230.SET/T1"]')).toBeVisible();
  // one question is not enough: the levels it is short at are named
  await expect(detail.locator('[data-part="questions"] [data-short]')).toContainText("short at");
  // Edit opens the objective in the tree's panel, where it is edited
  await detail.locator("[data-edit-objective]").click();
  await expect(page).toHaveURL(/open=objective(%3A|:)U230-LO-1/);
  await c.close();
});

test("3. the tabs: Map, Sign-off, Not taught yet, Studio, Question bank; To review lights Sign-off, and Upload is an action at the row's end", async ({ browser }) => {
  const { c, page } = await as(browser, COORD.email);
  await page.goto(MAP);
  const tabs = page.getByRole("navigation", { name: "Curriculum" });
  // Not taught yet (17 Dec 2026: marking a topic taught had no door), How lessons went (ADR 0274) and the Question bank (ADR 0249)
  // joined the three
  await expect(tabs.locator(".b-tab")).toHaveText([/^Map/, /^Sign-off/, /^Not taught yet/, /^How lessons went/, /^Studio/, /^Question bank/]);
  await expect(tabs.locator('[data-action="upload"]')).toHaveText("Upload");
  await page.goto("/setup/curriculum?view=review");
  await expect(tabs.locator('[aria-current="page"]')).toHaveText(/^Sign-off/);
  await c.close();
});
