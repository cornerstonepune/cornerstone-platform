/**
 * U185 — an assessment's report diagnoses before it counts (ADR 0182, amending 0181). For one child and for the class: each part
 * of the paper (question type) got it / getting there / not yet, the conceptual errors (a named mistake: what it looks like, the child's answers that show it,
 * what to do; a pattern when seen `state.repeat_min` times, else maybe a slip), what this level asks and the objectives the paper
 * checks; for the class, teaching groups per question type and each named mistake with its children. Words from the school's rows.
 *
 * A class of the spec's own (U185-DIAG, Grade 2), one class assessment of a library worksheet with two question types (A, B), three
 * questions of each read on each copy, mistakes M and N from the school's list:
 *   Sr. No. 1 — A right ×3, B right ×3                       (signed off)
 *   Sr. No. 2 — A right ×3, B wrong M "5", wrong M "6", blank (signed off)
 *   Sr. No. 3 — A right, wrong N "9", right; B right ×3       (signed off)
 *   Sr. No. 4 — A right, one answer waiting for a person       (not signed off)
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { FAKE_FIRST_NAMES } from "./fake-names";
import { aClass, aReadPaper, type Read } from "./rows";
import { isoWeek } from "../lib/week";

test.use({ viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SECTION = "U185-DIAG";
const BOARD = `/children/assessments?class=${SECTION}`;
const [ANU, BEN, CIA, DEV] = FAKE_FIRST_NAMES;
const QR = { 1: "CS185A01", 2: "CS185A02", 3: "CS185A03", 4: "CS185A04" } as const;
type Mistake = { code: string; name: string; description: string; repair_hint: string };
let M: Mistake, N: Mistake;
let A = { code: "", words: "" }, B = { code: "", words: "" };
let looksLike = "";
let objectives: string[] = [];
let SET = "";

test.beforeAll(async () => {
  const kids = await aClass(sql, SECTION, "G2", [ANU, BEN, CIA, DEV]);
  const [{ tenant }] = await sql<{ tenant: string }[]>`select tenant_id as tenant from child_now where id = ${kids[ANU]}`;
  // a library worksheet of Grade 2 whose questions are of at least two types, three of each
  const [ws] = await sql<{ id: string; set: string; a: string; b: string; a_items: string[]; b_items: string[] }[]>`
    with q as (
      select t.id, t.skill_set_code as set, t.code, i.template, array_agg(i.id order by u.o) as items
      from sheet_template t, unnest(t.item_ids) with ordinality u(id, o) join item i on i.id = u.id
      where t.source = 'library' and t.retired_at is null and t.band = 'G2'
      group by t.id, t.skill_set_code, t.code, i.template having count(*) >= 3)
    select x.id, x.set, x.template as a, y.template as b, x.items[1:3] as a_items, y.items[1:3] as b_items
    from q x join q y on y.id = x.id and y.template > x.template
    order by x.code limit 1`;
  if (!ws) throw new Error("needs a library worksheet of Grade 2 with two question types, three questions each");
  const words = async (code: string) => (await sql<{ words: string }[]>`select words from question_type where code = ${code}`)[0]?.words ?? code;
  SET = ws.set;
  A = { code: ws.a, words: await words(ws.a) };
  B = { code: ws.b, words: await words(ws.b) };
  [M, N] = await sql<Mistake[]>`select code, name, description, repair_hint from misconception
                                 where description <> '' and repair_hint <> '' order by code limit 2`;
  const [lv] = await sql<{ looks_like: string }[]>`
    select l.looks_like from skill_level l join item i on i.id = ${ws.a_items[0]}
    where l.skill_code = ${ws.set} and l.difficulty = i.difficulty limit 1`;
  looksLike = lv?.looks_like ?? "";
  objectives = (
    await sql<{ title: string }[]>`
      select distinct o.title from item i, unnest(i.skill_codes) s(code)
      join learning_objective_skill l on l.skill_code = s.code join learning_objective o on o.code = l.lo_code
      where i.id = any(${[...ws.a_items, ...ws.b_items]}::uuid[]) order by o.title`
  ).map((r) => r.title);
  const items = [...ws.a_items, ...ws.b_items];
  const by = "e2e@cornerstone.test";
  const R: Read = { status: "correct", key: true };
  const copies: [keyof typeof QR, string, Read[], boolean][] = [
    [1, kids[ANU], [R, R, R, R, R, R], true],
    [2, kids[BEN], [R, R, R, { status: "wrong", read: "5", checkedBy: by }, { status: "wrong", read: "6", checkedBy: by }, { status: "blank", checkedBy: by }], true],
    [3, kids[CIA], [R, { status: "wrong", read: "9", checkedBy: by }, R, R, R, R], true],
    [4, kids[DEV], [R, { status: "needs_teacher", read: "7", why: "under the confidence floor" }], false],
  ];
  for (const [roll, child, reads, signOff] of copies) {
    const qr = QR[roll];
    await sql`
      insert into sheet_instance (tenant_id, qr_code, sheet_template_id, child_id, week, section, kind, print_status, approved_by, approved_at)
      select ${tenant}, ${qr}, ${ws.id}, ${child}, to_date(${isoWeek()}, 'IYYY-"W"IW'), ${SECTION}, 'assessment', 'printed', 'u185', now()
      where not exists (select 1 from sheet_instance where qr_code = ${qr})`;
    // signed off once: evidence is append-only, so a second run reads the first run's papers
    const [done] = await sql`select 1 from sheet_instance si join capture c on c.sheet_instance_id = si.id and c.superseded_by is null
                             join item_result r on r.capture_id = c.id and r.state = 'confirmed' where si.qr_code = ${qr} limit 1`;
    if (done) continue;
    const p = await aReadPaper(sql, { qr, child, template: ws.id, items: items.slice(0, reads.length), reads });
    if (roll === 2) await sql`update item_result set misconception_codes = ${[M.code]} where id = any(${[p.results[3], p.results[4]]}::uuid[])`;
    if (roll === 3) await sql`update item_result set misconception_codes = ${[N.code]} where id = ${p.results[1]}`;
    if (signOff) await sql`select confirm_results(${child}::uuid, ${by}, ${p.capture}::uuid)`;
  }
});
test.afterAll(async () => {
  await sql.end();
});

async function assessmentPage(page: Page): Promise<string> {
  await page.goto(BOARD);
  await page.locator("[data-kcard]").first().click();
  const href = (await page.locator("[data-block=DetailPanel] [data-panel-full]").getAttribute("href"))!;
  expect(href).toMatch(/^\/children\/assessments\/assessment~U185-DIAG~/);
  return href;
}

test("1. a child's report leads with each part of the paper: got it, getting there, not yet", async ({ page }) => {
  await page.goto(`${await assessmentPage(page)}/report/2`);
  await expect(page.locator("[data-summary]")).toContainText(B.words);
  const strong = page.locator('[data-verdict="got-it"]');
  await expect(strong.filter({ hasText: A.words })).toContainText("3 of 3");
  const notYet = page.locator('[data-verdict="not-yet"]');
  await expect(notYet.filter({ hasText: B.words })).toContainText("0 of 3");
  // never the words the school does not use of a child
  await expect(page.locator("main")).not.toContainText(/\b(good|bad|weak|poor) at\b/i);
  // the diagnosis comes before the evidence
  const order = await page.locator("[data-summary], [data-verdict], [data-errors], [data-answer]").evaluateAll((els) => els.map((e) => (e.hasAttribute("data-answer") ? "evidence" : "diagnosis")));
  expect(order.indexOf("evidence")).toBeGreaterThan(order.lastIndexOf("diagnosis"));
});

test("1b. a conceptual error: what it looks like, the child's own answers that show it, what to do; twice is a pattern", async ({ page }) => {
  await page.goto(`${await assessmentPage(page)}/report/2`);
  const err = page.locator(`[data-errors] [data-error="${M.code}"]`);
  await expect(err).toHaveAttribute("data-pattern", "yes");
  await expect(err).toContainText(M.name);
  await expect(err).toContainText(M.description);
  await expect(err).toContainText("5");
  await expect(err).toContainText("6");
  await expect(err.locator("[data-repair]")).toContainText(M.repair_hint);
  await expect(page.locator("[data-summary]")).toContainText(M.name);
});

test("1c. seen once is said as maybe a slip, not a pattern; two of three is getting there", async ({ page }) => {
  await page.goto(`${await assessmentPage(page)}/report/3`);
  await expect(page.locator('[data-verdict="getting-there"]').filter({ hasText: A.words })).toContainText("2 of 3");
  const err = page.locator(`[data-errors] [data-error="${N.code}"]`);
  await expect(err).toHaveAttribute("data-pattern", "no");
  await expect(err).toContainText("slip");
});

test("1d. what this level asks, and the objectives the paper checks", async ({ page }) => {
  await page.goto(`${await assessmentPage(page)}/report/2`);
  if (looksLike) await expect(page.locator("[data-level]")).toContainText(looksLike);
  for (const o of objectives) await expect(page.locator("[data-objectives]")).toContainText(o);
});

test("1e. once a question kind is linked to an objective (live), each report names it on that part", async ({ page }) => {
  const [lo] = await sql<{ tenant: string; code: string; title: string }[]>`
    select tenant_id as tenant, code, title from learning_objective where band = 'G2' order by code limit 1`;
  const [st] = await sql<{ id: string }[]>`select id from staff where tenant_id = ${lo.tenant} order by id limit 1`;
  const [link] = await sql<{ id: string }[]>`
    insert into question_objective (tenant_id, skill_set_code, template, lo_code, status, made_by, checked_by, signed_by, signed_at)
    values (${lo.tenant}, ${SET}, ${A.code}, ${lo.code}, 'live', 'u185 linker', 'u185 checker', ${st.id}, now())
    on conflict do nothing returning id`;
  test.skip(!link, "this question kind already has a link: its own objective shows instead");
  try {
    const base = await assessmentPage(page);
    await page.goto(`${base}/report/2`);
    await expect(page.locator(`[data-part="${A.code}"] [data-part-objective]`)).toHaveText(lo.title);
    await expect(page.locator(`[data-part="${B.code}"] [data-part-objective]`)).toHaveCount(0);
    await expect(page.locator("[data-objectives]")).toContainText("What the paper checks (1)");
    await page.goto(`${base}/report`);
    await expect(page.locator(`[data-qtype="${A.code}"] [data-part-objective]`)).toHaveText(lo.title);
  } finally {
    await sql`delete from question_objective where id = ${link.id}`;
  }
});

test("2. the class report: teaching groups per question type, never a ranking", async ({ page }) => {
  await page.goto(`${await assessmentPage(page)}/report`);
  await expect(page.locator("[data-summary]")).toContainText(B.words);
  const b = page.locator(`[data-qtype="${B.code}"]`);
  await expect(b.locator('[data-group="ready"]')).toContainText("Sr. No. 1, 3");
  await expect(b.locator('[data-group="reteach"]')).toContainText("Sr. No. 2");
  const a = page.locator(`[data-qtype="${A.code}"]`);
  await expect(a.locator('[data-group="ready"]')).toContainText("Sr. No. 1, 2");
  await expect(a.locator('[data-group="practice"]')).toContainText("Sr. No. 3");
});

test("2b. the class's conceptual errors: each named mistake with how many children, what to do, and who", async ({ page }) => {
  await page.goto(`${await assessmentPage(page)}/report`);
  const m = page.locator(`[data-class-errors] [data-error="${M.code}"]`);
  await expect(m).toContainText(M.name);
  await expect(m).toContainText("1 child");
  await expect(m).toContainText("Sr. No. 2");
  await expect(m.locator("[data-repair]")).toContainText(M.repair_hint);
  await expect(page.locator(`[data-class-errors] [data-error="${N.code}"]`)).toContainText("Sr. No. 3");
  // the paper not signed off is in no group and no error
  await expect(page.locator("[data-qtype] [data-group]").filter({ hasText: "Sr. No. 4" })).toHaveCount(0);
});
