/**
 * U1395 (#1395, ADR 0211, drawing s4) — Curriculum › Studio › one curriculum › a step › Prompt, /setup/curriculum/studio/[id]/prompt/[step]:
 * the step's locked core (read only) and the build's subject's sheet, read from the engine's `GET /studio/builds/{id}/prompts/{step}`.
 * Opens for the `curriculum` right and refuses the office. The main action: the lead saves changed words as a new draft, which is not live
 * and can be scored or tried. A version scored below its bar says so and offers no "Make live"; one scored at every bar goes live through
 * the engine, in place of the live one. The spec's build is a subject of its own with a sheet of its own, so maths' sheets never move. No
 * model is called: the scores are rows the spec writes as a finished score run. Checks what a person is shown or refused, never layout.
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { aPerson } from "./rows";
import { sessionFor } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SUBJECT = "U1395";
const FW = "U1395-FW";
const LIVE_WORDS = "U1395 placeholder sheet: say exchange or regroup.";
const DRAFT_WORDS = "U1395 placeholder sheet: say exchange or regroup.\nSettings children know: a shop, a bus, a cricket score.";
const LEAD = { email: "u1395-lead@cornerstone.test", name: "Prompt Lead", role: "curriculum_lead", classes: [], subjects: [] };
const OFFICE = { email: "u1395-office@cornerstone.test", name: "Prompt Office", role: "office", classes: [], subjects: [] };
let tenant = "";
let build = "";
let here = "";
let core = {}; // the cores a score is made against, as the page shows them (`data-core-mark`): a score of other cores cannot go live

async function as(browser: Browser, email: string) {
  const c = await browser.newContext({ baseURL: "http://localhost:3100" });
  await c.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return { c, page: await c.newPage() };
}

async function forget() {
  // the fix log and the sheets keep every row (their guards refuse delete); the spec's own rows go with its subject, each guard off for one
  // statement inside one transaction, as the owner tidying a test's rows (u1392's way; never a migration's)
  await sql.begin(async (tx) => {
    await tx`alter table curriculum_fix disable trigger curriculum_fix_kept`;
    await tx`delete from curriculum_fix where build_id in (select id from curriculum_build where subject_code = ${SUBJECT})`;
    await tx`alter table curriculum_fix enable trigger curriculum_fix_kept`;
    await tx`alter table prompt_sheet disable trigger prompt_sheet_kept`;
    await tx`delete from prompt_sheet where subject = ${SUBJECT}`;
    await tx`alter table prompt_sheet enable trigger prompt_sheet_kept`;
  });
  await sql`delete from flow_run where flow like 'curriculum.studio.%' and request ->> 'subject' = ${SUBJECT}`;
  await sql`delete from curriculum_build where subject_code = ${SUBJECT}`;
  await sql`delete from framework where code = ${FW}`;
  await sql`delete from subject where code = ${SUBJECT}`;
}

/** A finished score run of sheet `version`, with the bars it is held to: `catch` given, every other measure at 1. */
async function scored(version: number, catchScore: number) {
  const bars = await sql<{ key: string; value: number }[]>`select key, (value #>> '{}')::float as value from config where tenant_id = ${tenant} and key like 'skill_bar.lesson.%'`;
  const scores = Object.fromEntries(bars.map((b) => [b.key.replace("skill_bar.lesson.", ""), 1]));
  scores.catch = catchScore;
  const short = catchScore < (bars.find((b) => b.key.endsWith(".catch"))?.value ?? 0.9) ? [`catch ${catchScore}, below its bar`] : [];
  await sql`insert into flow_run (tenant_id, flow, trigger, request, status, result, finished_at)
    values (${tenant}, 'curriculum.studio.score', 'test', ${sql.json({ build, step: "lessons", purpose: "skill.lesson", subject: SUBJECT, version, core })}, 'ok',
      ${sql.json({ scores, short })}, now())`;
}

test.beforeAll(async () => {
  [{ id: tenant }] = await sql<{ id: string }[]>`select tenant_id as id from subject where code = 'NUM' limit 1`;
  await forget();
  await sql`insert into subject (tenant_id, code, name) values (${tenant}, ${SUBJECT}, 'Prompt test subject')`;
  await sql`insert into framework (tenant_id, code, name, publisher, kind) values (${tenant}, ${FW}, 'U1395 placeholder framework', 'Placeholder', 'school')`;
  await sql`insert into prompt_sheet (tenant_id, purpose, subject, version, text, active) values (${tenant}, 'skill.lesson', ${SUBJECT}, 1, ${LIVE_WORDS}, true)`;
  [{ id: build }] = await sql<{ id: string }[]>`insert into curriculum_build (tenant_id, subject_code, grade, source_kind, source_ref)
    values (${tenant}, ${SUBJECT}, 'G2', 'framework', ${FW}) returning id::text as id`;
  here = `/setup/curriculum/studio/${build}/prompt/lessons`;
  for (const p of [LEAD, OFFICE]) await aPerson(sql, p);
});

test.afterAll(async () => {
  await forget().catch(() => undefined);
  await sql.end();
});

test("1. the lead opens step 6's prompt: the locked core, the subject's sheet v1 live with its words, the bars and the test cases", async ({ browser }) => {
  const { c, page } = await as(browser, LEAD.email);
  await page.goto(`/setup/curriculum/studio/${build}?step=lessons&tab=prompt`);
  await page.locator("[data-edit-sheet]").click();
  await expect(page).toHaveURL(new RegExp(`${here}$`));
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Prompt test subject");
  await expect(page.locator("[data-core]")).toContainText("same for every subject");
  await expect(page.locator("[data-sheet-name]")).toHaveText("Prompt test subject sheet · live v1");
  await expect(page.getByLabel("This subject's words, rules and examples")).toHaveValue(LIVE_WORDS);
  await expect(page.locator('[data-version="1"]')).toContainText("live");
  await expect(page.locator("[data-bars]")).toContainText("mistakes caught 90%");
  await expect(page.locator("[data-cases]")).toContainText("6 good answers written by hand, 21 with a planted fault");
  core = JSON.parse((await page.locator("[data-core]").getAttribute("data-core-mark")) ?? "{}");
  expect(Object.keys(core)).toContain("skill.lesson");
  await c.close();
});

test("2. the office, which holds no curriculum right, is refused and sees no sheet", async ({ browser }) => {
  const { c, page } = await as(browser, OFFICE.email);
  await page.goto(here);
  await expect(page.getByRole("heading", { name: "Not yours to open" })).toBeVisible();
  await expect(page.locator("[data-sheet-form]")).toHaveCount(0);
  await c.close();
});

test("3. the lead saves changed words as draft v2: not live, not scored, with Score and Try offered; v1 stays live", async ({ browser }) => {
  const { c, page } = await as(browser, LEAD.email);
  await page.goto(here);
  await page.getByLabel("This subject's words, rules and examples").fill(DRAFT_WORDS);
  await page.getByRole("button", { name: "Save as a new draft" }).click();
  await expect(page.locator("[data-sheet-name]")).toHaveText("Prompt test subject sheet · draft v2");
  await expect(page.locator('[data-version="2"]')).toContainText("not scored");
  await expect(page.locator('[data-version="1"]')).toContainText("live");
  await expect(page.locator("[data-draft-actions]").getByRole("button", { name: /^Score draft v2 · 33 test cases · ≈ ₹\d+/ })).toBeVisible();
  await expect(page.locator("[data-draft-actions]").getByRole("button", { name: /^Try on 3 objectives · ≈ ₹\d+/ })).toBeVisible();
  const [fix] = await sql<{ kind: string; after: { version: number } }[]>`select kind, after from curriculum_fix where build_id = ${build}`;
  expect(fix.kind).toBe("prompt");
  expect(fix.after.version).toBe(2);
  await c.close();
});

test("4. a draft scored below its bar says so and cannot be made live", async ({ browser }) => {
  await scored(2, 0.5);
  const { c, page } = await as(browser, LEAD.email);
  await page.goto(here);
  const v2 = page.locator('[data-version="2"]');
  await expect(v2).toContainText("below the bar");
  await expect(v2.locator('[data-score="catch"]')).toHaveText("50%");
  await expect(v2.getByRole("button", { name: "Make live" })).toHaveCount(0);
  await c.close();
});

test("5. scored again at every bar, the draft goes live through the engine in place of v1", async ({ browser }) => {
  await scored(2, 0.95);
  const { c, page } = await as(browser, LEAD.email);
  await page.goto(here);
  const v2 = page.locator('[data-version="2"]');
  await expect(v2).toContainText("met the bar");
  await v2.getByRole("button", { name: "Make live" }).click();
  await expect(page.locator('[data-version="2"]')).toContainText("live");
  await expect(page.locator('[data-version="1"]')).toContainText("not scored");
  const [rec] = await sql<{ version: number; was: number }[]>`select (request ->> 'version')::int as version, (request ->> 'was')::int as was
    from flow_run where flow = 'curriculum.studio.live' and request ->> 'subject' = ${SUBJECT}`;
  expect([rec.version, rec.was]).toEqual([2, 1]);
  await c.close();
});
