/**
 * U1396 (#1396, ADR 0211, ADR 0200, drawing s5) — Curriculum › Studio › one curriculum › one lesson,
 * /setup/curriculum/studio/[id]/lessons/[code]: the lesson in Engage → Understand → Connect order, code's checks and the checker's
 * note, the questions of its objective at each level, and its signatures, all from the engine's `GET /studio/builds/{id}/lessons/{code}`.
 * A line changed in place goes through `POST /studio/fixes` and shows in step 6's fix log. The subject's named signer signs this one
 * lesson (`POST /studio/lessons/sign`): while the school's setting `curriculum.lesson.single_signer_until_educators` is on it goes live
 * marked pre-educator; with the setting off an educator signs and the signer countersigns. Someone else is offered no signature. The
 * spec's build is a subject of its own. Checks what a person is shown or refused, never layout.
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { aClass, aPerson } from "./rows";
import { sessionFor } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SUBJECT = "U1396";
const FW = "U1396-FW";
const FLAG = "curriculum.lesson.single_signer_until_educators";
const SIGNER = { email: "u1396-signer@cornerstone.test", name: "Lesson Signer", role: "curriculum_lead", classes: [], subjects: [] };
// an educator of a Grade 2 class: with the setting off, only an educator of the lesson's grade signs first (ADR 0200 item 4)
const EDUCATOR = { email: "u1396-educator@cornerstone.test", name: "Lesson Educator", role: "class_teacher", classes: ["U1396-A"], subjects: [] };
const OFFICE = { email: "u1396-office@cornerstone.test", name: "Lesson Office", role: "office", classes: [], subjects: [] };
let tenant = "";
let build = "";
let flagWas: unknown = null;
const page1 = () => `/setup/curriculum/studio/${build}/lessons/U1396-L1`;
const page2 = () => `/setup/curriculum/studio/${build}/lessons/U1396-L2`;

async function as(browser: Browser, email: string) {
  const c = await browser.newContext({ baseURL: "http://localhost:3100" });
  await c.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return { c, page: await c.newPage() };
}

async function setFlag(value: unknown) {
  await sql`update config set value = ${sql.json(value as never)} where tenant_id = ${tenant} and key = ${FLAG}`;
}

async function forget() {
  // the fix log is a ledger (internal.forbid_change refuses delete); the spec's own fixes go with its build, the guard off for this one
  // statement inside one transaction, as u1392 tidies its rows
  await sql.begin(async (tx) => {
    await tx`alter table curriculum_fix disable trigger curriculum_fix_kept`;
    await tx`delete from curriculum_fix where build_id in (select id from curriculum_build where subject_code = ${SUBJECT})`;
    await tx`alter table curriculum_fix enable trigger curriculum_fix_kept`;
  });
  await sql`delete from curriculum_build where subject_code = ${SUBJECT}`;
  await sql`delete from lesson where code like 'U1396-%'`;
  await sql`delete from learning_objective where subject_code = ${SUBJECT}`;
  await sql`delete from curriculum_unit where subject_code = ${SUBJECT}`;
  await sql`delete from config where key = ${`curriculum.signer.${SUBJECT}`}`;
  await sql`delete from framework where code = ${FW}`;
  await sql`delete from subject where code = ${SUBJECT}`;
}

test.beforeAll(async () => {
  [{ id: tenant }] = await sql<{ id: string }[]>`select tenant_id as id from subject where code = 'NUM' limit 1`;
  const [was] = await sql<{ value: unknown }[]>`select value from config where tenant_id = ${tenant} and key = ${FLAG}`;
  flagWas = was?.value ?? true;
  await forget();
  // The spec's build, Grade 2 of a subject of its own: one unit, two objectives, a checked lesson for each, and its signer.
  await sql`insert into subject (tenant_id, code, name) values (${tenant}, ${SUBJECT}, 'Lesson test subject')`;
  await sql`insert into framework (tenant_id, code, name, publisher, kind) values (${tenant}, ${FW}, 'U1396 placeholder framework', 'Placeholder', 'school')`;
  await sql`insert into curriculum_unit (tenant_id, code, subject_code, grade, ord, title, status, made_by, checked_by)
    values (${tenant}, 'U1396-U1', ${SUBJECT}, 'G2', 1, 'Placeholder numbers unit', 'checked', 'code:units v1', 'checker')`;
  for (const n of [1, 2]) {
    await sql`insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal, source, ord, unit_code, unit_ord)
      values (${tenant}, ${`U1396-LO-${n}`}, 'G2', 'Lesson test subject', ${SUBJECT}, 'u', ${`Placeholder objective ${n}`}, 's', 'machine', ${n}, 'U1396-U1', ${n})`;
    await sql`insert into lesson (tenant_id, code, unit_code, lo_code, ord, title, outcome, engage_kind, engage, understand, connect,
        misconception, response, minutes, as_made, status, made_by, checked_by, created_at)
      values (${tenant}, ${`U1396-L${n}`}, 'U1396-U1', ${`U1396-LO-${n}`}, ${n}, ${`Placeholder lesson ${n}`}, 'The child can add tens.', 'real_task',
        ${sql.json({ minutes: 4, steps: ["Count the delivery", "Show it with blocks"] })},
        ${sql.json({ minutes: 20, steps: ["Build 23 + 4 = 27 with rods"] })},
        ${sql.json({ minutes: 6, steps: ["In the maths book: write three sums"] })},
        'M1: drops the zero', 'Build it on the mat.', 30, ${sql.json({ worked_examples: [{ expr: "23 + 4", answer: "27" }] })}, 'checked',
        'skill.lesson v1', 'skill.lesson.validate v1', now() - ${`${3 - n} days`}::interval)`;
  }
  [{ id: build }] = await sql<{ id: string }[]>`insert into curriculum_build (tenant_id, subject_code, grade, source_kind, source_ref)
    values (${tenant}, ${SUBJECT}, 'G2', 'framework', ${FW}) returning id::text as id`;
  const signer = await aPerson(sql, SIGNER);
  await aClass(sql, "U1396-A", "G2", ["Test One"]);
  for (const p of [EDUCATOR, OFFICE]) await aPerson(sql, p);
  await sql`insert into config (tenant_id, key, value, description) values (${tenant}, ${`curriculum.signer.${SUBJECT}`}, ${sql.json(signer.id)}, 'u1396')`;
  await setFlag(true);
});

test.afterAll(async () => {
  await setFlag(flagWas).catch(() => undefined);
  await forget().catch(() => undefined);
  await sql.end();
});

test("1. an educator opens a lesson: Engage, Understand, Connect in order, code's checks, the checker's note and the questions per level", async ({ browser }) => {
  const { c, page } = await as(browser, EDUCATOR.email);
  await page.goto(page1());
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Placeholder lesson 1");
  await expect(page.locator("[data-part]")).toHaveText([/^Engage/, /^Understand/, /^Connect/]);
  await expect(page.locator('[data-part="engage"] [data-line]')).toHaveText(["Count the delivery", "Show it with blocks"]);
  await expect(page.locator('[data-check="Sums worked out by code"]')).toContainText("1 of 1 worked sums correct");
  await expect(page.locator("[data-checker]")).toContainText("Checked by skill.lesson.validate v1.");
  await expect(page.locator("[data-level]")).toHaveText([/^Easy/, /^Medium/, /^Hard/, /^Advance/]);
  await expect(page.locator("[data-queue]")).toContainText("1 of 2 waiting for a signature");
  // before educators sign, only the subject's named signer signs: the educator is offered no signature
  await expect(page.locator("[data-signing]")).toContainText("pre-educator");
  await expect(page.getByRole("button", { name: /^Sign/ })).toHaveCount(0);
  await c.close();
});

test("2. the office, which holds no curriculum right, is refused", async ({ browser }) => {
  const { c, page } = await as(browser, OFFICE.email);
  await page.goto(page1());
  await expect(page.getByRole("heading", { name: "Not yours to open" })).toBeVisible();
  await expect(page.locator("[data-part]")).toHaveCount(0);
  await c.close();
});

test("3. a line changed in place: the lesson reads it, code checks it, and step 6's fix log keeps it", async ({ browser }) => {
  const { c, page } = await as(browser, SIGNER.email);
  await page.goto(page1());
  await page.locator('[data-part="understand"]').getByRole("button", { name: "Change" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Line").fill("Build 23 + 4 = 28 with rods");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.locator('[data-part="understand"] [data-line]')).toHaveText(["Build 23 + 4 = 28 with rods"]);
  await expect(page.locator('[data-check="Sums worked out by code"]')).toContainText("'23 + 4 = 28' is wrong");
  // changed words go back to the checker: no signature is offered until it has read them (round 2 of the review)
  await expect(page.locator("[data-checker]")).toContainText("Not checked yet.");
  await expect(page.getByRole("button", { name: /^Sign/ })).toHaveCount(0);
  await page.goto(`/setup/curriculum/studio/${build}?step=lessons&tab=fixes`);
  await expect(page.locator("[data-fix]")).toHaveCount(1);
  await expect(page.locator("[data-fix] [data-after]")).toContainText("Build 23 + 4 = 28 with rods");
  await c.close();
});

test("4. the named signer signs this one lesson live, marked pre-educator; the other lesson still waits", async ({ browser }) => {
  // the checker passes test 3's changed words again (its run is the engine's, not this page's)
  await sql`update lesson set status = 'checked', checked_by = 'skill.lesson.validate v1' where code = 'U1396-L1'`;
  const { c, page } = await as(browser, SIGNER.email);
  await page.goto(page1());
  await page.getByRole("button", { name: /^Sign and make live/ }).click();
  await expect(page.locator("[data-signing]")).toContainText("Live, before educators");
  await expect(page.getByRole("button", { name: /^Sign/ })).toHaveCount(0);
  const [one, two] = await sql<{ status: string; pre_educator: boolean }[]>`select status, pre_educator from lesson where code in ('U1396-L1', 'U1396-L2') order by code`;
  expect([one, two]).toEqual([{ status: "live", pre_educator: true }, { status: "checked", pre_educator: false }]);
  await c.close();
});

test("5. with the setting off, the same page asks an educator to sign and then the signer to countersign", async ({ browser }) => {
  await setFlag(false);
  try {
    const educator = await as(browser, EDUCATOR.email);
    await educator.page.goto(page2());
    await expect(educator.page.locator("[data-signing]")).toContainText("An educator signs first");
    await educator.page.getByRole("button", { name: /^Sign as educator/ }).click();
    await expect(educator.page.locator("[data-signing]")).toContainText("Signed, waiting for the countersign");
    await educator.c.close();
    const signer = await as(browser, SIGNER.email);
    await signer.page.goto(page2());
    await signer.page.getByRole("button", { name: /^Countersign and make live/ }).click();
    await expect(signer.page.locator("[data-signing]")).toContainText("Live");
    await signer.c.close();
    const [two] = await sql<{ status: string; pre_educator: boolean }[]>`select status, pre_educator from lesson where code = 'U1396-L2'`;
    expect(two).toEqual({ status: "live", pre_educator: false });
  } finally {
    await setFlag(flagWas);
  }
});
