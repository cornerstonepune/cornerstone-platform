/**
 * U1391 (#1391, ADR 0211) — Curriculum › Studio, /setup/curriculum/studio: one row per subject and grade being built, read from the engine's
 * `GET /studio/builds`. Opens for the `curriculum` right (every educator, coordinator, Curriculum lead and owner; Nimish, 2026-12-10) and
 * refuses the office, which holds no `curriculum` right; shows the maths G1-G4 builds and
 * the spec's own build (a subject of its own, so no other spec's rows change its counts) with where its chain is, who it waits on and its
 * objectives and lessons; with no build at all, says what the Studio is for and how to start. Checks what a person is shown or refused,
 * never layout.
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { aPerson } from "./rows";
import { sessionFor } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SUBJECT = "U1391";
const FW = "U1391-FW";
const LEAD = { email: "u1391-lead@cornerstone.test", name: "Studio Lead", role: "curriculum_lead", classes: [], subjects: [] };
const OWNER = { email: "u1391-owner@cornerstone.test", name: "Studio Owner", role: "owner", classes: [], subjects: [] };
const EDUCATOR = { email: "u1391-educator@cornerstone.test", name: "Studio Educator", role: "class_teacher", classes: [], subjects: [] };
const OFFICE = { email: "u1391-office@cornerstone.test", name: "Studio Office", role: "office", classes: [], subjects: [] };
let tenant = "";
let build = "";

async function as(browser: Browser, email: string) {
  const c = await browser.newContext({ baseURL: "http://localhost:3100" });
  await c.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return { c, page: await c.newPage() };
}

async function forget() {
  await sql`delete from curriculum_build where subject_code = ${SUBJECT}`;
  await sql`delete from curriculum_unit where subject_code = ${SUBJECT}`;
  await sql`delete from objective_statement where framework_code = ${FW}`;
  await sql`delete from learning_objective where subject_code = ${SUBJECT}`;
  await sql`delete from framework_statement where framework_code = ${FW}`;
  await sql`delete from framework where code = ${FW}`;
  await sql`delete from subject where code = ${SUBJECT}`;
}

test.beforeAll(async () => {
  [{ id: tenant }] = await sql<{ id: string }[]>`select tenant_id as id from subject where code = 'NUM' limit 1`;
  await forget();
  // The spec's build: 3 statements read, 2 objectives written and linked, 1 unit made and not signed, so it waits at Gate 1 on its signer.
  await sql`insert into subject (tenant_id, code, name) values (${tenant}, ${SUBJECT}, 'Studio test subject')`;
  await sql`insert into framework (tenant_id, code, name, publisher, kind) values (${tenant}, ${FW}, 'U1391 placeholder framework', 'Placeholder', 'school')`;
  // read at a level the school gives Grade 2 (`stmt.band_level`), or any level when it gives none: the step counts only those
  const [band] = await sql<{ level: string | null }[]>`select value -> 'G2' ->> 0 as level from config where tenant_id = ${tenant} and key = 'stmt.band_level'`;
  for (const n of [1, 2, 3])
    await sql`insert into framework_statement (tenant_id, framework_code, code, kind, level_code, text)
      values (${tenant}, ${FW}, ${`S${n}`}, 'learning_objective', ${band?.level ?? "Stage 1"}, 'placeholder words')`;
  for (const n of [1, 2]) {
    await sql`insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal, source)
      values (${tenant}, ${`U1391-LO-${n}`}, 'G2', 'Studio test subject', ${SUBJECT}, 'u', 'the child can', 's', 'machine')`;
    await sql`insert into objective_statement (tenant_id, lo_code, framework_code, statement_code, relation, source)
      values (${tenant}, ${`U1391-LO-${n}`}, ${FW}, ${`S${n}`}, 'meets', 'machine')`;
  }
  await sql`insert into curriculum_unit (tenant_id, code, subject_code, grade, ord, title, status, made_by, checked_by)
    values (${tenant}, 'U1391-U1', ${SUBJECT}, 'G2', 1, 'T', 'checked', 'code:units v1', 'checker')`;
  [{ id: build }] = await sql<{ id: string }[]>`insert into curriculum_build (tenant_id, subject_code, grade, source_kind, source_ref)
    values (${tenant}, ${SUBJECT}, 'G2', 'framework', ${FW}) returning id::text as id`;
  for (const p of [LEAD, OWNER, EDUCATOR, OFFICE]) await aPerson(sql, p);
});

test.afterAll(async () => {
  await forget();
  await sql.end();
});

test("1. the Curriculum lead sees every build: the maths grades and where the spec's build waits, with its numbers", async ({ browser }) => {
  const { c, page } = await as(browser, LEAD.email);
  await page.goto("/setup/curriculum/studio");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Curriculum Studio");
  const maths = page.locator("[data-build]").filter({ hasText: "Maths" });
  for (const grade of ["Grade 1", "Grade 2", "Grade 3", "Grade 4"]) await expect(maths.filter({ hasText: grade })).toHaveCount(1);
  const row = page.locator(`[data-build="${build}"]`);
  await expect(row).toContainText("Studio test subject");
  await expect(row).toContainText("U1391 placeholder framework");
  await expect(row.locator("[data-now]")).toHaveText("First signature");
  await expect(row.locator("[data-waiting]")).toHaveText("Signer");
  await expect(row.locator("[data-objectives]")).toHaveText("2");
  await expect(row.locator("[data-lessons]")).toHaveText("0");
  await expect(row.getByRole("link", { name: "Open" })).toHaveAttribute("href", `/setup/curriculum/studio/${build}`);
  await c.close();
});

test("2. the owner and a class educator open the Studio; the office is refused and sees no build", async ({ browser }) => {
  for (const email of [OWNER.email, EDUCATOR.email]) {
    const { c, page } = await as(browser, email);
    await page.goto("/setup/curriculum/studio");
    await expect(page.locator(`[data-build="${build}"]`)).toContainText("Studio test subject");
    await c.close();
  }
  const office = await as(browser, OFFICE.email);
  await office.page.goto("/setup/curriculum/studio");
  await expect(office.page.getByRole("heading", { name: "Not yours to open" })).toBeVisible();
  await expect(office.page.locator("[data-build]")).toHaveCount(0);
  await office.c.close();
});

test("3. with no build at all, the page says what the Studio is for and how a curriculum starts", async ({ browser }) => {
  const kept = await sql<Record<string, unknown>[]>`delete from curriculum_build returning *`;
  try {
    const { c, page } = await as(browser, LEAD.email);
    await page.goto("/setup/curriculum/studio");
    await expect(page.locator("[data-ux=empty]")).toContainText("No curriculum is being built yet");
    await expect(page.locator("[data-ux=empty]")).toContainText("Each one is a subject and grade");
    await expect(page.locator("[data-build]")).toHaveCount(0);
    await c.close();
  } finally {
    if (kept.length) await sql`insert into curriculum_build ${sql(kept)}`;
  }
});

test("4. each row's chain says how many of its 12 steps are done and which waits on a person; Waiting on you keeps only those rows", async ({ browser }) => {
  const { c, page } = await as(browser, LEAD.email);
  await page.goto("/setup/curriculum/studio");
  const chain = page.locator(`[data-build="${build}"] [data-chain]`);
  await expect(chain).toHaveAttribute("aria-label", "5 of 12 done, First signature waiting on Signer");
  await expect(chain.locator('[data-state="ok"]')).toHaveCount(5);
  await expect(chain.locator('[data-state="wait"]')).toHaveCount(1);
  await page.getByRole("link", { name: /^Waiting on you/ }).click();
  await expect(page.locator(`[data-build="${build}"]`)).toHaveCount(1);
  await expect(page.locator("[data-build] [data-waiting]").filter({ hasText: "The system" })).toHaveCount(0);
  await c.close();
});

test("5. each row says what its Studio runs cost, and the stat row the month's spend against the campaign's cap", async ({ browser }) => {
  await sql`insert into flow_run (tenant_id, flow, trigger, request, status, cost_inr, finished_at)
    values (${tenant}, 'curriculum.studio', 'studio:test', ${sql.json({ build, step: "lessons" })}, 'ok', 42, now())`;
  try {
    const { c, page } = await as(browser, LEAD.email);
    await page.goto("/setup/curriculum/studio");
    await expect(page.locator(`[data-build="${build}"] [data-spent]`)).toHaveText("₹42");
    const stat = page.locator('[data-stat="spent"]');
    await expect(stat).toContainText("spent this month");
    await expect(stat).toContainText(/cap ₹[\d,]+/);
    await c.close();
  } finally {
    await sql`delete from flow_run where flow = 'curriculum.studio' and request ->> 'build' = ${build}`;
  }
});

test("6. a step with a run going shows running in the chain, and Running keeps only the builds with one", async ({ browser }) => {
  await sql`insert into flow_run (tenant_id, flow, trigger, request, idempotency_key)
    values (${tenant}, 'curriculum.studio', 'studio:test', ${sql.json({ build, step: "lessons" })}, ${`${build}:lessons`})`;
  try {
    const { c, page } = await as(browser, LEAD.email);
    await page.goto("/setup/curriculum/studio");
    const chain = page.locator(`[data-build="${build}"] [data-chain]`);
    await expect(chain.locator('[data-state="run"]')).toHaveCount(1);
    await expect(chain).toHaveAttribute("aria-label", /6 Lessons running/);
    await page.getByRole("link", { name: /^Running/ }).click();
    await expect(page.locator(`[data-build="${build}"]`)).toHaveCount(1);
    await expect(page.locator("[data-build]")).toHaveCount(1);
    await c.close();
  } finally {
    await sql`delete from flow_run where flow = 'curriculum.studio' and request ->> 'build' = ${build}`;
  }
});

test("7. Waiting on you is a wait on a role the person holds: the lead signs where no signer is named, a class educator does not", async ({ browser }) => {
  const lead = await as(browser, LEAD.email);
  await lead.page.goto("/setup/curriculum/studio?show=waiting");
  await expect(lead.page.locator(`[data-build="${build}"]`)).toHaveCount(1);
  await lead.c.close();
  const educator = await as(browser, EDUCATOR.email);
  await educator.page.goto("/setup/curriculum/studio?show=waiting");
  await expect(educator.page.locator(`[data-build="${build}"]`)).toHaveCount(0);
  await expect(educator.page.locator("[data-ux=empty]")).toContainText("Show all");
  await educator.c.close();
});
